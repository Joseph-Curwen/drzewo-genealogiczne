import { unionOffset, type Block } from "./blocks";
import type { Graph } from "./graph";
import type { LayoutEdge, LayoutOptions, LayoutUnion, Point } from "./types";

/*
  Faza 4b: linie ortogonalne.
  - partnerzy: pozioma linia od karty do punktu związku; partner niesąsiadujący — „mostek” nad kartami pośrednimi;
  - dzieci: z punktu związku pionowo w dół do „szyny” w odstępie nad wierszem dzieci, poziomo, pionowo do karty dziecka.
    Szyny różnych związków nad tym samym wierszem, które zachodzą na siebie, dostają osobne „pasy” (lekko inna wysokość).
*/

export type Geometry = {
  graph: Graph;
  blocks: Block[];
  blockX: Map<Block, number>;
  rowOf: Map<Block, number>;
  rowY: (row: number) => number;
  blockOf: Map<string, Block>;
  indexIn: Map<string, number>;
};

const STACK_STEP = 12;
const LANE_STEP = 10;
const BRIDGE_INSET = 22;

export function buildUnionsAndEdges(g: Geometry, options: LayoutOptions): { unions: LayoutUnion[]; edges: LayoutEdge[] } {
  const { graph } = g;
  const unions: LayoutUnion[] = [];
  const edges: LayoutEdge[] = [];
  const point = new Map<string, { x: number; y: number; row: number; below: boolean; style: number }>();

  const left = (n: string) => {
    const b = g.blockOf.get(n)!;
    return g.blockX.get(b)! + b.offsets[g.indexIn.get(n)!]!;
  };
  const width = (n: string) => g.blockOf.get(n)!.widths[g.indexIn.get(n)!]!;

  for (const b of g.blocks) {
    const row = g.rowOf.get(b)!;
    const top = g.rowY(row);
    for (const bu of b.unions) {
      const u = graph.unions.get(bu.unionId)!;
      const px = g.blockX.get(b)! + unionOffset(b, bu);
      const below = bu.gap < 0;
      const py = below ? top + options.cardHeight : top + options.cardHeight / 2 + (bu.stack - (bu.stackSize - 1) / 2) * STACK_STEP;

      // Numer związku z punktu widzenia partnera, który ma ich więcej.
      let label: number | null = null;
      let best = 1;
      for (const pid of u.partners) {
        const list = graph.unionsOf.get(pid) ?? [];
        if (graph.nodes.get(pid)!.kind === "person" && list.length > best) {
          best = list.length;
          label = list.indexOf(u.id) + 1;
        }
      }
      const styleIndex = label ?? 1;
      point.set(u.id, { x: px, y: py, row, below, style: styleIndex });
      const nodeIds = [b.items[bu.left]!, ...(bu.right !== bu.left ? [b.items[bu.right]!] : [])];
      unions.push({ id: u.id, x: px, y: py, row, nodeIds, label, styleIndex });

      if (below) continue;
      const lNode = b.items[bu.left]!;
      const rNode = b.items[bu.right]!;
      const lEdge = left(lNode) + width(lNode);
      const rEdge = left(rNode);
      const pts: Point[] =
        bu.left === bu.gap
          ? [
              [lEdge, py],
              [px, py],
            ]
          : bridge(lEdge - BRIDGE_INSET, top, px, py, top - options.bridgeHeight * (bu.gap - bu.left));
      edges.push({ id: `p:${u.id}:${lNode}`, kind: "partner", unionId: u.id, nodeId: lNode, points: pts, styleIndex });
      const rPts: Point[] =
        bu.right === bu.gap + 1
          ? [
              [px, py],
              [rEdge, py],
            ]
          : bridge(rEdge + BRIDGE_INSET, top, px, py, top - options.bridgeHeight * (bu.right - bu.gap - 1)).reverse();
      edges.push({ id: `p:${u.id}:${rNode}`, kind: "partner", unionId: u.id, nodeId: rNode, points: rPts, styleIndex });
    }
  }

  // Linie do dzieci, z pasami szyn w każdym wierszu dzieci.
  type Drop = { unionId: string; child: string; kind: "child" | "secondary"; cx: number; row: number };
  const drops: Drop[] = [];
  for (const u of graph.unions.values()) {
    for (const [list, kind] of [
      [u.children, "child"],
      [u.secondary, "secondary"],
    ] as const) {
      for (const c of list) {
        drops.push({ unionId: u.id, child: c, kind, cx: left(c) + width(c) / 2, row: g.rowOf.get(g.blockOf.get(c)!)! });
      }
    }
  }
  const byRow = new Map<string, Drop[]>();
  for (const d of drops) {
    const key = `${d.row}|${d.unionId}|${d.kind}`;
    byRow.set(key, [...(byRow.get(key) ?? []), d]);
  }
  type Span = { key: string; row: number; from: number; to: number; lane: number };
  const spans: Span[] = [...byRow.entries()].map(([key, list]) => {
    const px = point.get(list[0]!.unionId)!.x;
    const xs = [px, ...list.map((d) => d.cx)];
    return { key, row: list[0]!.row, from: Math.min(...xs), to: Math.max(...xs), lane: 0 };
  });
  const lanesPerRow = new Map<number, number>();
  const spansByRow = new Map<number, Span[]>();
  for (const s of spans) spansByRow.set(s.row, [...(spansByRow.get(s.row) ?? []), s]);
  for (const [row, list] of spansByRow) {
    list.sort((a, b) => a.from - b.from || (a.key < b.key ? -1 : 1));
    const laneEnd: number[] = [];
    for (const s of list) {
      let lane = laneEnd.findIndex((end) => end < s.from - 6);
      if (lane < 0) {
        lane = laneEnd.length;
        laneEnd.push(s.to);
      } else laneEnd[lane] = s.to;
      s.lane = lane;
    }
    lanesPerRow.set(row, laneEnd.length);
  }
  const laneOf = new Map(spans.map((s) => [s.key, s.lane]));

  for (const [key, list] of byRow) {
    const first = list[0]!;
    const p = point.get(first.unionId)!;
    const style = p.style;
    const top = g.rowY(first.row);
    const lanes = lanesPerRow.get(first.row)!;
    const step = Math.min(LANE_STEP, (options.rowGap - 40) / Math.max(1, lanes));
    const railY = top - options.rowGap / 2 + (laneOf.get(key)! - (lanes - 1) / 2) * step;
    for (const d of list) {
      const childTop = top;
      const pts: Point[] = [
        [p.x, p.y],
        [p.x, railY],
        [d.cx, railY],
        [d.cx, childTop],
      ];
      edges.push({
        id: `${d.kind === "child" ? "c" : "s"}:${d.unionId}:${d.child}`,
        kind: d.kind,
        unionId: d.unionId,
        nodeId: d.child,
        points: simplify(pts),
        styleIndex: style,
      });
    }
  }
  edges.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { unions, edges };
}

/** Mostek: z góry karty partnera w górę, poziomo nad kartami, w dół do punktu związku. */
function bridge(startX: number, cardTop: number, px: number, py: number, bridgeY: number): Point[] {
  // Punkt związku leży w odstępie między kartami, więc pionowy odcinek do niego nie przecina żadnej karty.
  return [
    [startX, cardTop],
    [startX, bridgeY],
    [px, bridgeY],
    [px, py],
  ];
}

function simplify(points: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (last && Math.abs(last[0] - p[0]) < 0.01 && Math.abs(last[1] - p[1]) < 0.01) continue;
    out.push(p);
  }
  // Usuń punkty pośrednie na prostej.
  for (let i = out.length - 2; i > 0; i--) {
    const [a, b, c] = [out[i - 1]!, out[i]!, out[i + 1]!];
    if ((Math.abs(a[0] - b[0]) < 0.01 && Math.abs(b[0] - c[0]) < 0.01) || (Math.abs(a[1] - b[1]) < 0.01 && Math.abs(b[1] - c[1]) < 0.01)) {
      out.splice(i, 1);
    }
  }
  return out;
}
