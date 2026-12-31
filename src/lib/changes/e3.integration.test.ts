/**
 * E3 na prawdziwym Postgresie (TEST_DATABASE_URL): stos cofnij/ponów sesji, historia po polsku, „Przywróć stan z dnia…”,
 * konflikty, usuwanie osoby z powiązaniami, ostrzeżenia, układ dziecka z poprzedniego związku i adopcji.
 */
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db";
import { testDb, truncateGenealogy } from "@/lib/db/test-utils";
import { computeLayout } from "@/lib/layout";
import { batchPersonIds, getPersonEditData, planPersonDelete } from "@/lib/persons/edit-data";
import { sampleId, seedDatabase } from "@/lib/seed";
import { toLayoutInput } from "@/lib/tree/model";
import { loadTree } from "@/lib/tree/queries";
import { checkWarnings } from "@/lib/warnings";
import { makeLabel } from "./describe";
import { listHistory, sessionStack } from "./history";
import { applyChange, restoreToTime, undoBatch, type ChangeContext } from "./index";

const url = process.env.TEST_DATABASE_URL;
const anna: ChangeContext = { role: "editor", editorName: "Anna", sessionId: "sesja-anny" };
const piotr: ChangeContext = { role: "editor", editorName: "Piotr", sessionId: "sesja-piotra" };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe.skipIf(!url)("E3: historia, cofanie, przywracanie, usuwanie (baza)", () => {
  let db: Db;
  let end: () => Promise<void>;

  beforeAll(() => {
    ({ db, end } = testDb());
  });
  beforeEach(async () => {
    await truncateGenealogy(db);
  });
  afterAll(async () => {
    await end?.();
  });

  const count = async (table: string) =>
    (await db.execute<{ n: number }>(sql.raw(`select count(*)::int as n from ${table} where deleted_at is null`)))[0]!.n;

  async function addPerson(ctx: ChangeContext, given: string, surname: string, sex: "M" | "K" = "M") {
    const id = randomUUID();
    const res = await applyChange(db, ctx, [{ op: "create", entity: "person", id, data: { givenNames: [given], surname, sex } }], {
      label: makeLabel("dodac", `osobę: ${given} ${surname}`),
    });
    return { id, batchId: res.batchId };
  }

  it("stos sesji: cofnij → ponów → cofnij ponowione; nowa zmiana czyści ponawianie; działa „po odświeżeniu” (stan z bazy)", async () => {
    const a = await addPerson(anna, "Jan", "Kowalski");
    const b = await addPerson(anna, "Ewa", "Kowalska", "K");
    await addPerson(piotr, "Obcy", "Ktoś"); // zmiany innej sesji nie trafiają na stos Anny
    expect(await sessionStack(db, "sesja-anny")).toEqual({ undo: b.batchId, redo: null });

    const u1 = await undoBatch(db, anna, b.batchId);
    expect(u1.ok).toBe(true);
    const s1 = await sessionStack(db, "sesja-anny");
    expect(s1).toEqual({ undo: a.batchId, redo: u1.ok ? u1.batchId : null });

    const r1 = await undoBatch(db, anna, s1.redo!);
    expect(r1.ok).toBe(true);
    expect(await count("persons")).toBe(3);
    const s2 = await sessionStack(db, "sesja-anny");
    expect(s2).toEqual({ undo: r1.ok ? r1.batchId : null, redo: null });

    await undoBatch(db, anna, s2.undo!);
    expect(await count("persons")).toBe(2);
    expect((await sessionStack(db, "sesja-anny")).redo).not.toBeNull();
    await addPerson(anna, "Nowa", "Zmiana");
    expect((await sessionStack(db, "sesja-anny")).redo).toBeNull();
  });

  it("historia: zdania po polsku z imieniem, filtr po osobie i edytującym, cofnięte oznaczone", async () => {
    const jan = await addPerson(anna, "Jan", "Kowalski");
    await applyChange(db, piotr, [{ op: "create", entity: "event", data: { personId: jan.id, type: "chrzest", dateQualifier: "dokladna", dateYear: 1921, dateMonth: 5, dateDay: 3 } }], {
      label: makeLabel("dodac", "datę chrztu: Jan Kowalski, 3 maja 1921"),
    });
    const ewa = await addPerson(anna, "Ewa", "Nowak", "K");
    await undoBatch(db, anna, ewa.batchId);

    const all = await listHistory(db);
    expect(all.items.map((i) => i.text)).toEqual([
      "Anna cofnęła zmianę: „dodano osobę: Ewa Nowak”",
      "Anna dodała osobę: Ewa Nowak",
      "Piotr dodał datę chrztu: Jan Kowalski, 3 maja 1921",
      "Anna dodała osobę: Jan Kowalski",
    ]);
    expect(all.items[1]!.undone).toBe(true);
    expect(all.items[0]!.kind).toBe("undo");

    const forJan = await listHistory(db, { personId: jan.id });
    expect(forJan.items).toHaveLength(2);
    expect(forJan.items.every((i) => i.personIds.includes(jan.id))).toBe(true);
    const byPiotr = await listHistory(db, { editor: "Piotr" });
    expect(byPiotr.items.map((i) => i.text)).toEqual(["Piotr dodał datę chrztu: Jan Kowalski, 3 maja 1921"]);

    const page1 = await listHistory(db, { limit: 3 });
    expect(page1.nextBefore).not.toBeNull();
    const page2 = await listHistory(db, { limit: 3, beforeId: page1.nextBefore });
    expect(page2.items).toHaveLength(1);
  });

  it("konflikt: cofnięcie zmiany, po której ktoś inny zmienił obiekt → konflikt; force nadpisuje", async () => {
    const jan = await addPerson(anna, "Jan", "Kowalski");
    const rename = await applyChange(db, anna, [{ op: "update", entity: "person", id: jan.id, data: { surname: "Kowalczyk" } }]);
    await applyChange(db, piotr, [{ op: "update", entity: "person", id: jan.id, data: { occupation: "kowal" } }]);
    const res = await undoBatch(db, anna, rename.batchId);
    expect(res).toEqual({ ok: false, conflicts: [{ entity: "person", entityId: jan.id }] });
    const forced = await undoBatch(db, anna, rename.batchId, { force: true });
    expect(forced.ok).toBe(true);
    const [row] = await db.execute<{ surname: string; occupation: string | null }>(sql`select surname, occupation from persons where id = ${jan.id}`);
    expect(row).toEqual({ surname: "Kowalski", occupation: null });
  });

  it("cofnięcie dodania osoby, do której później dodano datę → czytelny błąd (najpierw cofnij późniejsze)", async () => {
    const jan = await addPerson(anna, "Jan", "Kowalski");
    await applyChange(db, anna, [{ op: "create", entity: "event", data: { personId: jan.id, type: "urodzenie", dateQualifier: "ok", dateYear: 1900 } }]);
    await expect(undoBatch(db, anna, jan.batchId)).rejects.toThrow(/Najpierw cofnij/);
  });

  it("„Przywróć stan z dnia…”: obiekty zmienione później wracają, nowe znikają; całość można cofnąć", async () => {
    const jan = await addPerson(anna, "Jan", "Kowalski");
    await sleep(30);
    const t = new Date();
    await sleep(30);
    await applyChange(db, piotr, [{ op: "update", entity: "person", id: jan.id, data: { surname: "Nowak" } }]);
    const ewaId = randomUUID();
    const unionId = randomUUID();
    const childId = randomUUID();
    await applyChange(db, piotr, [
      { op: "create", entity: "person", id: ewaId, data: { givenNames: ["Ewa"], sex: "K" } },
      { op: "create", entity: "union", id: unionId, data: { partnerAId: jan.id, partnerBId: ewaId } },
      { op: "create", entity: "person", id: childId, data: { givenNames: ["Ola"], sex: "K" } },
      { op: "create", entity: "unionChild", data: { unionId, childId } },
      { op: "create", entity: "event", data: { personId: childId, type: "urodzenie", dateQualifier: "dokladna", dateYear: 1950 } },
    ]);
    expect(await count("persons")).toBe(3);

    const restored = await restoreToTime(db, anna, t, makeLabel("przywrocic", "stan z dnia testowego"));
    expect(await count("persons")).toBe(1);
    expect((await db.execute(sql`select 1 from union_children`)).length).toBe(0);
    const [row] = await db.execute<{ surname: string }>(sql`select surname from persons where id = ${jan.id}`);
    expect(row!.surname).toBe("Kowalski");
    const hist = await listHistory(db);
    expect(hist.items[0]!.text).toBe("Anna przywróciła stan z dnia testowego");

    const undone = await undoBatch(db, anna, restored.batchId);
    expect(undone.ok).toBe(true);
    expect(await count("persons")).toBe(3);
    await expect(restoreToTime(db, anna, new Date(), "x")).rejects.toThrow("Od tej chwili nie było żadnych zmian.");
  });

  it("„Przywróć stan z dnia…” działa, gdy starszy obiekt wskazuje na nowszy (audyt E8)", async () => {
    await seedDatabase(db);
    const [ev] = await db.execute<{ id: string; person_id: string }>(sql`select id, person_id from events where person_id is not null and deleted_at is null limit 1`);
    const [u] = await db.execute<{ id: string; b: string | null }>(sql`select id, partner_b_id as b from unions where deleted_at is null order by id limit 1`);
    await sleep(20);
    const t = new Date();
    await sleep(20);
    const [place, person] = [randomUUID(), randomUUID()];
    await applyChange(db, anna, [
      { op: "create", entity: "place", id: place, data: { name: "Nowe Miasto" } },
      { op: "update", entity: "event", id: ev!.id, data: { placeId: place } },
      { op: "create", entity: "person", id: person, data: { surname: "Nowy" } },
      { op: "update", entity: "union", id: u!.id, data: { partnerBId: person } },
    ]);
    const res = await restoreToTime(db, anna, t, "x");
    expect((await db.execute<{ b: string | null }>(sql`select partner_b_id as b from unions where id = ${u!.id}`))[0]!.b).toBe(u!.b);
    expect(await db.execute(sql`select 1 from places where id = ${place}`)).toHaveLength(0);
    expect((await undoBatch(db, anna, res.batchId)).ok).toBe(true);
    expect((await db.execute<{ b: string | null }>(sql`select partner_b_id as b from unions where id = ${u!.id}`))[0]!.b).toBe(person);
  });

  it("wnuk nie może zostać partnerem w związku swoich dziadków (audyt E8)", async () => {
    await seedDatabase(db);
    const [r] = await db.execute<{ union_id: string; grandchild: string }>(sql`
      select c1.union_id, c2.child_id as grandchild from union_children c1
      join unions u on u.id = c1.union_id and u.deleted_at is null
      join unions u2 on c1.child_id in (u2.partner_a_id, u2.partner_b_id) and u2.deleted_at is null
      join union_children c2 on c2.union_id = u2.id limit 1`);
    await expect(applyChange(db, anna, { op: "update", entity: "union", id: r!.union_id, data: { partnerAId: r!.grandchild } })).rejects.toThrow("własnym przodkiem");
  });

  it("podgląd nie może przywracać ani cofać", async () => {
    const jan = await addPerson(anna, "Jan", "Kowalski");
    const viewer: ChangeContext = { role: "viewer", editorName: null, sessionId: "v" };
    await expect(undoBatch(db, viewer, jan.batchId)).rejects.toThrow("Brak uprawnień do edycji.");
    await expect(restoreToTime(db, viewer, new Date(0), "x")).rejects.toThrow("Brak uprawnień do edycji.");
  });

  it("usuwanie osoby: plan z liczbą powiązań, związek z dziećmi zostaje, bez dzieci znika; cofnięcie przywraca wszystko", async () => {
    await seedDatabase(db, { reset: true });
    const before = await loadTree(db);
    const antoni = sampleId("p01"); // trzy małżeństwa, dzieci z dwóch
    const plan = (await planPersonDelete(db, antoni))!;
    expect(plan.name).toBe("Antoni Józef Żółkiewski");
    expect(plan.summary.unionsKept).toBeGreaterThan(0);
    expect(plan.summary.childLinks).toBeGreaterThan(0);
    const res = await applyChange(db, anna, plan.changes, { label: makeLabel("usunac", `osobę: ${plan.name}`) });
    const after = await loadTree(db);
    expect(after.persons.some((p) => p.id === antoni)).toBe(false);
    expect(after.persons).toHaveLength(before.persons.length - 1);
    // Dzieci zostały w drzewie (pod związkiem z „nieznanym” w miejscu usuniętej osoby) — układ nadal się liczy.
    expect(() => computeLayout(toLayoutInput(after))).not.toThrow();
    expect(after.children).toHaveLength(before.children.length - plan.summary.parentLinks);

    await undoBatch(db, anna, res.batchId);
    const back = await loadTree(db);
    expect(back.persons).toHaveLength(before.persons.length);
    expect(back.unions).toHaveLength(before.unions.length);
    expect(back.children).toHaveLength(before.children.length);
  });

  it("dziecko z poprzedniego małżeństwa + adopcja przez nowego męża: rodzina główna, linia przerywana, kolejność 1./2.", async () => {
    const w = randomUUID(); // kobieta wchodząca do rodziny
    const prev = randomUUID(); // jej pierwszy mąż (bez przodków)
    const m = randomUUID(); // członek rodziny — drugi mąż
    const c = randomUUID(); // dziecko z 1. małżeństwa
    const d = randomUUID(); // wspólne dziecko z 2. małżeństwa
    const u1 = randomUUID();
    const u2 = randomUUID();
    await applyChange(db, anna, [
      { op: "create", entity: "person", id: w, data: { givenNames: ["Halina"], surname: "Sowa", sex: "K" } },
      { op: "create", entity: "person", id: prev, data: { givenNames: ["Roman"], surname: "Gil", sex: "M" } },
      { op: "create", entity: "person", id: m, data: { givenNames: ["Marek"], surname: "Sowa", sex: "M" } },
      { op: "create", entity: "person", id: c, data: { givenNames: ["Kasia"], surname: "Gil", sex: "K" } },
      { op: "create", entity: "person", id: d, data: { givenNames: ["Tomek"], surname: "Sowa", sex: "M" } },
      { op: "create", entity: "union", id: u1, data: { partnerAId: prev, partnerBId: w, orderA: 1, orderB: 1, endReason: "rozwod" } },
      { op: "create", entity: "union", id: u2, data: { partnerAId: m, partnerBId: w, orderA: 1, orderB: 2 } },
      { op: "create", entity: "unionChild", data: { unionId: u1, childId: c, relation: "biologiczne", isPrimary: true } },
      { op: "create", entity: "unionChild", data: { unionId: u2, childId: d } },
    ]);
    // Adopcja przez nowego męża, rodzina główna = adopcyjna (jak w formularzu: nowa główna → stara przestaje nią być).
    const [link] = await db.execute<{ id: string }>(sql`select id from union_children where child_id = ${c}`);
    await applyChange(db, anna, [
      { op: "update", entity: "unionChild", id: link!.id, data: { isPrimary: false } },
      { op: "create", entity: "unionChild", data: { unionId: u2, childId: c, relation: "adoptowane", isPrimary: true } },
    ]);
    const tree = await loadTree(db);
    const layout = computeLayout(toLayoutInput(tree));
    const x = (id: string) => layout.nodes.find((n) => n.id === id)!.x;
    // Halina w środku: 1. mąż po lewej, 2. po prawej.
    expect(x(prev)).toBeLessThan(x(w));
    expect(x(m)).toBeGreaterThan(x(w));
    // Kasia stoi pod rodziną główną (adopcyjną), do biologicznej prowadzi linia przerywana; osoba narysowana raz.
    expect(layout.edges.find((e) => e.nodeId === c && e.kind === "child")!.unionId).toBe(u2);
    expect(layout.edges.find((e) => e.nodeId === c && e.kind === "secondary")!.unionId).toBe(u1);
    expect(layout.nodes.filter((n) => n.id === c)).toHaveLength(1);
    // Rodzeństwo z 2. związku pod tym samym punktem związku.
    expect(layout.edges.find((e) => e.nodeId === d && e.kind === "child")!.unionId).toBe(u2);
    expect(layout.unions.find((u) => u.id === u2)!.label).toBe(2);

    const editData = (await getPersonEditData(db, c))!;
    expect(editData.parents).toHaveLength(2);
    expect(editData.parents.find((p) => p.isPrimary)!.relation).toBe("adoptowane");
  });

  it("osoby dotknięte paczką (także przez zdarzenie związku) i ostrzeżenia po zapisie", async () => {
    const jan = await addPerson(anna, "Jan", "Kowalski");
    const ewa = await addPerson(anna, "Ewa", "Kowalska", "K");
    const unionId = randomUUID();
    await applyChange(db, anna, [{ op: "create", entity: "union", id: unionId, data: { partnerAId: jan.id, partnerBId: ewa.id } }]);
    const ev = await applyChange(db, anna, [{ op: "create", entity: "event", data: { unionId, type: "slub_koscielny", dateQualifier: "dokladna", dateYear: 1920 } }]);
    expect((await batchPersonIds(db, ev.batchId)).sort()).toEqual([jan.id, ewa.id].sort());
    const tree = await loadTree(db);
    expect(tree.unions[0]!.start?.year).toBe(1920);

    const bad = await applyChange(db, anna, [
      { op: "create", entity: "event", data: { personId: jan.id, type: "urodzenie", dateQualifier: "dokladna", dateYear: 1900 } },
      { op: "create", entity: "event", data: { personId: jan.id, type: "smierc", dateQualifier: "dokladna", dateYear: 1890 } },
    ]);
    const warnings = checkWarnings(await loadTree(db), await batchPersonIds(db, bad.batchId));
    expect(warnings).toEqual(["Jan Kowalski: data śmierci jest wcześniejsza niż data urodzenia."]);
  });
});
