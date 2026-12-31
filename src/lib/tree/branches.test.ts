import { describe, expect, it } from "vitest";
import { parentIndex } from "@/lib/fan";
import { buildSeedRows, sampleId as id } from "@/lib/seed";
import { treeFromSeed } from "../../../tests/support/layout-from-seed";
import { branchColors } from "./branches";
import { bloodLine, buildIndex } from "./relations";

const tree = treeFromSeed(buildSeedRows());
const index = buildIndex(tree);
const parents = parentIndex(tree);

describe("kolory czworga dziadków", () => {
  it("dziadek ma swój kolor, rodzic dwa, osoba wszystkie, małżonek spoza rodziny żadnego", () => {
    const me = id("p26"); // Piotr — rodzice matki nieznani, więc kolor dostaje sama matka
    const c = branchColors(tree, index, me)!;
    expect(c.heads.map((h) => [h.branch, h.role])).toEqual([
      [0, "ojciec ojca"],
      [1, "matka ojca"],
      [2, "matka"],
    ]);
    const { father, mother } = parents.get(me)!;
    expect(c.of.get(father!)).toEqual([0, 1]);
    expect(c.of.get(mother!)).toEqual([2]);
    expect(c.of.get(me)).toEqual([0, 1, 2]);
    expect(c.of.get(id("p36"))).toBeUndefined(); // żona Piotra
    expect(branchColors(tree, index, id("p23"))!.heads.map((h) => h.branch)).toEqual([0, 1, 2, 3]);
    for (const h of c.heads) for (const x of bloodLine(index, h.personId, "przodkowie")) expect(c.of.get(x)).toContain(h.branch);
  });

  it("nieznani dziadkowie: kolor dostaje rodzic; bez rodziców nie ma czego kolorować", () => {
    const only = tree.persons.find((p) => {
      const own = parents.get(p.id);
      return own?.father && own.mother && !parents.get(own.father) && !parents.get(own.mother);
    })!;
    const c = branchColors(tree, index, only.id)!;
    expect(c.heads.map((h) => [h.branch, h.role])).toEqual([
      [0, "ojciec"],
      [2, "matka"],
    ]);
    const orphan = tree.persons.find((p) => !parents.get(p.id))!;
    expect(branchColors(tree, index, orphan.id)).toBeNull();
  });
});
