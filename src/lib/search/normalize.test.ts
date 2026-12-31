import { describe, expect, it } from "vitest";
import { normalizeSearch, searchTerms } from "./normalize";

describe("normalizacja wyszukiwania", () => {
  it("usuwa polskie znaki, w tym ł i Ł (których NFD nie rozkłada)", () => {
    expect(normalizeSearch("Łęcka")).toBe("lecka");
    expect(normalizeSearch("ŻÓŁKIEWSKI")).toBe("zolkiewski");
    expect(normalizeSearch("ąęłżźćńóś ĄĘŁŻŹĆŃÓŚ")).toBe("aelzzcnos aelzzcnos");
  });

  it("„lecka” znajduje „Łęcka”, a „Zolkiewska” — „Żółkiewska”", () => {
    expect(normalizeSearch("Łęcka").includes(normalizeSearch("lecka"))).toBe(true);
    expect(normalizeSearch("Żółkiewska")).toBe(normalizeSearch("Zolkiewska"));
  });

  it("dzieli zapytanie na słowa i ignoruje nadmiarowe spacje", () => {
    expect(searchTerms("  Józef   Łęcki ")).toEqual(["jozef", "lecki"]);
    expect(searchTerms("")).toEqual([]);
  });
});
