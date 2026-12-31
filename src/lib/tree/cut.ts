import { hiddenRelatives, openKey, type EdgeCount } from "./generations";
import { bloodLine, focusSet, type FocusKind, type TreeIndex } from "./relations";

/*
  Przyciski „Przodkowie / Dzieci / Potomkowie / Rodzina” w karcie osoby: na drzewie zostają TYLKO te osoby (wycięcie przed
  układem, jak przy każdym widoku), a nie przygaszona reszta. Liczone zawsze z całego drzewa, niezależnie od okna „Widok”.
*/

export type Cut = {
  personId: string;
  kind: FocusKind;
  /** „Dzieci”: odsłonięte dalej krok po kroku („dol:<id>” = dzieci tej osoby). */
  open: string[];
};

export function cutPersons(index: TreeIndex, cut: Cut): { shown: Set<string>; edges: Map<string, EdgeCount> } | null {
  if (!index.person.has(cut.personId)) return null;
  const { persons, unions } = focusSet(index, cut.personId, cut.kind);
  const shown = new Set(persons);
  // Rodzeństwo przyrodnie wisiałoby bez linii, gdyby zabrakło jego drugiego rodzica.
  for (const u of unions) for (const p of index.partners.get(u) ?? []) shown.add(p);
  if (cut.kind !== "dzieci") return { shown, edges: new Map() };

  const waiting = new Set(cut.open);
  for (let changed = true; changed; ) {
    changed = false;
    for (const id of [...shown]) {
      if (!waiting.delete(openKey(id, "dol"))) continue;
      for (const u of index.ownUnions.get(id) ?? []) for (const x of [...(index.partners.get(u) ?? []), ...(index.children.get(u) ?? [])]) shown.add(x);
      changed = true;
    }
  }
  const blood = bloodLine(index, cut.personId, "potomkowie").add(cut.personId);
  // Bez małżonków: ich dzieci z innych związków nie są potomkami tej osoby.
  const edges = new Map<string, EdgeCount>();
  for (const [id, { down }] of hiddenRelatives(index, shown, blood)) if (down && blood.has(id)) edges.set(id, { up: 0, down });
  return { shown, edges };
}

/** Liczby na przyciskach: sami krewni, bez małżonków (jak na plakietkach „+N”). `rodzina` — czy jest kogo pokazać. */
export function cutCounts(index: TreeIndex, personId: string): Record<FocusKind, number> {
  const children = new Set((index.ownUnions.get(personId) ?? []).flatMap((u) => index.children.get(u) ?? []));
  return {
    przodkowie: bloodLine(index, personId, "przodkowie").size,
    dzieci: children.size,
    potomkowie: bloodLine(index, personId, "potomkowie").size,
    rodzina: focusSet(index, personId, "rodzina").persons.size - 1,
  };
}
