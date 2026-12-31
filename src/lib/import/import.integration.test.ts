/**
 * E5 na prawdziwym Postgresie (TEST_DATABASE_URL): import GEDCOM (styl MyHeritage) z podglądem, cofnięcie i ponowienie
 * importu, eksport → import bez strat (GEDCOM i JSON), dopisywanie z dopasowaniem do istniejących osób, decyzje z podglądu,
 * błędy, duże drzewo (500 osób).
 */
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { ChangeContext } from "@/lib/changes";
import { undoBatch } from "@/lib/changes";
import { listHistory } from "@/lib/changes/history";
import type { Db } from "@/lib/db";
import { testDb, truncateGenealogy } from "@/lib/db/test-utils";
import { exportJsonText, exportPackage } from "@/lib/export/package";
import { writeGedcom } from "@/lib/gedcom/from-package";
import { sampleId, seedDatabase } from "@/lib/seed";
import { sampleMyHeritageGedcom } from "../../../tests/support/myheritage-gedcom";
import { semantic } from "../../../tests/support/package-compare";
import { previewImport, runImport, type ImportFile } from "./index";
import { parseImportJson } from "./format";

const url = process.env.TEST_DATABASE_URL;
const admin: ChangeContext = { role: "admin", editorName: "Jan", sessionId: "sesja-admina" };
const enc = (s: string) => new TextEncoder().encode(s);
const gedFile = (): ImportFile => ({ name: "przyklad-myheritage.ged", bytes: enc(sampleMyHeritageGedcom()) });
const jsonFile = (o: unknown, name = "notatki.json"): ImportFile => ({ name, bytes: enc(JSON.stringify(o)) });

describe.skipIf(!url)("E5: import i eksport (baza)", () => {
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
  const logCount = async () => (await db.execute<{ n: number }>(sql`select count(*)::int as n from change_log`))[0]!.n;

  it("GEDCOM z MyHeritage do pustego drzewa: podgląd niczego nie zapisuje, import = jedna paczka, cofnij i ponów", async () => {
    const preview = await previewImport(db, admin, gedFile());
    expect(preview.errors).toEqual([]);
    expect(preview.kind).toBe("gedcom");
    expect(preview.gedcom?.source).toBe("MyHeritage Family Tree Builder");
    expect(preview.summary).toMatchObject({ personsNew: 37, personsMatched: 0, unionsNew: 16 });
    expect(preview.persons.every((p) => p.status === "nowa")).toBe(true);
    expect(await count("persons")).toBe(0);
    expect(await logCount()).toBe(0);

    const res = await runImport(db, admin, gedFile());
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(await count("persons")).toBe(37);
    expect(await count("unions")).toBe(16);
    const [h] = (await listHistory(db)).items;
    expect(h!.batchId).toBe(res.batchId);
    expect(h!.text).toMatch(/^Jan zaimportował plik „przyklad-myheritage\.ged”: 37 osób, 16 związków$/);
    expect(h!.count).toBe(preview.changes);

    // Polskie znaki i nazwisko po mężu z _MARNM.
    const [ewa] = await db.execute<{ surname: string; birth_surname: string }>(sql`select surname, birth_surname from persons where 'Ewa' = any(given_names)`);
    expect(ewa).toEqual({ surname: "Łęcka", birth_surname: "Mazur" });

    const undo = await undoBatch(db, admin, res.batchId);
    expect(undo.ok).toBe(true);
    expect(await count("persons")).toBe(0);
    expect(await count("places")).toBe(0);
    if (!undo.ok) return;
    const redo = await undoBatch(db, admin, undo.batchId);
    expect(redo.ok).toBe(true);
    expect(await count("persons")).toBe(37);
    expect(await count("events")).toBe(preview.summary!.eventsNew);
  });

  it("ponowny import tego samego pliku niczego nie dubluje (dopasowanie po _UID)", async () => {
    await runImport(db, admin, gedFile());
    const again = await previewImport(db, admin, gedFile());
    expect(again.errors).toEqual([]);
    expect(again.summary).toMatchObject({ personsNew: 0, personsMatched: 37, unionsNew: 0, unionsMatched: 16, eventsNew: 0, children: 0 });
    expect(again.persons.every((p) => p.status === "uid" || p.status === "id")).toBe(true);
    expect(again.changes).toBe(0);
    const run = await runImport(db, admin, gedFile());
    expect(run.ok).toBe(false);
  });

  it("eksport GEDCOM → import do pustej bazy: te same dane i identyfikatory osób", async () => {
    await seedDatabase(db);
    const before = await exportPackage(db);
    const ged = writeGedcom(before, { familyName: "Żółkiewscy i Łęccy" });
    await truncateGenealogy(db);
    const res = await runImport(db, admin, { name: "kopia.ged", bytes: new Uint8Array([0xef, 0xbb, 0xbf, ...enc(ged)]) });
    expect(res.ok).toBe(true);
    const after = await exportPackage(db);
    expect(after.persons.map((p) => p.id)).toEqual(before.persons.map((p) => p.id));
    expect(after.unions.map((u) => u.id)).toEqual(before.unions.map((u) => u.id));
    const a = semantic(before);
    const b = semantic(after);
    expect(b.persons).toEqual(a.persons);
    expect(b.unions).toEqual(a.unions);
    expect(b.guardianships).toEqual(a.guardianships);
    expect(b.links).toEqual(a.links);
    expect(b.citations).toBe(a.citations);
  });

  it("eksport JSON → import do pustej bazy → eksport JSON: identyczny plik", async () => {
    await seedDatabase(db);
    const now = new Date("2026-11-08T12:00:00Z");
    const first = exportJsonText({ ...(await exportPackage(db, now)), rodzina: null });
    await truncateGenealogy(db);
    const preview = await previewImport(db, admin, { name: "kopia.json", bytes: enc(first) });
    expect(preview.errors).toEqual([]);
    const res = await runImport(db, admin, { name: "kopia.json", bytes: enc(first) });
    expect(res.ok).toBe(true);
    const second = exportJsonText({ ...(await exportPackage(db, now)), rodzina: null });
    expect(second).toBe(first);
  });

  it("dopisywanie z notatek (JSON): odwołania po id, dopasowanie po imieniu i dacie, uzupełnienia bez nadpisywania", async () => {
    await seedDatabase(db);
    const antoni = sampleId("p01");
    const marianna = sampleId("p02");
    const file = jsonFile({
      persons: [
        // Ta sama osoba co p01 (imię, nazwisko, dokładna data urodzenia) — dopasowanie automatyczne.
        {
          key: "antoni",
          givenNames: ["Antoni"],
          surname: "Zolkiewski",
          sex: "M",
          nickname: "Tosiek",
          events: [
            { type: "urodzenie", date: "1852-03-12" },
            { type: "smierc", date: "1921-02-04" },
            { type: "emigracja", date: "1880", description: "Krótki wyjazd do Ameryki." },
          ],
        },
        { key: "nowe-dziecko", givenNames: ["Feliks"], surname: "Żółkiewski", sex: "M", events: [{ type: "urodzenie", date: "ok 1878" }] },
      ],
      unions: [{ key: "u", a: antoni, b: marianna, children: [{ child: "nowe-dziecko" }] }],
    });
    const preview = await previewImport(db, admin, file);
    expect(preview.errors).toEqual([]);
    const a = preview.persons.find((p) => p.key === "antoni")!;
    expect(a).toMatchObject({ status: "auto", matchId: antoni });
    expect(a.reason).toContain("rok urodzenia");
    expect(a.differences.join(" ")).toContain("Śmierć: w drzewie 3 lutego 1921, w pliku 4 lutego 1921");
    expect(preview.summary).toMatchObject({ personsNew: 1, personsMatched: 1, personsUpdated: 1, unionsNew: 0, unionsMatched: 1, children: 1, eventsNew: 2 });

    const res = await runImport(db, admin, file);
    expect(res.ok).toBe(true);
    const [p] = await db.execute<{ nickname: string }>(sql`select nickname from persons where id = ${antoni}`);
    expect(p!.nickname).toBe("Tosiek");
    const deaths = await db.execute<{ date_day: number }>(sql`select date_day from events where person_id = ${antoni} and type = 'smierc'`);
    expect(deaths.map((d) => d.date_day)).toEqual([3]); // nie nadpisane
    const kids = await db.execute<{ n: number }>(sql`
      select count(*)::int as n from union_children uc join unions u on u.id = uc.union_id
      where u.id = ${sampleId("u01")}`);
    expect(kids[0]!.n).toBe(3);
  });

  it("decyzje z podglądu: „nowa osoba” zamiast dopasowania i wybór kandydata", async () => {
    await seedDatabase(db);
    const file = jsonFile({
      persons: [
        { key: "a", givenNames: ["Antoni"], surname: "Żółkiewski", sex: "M", events: [{ type: "urodzenie", date: "1852-03-12" }] },
        // Bez dat — tylko kandydat, bez automatycznego dopasowania.
        { key: "b", givenNames: ["Marianna"], surname: "Żółkiewska", sex: "K" },
      ],
    });
    const p1 = await previewImport(db, admin, file);
    const b = p1.persons.find((p) => p.key === "b")!;
    expect(b.status).toBe("niepewne");
    expect(b.candidates.length).toBeGreaterThan(0);
    const p2 = await previewImport(db, admin, file, { a: null, b: b.candidates[0]!.id });
    expect(p2.persons.find((p) => p.key === "a")).toMatchObject({ status: "nowa", matchId: null });
    expect(p2.persons.find((p) => p.key === "a")!.candidates.length).toBeGreaterThan(0);
    expect(p2.persons.find((p) => p.key === "b")).toMatchObject({ status: "recznie", matchId: b.candidates[0]!.id });
    expect(p2.summary).toMatchObject({ personsNew: 1, personsMatched: 1 });
    // Nowy „Antoni” z tą samą datą — ostrzeżenie o możliwym duplikacie z całego drzewa.
    expect(p2.warnings.some((w) => w.startsWith("Możliwy duplikat: Antoni"))).toBe(true);
    const bad = await previewImport(db, admin, file, { a: sampleId("p01"), b: sampleId("p01") });
    expect(bad.errors.join(" ")).toContain("tę samą osobę");
  });

  it("błędy blokują import i nic nie zapisują", async () => {
    const file = jsonFile({
      persons: [{ key: "x", givenNames: ["Jan"], events: [{ type: "urodzenie", date: "31 lutego" }] }],
      unions: [{ key: "u", a: "x", b: "nie-ma" }],
    });
    const preview = await previewImport(db, admin, file);
    expect(preview.errors.join("\n")).toContain("Nie rozumiem daty „31 lutego”");
    expect(preview.errors.join("\n")).toContain("nieznana osoba „nie-ma”");
    const res = await runImport(db, admin, file);
    expect(res.ok).toBe(false);
    expect(await count("persons")).toBe(0);
    const wrong = await previewImport(db, admin, jsonFile({ persons: [{ key: "x", imie: "Jan" }] }));
    expect(wrong.errors[0]).toContain("nieznane pole: imie");
    const notGed = await previewImport(db, admin, { name: "zdjecie.ged", bytes: enc("to nie jest gedcom") });
    expect(notGed.errors[0]).toContain("nie wygląda na plik GEDCOM");
    // Cykl rodzic–dziecko wychodzi już na podglądzie (próbny zapis).
    const cycle = await previewImport(
      db,
      admin,
      jsonFile({
        persons: [
          { key: "a", givenNames: ["A"] },
          { key: "b", givenNames: ["B"] },
        ],
        unions: [
          { key: "u1", a: "a", children: [{ child: "b" }] },
          { key: "u2", a: "b", children: [{ child: "a" }] },
        ],
      }),
    );
    expect(cycle.errors[0]).toContain("własnym przodkiem");
    expect(await logCount()).toBe(0);
  });

  it("duże drzewo (500 osób): eksport JSON → import → cofnięcie w rozsądnym czasie", async () => {
    await seedDatabase(db, { kind: "duze" });
    const text = exportJsonText(await exportPackage(db));
    await truncateGenealogy(db);
    const t0 = performance.now();
    const res = await runImport(db, admin, { name: "duze.json", bytes: enc(text) });
    const t1 = performance.now();
    expect(res.ok).toBe(true);
    expect(await count("persons")).toBe(500);
    if (!res.ok) return;
    const undo = await undoBatch(db, admin, res.batchId);
    const t2 = performance.now();
    expect(undo.ok).toBe(true);
    expect(await count("persons")).toBe(0);
    // Lokalnie to ułamek sekundy; limit z dużym zapasem (zapytań jest kilkadziesiąt, nie tysiące).
    expect(t1 - t0).toBeLessThan(15_000);
    expect(t2 - t1).toBeLessThan(15_000);
    const queries = (parseImportJson(text).pkg!.persons.length);
    expect(queries).toBe(500);
  });
});
