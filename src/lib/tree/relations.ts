import { normalizeSearch, searchTerms } from "@/lib/search/normalize";
import { displayName } from "@/lib/persons/format";
import type { TreeData, TreePerson } from "./model";

/*
  Relacje liczone w przeglądarce na danych drzewa: tryb skupienia (przodkowie / potomkowie / najbliższa rodzina)
  i wyszukiwarka. Rodzeństwo przyrodnie, ojczym itp. wynikają ze związków — nie są nigdzie zapisane.
*/

export type FocusKind = "przodkowie" | "dzieci" | "potomkowie" | "rodzina";
export const FOCUS_LABEL: Record<FocusKind, string> = {
  przodkowie: "Przodkowie",
  dzieci: "Dzieci",
  potomkowie: "Potomkowie",
  rodzina: "Najbliższa rodzina",
};

export type FocusSet = { persons: Set<string>; unions: Set<string> };

export type TreeIndex = {
  person: Map<string, TreePerson>;
  /** Związki, w których osoba jest dzieckiem (wszystkie, także adopcyjne i biologiczne). */
  parentUnions: Map<string, string[]>;
  /** Związki, w których osoba jest partnerem. */
  ownUnions: Map<string, string[]>;
  partners: Map<string, string[]>;
  children: Map<string, string[]>;
};

export function buildIndex(tree: TreeData): TreeIndex {
  const person = new Map(tree.persons.map((p) => [p.id, p]));
  const parentUnions = new Map<string, string[]>();
  const ownUnions = new Map<string, string[]>();
  const partners = new Map<string, string[]>();
  const children = new Map<string, string[]>();
  const push = (m: Map<string, string[]>, k: string, v: string) => m.set(k, [...(m.get(k) ?? []), v]);
  for (const u of tree.unions) {
    const ps = [u.partnerA, u.partnerB].filter((x): x is string => !!x);
    partners.set(u.id, ps);
    for (const p of ps) push(ownUnions, p, u.id);
  }
  for (const c of tree.children) {
    if (!partners.has(c.unionId)) continue;
    push(parentUnions, c.childId, c.unionId);
    push(children, c.unionId, c.childId);
  }
  return { person, parentUnions, ownUnions, partners, children };
}

/** Przodkowie / potomkowie po krwi i adopcji (bez małżonków), bez samej osoby. */
export function bloodLine(index: TreeIndex, personId: string, dir: "przodkowie" | "potomkowie"): Set<string> {
  const step = (id: string) =>
    dir === "przodkowie"
      ? (index.parentUnions.get(id) ?? []).flatMap((u) => index.partners.get(u) ?? [])
      : (index.ownUnions.get(id) ?? []).flatMap((u) => index.children.get(u) ?? []);
  const out = new Set<string>();
  const queue = [personId];
  for (let i = 0; i < queue.length; i++) {
    for (const x of step(queue[i]!)) {
      if (x === personId || out.has(x)) continue;
      out.add(x);
      queue.push(x);
    }
  }
  return out;
}

export function focusSet(index: TreeIndex, personId: string, kind: FocusKind): FocusSet {
  const persons = new Set<string>([personId]);
  const unions = new Set<string>();
  if (kind === "przodkowie") {
    const queue = [personId];
    while (queue.length) {
      const id = queue.shift()!;
      for (const uid of index.parentUnions.get(id) ?? []) {
        unions.add(uid);
        for (const p of index.partners.get(uid) ?? []) {
          if (!persons.has(p)) {
            persons.add(p);
            queue.push(p);
          }
        }
      }
    }
  } else if (kind === "dzieci") {
    for (const uid of index.ownUnions.get(personId) ?? []) {
      unions.add(uid);
      for (const p of [...(index.partners.get(uid) ?? []), ...(index.children.get(uid) ?? [])]) persons.add(p);
    }
  } else if (kind === "potomkowie") {
    const visited = new Set([personId]);
    const queue = [personId];
    while (queue.length) {
      const id = queue.shift()!;
      for (const uid of index.ownUnions.get(id) ?? []) {
        unions.add(uid);
        for (const p of index.partners.get(uid) ?? []) persons.add(p);
        for (const c of index.children.get(uid) ?? []) {
          persons.add(c);
          if (!visited.has(c)) {
            visited.add(c);
            queue.push(c);
          }
        }
      }
    }
  } else {
    for (const uid of index.parentUnions.get(personId) ?? []) {
      unions.add(uid);
      for (const p of index.partners.get(uid) ?? []) {
        persons.add(p);
        // Rodzeństwo, także przyrodnie (inne związki rodziców).
        for (const other of index.ownUnions.get(p) ?? []) {
          for (const c of index.children.get(other) ?? []) persons.add(c);
          if ((index.children.get(other) ?? []).length) unions.add(other);
        }
      }
      for (const c of index.children.get(uid) ?? []) persons.add(c);
    }
    for (const uid of index.ownUnions.get(personId) ?? []) {
      unions.add(uid);
      for (const p of index.partners.get(uid) ?? []) persons.add(p);
      for (const c of index.children.get(uid) ?? []) persons.add(c);
    }
  }
  return { persons, unions };
}

export type SearchEntry = { id: string; text: string; name: string };

/** Indeks wyszukiwania: imiona, nazwisko, nazwisko rodowe, inne nazwiska, przydomek — bez polskich znaków (ł→l). */
export function searchIndex(tree: TreeData): SearchEntry[] {
  return tree.persons.map((p) => ({
    id: p.id,
    name: displayName(p),
    text: normalizeSearch([...p.givenNames, p.surname, p.birthSurname, ...p.otherSurnames, p.nickname].filter(Boolean).join(" ")),
  }));
}

/** Każde słowo zapytania musi wystąpić; wyżej trafienia od początku słowa. */
export function searchPersons(entries: SearchEntry[], query: string, limit = 20): string[] {
  const terms = searchTerms(query);
  if (!terms.length) return [];
  const collator = new Intl.Collator("pl", { sensitivity: "base" });
  return entries
    .filter((e) => terms.every((t) => e.text.includes(t)))
    .map((e) => ({ e, score: terms.filter((t) => e.text.startsWith(t) || e.text.includes(" " + t)).length }))
    .sort((a, b) => b.score - a.score || collator.compare(a.e.name, b.e.name))
    .slice(0, limit)
    .map((x) => x.e.id);
}
