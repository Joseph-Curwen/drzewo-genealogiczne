/*
  „Co nowego”: co ostatnio DODANO do drzewa — osoby, zdjęcia i dokumenty, opowieści, ciekawostki. To nie jest historia zmian:
  bez poprawek, usunięć i bez tego, kto dodał (podgląd nie widzi historii — decyzja z E3). Liczy się data utworzenia wpisu.
  Tu czyste funkcje: grupowanie po dniach, opis liczb i rozpoznawanie „poprzedniej wizyty” na urządzeniu.
*/

export type NewsKind = "osoba" | "plik" | "opowiesc" | "ciekawostka";
export type NewsItem = { kind: NewsKind; id: string; title: string; note: string | null; href: string; /** Chwila dodania (ISO). */ at: string; /** Miniatura (zdjęcia i skany). */ thumb?: boolean };
export type NewsCounts = Record<NewsKind, number>;

export const NEWS_KINDS: NewsKind[] = ["osoba", "plik", "opowiesc", "ciekawostka"];
export const NEWS_LABEL: Record<NewsKind, string> = { osoba: "Nowe osoby", plik: "Nowe zdjęcia i dokumenty", opowiesc: "Nowe opowieści", ciekawostka: "Nowe ciekawostki" };
/** Jak daleko wstecz sięga strona i powiadomienie. */
export const NEWS_DAYS = 90;
/** Ile wpisów jednego rodzaju z jednego dnia pokazujemy (wysłanie z folderu potrafi dodać setki naraz). */
export const NEWS_PER_GROUP = 12;

const FORMS: Record<NewsKind, [string, string, string]> = {
  osoba: ["osoba", "osoby", "osób"],
  plik: ["zdjęcie lub dokument", "zdjęcia i dokumenty", "zdjęć i dokumentów"],
  opowiesc: ["opowieść", "opowieści", "opowieści"],
  ciekawostka: ["ciekawostka", "ciekawostki", "ciekawostek"],
};
function plural(n: number, [one, few, many]: [string, string, string]): string {
  const [d, h] = [n % 10, n % 100];
  return n === 1 ? one : d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many;
}

export const newsTotal = (c: NewsCounts) => NEWS_KINDS.reduce((n, k) => n + c[k], 0);

/** „3 osoby, 12 zdjęć i dokumentów, 1 opowieść”; pusty tekst, gdy nic nie przybyło. */
export function newsSummary(c: NewsCounts): string {
  return NEWS_KINDS.filter((k) => c[k] > 0)
    .map((k) => `${c[k]} ${plural(c[k], FORMS[k])}`)
    .join(", ");
}

/** Dzień w strefie Warszawy, RRRR-MM-DD. */
export function warsawDayOf(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Warsaw", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
}
/** „29 grudnia 2026” z RRRR-MM-DD. */
export function dayLabel(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Intl.DateTimeFormat("pl-PL", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" }).format(new Date(Date.UTC(y, m - 1, d)));
}

export type NewsGroup = { kind: NewsKind; items: NewsItem[]; /** Ile wpisów tego rodzaju dodano tego dnia (pokazujemy pierwsze). */ total: number };
export type NewsDay = { day: string; label: string; groups: NewsGroup[]; /** Czy coś z tego dnia jest nowsze niż poprzednia wizyta. */ fresh: boolean };

/** Dni od najnowszego; w dniu rodzaje w stałej kolejności, wpisy od najnowszego, najwyżej `perGroup` na rodzaj. */
export function groupNews(items: NewsItem[], since: string | null = null, perGroup = NEWS_PER_GROUP): NewsDay[] {
  const days = new Map<string, NewsItem[]>();
  for (const item of [...items].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.id < b.id ? -1 : 1))) {
    const day = warsawDayOf(item.at);
    days.set(day, [...(days.get(day) ?? []), item]);
  }
  return [...days.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([day, list]) => ({
      day,
      label: dayLabel(day),
      fresh: since !== null && list.some((i) => i.at > since),
      groups: NEWS_KINDS.map((kind) => {
        const all = list.filter((i) => i.kind === kind);
        return { kind, items: all.slice(0, perGroup), total: all.length };
      }).filter((g) => g.total > 0),
    }));
}

/** Zapis na urządzeniu: początek obecnej wizyty i poprzedniej. */
export type Visits = { prev: string | null; cur: string };
/** Przerwa, po której wejście na stronę liczy się jako nowa wizyta. */
export const VISIT_GAP_MS = 3 * 3600 * 1000;

export function parseVisits(raw: string | null): Visits | null {
  try {
    const v = JSON.parse(raw ?? "null") as Record<string, unknown> | null;
    const ok = (x: unknown): x is string => typeof x === "string" && !Number.isNaN(Date.parse(x));
    return v && ok(v.cur) ? { prev: ok(v.prev) ? v.prev : null, cur: v.cur } : null;
  } catch {
    return null;
  }
}

/**
 * Wizyty po wejściu na stronę w chwili `now`: po dłuższej przerwie obecna staje się poprzednią. Pierwsze wejście nie ma
 * poprzedniej (nie pokazujemy wtedy „nowości” — nowe byłoby wszystko). Zegar cofnięty na urządzeniu = zaczynamy od nowa.
 */
export function nextVisits(stored: Visits | null, now: Date, gapMs = VISIT_GAP_MS): Visits {
  const iso = now.toISOString();
  if (!stored || Date.parse(stored.cur) > now.getTime()) return { prev: null, cur: iso };
  return now.getTime() - Date.parse(stored.cur) >= gapMs ? { prev: stored.cur, cur: iso } : stored;
}

/** Od kiedy liczyć nowości dla powiadomienia: poprzednia wizyta, ale nie dalej niż `NEWS_DAYS` wstecz. */
export function newsSince(visits: Visits | null, now: Date): string | null {
  if (!visits?.prev) return null;
  const floor = now.getTime() - NEWS_DAYS * 24 * 3600 * 1000;
  return new Date(Math.max(Date.parse(visits.prev), floor)).toISOString();
}
