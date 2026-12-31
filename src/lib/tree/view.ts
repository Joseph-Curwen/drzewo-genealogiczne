import { normalizeSearch } from "@/lib/search/normalize";
import type { TreeData, TreePerson, TreeUnion } from "./model";
import { focusSet, type FocusSet, type TreeIndex } from "./relations";

/*
  „Pokaż tylko…”: wybrana gałąź albo nazwisko. Jak zwijanie — dane filtrowane PRZED układem, więc drzewo układa się od nowa,
  a nie tylko przygasa. Osoby ukryte liczone są tutaj, wycięcie robi `applyCollapse()`.
*/

export type TreeViewFilter = { kind: "galaz"; personId: string } | { kind: "nazwisko"; key: string };

/** Klucz nazwiska: bez polskich znaków, forma męska (Łęcka = Łęcki). */
export const surnameKey = (name: string) => normalizeSearch(name).replace(/(s|c|dz)ka$/, "$1ki");

/** Formy nazwiska: „Łęcki” i „Łęcka” (inne nazwiska są takie same dla obojga). */
export function surnameForms(name: string | null | undefined): { key: string; male: string; female: string } | null {
  const text = name?.trim();
  if (!text) return null;
  const male = text.replace(/(s|c|dz)ka$/, "$1ki");
  return { key: surnameKey(text), male, female: male.replace(/(s|c|dz)ki$/, "$1ka") };
}

/** Nazwisko, z którym osoba się urodziła (rodowe, a gdy go nie wpisano — jedyne znane) i inne zapisy tego nazwiska. */
const surnameKeys = (p: TreePerson) => [p.birthSurname ?? p.surname, ...p.otherSurnames].filter((x): x is string => !!x?.trim()).map(surnameKey);

/** Osoby z tym nazwiskiem od urodzenia (bez małżonków). */
export const surnameMembers = (tree: TreeData, key: string) => new Set(tree.persons.filter((p) => surnameKeys(p).includes(key)).map((p) => p.id));

/**
 * Kliknięte nazwisko: ta rodzina z mężami i żonami zostaje wyraźna, reszta drzewa przygasa (układ się nie zmienia).
 * null — nikogo z tym nazwiskiem nie ma.
 */
export function surnameFocus(tree: TreeData, index: TreeIndex, key: string): FocusSet | null {
  const persons = viewPersons(tree, index, { kind: "nazwisko", key });
  if (!persons) return null;
  const unions = new Set<string>();
  for (const id of surnameMembers(tree, key)) for (const u of [...(index.ownUnions.get(id) ?? []), ...(index.parentUnions.get(id) ?? [])]) unions.add(u);
  return { persons, unions };
}

/**
 * Osoby widoczne przy filtrze albo null, gdy takiej osoby / nazwiska nie ma.
 * Gałąź = przodkowie osoby + wszyscy potomkowie jej rodziców (rodzeństwo, także przyrodnie, i jego dzieci) + jej potomkowie, z małżonkami.
 * Nazwisko = osoby z tym nazwiskiem od urodzenia i ich partnerzy.
 */
export function viewPersons(tree: TreeData, index: TreeIndex, view: TreeViewFilter): Set<string> | null {
  const out = new Set<string>();
  const add = (ids: Iterable<string>) => {
    for (const id of ids) out.add(id);
  };
  if (view.kind === "galaz") {
    if (!index.person.has(view.personId)) return null;
    add(focusSet(index, view.personId, "przodkowie").persons);
    const parents = (index.parentUnions.get(view.personId) ?? []).flatMap((u) => index.partners.get(u) ?? []);
    for (const id of [view.personId, ...parents]) add(focusSet(index, id, "potomkowie").persons);
    // Związek bez wpisanych rodziców (oboje nieznani) też łączy rodzeństwo.
    for (const u of index.parentUnions.get(view.personId) ?? []) for (const c of index.children.get(u) ?? []) add(focusSet(index, c, "potomkowie").persons);
    return out;
  }
  add(surnameMembers(tree, view.key));
  if (!out.size) return null;
  for (const id of [...out]) for (const u of index.ownUnions.get(id) ?? []) add(index.partners.get(u) ?? []);
  return out;
}

/**
 * Rodziny (klucze nazwisk) każdej osoby: własne nazwisko od urodzenia i nazwiska partnerów. Nazwisko, które partner nosi po
 * innym małżeństwie, nie przechodzi dalej — drugi mąż wdowy po Łęckim nie należy do Łęckich.
 */
export function personFamilies(tree: TreeData, index: TreeIndex): Map<string, string[]> {
  const partnersOf = (id: string) => (index.ownUnions.get(id) ?? []).flatMap((u) => index.partners.get(u) ?? []).filter((x) => x !== id);
  const keys = new Map(tree.persons.map((p) => [p.id, surnameKeys(p)]));
  const passed = (id: string) => {
    const married = new Set(partnersOf(id).map((x) => keys.get(x)?.[0]));
    return (keys.get(id) ?? []).filter((k, i) => i === 0 || !married.has(k));
  };
  return new Map(tree.persons.map((p) => [p.id, [...new Set([...keys.get(p.id)!, ...partnersOf(p.id).flatMap(passed)])]]));
}

export function hiddenByView(tree: TreeData, index: TreeIndex, view: TreeViewFilter | null): Set<string> {
  const shown = view ? viewPersons(tree, index, view) : null;
  return new Set(shown ? tree.persons.filter((p) => !shown.has(p.id)).map((p) => p.id) : []);
}

export type SurnameOption = { key: string; label: string; count: number };

/** Nazwiska w drzewie (od urodzenia), najczęstsze pierwsze; formy męska i żeńska razem: „Łęcki / Łęcka”. */
export function surnameOptions(tree: TreeData): SurnameOption[] {
  const byKey = new Map<string, Map<string, number>>();
  for (const p of tree.persons) {
    const name = surnameForms(p.birthSurname ?? p.surname);
    if (!name) continue;
    const forms = byKey.get(name.key) ?? new Map<string, number>();
    byKey.set(name.key, forms.set(name.male, (forms.get(name.male) ?? 0) + 1));
  }
  const collator = new Intl.Collator("pl");
  return [...byKey]
    .map(([key, forms]) => {
      const name = [...forms].sort((a, b) => b[1] - a[1] || collator.compare(a[0], b[0]))[0]![0];
      const { female } = surnameForms(name)!;
      return { key, label: female === name ? name : `${name} / ${female}`, count: [...forms.values()].reduce((s, n) => s + n, 0) };
    })
    .sort((a, b) => b.count - a.count || collator.compare(a.label, b.label));
}

/** Partner, z którym osoba stoi w środku drzewa na starcie: ostatni związek, który nie skończył się rozstaniem. */
export function startPartner(tree: TreeData, personId: string): string | null {
  const order = (u: TreeUnion) => (u.partnerA === personId ? u.orderA : u.orderB);
  const unions = tree.unions
    .filter((u) => (u.partnerA === personId || u.partnerB === personId) && u.endReason !== "rozwod" && u.endReason !== "separacja")
    .sort((a, b) => order(b) - order(a) || (a.id < b.id ? -1 : 1));
  for (const u of unions) {
    const other = u.partnerA === personId ? u.partnerB : u.partnerA;
    if (other) return other;
  }
  return null;
}
