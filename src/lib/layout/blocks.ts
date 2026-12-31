import type { Graph } from "./graph";
import { partnerComponents } from "./rank";
import type { LayoutOptions } from "./types";

/*
  Faza 2: bloki rodzinne. Osoby połączone związkami tworzą w wierszu jeden blok:
    [partner 1.] [osoba] [partner 2.] [partner 3.] …
  „Osoba” (korzeń bloku) to ta z największą liczbą związków. Partnerzy kolejnych związków partnera są dokładani
  dalej na zewnątrz (po tej samej stronie). Punkt związku leży w odstępie przy karcie partnera dołożonego później;
  gdy partnerzy nie sąsiadują (3. i dalszy związek), łącznik prowadzi „mostkiem” nad kartą pośrednią.
*/

export type BlockUnion = {
  unionId: string;
  /** Indeksy kart partnerów w bloku (left ≤ right; równe, gdy związek ma tylko węzeł „nieznany”). */
  left: number;
  right: number;
  /** Punkt związku leży w odstępie między kartą `gap` a `gap + 1`; −1 = pod jedyną kartą. */
  gap: number;
  /** Kolejny punkt w tym samym odstępie (np. dwa związki tej samej pary) — przesunięcie w pionie. */
  stack: number;
  stackSize: number;
};

export type Block = {
  id: string;
  row: number;
  items: string[];
  widths: number[];
  /** Lewa krawędź każdej karty względem lewej krawędzi bloku. */
  offsets: number[];
  width: number;
  unions: BlockUnion[];
  /** Para z jednym związkiem — wolno zamienić strony (wybór po ułożeniu, patrz `orientCouples`). */
  flippable: boolean;
};

const cmpId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function buildBlocks(graph: Graph, rank: Map<string, number>, options: LayoutOptions): Block[] {
  const blocks: Block[] = [];
  for (const comp of partnerComponents(graph)) {
    const unionCount = (n: string) => graph.unionsOf.get(n)?.length ?? 0;
    const root = [...comp.nodes].sort((a, b) => {
      const na = graph.nodes.get(a)!;
      const nb = graph.nodes.get(b)!;
      return (
        unionCount(b) - unionCount(a) ||
        (na.kind === "person" ? 0 : 1) - (nb.kind === "person" ? 0 : 1) ||
        (na.birthKey ?? Infinity) - (nb.birthKey ?? Infinity) ||
        cmpId(a, b)
      );
    })[0]!;

    const placed = new Set([root]);
    const links: { unionId: string; anchor: string; added: string }[] = [];
    const partnerOf = (uid: string, node: string) => graph.unions.get(uid)!.partners.find((p) => p !== node) ?? null;
    const expand = (node: string, list: string[]) => {
      for (const uid of graph.unionsOf.get(node) ?? []) {
        const other = partnerOf(uid, node);
        if (!other || placed.has(other)) continue;
        placed.add(other);
        list.push(other);
        links.push({ unionId: uid, anchor: node, added: other });
        expand(other, list);
      }
    };
    const left: string[] = [];
    const right: string[] = [];
    (graph.unionsOf.get(root) ?? []).forEach((uid, i) => {
      const other = partnerOf(uid, root);
      if (!other || placed.has(other)) return;
      placed.add(other);
      const list = i === 0 ? left : right;
      list.push(other);
      links.push({ unionId: uid, anchor: root, added: other });
      expand(other, list);
    });
    let items = [...left.reverse(), root, ...right];

    // Para z jednym związkiem: domyślnie mężczyzna po lewej (ostateczną stronę wybiera `orientCouples`).
    const flippable = items.length === 2 && comp.unions.length === 1;
    if (flippable && graph.nodes.get(items[0]!)!.sex === "K" && graph.nodes.get(items[1]!)!.sex === "M") items = [items[1]!, items[0]!];

    const index = new Map(items.map((n, i) => [n, i]));
    const addedBy = new Map(links.map((l) => [l.unionId, l]));
    const unions: BlockUnion[] = comp.unions.map((uid) => {
      const u = graph.unions.get(uid)!;
      if (u.partners.length === 1) {
        const i = index.get(u.partners[0]!)!;
        return { unionId: uid, left: i, right: i, gap: -1, stack: 0, stackSize: 1 };
      }
      const [ia, ib] = [index.get(u.partners[0]!)!, index.get(u.partners[1]!)!];
      const l = Math.min(ia, ib);
      const r = Math.max(ia, ib);
      const link = addedBy.get(uid);
      let gap = r - 1;
      if (link && !flippable) {
        const anchor = index.get(link.anchor)!;
        const added = index.get(link.added)!;
        gap = added > anchor ? added - 1 : added;
      }
      return { unionId: uid, left: l, right: r, gap, stack: 0, stackSize: 1 };
    });
    unions.sort((a, b) => a.gap - b.gap || cmpId(a.unionId, b.unionId));
    for (const bu of unions) {
      const same = unions.filter((x) => x.gap === bu.gap);
      bu.stack = same.indexOf(bu);
      bu.stackSize = same.length;
    }

    const widths = items.map((n) => graph.nodes.get(n)!.width);
    const offsets: number[] = [];
    let x = 0;
    for (const w of widths) {
      offsets.push(x);
      x += w + options.partnerGap;
    }
    blocks.push({
      id: root,
      row: rank.get(root)!,
      items,
      widths,
      offsets,
      width: x - options.partnerGap,
      unions,
      flippable,
    });
  }
  return blocks;
}

/** Środek odstępu, w którym leży punkt związku (względem lewej krawędzi bloku). */
export function unionOffset(block: Block, bu: BlockUnion): number {
  if (bu.gap < 0) return block.offsets[bu.left]! + block.widths[bu.left]! / 2;
  const endLeft = block.offsets[bu.gap]! + block.widths[bu.gap]!;
  return (endLeft + block.offsets[bu.gap + 1]!) / 2;
}
