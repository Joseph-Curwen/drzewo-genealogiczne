import { describe, expect, it } from "vitest";
import { computeGenerations, computeLayout } from "@/lib/layout";
import { buildSeedRows, sampleId as id } from "@/lib/seed";
import { generateLargeFixture } from "@/lib/seed/large";
import { treeFromSeed } from "../../../tests/support/layout-from-seed";
import { applyCollapse } from "./collapse";
import { hiddenRelatives, openKey, rangePersons, rowLabels, rowSet, type GenerationRange } from "./generations";
import { toLayoutInput, type TreeData } from "./model";
import { bloodLine, buildIndex } from "./relations";

const tree = treeFromSeed(buildSeedRows());
const index = buildIndex(tree);
const range = (k: string, up: number | null, down: number | null, open: string[] = []): GenerationRange => ({ personId: id(k), up, down, open });
const shown = (r: GenerationRange) => rangePersons(index, r)!.shown;
const keysOf = (set: Set<string>) => tree.persons.filter((p) => set.has(p.id)).length;
const cut = (t: TreeData, keep: Set<string>) => applyCollapse(t, new Set(t.persons.filter((p) => !keep.has(p.id)).map((p) => p.id)));
const parents = (x: string) => (index.parentUnions.get(x) ?? []).flatMap((u) => index.partners.get(u) ?? []);
const partners = (x: string) => (index.ownUnions.get(x) ?? []).flatMap((u) => index.partners.get(u) ?? []);

describe("ile pokoleń wokół osoby", () => {
  it("0 i 0: osoba z małżonkiem; 1 i 1: rodzice, rodzeństwo z dziećmi na tej samej głębokości, dzieci", () => {
    expect(shown(range("p19", 0, 0))).toEqual(new Set([id("p19"), id("p22")])); // Kazimierz i Maria
    const near = shown(range("p19", 1, 1));
    for (const k of ["p10", "p18", "p23", "p24"]) expect(near.has(id(k)), k).toBe(true); // rodzice i dzieci
    expect(near.has(id("p09"))).toBe(false); // dziadek
    expect(near.has(id("p26"))).toBe(false); // wnuk
    expect(near.has(id("p07"))).toBe(false); // teść — z rodziny żony
  });

  it("wszystkie pokolenia = cała rodzina krwi z małżonkami; więcej pokoleń nigdy nie zabiera osób", () => {
    let before = new Set<string>();
    for (const n of [0, 1, 2, 3, 4]) {
      const now = shown(range("p26", n, 0));
      for (const x of before) expect(now.has(x)).toBe(true);
      before = now;
    }
    expect(keysOf(shown(range("p26", null, null)))).toBeGreaterThanOrEqual(keysOf(before));
    expect(rangePersons(index, { ...range("p26", 1, 1), personId: "brak" })).toBeNull();
  });

  it("krok po kroku: plakietka z przodkami odsłania rodziców, z potomkami — dzieci", () => {
    const start = range("p19", 0, 0);
    const { shown: s0, blood } = rangePersons(index, start)!;
    const edges = hiddenRelatives(index, s0, blood);
    expect(edges.get(id("p19"))!.up).toBe(bloodLine(index, id("p19"), "przodkowie").size);
    expect(edges.get(id("p22"))!.up).toBe(bloodLine(index, id("p22"), "przodkowie").size);
    // Wspólne dzieci liczone raz, przy krewnym osoby (nie przy małżonku).
    expect(edges.get(id("p19"))!.down).toBe(bloodLine(index, id("p19"), "potomkowie").size);
    expect(edges.get(id("p22"))!.down).toBe(0);

    const up = shown({ ...start, open: [openKey(id("p22"), "gora")] });
    for (const p of parents(id("p22"))) expect(up.has(p)).toBe(true);
    expect(up.has(id("p10"))).toBe(false); // rodzice męża dalej schowani
    const down = shown({ ...start, open: [openKey(id("p19"), "dol")] });
    expect(down.has(id("p23"))).toBe(true);
    for (const p of partners(id("p23"))) expect(down.has(p)).toBe(true); // dzieci z małżonkami
    expect(down.has(id("p26"))).toBe(false); // wnuki dopiero w następnym kroku
    // Krok przy osobie, której jeszcze nie widać, czeka — kolejność zapisu nie ma znaczenia.
    expect(shown({ ...start, open: [openKey(id("p23"), "dol")] }).has(id("p26"))).toBe(false);
    expect(shown({ ...start, open: [openKey(id("p23"), "dol"), openKey(id("p19"), "dol")] }).has(id("p26"))).toBe(true);
  });

  it("odsłaniając wszystko po kolei, dochodzi się do całego drzewa i plakietki znikają", () => {
    let r = range("p26", 0, 0);
    for (let i = 0; i < 60; i++) {
      const { shown: s, blood } = rangePersons(index, r)!;
      const next = [...hiddenRelatives(index, s, blood)].flatMap(([p, e]) => [...(e.up ? [openKey(p, "gora")] : []), ...(e.down ? [openKey(p, "dol")] : [])]);
      if (!next.length) break;
      r = { ...r, open: [...r.open, ...next] };
    }
    const all = shown(r);
    // Wszyscy połączeni z tą osobą (w danych przykładowych: całe drzewo).
    expect(all.size).toBe(tree.persons.length);
  });
});

describe("pokolenia na drzewie", () => {
  const generations = computeGenerations(toLayoutInput(tree));

  it("numery pokoleń = wiersze całego drzewa, a po wycięciu części się nie zmieniają", () => {
    const L = computeLayout(toLayoutInput(tree));
    for (const n of L.nodes) if (n.personId) expect(n.row + 1).toBe(generations.get(n.personId));
    expect(L.rows.map((r) => r.generation)).toEqual(L.rows.map((_, i) => i + 1));

    const part = computeLayout(toLayoutInput(cut(tree, shown(range("p26", 1, 1))), generations));
    const me = part.nodes.find((n) => n.personId === id("p26"))!;
    expect(part.rows[me.row]!.generation).toBe(generations.get(id("p26")));
    expect(part.rows[0]!.generation).toBeGreaterThan(1);
  });

  it("osobne kawałki drzewa stoją na wysokości swoich pokoleń, puste wiersze znikają", () => {
    // Dwie pary bez wspólnych krewnych w wycinku: najstarsza i z młodszego pokolenia.
    const keep = new Set([id("p01"), id("p02"), id("p26"), ...partners(id("p26"))]);
    const L = computeLayout(toLayoutInput(cut(tree, keep), generations));
    const row = (k: string) => L.nodes.find((n) => n.personId === id(k))!.row;
    expect(row("p01")).toBe(0);
    expect(row("p26")).toBe(1);
    expect(L.rows.map((r) => r.generation)).toEqual([generations.get(id("p01")), generations.get(id("p26"))]);
    // Bez numerów (jak dawniej) obie pary w pierwszym wierszu.
    expect(new Set(computeLayout(toLayoutInput(cut(tree, keep))).nodes.map((n) => n.row))).toEqual(new Set([0]));
  });

  it("podpis: lata urodzenia; chrzest tylko, gdy nikt w wierszu nie ma daty urodzenia", () => {
    const birth = (year: number, substitute?: true) => ({ date: { qualifier: "dokladna" as const, year }, place: null, ...(substitute ? { substitute } : {}) });
    const people = (facts: (ReturnType<typeof birth> | null)[]): TreeData => ({
      ...tree,
      persons: tree.persons.slice(0, facts.length).map((p, i) => ({ ...p, birth: facts[i]! })),
      unions: [],
      children: [],
    });
    const years = (t: TreeData) => {
      const L = computeLayout(toLayoutInput(t));
      // Osoby bez powiązań to osobne drzewa — podpis bierze się z największego; tu łączymy je w jedno.
      return rowLabels({ ...L, nodes: L.nodes.map((n) => ({ ...n, component: 0 })) }, t)[0]!.years;
    };
    expect(years(people([birth(1880), null, birth(1910)]))).toBe("1880–1910");
    expect(years(people([birth(1880), birth(1790, true)]))).toBe("1880");
    expect(years(people([birth(1790, true), null]))).toBe("1790");
    expect(years(people([null, null]))).toBeNull();
  });

  it("wyróżnione pokolenie: wszystkie osoby z wiersza i ich związki", () => {
    const L = computeLayout(toLayoutInput(tree));
    const label = rowLabels(L, tree)[2]!;
    const set = rowSet(L, label.row);
    expect(set.persons.size).toBe(label.count);
    for (const u of set.unions) for (const p of index.partners.get(u)!) expect(set.persons.has(p)).toBe(true);
  });

  it("duże drzewo: każdy zakres daje się ułożyć, a wycinek jest spójny", () => {
    const big = treeFromSeed(buildSeedRows(generateLargeFixture()));
    const bi = buildIndex(big);
    const gens = computeGenerations(toLayoutInput(big));
    for (const p of big.persons.filter((_, i) => i % 20 === 0)) {
      const { shown: s } = rangePersons(bi, { personId: p.id, up: 2, down: 1, open: [] })!;
      const L = computeLayout(toLayoutInput(cut(big, s), gens));
      expect(L.nodes.filter((n) => n.personId)).toHaveLength(s.size);
      expect(new Set(L.nodes.map((n) => n.component)).size).toBe(1);
      const me = L.nodes.find((n) => n.personId === p.id)!;
      expect(L.rows.length).toBeGreaterThan(me.row);
    }
  });
});
