import { describe, expect, it } from "vitest";
import { familyOptions, filterCuriosities, sortCuriosities, splitTitle, type Curiosity } from "./model";

describe("ciekawostki", () => {
  it("tytuł to pierwsze zdanie — kropka, pytajnik albo nawias", () => {
    expect(splitTitle("Kowal z Brzeźna. Miał kuźnię.")).toEqual({ title: "Kowal z Brzeźna.", rest: "Miał kuźnię." });
    expect(splitTitle("Czy był powstańcem? Nie wiadomo.")).toEqual({ title: "Czy był powstańcem?", rest: "Nie wiadomo." });
    expect(splitTitle("Dwa śluby jednego dnia (1890) Zapis w księdze.")).toEqual({ title: "Dwa śluby jednego dnia (1890)", rest: "Zapis w księdze." });
    expect(splitTitle("Chrzest u ks. Jana w 1890 r. Dopisek.").title).toBe("Chrzest u ks. Jana w 1890 r. Dopisek.");
    expect(splitTitle("x".repeat(300))).toEqual({ title: "", rest: "x".repeat(300) });
  });
  it("filtry: tekst bez polskich znaków, pewność, bez osoby", () => {
    const c = (number: string, body: string, certainty: Curiosity["certainty"], names: string[], interest: number | null = null): Curiosity => ({ id: number, number, body, source: null, certainty, interest, persons: names.map((name) => ({ id: name, name })) });
    const all = [c("C01", "Kuźnia", "pewne", ["Łucja Żak"]), c("C02", "Spis", "do_sprawdzenia", [])];
    const ids = (f: Partial<Parameters<typeof filterCuriosities>[1]>) => filterCuriosities(all, { query: "", certainty: null, loose: false, ...f }).map((x) => x.number);
    expect(ids({ query: "lucja kuznia" })).toEqual(["C01"]);
    expect(ids({ certainty: "do_sprawdzenia" })).toEqual(["C02"]);
    expect(ids({ loose: true })).toEqual(["C02"]);
  });
  it("rodzina łączy się z pewnością, a kolejność to ocena, potem pewność; nieocenione na końcu", () => {
    const c = (number: string, interest: number | null, certainty: Curiosity["certainty"], ...who: string[]): Curiosity => ({ id: number, number, body: number, source: null, certainty, interest, persons: who.map((id) => ({ id, name: id })) });
    const all = [c("C1", 2, "pewne", "jan"), c("C2", null, "pewne", "ewa"), c("C3", 5, "do_sprawdzenia", "jan", "ewa"), c("C4", 5, "pewne", "ola"), c("C5", null, "prawdopodobne")];
    const of = new Map([["jan", ["zmyslony"]], ["ewa", ["zmyslony", "probny"]], ["ola", ["probny"]]]);
    const numbers = (list: Curiosity[]) => list.map((x) => x.number);
    expect(numbers(sortCuriosities(all, "najciekawsze"))).toEqual(["C4", "C3", "C1", "C2", "C5"]);
    expect(numbers(sortCuriosities(all, "najnowsze"))).toEqual(["C5", "C4", "C3", "C2", "C1"]);
    const family = { key: "zmyslony", of };
    expect(numbers(sortCuriosities(filterCuriosities(all, { query: "", certainty: null, loose: false, family }), "najciekawsze"))).toEqual(["C3", "C1", "C2"]);
    expect(numbers(filterCuriosities(all, { query: "", certainty: "pewne", loose: false, family }))).toEqual(["C1", "C2"]);
    // Ciekawostka o dwóch osobach z jednej rodziny liczy się raz.
    expect(familyOptions(all, of, new Map([["zmyslony", "Zmyślony"], ["probny", "Próbny"]]))).toEqual([{ key: "probny", label: "Próbny", count: 3 }, { key: "zmyslony", label: "Zmyślony", count: 3 }]);
  });
});
