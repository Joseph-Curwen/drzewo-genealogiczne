import type { FuzzyDate } from "@/lib/dates";
import { displayName, plural } from "@/lib/persons/format";
import type { TreeData } from "@/lib/tree/model";

/*
  Kalendarz rocznic: urodziny, rocznice ślubu i śmierci ułożone według dnia roku. Czysta funkcja.
  Tylko pełne, dokładne daty (dzień, miesiąc, rok); data chrztu nie udaje urodzenia, a pochówku — śmierci.
  Związki zakończone rozwodem lub separacją nie mają rocznic ślubu (jak w „Ciekawostce na dziś”).
*/

export const ANNIVERSARY_KINDS = ["urodziny", "slub", "smierc"] as const;
export type AnniversaryKind = (typeof ANNIVERSARY_KINDS)[number];
export const ANNIVERSARY_LABEL: Record<AnniversaryKind, string> = { urodziny: "Urodziny", slub: "Śluby", smierc: "Rocznice śmierci" };

export type Anniversary = {
  key: string;
  kind: AnniversaryKind;
  month: number;
  day: number;
  /** Rok zdarzenia. */
  year: number;
  /** Osoby (ślub: oboje małżonkowie). */
  persons: { id: string; name: string }[];
  /** Urodziny osoby żyjącej („kończy 40 lat”), a nie rocznica urodzin kogoś, kto zmarł. */
  living: boolean;
  unionId?: string;
};

export type Day = { year: number; month: number; day: number };

export const MONTHS_NOM = ["Styczeń", "Luty", "Marzec", "Kwiecień", "Maj", "Czerwiec", "Lipiec", "Sierpień", "Wrzesień", "Październik", "Listopad", "Grudzień"];
export const MONTHS_GEN = ["stycznia", "lutego", "marca", "kwietnia", "maja", "czerwca", "lipca", "sierpnia", "września", "października", "listopada", "grudnia"];

const full = (d: FuzzyDate | null | undefined) => (d && d.qualifier === "dokladna" && d.month && d.day ? { year: d.year, month: d.month, day: d.day } : null);
const KIND_ORDER: Record<AnniversaryKind, number> = { urodziny: 0, slub: 1, smierc: 2 };

/** Wszystkie rocznice, w kolejności dni roku (1 stycznia pierwszy); tego samego dnia: urodziny, śluby, śmierci, od najdawniejszych. */
export function anniversaries(tree: TreeData): Anniversary[] {
  const out: Anniversary[] = [];
  const persons = new Map(tree.persons.map((p) => [p.id, p]));
  for (const p of tree.persons) {
    if (!p.givenNames.length) continue;
    const who = [{ id: p.id, name: displayName(p) }];
    const b = p.birth && !p.birth.substitute ? full(p.birth.date) : null;
    if (b) out.push({ key: `u:${p.id}`, kind: "urodziny", ...b, persons: who, living: p.living });
    const d = p.death && !p.death.substitute ? full(p.death.date) : null;
    if (d) out.push({ key: `z:${p.id}`, kind: "smierc", ...d, persons: who, living: false });
  }
  for (const u of tree.unions) {
    const s = full(u.start);
    const a = u.partnerA ? persons.get(u.partnerA) : undefined;
    const b = u.partnerB ? persons.get(u.partnerB) : undefined;
    if (!s || !a || !b || u.type !== "malzenstwo" || u.endReason === "rozwod" || u.endReason === "separacja") continue;
    out.push({ key: `s:${u.id}`, kind: "slub", ...s, persons: [a, b].map((p) => ({ id: p.id, name: displayName(p) })), living: a.living && b.living, unionId: u.id });
  }
  return out.sort((x, y) => x.month - y.month || x.day - y.day || KIND_ORDER[x.kind] - KIND_ORDER[y.kind] || x.year - y.year || (x.key < y.key ? -1 : 1));
}

/** Która to rocznica w danym roku (0 = to dopiero rok zdarzenia albo jeszcze przed nim). */
export const turns = (a: Anniversary, year: number) => Math.max(0, year - a.year);

/** „kończy 40 lat”, „176. rocznica urodzin”, „50. rocznica ślubu”, „106. rocznica śmierci” — w roku `year`. */
export function anniversaryText(a: Anniversary, year: number): string {
  const n = turns(a, year);
  if (a.kind === "urodziny") {
    if (a.living) return n ? `urodziny · ${n} ${plural(n, "rok", "lata", "lat")}` : "urodziny";
    return n ? `${n}. rocznica urodzin` : "rocznica urodzin";
  }
  const what = a.kind === "slub" ? "ślubu" : "śmierci";
  return n ? `${n}. rocznica ${what}` : `rocznica ${what}`;
}

/** Okrągła rocznica: co 5 lat do 100, potem co 25 (urodziny żyjących: co 10 i 18). */
export function isRound(a: Anniversary, year: number): boolean {
  const n = turns(a, year);
  if (n <= 0) return false;
  if (a.kind === "urodziny" && a.living) return n % 10 === 0 || n === 18;
  return n <= 100 ? n % 5 === 0 : n % 25 === 0;
}

/** Najbliższe rocznice od dziś (dzisiejsze pierwsze), z rokiem, w którym wypadną. 29 lutego w zwykłym roku liczymy 28. */
export function upcoming(list: Anniversary[], today: Day, limit: number): { item: Anniversary; year: number; inDays: number }[] {
  const start = Date.UTC(today.year, today.month - 1, today.day);
  const leap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  return list
    .map((item) => {
      const at = (y: number) => Date.UTC(y, item.month - 1, item.month === 2 && item.day === 29 && !leap(y) ? 28 : item.day);
      const year = at(today.year) >= start ? today.year : today.year + 1;
      return { item, year, inDays: Math.round((at(year) - start) / 86_400_000) };
    })
    .filter((x) => x.year > x.item.year)
    .sort((a, b) => a.inDays - b.inDays || KIND_ORDER[a.item.kind] - KIND_ORDER[b.item.kind] || a.item.year - b.item.year || (a.item.key < b.item.key ? -1 : 1))
    .slice(0, limit);
}

/** „dziś”, „jutro”, „za 5 dni”. */
export function inDaysText(n: number): string {
  return n === 0 ? "dziś" : n === 1 ? "jutro" : `za ${n} ${plural(n, "dzień", "dni", "dni")}`;
}
