import { LayoutError, type LayoutInput, type LayoutOptions, type Sex } from "./types";

/*
  Faza 0: graf osoba–związek. Wejście jest porządkowane (sortowanie po id), duplikaty i odwołania do nieistniejących
  osób są pomijane, brakujący partner dostaje węzeł „nieznany”. Każda osoba ma co najwyżej jedną rodzinę główną.
*/

export type GNode = {
  id: string;
  kind: "person" | "unknown";
  personId: string | null;
  unionId: string | null;
  sex: Sex;
  birthKey: number | null;
  width: number;
};

export type GUnion = {
  id: string;
  /** Węzły partnerów (1 lub 2; brakujący partner = węzeł „nieznany”). */
  partners: string[];
  /** Numer związku dla każdego z partnerów (ta sama kolejność co `partners`). */
  orders: number[];
  dateKey: number | null;
  /** Dzieci, dla których to rodzina główna (kolejność urodzenia). */
  children: string[];
  /** Dzieci, dla których to druga rodzina (linia przerywana). */
  secondary: string[];
};

export type Graph = {
  nodes: Map<string, GNode>;
  unions: Map<string, GUnion>;
  /** Rodzina główna osoby. */
  parentUnion: Map<string, string>;
  /** Związki, w których węzeł jest partnerem (posortowane wg numeru związku tego węzła). */
  unionsOf: Map<string, string[]>;
};

const cmpId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const nullsLast = (a: number | null | undefined, b: number | null | undefined) =>
  a == null ? (b == null ? 0 : 1) : b == null ? -1 : a - b;

export const unknownNodeId = (unionId: string) => `?${unionId}`;

export function buildGraph(input: LayoutInput, options: LayoutOptions): Graph {
  const nodes = new Map<string, GNode>();
  for (const p of [...input.persons].sort((a, b) => cmpId(a.id, b.id))) {
    if (nodes.has(p.id)) continue;
    nodes.set(p.id, {
      id: p.id,
      kind: "person",
      personId: p.id,
      unionId: null,
      sex: p.sex,
      birthKey: p.birthKey ?? null,
      width: options.cardWidth,
    });
  }

  const unions = new Map<string, GUnion>();
  for (const u of [...input.unions].sort((a, b) => cmpId(a.id, b.id))) {
    if (unions.has(u.id)) continue;
    const partners: string[] = [];
    const orders: number[] = [];
    const add = (id: string | null, order: number | null | undefined) => {
      if (id && nodes.has(id) && !partners.includes(id)) {
        partners.push(id);
        orders.push(order ?? 1);
      }
    };
    add(u.partnerA, u.orderA);
    add(u.partnerB, u.orderB);
    if (partners.length < 2) {
      const unknown = unknownNodeId(u.id);
      nodes.set(unknown, {
        id: unknown,
        kind: "unknown",
        personId: null,
        unionId: u.id,
        sex: "N",
        birthKey: null,
        width: options.unknownWidth,
      });
      partners.push(unknown);
      orders.push(1);
    }
    unions.set(u.id, { id: u.id, partners, orders, dateKey: u.dateKey ?? null, children: [], secondary: [] });
  }

  // Rodzina główna: is_primary, potem id związku. Pozostałe przypisania = linie przerywane.
  const byChild = new Map<string, { unionId: string; primary: boolean; birthOrder: number | null }[]>();
  for (const c of input.children) {
    const child = nodes.get(c.childId);
    if (!child || child.kind !== "person" || !unions.has(c.unionId)) continue;
    const list = byChild.get(c.childId) ?? [];
    if (list.some((x) => x.unionId === c.unionId)) continue;
    if (unions.get(c.unionId)!.partners.includes(c.childId)) continue; // osoba nie może być dzieckiem własnego związku
    list.push({ unionId: c.unionId, primary: c.isPrimary !== false, birthOrder: c.birthOrder ?? null });
    byChild.set(c.childId, list);
  }
  const parentUnion = new Map<string, string>();
  const childOrder = new Map<string, number | null>();
  for (const childId of [...byChild.keys()].sort(cmpId)) {
    const list = byChild.get(childId)!.sort((a, b) => Number(b.primary) - Number(a.primary) || cmpId(a.unionId, b.unionId));
    const [main, ...rest] = list;
    parentUnion.set(childId, main!.unionId);
    childOrder.set(childId, main!.birthOrder);
    unions.get(main!.unionId)!.children.push(childId);
    for (const r of rest) unions.get(r.unionId)!.secondary.push(childId);
  }

  const byBirth = (a: string, b: string) =>
    nullsLast(childOrder.get(a), childOrder.get(b)) ||
    nullsLast(nodes.get(a)!.birthKey, nodes.get(b)!.birthKey) ||
    cmpId(a, b);
  for (const u of unions.values()) {
    u.children.sort(byBirth);
    u.secondary.sort(byBirth);
  }

  const unionsOf = new Map<string, string[]>();
  for (const u of unions.values()) {
    for (const p of u.partners) unionsOf.set(p, [...(unionsOf.get(p) ?? []), u.id]);
  }
  for (const [nodeId, list] of unionsOf) {
    const order = (uid: string) => {
      const u = unions.get(uid)!;
      return u.orders[u.partners.indexOf(nodeId)]!;
    };
    list.sort((a, b) => order(a) - order(b) || nullsLast(unions.get(a)!.dateKey, unions.get(b)!.dateKey) || cmpId(a, b));
  }

  const graph = { nodes, unions, parentUnion, unionsOf };
  assertNoCycle(graph);
  return graph;
}

/** Osoba nie może być własnym przodkiem (po żadnej linii, także adopcyjnej). Iteracyjny DFS — bez ryzyka przepełnienia stosu. */
function assertNoCycle(graph: Graph) {
  const kids = new Map<string, string[]>();
  for (const u of graph.unions.values()) {
    const all = [...u.children, ...u.secondary];
    for (const p of u.partners) kids.set(p, [...(kids.get(p) ?? []), ...all]);
  }
  const state = new Map<string, 1 | 2>();
  for (const start of graph.nodes.keys()) {
    if (state.has(start)) continue;
    const stack: { id: string; i: number }[] = [{ id: start, i: 0 }];
    state.set(start, 1);
    while (stack.length) {
      const top = stack[stack.length - 1]!;
      const next = kids.get(top.id)?.[top.i++];
      if (next === undefined) {
        state.set(top.id, 2);
        stack.pop();
        continue;
      }
      const s = state.get(next);
      if (s === 1) {
        const from = stack.findIndex((f) => f.id === next);
        const cycle = stack.slice(from).map((f) => f.id);
        throw new LayoutError("cycle", "Osoba jest swoim własnym przodkiem — sprawdź rodziców i dzieci zaznaczonych osób.", cycle);
      }
      if (s === undefined) {
        state.set(next, 1);
        stack.push({ id: next, i: 0 });
      }
    }
  }
}
