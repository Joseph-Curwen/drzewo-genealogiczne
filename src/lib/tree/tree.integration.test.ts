/**
 * Dane drzewa i karta osoby na prawdziwym Postgresie (TEST_DATABASE_URL). Bez zmiennej — pominięte.
 */
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db";
import { testDb, truncateGenealogy } from "@/lib/db/test-utils";
import { computeLayout } from "@/lib/layout";
import { getPersonDetails } from "@/lib/persons/details";
import { getPersonEditData } from "@/lib/persons/edit-data";
import { sampleId, seedDatabase } from "@/lib/seed";
import { toLayoutInput } from "./model";
import { loadTree } from "./queries";
import { buildIndex, focusSet, searchIndex, searchPersons } from "./relations";

const url = process.env.TEST_DATABASE_URL;
const id = sampleId;

describe.skipIf(!url)("drzewo i karta osoby (baza)", () => {
  let db: Db;
  let end: () => Promise<void>;

  beforeAll(async () => {
    ({ db, end } = testDb());
    await truncateGenealogy(db);
    await seedDatabase(db);
  });
  afterAll(async () => {
    await end?.();
  });

  it("loadTree: wszystkie osoby, związki i dzieci; daty i miejsca", async () => {
    const tree = await loadTree(db);
    expect(tree.persons).toHaveLength(37);
    expect(tree.unions).toHaveLength(16);
    const antoni = tree.persons.find((p) => p.id === id("p01"))!;
    expect(antoni.birth).toEqual({ date: expect.objectContaining({ year: 1852, month: 3, day: 12 }), place: "Brzeźno" });
    expect(antoni.living).toBe(false);
    const piotr = tree.persons.find((p) => p.id === id("p26"))!;
    expect(piotr.living).toBe(true);
    // Koniec 1. małżeństwa Antoniego = śmierć Marianny (sierpień 1884).
    const u01 = tree.unions.find((u) => u.id === id("u01"))!;
    expect(u01.end).toMatchObject({ year: 1884, month: 8 });
    // Układ liczy się na tych danych bez błędów.
    const layout = computeLayout(toLayoutInput(tree));
    expect(layout.nodes.filter((n) => n.kind === "person")).toHaveLength(37);
  });

  it("loadTree: liczba ciekawostek przy osobie (żarówka); ciekawostki w koszu się nie liczą", async () => {
    await db.execute(sql`insert into curiosities (id, number, body, deleted_at) values
      ('00000000-0000-4000-8000-0000000000c1', 'C901', 'Pierwsza.', null), ('00000000-0000-4000-8000-0000000000c2', 'C902', 'W koszu.', now())`);
    await db.execute(sql`insert into curiosity_persons (curiosity_id, person_id) values
      ('00000000-0000-4000-8000-0000000000c1', ${id("p01")}), ('00000000-0000-4000-8000-0000000000c2', ${id("p01")}), ('00000000-0000-4000-8000-0000000000c2', ${id("p03")})`);
    const tree = await loadTree(db);
    expect(tree.persons.find((p) => p.id === id("p01"))!.curiosities).toBe(1);
    expect(tree.persons.find((p) => p.id === id("p03"))!.curiosities).toBeUndefined();
    await db.execute(sql`delete from curiosity_persons where curiosity_id in (select id from curiosities where number in ('C901', 'C902'))`);
    await db.execute(sql`delete from curiosities where number in ('C901', 'C902')`);
  });

  it("tryb skupienia i wyszukiwarka", async () => {
    const tree = await loadTree(db);
    const index = buildIndex(tree);
    const anc = focusSet(index, id("p26"), "przodkowie");
    // Piotr → Andrzej, Ewa → Kazimierz, Maria → … → Tomasz i Ewa Łęccy (wspólni przodkowie kuzynów — raz).
    for (const k of ["p23", "p25", "p19", "p22", "p10", "p18", "p07", "p17", "p13", "p14"]) expect(anc.persons.has(id(k))).toBe(true);
    expect(anc.persons.has(id("p24"))).toBe(false); // ciotka to nie przodek
    const desc = focusSet(index, id("p01"), "potomkowie");
    expect(desc.persons.has(id("p40"))).toBe(true); // wnuk Władysław
    expect(desc.persons.has(id("p26"))).toBe(true); // praprawnuk przez Franciszka
    const fam = focusSet(index, id("p11"), "rodzina"); // Helena: rodzeństwo przyrodnie z obu stron
    for (const k of ["p01", "p04", "p05", "p07", "p10"]) expect(fam.persons.has(id(k))).toBe(true);

    const entries = searchIndex(tree);
    expect(searchPersons(entries, "lecka").length).toBeGreaterThan(3);
    expect(searchPersons(entries, "zolkiewski antoni")).toEqual([id("p01")]);
    expect(searchPersons(entries, "kazik")).toEqual([id("p19")]);
  });

  it("getPersonDetails: zdarzenia, małżeństwa w kolejności, dzieci, grób, dowody", async () => {
    const d = (await getPersonDetails(db, id("p01")))!;
    expect(d.unions.map((u) => [u.index, u.partner?.name])).toEqual([
      [1, "Marianna Żółkiewska z d. Kowalczyk"],
      [2, "Rozalia Żółkiewska z d. Wiśniewska"],
      [3, "Agnieszka Żółkiewska z d. Nowicka"],
    ]);
    expect(d.unions[0]!.children.map((c) => c.name)).toEqual(["Jan Żółkiewski", "Katarzyna Żółkiewska"]);
    expect(d.grave).toMatchObject({ cemetery: "Cmentarz parafialny w Brzeźnie", section: "A", row: "3", number: "12", lat: 52.21622 });
    expect(d.events.map((e) => e.type)).toEqual(["urodzenie", "chrzest", "smierc", "pochowek"]);
    expect(d.sources.length).toBeGreaterThan(0);

    const helena = (await getPersonDetails(db, id("p11")))!;
    expect(helena.siblings.every((s) => s.half)).toBe(true);
    expect(helena.siblings.map((s) => s.id)).toEqual(expect.arrayContaining([id("p05"), id("p07"), id("p10")]));

    const jerzy = (await getPersonDetails(db, id("p32")))!;
    expect(jerzy.guardians.map((g) => g.id)).toEqual([id("p18")]);
    expect(jerzy.parents[0]!.persons.map((p) => p.id)).toEqual([id("p20")]);

    const magda = (await getPersonDetails(db, id("p28")))!;
    expect(magda.parents).toHaveLength(2);
    expect(magda.parents[0]!.isPrimary).toBe(true);

    expect(await getPersonDetails(db, "00000000-0000-4000-8000-000000000000")).toBeNull();
  });

  it("pewność pokrewieństwa z notatki: przy rodzicach biologicznych, a notatka do edycji zostaje cała", async () => {
    const note = "Adoptowana przez ojczyma.\n\nPewność pokrewieństwa: ojciec 75% (indeks, aktu nie widziałem (G:przykładowe,_Brzeźno,_zgony_1864/3)); matka 60% (zgodne miejsce)";
    await db.execute(sql`update persons set bio = ${note} where id = ${id("p28")}`);
    const magda = (await getPersonDetails(db, id("p28")))!;
    expect(magda.bio).toBe("Adoptowana przez ojczyma.");
    const certainties = (relation: string) => magda.parents.filter((u) => u.relation === relation).flatMap((u) => u.persons.map((p) => p.certainty?.percent));
    expect(certainties("biologiczne").sort()).toEqual([60, 75]);
    expect(magda.parents.filter((u) => u.relation !== "biologiczne").flatMap((u) => u.persons.filter((p) => p.certainty))).toEqual([]);
    expect((await getPersonEditData(db, id("p28")))!.person.bio).toBe(note);
  });

  it("numery małżeństw z dat, nie z kolejności zapisu: drzewo, karta i edycja tak samo", async () => {
    // Antoni: śluby 1875, 1885 i 1901 — w bazie zapisane w odwrotnej kolejności (jak bywa w plikach GEDCOM).
    await db.execute(sql`update unions set order_a = case id when ${id("u01")}::uuid then 3 when ${id("u03")}::uuid then 1 else order_a end where partner_a_id = ${id("p01")}`);
    try {
      const wives = [id("p02"), id("p03"), id("p04")];
      const tree = await loadTree(db);
      const numbers = ["u01", "u02", "u03"].map((u) => tree.unions.find((x) => x.id === id(u))!.orderA);
      expect(numbers).toEqual([1, 2, 3]);
      const L = computeLayout(toLayoutInput(tree));
      expect(["u01", "u02", "u03"].map((u) => L.unions.find((x) => x.id === id(u))!.label)).toEqual([1, 2, 3]);
      const card = (await getPersonDetails(db, id("p01")))!;
      expect(card.unions.map((u) => [u.index, u.partner?.id])).toEqual(wives.map((w, i) => [i + 1, w]));
      expect((await getPersonEditData(db, id("p01")))!.unions.map((u) => u.partner?.id)).toEqual(wives);
    } finally {
      await db.execute(sql`update unions set order_a = case id when ${id("u01")}::uuid then 1 when ${id("u03")}::uuid then 3 else order_a end where partner_a_id = ${id("p01")}`);
    }
  });
});
