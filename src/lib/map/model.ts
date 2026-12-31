import { sortKey, type FuzzyDate } from "@/lib/dates";
import { normalizeSearch, searchTerms } from "@/lib/search/normalize";

/*
  Mapa miejsc (specyfikacja 9.1) — czysta logika, wspólna dla serwera i przeglądarki:
  kategorie zdarzeń, filtry, „punkty” (zdarzenia w tym samym miejscu), grupowanie pinezek, lista grobów.
*/

export type MapPlace = { id: string; name: string; kind: string; details: string | null };

export type MapEvent = {
  id: string;
  type: string;
  customLabel: string | null;
  /** Osoby, których dotyczy zdarzenie (przy zdarzeniu związku — oboje partnerzy). */
  personIds: string[];
  unionId: string | null;
  date: FuzzyDate | null;
  place: MapPlace | null;
  /** Punkt na mapie: GPS grobu (pochówek), a gdy go brak — współrzędne miejsca. null = brak współrzędnych. */
  lat: number | null;
  lng: number | null;
  /** Pochówek: kwatera, rząd, numer; `gps` = współrzędne samego grobu (nie tylko cmentarza). */
  grave: { section: string | null; row: string | null; number: string | null; gps: boolean } | null;
};

export const MAP_CATEGORIES = ["urodzenia", "sluby", "zamieszkanie", "zgony", "pochowki", "inne"] as const;
export type MapCategory = (typeof MAP_CATEGORIES)[number];
export const MAP_CATEGORY_LABEL: Record<MapCategory, string> = {
  urodzenia: "Urodzenia i chrzty",
  sluby: "Śluby",
  zamieszkanie: "Zamieszkanie",
  zgony: "Zgony",
  pochowki: "Pochówki",
  inne: "Inne",
};

export function categoryOf(type: string): MapCategory {
  if (type === "urodzenie" || type === "chrzest") return "urodzenia";
  if (type === "slub" || type === "slub_cywilny" || type === "slub_koscielny" || type === "zareczyny") return "sluby";
  if (type === "przeprowadzka" || type === "emigracja") return "zamieszkanie";
  if (type === "smierc") return "zgony";
  if (type === "pochowek") return "pochowki";
  return "inne";
}

export type MapFilter = {
  categories: ReadonlySet<MapCategory>;
  /** null = wszyscy; inaczej tylko zdarzenia tych osób (osoba albo gałąź rodziny). */
  persons: ReadonlySet<string> | null;
  from: number | null;
  to: number | null;
};

/** Rok zdarzenia jako przedział: „1890–1895” → [1890, 1895]; „ok. 1890” → [1890, 1890]. */
export function eventYears(d: FuzzyDate | null): [number, number] | null {
  if (!d?.year) return null;
  return [d.year, d.qualifier === "miedzy" && d.year2 ? d.year2 : d.year];
}

export function filterEvents(events: MapEvent[], f: MapFilter): MapEvent[] {
  return events.filter((e) => {
    if (!f.categories.has(categoryOf(e.type))) return false;
    if (f.persons && !e.personIds.some((p) => f.persons!.has(p))) return false;
    if (f.from != null || f.to != null) {
      const y = eventYears(e.date);
      if (!y) return false;
      if (f.from != null && y[1] < f.from) return false;
      if (f.to != null && y[0] > f.to) return false;
    }
    return true;
  });
}

/** Zdarzenia w jednym punkcie (te same współrzędne) — jedna pinezka z licznikiem. */
export type MapSpot = { key: string; lat: number; lng: number; name: string; events: MapEvent[] };

const byDate = (a: MapEvent, b: MapEvent) => (sortKey(a.date) ?? Infinity) - (sortKey(b.date) ?? Infinity) || (a.id < b.id ? -1 : 1);

export function spotsOf(events: MapEvent[]): MapSpot[] {
  const spots = new Map<string, MapSpot>();
  for (const e of events) {
    if (e.lat == null || e.lng == null) continue;
    const key = `${e.lat.toFixed(5)},${e.lng.toFixed(5)}`;
    const s = spots.get(key) ?? { key, lat: e.lat, lng: e.lng, name: e.place?.name ?? "Grób", events: [] };
    s.events.push(e);
    spots.set(key, s);
  }
  for (const s of spots.values()) s.events.sort(byDate);
  return [...spots.values()].sort((a, b) => (a.key < b.key ? -1 : 1));
}

/** Grupa pinezek: punkty bliżej niż `radius` pikseli (przy bieżącym powiększeniu) łączone w jedną. */
export type MapCluster = { key: string; x: number; y: number; spots: MapSpot[]; count: number };

/**
 * Grupowanie zachłanne: punkty z największą liczbą zdarzeń jako pierwsze zbierają sąsiadów w promieniu.
 * Deterministyczne (remisy wg klucza). `project` = współrzędne → piksele dla bieżącego powiększenia.
 */
export function clusterSpots(spots: MapSpot[], project: (lat: number, lng: number) => { x: number; y: number }, radius = 44): MapCluster[] {
  const pts = spots
    .map((s) => ({ s, ...project(s.lat, s.lng) }))
    .sort((a, b) => b.s.events.length - a.s.events.length || (a.s.key < b.s.key ? -1 : 1));
  const used = new Set<string>();
  const out: MapCluster[] = [];
  for (const p of pts) {
    if (used.has(p.s.key)) continue;
    const members = pts.filter((q) => !used.has(q.s.key) && Math.hypot(q.x - p.x, q.y - p.y) <= radius);
    for (const m of members) used.add(m.s.key);
    const count = members.reduce((n, m) => n + m.s.events.length, 0);
    out.push({
      key: members.map((m) => m.s.key).sort().join("|"),
      x: members.reduce((n, m) => n + m.x * m.s.events.length, 0) / count,
      y: members.reduce((n, m) => n + m.y * m.s.events.length, 0) / count,
      spots: members.map((m) => m.s),
      count,
    });
  }
  return out;
}

/** Podpis grupy: miejsce z największą liczbą zdarzeń, „+2” = tyle jest obok innych miejsc (o innych nazwach). */
export function clusterLabel(c: MapCluster): string {
  const top = c.spots.reduce((a, b) => (b.events.length > a.events.length ? b : a));
  const others = new Set(c.spots.map((s) => s.name)).size - 1;
  return others ? `${top.name} +${others}` : top.name;
}

export type LabelSide = "right" | "left" | "bottom";
type Box = { x1: number; y1: number; x2: number; y2: number };

/**
 * Które podpisy pinezek się zmieszczą i po której stronie: z prawej, z lewej albo pod spodem; podpis nachodzący na inną
 * pinezkę lub podpis wypada (pojawi się po przybliżeniu). Pierwszeństwo mają grupy z większą liczbą zdarzeń.
 * `width` = szerokość podpisu w pikselach. Deterministyczne.
 */
export function placeLabels(clusters: MapCluster[], width: (label: string) => number, height = 20): Map<string, LabelSide> {
  const hit = (a: Box, b: Box) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;
  // Pojedyncza pinezka stoi czubkiem w punkcie (26 px w górę), grupa to koło 38 px ze środkiem w punkcie.
  const pin = (c: MapCluster): Box =>
    c.spots.length === 1 ? { x1: c.x - 13, y1: c.y - 26, x2: c.x + 13, y2: c.y } : { x1: c.x - 19, y1: c.y - 19, x2: c.x + 19, y2: c.y + 19 };
  const taken = new Map(clusters.map((c) => [c.key, pin(c)]));
  const placed: Box[] = [];
  const out = new Map<string, LabelSide>();
  for (const c of [...clusters].sort((a, b) => b.count - a.count || (a.key < b.key ? -1 : 1))) {
    const p = pin(c);
    const w = width(clusterLabel(c));
    const mid = (p.y1 + p.y2) / 2;
    const boxes: [LabelSide, Box][] = [
      ["right", { x1: p.x2 + 2, y1: mid - height / 2, x2: p.x2 + 2 + w, y2: mid + height / 2 }],
      ["left", { x1: p.x1 - 2 - w, y1: mid - height / 2, x2: p.x1 - 2, y2: mid + height / 2 }],
      ["bottom", { x1: c.x - w / 2, y1: p.y2 + 2, x2: c.x + w / 2, y2: p.y2 + 2 + height }],
    ];
    const free = boxes.find(([, b]) => !placed.some((o) => hit(b, o)) && ![...taken].some(([key, o]) => key !== c.key && hit(b, o)));
    if (!free) continue;
    out.set(c.key, free[0]);
    placed.push(free[1]);
  }
  return out;
}

/** Wynik szukania miejsca: miejsce i jego punkty na mapie (cmentarz z grobami z GPS ma ich kilka). */
export type PlaceHit = { key: string; name: string; details: string | null; spots: MapSpot[]; count: number };

/** Szukanie miejsc po nazwie i szczegółach, bez polskich znaków; najpierw nazwy zaczynające się od zapytania. */
export function searchPlaces(spots: MapSpot[], query: string, limit = 8): PlaceHit[] {
  const terms = searchTerms(query);
  if (!terms.length) return [];
  const hits = new Map<string, PlaceHit>();
  for (const s of spots) {
    for (const e of s.events) {
      if (!e.place) continue;
      const text = normalizeSearch(`${e.place.name} ${e.place.details ?? ""}`);
      if (!terms.every((t) => text.includes(t))) continue;
      const h = hits.get(e.place.id) ?? { key: e.place.id, name: e.place.name, details: e.place.details, spots: [], count: 0 };
      if (!h.spots.includes(s)) h.spots.push(s);
      h.count++;
      hits.set(e.place.id, h);
    }
  }
  const q = normalizeSearch(query);
  const rank = (h: PlaceHit) => (normalizeSearch(h.name).startsWith(q) ? 0 : 1);
  const collator = new Intl.Collator("pl");
  return [...hits.values()]
    .sort((a, b) => rank(a) - rank(b) || b.count - a.count || collator.compare(a.name, b.name) || (a.key < b.key ? -1 : 1))
    .slice(0, limit);
}

/** Warstwa „Groby”: cmentarze (miejsca pochówku) i groby na nich, z punktem do nawigacji. */
export type GraveEntry = { event: MapEvent; lat: number | null; lng: number | null; exact: boolean };
export type Cemetery = { key: string; name: string; details: string | null; lat: number | null; lng: number | null; graves: GraveEntry[] };

export function cemeteries(events: MapEvent[], personName: (id: string) => string): Cemetery[] {
  const out = new Map<string, Cemetery>();
  for (const e of events) {
    if (e.type !== "pochowek") continue;
    const key = e.place?.id ?? "?";
    const c = out.get(key) ?? {
      key,
      name: e.place?.name ?? "Miejsce pochówku nieznane",
      details: e.place?.details ?? null,
      lat: null,
      lng: null,
      graves: [],
    };
    c.graves.push({ event: e, lat: e.lat, lng: e.lng, exact: !!e.grave?.gps });
    if (c.lat == null && e.lat != null && !e.grave?.gps) {
      c.lat = e.lat;
      c.lng = e.lng;
    }
    out.set(key, c);
  }
  const collator = new Intl.Collator("pl");
  for (const c of out.values()) {
    // Cmentarz bez własnych współrzędnych — punkt pierwszego grobu z GPS.
    if (c.lat == null) {
      const g = c.graves.find((x) => x.lat != null);
      c.lat = g?.lat ?? null;
      c.lng = g?.lng ?? null;
    }
    c.graves.sort((a, b) => collator.compare(personName(a.event.personIds[0] ?? ""), personName(b.event.personIds[0] ?? "")));
  }
  return [...out.values()].sort((a, b) => Number(a.key === "?") - Number(b.key === "?") || collator.compare(a.name, b.name));
}
