import { unionOffset, type Block } from "./blocks";
import type { Placement } from "./order";
import type { LayoutOptions } from "./types";

/*
  Faza 4a: współrzędne X bloków. Kolejność w wierszu jest już ustalona; szukamy pozycji, które
  - stawiają punkt związku nad środkiem jego dzieci (przebieg dół→góra),
  - stawiają grupę rodzeństwa pod punktem związku rodziców (przebieg góra→dół),
  przy twardym warunku braku nakładania (minimalny odstęp). Każdy wiersz rozwiązujemy dokładnie metodą
  najmniejszych kwadratów z ograniczeniem kolejności (regresja izotoniczna, algorytm PAV) — bez iteracyjnego „rozpychania”.
*/

const FREE_WEIGHT = 1e-3;

/** min Σ wᵢ(xᵢ − dᵢ)²  przy  xᵢ₊₁ ≥ xᵢ + sepᵢ. Złożoność O(n). */
export function placeRow(desired: number[], weights: number[], sep: number[]): number[] {
  const n = desired.length;
  const offset: number[] = new Array(n);
  let acc = 0;
  for (let i = 0; i < n; i++) {
    offset[i] = acc;
    acc += sep[i] ?? 0;
  }
  // y = x − offset musi być niemalejące.
  const pools: { w: number; wt: number; count: number }[] = [];
  for (let i = 0; i < n; i++) {
    pools.push({ w: weights[i]!, wt: weights[i]! * (desired[i]! - offset[i]!), count: 1 });
    while (pools.length > 1) {
      const b = pools[pools.length - 1]!;
      const a = pools[pools.length - 2]!;
      if (a.wt / a.w <= b.wt / b.w) break;
      pools.pop();
      a.w += b.w;
      a.wt += b.wt;
      a.count += b.count;
    }
  }
  const out: number[] = new Array(n);
  let i = 0;
  for (const pool of pools) {
    const y = pool.wt / pool.w;
    for (let k = 0; k < pool.count; k++, i++) out[i] = y + offset[i]!;
  }
  return out;
}

export function assignX(p: Placement, options: LayoutOptions, start?: Map<Block, number>): Map<Block, number> {
  const { graph, blockOf, indexIn } = p;
  const x = new Map<Block, number>();
  if (start) for (const [b, v] of start) x.set(b, v);
  else {
    for (const row of p.rows) {
      let acc = 0;
      for (const b of row) {
        x.set(b, acc);
        acc += b.width + options.blockGap;
      }
    }
  }

  const center = (node: string) => {
    const b = blockOf.get(node)!;
    const i = indexIn.get(node)!;
    return x.get(b)! + b.offsets[i]! + b.widths[i]! / 2;
  };
  const unionAt = new Map<string, { b: Block; off: () => number }>();
  for (const row of p.rows) {
    for (const b of row) for (const bu of b.unions) unionAt.set(bu.unionId, { b, off: () => unionOffset(b, bu) });
  }
  const unionX = (uid: string) => {
    const at = unionAt.get(uid)!;
    return x.get(at.b)! + at.off();
  };

  const solve = (row: Block[], shift: (b: Block) => { s: number; w: number } | null) => {
    if (!row.length) return;
    const desired: number[] = [];
    const weights: number[] = [];
    for (const b of row) {
      const r = shift(b);
      desired.push(x.get(b)! + (r ? r.s : 0));
      weights.push(r ? r.w : FREE_WEIGHT);
    }
    const sep = row.map((b) => b.width + options.blockGap);
    const placed = placeRow(desired, weights, sep);
    row.forEach((b, i) => x.set(b, placed[i]!));
  };

  /*
    Jedna funkcja celu dla całego drzewa: Σ (punkt związku − środek jego dzieci)². Dla wiersza liczymy jednocześnie
    przyciąganie „w dół” (punkty związków bloku nad środkiem dzieci) i „w górę” (grupa rodzeństwa pod punktem rodziców),
    więc każde rozwiązanie wiersza zmniejsza tę samą wartość — układ nie „puchnie” z kolejnymi iteracjami.
  */
  const shift = (b: Block) => {
    const row = p.rowOf.get(b)!;
    let s = 0;
    let w = 0;
    for (const bu of b.unions) {
      const kids = graph.unions.get(bu.unionId)!.children;
      if (!kids.length) continue;
      let sum = 0;
      for (const k of kids) sum += center(k);
      s += (sum / kids.length - unionX(bu.unionId)) * kids.length;
      w += kids.length;
    }
    for (const n of b.items) {
      const pu = graph.parentUnion.get(n);
      if (!pu) continue;
      const sibs = graph.unions.get(pu)!.children.filter((c) => p.rowOf.get(blockOf.get(c)!) === row);
      let sum = 0;
      for (const c of sibs) sum += center(c);
      s += unionX(pu) - sum / sibs.length;
      w += 1;
    }
    return w ? { s: s / w, w } : null;
  };

  for (let k = 0; k < options.coordIterations; k++) {
    for (let r = p.rows.length - 1; r >= 0; r--) solve(p.rows[r]!, shift);
    for (let r = 0; r < p.rows.length; r++) solve(p.rows[r]!, shift);
  }
  return x;
}
