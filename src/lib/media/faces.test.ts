import { describe, expect, it } from "vitest";
import { faceLabels, type FaceLabel } from "./faces";

const width = (t: string) => t.length * 7 + 12;
const H = 22;
const tag = (id: string, name: string, x: number, y = 0.3, w = 0.1, h = 0.15) => ({ id, name, shortName: name.split(" ")[0]!, face: { x, y, w, h } });
const family = [tag("a", "Antoni Józef Żółkiewski", 0.22), tag("b", "Rozalia Żółkiewska z d. Wiśniewska", 0.43), tag("c", "Franciszek Żółkiewski", 0.63, 0.42), tag("d", "Zofia Żółkiewska", 0.77, 0.46)];
const overlaps = (ls: FaceLabel[]) =>
  ls.flatMap((a, i) => ls.slice(i + 1).filter((b) => a.x < b.x + width(b.text) && b.x < a.x + width(a.text) && a.y < b.y + H && b.y < a.y + H));

describe("podpisy twarzy", () => {
  it("szeroki ekran: pełne imiona i nazwiska pod twarzami", () => {
    const ls = faceLabels(family, { width: 1400, height: 900 }, width);
    expect(ls.map((l) => l.text)).toEqual(family.map((f) => f.name));
    expect(ls[0]!.y).toBeCloseTo(0.45 * 900 + 4);
    expect(overlaps(ls)).toEqual([]);
  });

  it("telefon: same imiona, bez nachodzenia, w granicach zdjęcia", () => {
    const ls = faceLabels(family, { width: 390, height: 268 }, width);
    expect(ls.map((l) => l.text)).toEqual(["Antoni", "Rozalia", "Franciszek", "Zofia"]);
    expect(overlaps(ls)).toEqual([]);
    for (const l of ls) {
      expect(l.x).toBeGreaterThanOrEqual(0);
      expect(l.x + width(l.text)).toBeLessThanOrEqual(390);
    }
  });

  it("twarze tuż obok siebie i przy brzegu: podpisy w różnych wierszach", () => {
    const row = Array.from({ length: 6 }, (_, i) => tag(`t${i}`, "Bronisława Nowak", i * 0.16, 0.4, 0.13, 0.12));
    const ls = faceLabels(row, { width: 390, height: 260 }, width);
    expect(overlaps(ls)).toEqual([]);
    expect(new Set(ls.map((l) => l.y)).size).toBeGreaterThan(1);
  });

  it("osoby bez zaznaczonej twarzy pomijane", () => {
    expect(faceLabels([{ id: "x", name: "Jan", shortName: "Jan", face: null }], { width: 100, height: 100 }, width)).toEqual([]);
  });
});
