import { describe, expect, it } from "vitest";
import type { TreeData, TreePerson } from "@/lib/tree/model";
import { allDescendants, childIndex, computeDescendants, defaultDescendantPerson, descendantCenterFor, descendantDepth } from "./descendants";

const person = (id: string, year?: number): TreePerson => ({
  id,
  givenNames: [id],
  surname: "X",
  birthSurname: null,
  otherSurnames: [],
  nickname: null,
  sex: "N",
  occupation: null,
  birth: year ? { date: { qualifier: "dokladna", year }, place: null } : null,
  death: null,
  hasDeath: false,
  living: true,
  photo: null,
});
const union = (id: string, a: string, b: string | null) => ({ id, partnerA: a, partnerB: b, type: "malzenstwo" as const, orderA: 1, orderB: 1, endReason: null, start: null, end: null });
const child = (unionId: string, childId: string, relation: "biologiczne" | "adoptowane" = "biologiczne") => ({ id: `${unionId}-${childId}`, unionId, childId, relation, isPrimary: true, birthOrder: null });

/*
  a ═ b → c (1900), d (1895), e (adoptowane, 1910)
  d ═ x → f, g ; f ═ y → h
*/
const tree: TreeData = {
  persons: [person("a", 1870), person("b", 1872), person("c", 1900), person("d", 1895), person("e", 1910), person("x"), person("f", 1920), person("g", 1922), person("y"), person("h", 1950)],
  unions: [union("u1", "a", "b"), union("u2", "d", "x"), union("u3", "f", "y")],
  children: [child("u1", "c"), child("u1", "d"), child("u1", "e", "adoptowane"), child("u2", "f"), child("u2", "g"), child("u3", "h")],
  guardianships: [],
  familyName: null,
};

describe("wykres potomków", () => {
  const index = childIndex(tree);

  it("dzieci w kolejności urodzenia, u obojga rodziców", () => {
    expect(index.get("a")!.map((c) => c.id)).toEqual(["d", "c", "e"]);
    expect(index.get("b")!.map((c) => c.id)).toEqual(["d", "c", "e"]);
    expect(index.get("a")![2].relation).toBe("adoptowane");
  });

  it("pierścienie pokoleń, szerokość wg liczby potomków, sąsiednie pola się stykają", () => {
    const fan = computeDescendants(index, "a");
    expect(fan.generations).toBe(3);
    expect(descendantDepth(index, "a")).toBe(3);
    const gen1 = fan.cells.filter((c) => c.gen === 1);
    expect(gen1.map((c) => c.personId)).toEqual(["d", "c", "e"]);
    // d ma dwie gałęzie końcowe (h i g), c i e po jednej → d dostaje połowę z 300°.
    expect(gen1.map((c) => Math.round(c.a1 - c.a0))).toEqual([150, 75, 75]);
    expect(gen1[0].a0).toBe(-150);
    expect(gen1[2].a1).toBeCloseTo(150);
    expect(gen1[1].a0).toBeCloseTo(gen1[0].a1);
    // Wnuki mieszczą się w polu rodzica i dziedziczą kolor jego gałęzi.
    const f = fan.cells.find((c) => c.personId === "f")!;
    expect(f.gen).toBe(2);
    expect(f.a0).toBeGreaterThanOrEqual(gen1[0].a0);
    expect(f.a1).toBeLessThanOrEqual(gen1[0].a1 + 1e-9);
    expect(f.branch).toBe(gen1[0].branch);
    expect(new Set(gen1.map((c) => c.branch)).size).toBe(3);
    expect(fan.cells.find((c) => c.personId === "e")!.relation).toBe("adoptowane");
  });

  it("ograniczenie liczby pokoleń i pętla w danych nie zawiesza", () => {
    expect(computeDescendants(index, "a", 1).cells.map((c) => c.personId)).toEqual(["d", "c", "e"]);
    const loop: TreeData = { ...tree, children: [...tree.children, child("u3", "a")] };
    const fan = computeDescendants(childIndex(loop), "a");
    expect(fan.cells.length).toBeGreaterThan(0);
    expect(fan.cells.length).toBeLessThan(20);
  });

  it("osoba na start i zastępstwo dla osoby bez dzieci", () => {
    expect(allDescendants(index, "a")).toEqual(new Set(["c", "d", "e", "f", "g", "h"]));
    // a i b mają tyle samo potomków — wygrywa starsza osoba.
    expect(defaultDescendantPerson(tree, index)).toBe("a");
    expect(descendantCenterFor(tree, index, "d")).toBe("d");
    expect(descendantCenterFor(tree, index, "h")).toBe("a");
    expect(descendantCenterFor(tree, index, "x")).toBe("x");
  });
});
