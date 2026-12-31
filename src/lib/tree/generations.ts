import type { LayoutResult } from "@/lib/layout";
import type { BranchDir } from "./collapse";
import type { TreeData } from "./model";
import { bloodLine, type FocusSet, type TreeIndex } from "./relations";

/*
  „Ile pokoleń”: tylko kilka pokoleń wokół wybranej osoby, a dalej krok po kroku — plakietki „+12 przodków” i „+8 potomków”
  na brzegu odsłaniają po jednym pokoleniu. Jak każdy widok: osoby wycinane PRZED układem, drzewo układa się od nowa.
*/

export type GenerationRange = {
  /** Osoba, od której liczymy. */
  personId: string;
  /** Ile pokoleń w górę i w dół; null = wszystkie. */
  up: number | null;
  down: number | null;
  /** Odsłonięte dalej: „gora:<id>” = rodzice tej osoby, „dol:<id>” = jej dzieci. */
  open: string[];
};

export const openKey = (personId: string, dir: BranchDir) => `${dir}:${personId}`;

/**
 * Osoby widoczne: przodkowie do `up` pokoleń w górę, wszyscy ich potomkowie najwyżej `down` pokoleń poniżej osoby
 * (rodzeństwo, wujowie, kuzyni) i małżonkowie. `blood` = krewni osoby, bez małżonków.
 */
export function rangePersons(index: TreeIndex, range: GenerationRange): { shown: Set<string>; blood: Set<string> } | null {
  if (!index.person.has(range.personId)) return null;
  const up = range.up ?? Infinity;
  const down = range.down ?? Infinity;
  const parents = (id: string) => (index.parentUnions.get(id) ?? []).flatMap((u) => index.partners.get(u) ?? []);
  const children = (id: string) => (index.ownUnions.get(id) ?? []).flatMap((u) => index.children.get(u) ?? []);

  const level = new Map([[range.personId, 0]]);
  const above = [range.personId];
  for (let i = 0; i < above.length; i++) {
    const l = level.get(above[i]!)!;
    if (l >= up) continue;
    for (const p of parents(above[i]!)) {
      if (level.has(p)) continue;
      level.set(p, l + 1);
      above.push(p);
    }
  }
  // Ile pokoleń w dół wolno jeszcze zejść od każdej osoby (największa znana wartość).
  const left = new Map<string, number>();
  const queue: [string, number][] = [...level].map(([id, l]) => [id, l + down]);
  for (let i = 0; i < queue.length; i++) {
    const [id, n] = queue[i]!;
    if ((left.get(id) ?? -1) >= n) continue;
    left.set(id, n);
    if (n > 0) for (const c of children(id)) queue.push([c, n - 1]);
  }
  const blood = new Set(left.keys());

  const shown = new Set<string>();
  const add = (start: Iterable<string>) => {
    const list = [...start];
    for (let i = 0; i < list.length; i++) {
      if (shown.has(list[i]!)) continue;
      shown.add(list[i]!);
      for (const u of index.ownUnions.get(list[i]!) ?? []) list.push(...(index.partners.get(u) ?? []));
    }
  };
  add(blood);
  // Kroki rozwinięte przez użytkownika — liczą się tylko przy widocznej osobie.
  const waiting = new Set(range.open);
  for (let changed = true; changed; ) {
    changed = false;
    for (const key of waiting) {
      const [dir, id] = key.split(":") as [string, string | undefined];
      if (!id || !shown.has(id)) continue;
      add(dir === "gora" ? parents(id) : children(id));
      waiting.delete(key);
      changed = true;
    }
  }
  return { shown, blood };
}

export type EdgeCount = { up: number; down: number };

/**
 * Plakietki na brzegu: ilu przodków i potomków osoby jest schowanych poza zakresem. Dzieci należą do obojga rodziców, więc
 * liczbę potomków dostaje tylko jedno z nich — krewny osoby, od której liczymy.
 */
export function hiddenRelatives(index: TreeIndex, shown: Set<string>, blood: Set<string>): Map<string, EdgeCount> {
  const out = new Map<string, EdgeCount>();
  const put = (id: string, part: Partial<EdgeCount>) => out.set(id, { ...(out.get(id) ?? { up: 0, down: 0 }), ...part });
  const missing = (ids: Set<string>) => [...ids].filter((x) => !shown.has(x)).length;
  for (const id of shown) {
    const parents = (index.parentUnions.get(id) ?? []).flatMap((u) => index.partners.get(u) ?? []);
    if (parents.some((p) => !shown.has(p))) put(id, { up: missing(bloodLine(index, id, "przodkowie")) });
  }
  for (const [uid, partners] of index.partners) {
    const visible = partners.filter((p) => shown.has(p));
    if (!visible.length || !(index.children.get(uid) ?? []).some((c) => !shown.has(c))) continue;
    const owner = visible.find((p) => out.get(p)?.down) ?? visible.find((p) => blood.has(p)) ?? visible[0]!;
    put(owner, { down: missing(bloodLine(index, owner, "potomkowie")) });
  }
  return out;
}

export type RowLabel = { row: number; y: number; generation: number; years: string | null; count: number };

/** Podpisy wierszy: numer pokolenia (od najstarszego w całym drzewie) i lata urodzenia osób z największej części drzewa. */
export function rowLabels(layout: LayoutResult, tree: TreeData): RowLabel[] {
  const person = new Map(tree.persons.map((p) => [p.id, p]));
  return layout.rows.map((r) => {
    const nodes = layout.nodes.filter((n) => n.row === r.index && n.personId);
    const main = Math.min(...nodes.map((n) => n.component));
    const births = nodes.filter((n) => n.component === main).flatMap((n) => person.get(n.personId!)?.birth ?? []);
    // Chrzest zamiast urodzenia tylko wtedy, gdy nikt w wierszu nie ma daty urodzenia.
    const exact = births.filter((b) => !b.substitute);
    const years = (exact.length ? exact : births).flatMap((b) => (b.date ? [b.date.year, b.date.year2 ?? b.date.year] : []));
    const [from, to] = [Math.min(...years), Math.max(...years)];
    return { row: r.index, y: r.y, generation: r.generation, years: years.length ? (from === to ? String(from) : `${from}–${to}`) : null, count: nodes.length };
  });
}

/** Całe pokolenie do wyróżnienia: osoby z wiersza i ich związki. */
export function rowSet(layout: LayoutResult, row: number): FocusSet {
  return {
    persons: new Set(layout.nodes.flatMap((n) => (n.row === row && n.personId ? [n.personId] : []))),
    unions: new Set(layout.unions.filter((u) => u.row === row).map((u) => u.id)),
  };
}
