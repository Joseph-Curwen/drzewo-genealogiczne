import { lifeSpan } from "@/lib/persons/format";
import type { TreeChild, TreeData, TreePerson } from "@/lib/tree/model";

/*
  Wachlarz przodków: osoba w środku, każde pokolenie przodków w kolejnym łuku (ojciec po lewej, matka po prawej).
  Czysta funkcja, deterministyczna. Kąty w stopniach: 0 = w górę, dodatnie zgodnie z ruchem wskazówek zegara.
  Rodzice = rodzina główna dziecka (`is_primary`, potem id związku) — ta sama reguła co na drzewie.
  Osoba będąca przodkiem na dwa sposoby (małżeństwo krewnych) występuje tyle razy, ile razy jest przodkiem.
*/

export type FanCell = {
  /** Pozycja w wachlarzu: „o”/„m” na każde pokolenie, np. „om” = matka ojca. */
  key: string;
  gen: number;
  /** null — rodzic nieznany (drugi jest znany). */
  personId: string | null;
  a0: number;
  a1: number;
  r0: number;
  r1: number;
  /** Gałąź (kolor): 0 dziadek i 1 babcia ze strony ojca, 2 dziadek i 3 babcia ze strony matki. */
  branch: 0 | 1 | 2 | 3;
  /** Powiązanie dziecka z tą rodziną, gdy nie jest biologiczne. */
  relation: Exclude<TreeChild["relation"], "biologiczne"> | null;
};

export type Fan = { cells: FanCell[]; generations: number; radius: number; bounds: { x: number; y: number; width: number; height: number } };

export const FAN_CENTER = 74;
const SPAN = 220;
/** Bezpiecznik przy błędnych danych (pętla pokoleń) — prawdziwe drzewo tyle nie ma. */
export const MAX_GENERATIONS = 14;

/** Promień zewnętrzny łuku: bliskie pokolenia z podpisem w poprzek, dalsze (węższe) dłuższe — podpis wzdłuż promienia. */
export function ringRadius(gen: number): number {
  return FAN_CENTER + Math.min(gen, 3) * 92 + Math.max(0, gen - 3) * 122;
}

type Parents = { father: string | null; mother: string | null; relation: FanCell["relation"] };
export type ParentIndex = Map<string, Parents>;

export function parentIndex(tree: TreeData): ParentIndex {
  const persons = new Map(tree.persons.map((p) => [p.id, p]));
  const unions = new Map(tree.unions.map((u) => [u.id, u]));
  const main = new Map<string, TreeChild>();
  for (const c of tree.children) {
    if (!unions.has(c.unionId)) continue;
    const cur = main.get(c.childId);
    if (!cur || (c.isPrimary && !cur.isPrimary) || (c.isPrimary === cur.isPrimary && c.unionId < cur.unionId)) main.set(c.childId, c);
  }
  const out: ParentIndex = new Map();
  for (const [childId, c] of main) {
    const u = unions.get(c.unionId)!;
    const a = u.partnerA ? persons.get(u.partnerA) : undefined;
    const b = u.partnerB ? persons.get(u.partnerB) : undefined;
    if (!a && !b) continue;
    // Ojciec z lewej, matka z prawej; przy nieznanej lub tej samej płci decyduje kolejność w związku.
    const swap = a && b ? (a.sex === "K" && b.sex !== "K") || (b.sex === "M" && a.sex !== "M") : a ? a.sex === "K" : b!.sex === "M";
    const [father, mother] = swap ? [b, a] : [a, b];
    out.set(childId, { father: father?.id ?? null, mother: mother?.id ?? null, relation: c.relation === "biologiczne" ? null : c.relation });
  }
  return out;
}

type Node = { id: string | null; father: Node | null; mother: Node | null; relation: FanCell["relation"]; weight: number; depth: number };

function ancestors(parents: ParentIndex, id: string | null, left: number, onPath: Set<string>): Node {
  const p = id && left > 0 && !onPath.has(id) ? parents.get(id) : undefined;
  if (!id || !p) return { id, father: null, mother: null, relation: null, weight: 1, depth: 0 };
  onPath.add(id);
  const father = ancestors(parents, p.father, left - 1, onPath);
  const mother = ancestors(parents, p.mother, left - 1, onPath);
  onPath.delete(id);
  return { id, father, mother, relation: p.relation, weight: father.weight + mother.weight, depth: 1 + Math.max(father.depth, mother.depth) };
}

/** Liczba znanych pokoleń przodków. */
export function fanDepth(parents: ParentIndex, rootId: string): number {
  return ancestors(parents, rootId, MAX_GENERATIONS, new Set()).depth;
}

export function computeFan(parents: ParentIndex, rootId: string, generations = MAX_GENERATIONS): Fan {
  const root = ancestors(parents, rootId, Math.min(generations, MAX_GENERATIONS), new Set());
  const cells: FanCell[] = [];
  const place = (n: Node, gen: number, key: string, a0: number, a1: number) => {
    if (!n.father || !n.mother) return;
    // Gałąź z większą liczbą znanych przodków dostaje więcej miejsca, ale druga nigdy mniej niż 1/4.
    const share = 0.25 + (0.5 * n.father.weight) / (n.father.weight + n.mother.weight);
    const mid = a0 + (a1 - a0) * share;
    for (const [child, side, from, to] of [
      [n.father, "o", a0, mid],
      [n.mother, "m", mid, a1],
    ] as const) {
      const k = key + side;
      const branch = ((k[0] === "m" ? 2 : 0) + (k[1] === "m" ? 1 : 0)) as FanCell["branch"];
      cells.push({ key: k, gen, personId: child.id, a0: from, a1: to, r0: ringRadius(gen - 1), r1: ringRadius(gen), branch, relation: n.relation });
      place(child, gen + 1, k, from, to);
    }
  };
  place(root, 1, "", -SPAN / 2, SPAN / 2);

  let [x0, y0, x1, y1] = [-FAN_CENTER, -FAN_CENTER, FAN_CENTER, FAN_CENTER];
  for (const c of cells) {
    // Skrajne punkty łuku: końce oraz kierunki lewo / góra / prawo, jeśli do niego należą.
    for (const a of [c.a0, c.a1, ...[-90, 0, 90].filter((d) => d > c.a0 && d < c.a1)]) {
      const [x, y] = polar(c.r1, a);
      [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
    }
  }
  return { cells, generations: root.depth, radius: ringRadius(root.depth), bounds: { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } };
}

/**
 * Osoba na start (bez wyróżniania „Ja”): ta, która ma najwięcej znanych przodków; remis — najmłodsza, potem id.
 * `including` — tylko spośród potomków tej osoby (null, gdy nie ma potomków).
 */
export function defaultFanPerson(tree: TreeData, parents: ParentIndex, including?: string): string | null {
  let best: { id: string; n: number; year: number } | null = null;
  for (const p of tree.persons) {
    const seen = new Set<string>();
    const queue = [p.id];
    while (queue.length) {
      const q = parents.get(queue.pop()!);
      for (const id of [q?.father, q?.mother]) {
        if (id && !seen.has(id)) {
          seen.add(id);
          queue.push(id);
        }
      }
    }
    if (including && !seen.has(including)) continue;
    const cand = { id: p.id, n: seen.size, year: p.birth?.date?.year ?? 0 };
    if (!best || cand.n > best.n || (cand.n === best.n && (cand.year > best.year || (cand.year === best.year && cand.id < best.id)))) best = cand;
  }
  return best?.id ?? null;
}

/** Kogo postawić w środku: osobę bez znanych rodziców (pusty wachlarz) zastępuje potomek, w którego wachlarzu ona jest. */
export function fanCenterFor(tree: TreeData, parents: ParentIndex, id: string): string {
  return parents.has(id) ? id : (defaultFanPerson(tree, parents, id) ?? id);
}

const rad = (deg: number) => (deg * Math.PI) / 180;
export function polar(r: number, deg: number): [number, number] {
  return [r * Math.sin(rad(deg)), -r * Math.cos(rad(deg))];
}

const n = (x: number) => x.toFixed(2);
/** Wycinek pierścienia jako ścieżka SVG. */
export function cellPath(c: Pick<FanCell, "a0" | "a1" | "r0" | "r1">): string {
  const [ax, ay] = polar(c.r1, c.a0);
  const [bx, by] = polar(c.r1, c.a1);
  const [cx, cy] = polar(c.r0, c.a1);
  const [dx, dy] = polar(c.r0, c.a0);
  const large = c.a1 - c.a0 > 180 ? 1 : 0;
  return `M${n(ax)} ${n(ay)}A${n(c.r1)} ${n(c.r1)} 0 ${large} 1 ${n(bx)} ${n(by)}L${n(cx)} ${n(cy)}A${n(c.r0)} ${n(c.r0)} 0 ${large} 0 ${n(dx)} ${n(dy)}Z`;
}

export type CellText = { x: number; y: number; rotate: number; size: number; lines: { text: string; small: boolean }[] };

const EM = 0.58; // średnia szerokość znaku (Figtree 600) w em — z zapasem
const LINE = 1.22;
const SMALL = 0.84;

/** Największy podpis mieszczący się w polu: w poprzek (wzdłuż łuku) albo wzdłuż promienia, nigdy do góry nogami. */
export function cellText(c: Pick<FanCell, "a0" | "a1" | "r0" | "r1">, given: string, surname: string, years: string): CellText | null {
  const full = [given, surname].filter(Boolean).join(" ");
  const y = years ? [{ text: years, small: true }] : [];
  const variants = [
    ...(surname && given ? [[{ text: given, small: false }, { text: surname, small: false }, ...y]] : []),
    [{ text: full, small: false }, ...y],
    [{ text: full, small: false }],
  ];
  const half = (c.a1 - c.a0) / 2;
  const mid = (c.a0 + c.a1) / 2;
  const r = (c.r0 + c.r1) / 2;
  const tan = half < 89 ? Math.tan(rad(half)) : Infinity;
  const fits = (w: number, h: number, along: boolean) =>
    along
      ? w <= c.r1 - c.r0 - 12 && h <= 2 * (r - w / 2) * tan - 2
      : r - h / 2 >= c.r0 + 3 && Math.hypot(w / 2, r + h / 2) <= c.r1 - 3 && w / 2 <= (r - h / 2) * tan - 4;
  let best: { size: number; score: number; along: boolean; lines: CellText["lines"] } | null = null;
  variants.forEach((lines, i) => {
    const w = Math.max(...lines.map((l) => l.text.length * EM * (l.small ? SMALL : 1)));
    const h = lines.length * LINE;
    for (const along of [false, true]) {
      let size = 15;
      while (size >= 3 && !fits(w * size, h * size, along)) size -= 0.5;
      if (size < 3) continue;
      // Czytelny rozmiar (≥ 9) wystarcza — wtedy ważniejsze są pełniejsze dane i podpis w poprzek.
      const score = Math.min(size, 9) * 10 + (2 - i) * 6 + (along ? 0 : 4) + size;
      if (!best || score > best.score) best = { size, score, along, lines };
    }
  });
  if (!best) return null;
  const b: { size: number; along: boolean; lines: CellText["lines"] } = best;
  const [x, yy] = polar(r, mid);
  const rotate = b.along ? (mid < 0 ? mid + 90 : mid - 90) : Math.abs(mid) > 90 ? mid + 180 : mid;
  return { x, y: yy, rotate, size: b.size, lines: b.lines };
}

/** Podpis osoby w wachlarzu: pierwsze imię i nazwisko RODOWE (żony nie powtarzają nazwiska męża). */
export function fanLabel(p: TreePerson): { given: string; surname: string; years: string } {
  return {
    given: p.givenNames[0] ?? "N.N.",
    surname: p.birthSurname ?? p.surname ?? "",
    years: lifeSpan({ birth: p.birth?.date ?? null, death: p.death?.date ?? null, hasDeath: p.hasDeath }),
  };
}
