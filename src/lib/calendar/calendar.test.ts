import { describe, expect, it } from "vitest";
import { child, person, tree, union } from "../../../tests/support/tree-builder";
import { anniversaries, anniversaryText, inDaysText, isRound, upcoming } from "./index";

const data = tree(
  [
    person("jan", { name: "Jan", birth: "1850-03-10", death: "1920-12-31" }),
    person("anna", { name: "Anna", birth: "1855-03-10", death: 1900 }),
    person("ewa", { name: "Ewa", birth: "1986-01-05", living: true }),
    person("adam", { name: "Adam", birth: "ok. 1980", living: true }),
    person("chrzest", { name: "Piotr", birth: "1881-05-05", baptism: true, death: "1950-02-29" }),
    person("r1", { name: "Roman", birth: 1900 }),
    person("r2", { name: "Róża", birth: 1900 }),
  ],
  [union("u1", "jan", "anna", { start: "1875-02-01" }), union("u2", "r1", "r2", { start: "1925-06-06", endReason: "rozwod" }), union("u3", "ewa", "adam", { start: "2010-07" })],
  [child("u1", "ewa")],
);

describe("kalendarz rocznic", () => {
  const list = anniversaries(data);

  it("tylko pełne daty; chrzest i rozwiedzeni pominięci; kolejność dni roku", () => {
    expect(list.map((a) => a.key)).toEqual(["u:ewa", "s:u1", "z:chrzest", "u:jan", "u:anna", "z:jan"]);
    expect(list.find((a) => a.key === "s:u1")!.persons.map((p) => p.id)).toEqual(["jan", "anna"]);
  });

  it("opis: urodziny żyjących, rocznice pozostałych", () => {
    const by = (key: string) => list.find((a) => a.key === key)!;
    expect(anniversaryText(by("u:ewa"), 2026)).toBe("urodziny · 40 lat");
    expect(anniversaryText(by("u:jan"), 2026)).toBe("176. rocznica urodzin");
    expect(anniversaryText(by("s:u1"), 2025)).toBe("150. rocznica ślubu");
    expect(anniversaryText(by("z:jan"), 2026)).toBe("106. rocznica śmierci");
    expect(isRound(by("u:ewa"), 2026)).toBe(true);
    expect(isRound(by("u:ewa"), 2027)).toBe(false);
    expect(isRound(by("s:u1"), 2025)).toBe(true);
    expect(isRound(by("z:jan"), 2026)).toBe(false);
  });

  it("najbliższe: od dziś, z przejściem na następny rok; 29 lutego w zwykłym roku to 28", () => {
    const next = upcoming(list, { year: 2026, month: 12, day: 30 }, 3);
    expect(next.map((x) => [x.item.key, x.year, x.inDays])).toEqual([
      ["z:jan", 2026, 1],
      ["u:ewa", 2027, 6],
      ["s:u1", 2027, 33],
    ]);
    const feb = upcoming(list, { year: 2027, month: 2, day: 28 }, 1);
    expect(feb[0]).toMatchObject({ item: { key: "z:chrzest" }, inDays: 0 });
    expect(inDaysText(0)).toBe("dziś");
    expect(inDaysText(1)).toBe("jutro");
    expect(inDaysText(5)).toBe("za 5 dni");
  });
});
