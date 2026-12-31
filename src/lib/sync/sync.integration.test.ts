import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { eq, isNull, sql } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { applyChange, restoreToTime, undoBatch, type ChangeContext, type ChangeInput } from "@/lib/changes";
import { citations, curiosities, curiosityPersons, events, media, mediaRegions, mediaTags, persons, stories, storyMedia, storyPersons, syncFiles, unionChildren, unions } from "@/lib/db/schema";
import { loadLinks } from "@/lib/links/queries";
import { purgeTrash } from "@/lib/media/purge";
import { testDb, truncateGenealogy } from "@/lib/db/test-utils";
import { setSetting } from "@/lib/settings";
import { localStorageDriver, type FileStorage } from "@/lib/storage";
import { siteCopy } from "./copy";
import { storeImage } from "./files";
import type { FolderInput } from "./folder";
import { checkSync, runSync } from "./index";
import { checkSyncKey, createSyncKey, disableSyncKey } from "./key";
import type { Decisions } from "./plan";

const hasDb = !!process.env.TEST_DATABASE_URL;
const anna: ChangeContext = { role: "editor", editorName: "Anna", sessionId: null };
const NONE: Decisions = { conflicts: {}, remove: [] };

// Fikcyjna rodzina: Jan i Ewa, ich syn Adam.
const uid = (n: number) => `${String(n).padStart(8, "0")}000040008000000000000000`;
const id = (n: number) => `${String(n).padStart(8, "0")}-0000-4000-8000-000000000000`;
const [JAN, EWA, ADAM, FAM] = [1, 2, 3, 9] as const;

type Person = { n: number; name: string; sex?: string; nick?: string; lines?: string[] };
function ged(people: Person[], fams: { n: number; h?: number; w?: number; c?: number[]; lines?: string[] }[], shuffle = 0) {
  const x = (n: number) => `@I${n + shuffle}@`;
  const out = ["0 HEAD", "1 GEDC", "2 VERS 5.5.1", "1 CHAR UTF-8"];
  for (const p of people) out.push(`0 ${x(p.n)} INDI`, `1 _UID ${uid(p.n)}`, `1 NAME ${p.name}`, ...(p.nick ? [`2 NICK ${p.nick}`] : []), `1 SEX ${p.sex ?? "M"}`, ...(p.lines ?? []));
  for (const f of fams) {
    out.push(`0 @F${f.n + shuffle}@ FAM`, `1 _UID ${uid(f.n)}`, ...(f.h ? [`1 HUSB ${x(f.h)}`] : []), ...(f.w ? [`1 WIFE ${x(f.w)}`] : []), ...(f.c ?? []).map((c) => `1 CHIL ${x(c)}`), ...(f.lines ?? []));
  }
  out.push("0 @S1@ SOUR", "1 TITL USC Brzeźno", "1 WWW https://example.org/akta/1", "0 @S2@ SOUR", "1 TITL WWW", "0 TRLR");
  return "\uFEFF" + out.join("\r\n");
}
const janLines = ["1 BIRT", "2 DATE 12 MAR 1885", "2 PLAC Brzeźno, pow. kościański", "2 SOUR @S1@", "3 PAGE akt 12", "3 QUAY 3", "1 NOTE Związek z rodzicami jest hipotezą.", "1 RESN privacy"];
const people = (over: Partial<Record<number, Partial<Person>>> = {}): Person[] =>
  [
    { n: JAN, name: "Jan /Testowy/", lines: janLines },
    { n: EWA, name: "Ewa /Próbna/", sex: "F", lines: ["1 RESI", "2 DATE 1910", "2 PLAC Poznań", "2 SOUR @S2@", "3 PAGE Nekrolog Ewy", "3 WWW https://example.org/ewa", "1 RESI", "2 DATE 1920", "2 PLAC Kościan"] },
    { n: ADAM, name: "Adam /Testowy/", lines: ["1 BIRT", "2 DATE 1912"] },
  ].map((p) => ({ ...p, ...over[p.n] }));
const family = { n: FAM, h: JAN, w: EWA, c: [ADAM], lines: ["1 MARR", "2 DATE 1909"] };

const H = { pliki: "nazwa pliku;_UID osób;rodzaj;data;opis;źródło;adres www\n", ciekawostki: "stały numer;_UID osoby;treść;źródło;pewność\n", wycofane: "stary _UID;nowy _UID;data\n" };
const sha = (c: string) => c.repeat(64);
const PLIK = "zrodla/skany/S001_akt.jpg";
function folder(o: { ged?: string; pliki?: string[]; ciekawostki?: string[]; wycofane?: string[]; tresci?: string[]; fragmenty?: string[]; opowiesci?: string[]; shas?: Record<string, string> } = {}): FolderInput {
  const pliki = o.pliki ?? [`${PLIK};${uid(JAN)}|${uid(EWA)};dokument;1885-03;"Akt urodzenia; kopia";USC;https://example.org/skan`, "zrodla/zdjecia/ksiega.png;;zdjęcie;;Przejrzana księga;;"];
  const files = pliki.map((l) => l.split(";")[0]!).map((p) => ({ path: p, sha: o.shas?.[p] ?? sha("a"), size: 10 }));
  return {
    gedcom: o.ged ?? ged(people(), [family]),
    pliki: H.pliki + pliki.join("\n"),
    ciekawostki: H.ciekawostki + (o.ciekawostki ?? [`C01;${uid(JAN)};Kowal z Brzeźna. Zob. C02.;Kronika;pewne`, "C02;;Spis z 1900 r.;;do sprawdzenia"]).join("\n"),
    wycofane: H.wycofane + (o.wycofane ?? []).join("\n"),
    files,
    tresci: o.tresci ? "nazwa pliku;treść;tłumaczenie\n" + o.tresci.join("\n") : null,
    fragmenty: o.fragmenty ? "nazwa pliku;nazwa fragmentu;x;y;szerokość;wysokość\n" + o.fragmenty.join("\n") : null,
    opowiesci: o.opowiesci ? "stały numer;rodzaj;data;tytuł;treść;_UID osób;pliki;źródło;pewność\n" + o.opowiesci.join("\n") : null,
  };
}

describe.skipIf(!hasDb)("wysyłanie z folderu badań", () => {
  let t: ReturnType<typeof testDb>;
  let root: string;
  let store: FileStorage;
  let jpg: Buffer;
  beforeAll(async () => {
    t = testDb();
    root = await mkdtemp(path.join(tmpdir(), "drzewo-sync-"));
    store = localStorageDriver(root);
    jpg = await sharp({ create: { width: 900, height: 600, channels: 3, background: "#ccaa77" } }).jpeg().withMetadata().toBuffer();
  });
  beforeEach(() => truncateGenealogy(t.db));
  afterAll(async () => {
    await truncateGenealogy(t.db);
    await t.end();
    await rm(root, { recursive: true, force: true });
  });

  async function send(input: FolderInput, decisions = NONE) {
    const check = await checkSync(t.db, input, decisions);
    expect(check.errors).toEqual([]);
    for (const f of check.doWgrania) await storeImage(t.db, store, f.id, new Uint8Array(jpg), true);
    const res = await runSync(t.db, input, decisions, check.odcisk);
    if (!res.ok) throw new Error(res.error);
    return res;
  }
  const site = (c: ChangeInput | ChangeInput[]) => applyChange(t.db, anna, c);
  const person = async (n: number) => (await t.db.select().from(persons).where(eq(persons.id, id(n))))[0]!;
  const eventsOf = async (n: number) => (await t.db.select().from(events).where(eq(events.personId, id(n)))).filter((e) => !e.deletedAt);

  it("pierwsze wysłanie zapisuje wszystko, ponowne niczego nie zmienia (także po przenumerowaniu @I…@)", async () => {
    const res = await send(folder());
    expect(res.naStronie).toEqual({ osoby: 3, rodziny: 1, pliki: 2, ciekawostki: 2, tresci: 0, fragmenty: 0, opowiesci: 0 });
    expect((await person(JAN)).bio).toBe("Związek z rodzicami jest hipotezą.");
    expect(await t.db.select().from(unionChildren)).toHaveLength(1);
    const files = await t.db.select().from(media);
    const akt = files.find((f) => f.kind === "dokument")!;
    expect(akt).toMatchObject({ caption: "Akt urodzenia; kopia", source: "USC", sourceUrl: "https://example.org/skan", dateYear: 1885, dateMonth: 3, mimeType: "image/webp", width: 900 });
    expect(await store.inspect(akt.storagePath)).not.toBeNull();
    expect(await t.db.select().from(mediaTags)).toHaveLength(2);
    expect(await t.db.select().from(curiosityPersons)).toHaveLength(1);
    const cites = await t.db.select().from(citations);
    expect(cites.map((c) => c.reference).sort()).toEqual(["Nekrolog Ewy", "akt 12"]);

    const again = await checkSync(t.db, folder({ ged: ged(people(), [family], 500) }), NONE);
    expect(again).toMatchObject({ zmian: 0, conflicts: [], removals: [], doWgrania: [] });
  });

  it("zmiany z folderu, zmiany ze strony i konflikty", async () => {
    await send(folder());
    await site([
      { op: "update", entity: "person", id: id(JAN), data: { occupation: "kowal" } }, // tylko na stronie
      { op: "update", entity: "person", id: id(EWA), data: { nickname: "Ewunia" } }, // konflikt
    ]);
    const birth = (await eventsOf(ADAM))[0]!;
    const next = folder({
      ged: ged(people({ [ADAM]: { lines: ["1 BIRT", "2 DATE 3 MAY 1913"] }, [EWA]: { nick: "Ewka", lines: ["1 RESI", "2 DATE 1920", "2 PLAC Kościan"] } }), [family]),
      ciekawostki: [`C01;${uid(JAN)};Kowal z Brzeźna, potwierdzone.;Kronika;pewne`, "C02;;Spis z 1900 r.;;do sprawdzenia", `C03;${uid(JAN)}|${uid(ADAM)};Nowa.;;prawdopodobne`],
    });
    const check = await checkSync(t.db, next, NONE);
    expect(check.conflicts).toHaveLength(1);
    expect(check.conflicts[0]).toMatchObject({ field: "przydomek", site: "Ewunia", folder: "Ewka" });
    // Miejsce zamieszkania z 1910 r. i jego dowód znikły z GED, a nikt ich na stronie nie ruszał.
    expect(check.removals).toHaveLength(2);
    expect((await runSync(t.db, next, NONE, check.odcisk)).ok).toBe(false);
    expect((await person(EWA)).nickname).toBe("Ewunia");

    await send(next, { conflicts: { [check.conflicts[0]!.code]: "strona" }, remove: [] });
    expect(await person(JAN)).toMatchObject({ occupation: "kowal" });
    expect(await person(EWA)).toMatchObject({ nickname: "Ewunia" });
    expect((await eventsOf(ADAM)).map((e) => [e.id, e.dateYear, e.dateMonth])).toEqual([[birth.id, 1913, 5]]);
    expect((await eventsOf(EWA)).map((e) => e.dateYear)).toEqual([1920]);
    expect((await t.db.select().from(curiosities)).find((c) => c.number === "C01")!.body).toContain("potwierdzone");
    // Raz rozstrzygnięty konflikt nie wraca.
    expect(await checkSync(t.db, next, NONE)).toMatchObject({ zmian: 0, conflicts: [] });
  });

  it("nie rusza tego, co dodała rodzina, i nie przywraca tego, co usunęła", async () => {
    await send(folder());
    const extra = randomUUID();
    await site([
      { op: "create", entity: "person", id: extra, data: { givenNames: ["Zofia"], surname: "Dodana" } },
      { op: "create", entity: "event", data: { personId: id(JAN), type: "praca", dateYear: 1930 } },
    ]);
    const c2 = (await t.db.select().from(curiosities)).find((c) => c.number === "C02")!;
    await site({ op: "delete", entity: "curiosity", id: c2.id });
    const check = await checkSync(t.db, folder(), NONE);
    expect(check).toMatchObject({ zmian: 0, conflicts: [], removals: [] });
    const copy = await siteCopy(t.db);
    expect(copy.zmianyRodziny.map((z) => [z.rodzaj, z.co])).toEqual(expect.arrayContaining([["dodane", "Zofia Dodana"], ["dodane", "Praca — Jan Testowy"], ["usunięte", "Ciekawostka C02"]]));
    expect(copy.zmianyRodziny).toHaveLength(3);
    expect(copy.gedcom).toContain("Dodana");
  });

  it("osoba znikła bez wpisu w wycofane.csv → zostaje z ostrzeżeniem; plik i ciekawostkę usuwa dopiero decyzja", async () => {
    await send(folder());
    const less = folder({ ged: ged(people().filter((p) => p.n !== ADAM), [{ ...family, c: [] }]), pliki: ["zrodla/zdjecia/ksiega.png;;zdjęcie;;Przejrzana księga;;"], ciekawostki: ["C02;;Spis z 1900 r.;;do sprawdzenia"] });
    const check = await checkSync(t.db, less, NONE);
    expect(check.vanished.map((v) => v.key).sort()).toEqual([id(ADAM), "C01", PLIK].sort());
    expect(check.zmian).toBe(0);
    expect(check.removals).toEqual([]);
    await send(less, { conflicts: {}, remove: ["C01", PLIK] });
    expect((await person(ADAM)).deletedAt).toBeNull();
    expect((await t.db.select().from(media).where(isNull(media.deletedAt))).map((m) => m.kind)).toEqual(["rodzinne"]);
    expect((await checkSync(t.db, less, NONE)).vanished.map((v) => v.key)).toEqual([id(ADAM)]);
  });

  it("wycofany _UID: wszystko przechodzi na następcę, także dopiski rodziny", async () => {
    const DUP = 4;
    await send(folder({ ged: ged([...people(), { n: DUP, name: "Adaś /Testowy/", lines: ["1 BIRT", "2 DATE 1912"] }], [{ ...family, c: [ADAM, DUP] }]), ciekawostki: [`C01;${uid(DUP)};O Adasiu.;;pewne`] }));
    await site([
      { op: "create", entity: "event", data: { personId: id(DUP), type: "praca", dateYear: 1935 } },
      { op: "update", entity: "person", id: id(DUP), data: { nickname: "Adaś" } },
    ]);
    const merged = folder({ wycofane: [`${uid(DUP)};${uid(7)};2026-12-24`, `${uid(7)};${uid(ADAM)};2026-12-25`], ciekawostki: [`C01;${uid(DUP)};O Adasiu.;;pewne`] });
    const check = await checkSync(t.db, merged, NONE);
    expect(check.wycofane).toBe(1);
    expect(check.warnings.join()).toContain("przydomek „Adaś”");
    await send(merged);
    expect((await person(DUP)).deletedAt).not.toBeNull();
    expect((await eventsOf(ADAM)).map((e) => e.type).sort()).toEqual(["praca", "urodzenie"]);
    expect((await t.db.select().from(curiosityPersons)).map((c) => c.personId)).toEqual([id(ADAM)]);
    expect((await t.db.select().from(unionChildren)).map((c) => c.childId)).toEqual([id(ADAM)]);
    expect(await checkSync(t.db, merged, NONE)).toMatchObject({ zmian: 0, wycofane: 0 });
  });

  it("podmieniony plik: nowa wersja, a oznaczenia i podpis rodziny zostają", async () => {
    await send(folder());
    const old = (await t.db.select().from(media)).find((m) => m.kind === "dokument")!;
    await site([
      { op: "update", entity: "media", id: old.id, data: { caption: "Podpis cioci" } },
      { op: "create", entity: "mediaTag", data: { mediaId: old.id, personId: id(ADAM), face: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 } } },
      { op: "update", entity: "person", id: id(JAN), data: { profileMediaId: old.id } },
    ]);
    const next = folder({ shas: { [PLIK]: sha("b") } });
    expect((await checkSync(t.db, next, NONE)).tally.media).toEqual({ nowe: 0, zmienione: 1, usuniete: 0 });
    await send(next);
    const now = (await t.db.select().from(media)).filter((m) => !m.deletedAt && m.kind === "dokument");
    expect(now).toHaveLength(1);
    expect(now[0]!.id).not.toBe(old.id);
    expect(now[0]!.caption).toBe("Podpis cioci");
    expect((await t.db.select().from(mediaTags)).filter((x) => x.mediaId === now[0]!.id)).toHaveLength(3);
    expect((await person(JAN)).profileMediaId).toBe(now[0]!.id);
    expect(await checkSync(t.db, next, NONE)).toMatchObject({ zmian: 0, conflicts: [] });
  });

  it("treść dokumentów: wysłanie, praca rodziny, konflikt, brak pliku tresci.csv, świadome usunięcie", async () => {
    const akt = async () => (await t.db.select().from(media)).find((m) => m.kind === "dokument" && !m.deletedAt)!;
    const latin = `${PLIK};"Anno 1885\r\n""natus"" est; Joannes";Roku 1885 urodził się Jan`;
    const first = await send(folder());
    const res = await send(folder({ tresci: [latin] }));
    expect(res.report.counts.tresci).toBe(1);
    expect(res.naStronie.tresci).toBe(1);
    expect(await akt()).toMatchObject({ transcription: 'Anno 1885\n"natus" est; Joannes', translation: "Roku 1885 urodził się Jan" });
    expect((await checkSync(t.db, folder({ tresci: [latin] }), NONE)).zmian).toBe(0);
    // Brak pliku albo wiersza niczego nie usuwa.
    for (const f of [folder(), folder({ tresci: [] })]) {
      const c = await checkSync(t.db, f, NONE);
      expect(c.zmian).toBe(0);
      expect(c.warnings.join()).toContain("nie ma go już w tresci.csv");
    }
    // Ta sama rodzina znaków końca wiersza ze strony; poprawka rodziny widoczna w całości w „ze-strony”.
    const long = `${"Wspólny początek. ".repeat(40)}Matka: Ewa`;
    await site({ op: "update", entity: "media", id: (await akt()).id, data: { translation: long } });
    expect((await siteCopy(t.db)).zmianyRodziny.find((z) => z.pole === "tłumaczenie")?.naStronie).toBe(long);
    expect((await checkSync(t.db, folder({ tresci: [latin] }), NONE)).zmian).toBe(0);
    const other = folder({ tresci: [`${PLIK};"Anno 1885\n""natus"" est; Joannes";${long.replace("Ewa", "Anna")}`] });
    const conflict = await checkSync(t.db, other, NONE);
    expect(conflict.conflicts).toHaveLength(1);
    expect(conflict.conflicts[0]!.site).toContain("Matka: Ewa"); // widać różnicę, nie wspólny początek
    expect(conflict.conflicts[0]!.folder).toContain("Matka: Anna");
    // Podmieniony skan zachowuje treść.
    await send(folder({ shas: { [PLIK]: sha("b") } }));
    expect((await akt()).translation).toBe(long);
    await send(folder({ tresci: [`${PLIK};;`], shas: { [PLIK]: sha("b") } }), { conflicts: {}, otherConflicts: "folder", remove: [] });
    expect(await akt()).toMatchObject({ transcription: null, translation: null });
    expect((await checkSync(t.db, folder({ tresci: ["zrodla/nie-ma.jpg;a;b"] }), NONE)).errors[0]).toContain("nie ma takiego pliku w pliki.csv");
    expect(first.batchId).toBeTruthy();
  });

  it("treść dopisana przez rodzinę po wysłaniu sprzed migracji 0006 jest na liście jej zmian", async () => {
    await send(folder());
    await t.db.execute(sql`update sync_runs set base = jsonb_set(base, '{media}', (select jsonb_object_agg(k, v #- '{d,transcription}' #- '{d,translation}') from jsonb_each(base -> 'media') as x(k, v)))`);
    expect(await checkSync(t.db, folder(), NONE)).toMatchObject({ zmian: 0, zapamietac: false });
    const m = (await t.db.select().from(media)).find((x) => x.kind === "dokument")!;
    await site({ op: "update", entity: "media", id: m.id, data: { transcription: "Przepisane przez ciocię" } });
    expect((await siteCopy(t.db)).zmianyRodziny).toMatchObject([{ rodzaj: "zmienione", pole: "treść dokumentu", naStronie: "Przepisane przez ciocię" }]);
  });

  it("fragmenty skanów: wysłanie, konflikt, praca rodziny, podmieniony skan, brak pliku i usunięcie", async () => {
    const rows = [`${PLIK};wpis nr 12;12,5;40;30;6`, `${PLIK};podpis ojca;60.25;80;20;10`];
    const akt = async () => (await t.db.select().from(media)).find((m) => m.kind === "dokument" && !m.deletedAt)!;
    const regions = async () => (await t.db.select().from(mediaRegions)).sort((a, b) => a.position - b.position || (a.label < b.label ? -1 : 1));
    await send(folder());
    const res = await send(folder({ fragmenty: rows }));
    expect(res.naStronie.fragmenty).toBe(2);
    expect((await regions()).map((r) => [r.label, r.rect, r.mediaId])).toEqual([
      ["wpis nr 12", { x: 0.125, y: 0.4, w: 0.3, h: 0.06 }, (await akt()).id],
      ["podpis ojca", { x: 0.6025, y: 0.8, w: 0.2, h: 0.1 }, (await akt()).id],
    ]);
    expect(await checkSync(t.db, folder({ fragmenty: rows }), NONE)).toMatchObject({ zmian: 0, zapamietac: false });

    // Rodzina zaznacza własny fragment i poprawia jeden z wysłanych — oba są w „ze-strony” w procentach jak w fragmenty.csv.
    const entry = (await regions())[0]!;
    await site([
      { op: "create", entity: "mediaRegion", data: { mediaId: entry.mediaId, label: "pieczęć", rect: { x: 0.7, y: 0.05, w: 0.123456, h: 0.1 }, position: 2 } },
      { op: "update", entity: "mediaRegion", id: entry.id, data: { rect: { x: 0.1, y: 0.4, w: 0.35, h: 0.06 } } },
    ]);
    expect((await siteCopy(t.db)).zmianyRodziny).toMatchObject([
      { rodzaj: "zmienione", co: `Fragment „wpis nr 12” na pliku ${PLIK}`, pole: "zaznaczone miejsce", naStronie: "x 10; y 40; szerokość 35; wysokość 6" },
      { rodzaj: "dodane", co: `Fragment „pieczęć” na pliku ${PLIK}`, naStronie: "x 70; y 5; szerokość 12,35; wysokość 10" },
    ]);
    expect((await checkSync(t.db, folder({ fragmenty: rows }), NONE)).zmian).toBe(0);
    const conflict = await checkSync(t.db, folder({ fragmenty: [`${PLIK};wpis nr 12;20;40;30;6`, rows[1]!] }), NONE);
    expect(conflict.conflicts).toMatchObject([{ field: "zaznaczone miejsce", site: "x 10; y 40; szerokość 35; wysokość 6", folder: "x 20; y 40; szerokość 30; wysokość 6" }]);

    // Podmieniony skan (bez fragmenty.csv w folderze): wszystkie fragmenty przechodzą na nowy plik.
    const shas = { [PLIK]: sha("b") };
    expect((await checkSync(t.db, folder({ shas }), NONE)).warnings.join()).toContain("Nie ma już pliku fragmenty.csv");
    await send(folder({ shas }));
    expect((await regions()).map((r) => [r.label, r.mediaId === entry.mediaId, (r.rect as { x: number }).x])).toEqual([["wpis nr 12", false, 0.1], ["podpis ojca", false, 0.6025], ["pieczęć", false, 0.7]]);
    expect(new Set((await regions()).map((r) => r.mediaId))).toEqual(new Set([(await akt()).id]));

    // Pusty plik: znika tylko to, czego nikt na stronie nie zmienił.
    const gone = await checkSync(t.db, folder({ fragmenty: [], shas }), NONE);
    expect(gone.removals).toEqual([`Fragment „podpis ojca” na pliku ${PLIK}`]);
    expect(gone.warnings.join()).toContain("wpis nr 12");
    const last = await send(folder({ fragmenty: [], shas }));
    expect((await regions()).map((r) => r.label)).toEqual(["wpis nr 12", "pieczęć"]);
    await undoBatch(t.db, anna, last.batchId!);
    expect(await regions()).toHaveLength(3);
  });

  it("opowieści i rozdziały: wysłanie, zmiana kolejności plików, wycofana osoba, zniknięcie z folderu", async () => {
    const KSIEGA = "zrodla/zdjecia/ksiega.png";
    const story = (o: { title?: string; files?: string; who?: number } = {}) =>
      `O1;opowieść;1885..1890;${o.title ?? "Kuźnia"};"Jan był kowalem.[[Kronika]]\r\n\r\n[plik 2]";${uid(o.who ?? ADAM)}|${uid(JAN)};${o.files ?? `${PLIK}|${KSIEGA}`};Kronika;pewne`;
    const chapter = `R1;rozdział;;Początki;"## Wieś\nTekst; ze średnikiem";;;;do sprawdzenia`;
    const one = async () => (await t.db.select().from(stories)).find((s) => s.number === "O1" && !s.deletedAt)!;
    const files = async () => (await t.db.select().from(storyMedia)).sort((a, b) => a.position - b.position).map((m) => m.mediaId);
    const res = await send(folder({ opowiesci: [story(), chapter] }));
    expect(res.naStronie.opowiesci).toBe(2);
    expect(await one()).toMatchObject({ kind: "opowiesc", title: "Kuźnia", body: "Jan był kowalem.[[Kronika]]\n\n[plik 2]", dateQualifier: "miedzy", dateYear: 1885, date2Year: 1890, certainty: "pewne" });
    expect(await t.db.select().from(storyPersons)).toHaveLength(2);
    const [akt, ksiega] = await files();
    expect(await checkSync(t.db, folder({ opowiesci: [story(), chapter] }), NONE)).toMatchObject({ zmian: 0, zapamietac: false });

    await send(folder({ opowiesci: [story({ files: `${KSIEGA}|${PLIK}`, title: "Kuźnia w Brzeźnie" }), chapter] }));
    expect(await files()).toEqual([ksiega, akt]);
    expect((await one()).title).toBe("Kuźnia w Brzeźnie");
    // Podmieniony skan: opowieść wskazuje nową wersję.
    await send(folder({ opowiesci: [story({ title: "Kuźnia w Brzeźnie" }), chapter], shas: { [PLIK]: sha("b") } }));
    expect(await files()).toHaveLength(2);
    expect(await files()).not.toContain(akt);

    // Wycofany Adam → Nowy: opowieść przechodzi na następcę.
    const NOWY = 5;
    const heir = { ged: ged([...people().filter((p) => p.n !== ADAM), { n: NOWY, name: "Adam Karol /Testowy/" }], [{ ...family, c: [NOWY] }]), wycofane: [`${uid(ADAM)};${uid(NOWY)};2026-12-24`], shas: { [PLIK]: sha("b") } };
    await send(folder({ ...heir, opowiesci: [story({ title: "Kuźnia w Brzeźnie" }), chapter] }));
    expect((await t.db.select().from(storyPersons)).map((p) => p.personId).sort()).toEqual([id(JAN), id(NOWY)]);

    // Bez pliku nic nie znika; wiersz, którego brak, tylko ostrzega; --usun usuwa.
    const none = await checkSync(t.db, folder(heir), NONE);
    expect(none).toMatchObject({ zmian: 0, vanished: [] });
    expect(none.warnings.join()).toContain("Nie ma już pliku opowiesci.csv");
    const less = folder({ ...heir, opowiesci: [chapter] });
    expect((await checkSync(t.db, less, NONE)).vanished).toEqual([{ what: "Opowieść O1 „Kuźnia w Brzeźnie”", key: "O1", removable: true }]);
    const removed = await send(less, { conflicts: {}, remove: ["O1"] });
    expect(removed.naStronie.opowiesci).toBe(1);
    expect(await t.db.select().from(storyMedia)).toHaveLength(0);
    expect((await undoBatch(t.db, anna, removed.batchId!)).ok).toBe(true);
    expect(await files()).toHaveLength(2);
  });

  it("wysłanie sprzed migracji 0007 (stan bez fragmentów i opowieści) nadal jest punktem odniesienia", async () => {
    await send(folder());
    await t.db.execute(sql`update sync_runs set base = base - 'mediaRegion' - 'story' - 'storyPerson' - 'storyMedia'`);
    const same = await checkSync(t.db, folder(), NONE);
    expect(same).toMatchObject({ zmian: 0, zapamietac: false });
    expect(same.warnings.join()).not.toContain("Nie ma już pliku");
    const old = folder(); // starszy program nie zna nowych plików
    delete old.fragmenty;
    delete old.opowiesci;
    expect((await checkSync(t.db, old, NONE)).zmian).toBe(0);
  });

  it("błędy w fragmenty.csv i opowiesci.csv są po polsku i wskazują wiersz", async () => {
    const bad = folder({
      pliki: [`${PLIK};;dokument;;Akt;;`, "zrodla/kronika.pdf;;dokument;;Kronika;;"],
      fragmenty: ["zrodla/nie-ma.jpg;a;1;1;1;1", "zrodla/kronika.pdf;b;1;1;1;1", `${PLIK};c;90;10;20;5`, `${PLIK};d;x;1;1;1`, `${PLIK};e;1;1;1;1`, `${PLIK};e;2;2;2;2`, `${PLIK};;1;1;1;1`],
      opowiesci: [`O1;bajka;;T;x;;;;pewne`, `O2;opowieść;1885-13;T;x;${uid(77)};;;pewne`, `O3;opowieść;;T;[plik 2];;${PLIK};;pewne`, `O4;opowieść;;;x;;;;pewne`, `O5;rozdział;;T;x;;zrodla/nie-ma.jpg;;pewne`, `O6;rozdział;;T;x;;${PLIK}|${PLIK};;pewne`, `O7;rozdział;;T;x;;;;chyba`, `O7;rozdział;;T;x;;;;pewne`, `O7;rozdział;;T;x;;;;pewne`],
    });
    const { errors } = await checkSync(t.db, bad, NONE);
    for (const part of ["zrodla/nie-ma.jpg „a”: nie ma takiego pliku", "nie na PDF", "„c”: położenie podaj w procentach", "„d”: położenie", "„e”: ten plik ma już fragment", "brak nazwy fragmentu", "O1: rodzaj „bajka”", "1885-13", "nie ma w rodzina.ged osoby", "O3: w treści jest [plik 2], a w kolumnie „pliki” jest ich 1", "O4: brak tytułu", "O5: pliku zrodla/nie-ma.jpg nie ma", "O6: ten sam plik", "O7: pewność „chyba”", "O7: brak numeru albo numer się powtarza"]) {
      expect(errors.join("\n")).toContain(part);
    }
    expect(errors).toHaveLength(15);
  });

  it("ciekawość: ocena 1–5 z nieobowiązkowej kolumny; bez kolumny zostaje, puste pole ją usuwa", async () => {
    const H = "stały numer;_UID osoby;treść;źródło;pewność;ciekawość\n";
    const rows = (a: string, b: string) => ({ ...folder(), ciekawostki: `${H}C01;;Pierwsza.;;pewne;${a}\nC02;;Druga.;;pewne;${b}\n` });
    const marks = async () => (await t.db.select().from(curiosities).orderBy(curiosities.number)).map((c) => c.interest);
    expect((await checkSync(t.db, rows("6", ""), NONE)).errors.join()).toContain("ciekawość „6” (dozwolone: od 1 do 5");
    const { report } = await send(rows("5", ""));
    expect(report.warnings.join()).toContain("bez oceny w kolumnie „ciekawość” (na stronie będą na końcu listy): C02.");
    expect(await marks()).toEqual([5, null]);
    // Folder bez kolumny (stary układ) nie kasuje ocen.
    const without = { ...folder(), ciekawostki: H.replace(";ciekawość", "") + "C01;;Pierwsza.;;pewne\nC02;;Druga.;;pewne\n" };
    expect(await checkSync(t.db, without, NONE)).toMatchObject({ errors: [], zmian: 0 });
    await send(rows("", "3"));
    expect(await marks()).toEqual([null, 3]);
    // Wysłanie sprzed dodania kolumny: baza porównania nie zna ocen.
    await t.db.execute(sql`update sync_runs set base = jsonb_set(base, '{curiosity}', (select jsonb_object_agg(k, v #- '{d,interest}') from jsonb_each(base -> 'curiosity') as x(k, v)))`);
    await t.db.execute(sql`update curiosities set interest = null`);
    expect(await checkSync(t.db, without, NONE)).toMatchObject({ errors: [], conflicts: [], zmian: 0 });
  });

  it("źródła: nazwa pliku staje się odnośnikiem do dokumentu na stronie, brakujące odnośniki są wymienione", async () => {
    const input = (source: string, body = "Treść.") =>
      folder({ pliki: [`${PLIK};;dokument;;Akt urodzenia;Księga urodzeń 1885;https://example.org/akt`], ciekawostki: [`C01;;"${body}";"${source}";pewne`, `C02;;Druga.;Relacja ustna;pewne`], opowiesci: [`O1;opowieść;;T;"Tekst[[zob. ${PLIK}]]";;;C01;pewne`] });
    const bad = await checkSync(t.db, input("[Akt](zrodla/nie-ma.jpg)"), NONE);
    expect(bad.errors).toEqual([]);
    expect(bad.warnings.join("\n")).toContain("ciekawostki.csv, C01: odnośnik „zrodla/nie-ma.jpg” nie prowadzi");
    expect(bad.warnings.join("\n")).toContain("Źródła bez odnośnika (na stronie będą samym tekstem): C01, C02.");
    const good = input("Księga urodzeń 1885, akt 3");
    expect((await checkSync(t.db, good, NONE)).warnings.join("\n")).toContain("samym tekstem): C02.");
    await send(good);
    const akt = (await t.db.select().from(media)).find((m) => m.caption === "Akt urodzenia")!;
    const links = async () => loadLinks(t.db, ["Księga urodzeń 1885, akt 3", `zob. ${PLIK}`, "C01, O1, C09"]);
    expect(await links()).toMatchObject({
      "Księga urodzeń 1885": { kind: "plik", id: akt.id, label: null },
      [PLIK]: { kind: "plik", id: akt.id, label: "Akt urodzenia" },
      C01: { kind: "strona", href: "/ciekawostki#C01" },
      O1: { kind: "strona", href: "/os-czasu#O1" },
    });
    expect(await links()).not.toHaveProperty("C09");
    // Usunięty na stronie plik i ciekawostka przestają być celem (spis w pamięci się odświeża).
    await site([{ op: "delete", entity: "media", id: akt.id }]);
    expect(Object.keys(await links()).sort()).toEqual(["C01", "O1"]);
  });

  it("wysłanie sprzed dodania kolumny cofa się bez fałszywego konfliktu", async () => {
    const res = await send(folder());
    // Wpis w historii z czasów, gdy tabela nie miała jeszcze tych kolumn. (Historia jest zwykłą tabelą.)
    await t.db.execute(sql`update change_log set after = after - 'transcription' - 'translation' where entity_type = 'media'`);
    expect((await undoBatch(t.db, anna, res.batchId!)).ok).toBe(true);
  });

  it("cofnięte wysłanie nie zostawia śladu i można wysłać jeszcze raz", async () => {
    const first = await send(folder());
    const undo = await undoBatch(t.db, anna, first.batchId!);
    expect(undo.ok).toBe(true);
    expect(await t.db.select().from(persons)).toHaveLength(0);
    const again = await checkSync(t.db, folder(), NONE);
    expect(again.tally.person?.nowe).toBe(3);
    expect(again.doWgrania).toEqual([]); // pliki czekają w magazynie
    await send(folder());
    const changed = folder({ ged: ged(people({ [JAN]: { name: "Jan Piotr /Testowy/", lines: janLines } }), [family]) });
    const second = await send(changed);
    await undoBatch(t.db, anna, second.batchId!);
    expect((await person(JAN)).givenNames).toEqual(["Jan"]);
    expect((await checkSync(t.db, changed, NONE)).tally.person?.zmienione).toBe(1);
  });

  it("błędy folderu blokują zapis z czytelnym komunikatem", async () => {
    const bad = folder({ pliki: [`brak.jpg;${uid(77)};obrazek;1885-13;x;;`], ciekawostki: ["C01;;Treść;;chyba"], wycofane: [`${uid(JAN)};;2026-12-24`] });
    bad.files = [];
    const res = await checkSync(t.db, bad, NONE);
    const text = res.errors.join("\n");
    for (const part of ["jej _UID jest w wycofane.csv", "nie ma w rodzina.ged osoby", "nie ma takiego pliku", "obrazek", "1885-13", "chyba"]) expect(text).toContain(part);
    await setSetting(t.db, "sample_data", true);
    expect((await checkSync(t.db, folder(), NONE)).errors[0]).toContain("dane przykładowe");
    expect(await t.db.select().from(persons)).toHaveLength(0);
  });

  it("plan zmieniony po sprawdzeniu nie zostanie zapisany", async () => {
    await send(folder());
    const next = folder({ ged: ged(people({ [ADAM]: { name: "Adam Karol /Testowy/" } }), [family]) });
    const check = await checkSync(t.db, next, NONE);
    await site({ op: "update", entity: "person", id: id(ADAM), data: { givenNames: ["Adaś"] } });
    const res = await runSync(t.db, next, NONE, check.odcisk);
    expect(res.ok).toBe(false);
    expect((await person(ADAM)).givenNames).toEqual(["Adaś"]);
  });

  it("klucz: tylko aktualny działa, w bazie jest sam skrót", async () => {
    const key = await createSyncKey(t.db);
    expect(await checkSyncKey(t.db, `Bearer ${key}`)).toBe(true);
    expect(await checkSyncKey(t.db, `Bearer ${key.slice(0, -1)}x`)).toBe(key.endsWith("x"));
    expect(await checkSyncKey(t.db, null)).toBe(false);
    const other = await createSyncKey(t.db);
    expect(await checkSyncKey(t.db, `Bearer ${key}`)).toBe(false);
    await disableSyncKey(t.db);
    expect(await checkSyncKey(t.db, `Bearer ${other}`)).toBe(false);
  });

  it("zdjęcia są zapisywane bez danych EXIF, a wgranie nie tworzy jeszcze pliku na stronie", async () => {
    const mediaId = randomUUID();
    const withGps = await sharp(jpg).withExif({ IFD0: { Copyright: "tajne" } }).jpeg().toBuffer();
    await storeImage(t.db, store, mediaId, new Uint8Array(withGps), false);
    const saved = await store.read(`m/${mediaId}/plik.webp`);
    expect((await sharp(saved!).metadata()).exif).toBeUndefined();
    expect(await t.db.select().from(syncFiles)).toHaveLength(1);
    expect(await t.db.select().from(media)).toHaveLength(0);
    expect(await t.db.select().from(unions)).toHaveLength(0);
  });

  describe("audyt E8: praca rodziny nie ginie po cichu", () => {
    const DUP = 4;
    const dupPeople = [...people(), { n: DUP, name: "Adas /Testowy/", lines: ["1 BIRT", "2 DATE 1912"] }];
    const withDup = { ged: ged(dupPeople, [{ ...family, c: [ADAM, DUP] }]) };
    const moment = async () => {
      await new Promise((r) => setTimeout(r, 30));
      const at = new Date();
      await new Promise((r) => setTimeout(r, 30));
      return at;
    };

    it("po „Przywróć stan z dnia…” folder wysyła się od nowa, a po cofnięciu przywrócenia nie ma nic do zmiany", async () => {
      await send(folder());
      const at = await moment();
      const changed = folder({ ged: ged([...people({ [JAN]: { name: "Jan Piotr /Testowy/", lines: janLines } }), { n: 5, name: "Nowa /Osoba/" }], [family]) });
      await send(changed);
      const back = await restoreToTime(t.db, anna, at, "x");
      expect((await person(JAN)).givenNames).toEqual(["Jan"]);
      expect((await checkSync(t.db, changed, NONE)).tally.person).toMatchObject({ nowe: 1, zmienione: 1 });
      await undoBatch(t.db, anna, back.batchId);
      expect((await checkSync(t.db, changed, NONE)).zmian).toBe(0);
      const again = await restoreToTime(t.db, anna, at, "x");
      expect(again.entries.length).toBeGreaterThan(0);
      await send(changed);
      expect((await person(JAN)).givenNames).toEqual(["Jan", "Piotr"]);
      expect((await checkSync(t.db, changed, NONE)).zmian).toBe(0);
    });

    it("„Przywróć stan z dnia…” działa po podmianie pliku i da się cofnąć", async () => {
      await send(folder());
      const at = await moment();
      await send(folder({ shas: { [PLIK]: sha("b") } }));
      const now = (await t.db.select().from(media)).filter((m) => !m.deletedAt).map((m) => m.id).sort();
      const back = await restoreToTime(t.db, anna, at, "x");
      expect(await t.db.select().from(media)).toHaveLength(2);
      expect((await undoBatch(t.db, anna, back.batchId)).ok).toBe(true);
      expect((await t.db.select().from(media)).filter((m) => !m.deletedAt).map((m) => m.id).sort()).toEqual(now);
    });

    it("wycofanie z następcą: podgląd mówi wprost, co zniknie; ramka twarzy przechodzi na następcę", async () => {
      const pliki = [`${PLIK};${uid(DUP)};dokument;;x;;`];
      await send(folder({ ...withDup, pliki }));
      const ev = (await eventsOf(DUP))[0]!;
      const tag = (await t.db.select().from(mediaTags))[0]!;
      const face = { x: 0.1, y: 0.1, w: 0.2, h: 0.2 };
      await site([
        { op: "update", entity: "event", id: ev.id, data: { dateYear: 1914, description: "wg księgi chrztów" } },
        { op: "update", entity: "mediaTag", id: tag.id, data: { face } },
      ]);
      const merged = folder({ pliki, wycofane: [`${uid(DUP)};${uid(ADAM)};x`] });
      const check = await checkSync(t.db, merged, NONE);
      const text = check.warnings.join("\n");
      expect(text).toContain("wg księgi chrztów");
      expect(text).toContain("ZNIKNIE");
      expect(text).not.toContain("zostaje");
      await send(merged);
      expect(await t.db.select().from(mediaTags)).toMatchObject([{ personId: id(ADAM), face }]);
    });

    it("wycofanie bez następcy: o dopiskach rodziny decyduje właściciel", async () => {
      await send(folder(withDup));
      await site({ op: "create", entity: "event", data: { personId: id(DUP), type: "praca", dateYear: 1935, description: "Wspomnienie cioci" } });
      const next = folder({ wycofane: [`${uid(DUP)};;x`] });
      const check = await checkSync(t.db, next, NONE);
      expect(check.conflicts).toHaveLength(1);
      await expect(send(next)).rejects.toThrow("konflikty");
      await send(next, { ...NONE, conflicts: { [check.conflicts[0]!.code]: "strona" } });
      expect((await person(DUP)).deletedAt).toBeNull();
      expect(await eventsOf(DUP)).toHaveLength(2);
      await send(next, { ...NONE, conflicts: { [(await checkSync(t.db, next, NONE)).conflicts[0]!.code]: "folder" } });
      expect((await person(DUP)).deletedAt).not.toBeNull();
    });

    it("następca usunięty na stronie: druga osoba nie znika bez pytania", async () => {
      await send(folder(withDup));
      const uc = (await t.db.select().from(unionChildren)).find((x) => x.childId === id(ADAM))!;
      await site([{ op: "delete", entity: "unionChild", id: uc.id }, { op: "delete", entity: "person", id: id(ADAM) }]);
      const next = folder({ wycofane: [`${uid(DUP)};${uid(ADAM)};x`] });
      const check = await checkSync(t.db, next, NONE);
      expect(check.conflicts).toMatchObject([{ field: "następcę usunięto na stronie" }]);
      await send(next, { ...NONE, otherConflicts: "strona" });
      expect((await person(DUP)).deletedAt).toBeNull();
    });

    it("zdarzenie, do którego rodzina coś dołączyła, zostaje, choć znikło z folderu", async () => {
      await send(folder());
      const ev = (await eventsOf(EWA)).find((e) => e.dateYear === 1910)!;
      await site({ op: "update", entity: "media", id: (await t.db.select().from(media))[0]!.id, data: { eventId: ev.id } });
      const next = folder({ ged: ged(people({ [EWA]: { lines: ["1 RESI", "2 DATE 1920", "2 PLAC Kościan"] } }), [family]) });
      expect((await send(next)).report.warnings.join()).toContain("coś do tego dodała");
      expect((await eventsOf(EWA)).map((e) => e.dateYear).sort()).toEqual([1910, 1920]);
    });

    it("poprawiony pobyt nie przejmuje dopisku innego pobytu", async () => {
      await send(folder());
      const poznan = (await eventsOf(EWA)).find((e) => e.dateYear === 1910)!;
      await site({ op: "update", entity: "event", id: poznan.id, data: { description: "U wujka w Poznaniu" } });
      await send(folder({ ged: ged(people({ [EWA]: { lines: ["1 RESI", "2 DATE 1921", "2 PLAC Kościan"] } }), [family]) }));
      expect((await eventsOf(EWA)).map((e) => [e.dateYear, e.description]).sort()).toEqual([[1910, "U wujka w Poznaniu"], [1921, null]]);
    });

    it("zmiana rodziny zapisana między sprawdzeniem planu a zapisem nie zostanie nadpisana", async () => {
      await send(folder());
      const next = folder({ ged: ged(people({ [ADAM]: { name: "Adam Karol /Testowy/", lines: ["1 BIRT", "2 DATE 1912"] } }), [family]) });
      const { odcisk } = await checkSync(t.db, next, NONE);
      const db = new Proxy(t.db, {
        get(o, k) {
          if (k === "transaction")
            return async (fn: Parameters<typeof o.transaction>[0]) => {
              await site({ op: "update", entity: "person", id: id(ADAM), data: { givenNames: ["Adaś"] } });
              return o.transaction(fn);
            };
          const v = Reflect.get(o, k) as unknown;
          return typeof v === "function" ? (v.bind(o) as unknown) : v;
        },
      });
      expect(await runSync(db, next, NONE, odcisk)).toMatchObject({ ok: false, error: expect.stringContaining("ktoś zmienił dane") });
      expect((await person(ADAM)).givenNames).toEqual(["Adaś"]);
    });

    it("rozstrzygnięty konflikt nadal widać w podsumowaniu, razem z obiema wersjami", async () => {
      await send(folder());
      await site({ op: "update", entity: "person", id: id(JAN), data: { bio: "Notatka rodziny" } });
      const next = folder({ ged: ged(people({ [JAN]: { lines: [...janLines.filter((l) => !l.startsWith("1 NOTE")), "1 NOTE Inna."] } }), [family]) });
      const check = await checkSync(t.db, next, { ...NONE, otherConflicts: "folder" });
      expect(check.resolved).toMatchObject([{ site: "Notatka rodziny", decision: "folder" }]);
    });

    it("sprzątanie nie kasuje plików, gdy baza jest pusta (odtworzona albo nie ta)", async () => {
      await send(folder());
      const before = (await store.listMediaFolders()).length;
      await truncateGenealogy(t.db);
      const res = await purgeTrash(t.db, store, new Date(Date.now() + 40 * 86400_000));
      expect(res).toMatchObject({ orphans: 0, skipped: before });
      expect(await store.listMediaFolders()).toHaveLength(before);
    });
  });
});
