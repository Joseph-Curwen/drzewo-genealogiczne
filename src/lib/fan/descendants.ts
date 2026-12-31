import { sortKey } from "@/lib/dates";
import type { TreeChild, TreeData } from "@/lib/tree/model";
import { FAN_CENTER, MAX_GENERATIONS, polar, ringRadius, type Fan, type FanCell } from "./index";

/*
  Wykres potomków: odwrotność wachlarza przodków. Osoba w środku, jej dzieci w pierwszym pierścieniu, wnuki w drugim…
  Pole jest tym szersze, im więcej potomków ma dana gałąź. Bez małżonków (jak wachlarz: sami krewni).
  Czysta funkcja, deterministyczna. Kąty jak w wachlarzu: 0 = w górę, dodatnie zgodnie z ruchem wskazówek zegara.
  Dzieci = wszystkie przypisane do związków osoby (także adoptowane, z dopiskiem). Osoba będąca potomkiem na dwa sposoby
  (małżeństwo krewnych) występuje tyle razy, ile razy jest potomkiem.
*/

/** Pierścienie obejmują prawie pełne koło; przerwa u dołu zostawia miejsce na przyciski i oddziela pierwsze dziecko od ostatniego. */
const SPAN = 300;

export type ChildLink = { id: string; relation: FanCell["relation"] };
export type ChildIndex = Map<string, ChildLink[]>;

/** Dzieci każdej osoby w kolejności urodzenia (potem kolejność wpisana przy związku, potem id). */
export function childIndex(tree: TreeData): ChildIndex {
  const persons = new Map(tree.persons.map((p) => [p.id, p]));
  const unions = new Map(tree.unions.map((u) => [u.id, u]));
  const found = new Map<string, Map<string, TreeChild>>();
  for (const c of tree.children) {
    const u = unions.get(c.unionId);
    if (!u || !persons.has(c.childId)) continue;
    for (const parent of [u.partnerA, u.partnerB]) {
      if (!parent || !persons.has(parent)) continue;
      const list = found.get(parent) ?? new Map<string, TreeChild>();
      // To samo dziecko w dwóch związkach tej samej osoby: liczy się rodzina główna.
      const cur = list.get(c.childId);
      if (!cur || (c.isPrimary && !cur.isPrimary)) list.set(c.childId, c);
      found.set(parent, list);
    }
  }
  const out: ChildIndex = new Map();
  for (const [parent, list] of found) {
    const sorted = [...list.values()].sort((a, b) => {
      const [ka, kb] = [sortKey(persons.get(a.childId)!.birth?.date) ?? Infinity, sortKey(persons.get(b.childId)!.birth?.date) ?? Infinity];
      return ka - kb || (a.birthOrder ?? Infinity) - (b.birthOrder ?? Infinity) || (a.childId < b.childId ? -1 : 1);
    });
    out.set(
      parent,
      sorted.map((c) => ({ id: c.childId, relation: c.relation === "biologiczne" ? null : c.relation })),
    );
  }
  return out;
}

type Node = { id: string; relation: FanCell["relation"]; children: Node[]; weight: number; depth: number };

function descendants(index: ChildIndex, id: string, relation: FanCell["relation"], left: number, onPath: Set<string>): Node {
  const kids = left > 0 && !onPath.has(id) ? (index.get(id) ?? []) : [];
  onPath.add(id);
  const children = kids.filter((k) => !onPath.has(k.id)).map((k) => descendants(index, k.id, k.relation, left - 1, onPath));
  onPath.delete(id);
  return {
    id,
    relation,
    children,
    weight: Math.max(1, children.reduce((n, c) => n + c.weight, 0)),
    depth: children.length ? 1 + Math.max(...children.map((c) => c.depth)) : 0,
  };
}

/** Liczba znanych pokoleń potomków. */
export function descendantDepth(index: ChildIndex, rootId: string): number {
  return descendants(index, rootId, null, MAX_GENERATIONS, new Set()).depth;
}

export function computeDescendants(index: ChildIndex, rootId: string, generations = MAX_GENERATIONS): Fan {
  const root = descendants(index, rootId, null, Math.min(generations, MAX_GENERATIONS), new Set());
  const cells: FanCell[] = [];
  const place = (n: Node, gen: number, key: string, a0: number, a1: number, branch: FanCell["branch"] | null) => {
    let from = a0;
    n.children.forEach((child, i) => {
      const to = from + ((a1 - a0) * child.weight) / n.weight;
      const k = key ? `${key}.${i}` : String(i);
      // Kolor = gałąź dziecka osoby ze środka (cztery kolory na przemian).
      const b = branch ?? ((i % 4) as FanCell["branch"]);
      cells.push({ key: k, gen, personId: child.id, a0: from, a1: to, r0: ringRadius(gen - 1), r1: ringRadius(gen), branch: b, relation: child.relation });
      place(child, gen + 1, k, from, to, b);
      from = to;
    });
  };
  place(root, 1, "", -SPAN / 2, SPAN / 2, null);

  let [x0, y0, x1, y1] = [-FAN_CENTER, -FAN_CENTER, FAN_CENTER, FAN_CENTER];
  for (const c of cells) {
    for (const a of [c.a0, c.a1, ...[-90, 0, 90].filter((d) => d > c.a0 && d < c.a1)]) {
      const [x, y] = polar(c.r1, a);
      [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
    }
  }
  return { cells, generations: root.depth, radius: ringRadius(root.depth), bounds: { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } };
}

/** Wszyscy potomkowie osoby (każdy raz). */
export function allDescendants(index: ChildIndex, id: string): Set<string> {
  const seen = new Set<string>();
  const queue = [id];
  while (queue.length) {
    for (const k of index.get(queue.pop()!) ?? []) {
      if (k.id !== id && !seen.has(k.id)) {
        seen.add(k.id);
        queue.push(k.id);
      }
    }
  }
  return seen;
}

/**
 * Osoba na start: ta, która ma najwięcej potomków; remis — najstarsza, potem id.
 * `including` — tylko spośród przodków tej osoby (null, gdy nie ma przodków w drzewie).
 */
export function defaultDescendantPerson(tree: TreeData, index: ChildIndex, including?: string): string | null {
  let best: { id: string; n: number; year: number } | null = null;
  for (const p of tree.persons) {
    const seen = allDescendants(index, p.id);
    if (including && !seen.has(including)) continue;
    const cand = { id: p.id, n: seen.size, year: p.birth?.date?.year ?? Infinity };
    if (!best || cand.n > best.n || (cand.n === best.n && (cand.year < best.year || (cand.year === best.year && cand.id < best.id)))) best = cand;
  }
  return best?.id ?? null;
}

/** Kogo postawić w środku: osobę bez dzieci (pusty wykres) zastępuje przodek, w którego wykresie ona jest. */
export function descendantCenterFor(tree: TreeData, index: ChildIndex, id: string): string {
  return index.get(id)?.length ? id : (defaultDescendantPerson(tree, index, id) ?? id);
}
