import { describe, expect, it } from "vitest";
import { viewFromParams, viewHref, viewParams, type SharedView } from "./share";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const read = (href: string) => {
  const params = new URL(href, "https://x.example").searchParams;
  return viewFromParams((k) => params.get(k));
};

describe("widok drzewa w adresie", () => {
  it("link i odczyt są odwrotnością", () => {
    const views: SharedView[] = [
      { filter: { kind: "galaz", personId: A }, range: null, colors: null },
      { filter: { kind: "nazwisko", key: "zolkiewski" }, range: { personId: A, up: 2, down: null, open: [] }, colors: B },
      { filter: null, range: { personId: B, up: null, down: 0, open: [] }, colors: null },
      { filter: null, range: null, colors: A },
    ];
    for (const v of views) expect(read(viewHref(v, B))).toEqual(v);
  });

  it("wybrana osoba i polskie znaki w nazwisku", () => {
    expect(viewHref({ filter: null, range: null, colors: null })).toBe("/drzewo");
    expect(viewHref({ filter: null, range: null, colors: null }, A)).toBe(`/drzewo?osoba=${A}`);
    const href = viewHref({ filter: { kind: "nazwisko", key: "łęcki" }, range: null, colors: null });
    expect(href).not.toContain("ł");
    expect(read(href)?.filter).toEqual({ kind: "nazwisko", key: "łęcki" });
    expect(viewParams({ filter: null, range: { personId: A, up: 3, down: 1, open: ["gora:x"] }, colors: null })).toEqual([["pokolenia", `${A}:3:1`]]);
  });

  it("adres bez widoku albo z błędnymi wartościami", () => {
    expect(read("/drzewo")).toBeNull();
    expect(read(`/drzewo?osoba=${A}`)).toBeNull();
    expect(read("/drzewo?galaz=nie-id&kolory=1&pokolenia=x:1:1")).toBeNull();
    expect(read(`/drzewo?pokolenia=${A}:w:w`)).toBeNull();
    expect(read(`/drzewo?pokolenia=${A}:2`)).toBeNull();
    expect(read(`/drzewo?pokolenia=${A}:2:-1`)).toBeNull();
    expect(read(`/drzewo?nazwisko=${"a".repeat(201)}`)).toBeNull();
    // Gałąź ma pierwszeństwo przed nazwiskiem (widok jest jeden).
    expect(read(`/drzewo?galaz=${A}&nazwisko=x`)?.filter).toEqual({ kind: "galaz", personId: A });
  });
});
