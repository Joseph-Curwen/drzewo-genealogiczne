import type { Graph } from "./graph";
import { LayoutError } from "./types";

/*
  Faza 1: ranking pokoleń (wiersze).
  - osoba bez rodziców: 0; dziecko: rząd rodziny głównej + 1; związek: maksimum rzędów partnerów;
  - partnerzy zawsze w jednym wierszu: niższy partner przesuwany w dół, jego potomkowie za nim (rzędy tylko rosną);
  - „założyciele” (blok partnerów, z których nikt nie ma rodziców w drzewie) są dosuwani tuż nad własne dzieci,
    żeby np. rodzice żony nie wisieli kilka pokoleń wyżej.
  Rzędy nie mogą przekroczyć liczby węzłów — jeśli przekraczają, dane tworzą pętlę pokoleń (np. związek z własnym potomkiem).
*/

export function computeRanks(graph: Graph): Map<string, number> {
  const rank = new Map<string, number>();
  for (const id of graph.nodes.keys()) rank.set(id, 0);
  const limit = graph.nodes.size + 1;

  const queue: string[] = [...graph.unions.keys()];
  const queued = new Set(queue);
  let head = 0;
  const enqueueOf = (nodeId: string) => {
    for (const uid of graph.unionsOf.get(nodeId) ?? []) {
      if (!queued.has(uid)) {
        queued.add(uid);
        queue.push(uid);
      }
    }
  };
  const raise = (nodeId: string, value: number, unionId: string) => {
    if (value > limit) {
      const u = graph.unions.get(unionId)!;
      throw new LayoutError(
        "generation-loop",
        "Nie da się ułożyć pokoleń: związek łączy osobę z jej własnym potomkiem (także przez pasierbów). Sprawdź zaznaczone osoby.",
        u.partners.filter((p) => graph.nodes.get(p)!.kind === "person"),
      );
    }
    rank.set(nodeId, value);
    enqueueOf(nodeId);
  };

  while (head < queue.length) {
    const uid = queue[head++]!;
    queued.delete(uid);
    const u = graph.unions.get(uid)!;
    let m = 0;
    for (const p of u.partners) m = Math.max(m, rank.get(p)!);
    for (const p of u.partners) if (rank.get(p)! < m) raise(p, m, uid);
    for (const c of u.children) if (rank.get(c)! < m + 1) raise(c, m + 1, uid);
  }

  // Założyciele: dosunięcie w dół, tuż nad najwyżej położone dziecko.
  for (const component of partnerComponents(graph)) {
    if (component.nodes.some((n) => graph.parentUnion.has(n))) continue;
    let minChild = Infinity;
    for (const uid of component.unions) for (const c of graph.unions.get(uid)!.children) minChild = Math.min(minChild, rank.get(c)!);
    const current = rank.get(component.nodes[0]!)!;
    if (Number.isFinite(minChild) && minChild - 1 > current) for (const n of component.nodes) rank.set(n, minChild - 1);
  }
  return rank;
}

export type PartnerComponent = { nodes: string[]; unions: string[] };

/** Grupy osób połączonych związkami (w jednym wierszu tworzą blok rodzinny). Kolejność deterministyczna. */
export function partnerComponents(graph: Graph): PartnerComponent[] {
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r)!;
    let y = x;
    while (parent.get(y) !== r) {
      const next = parent.get(y)!;
      parent.set(y, r);
      y = next;
    }
    return r;
  };
  for (const id of graph.nodes.keys()) parent.set(id, id);
  for (const u of graph.unions.values()) {
    const [a, ...rest] = u.partners;
    for (const b of rest) {
      const ra = find(a!);
      const rb = find(b);
      if (ra !== rb) parent.set(ra < rb ? rb : ra, ra < rb ? ra : rb);
    }
  }
  const groups = new Map<string, PartnerComponent>();
  for (const id of graph.nodes.keys()) {
    const r = find(id);
    if (!groups.has(r)) groups.set(r, { nodes: [], unions: [] });
    groups.get(r)!.nodes.push(id);
  }
  for (const u of graph.unions.values()) groups.get(find(u.partners[0]!))!.unions.push(u.id);
  return [...groups.values()];
}
