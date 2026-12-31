import { buildBlocks, unionOffset, type Block } from "./blocks";
import { assignX } from "./coords";
import { buildUnionsAndEdges } from "./edges";
import { buildGraph, type Graph } from "./graph";
import { initialOrder, minimizeCrossings, orientCouples, type Placement } from "./order";
import { computeRanks } from "./rank";
import { DEFAULT_LAYOUT_OPTIONS, type LayoutInput, type LayoutNode, type LayoutOptions, type LayoutResult, type LayoutRow } from "./types";

export * from "./types";

/**
 * Układ całego drzewa: czysta, deterministyczna funkcja.
 * Fazy: graf → ranking pokoleń → bloki rodzinne → kolejność (barycentrum) → współrzędne X → linie ortogonalne.
 * Niezależne drzewa (grupy osób bez żadnego powiązania) są układane osobno i stawiane obok siebie (największe pierwsze).
 * Rzuca `LayoutError`, gdy danych nie da się ułożyć (cykl rodzic–dziecko itp.).
 */
export function computeLayout(input: LayoutInput, partial: Partial<LayoutOptions> = {}): LayoutResult {
  const options: LayoutOptions = { ...DEFAULT_LAYOUT_OPTIONS, ...partial };
  const graph = buildGraph(input, options);
  const rank = computeRanks(graph);
  const blocks = buildBlocks(graph, rank, options);

  const generationOf = new Map(input.persons.flatMap((p) => (p.generation == null ? [] : [[p.id, p.generation] as const])));
  const blockOf = new Map<string, Block>();
  const indexIn = new Map<string, number>();
  for (const b of blocks) b.items.forEach((n, i) => (blockOf.set(n, b), indexIn.set(n, i)));

  // Niezależne drzewa.
  const components = relationComponents(graph, blocks, blockOf);
  components.sort((a, b) => b.length - a.length || (a[0]!.id < b[0]!.id ? -1 : 1));

  const blockX = new Map<Block, number>();
  const rowOf = new Map<Block, number>();
  const generationShift = new Map<Block[], number>();
  let offsetX = 0;
  for (const comp of components) {
    const minRank = Math.min(...comp.map((b) => b.row));
    for (const b of comp) rowOf.set(b, b.row - minRank);
    const p: Placement = { graph, rows: [], blockOf, indexIn, rowOf };
    initialOrder(p, comp);
    minimizeCrossings(p, options.orderIterations);
    let x = assignX(p, options);
    if (orientCouples(p, x)) x = assignX(p, options, x);
    compactGaps(graph, comp, x, blockOf, indexIn, options.blockGap * 2);
    let minX = Infinity;
    let maxX = -Infinity;
    for (const b of comp) {
      minX = Math.min(minX, x.get(b)!);
      maxX = Math.max(maxX, x.get(b)! + b.width);
    }
    for (const b of comp) blockX.set(b, Math.round(x.get(b)! - minX + offsetX));
    offsetX += maxX - minX + options.componentGap;
    const shifts = comp.flatMap((b) => b.items.flatMap((n) => generationOf.get(n) ?? []).map((g) => g - rowOf.get(b)!)).sort((a, b) => a - b);
    generationShift.set(comp, shifts[Math.floor(shifts.length / 2)] ?? 1);
  }
  // Osobne części na wysokości swoich pokoleń; puste wiersze między nimi pomijamy.
  const used = [...new Set(components.flatMap((comp) => comp.map((b) => rowOf.get(b)! + generationShift.get(comp)!)))].sort((a, b) => a - b);
  const rowIndex = new Map(used.map((g, i) => [g, i]));
  const componentOf = new Map<Block, number>();
  components.forEach((comp, i) => {
    for (const b of comp) {
      componentOf.set(b, i);
      rowOf.set(b, rowIndex.get(rowOf.get(b)! + generationShift.get(comp)!)!);
    }
  });

  const rowHeight = options.cardHeight + options.rowGap;
  const rowY = (r: number) => r * rowHeight;
  const nodes: LayoutNode[] = [];
  for (const b of blocks) {
    const row = rowOf.get(b)!;
    b.items.forEach((id, i) => {
      const n = graph.nodes.get(id)!;
      nodes.push({
        id,
        kind: n.kind,
        personId: n.personId,
        unionId: n.unionId,
        x: blockX.get(b)! + b.offsets[i]!,
        y: rowY(row),
        width: b.widths[i]!,
        height: options.cardHeight,
        row,
        component: componentOf.get(b)!,
      });
    });
  }
  nodes.sort((a, b) => a.row - b.row || a.x - b.x);

  const { unions, edges } = buildUnionsAndEdges({ graph, blocks, blockX, rowOf, rowY, blockOf, indexIn }, options);

  const maxRow = Math.max(0, ...nodes.map((n) => n.row));
  const rows: LayoutRow[] = [];
  for (let r = 0; r <= maxRow; r++) rows.push({ index: r, y: rowY(r), generation: used[r] ?? r + 1 });

  let minX = Infinity;
  let maxX = -Infinity;
  for (const n of nodes) {
    minX = Math.min(minX, n.x);
    maxX = Math.max(maxX, n.x + n.width);
  }
  const minY = -options.bridgeHeight * 3;
  const bounds = nodes.length
    ? { x: minX, y: minY, width: maxX - minX, height: rowY(maxRow) + options.cardHeight - minY }
    : { x: 0, y: 0, width: 0, height: 0 };
  return { nodes, unions, edges, rows, bounds };
}

/** Numer pokolenia każdej osoby w całym drzewie (1 = najstarsze w jej części) — te same wiersze co w `computeLayout`, bez liczenia współrzędnych. */
export function computeGenerations(input: LayoutInput): Map<string, number> {
  const options = DEFAULT_LAYOUT_OPTIONS;
  const graph = buildGraph(input, options);
  const rank = computeRanks(graph);
  const blocks = buildBlocks(graph, rank, options);
  const blockOf = new Map(blocks.flatMap((b) => b.items.map((n) => [n, b] as const)));
  const out = new Map<string, number>();
  for (const comp of relationComponents(graph, blocks, blockOf)) {
    const min = Math.min(...comp.map((b) => b.row));
    for (const b of comp) for (const n of b.items) if (graph.nodes.get(n)!.kind === "person") out.set(n, b.row - min + 1);
  }
  return out;
}

/**
 * Usuwa puste pionowe pasy: jeśli żadna karta ani żadna linia rodzic–dziecko nie przechodzi przez pas szerszy
 * niż `maxGap`, wszystko na prawo od niego jest dosuwane w lewo. Wyrównywanie X samo nie „ściąga” rodzin z powrotem,
 * gdy zostały odepchnięte przez sąsiadów.
 */
function compactGaps(graph: Graph, comp: Block[], x: Map<Block, number>, blockOf: Map<string, Block>, indexIn: Map<string, number>, maxGap: number) {
  const center = (n: string) => {
    const b = blockOf.get(n)!;
    const i = indexIn.get(n)!;
    return x.get(b)! + b.offsets[i]! + b.widths[i]! / 2;
  };
  const intervals: [number, number][] = comp.map((b) => [x.get(b)!, x.get(b)! + b.width]);
  for (const b of comp) {
    for (const bu of b.unions) {
      const u = graph.unions.get(bu.unionId)!;
      const xs = [...u.children, ...u.secondary].map(center);
      if (!xs.length) continue;
      const ux = x.get(b)! + unionOffset(b, bu);
      intervals.push([Math.min(ux, ...xs), Math.max(ux, ...xs)]);
    }
  }
  intervals.sort((a, b) => a[0] - b[0]);
  const cuts: { at: number; shift: number }[] = [];
  let end = intervals[0]?.[1] ?? 0;
  for (const [from, to] of intervals) {
    if (from - end > maxGap) cuts.push({ at: from, shift: from - end - maxGap });
    end = Math.max(end, to);
  }
  if (!cuts.length) return;
  for (const b of comp) {
    const bx = x.get(b)!;
    let shift = 0;
    for (const c of cuts) if (bx >= c.at) shift += c.shift;
    x.set(b, bx - shift);
  }
}

/** Bloki połączone jakąkolwiek relacją (związek, dziecko, druga rodzina). */
function relationComponents(graph: Graph, blocks: Block[], blockOf: Map<string, Block>): Block[][] {
  const parent = new Map<Block, Block>(blocks.map((b) => [b, b]));
  const find = (b: Block): Block => {
    while (parent.get(b) !== b) {
      parent.set(b, parent.get(parent.get(b)!)!);
      b = parent.get(b)!;
    }
    return b;
  };
  const join = (a: Block, b: Block) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra.id < rb.id ? rb : ra, ra.id < rb.id ? ra : rb);
  };
  for (const u of graph.unions.values()) {
    const ub = blockOf.get(u.partners[0]!)!;
    for (const c of [...u.children, ...u.secondary]) join(ub, blockOf.get(c)!);
  }
  const groups = new Map<Block, Block[]>();
  for (const b of blocks) {
    const r = find(b);
    groups.set(r, [...(groups.get(r) ?? []), b]);
  }
  return [...groups.values()];
}
