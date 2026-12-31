import { describe, expect, it } from "vitest";
import { computeLayout } from "@/lib/layout";
import { buildSeedRows } from "@/lib/seed";
import { generateLargeFixture } from "@/lib/seed/large";
import { treeFromSeed } from "../../../tests/support/layout-from-seed";
import { miniBars, miniFrame, miniNames, miniTarget, miniView } from "./mini-map";
import { toLayoutInput } from "./model";
import { buildIndex } from "./relations";
import { surnameFocus, surnameKey, surnameMembers } from "./view";

const CARD = 184;
/** Pasy z `d` ścieżki: [x, y, szerokość, wysokość]. */
const bars = (d: string) => [...d.matchAll(/M([-\d.]+),([-\d.]+)h([-\d.]+)v([-\d.]+)/g)].map((m) => m.slice(1).map(Number) as [number, number, number, number]);

describe("miniatura drzewa", () => {
  const big = treeFromSeed(buildSeedRows(generateLargeFixture()));
  const L = computeLayout(toLayoutInput(big));
  const f = miniFrame(L.bounds, L.rows.length, CARD, 320);

  it("bardzo szerokie drzewo: każde pokolenie to osobny, dobrze widoczny pas na całą szerokość miniatury", () => {
    expect(L.bounds.width / L.bounds.height).toBeGreaterThan(40); // z zachowaniem proporcji zostałaby kreska
    const all = bars(miniBars(L.nodes, f));
    const ys = [...new Set(all.map((b) => b[1]))].sort((a, b) => a - b);
    expect(ys).toHaveLength(L.rows.length);
    for (const b of all) expect(b[3]).toBeGreaterThanOrEqual(3);
    ys.slice(1).forEach((y, i) => expect(y - ys[i]!).toBeGreaterThan(all[0]![3] + 2)); // przerwa między pasami
    expect(Math.min(...all.map((b) => b[0]))).toBeGreaterThanOrEqual(0);
    expect(Math.max(...all.map((b) => b[0] + b[2]))).toBeLessThanOrEqual(320);
    expect(Math.max(...all.map((b) => b[0] + b[2])) - Math.min(...all.map((b) => b[0]))).toBeGreaterThan(290);
    expect(all.length).toBeLessThan(L.nodes.length); // sąsiednie karty zlane w jeden pas
  });

  it("małe drzewo nie rozdyma się na całą miniaturę; pusta lista — pusty rysunek", () => {
    const small = miniFrame({ x: 0, y: -42, width: 408, height: 106 }, 1, CARD, 320);
    const [bar] = bars(miniBars([{ row: 0, x: 0, y: 0, width: CARD, height: 64 }], small));
    expect(bar![2]).toBeLessThan(30);
    expect(bar![0]).toBeGreaterThan(100);
    expect(miniBars([], f)).toBe("");
  });

  it("ramka: widoczny fragment, zawsze w miniaturze i nie węższa niż 8 px", () => {
    const near = miniView({ x: 20000, y: 0, width: 1400, height: 900 }, f);
    expect(near.width).toBeGreaterThanOrEqual(8);
    expect(near.x + near.width / 2).toBeCloseTo(20700 * f.sx + f.ox, 0);
    for (const v of [miniView({ x: -9e4, y: -9e4, width: 1e3, height: 1e3 }, f), miniView({ x: -1e6, y: -1e6, width: 3e6, height: 3e6 }, f), miniView({ x: 9e5, y: 9e5, width: 1e3, height: 1e3 }, f)]) {
      expect(v.x).toBeGreaterThanOrEqual(0);
      expect(v.y).toBeGreaterThanOrEqual(0);
      expect(v.x + v.width).toBeLessThanOrEqual(f.width);
      expect(v.y + v.height).toBeLessThanOrEqual(f.height);
    }
  });

  it("kliknięcie: w poziomie skok w to miejsce, bez wyjeżdżania poza drzewo; w pionie bez ruchu, gdy i tak widać całe", () => {
    const bounds = { x: 0, y: 0, width: 40000, height: 900 };
    const view = { x: 0, y: -100, width: 6000, height: 2000 };
    expect(miniTarget({ x: 20000, y: 50 }, view, bounds)).toEqual({ x: 20000, y: 900 });
    expect(miniTarget({ x: 39999, y: 50 }, view, bounds).x).toBe(37000);
    // Drzewo wyjechało z ekranu — wraca, choć mieści się całe.
    expect(miniTarget({ x: 10, y: 50 }, { ...view, y: 5000 }, bounds)).toEqual({ x: 3000, y: 1000 });
    // Przybliżone: pion też idzie za kliknięciem.
    expect(miniTarget({ x: 20000, y: 500 }, { x: 0, y: 0, width: 1000, height: 400 }, bounds)).toEqual({ x: 20000, y: 500 });
  });

  it("nazwiska największych rodzin: każde raz, bez nachodzenia, w granicach miniatury", () => {
    const w = (t: string) => t.length * 6.3;
    const names = miniNames(L.nodes, big, f, w, 14);
    expect(names.length).toBeGreaterThan(2);
    expect(names.length).toBeLessThanOrEqual(7);
    expect(new Set(names.map((n) => n.key)).size).toBe(names.length);
    names.forEach((a, i) => {
      expect(a.x - w(a.text) / 2).toBeGreaterThanOrEqual(0);
      expect(a.x + w(a.text) / 2).toBeLessThanOrEqual(f.width);
      names.slice(i + 1).forEach((b) => expect(Math.abs(a.x - b.x) < (w(a.text) + w(b.text)) / 2 && Math.abs(a.y - b.y) < 14).toBe(false));
    });
  });
});

describe("kliknięte nazwisko", () => {
  const tree = treeFromSeed(buildSeedRows());
  const index = buildIndex(tree);

  it("osoby z tym nazwiskiem od urodzenia, ich mężowie i żony oraz łączące ich związki", () => {
    const key = surnameKey("Łęcka");
    const members = surnameMembers(tree, key);
    const focus = surnameFocus(tree, index, key)!;
    expect(members.size).toBeGreaterThan(3);
    for (const id of members) expect(focus.persons.has(id)).toBe(true);
    expect(focus.persons.size).toBeGreaterThan(members.size);
    expect(focus.persons.size).toBeLessThan(tree.persons.length);
    for (const u of focus.unions) {
      const near = [...(index.partners.get(u) ?? []), ...(index.children.get(u) ?? [])];
      expect(near.some((id) => members.has(id))).toBe(true);
    }
  });

  it("nazwiska nie ma w drzewie → null", () => expect(surnameFocus(tree, index, "nieistniejace")).toBeNull());
});
