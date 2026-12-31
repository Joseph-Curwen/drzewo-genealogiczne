import { describe, expect, it } from "vitest";
import type { FuzzyDate } from "@/lib/dates";
import type { TreeData, TreePerson } from "@/lib/tree/model";
import { bornAfterParentDeath, checkWarnings, dateRange, deathBeforeBirth, parentTooYoung } from "./index";

const d = (year: number, qualifier: FuzzyDate["qualifier"] = "dokladna", extra: Partial<FuzzyDate> = {}): FuzzyDate => ({ qualifier, year, ...extra });
function person(id: string, given: string, surname: string, sex: "M" | "K" | "N", birth?: FuzzyDate, death?: FuzzyDate): TreePerson {
  return {
    id,
    givenNames: [given],
    surname,
    birthSurname: null,
    otherSurnames: [],
    nickname: null,
    sex,
    occupation: null,
    birth: birth ? { date: birth, place: null } : null,
    death: death ? { date: death, place: null } : null,
    hasDeath: !!death,
    living: !death,
    photo: null,
  };
}

describe("ostrzeżenia nieblokujące", () => {
  it("śmierć przed urodzeniem — tylko gdy pewne (daty niepewne nie dają fałszywych alarmów)", () => {
    expect(deathBeforeBirth(person("a", "Jan", "Nowak", "M", d(1900), d(1890)))).toContain("data śmierci jest wcześniejsza");
    expect(deathBeforeBirth(person("a", "Jan", "Nowak", "M", d(1900, "ok"), d(1898)))).toBeNull();
    expect(deathBeforeBirth(person("a", "Jan", "Nowak", "M", d(1900, "po"), d(1950)))).toBeNull();
    expect(deathBeforeBirth(person("a", "Jan", "Nowak", "M", d(1900, "dokladna", { month: 5, day: 3 }), d(1900, "dokladna", { month: 5, day: 1 })))).not.toBeNull();
  });

  it("rodzic młodszy niż 12 lat", () => {
    const parent = person("p", "Anna", "Nowak", "K", d(1900));
    expect(parentTooYoung(parent, person("c", "Jan", "Nowak", "M", d(1910)))).toContain("mniej niż 12 lat");
    expect(parentTooYoung(parent, person("c", "Jan", "Nowak", "M", d(1925)))).toBeNull();
  });

  it("dziecko urodzone > 1 rok po śmierci ojca albo po śmierci matki", () => {
    const father = person("f", "Jan", "Nowak", "M", d(1880), d(1920, "dokladna", { month: 3, day: 1 }));
    expect(bornAfterParentDeath(father, person("c", "Ewa", "Nowak", "K", d(1920, "dokladna", { month: 10, day: 1 })))).toBeNull();
    expect(bornAfterParentDeath(father, person("c", "Ewa", "Nowak", "K", d(1922)))).toContain("ponad rok po śmierci ojca");
    const mother = person("m", "Anna", "Nowak", "K", d(1885), d(1920, "dokladna", { month: 3, day: 1 }));
    expect(bornAfterParentDeath(mother, person("c", "Ewa", "Nowak", "K", d(1920, "dokladna", { month: 10, day: 1 })))).toContain("po śmierci matki");
  });

  it("przedziały dat niepewnych", () => {
    const [lo, hi] = dateRange(d(1890, "miedzy", { year2: 1895 }))!;
    expect(hi - lo).toBeGreaterThan(5 * 365);
    expect(dateRange(d(1900, "przed"))![0]).toBe(-Infinity);
    expect(dateRange(null)).toBeNull();
  });

  it("checkWarnings: pary rodzic–dziecko dotkniętych osób i możliwy duplikat (imię, nazwisko, rok)", () => {
    const tree: TreeData = {
      persons: [
        person("f", "Jan", "Nowak", "M", d(1900)),
        person("c", "Piotr", "Nowak", "M", d(1905)),
        person("x", "Piotr", "Nowak", "M", d(1905)),
        person("y", "Zofia", "Łęcka", "K", d(1950)),
      ],
      unions: [{ id: "u", partnerA: "f", partnerB: null, type: "malzenstwo", orderA: 1, orderB: 1, endReason: null, start: null, end: null }],
      children: [{ id: "uc", unionId: "u", childId: "c", relation: "biologiczne", isPrimary: true, birthOrder: null }],
      guardianships: [],
      familyName: null,
    };
    const w = checkWarnings(tree, ["c"]);
    expect(w.some((x) => x.includes("mniej niż 12 lat"))).toBe(true);
    expect(w.some((x) => x.startsWith("Możliwy duplikat: Piotr Nowak (ur. 1905)"))).toBe(true);
    expect(checkWarnings(tree, ["y"])).toEqual([]);
    // adopcja — bez ostrzeżeń o wieku rodzica
    tree.children[0]!.relation = "adoptowane";
    expect(checkWarnings(tree, ["f"]).some((x) => x.includes("12 lat"))).toBe(false);
  });
});
