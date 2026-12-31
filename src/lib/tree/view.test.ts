import { describe, expect, it } from "vitest";
import { computeLayout } from "@/lib/layout";
import { generateLargeFixture } from "@/lib/seed/large";
import { buildSeedRows, sampleId as id } from "@/lib/seed";
import { treeFromSeed } from "../../../tests/support/layout-from-seed";
import { applyCollapse } from "./collapse";
import { toLayoutInput } from "./model";
import { buildIndex } from "./relations";
import { hiddenByView, personFamilies, startPartner, surnameKey, surnameOptions, viewPersons } from "./view";

const tree = treeFromSeed(buildSeedRows());
const index = buildIndex(tree);
const names = (ids: Iterable<string>) => [...ids].map((x) => index.person.get(x)!);

describe("widok: tylko gałąź / tylko nazwisko", () => {
  it("gałąź: przodkowie, rodzeństwo i potomkowie z małżonkami; nie ma rodziny małżonka", () => {
    const shown = viewPersons(tree, index, { kind: "galaz", personId: id("p10") })!; // Stanisław, syn Wojciecha
    expect(shown.has(id("p09"))).toBe(true); // ojciec
    expect(shown.has(id("p18"))).toBe(true); // żona
    expect(shown.has(id("p19"))).toBe(true); // syn Kazimierz
    expect(shown.has(id("p22"))).toBe(true); // synowa Maria
    expect(shown.has(id("p17"))).toBe(false); // matka synowej
    expect(shown.size).toBeLessThan(tree.persons.length);
    // Każda pokazana osoba łączy się z resztą — nikt nie wisi osobno.
    const L = computeLayout(toLayoutInput(applyCollapse(tree, hiddenByView(tree, index, { kind: "galaz", personId: id("p10") }))));
    expect(L.nodes.filter((n) => n.kind === "person")).toHaveLength(shown.size);
  });

  it("nazwisko: forma męska i żeńska razem, kobiety po nazwisku rodowym, partnerzy zostają", () => {
    expect(surnameKey("Żółkiewska")).toBe(surnameKey("Żółkiewski"));
    expect(surnameKey("Sowa")).toBe("sowa");
    const key = surnameKey("Żółkiewski");
    const shown = viewPersons(tree, index, { kind: "nazwisko", key })!;
    const born = names(shown).filter((p) => surnameKey(p.birthSurname ?? p.surname ?? "") === key);
    expect(born.length).toBe(surnameOptions(tree).find((o) => o.key === key)!.count);
    for (const p of names(shown)) {
      if (born.includes(p)) continue;
      const partners = (index.ownUnions.get(p.id) ?? []).flatMap((u) => index.partners.get(u) ?? []);
      expect(partners.some((x) => born.some((b) => b.id === x))).toBe(true);
    }
    expect(surnameOptions(tree).find((o) => o.key === key)?.label).toBe("Żółkiewski / Żółkiewska");
    expect(surnameOptions(tree)[0]!.label).toBe("Łęcki / Łęcka");
  });

  it("rodziny osoby: nazwisko od urodzenia i partnerów, bez nazwiska partnera po innym małżeństwie", () => {
    const of = personFamilies(tree, index);
    const has = (p: string, name: string) => of.get(id(p))!.includes(surnameKey(name));
    expect([has("p19", "Łęcki"), has("p19", "Żółkiewski")]).toEqual([true, true]); // Kazimierz i żona z domu Żółkiewska
    expect([has("p04", "Nowicka"), has("p04", "Łęcki"), has("p04", "Żółkiewski")]).toEqual([true, true, true]); // Agnieszka, dwa małżeństwa
    expect([has("p01", "Żółkiewski"), has("p01", "Nowicka"), has("p01", "Łęcki")]).toEqual([true, true, false]); // jej drugi mąż Antoni
  });

  it("nieznana osoba lub nazwisko nic nie ukrywa", () => {
    expect(viewPersons(tree, index, { kind: "nazwisko", key: "niema" })).toBeNull();
    expect(hiddenByView(tree, index, { kind: "galaz", personId: "x" }).size).toBe(0);
    expect(hiddenByView(tree, index, null).size).toBe(0);
  });

  it("partner na start: ostatni związek bez rozstania", () => {
    expect(startPartner(tree, id("p10"))).toBe(id("p18"));
    const u = (pid: string) => tree.unions.filter((x) => x.partnerA === pid || x.partnerB === pid);
    const divorced = tree.unions.find((x) => x.endReason === "rozwod" && x.partnerA && u(x.partnerA).length === 1);
    if (divorced) expect(startPartner(tree, divorced.partnerA!)).toBeNull();
    // Antoni był żonaty trzy razy — ostatnia żona.
    const last = u(id("p01")).sort((a, b) => b.orderA + b.orderB - a.orderA - a.orderB)[0]!;
    expect([last.partnerA, last.partnerB]).toContain(startPartner(tree, id("p01")));
  });

  it("duże drzewo: każda gałąź i każde nazwisko dają się ułożyć", () => {
    const big = treeFromSeed(buildSeedRows(generateLargeFixture()));
    const bi = buildIndex(big);
    const views = [
      ...big.persons.filter((_, i) => i % 25 === 0).map((p) => ({ kind: "galaz", personId: p.id }) as const),
      ...surnameOptions(big).slice(0, 15).map((o) => ({ kind: "nazwisko", key: o.key }) as const),
    ];
    for (const v of views) {
      const L = computeLayout(toLayoutInput(applyCollapse(big, hiddenByView(big, bi, v))));
      expect(L.nodes.filter((n) => n.kind === "person")).toHaveLength(viewPersons(big, bi, v)!.size);
    }
  });
});
