import type { LayoutNode, LayoutResult } from "@/lib/layout";
import type { TreeData } from "./model";
import { surnameClusters } from "./surname-labels";

/*
  Miniatura drzewa. Drzewo ma kilka wierszy i nawet ponad 100 000 px szerokości, więc miniatura z zachowanymi proporcjami była
  kreską grubości włosa. Tutaj szerokość i wysokość mają osobne skale: każde pokolenie to czytelny pas, a przerwy w pasach pokazują,
  gdzie kończy się która część drzewa. Czyste funkcje — wszystko w pikselach miniatury.
*/

/** Margines wewnątrz ramki (px). */
export const MINI_PAD = 8;
/** Najwyższy wiersz (px) i najszersza karta — małe wycinki drzewa nie rozdymają się na całą miniaturę. */
const ROW_MAX = 16;
const CARD_MAX = 26;

type Bounds = LayoutResult["bounds"];
type Box = { x: number; y: number; width: number; height: number };

export type MiniFrame = {
  width: number;
  height: number;
  /** Skale osobne dla obu osi i początek układu: `px = x * sx + ox`. */
  sx: number;
  sy: number;
  ox: number;
  oy: number;
};

export const miniHeight = (rows: number) => Math.max(56, Math.min(144, rows * ROW_MAX + 2 * MINI_PAD));

export function miniFrame(bounds: Bounds, rows: number, cardWidth: number, width: number, height = miniHeight(rows)): MiniFrame {
  const sx = Math.min((width - 2 * MINI_PAD) / Math.max(1, bounds.width), CARD_MAX / cardWidth);
  const sy = Math.min(height - 2 * MINI_PAD, rows * ROW_MAX) / Math.max(1, bounds.height);
  return {
    width,
    height,
    sx,
    sy,
    ox: (width - bounds.width * sx) / 2 - bounds.x * sx,
    oy: (height - bounds.height * sy) / 2 - bounds.y * sy,
  };
}

/**
 * Pasy pokoleń jako jeden `d` ścieżki SVG. Karty bliżej siebie niż `join` px zlewają się w jeden pas — tysiące osób to
 * kilkaset prostokątów. `minWidth` — najwęższy pas, żeby pojedyncza osoba też była widoczna.
 */
export function miniBars(nodes: Pick<LayoutNode, "row" | "x" | "y" | "width" | "height">[], f: MiniFrame, minWidth = 1, join = 0.6): string {
  const rows = new Map<number, { y: number; h: number; spans: [number, number][] }>();
  for (const n of nodes) {
    const row = rows.get(n.row) ?? { y: n.y * f.sy + f.oy, h: Math.max(3, n.height * f.sy), spans: [] };
    if (!row.spans.length) rows.set(n.row, row);
    const mid = (n.x + n.width / 2) * f.sx + f.ox;
    const w = Math.max(minWidth, n.width * f.sx);
    row.spans.push([mid - w / 2, mid + w / 2]);
  }
  const num = (v: number) => Math.round(v * 100) / 100;
  let d = "";
  for (const { y, h, spans } of rows.values()) {
    spans.sort((a, b) => a[0] - b[0]);
    let [from, to] = spans[0]!;
    const put = () => (d += `M${num(from)},${num(y)}h${num(to - from)}v${num(h)}h${num(from - to)}z`);
    for (const [a, b] of spans) {
      if (a - to > join) {
        put();
        from = a;
        to = b;
      } else to = Math.max(to, b);
    }
    put();
  }
  return d;
}

/** Widoczny fragment drzewa jako ramka na miniaturze, przycięta do niej; przy dużym drzewie nie węższa niż `min` px. */
export function miniView(view: Box, f: MiniFrame, min = 8): Box {
  const axis = (from: number, size: number, max: number) => {
    const a = Math.max(1, Math.min(max - 1, from));
    const b = Math.max(1, Math.min(max - 1, from + size));
    const s = Math.max(min, b - a);
    return [Math.max(1, Math.min(max - 1 - s, a - (s - (b - a)) / 2)), s] as const;
  };
  const [x, width] = axis(view.x * f.sx + f.ox, view.width * f.sx, f.width);
  const [y, height] = axis(view.y * f.sy + f.oy, view.height * f.sy, f.height);
  return { x, y, width, height };
}

/**
 * Nowy środek widoku po kliknięciu miniatury (współrzędne drzewa). Widok nie wyjeżdża poza drzewo, a w kierunku, w którym
 * drzewo i tak mieści się całe (zwykle wysokość), przesuwa się tylko tyle, żeby było całe widać.
 */
export function miniTarget(wanted: { x: number; y: number }, view: Box, bounds: Bounds): { x: number; y: number } {
  const axis = (to: number, from: number, visible: number, min: number, size: number) => {
    const fits = visible >= size;
    const a = min + visible / 2;
    const b = min + size - visible / 2;
    return Math.max(Math.min(a, b), Math.min(Math.max(a, b), fits ? from + visible / 2 : to));
  };
  return {
    x: axis(wanted.x, view.x, view.width, bounds.x, bounds.width),
    y: axis(wanted.y, view.y, view.height, bounds.y, bounds.height),
  };
}

export type MiniName = { key: string; text: string; x: number; y: number };

/** Nazwiska największych rodzin na miniaturze: po jednym podpisie na rodzinę, najwyżej `limit`, bez nachodzenia. */
export function miniNames(nodes: LayoutNode[], tree: TreeData, f: MiniFrame, width: (text: string) => number, lineHeight: number, limit = 7): MiniName[] {
  const out: (MiniName & { w: number })[] = [];
  const seen = new Set<string>();
  for (const c of surnameClusters(nodes, tree, { x: f.sx, y: f.sy }, { x: 26, y: 40 })) {
    if (out.length >= limit || c.count < 4) break;
    if (seen.has(c.key)) continue;
    const w = width(c.text);
    if (w > f.width - 8) continue;
    const x = Math.max(4 + w / 2, Math.min(f.width - 4 - w / 2, c.x + f.ox));
    const y = Math.max(lineHeight / 2 + 2, Math.min(f.height - lineHeight / 2 - 2, c.y + f.oy));
    if (out.some((o) => Math.abs(o.x - x) < (o.w + w) / 2 + 4 && Math.abs(o.y - y) < lineHeight)) continue;
    seen.add(c.key);
    out.push({ key: c.key, text: c.text, x, y, w });
  }
  return out.map(({ key, text, x, y }) => ({ key, text, x, y }));
}
