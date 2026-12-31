import { sortKey, type FuzzyDate } from "@/lib/dates";
import { displayName } from "@/lib/persons/format";
import type { TreeChild, TreeData, TreePerson, TreeUnion } from "@/lib/tree/model";

/*
  „Karta rodziny”: jedno małżeństwo jak w klasycznym arkuszu genealogicznym — rodzice (z ich rodzicami),
  ślub i wszystkie dzieci w jednej tabeli. Czysta funkcja na `TreeData`.
*/

export type SheetLink = { unionId: string; label: string };

export type SheetPartner = {
  person: TreePerson;
  /** „Mąż”, „Żona”, „Partner”, „Partnerka” albo „Rodzic”. */
  role: string;
  /** Rodzina, z której pochodzi (rodzina główna): rodzice i link do ich karty. */
  origin: { unionId: string; father: TreePerson | null; mother: TreePerson | null } | null;
  /** Inne związki tej osoby. */
  others: SheetLink[];
};

export type SheetChild = {
  person: TreePerson;
  relation: TreeChild["relation"];
  /** Wiek w chwili śmierci w latach (tylko z pewnych dat), null gdy nieznany lub osoba żyje. */
  age: number | null;
  /** Własne rodziny dziecka (z kim), z linkiem do karty. */
  families: SheetLink[];
};

export type FamilySheet = {
  union: TreeUnion;
  title: string;
  partners: SheetPartner[];
  children: SheetChild[];
};

const sure = (d: FuzzyDate | null | undefined): d is FuzzyDate => !!d && (d.qualifier === "dokladna" || d.qualifier === "ok");

/** Pełne lata życia z pewnych dat (chrzest i pochówek nie udają urodzenia ani śmierci). */
export function lifeYears(p: TreePerson): number | null {
  const b = p.birth && !p.birth.substitute ? p.birth.date : null;
  const d = p.death && !p.death.substitute ? p.death.date : null;
  if (!sure(b) || !sure(d)) return null;
  let n = d.year - b.year;
  if (b.month && d.month && (d.month < b.month || (d.month === b.month && b.day && d.day && d.day < b.day))) n--;
  return n >= 0 && n <= 130 ? n : null;
}

function role(p: TreePerson, u: TreeUnion): string {
  if (u.type === "malzenstwo") return p.sex === "M" ? "Mąż" : p.sex === "K" ? "Żona" : "Małżonek";
  if (u.type === "nieformalny") return p.sex === "K" ? "Partnerka" : "Partner";
  return p.sex === "M" ? "Ojciec" : p.sex === "K" ? "Matka" : "Rodzic";
}

/** Tytuł karty: „Jan Kowalski i Anna z d. Nowak”. */
export function sheetTitle(partners: TreePerson[]): string {
  return partners.map((p) => displayName(p)).join(" i ") || "Rodzina";
}

export function familySheet(tree: TreeData, unionId: string): FamilySheet | null {
  const union = tree.unions.find((u) => u.id === unionId);
  if (!union) return null;
  const persons = new Map(tree.persons.map((p) => [p.id, p]));
  const unions = new Map(tree.unions.map((u) => [u.id, u]));
  const get = (id: string | null) => (id ? (persons.get(id) ?? null) : null);

  // Rodzina główna każdej osoby (jak na drzewie): is_primary, potem id związku.
  const main = new Map<string, TreeChild>();
  for (const c of tree.children) {
    if (!unions.has(c.unionId)) continue;
    const cur = main.get(c.childId);
    if (!cur || (c.isPrimary && !cur.isPrimary) || (c.isPrimary === cur.isPrimary && c.unionId < cur.unionId)) main.set(c.childId, c);
  }
  const parentsOf = (id: string): SheetPartner["origin"] => {
    const link = main.get(id);
    const u = link ? unions.get(link.unionId) : undefined;
    if (!u) return null;
    const [a, b] = [get(u.partnerA), get(u.partnerB)];
    const swap = a && b ? (a.sex === "K" && b.sex !== "K") || (b.sex === "M" && a.sex !== "M") : a ? a.sex === "K" : b?.sex === "M";
    const [father, mother] = swap ? [b, a] : [a, b];
    return father || mother ? { unionId: u.id, father, mother } : null;
  };
  /** Związki osoby poza `except`, w kolejności czasu (numery w `TreeData` są już liczone z dat), z podpisem „z kim”. */
  const order = (u: TreeUnion, id: string) => (u.partnerA === id ? u.orderA : u.orderB);
  const familiesOf = (id: string, except: string | null): SheetLink[] =>
    tree.unions
      .filter((u) => (u.partnerA === id || u.partnerB === id) && u.id !== except)
      .sort((a, b) => order(a, id) - order(b, id) || (a.id < b.id ? -1 : 1))
      .map((u) => {
        const other = get(u.partnerA === id ? u.partnerB : u.partnerA);
        return { unionId: u.id, label: other ? displayName(other) : "osoba nieznana" };
      });

  // Mąż (ojciec) pierwszy — jak w arkuszach; przy nieznanej płci kolejność ze związku.
  const pair = [get(union.partnerA), get(union.partnerB)].filter((p): p is TreePerson => !!p);
  if (pair.length === 2 && ((pair[0].sex === "K" && pair[1].sex !== "K") || (pair[1].sex === "M" && pair[0].sex !== "M"))) pair.reverse();

  const kids = tree.children
    .filter((c) => c.unionId === unionId && persons.has(c.childId))
    .sort((a, b) => {
      const [ka, kb] = [sortKey(persons.get(a.childId)!.birth?.date) ?? Infinity, sortKey(persons.get(b.childId)!.birth?.date) ?? Infinity];
      return ka - kb || (a.birthOrder ?? Infinity) - (b.birthOrder ?? Infinity) || (a.childId < b.childId ? -1 : 1);
    });

  return {
    union,
    title: sheetTitle(pair),
    partners: pair.map((p) => ({ person: p, role: role(p, union), origin: parentsOf(p.id), others: familiesOf(p.id, unionId) })),
    children: kids.map((c) => {
      const p = persons.get(c.childId)!;
      return { person: p, relation: c.relation, age: lifeYears(p), families: familiesOf(p.id, null) };
    }),
  };
}
