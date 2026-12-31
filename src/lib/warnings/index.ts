import type { FuzzyDate } from "@/lib/dates";
import { displayName } from "@/lib/persons/format";
import { normalizeSearch } from "@/lib/search/normalize";
import type { TreeData, TreePerson } from "@/lib/tree/model";

/*
  Ostrzeżenia nieblokujące (specyfikacja, sekcja 6): pokazywane po zapisie, nie blokują go.
  Daty niepewne porównujemy ostrożnie — ostrzegamy tylko, gdy problem występuje dla KAŻDEJ możliwej
  interpretacji daty („ok.” = ±5 lat, „przed”/„po” = otwarty przedział).
*/

const DAY = 1;
const YEAR = 365.25 * DAY;

/** Numer dnia (przybliżony, wystarczający do porównań) dla roku/miesiąca/dnia. */
function dayNo(y: number, m: number, d: number): number {
  return y * YEAR + (m - 1) * 30.44 + (d - 1);
}

/** Najwcześniejszy i najpóźniejszy możliwy dzień dla daty niepewnej. */
export function dateRange(d: FuzzyDate | null | undefined): [number, number] | null {
  if (!d || !d.year) return null;
  const lo = (y: number, m?: number | null, dd?: number | null) => dayNo(y, m ?? 1, dd ?? 1);
  const hi = (y: number, m?: number | null, dd?: number | null) => (m ? (dd ? dayNo(y, m, dd) : dayNo(y, m, 31)) : dayNo(y, 12, 31));
  switch (d.qualifier) {
    case "dokladna":
      return [lo(d.year, d.month, d.day), hi(d.year, d.month, d.day)];
    case "ok":
      return [lo(d.year - 5), hi(d.year + 5)];
    case "przed":
      return [-Infinity, hi(d.year, d.month, d.day)];
    case "po":
      return [lo(d.year, d.month, d.day), Infinity];
    case "miedzy":
      return [lo(d.year, d.month, d.day), hi(d.year2 ?? d.year, d.month2, d.day2)];
  }
}

type P = Pick<TreePerson, "id" | "givenNames" | "surname" | "birthSurname" | "sex" | "birth" | "death">;

const nameOf = (p: P) => displayName(p);
const yearText = (p: P) => (p.birth?.date?.year ? ` (ur. ${p.birth.date.year})` : "");

export function deathBeforeBirth(p: P): string | null {
  const b = dateRange(p.birth?.date);
  const d = dateRange(p.death?.date);
  if (b && d && d[1] < b[0]) return `${nameOf(p)}: data śmierci jest wcześniejsza niż data urodzenia.`;
  return null;
}

export function parentTooYoung(parent: P, child: P): string | null {
  const pb = dateRange(parent.birth?.date);
  const cb = dateRange(child.birth?.date);
  if (pb && cb && cb[1] - pb[0] < 12 * YEAR) {
    return `${nameOf(parent)} miał(a) mniej niż 12 lat, gdy urodziło się dziecko: ${nameOf(child)}.`;
  }
  return null;
}

export function bornAfterParentDeath(parent: P, child: P): string | null {
  const pd = dateRange(parent.death?.date);
  const cb = dateRange(child.birth?.date);
  if (!pd || !cb) return null;
  if (parent.sex === "K") {
    if (cb[0] > pd[1]) return `${nameOf(child)} urodził(a) się po śmierci matki (${nameOf(parent)}).`;
  } else if (cb[0] > pd[1] + YEAR) {
    return `${nameOf(child)} urodził(a) się ponad rok po śmierci ${parent.sex === "M" ? "ojca" : "rodzica"} (${nameOf(parent)}).`;
  }
  return null;
}

const dupKey = (p: P): string | null => {
  const year = p.birth?.date?.year;
  const first = p.givenNames[0];
  const surname = p.birthSurname ?? p.surname;
  if (!year || !first || !surname) return null;
  return `${normalizeSearch(first)}|${normalizeSearch(surname)}|${year}`;
};

/** Ostrzeżenia dotyczące osób `touched` (i par rodzic–dziecko, w których występują). */
export function checkWarnings(tree: TreeData, touched: Iterable<string>): string[] {
  const ids = new Set(touched);
  const byId = new Map(tree.persons.map((p) => [p.id, p]));
  const out: string[] = [];
  for (const id of ids) {
    const p = byId.get(id);
    if (!p) continue;
    const w = deathBeforeBirth(p);
    if (w) out.push(w);
  }
  const unions = new Map(tree.unions.map((u) => [u.id, u]));
  for (const c of tree.children) {
    if (c.relation !== "biologiczne") continue;
    const u = unions.get(c.unionId);
    const child = byId.get(c.childId);
    if (!u || !child) continue;
    for (const pid of [u.partnerA, u.partnerB]) {
      const parent = pid ? byId.get(pid) : undefined;
      if (!parent || (!ids.has(parent.id) && !ids.has(child.id))) continue;
      for (const w of [parentTooYoung(parent, child), bornAfterParentDeath(parent, child)]) if (w) out.push(w);
    }
  }
  const keys = new Map<string, P[]>();
  for (const p of tree.persons) {
    const k = dupKey(p);
    if (k) keys.set(k, [...(keys.get(k) ?? []), p]);
  }
  for (const id of ids) {
    const p = byId.get(id);
    const k = p ? dupKey(p) : null;
    if (!p || !k) continue;
    for (const other of keys.get(k) ?? []) {
      if (other.id !== p.id) out.push(`Możliwy duplikat: ${nameOf(p)}${yearText(p)} i ${nameOf(other)}${yearText(other)} — sprawdź, czy to nie ta sama osoba.`);
    }
  }
  return [...new Set(out)];
}
