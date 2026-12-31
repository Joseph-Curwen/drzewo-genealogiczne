import { describe, expect, it } from "vitest";
import type { Rect } from "./model";
import { clampView, fitInto, FULL, rectBetween, viewFor, zoomAt, type Size } from "./zoom";

const area = { w: 1000, h: 600 };
const scan = { w: 3000, h: 4000 };
/** Położenie prostokąta na ekranie (px od lewego górnego rogu pola). */
function onScreen(r: Rect, natural: Size, a: Size) {
  const v = viewFor(r, natural, a);
  const f = fitInto(natural, a);
  const left = a.w / 2 + v.x + v.s * (r.x - 0.5) * f.w;
  const top = a.h / 2 + v.y + v.s * (r.y - 0.5) * f.h;
  return { left, top, right: left + v.s * r.w * f.w, bottom: top + v.s * r.h * f.h, s: v.s };
}

describe("powiększanie skanu", () => {
  it("fragment trafia w całości do pola, wyśrodkowany i wyraźnie większy", () => {
    const b = onScreen({ x: 0.3, y: 0.55, w: 0.4, h: 0.05 }, scan, area);
    expect(b.s).toBeGreaterThan(4);
    expect((b.left + b.right) / 2).toBeCloseTo(500);
    expect((b.top + b.bottom) / 2).toBeCloseTo(300);
    expect(b.right - b.left).toBeCloseTo(900);
  });

  it("fragment przy krawędzi, w rogu i na całym skanie nadal mieści się w polu", () => {
    for (const a of [area, { w: 390, h: 380 }]) {
      for (const r of [{ x: 0, y: 0, w: 0.2, h: 0.03 }, { x: 0.9, y: 0.95, w: 0.1, h: 0.05 }, { x: 0, y: 0, w: 1, h: 1 }, { x: 0, y: 0.4, w: 1, h: 0.02 }]) {
        const b = onScreen(r, scan, a);
        expect(b.left).toBeGreaterThanOrEqual(-0.01);
        expect(b.top).toBeGreaterThanOrEqual(-0.01);
        expect(b.right).toBeLessThanOrEqual(a.w + 0.01);
        expect(b.bottom).toBeLessThanOrEqual(a.h + 0.01);
      }
    }
  });

  it("mały skan nie jest rozmazywany ponad miarę, powiększenie najwyżej 12×", () => {
    expect(onScreen({ x: 0.4, y: 0.4, w: 0.01, h: 0.01 }, { w: 450, h: 600 }, area).s).toBeCloseTo(3);
    expect(onScreen({ x: 0.4, y: 0.4, w: 0.001, h: 0.001 }, { w: 9000, h: 12000 }, area).s).toBe(12);
  });

  it("punkt pod palcem zostaje w miejscu, powrót do 1× wyśrodkowuje", () => {
    const at = { x: 100, y: -50 };
    const v = zoomAt(FULL, 2, at, area);
    expect(v).toEqual({ s: 2, x: -100, y: 50 });
    expect(zoomAt(v, 0.1, at, area)).toEqual(FULL);
    expect(clampView({ s: 2, x: 9999, y: -9999 }, area)).toEqual({ s: 2, x: 500, y: -300 });
  });

  it("zaznaczony prostokąt: dowolny kierunek ciągnięcia, przycięty do skanu", () => {
    expect(rectBetween({ x: 0.5, y: 0.61234 }, { x: 0.25, y: 1.4 })).toEqual({ x: 0.25, y: 0.6123, w: 0.25, h: 0.3877 });
  });
});
