import { unionOffset, type Block } from "./blocks";
import type { Graph } from "./graph";

/*
  Faza 3: kolejność bloków w wierszach (minimalizacja krzyżowań).
  Start: przejście w głąb od najstarszych bloków (rodzice → dzieci w kolejności urodzenia; po drodze także rodzice
  współmałżonków), potem heurystyka barycentrum z przebiegami góra→dół i dół→góra. Zachowujemy najlepszy wynik
  (najmniej krzyżowań). Remisy: dotychczasowa kolejność → wynik deterministyczny.
*/

export type Rows = Block[][];

export type Placement = {
  graph: Graph;
  rows: Rows;
  blockOf: Map<string, Block>;
  /** Indeks karty w bloku. */
  indexIn: Map<string, number>;
  /** Wiersz bloku (po normalizacji w obrębie drzewa). */
  rowOf: Map<Block, number>;
};

const cmpId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function initialOrder(p: Placement, blocks: Block[]): void {
  const { graph, blockOf, rowOf } = p;
  const minBirth = (b: Block) => Math.min(...b.items.map((n) => graph.nodes.get(n)!.birthKey ?? Infinity));
  const roots = blocks
    .filter((b) => b.items.every((n) => !graph.parentUnion.has(n)))
    .sort((a, b) => rowOf.get(a)! - rowOf.get(b)! || minBirth(a) - minBirth(b) || cmpId(a.id, b.id));
  const visited = new Set<Block>();
  const rows: Rows = [];

  // Iteracyjny DFS (stos zadań), żeby długie linie nie przepełniły stosu wywołań.
  const visit = (start: Block) => {
    const stack: Block[] = [start];
    while (stack.length) {
      const b = stack.pop()!;
      if (visited.has(b)) continue;
      visited.add(b);
      const r = rowOf.get(b)!;
      (rows[r] ??= []).push(b);
      // Najpierw dzieci (rodzeństwo trzyma się razem), potem rodzice współmałżonków.
      const next: Block[] = [];
      const unions = [...b.unions].sort((x, y) => x.gap - y.gap);
      for (const bu of unions) for (const c of graph.unions.get(bu.unionId)!.children) next.push(blockOf.get(c)!);
      for (const n of b.items) {
        const pu = graph.parentUnion.get(n);
        if (pu) next.push(blockOf.get(graph.unions.get(pu)!.partners[0]!)!);
      }
      for (let i = next.length - 1; i >= 0; i--) if (!visited.has(next[i]!)) stack.push(next[i]!);
    }
  };
  for (const r of roots) visit(r);
  for (const b of blocks) visit(b); // na wszelki wypadek (bloki nieosiągalne)
  for (let i = 0; i < rows.length; i++) rows[i] ??= [];
  p.rows = rows;
}

type Positions = { node: Map<string, number>; union: Map<string, number> };

/** Pozycje „slotowe”: kolejny numer karty w wierszu (punkt związku = środek między kartami). */
function slotPositions(p: Placement): Positions {
  const node = new Map<string, number>();
  const union = new Map<string, number>();
  for (const row of p.rows) {
    let start = 0;
    for (const b of row) {
      b.items.forEach((n, i) => node.set(n, start + i));
      for (const bu of b.unions) union.set(bu.unionId, bu.gap < 0 ? start + bu.left : start + bu.gap + 0.5);
      start += b.items.length;
    }
  }
  return { node, union };
}

function mean(values: number[]): number | null {
  if (!values.length) return null;
  let s = 0;
  for (const v of values) s += v;
  return s / values.length;
}

function sortRow(row: Block[], key: (b: Block, i: number) => number | null): Block[] {
  const n = row.length;
  const center = (i: number) => (n > 1 ? i : 0);
  return row
    .map((b, i) => ({ b, i, k: key(b, i) ?? center(i) }))
    .sort((x, y) => x.k - y.k || x.i - y.i)
    .map((x) => x.b);
}

function downKey(p: Placement, pos: Positions) {
  return (b: Block) =>
    mean(b.items.flatMap((n) => (p.graph.parentUnion.has(n) ? [pos.union.get(p.graph.parentUnion.get(n)!)!] : [])));
}

function upKey(p: Placement, pos: Positions) {
  return (b: Block) => mean(b.unions.flatMap((bu) => p.graph.unions.get(bu.unionId)!.children.map((c) => pos.node.get(c)!)));
}

/** Liczba krzyżujących się linii rodzic → dziecko między sąsiednimi wierszami. */
export function countCrossings(p: Placement): number {
  const pos = slotPositions(p);
  let total = 0;
  for (let r = 0; r + 1 < p.rows.length; r++) {
    const edges: [number, number][] = [];
    for (const b of p.rows[r]!) {
      for (const bu of b.unions) {
        for (const c of p.graph.unions.get(bu.unionId)!.children) {
          if (p.rowOf.get(p.blockOf.get(c)!) === r + 1) edges.push([pos.union.get(bu.unionId)!, pos.node.get(c)!]);
        }
      }
    }
    edges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    for (let i = 0; i < edges.length; i++) {
      for (let j = i + 1; j < edges.length; j++) {
        if (edges[j]![0] > edges[i]![0] && edges[j]![1] < edges[i]![1]) total++;
      }
    }
  }
  return total;
}

export function minimizeCrossings(p: Placement, iterations: number): void {
  let best = p.rows.map((r) => [...r]);
  let bestCount = countCrossings(p);
  let stale = 0;
  for (let it = 0; it < iterations && bestCount > 0 && stale < 4; it++) {
    for (let r = 1; r < p.rows.length; r++) p.rows[r] = sortRow(p.rows[r]!, downKey(p, slotPositions(p)));
    for (let r = p.rows.length - 2; r >= 0; r--) p.rows[r] = sortRow(p.rows[r]!, upKey(p, slotPositions(p)));
    transpose(p);
    const count = countCrossings(p);
    if (count < bestCount) {
      bestCount = count;
      best = p.rows.map((r) => [...r]);
      stale = 0;
    } else stale++;
  }
  p.rows = best;
}

/**
 * Zamiana sąsiednich bloków, jeśli zmniejsza liczbę krzyżowań z wierszem wyżej i niżej (lokalna poprawka po barycentrum,
 * która wyciąga je z lokalnego minimum, np. gdy rodzeństwo rozjechało się przez rodzinę bez dzieci).
 * Liczymy tylko linie dwóch zamienianych bloków — pozostałe nie zmieniają wzajemnego położenia.
 */
export function transpose(p: Placement, maxPasses = 6): void {
  const { graph } = p;
  for (let pass = 0; pass < maxPasses; pass++) {
    let improved = false;
    for (let r = 0; r < p.rows.length; r++) {
      const pos = slotPositions(p);
      const row = p.rows[r]!;
      const ends = (b: Block) => {
        const up: number[] = [];
        const down: number[] = [];
        for (const n of b.items) {
          const pu = graph.parentUnion.get(n);
          if (pu && p.rowOf.get(p.blockOf.get(graph.unions.get(pu)!.partners[0]!)!) === r - 1) up.push(pos.union.get(pu)!);
        }
        for (const bu of b.unions) {
          for (const c of graph.unions.get(bu.unionId)!.children) {
            if (p.rowOf.get(p.blockOf.get(c)!) === r + 1) down.push(pos.node.get(c)!);
          }
        }
        return { up, down };
      };
      const cross = (a: number[], b: number[]) => {
        let left = 0; // a przed b: krzyżują się, gdy końcówka a jest dalej niż końcówka b
        let right = 0; // po zamianie
        for (const x of a) {
          for (const y of b) {
            if (x > y) left++;
            else if (x < y) right++;
          }
        }
        return [left, right] as const;
      };
      for (let i = 0; i + 1 < row.length; i++) {
        const A = ends(row[i]!);
        const B = ends(row[i + 1]!);
        const [u1, u2] = cross(A.up, B.up);
        const [d1, d2] = cross(A.down, B.down);
        if (u2 + d2 < u1 + d1) {
          [row[i], row[i + 1]] = [row[i + 1]!, row[i]!];
          improved = true;
        }
      }
    }
    if (!improved) break;
  }
}

/**
 * Para z jednym związkiem: osoba z rodzicami w drzewie stoi bliżej swoich rodziców (po stronie ich punktu związku);
 * gdy oboje mają rodziców — w kolejności punktów rodziców (bez krzyżowania linii). Wywoływane po wstępnym ułożeniu X.
 */
export function orientCouples(p: Placement, x: Map<Block, number>): boolean {
  let changed = false;
  const unionX = (uid: string) => {
    const u = p.graph.unions.get(uid)!;
    const b = p.blockOf.get(u.partners[0]!)!;
    const bu = b.unions.find((v) => v.unionId === uid)!;
    return x.get(b)! + unionOffset(b, bu);
  };
  for (const row of p.rows) {
    for (const b of row) {
      if (!b.flippable) continue;
      const [a, c] = b.items as [string, string];
      const pa = p.graph.parentUnion.get(a);
      const pc = p.graph.parentUnion.get(c);
      const mid = x.get(b)! + b.width / 2;
      let flip = false;
      if (pa && pc) flip = unionX(pa) > unionX(pc);
      else if (pa) flip = unionX(pa) > mid + 1;
      else if (pc) flip = unionX(pc) < mid - 1;
      if (flip) {
        b.items.reverse();
        b.widths.reverse();
        const gap = b.width - b.widths[0]! - b.widths[1]!;
        b.offsets = [0, b.widths[0]! + gap];
        p.indexIn.set(b.items[0]!, 0);
        p.indexIn.set(b.items[1]!, 1);
        changed = true;
      }
    }
  }
  return changed;
}
