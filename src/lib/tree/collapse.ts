import type { TreeData } from "./model";

/*
  Zwijanie gałęzi: graf filtrowany PRZED układem.
  Zwinięcie osoby ukrywa jej potomków (po rodzinie głównej dziecka) oraz wszystko, co łączyło się z resztą drzewa tylko
  przez nich (np. małżonków spoza drzewa i ich dzieci z innych związków). Sama osoba i jej partnerzy zostają.
  Dziecko, którego rodziną główną jest inny związek (np. adoptowane przez ojczyma), zostaje widoczne.
  Zwinąć można też przodków osoby: wpis „gora:<id>” zamiast „<id>”. Reguła jest ta sama, tylko w drugą stronę.
*/

export type BranchDir = "gora" | "dol";
const UP = "gora:";
export const branchKey = (personId: string, dir: BranchDir) => (dir === "gora" ? UP + personId : personId);
export const branchPerson = (key: string) => (key.startsWith(UP) ? key.slice(UP.length) : key);

function primaryUnionOf(tree: TreeData): Map<string, string> {
  const byChild = new Map<string, { unionId: string; isPrimary: boolean }[]>();
  for (const c of tree.children) byChild.set(c.childId, [...(byChild.get(c.childId) ?? []), c]);
  const out = new Map<string, string>();
  for (const [child, list] of byChild) {
    const main = [...list].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || (a.unionId < b.unionId ? -1 : 1))[0]!;
    out.set(child, main.unionId);
  }
  return out;
}

/** Osoby ukryte przez zwinięcie podanych gałęzi (zwinięte osoby same nie są ukrywane, chyba że leżą w innej zwiniętej gałęzi). */
export function hiddenByCollapse(tree: TreeData, collapsed: Iterable<string>): Set<string> {
  const primary = primaryUnionOf(tree);
  const childrenOf = new Map<string, string[]>();
  for (const [child, uid] of primary) childrenOf.set(uid, [...(childrenOf.get(uid) ?? []), child]);
  const partnersOf = new Map(tree.unions.map((u) => [u.id, [u.partnerA, u.partnerB].filter((x): x is string => !!x)]));
  const unionsOf = new Map<string, string[]>();
  for (const [uid, ps] of partnersOf) for (const p of ps) unionsOf.set(p, [...(unionsOf.get(p) ?? []), uid]);

  const hidden = new Set<string>();
  const keys = [...new Set(collapsed)];
  const queue = keys.filter((k) => !k.startsWith(UP));
  while (queue.length) {
    const p = queue.shift()!;
    for (const uid of unionsOf.get(p) ?? []) {
      for (const c of childrenOf.get(uid) ?? []) {
        if (!hidden.has(c)) {
          hidden.add(c);
          queue.push(c);
        }
      }
    }
  }

  // W górę: rodzice ze wszystkich rodzin osoby (także biologicznej przy adopcji) i ich przodkowie.
  const parentsOf = new Map<string, string[]>();
  for (const c of tree.children) parentsOf.set(c.childId, [...(parentsOf.get(c.childId) ?? []), ...(partnersOf.get(c.unionId) ?? [])]);
  const above = keys.filter((k) => k.startsWith(UP)).map(branchPerson);
  while (above.length) {
    for (const p of parentsOf.get(above.shift()!) ?? []) {
      if (!hidden.has(p)) {
        hidden.add(p);
        above.push(p);
      }
    }
  }

  // To, co trzymało się drzewa wyłącznie przez ukrytą gałąź (małżonkowie spoza drzewa, ich rodziny z innych związków),
  // też znika: grupa widocznych osób, która styka się z ukrytymi, a nie zawiera żadnej zwiniętej osoby (więc nie łączy się
  // z resztą drzewa), jest ukrywana. Partner z własnymi rodzicami w drzewie (np. małżeństwo kuzynów) zostaje.
  const neighbours = new Map<string, string[]>();
  const link = (a: string, b: string) => {
    neighbours.set(a, [...(neighbours.get(a) ?? []), b]);
    neighbours.set(b, [...(neighbours.get(b) ?? []), a]);
  };
  for (const ps of partnersOf.values()) for (let i = 1; i < ps.length; i++) link(ps[0]!, ps[i]!);
  for (const c of tree.children) for (const p of partnersOf.get(c.unionId) ?? []) link(p, c.childId);

  const roots = new Set(keys.map(branchPerson));
  const seen = new Set<string>();
  for (const start of tree.persons.map((p) => p.id)) {
    if (hidden.has(start) || seen.has(start)) continue;
    const group: string[] = [];
    let touchesHidden = false;
    let hasRoot = false;
    const stack = [start];
    seen.add(start);
    while (stack.length) {
      const x = stack.pop()!;
      group.push(x);
      if (roots.has(x)) hasRoot = true;
      for (const y of neighbours.get(x) ?? []) {
        if (hidden.has(y)) touchesHidden = true;
        else if (!seen.has(y)) {
          seen.add(y);
          stack.push(y);
        }
      }
    }
    if (touchesHidden && !hasRoot) for (const x of group) hidden.add(x);
  }
  return hidden;
}

/** Dane drzewa bez ukrytych osób; związki z ukrytym partnerem znikają w całości (bez węzła „nieznany”). */
export function applyCollapse(tree: TreeData, hidden: Set<string>): TreeData {
  if (!hidden.size) return tree;
  const unions = tree.unions.filter((u) => !(u.partnerA && hidden.has(u.partnerA)) && !(u.partnerB && hidden.has(u.partnerB)));
  const unionIds = new Set(unions.map((u) => u.id));
  return {
    ...tree,
    persons: tree.persons.filter((p) => !hidden.has(p.id)),
    unions,
    children: tree.children.filter((c) => unionIds.has(c.unionId) && !hidden.has(c.childId)),
  };
}

/** Czy osoba ma potomków (czy jest co zwijać). */
export function hasDescendants(tree: TreeData, personId: string): boolean {
  return hiddenByCollapse(tree, [personId]).size > 0;
}
