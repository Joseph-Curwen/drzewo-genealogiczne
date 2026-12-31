import { normalizeSearch, searchTerms } from "@/lib/search/normalize";

/** Ciekawostka z badań rodzinnych (z folderu badań). */
export type Certainty = "pewne" | "prawdopodobne" | "do_sprawdzenia";
export type Curiosity = {
  id: string;
  number: string;
  body: string;
  source: string | null;
  certainty: Certainty;
  /** 1–5 (5 = najciekawsza) z folderu badań; null = nieoceniona. */
  interest: number | null;
  persons: { id: string; name: string }[];
};

export const CERTAINTIES: Certainty[] = ["pewne", "prawdopodobne", "do_sprawdzenia"];
export const CERTAINTY_LABEL: Record<Certainty, string> = { pewne: "pewne", prawdopodobne: "prawdopodobne", do_sprawdzenia: "do sprawdzenia" };

/** Skróty, po których kropka nie kończy tytułu („ks. Jan”, „ur. 1890”, „1900 r. Spis”). */
const ABBREVIATION = /(?:^|[\s(])(?:ks|św|ur|zm|ul|al|pow|gm|woj|par|dr|prof|inż|mgr|hr|nr|r|w|s|ok|tzw|im|m\.in|itd|itp|np|por|zob|kpt|płk|gen|mjr|ppłk|por|sierż|al|\p{Lu})\.$/u;

/** Tytuł ciekawostki to jej pierwsze zdanie (kończy się kropką, pytajnikiem, wykrzyknikiem albo nawiasem). */
export function splitTitle(text: string): { title: string; rest: string } {
  const t = text.trim();
  const re = /[.?!)]["”»]?(?=\s+[\p{Lu}\d„"«(])/gu;
  for (let m = re.exec(t); m; m = re.exec(t)) {
    const end = m.index + m[0].length;
    if (end > 200) break;
    const title = t.slice(0, end);
    // Nawias w środku zdania („Jan (kowal) Testowy”) też wygląda jak koniec — wymagamy, żeby coś go poprzedzało.
    if (ABBREVIATION.test(title)) continue;
    return { title, rest: t.slice(end).trim() };
  }
  return t.length <= 200 ? { title: t, rest: "" } : { title: "", rest: t };
}

export type CuriosityFilter = { query: string; certainty: Certainty | null; loose: boolean; /** Rodziny osób (`personFamilies`) i wybrane nazwisko. */ family?: { key: string; of: Map<string, string[]> } | null };

export function filterCuriosities(items: Curiosity[], f: CuriosityFilter): Curiosity[] {
  const terms = searchTerms(f.query);
  return items.filter((c) => {
    if (f.certainty && c.certainty !== f.certainty) return false;
    if (f.loose && c.persons.length) return false;
    if (f.family && !c.persons.some((p) => f.family!.of.get(p.id)?.includes(f.family!.key))) return false;
    if (!terms.length) return true;
    const text = normalizeSearch([c.number, c.body, c.source, ...c.persons.map((p) => p.name)].filter(Boolean).join(" "));
    return terms.every((t) => text.includes(t));
  });
}

export type CuriosityOrder = "najciekawsze" | "najnowsze" | "numer";
export const ORDER_LABEL: Record<CuriosityOrder, string> = { najciekawsze: "od najciekawszych", najnowsze: "od najnowszych", numer: "według numeru" };

/**
 * Kolejność listy (wejście: wg numeru). Najciekawsze: ocena, przy tej samej ocenie pewniejsze wyżej; nieocenione na końcu,
 * więc nowa ciekawostka po ocenieniu sama trafia na swoje miejsce. Najnowsze: numery rosną z czasem.
 */
export function sortCuriosities(items: Curiosity[], order: CuriosityOrder): Curiosity[] {
  if (order === "numer") return items;
  if (order === "najnowsze") return [...items].reverse();
  return [...items].sort((a, b) => (b.interest ?? 0) - (a.interest ?? 0) || CERTAINTIES.indexOf(a.certainty) - CERTAINTIES.indexOf(b.certainty));
}

/** Nazwiska, które mają jakąś ciekawostkę, z ich liczbą — najczęstsze pierwsze. */
export function familyOptions(items: Curiosity[], of: Map<string, string[]>, labels: Map<string, string>): { key: string; label: string; count: number }[] {
  const count = new Map<string, number>();
  for (const c of items) for (const key of new Set(c.persons.flatMap((p) => of.get(p.id) ?? []))) count.set(key, (count.get(key) ?? 0) + 1);
  const collator = new Intl.Collator("pl");
  return [...count]
    .filter(([key]) => labels.has(key))
    .map(([key, n]) => ({ key, label: labels.get(key)!, count: n }))
    .sort((a, b) => b.count - a.count || collator.compare(a.label, b.label));
}
