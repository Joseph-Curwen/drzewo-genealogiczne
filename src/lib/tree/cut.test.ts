import { describe, expect, it } from "vitest";
import { computeLayout } from "@/lib/layout";
import { generateLargeFixture } from "@/lib/seed/large";
import { buildSeedRows, sampleId as id } from "@/lib/seed";
import { treeFromSeed } from "../../../tests/support/layout-from-seed";
import { applyCollapse } from "./collapse";
import { cutCounts, cutPersons, type Cut } from "./cut";
import { toLayoutInput, type TreeData } from "./model";
import { buildIndex, type FocusKind } from "./relations";

const tree = treeFromSeed(buildSeedRows());
const index = buildIndex(tree);
const cut = (person: string, kind: FocusKind, open: string[] = []) => cutPersons(index, { personId: id(person), kind, open })!;
const keys = (ids: Iterable<string>) => new Set(ids);

/** Ile osobnych kawałków ma wycięte drzewo. */
function pieces(t: TreeData, shown: Set<string>): number {
  const part = applyCollapse(t, new Set(t.persons.filter((p) => !shown.has(p.id)).map((p) => p.id)));
  return new Set(computeLayout(toLayoutInput(part)).nodes.map((n) => n.component)).size;
}

describe("Przodkowie / Dzieci / Potomkowie / Rodzina — tylko te osoby", () => {
  it("dzieci: osoba, jej małżonkowie i dzieci; bez wnuków i synowych", () => {
    const { shown } = cut("p01", "dzieci"); // Antoni, trzy małżeństwa
    const children = (index.ownUnions.get(id("p01")) ?? []).flatMap((u) => index.children.get(u) ?? []);
    const partners = (index.ownUnions.get(id("p01")) ?? []).flatMap((u) => index.partners.get(u) ?? []);
    expect(shown).toEqual(keys([id("p01"), ...partners, ...children]));
  });

  it("dzieci: plakietka „+N potomków” przy dziecku odsłania jego dzieci", () => {
    const { edges } = cut("p01", "dzieci");
    expect(edges.size).toBeGreaterThan(0);
    expect(edges.has(id("p04"))).toBe(false); // żona: jej syn z pierwszego małżeństwa to nie potomek Antoniego
    const [child, { up, down }] = [...edges][0]!;
    expect(up).toBe(0);
    expect(down).toBeGreaterThan(0);
    const next = cutPersons(index, { personId: id("p01"), kind: "dzieci", open: [`dol:${child}`] })!;
    for (const u of index.ownUnions.get(child)!) for (const c of index.children.get(u) ?? []) expect(next.shown.has(c)).toBe(true);
  });

  it("przodkowie i potomkowie bez plakietek; nieznana osoba → null", () => {
    expect(cut("p26", "przodkowie").shown.has(id("p24"))).toBe(false); // ciotka
    expect(cut("p26", "przodkowie").edges.size).toBe(0);
    expect(cut("p01", "potomkowie").shown.has(id("p40"))).toBe(true);
    expect(cutPersons(index, { personId: "nie-ma", kind: "dzieci", open: [] })).toBeNull();
  });

  it("nikt nie wisi osobno — także rodzeństwo przyrodnie", () => {
    const large = treeFromSeed(buildSeedRows(generateLargeFixture()));
    for (const [t, step] of [[tree, 1], [large, 9]] as const) {
      const ix = buildIndex(t);
      for (const p of t.persons.filter((_, i) => i % step === 0)) {
        for (const kind of ["przodkowie", "dzieci", "potomkowie", "rodzina"] as const) {
          const c: Cut = { personId: p.id, kind, open: [] };
          expect(pieces(t, cutPersons(ix, c)!.shown), `${kind} ${p.givenNames[0]} ${p.id}`).toBe(1);
        }
      }
    }
  });

  it("liczby na przyciskach to sami krewni", () => {
    const c = cutCounts(index, id("p01"));
    expect(c.dzieci).toBeGreaterThan(1);
    expect(c.potomkowie).toBeGreaterThan(c.dzieci);
    expect(c.przodkowie).toBe(0);
    expect(c.rodzina).toBeGreaterThan(c.dzieci); // jeszcze żony
  });
});
