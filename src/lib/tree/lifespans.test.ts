import { describe, expect, it } from "vitest";
import type { TreeData } from "./model";
import { lifeBars } from "./lifespans";

describe("oś czasu rodziny: paski życia", () => {
  const person = (id: string, birth: TreeData["persons"][number]["birth"], death: TreeData["persons"][number]["death"], living: boolean): TreeData["persons"][number] => ({
    id,
    givenNames: [id],
    surname: null,
    birthSurname: null,
    otherSurnames: [],
    nickname: null,
    sex: "K",
    occupation: null,
    birth,
    death,
    hasDeath: !!death,
    living,
    photo: null,
  });
  const tree: TreeData = {
    persons: [
      person("matka", { date: { qualifier: "ok", year: 1890 }, place: null }, { date: { qualifier: "dokladna", year: 1950 }, place: null }, false),
      person("corka", { date: { qualifier: "dokladna", year: 1920, month: 5, day: 1 }, place: null }, null, true),
      person("syn", { date: { qualifier: "dokladna", year: 1925 }, place: null }, null, false),
      person("bez", null, null, false),
      person("tylko-smierc", null, { date: { qualifier: "miedzy", year: 1930, year2: 1935 }, place: null }, false),
    ],
    unions: [{ id: "u", partnerA: "matka", partnerB: null, type: "nieznany", orderA: 1, orderB: 1, endReason: null, start: null, end: null }],
    children: [
      { id: "c1", unionId: "u", childId: "corka", relation: "biologiczne", isPrimary: true, birthOrder: null },
      { id: "c2", unionId: "u", childId: "syn", relation: "biologiczne", isPrimary: true, birthOrder: null },
    ],
    guardianships: [],
    familyName: null,
  };
  const now = new Date("2026-11-09T12:00:00Z");
  const r = lifeBars(tree, now);
  const bar = (id: string) => r.generations.flatMap((g) => g.bars).find((b) => b.id === id)!;

  it("pokolenia wg wierszy drzewa; bez dat — osobno", () => {
    expect(r.generations.map((g) => g.bars.map((b) => b.id))).toEqual([["matka", "tylko-smierc"], ["corka", "syn"]]);
    expect(r.undated.map((p) => p.id)).toEqual(["bez"]);
    expect([r.min, r.max]).toEqual([1880, 2030]);
  });

  it("niepewne krawędzie, żyjący do dziś, zmarły bez daty śmierci", () => {
    expect(bar("matka")).toMatchObject({ start: 1890, end: 1950, fuzzyStart: true, fuzzyEnd: false });
    expect(bar("corka")).toMatchObject({ start: 1920, end: 2026, fuzzyStart: false, fuzzyEnd: false, living: true });
    expect(bar("syn")).toMatchObject({ start: 1925, end: 1935, fuzzyEnd: true });
    expect(bar("tylko-smierc")).toMatchObject({ start: 1925, end: 1935, fuzzyStart: true, fuzzyEnd: true });
  });
});
