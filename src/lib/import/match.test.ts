import { describe, expect, it } from "vitest";
import type { FuzzyDate } from "@/lib/dates";
import { parseImportDate } from "./dates";
import { matchPersons, type MatchFacts } from "./match";

const d = (s: string) => parseImportDate(s) as FuzzyDate;
const person = (key: string, given: string, surname: string, extra: Partial<MatchFacts> = {}): MatchFacts => ({
  key,
  givenNames: given.split(" "),
  surnames: [surname],
  sex: "M",
  birth: null,
  death: null,
  relatives: [],
  ...extra,
});

describe("dopasowanie osób z pliku do drzewa", () => {
  const tree = [
    person("t-jan", "Jan", "Kowalski", { birth: d("1900-05-01") }),
    person("t-jan2", "Jan", "Kowalski", { birth: d("1931") }),
    person("t-anna", "Anna", "Łęcka", { sex: "K", birth: d("ok 1880") }),
    person("t-ojciec", "Piotr", "Nowak", { relatives: ["t-syn"] }),
    person("t-syn", "Adam", "Nowak", { relatives: ["t-ojciec"] }),
  ];

  it("polskie znaki nie przeszkadzają, dokładny rok urodzenia → automatycznie", () => {
    const { matches } = matchPersons([person("a", "Jan", "KOWALSKI", { birth: d("1900") })], tree);
    expect(matches.get("a")).toMatchObject({ id: "t-jan", status: "auto" });
    const lecka = matchPersons([person("b", "Anna", "Lecka", { sex: "K", birth: d("1882") })], tree).matches.get("b");
    expect(lecka?.id).toBeNull(); // „ok.” → tylko podobny rok: kandydat do decyzji
    expect(lecka?.status).toBe("niepewne");
    expect(lecka?.candidates[0]?.id).toBe("t-anna");
  });

  it("sprzeczne lata, płeć albo brak wspólnego nazwiska → nowa osoba", () => {
    expect(matchPersons([person("a", "Jan", "Kowalski", { birth: d("1950") })], tree).matches.get("a")?.status).toBe("nowa");
    expect(matchPersons([person("a", "Anna", "Łęcka", { sex: "M" })], tree).matches.get("a")?.status).toBe("nowa");
    expect(matchPersons([person("a", "Jan", "Nowak", { birth: d("1900") })], tree).matches.get("a")?.status).toBe("nowa");
  });

  it("bez dat dwóch kandydatów — nic automatycznie", () => {
    const m = matchPersons([person("a", "Jan", "Kowalski")], tree).matches.get("a")!;
    expect(m.status).toBe("niepewne");
    expect(m.candidates.map((c) => c.id).sort()).toEqual(["t-jan", "t-jan2"]);
  });

  it("krewni dopasowani wcześniej zwiększają pewność (ojciec → syn bez dat)", () => {
    const { matches } = matchPersons(
      [person("o", "Piotr", "Nowak", { id: "t-ojciec", relatives: ["s"] }), person("s", "Adam", "Nowak", { relatives: ["o"] })],
      tree,
    );
    expect(matches.get("o")).toMatchObject({ id: "t-ojciec", status: "id" });
    expect(matches.get("s")).toMatchObject({ id: "t-syn", status: "auto" });
    expect(matches.get("s")!.reason).toContain("krewni");
  });

  it("jedna osoba z drzewa tylko raz; decyzje ręczne mają pierwszeństwo", () => {
    const two = [person("a", "Jan", "Kowalski", { birth: d("1900-05-01") }), person("b", "Jan", "Kowalski", { birth: d("1900") })];
    const { matches } = matchPersons(two, tree);
    expect([matches.get("a")!.id, matches.get("b")!.id].filter(Boolean)).toEqual(["t-jan"]);
    const manual = matchPersons(two, tree, { a: null, b: "t-jan2" });
    expect(manual.matches.get("a")).toMatchObject({ id: null, status: "nowa" });
    expect(manual.matches.get("b")).toMatchObject({ id: "t-jan2", status: "recznie" });
    expect(matchPersons(two, tree, { a: "t-jan", b: "t-jan" }).errors.length).toBe(1);
    expect(matchPersons(two, tree, { a: "nie-ma" }).errors.length).toBe(1);
  });

  it("ten sam _UID z GEDCOM", () => {
    const t = [{ ...tree[0]!, gedcomXref: "ABC123" }];
    expect(matchPersons([person("a", "Ktoś", "Inny", { gedcomXref: "ABC123" })], t).matches.get("a")).toMatchObject({ id: "t-jan", status: "uid" });
  });
});
