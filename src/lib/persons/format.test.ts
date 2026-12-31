import { describe, expect, it } from "vitest";
import { displayName, initials, lifeSpan } from "./format";

describe("formatowanie osoby na liście", () => {
  it("nazwisko rodowe kobiety", () => {
    expect(displayName({ givenNames: ["Bronisława"], surname: "Łęcka", birthSurname: "Kamińska" })).toBe(
      "Bronisława Łęcka z d. Kamińska",
    );
    expect(displayName({ givenNames: [], surname: "Łęcki", birthSurname: null })).toBe("N.N. Łęcki");
    expect(initials({ givenNames: ["Żaneta"], surname: "Łęcka", birthSurname: null })).toBe("ŻŁ");
  });

  it("lata życia z datami niepewnymi", () => {
    expect(lifeSpan({ birth: { qualifier: "dokladna", year: 1852, month: 3, day: 12 }, death: { qualifier: "dokladna", year: 1921 }, hasDeath: true })).toBe(
      "1852–1921",
    );
    expect(lifeSpan({ birth: { qualifier: "ok", year: 1832 }, death: { qualifier: "dokladna", year: 1895 }, hasDeath: true })).toBe(
      "ok. 1832 – 1895",
    );
    expect(lifeSpan({ birth: { qualifier: "dokladna", year: 1948 }, death: null, hasDeath: false })).toBe("ur. 1948");
    expect(lifeSpan({ birth: null, death: { qualifier: "dokladna", year: 1927 }, hasDeath: true })).toBe("zm. 1927");
    expect(lifeSpan({ birth: { qualifier: "dokladna", year: 1900 }, death: null, hasDeath: true })).toBe("1900–?");
    expect(lifeSpan({ birth: null, death: null, hasDeath: false })).toBe("");
    expect(lifeSpan({ birth: { qualifier: "miedzy", year: 1860, year2: 1862 }, death: { qualifier: "dokladna", year: 1925 }, hasDeath: true })).toBe(
      "1860/1862–1925",
    );
  });
});

describe("wiek i odmiana", () => {
  const d = (year: number, month?: number, day?: number, qualifier: "dokladna" | "ok" = "dokladna") => ({ qualifier, year, month, day });
  it("odmiana: rok / lata / lat", async () => {
    const { plural } = await import("./format");
    expect([1, 2, 4, 5, 12, 14, 22, 25, 112].map((n) => plural(n, "rok", "lata", "lat"))).toEqual([
      "rok", "lata", "lata", "lat", "lat", "lat", "lata", "lat", "lat",
    ]);
  });
  it("wiek w chwili śmierci, przybliżony przy niepewnej dacie", async () => {
    const { ageText } = await import("./format");
    expect(ageText(d(1852, 3, 12), d(1921, 2, 3), false)).toBe("68 lat");
    expect(ageText(d(1852, 3, 12), d(1921, 3, 12), false)).toBe("69 lat");
    expect(ageText(d(1832, undefined, undefined, "ok"), d(1895, 11, 2), false)).toBe("ok. 63 lata");
    expect(ageText(d(1974, 6, 1), null, true, new Date(2026, 10, 7))).toBe("52 lata");
    expect(ageText(d(1920), null, false)).toBe("");
    expect(ageText(null, d(1927), false)).toBe("");
    expect(ageText(d(1927, 1, 1), d(1927, 5, 1), false)).toBe("poniżej roku");
  });
  it("podpowiedź nazwiska dopasowana do płci (-ski/-cki/-dzki ↔ -ska/-cka/-dzka)", async () => {
    const { surnameForSex } = await import("./format");
    expect(surnameForSex("Żółkiewski", "K")).toBe("Żółkiewska");
    expect(surnameForSex("Łęcka", "M")).toBe("Łęcki");
    expect(surnameForSex("Zawadzki", "K")).toBe("Zawadzka");
    expect(surnameForSex("Łęcki", "N")).toBe("Łęcki");
    expect(surnameForSex("Wróbel", "K")).toBe("Wróbel");
    expect(surnameForSex("Sowa", "M")).toBe("Sowa");
  });
});
