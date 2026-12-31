import { sortKey } from "@/lib/dates";
import type { TreePerson } from "@/lib/tree/model";
import type { MapEvent, MapSpot } from "./model";

/*
  „Mapa w czasie”: gdzie rodzina była w danym roku. Czysta logika.
  Osoba stoi w OSTATNIM ZNANYM miejscu: tam, gdzie miała ostatnie zdarzenie ze współrzędnymi i pewnym rokiem
  (urodzenie, ślub, przeprowadzka, śmierć…) nie później niż wybrany rok. Znika po roku śmierci, a gdy daty śmierci
  nie ma: żyjący zostają do dziś, pozostali do roku ostatniego znanego zdarzenia. Pochówek nie jest pobytem.
*/

export type Stay = {
  personId: string;
  /** Lata pobytu, oba włącznie. */
  from: number;
  to: number;
  lat: number;
  lng: number;
  /** Klucz punktu — ten sam co `MapSpot.key`. */
  key: string;
  name: string;
  /** Zdarzenie, z którego wiemy o tym miejscu. */
  event: MapEvent;
};

export type Stays = Map<string, Stay[]>;

const spotKey = (lat: number, lng: number) => `${lat.toFixed(5)},${lng.toFixed(5)}`;

/** Rok zdarzenia, jeśli jest pewny co do roku („przed” i „po” nie mówią, kiedy). */
function certainYear(e: MapEvent): number | null {
  const d = e.date;
  if (!d?.year || d.qualifier === "przed" || d.qualifier === "po") return null;
  return d.year;
}

export function buildStays(events: MapEvent[], persons: TreePerson[], now = new Date()): Stays {
  const thisYear = now.getFullYear();
  const located = new Map<string, { year: number; order: number; event: MapEvent }[]>();
  const lastYear = new Map<string, number>();
  for (const e of events) {
    const year = certainYear(e);
    if (year == null) continue;
    for (const id of e.personIds) {
      if (e.type !== "pochowek") lastYear.set(id, Math.max(lastYear.get(id) ?? -Infinity, year));
      if (e.type === "pochowek" || e.lat == null || e.lng == null) continue;
      const list = located.get(id) ?? [];
      list.push({ year, order: sortKey(e.date) ?? 0, event: e });
      located.set(id, list);
    }
  }

  const out: Stays = new Map();
  for (const p of persons) {
    const list = located.get(p.id);
    if (!list) continue;
    const death = p.death?.date;
    const deathYear = death ? (death.qualifier === "miedzy" && death.year2 ? death.year2 : death.year) : null;
    const end = deathYear ?? (p.living ? thisYear : (lastYear.get(p.id) ?? list[list.length - 1].year));
    const sorted = list.filter((x) => x.year <= end).sort((a, b) => a.year - b.year || a.order - b.order || (a.event.id < b.event.id ? -1 : 1));
    const stays: Stay[] = [];
    for (const x of sorted) {
      const e = x.event;
      const key = spotKey(e.lat!, e.lng!);
      const prev = stays[stays.length - 1];
      if (prev?.key === key) continue;
      const stay: Stay = { personId: p.id, from: x.year, to: end, lat: e.lat!, lng: e.lng!, key, name: e.place?.name ?? "Miejsce", event: e };
      // Dwa miejsca w tym samym roku: liczy się późniejsze.
      if (prev && prev.from === x.year) stays[stays.length - 1] = stay;
      else {
        if (prev) prev.to = x.year - 1;
        stays.push(stay);
      }
    }
    // Po zastąpieniu wpisu z tego samego roku sąsiednie pobyty mogą być w tym samym miejscu.
    const merged: Stay[] = [];
    for (const s of stays) {
      const prev = merged[merged.length - 1];
      if (prev?.key === s.key) prev.to = s.to;
      else merged.push(s);
    }
    if (merged.length) out.set(p.id, merged);
  }
  return out;
}

/** Pierwszy i ostatni rok, dla którego mapa ma coś do pokazania (null = nikt nie ma miejsca z datą). */
export function timeRange(stays: Stays): [number, number] | null {
  let min = Infinity;
  let max = -Infinity;
  for (const list of stays.values()) {
    min = Math.min(min, list[0].from);
    max = Math.max(max, list[list.length - 1].to);
  }
  return min <= max ? [min, max] : null;
}

/** Kto gdzie był w danym roku — punkty jak na zwykłej mapie; „zdarzenie” punktu = jedna osoba (id `zdarzenie:osoba`). */
export function presentIn(stays: Stays, year: number): MapSpot[] {
  const spots = new Map<string, MapSpot>();
  for (const list of stays.values()) {
    const s = list.find((x) => x.from <= year && year <= x.to);
    if (!s) continue;
    const spot = spots.get(s.key) ?? { key: s.key, lat: s.lat, lng: s.lng, name: s.name, events: [] };
    spot.events.push({ ...s.event, id: `${s.event.id}:${s.personId}`, personIds: [s.personId] });
    spots.set(s.key, spot);
  }
  for (const s of spots.values()) s.events.sort((a, b) => (a.id < b.id ? -1 : 1));
  return [...spots.values()].sort((a, b) => (a.key < b.key ? -1 : 1));
}

/** Pobyt osoby w danym roku (od kiedy tam jest i skąd o tym wiemy). */
export function stayIn(stays: Stays, personId: string, year: number): Stay | null {
  return stays.get(personId)?.find((x) => x.from <= year && year <= x.to) ?? null;
}

export type Move = {
  key: string;
  from: [number, number];
  to: [number, number];
  /** Ile osób przeniosło się tą drogą do wybranego roku. */
  count: number;
  /** Ostatnia taka przeprowadzka była w ciągu 10 lat przed wybranym rokiem — rysowana wyraźniej. */
  recent: boolean;
};

/** Przeprowadzki (zmiany ostatniego znanego miejsca) do danego roku, zebrane wg drogi. */
export function movesUntil(stays: Stays, year: number): Move[] {
  const moves = new Map<string, Move & { last: number }>();
  for (const list of stays.values()) {
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1];
      const b = list[i];
      if (b.from > year) break;
      const key = `${a.key}>${b.key}`;
      const m = moves.get(key) ?? { key, from: [a.lat, a.lng], to: [b.lat, b.lng], count: 0, recent: false, last: -Infinity };
      m.count++;
      m.last = Math.max(m.last, b.from);
      moves.set(key, m);
    }
  }
  return [...moves.values()]
    .sort((a, b) => (a.key < b.key ? -1 : 1))
    .map(({ last, ...m }) => ({ ...m, recent: year - last < 10 }));
}
