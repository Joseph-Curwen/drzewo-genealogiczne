import type { Rect } from "./model";

/** Widok zdjęcia w nakładce: powiększenie i przesunięcie środka zdjęcia względem środka pola (px). */
export type View = { s: number; x: number; y: number };
export type Size = { w: number; h: number };
export type Pt = { x: number; y: number };

export const FULL: View = { s: 1, x: 0, y: 0 };
/** Skany mają do 4000 px — na telefonie 12× to mniej więcej jeden piksel skanu na piksel ekranu. */
const MAX = 12;

const between = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Zdjęcie dopasowane do pola (bez powiększenia). */
export function fitInto(natural: Size, area: Size): Size {
  const k = Math.min(area.w / natural.w, area.h / natural.h);
  return { w: natural.w * k, h: natural.h * k };
}

/** Powiększenie 1–12× i tylko takie przesunięcie, żeby zdjęcie nie uciekło z pola. */
export function clampView(v: View, area: Size): View {
  const s = between(v.s, 1, MAX);
  if (s === 1) return FULL;
  const mx = (area.w * (s - 1)) / 2;
  const my = (area.h * (s - 1)) / 2;
  return { s, x: between(v.x, -mx, mx), y: between(v.y, -my, my) };
}

/** Powiększenie względem punktu (px od środka pola). */
export function zoomAt(from: View, factor: number, at: Pt, area: Size): View {
  const s = between(from.s * factor, 1, MAX);
  const k = s / from.s;
  return clampView({ s, x: at.x - (at.x - from.x) * k, y: at.y - (at.y - from.y) * k }, area);
}

/** Widok, w którym fragment wypełnia większość pola, ale nie jest rozciągnięty ponad 3 px ekranu na piksel skanu. */
export function viewFor(rect: Rect, natural: Size, area: Size): View {
  const fit = fitInto(natural, area);
  const s = Math.min((area.w * 0.9) / (rect.w * fit.w), (area.h * 0.75) / (rect.h * fit.h), Math.max(1, (3 * natural.w) / fit.w));
  const v = clampView({ s, x: 0, y: 0 }, area);
  return clampView({ s: v.s, x: -v.s * (rect.x + rect.w / 2 - 0.5) * fit.w, y: -v.s * (rect.y + rect.h / 2 - 0.5) * fit.h }, area);
}

/** Prostokąt między dwoma punktami (ułamki zdjęcia), przycięty do zdjęcia i zaokrąglony do setnych procenta. */
export function rectBetween(a: Pt, b: Pt): Rect {
  const r = (n: number) => Math.round(between(n, 0, 1) * 10_000) / 10_000;
  const [x1, x2, y1, y2] = [r(Math.min(a.x, b.x)), r(Math.max(a.x, b.x)), r(Math.min(a.y, b.y)), r(Math.max(a.y, b.y))];
  return { x: x1, y: y1, w: r(x2 - x1), h: r(y2 - y1) };
}
