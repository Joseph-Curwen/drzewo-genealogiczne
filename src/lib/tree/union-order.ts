import type { FuzzyDate } from "@/lib/dates";
import type { TreeChild, TreeData, TreePerson, TreeUnion } from "./model";

/*
  Który to związek danej osoby: wcześniejszy = pierwszy (uwaga właściciela 23.12.2026). Decydują daty, a numer zapisany
  w bazie (`order_a` / `order_b`, w GEDCOM kolejność wpisów) tylko wtedy, gdy z dat nic nie wynika.
  Dla każdego związku znamy przedział, w którym się zaczął: data ślubu → narodziny pierwszego wspólnego dziecka → bez dat:
  po dorośnięciu partnerów, a przed rozstaniem i przed śmiercią któregokolwiek z nich. Związek jest wcześniejszy tylko,
  gdy cały jego przedział leży przed przedziałem drugiego — w obrębie tego samego roku bez miesięcy niczego nie zgadujemy.
*/

export type UnionTiming = {
  id: string;
  /** Numer zapisany w bazie. */
  order: number;
  start: FuzzyDate | null;
  firstChild: FuzzyDate | null;
  /** Związek na pewno zaczął się przed tymi datami (rozwód, separacja, śmierć partnerów). */
  before: (FuzzyDate | null | undefined)[];
  /** Daty urodzenia partnerów. */
  births: (FuzzyDate | null | undefined)[];
};

type Range = [number, number];
/** Najmłodszy wiek, w jakim ktoś mógł wejść w związek — ostrożnie nisko, bo z tego wnioskujemy tylko „na pewno później”. */
const MIN_AGE = 14;

const first = (y: number, m?: number | null, d?: number | null) => y * 10000 + (m ?? 1) * 100 + (d ?? 1);
const last = (y: number, m?: number | null, d?: number | null) => y * 10000 + (m ?? 12) * 100 + (d ?? 31);

/** Przedział dat (RRRRMMDD): sam rok to cały rok, „przed” i „po” są otwarte z jednej strony. */
function period(d: FuzzyDate): Range {
  if (d.qualifier === "przed") return [-Infinity, first(d.year, d.month, d.day)];
  if (d.qualifier === "po") return [last(d.year, d.month, d.day), Infinity];
  if (d.qualifier === "miedzy" && d.year2) return [first(d.year, d.month, d.day), last(d.year2, d.month2, d.day2)];
  return [first(d.year, d.month, d.day), last(d.year, d.month, d.day)];
}

function startRange(u: UnionTiming): Range {
  const known = u.start ?? u.firstChild;
  let [lo, hi] = known ? period(known) : [-Infinity, Infinity];
  if (hi === Infinity) hi = Math.min(...u.before.filter((d): d is FuzzyDate => !!d).map((d) => period(d)[1]), Infinity);
  if (lo === -Infinity) lo = Math.max(...u.births.filter((d): d is FuzzyDate => !!d).map((d) => period(d)[0] + MIN_AGE * 10000), -Infinity);
  // Sprzeczne daty (np. śmierć przed ślubem) — z takich niczego nie wnioskujemy.
  return lo <= hi ? [lo, hi] : [-Infinity, Infinity];
}

/** Identyfikatory związków jednej osoby od najwcześniejszego. */
export function orderUnions(unions: UnionTiming[]): string[] {
  const left = [...unions]
    .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1))
    .map((u) => ({ id: u.id, range: startRange(u) }));
  const out: string[] = [];
  while (left.length) {
    const i = left.findIndex((u) => !left.some((x) => x !== u && x.range[1] < u.range[0]));
    out.push(left.splice(Math.max(i, 0), 1)[0]!.id);
  }
  return out;
}

/** Związki drzewa z numerami liczonymi z dat — od tego zależą „1.” i „2.” na drzewie, kolory linii i strona, po której stoi partner. */
export function numberUnions(tree: Pick<TreeData, "persons" | "unions" | "children">): TreeUnion[] {
  const person = new Map(tree.persons.map((p) => [p.id, p]));
  const born = new Map<string, FuzzyDate>();
  const childrenOf = new Map<string, TreeChild[]>();
  for (const c of tree.children) childrenOf.set(c.unionId, [...(childrenOf.get(c.unionId) ?? []), c]);
  for (const [uid, list] of childrenOf) {
    const dates = list.filter((c) => c.relation === "biologiczne").flatMap((c) => person.get(c.childId)?.birth?.date ?? []);
    if (dates.length) born.set(uid, dates.reduce((a, b) => (period(b)[1] < period(a)[1] ? b : a)));
  }
  const own = new Map<string, TreeUnion[]>();
  for (const u of tree.unions) for (const id of [u.partnerA, u.partnerB]) if (id) own.set(id, [...(own.get(id) ?? []), u]);

  const number = new Map<string, number>();
  for (const [id, list] of own) {
    if (list.length < 2) continue;
    const timing = list.map((u): UnionTiming => {
      const partners = [u.partnerA, u.partnerB].map((x) => (x ? person.get(x) : undefined)).filter((p): p is TreePerson => !!p);
      return {
        id: u.id,
        order: u.partnerA === id ? u.orderA : u.orderB,
        start: u.start,
        firstChild: born.get(u.id) ?? null,
        before: [u.end, ...partners.map((p) => p.death?.date)],
        births: partners.map((p) => p.birth?.date),
      };
    });
    orderUnions(timing).forEach((uid, i) => number.set(`${id}|${uid}`, i + 1));
  }
  return tree.unions.map((u) => ({
    ...u,
    orderA: number.get(`${u.partnerA}|${u.id}`) ?? u.orderA,
    orderB: number.get(`${u.partnerB}|${u.id}`) ?? u.orderB,
  }));
}
