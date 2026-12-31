import { describe, expect, it } from "vitest";
import { unionSummary } from "./format";
import type { TreePerson, TreeUnion } from "./model";

const person = (id: string, sex: "M" | "K", deathYear: number | null): TreePerson => ({
  id,
  givenNames: [id],
  surname: null,
  birthSurname: null,
  otherSurnames: [],
  nickname: null,
  sex,
  occupation: null,
  birth: null,
  death: deathYear ? { date: { qualifier: "dokladna", year: deathYear }, place: null } : null,
  hasDeath: !!deathYear,
  living: !deathYear,
  photo: null,
});
const persons = new Map([
  ["a", person("a", "M", 1962)],
  ["b", person("b", "K", 1935)],
]);
const union = (patch: Partial<TreeUnion>): TreeUnion => ({
  id: "u",
  partnerA: "a",
  partnerB: "b",
  type: "malzenstwo",
  orderA: 1,
  orderB: 1,
  endReason: null,
  start: null,
  end: null,
  ...patch,
});

describe("opis związku w podpowiedzi", () => {
  it("numer, lata i przyczyna końca", () => {
    const u = union({ start: { qualifier: "dokladna", year: 1920 }, end: { qualifier: "dokladna", year: 1935 }, endReason: "smierc" });
    expect(unionSummary(u, persons, 1)).toBe("1. małżeństwo · 1920–1935 (zm. żony)");
    expect(unionSummary(union({ start: { qualifier: "ok", year: 1983 } }), persons, 2)).toBe("2. małżeństwo · od ok. 1983");
    expect(unionSummary(union({ type: "nieformalny" }), persons, null)).toBe("Związek nieformalny");
    expect(unionSummary(union({ endReason: "rozwod", start: { qualifier: "dokladna", year: 1972 }, end: { qualifier: "dokladna", year: 1980 } }), persons, null)).toBe(
      "Małżeństwo · 1972–1980 (rozwód)",
    );
  });
});
