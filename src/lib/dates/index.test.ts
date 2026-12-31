import { describe, expect, it } from "vitest";
import { formatPl, sortKey, validateFuzzyDate, type FuzzyDate } from "./index";

const d = (x: Partial<FuzzyDate> & { year: number }): FuzzyDate => ({ qualifier: "dokladna", ...x });

describe("formatPl", () => {
  it("formaty ze specyfikacji", () => {
    expect(formatPl(d({ year: 1923, month: 3, day: 12 }))).toBe("12 marca 1923");
    expect(formatPl(d({ qualifier: "ok", year: 1890 }))).toBe("ok. 1890");
    expect(formatPl(d({ qualifier: "przed", year: 1900 }))).toBe("przed 1900");
    expect(formatPl(d({ qualifier: "miedzy", year: 1890, year2: 1895 }))).toBe("1890–1895");
    expect(formatPl(d({ year: 1923, month: 3 }))).toBe("marzec 1923");
  });

  it("odmiana miesięcy po przyimkach", () => {
    expect(formatPl(d({ qualifier: "przed", year: 1923, month: 3 }))).toBe("przed marcem 1923");
    expect(formatPl(d({ qualifier: "po", year: 1923, month: 11 }))).toBe("po listopadzie 1923");
    expect(formatPl(d({ qualifier: "ok", year: 1923, month: 9 }))).toBe("ok. września 1923");
    expect(formatPl(d({ qualifier: "po", year: 1945, month: 5, day: 8 }))).toBe("po 8 maja 1945");
  });

  it("przedział z pełnymi datami ma półpauzę ze spacjami", () => {
    expect(formatPl(d({ qualifier: "miedzy", year: 1890, month: 3, day: 1, year2: 1890, month2: 6, day2: 30 }))).toBe(
      "1 marca 1890 – 30 czerwca 1890",
    );
  });

  it("brak daty → pusty tekst", () => {
    expect(formatPl(null)).toBe("");
  });
});

describe("sortKey", () => {
  it("porządek: przed 1900 < 1900 < 1 stycznia 1900 < po 1900 < 1901", () => {
    const order = [
      d({ year: 1899, month: 12, day: 31 }),
      d({ qualifier: "przed", year: 1900 }),
      d({ year: 1900 }),
      d({ qualifier: "ok", year: 1900 }),
      d({ year: 1900, month: 1, day: 1 }),
      d({ year: 1900, month: 12, day: 31 }),
      d({ qualifier: "po", year: 1900 }),
      d({ year: 1901 }),
    ].map(sortKey);
    for (let i = 1; i < order.length; i++) expect(order[i]!).toBeGreaterThanOrEqual(order[i - 1]!);
    expect(sortKey(d({ qualifier: "przed", year: 1900 }))).toBe(189999999);
  });

  it("„między” sortuje wg początku przedziału", () => {
    expect(sortKey(d({ qualifier: "miedzy", year: 1890, year2: 1895 }))).toBe(sortKey(d({ year: 1890 })));
  });
});

describe("validateFuzzyDate", () => {
  it("odrzuca nieistniejące dni i odwrócone przedziały", () => {
    expect(validateFuzzyDate(d({ year: 1900, month: 2, day: 29 }))).toMatch(/nie istnieje/);
    expect(validateFuzzyDate(d({ year: 1904, month: 2, day: 29 }))).toBeNull();
    expect(validateFuzzyDate(d({ qualifier: "miedzy", year: 1895, year2: 1890 }))).toMatch(/późniejsza/);
    expect(validateFuzzyDate(d({ qualifier: "miedzy", year: 1890 }))).toMatch(/drugą datę/);
    expect(validateFuzzyDate(d({ year: 1900, day: 3 }))).toMatch(/miesiąc/);
  });
});
