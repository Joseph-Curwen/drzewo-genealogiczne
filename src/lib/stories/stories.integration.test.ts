/** Opowieści, rozdziały kroniki, fragmenty skanów i pliki z miejsc na prawdziwym Postgresie (TEST_DATABASE_URL). */
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applyChange, undoBatch } from "@/lib/changes";
import type { Db } from "@/lib/db";
import { mediaRegions } from "@/lib/db/schema";
import { testDb, truncateGenealogy } from "@/lib/db/test-utils";
import { loadGallery, loadPlaceFiles } from "@/lib/media/queries";
import { getPersonDetails } from "@/lib/persons/details";
import { sampleId as id, seedDatabase } from "@/lib/seed";
import { byDecade, filterStories, storyUrl } from "./model";
import { countStories, loadChapters, loadStories } from "./queries";

const url = process.env.TEST_DATABASE_URL;
const anna = { role: "editor" as const, editorName: "Anna", sessionId: null };

describe.skipIf(!url)("opowieści i fragmenty (baza)", () => {
  let db: Db;
  let end: () => Promise<void>;
  const FILES = ["00000000-0000-4000-8000-00000000f001", "00000000-0000-4000-8000-00000000f002", "00000000-0000-4000-8000-00000000f003"] as const;
  const story = async (number: string, kind: "opowiesc" | "rozdzial", title: string, x: { year?: number; body?: string; persons?: string[]; files?: string[] } = {}) => {
    const sid = crypto.randomUUID();
    await applyChange(
      db,
      anna,
      [
        { op: "create", entity: "story", id: sid, data: { number, kind, title, body: x.body ?? "Treść.", dateYear: x.year ?? null, certainty: "pewne" } },
        ...(x.persons ?? []).map((personId) => ({ op: "create" as const, entity: "storyPerson" as const, data: { storyId: sid, personId } })),
        ...(x.files ?? []).map((mediaId, position) => ({ op: "create" as const, entity: "storyMedia" as const, data: { storyId: sid, mediaId, position } })),
      ],
      { label: "wyslac|test" },
    );
    return sid;
  };

  beforeAll(async () => {
    ({ db, end } = testDb());
    await truncateGenealogy(db);
    await seedDatabase(db);
    for (const [i, f] of FILES.entries()) {
      await db.execute(sql`insert into media (id, kind, mime_type, storage_path, thumb_path, caption, place_id, date_qualifier, date_year)
        values (${f}, 'dokument', ${i === 2 ? "application/pdf" : "image/webp"}, ${`m/${f}/plik.webp`}, ${i === 1 ? null : `m/${f}/miniatura.webp`}, ${`Akt ${i + 1}`}, ${i === 0 ? id("place:brzezno") : null}, 'dokladna', ${1890 - i})`);
    }
  });
  afterAll(async () => {
    await end?.();
  });

  it("opowieści wg daty, rozdziały wg numeru, pliki zachowują numery z tekstu także po usunięciu jednego", async () => {
    await story("O2", "opowiesc", "Późniejsza", { year: 1912, persons: [id("p01"), id("p03")] });
    await story("O1", "opowiesc", "Bez daty");
    await story("O10", "opowiesc", "Kuźnia w Brzeźnie", { year: 1885, body: "Żelazo **z huty**[[Kronika]].\n\n[plik 3]", persons: [id("p01")], files: [...FILES] });
    for (const n of ["R10", "R2", "R1"]) await story(n, "rozdzial", `Rozdział ${n}`, { files: n === "R2" ? [FILES[1], FILES[2]] : [] });

    const list = await loadStories(db, "opowiesc");
    expect(list.map((s) => s.number)).toEqual(["O10", "O2", "O1"]);
    expect(byDecade(list).map((g) => [g.decade, g.items.length])).toEqual([[1880, 1], [1910, 1], [null, 1]]);
    expect(list[0]!.files.map((f) => [f.n, f.media.caption])).toEqual([[1, "Akt 1"], [2, "Akt 2"], [3, "Akt 3"]]);
    expect(list[0]!.persons).toMatchObject([{ id: id("p01") }]);
    expect(filterStories(list, "zelazo 1885").map((s) => s.number)).toEqual(["O10"]);
    expect(filterStories(list, "zolkiewsk").map((s) => s.number)).toEqual(["O10", "O2"]);

    const chapters = await loadChapters(db);
    expect(chapters.map((c) => [c.number, c.cover])).toEqual([["R1", null], ["R2", FILES[2]], ["R10", null]]); // okładka: pierwszy plik z miniaturą
    expect(await loadStories(db, "rozdzial", "R2")).toHaveLength(1);
    expect(await loadStories(db, "rozdzial", "O10")).toHaveLength(0); // opowieść nie jest rozdziałem
    expect(storyUrl(chapters[0]!)).toBe("/kronika/R1");

    await db.execute(sql`update media set deleted_at = now() where id = ${FILES[1]}`);
    expect((await loadStories(db, "opowiesc"))[0]!.files.map((f) => f.n)).toEqual([1, 3]);
    await db.execute(sql`update media set deleted_at = null where id = ${FILES[1]}`);
  });

  it("karta osoby: jej opowieści i rozdziały; usunięta opowieść i osoba znikają", async () => {
    const chapter = await story("R3", "rozdzial", "O Antonim", { persons: [id("p01")] });
    const titles = async () => (await getPersonDetails(db, id("p01")))!.stories.map((s) => s.title);
    expect(await titles()).toEqual(["Kuźnia w Brzeźnie", "Późniejsza", "O Antonim"]);
    const before = await countStories(db, "rozdzial");
    await applyChange(db, anna, [{ op: "delete", entity: "story", id: chapter }], { label: "usunac|test" });
    expect(await titles()).toEqual(["Kuźnia w Brzeźnie", "Późniejsza"]);
    expect(await countStories(db, "rozdzial")).toBe(before - 1);
    await db.execute(sql`update persons set deleted_at = now() where id = ${id("p03")}`);
    expect((await loadStories(db, "opowiesc")).find((s) => s.number === "O2")!.persons.map((p) => p.id)).toEqual([id("p01")]);
    await db.execute(sql`update persons set deleted_at = null where id = ${id("p03")}`);
  });

  it("fragment skanu: dodanie, zły prostokąt, kolejność w galerii, cofnięcie", async () => {
    const add = (label: string, position: number, rect = { x: 0.1, y: 0.2, w: 0.5, h: 0.05 }) =>
      applyChange(db, anna, [{ op: "create", entity: "mediaRegion", data: { mediaId: FILES[0], label, rect, position } }], { label: "dodac|fragment" });
    await add("drugi", 1);
    const last = await add("pierwszy", 0);
    await expect(add("poza skanem", 2, { x: 0.8, y: 0, w: 0.3, h: 0.1 })).rejects.toThrow();
    await expect(add(" ", 2)).rejects.toThrow();
    const regions = async () => (await loadGallery(db)).find((m) => m.id === FILES[0])!.regions.map((r) => r.label);
    expect(await regions()).toEqual(["pierwszy", "drugi"]);
    expect((await undoBatch(db, anna, last.batchId)).ok).toBe(true);
    expect(await regions()).toEqual(["drugi"]);
    expect(await db.select().from(mediaRegions)).toHaveLength(1);
  });

  it("pliki z miejsca: przypisane wprost do miejsca albo do zdarzenia w tym miejscu; bez kosza", async () => {
    const [row] = await db.execute<{ id: string; place_id: string }>(sql`select id, place_id from events where place_id is not null and place_id <> ${id("place:brzezno")} limit 1`);
    await db.execute(sql`insert into citations (id, media_id, event_id) values (gen_random_uuid(), ${FILES[2]}, ${row!.id})`);
    expect((await loadPlaceFiles(db, [id("place:brzezno")])).map((f) => f.id)).toEqual([FILES[0]]);
    const other = await loadPlaceFiles(db, [row!.place_id]);
    expect(other.map((f) => f.id)).toEqual([FILES[2]]);
    expect(other[0]!.eventIds).toContain(row!.id);
    expect(await loadPlaceFiles(db, [])).toEqual([]);
    await db.execute(sql`update media set deleted_at = now() where id = ${FILES[0]}`);
    expect(await loadPlaceFiles(db, [id("place:brzezno")])).toEqual([]);
    await db.execute(sql`update media set deleted_at = null where id = ${FILES[0]}`);
  });
});
