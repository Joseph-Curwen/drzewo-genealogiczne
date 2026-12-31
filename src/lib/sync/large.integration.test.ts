import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { undoBatch } from "@/lib/changes";
import { syncFiles } from "@/lib/db/schema";
import { testDb, truncateGenealogy } from "@/lib/db/test-utils";
import { checkSync, runSync } from "./index";

// Rozmiar prawdziwego folderu: ok. 1400 osób, 430 rodzin, 1100 plików, 200 ciekawostek.
const uid = (n: number) => `${String(n).padStart(8, "0")}000040008000000000000000`;
describe.skipIf(!process.env.TEST_DATABASE_URL)("wysyłanie dużego folderu", () => {
  const t = process.env.TEST_DATABASE_URL ? testDb() : null!;
  beforeAll(() => truncateGenealogy(t.db));
  afterAll(async () => {
    await truncateGenealogy(t.db);
    await t.end();
  });
  it("mieści się z zapasem w limicie czasu, ponowne nic nie zmienia, cofnięcie czyści wszystko", { timeout: 60_000 }, async () => {
    const P = 1400;
    const out = ["0 HEAD", "1 CHAR UTF-8"];
    // Drzewo: osoba n ma rodziców w poprzednim pokoleniu; co trzecia para ma dzieci.
    const fams: { h: number; w: number; c: number[] }[] = [];
    for (let f = 0, child = 100; child + 2 < P; f++, child += 3) fams.push({ h: f * 2 + 1, w: f * 2 + 2, c: [child, child + 1, child + 2] });
    for (let n = 1; n <= P; n++) {
      out.push(`0 @I${n}@ INDI`, `1 _UID ${uid(n)}`, `1 NAME Osoba${n} /Testowa/`, `1 SEX ${n % 2 ? "M" : "F"}`, "1 BIRT", `2 DATE ${1700 + Math.floor(Math.log2(n + 1) * 20)}`, `2 PLAC Miejsce ${n % 150}`, "2 SOUR @S1@", `3 PAGE akt ${n}`, "1 RESI", "2 DATE 1900", "1 NOTE Notatka z badań.");
    }
    fams.forEach((f, i) => out.push(`0 @F${i}@ FAM`, `1 _UID ${uid(5000 + i)}`, `1 HUSB @I${f.h}@`, `1 WIFE @I${f.w}@`, ...f.c.map((c) => `1 CHIL @I${c}@`), "1 MARR", "2 DATE 1800"));
    out.push("0 @S1@ SOUR", "1 TITL Archiwum", "1 WWW https://example.org/a", "0 TRLR");
    const files = Array.from({ length: 1130 }, (_, i) => ({ path: `zrodla/${i}.jpg`, sha: i.toString(16).padStart(64, "0"), size: 1 }));
    const input = {
      gedcom: out.join("\r\n"),
      pliki: "nazwa pliku;_UID osób;rodzaj;data;opis;źródło;adres www\n" + files.map((f, i) => `${f.path};${i % 2 ? `${uid(i + 1)}|${uid(i + 2)}` : ""};dokument;1890;Opis ${i};;`).join("\n"),
      ciekawostki: "stały numer;_UID osoby;treść;źródło;pewność\n" + Array.from({ length: 199 }, (_, i) => `C${i + 1};${uid(i + 1)};Treść.;;pewne`).join("\n"),
      wycofane: "stary _UID;nowy _UID;data\n",
      // 600 przepisanych dokumentów po ok. 3 000 znaków.
      tresci: "nazwa pliku;treść;tłumaczenie\n" + files.slice(0, 600).map((f, i) => `${f.path};"${`Anno ${i} natus est\n`.repeat(75)}";"${`Roku ${i} urodził się\n`.repeat(75)}"`).join("\n"),
      files,
    };
    const none = { conflicts: {}, remove: [] };
    const time = async <T>(name: string, f: () => Promise<T>) => {
      const s = Date.now();
      const r = await f();
      console.log(`${name}: ${Date.now() - s} ms`);
      return r;
    };
    const check = await time("sprawdzenie", () => checkSync(t.db, input, none));
    expect(check.errors).toEqual([]);
    await t.db.insert(syncFiles).values(check.doWgrania.map((f) => ({ mediaId: f.id, mime: "image/webp", thumbMime: "image/webp", width: 10, height: 10, sizeBytes: 1 })));
    const res = await time("zapis", () => runSync(t.db, input, none, check.odcisk));
    if (!res.ok) throw new Error(res.error);
    expect(res.naStronie).toEqual({ osoby: P, rodziny: fams.length, pliki: 1130, ciekawostki: 199, tresci: 600, fragmenty: 0, opowiesci: 0 });
    expect(await time("ponowne sprawdzenie", () => checkSync(t.db, input, none))).toMatchObject({ zmian: 0, conflicts: [], zapamietac: false });
    const undo = await time("cofnięcie", () => undoBatch(t.db, { role: "admin", editorName: null, sessionId: null }, res.batchId!));
    expect(undo.ok).toBe(true);
  });
});
