import { describe, expect, it } from "vitest";
import { roundedPath } from "./tree-lines";

describe("roundedPath", () => {
  it("zaokrągla narożniki łamanej, zaczyna i kończy w tych samych punktach", () => {
    expect(roundedPath([[0, 0], [0, 40], [60, 40], [60, 80]])).toBe("M0,0 L0,30 Q0,40 10,40 L50,40 Q60,40 60,50 L60,80");
  });
  it("krótkie odcinki: promień najwyżej połowa odcinka", () => {
    expect(roundedPath([[0, 0], [0, 8], [100, 8]])).toBe("M0,0 L0,4 Q0,8 4,8 L100,8");
  });
  it("odcinek prosty i pusta lista", () => {
    expect(roundedPath([[0, 0], [24, 0]])).toBe("M0,0 L24,0");
    expect(roundedPath([])).toBe("");
  });
});
