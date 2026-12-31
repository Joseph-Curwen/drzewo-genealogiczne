import { describe, expect, it } from "vitest";
import { generateLargeFixture } from "@/lib/seed/large";
import { buildSeedRows, sampleId as id } from "@/lib/seed";
import { bloodLine, buildIndex } from "@/lib/tree/relations";
import type { TreeData } from "@/lib/tree/model";
import { surnameOptions, viewPersons } from "@/lib/tree/view";
import { treeFromSeed } from "../../../tests/support/layout-from-seed";
import { exampleAncestor, examplePerson, exampleSurname } from "./tour";

const small = treeFromSeed(buildSeedRows());
const large = treeFromSeed(buildSeedRows(generateLargeFixture(1500)));
const empty: TreeData = { persons: [], unions: [], children: [], guardianships: [], familyName: null };

describe("samouczek: przykłady dobierane z drzewa", () => {
  it("człowiek: najbogatszy profil, nie żyjąca osoba", () => {
    const tree = { ...small, persons: small.persons.map((p) => ({ ...p, living: p.id === id("p26"), curiosities: { [id("p03")]: 3, [id("p26")]: 9 }[p.id] })) };
    expect(examplePerson(tree, new Map())).toBe(id("p03"));
    expect(examplePerson(small, new Map([[id("p10"), { files: 4, stories: 2 }]]))).toBe(id("p10"));
  });

  it("potomkowie: są wnuki, a w dużym drzewie przykład mieści się na ekranie", () => {
    for (const tree of [small, large]) {
      const index = buildIndex(tree);
      const who = exampleAncestor(tree, index)!;
      const all = bloodLine(index, who, "potomkowie");
      expect(all.size).toBeGreaterThan(5);
      expect(all.size).toBeLessThanOrEqual(25);
      expect([...all].some((x) => (index.ownUnions.get(x) ?? []).some((u) => index.children.get(u)?.length))).toBe(true);
    }
  });

  it("rodzina: nazwisko z co najwyżej 60 osobami w widoku", () => {
    for (const tree of [small, large]) {
      const index = buildIndex(tree);
      const shown = viewPersons(tree, index, { kind: "nazwisko", key: exampleSurname(tree, index)! })!;
      expect(shown.size).toBeGreaterThan(4);
      expect(shown.size).toBeLessThanOrEqual(60);
    }
  });

  it("rodzina: wybór administratora ma pierwszeństwo, a nazwisko spoza drzewa nie psuje samouczka", () => {
    const index = buildIndex(small);
    const auto = exampleSurname(small, index);
    const other = surnameOptions(small).find((o) => o.key !== auto)!.key;
    expect(exampleSurname(small, index, other)).toBe(other);
    expect(exampleSurname(small, index, "nieznane")).toBe(auto);
  });

  it("puste drzewo: brak przykładu, bez błędu", () => {
    const index = buildIndex(empty);
    expect([examplePerson(empty, new Map()), exampleAncestor(empty, index), exampleSurname(empty, index)]).toEqual([null, null, null]);
  });
});
