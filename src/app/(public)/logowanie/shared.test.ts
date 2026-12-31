import { describe, expect, it } from "vitest";
import { safeNext } from "./shared";

describe("przekierowanie po logowaniu", () => {
  it.each(["/\t/obca.pl", "/x/..//obca.pl", "/.//obca.pl", "//obca.pl", "/\\obca.pl", "/\n/obca.pl", "https://obca.pl", "javascript:alert(1)", "", null])("%j → strona główna", (t) => {
    expect(safeNext(t)).toBe("/");
  });
  it("zostawia adresy strony", () => {
    expect(safeNext("/drzewo?osoba=1&x=ż#a")).toBe("/drzewo?osoba=1&x=%C5%BC#a");
    expect(safeNext("/galeria")).toBe("/galeria");
  });
});
