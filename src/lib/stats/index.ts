import type { FuzzyDate } from "@/lib/dates";
import { computeGenerations } from "@/lib/layout";
import { toLayoutInput, type TreeData, type TreePerson } from "@/lib/tree/model";
import { surnameOptions } from "@/lib/tree/view";

/*
  „Rodzina w liczbach”: zestawienia wyliczone z danych drzewa. Czysta funkcja, bez bazy.
  Zasady jak w ciekawostkach: data chrztu nie udaje daty urodzenia, a pochówku — śmierci; daty „przed”, „po” i przedziały
  nie biorą udziału w średnich; każda średnia podaje, z ilu osób jest liczona. Długość życia liczona tylko wśród
  dorosłych (od 18 lat), żeby jedna wielka śmiertelność dzieci nie zamazywała obrazu.
*/

export type Bar = { label: string; value: number; /** Z ilu osób / rodzin liczona jest wartość (średnie). */ n?: number; href?: string };
export type Tile = { label: string; value: string; note?: string; href?: string };
export type NameRow = { century: string; male: Bar[]; female: Bar[] };

export type FamilyStats = {
  tiles: Tile[];
  /** Średnia długość życia dorosłych wg okresu urodzenia. */
  lifespan: Bar[];
  lifespanAll: { value: number; n: number } | null;
  /** Średni wiek przy pierwszym ślubie wg okresu ślubu, osobno mężczyźni i kobiety (te same okresy w obu listach). */
  marriage: { male: Bar[]; female: Bar[]; maleAll: { value: number; n: number } | null; femaleAll: { value: number; n: number } | null };
  /** Ile rodzin miało tyle dzieci. */
  children: Bar[];
  childrenAll: { value: number; n: number } | null;
  largest: { unionId: string; count: number } | null;
  maleNames: Bar[];
  femaleNames: Bar[];
  namesByCentury: NameRow[];
  /** Urodzenia wg miesiąca (12 pozycji). */
  months: Bar[];
  monthsTotal: number;
  surnames: Bar[];
  birthPlaces: Bar[];
};

const MONTHS = ["styczeń", "luty", "marzec", "kwiecień", "maj", "czerwiec", "lipiec", "sierpień", "wrzesień", "październik", "listopad", "grudzień"];
const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII", "XIII", "XIV", "XV", "XVI", "XVII", "XVIII", "XIX", "XX", "XXI", "XXII"];
const PERIOD = 50;

/** Rok pewny co do roku: data dokładna albo „ok.”. */
const sure = (d: FuzzyDate | null | undefined): d is FuzzyDate => !!d && (d.qualifier === "dokladna" || d.qualifier === "ok");
const birthOf = (p: TreePerson) => (p.birth && !p.birth.substitute && sure(p.birth.date) ? p.birth.date : null);
const deathOf = (p: TreePerson) => (p.death && !p.death.substitute && sure(p.death.date) ? p.death.date : null);

/** Pełne lata między datami (gdy brakuje dnia lub miesiąca — różnica lat). */
function years(a: FuzzyDate, b: FuzzyDate): number {
  let n = b.year - a.year;
  if (a.month && b.month && (b.month < a.month || (b.month === a.month && a.day && b.day && b.day < a.day))) n--;
  return n;
}

const periodOf = (year: number) => Math.floor(year / PERIOD) * PERIOD;
const periodLabel = (start: number) => `${start}–${start + PERIOD - 1}`;
const round1 = (x: number) => Math.round(x * 10) / 10;
const mean = (list: number[]) => (list.length ? { value: round1(list.reduce((a, b) => a + b, 0) / list.length), n: list.length } : null);

function byPeriod(items: { year: number; value: number }[], periods?: number[]): Bar[] {
  const groups = new Map<number, number[]>();
  for (const i of items) groups.set(periodOf(i.year), [...(groups.get(periodOf(i.year)) ?? []), i.value]);
  return (periods ?? [...groups.keys()].sort((a, b) => a - b)).map((p) => {
    const m = mean(groups.get(p) ?? []);
    return { label: periodLabel(p), value: m?.value ?? 0, n: m?.n ?? 0 };
  });
}

function top(counts: Map<string, number>, limit: number, href?: (label: string) => string): Bar[] {
  const collator = new Intl.Collator("pl");
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || collator.compare(a[0], b[0]))
    .slice(0, limit)
    .map(([label, value]) => ({ label, value, ...(href ? { href: href(label) } : {}) }));
}
const count = (list: string[]) => {
  const m = new Map<string, number>();
  for (const x of list) m.set(x, (m.get(x) ?? 0) + 1);
  return m;
};
const searchHref = (q: string) => `/osoby?q=${encodeURIComponent(q)}`;

export function familyStats(tree: TreeData): FamilyStats {
  const persons = new Map(tree.persons.map((p) => [p.id, p]));

  // Długość życia dorosłych.
  const lives = tree.persons.flatMap((p) => {
    const [b, d] = [birthOf(p), deathOf(p)];
    if (!b || !d) return [];
    const age = years(b, d);
    return age >= 18 && age <= 120 ? [{ year: b.year, value: age }] : [];
  });

  // Wiek przy pierwszym ślubie.
  const firstWedding = new Map<string, FuzzyDate>();
  for (const u of tree.unions) {
    if (u.type !== "malzenstwo" || !sure(u.start)) continue;
    for (const id of [u.partnerA, u.partnerB]) {
      if (!id) continue;
      const cur = firstWedding.get(id);
      if (!cur || u.start.year < cur.year) firstWedding.set(id, u.start);
    }
  }
  const weddings = { M: [] as { year: number; value: number }[], K: [] as { year: number; value: number }[] };
  for (const [id, date] of firstWedding) {
    const p = persons.get(id);
    const b = p ? birthOf(p) : null;
    if (!p || !b || p.sex === "N") continue;
    const age = years(b, date);
    if (age >= 14 && age <= 90) weddings[p.sex].push({ year: date.year, value: age });
  }
  const weddingPeriods = [...new Set([...weddings.M, ...weddings.K].map((w) => periodOf(w.year)))].sort((a, b) => a - b);

  // Dzieci w rodzinie (związki, które mają dzieci).
  const perUnion = new Map<string, Set<string>>();
  for (const c of tree.children) {
    if (!persons.has(c.childId)) continue;
    perUnion.set(c.unionId, (perUnion.get(c.unionId) ?? new Set()).add(c.childId));
  }
  const sizes = [...perUnion.entries()].map(([unionId, kids]) => ({ unionId, count: kids.size })).sort((a, b) => b.count - a.count || (a.unionId < b.unionId ? -1 : 1));
  const maxKids = Math.min(12, sizes[0]?.count ?? 0);
  const children: Bar[] = [];
  for (let k = 1; k <= maxKids; k++) {
    const last = k === 12;
    children.push({ label: last ? "12+" : String(k), value: sizes.filter((s) => (last ? s.count >= 12 : s.count === k)).length });
  }

  // Imiona.
  const firstName = (p: TreePerson) => p.givenNames[0]?.trim() || null;
  const named = (sex: "M" | "K", list = tree.persons) => list.filter((p) => p.sex === sex).flatMap((p) => firstName(p) ?? []);
  const centuries = new Map<number, TreePerson[]>();
  for (const p of tree.persons) {
    const y = p.birth?.date?.year;
    if (!y || !firstName(p)) continue;
    const c = Math.floor((y - 1) / 100) + 1;
    centuries.set(c, [...(centuries.get(c) ?? []), p]);
  }
  const namesByCentury = [...centuries.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([c, list]) => ({ century: `${ROMAN[c - 1] ?? c} wiek`, male: top(count(named("M", list)), 3, searchHref), female: top(count(named("K", list)), 3, searchHref) }));

  // Miesiące urodzin: tylko daty dokładne z miesiącem.
  const monthCounts = Array.from({ length: 12 }, () => 0);
  for (const p of tree.persons) {
    const b = p.birth && !p.birth.substitute ? p.birth.date : null;
    if (b?.qualifier === "dokladna" && b.month) monthCounts[b.month - 1]++;
  }

  const birthPlaces = count(tree.persons.flatMap((p) => (p.birth && !p.birth.substitute && p.birth.place ? [p.birth.place] : [])));
  const surnames = surnameOptions(tree);
  let generations = 0;
  try {
    generations = new Set(computeGenerations(toLayoutInput(tree)).values()).size;
  } catch {
    generations = 0;
  }
  const birthYears = tree.persons.flatMap((p) => (p.birth?.date && p.birth.date.qualifier !== "przed" ? [p.birth.date.year] : []));
  const marriages = tree.unions.filter((u) => u.type === "malzenstwo" && u.partnerA && u.partnerB).length;
  const living = tree.persons.filter((p) => p.living).length;
  const largest = sizes[0] && sizes[0].count > 1 ? sizes[0] : null;

  const tiles: Tile[] = [
    { label: "Osoby w drzewie", value: String(tree.persons.length), note: living ? `w tym żyjących: ${living}` : undefined, href: "/osoby" },
    ...(generations ? [{ label: "Pokolenia", value: String(generations) }] : []),
    ...(birthYears.length ? [{ label: "Najdawniejsze urodzenie", value: String(Math.min(...birthYears)), note: "rok" }] : []),
    { label: "Małżeństwa", value: String(marriages) },
    { label: "Nazwiska", value: String(surnames.length), note: "od urodzenia" },
    ...(largest ? [{ label: "Największa rodzina", value: String(largest.count), note: "dzieci · zobacz kartę rodziny", href: `/rodzina/${largest.unionId}` }] : []),
  ];

  return {
    tiles,
    lifespan: byPeriod(lives),
    lifespanAll: mean(lives.map((l) => l.value)),
    marriage: {
      male: byPeriod(weddings.M, weddingPeriods),
      female: byPeriod(weddings.K, weddingPeriods),
      maleAll: mean(weddings.M.map((w) => w.value)),
      femaleAll: mean(weddings.K.map((w) => w.value)),
    },
    children,
    childrenAll: mean(sizes.map((s) => s.count)),
    largest,
    maleNames: top(count(named("M")), 10, searchHref),
    femaleNames: top(count(named("K")), 10, searchHref),
    namesByCentury,
    months: monthCounts.map((value, i) => ({ label: MONTHS[i], value })),
    monthsTotal: monthCounts.reduce((a, b) => a + b, 0),
    surnames: surnames.slice(0, 10).map((s) => ({ label: s.label, value: s.count, href: `/drzewo?nazwisko=${encodeURIComponent(s.key)}` })),
    birthPlaces: top(birthPlaces, 10),
  };
}
