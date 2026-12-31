import { describe, expect, it } from "vitest";
import { buildSeedRows, sampleId, seedRowsFor } from "@/lib/seed";
import type { TreeData } from "@/lib/tree/model";
import { treeFromSeed } from "../../../tests/support/layout-from-seed";
import { cellText, computeFan, defaultFanPerson, fanCenterFor, fanDepth, MAX_GENERATIONS, parentIndex } from ".";

const tree = treeFromSeed(buildSeedRows());
const parents = parentIndex(tree);
const at = (root: string, gens?: number) => new Map(computeFan(parents, sampleId(root), gens).cells.map((c) => [c.key, c]));

describe("wachlarz przodków", () => {
  it("ojciec z lewej, matka z prawej, przodkowie na właściwych miejscach", () => {
    const c = at("p26");
    expect(c.get("o")!.personId).toBe(sampleId("p23"));
    expect(c.get("m")!.personId).toBe(sampleId("p25"));
    expect(c.get("oo")!.personId).toBe(sampleId("p19"));
    expect(c.get("om")!.personId).toBe(sampleId("p22"));
    expect(c.get("omoo")!.personId).toBe(sampleId("p01"));
    expect(c.get("o")!.a1).toBe(c.get("m")!.a0);
    expect([c.get("oo")!.branch, c.get("om")!.branch, c.get("ooo")!.branch, c.get("omo")!.branch, c.get("m")!.branch]).toEqual([0, 1, 0, 1, 2]);
  });

  it("wspólni przodkowie małżeństwa kuzynów występują w obu gałęziach", () => {
    const fan = computeFan(parents, sampleId("p26"));
    // Tomasz Łęcki: przez Wojciecha (dziadek Kazimierz) i przez Teofilę (babcia Maria).
    expect(fan.cells.filter((c) => c.personId === sampleId("p13"))).toHaveLength(2);
    expect(new Set(fan.cells.map((c) => c.key)).size).toBe(fan.cells.length);
  });

  it("nieznany ojciec → puste pole z lewej; adopcja i rodzina główna", () => {
    const jerzy = at("p32");
    expect(jerzy.get("o")!.personId).toBeNull();
    expect(jerzy.get("m")!.personId).toBe(sampleId("p20"));
    const magdalena = at("p28");
    expect(magdalena.get("o")).toMatchObject({ personId: sampleId("p27"), relation: "adoptowane" });
    expect(at("p26").get("o")!.relation).toBeNull();
  });

  it("osoba bez rodziców → wachlarz potomka, w którym jest przodkiem; bez potomków zostaje sama", () => {
    const bronislawa = sampleId("p18");
    const center = fanCenterFor(tree, parents, bronislawa);
    expect(center).not.toBe(bronislawa);
    expect(computeFan(parents, center).cells.some((c) => c.personId === bronislawa)).toBe(true);
    expect(fanCenterFor(tree, parents, sampleId("p26"))).toBe(sampleId("p26"));
    expect(fanCenterFor(tree, parents, sampleId("p36"))).toBe(sampleId("p36"));
  });

  it("ograniczenie liczby pokoleń; osoba bez rodziców", () => {
    const id = sampleId("p26");
    expect(fanDepth(parents, id)).toBeGreaterThanOrEqual(5);
    const two = computeFan(parents, id, 2);
    expect(two.generations).toBe(2);
    expect(two.cells).toHaveLength(4); // matka Piotra nie ma znanych rodziców
    expect(computeFan(parents, sampleId("p13")).cells).toEqual([]);
  });

  it("pola tego samego pokolenia nie nachodzą na siebie, obrys obejmuje całość — także drzewo 500 osób", () => {
    for (const t of [tree, treeFromSeed(seedRowsFor("duze"))]) {
      const ix = parentIndex(t);
      const fan = computeFan(ix, defaultFanPerson(t, ix)!);
      expect(fan.cells.length).toBeGreaterThan(5);
      for (let g = 1; g <= fan.generations; g++) {
        const ring = fan.cells.filter((c) => c.gen === g).sort((a, b) => a.a0 - b.a0);
        ring.forEach((c, i) => {
          expect(c.a1).toBeGreaterThan(c.a0);
          if (i) expect(c.a0).toBeGreaterThanOrEqual(ring[i - 1]!.a1 - 1e-9);
        });
      }
      expect(fan.bounds.height).toBeLessThanOrEqual(fan.radius * 2);
      expect(fan.bounds.width).toBeLessThanOrEqual(fan.radius * 2 + 1e-6);
    }
  });

  it("pętla pokoleń w danych nie zawiesza wachlarza", () => {
    const base = tree.persons[0]!;
    const loop: TreeData = {
      persons: [{ ...base, id: "a" }, { ...base, id: "b" }],
      unions: ["a", "b"].map((id) => ({ ...tree.unions[0]!, id: `u${id}`, partnerA: id, partnerB: null })),
      children: [
        { id: "1", unionId: "ua", childId: "b", relation: "biologiczne", isPrimary: true, birthOrder: null },
        { id: "2", unionId: "ub", childId: "a", relation: "biologiczne", isPrimary: true, birthOrder: null },
      ],
      guardianships: [],
      familyName: null,
    };
    expect(computeFan(parentIndex(loop), "a").generations).toBeLessThanOrEqual(MAX_GENERATIONS);
  });

  it("podpis: szerokie pole w poprzek, wąskie wzdłuż promienia, nigdy do góry nogami", () => {
    const wide = cellText({ a0: -110, a1: 0, r0: 74, r1: 166 }, "Andrzej", "Łęcki", "1947–2010")!;
    expect(wide.lines).toHaveLength(3);
    expect(wide.rotate).toBe(-55);
    const narrow = cellText({ a0: -60, a1: -56, r0: 350, r1: 472 }, "Wojciech", "Łęcki", "1862–1899")!;
    expect(narrow.rotate).toBe(32);
    for (const c of [wide, narrow]) expect(Math.abs(c.rotate)).toBeLessThanOrEqual(90);
    expect(cellText({ a0: 0, a1: 0.05, r0: 350, r1: 472 }, "Jan", "Nowak", "")).toBeNull();
  });
});
