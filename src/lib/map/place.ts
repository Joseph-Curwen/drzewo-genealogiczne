import type { MediaItem } from "@/lib/media/model";
import { normalizeSearch, searchTerms } from "@/lib/search/normalize";
import { sortKey } from "@/lib/dates";
import { eventYears, type MapEvent, type MapSpot } from "./model";

/*
  Panel „Wybrane miejsce” na mapie (czysta logika): wybrane pinezki → miejsca, a w każdym miejscu osoby z ich
  zdarzeniami, pliki i lata. Kilka pinezek jednego miejsca (groby z własnym GPS na jednym cmentarzu) to jedno miejsce.
*/

export type PlaceSection = {
  key: string;
  placeId: string | null;
  name: string;
  details: string | null;
  events: MapEvent[];
  /** Pinezka samego miejsca (nie tylko grobów) — wtedy pokazujemy też pliki przypisane wprost do miejsca. */
  whole: boolean;
};

export function placeSections(spots: MapSpot[]): PlaceSection[] {
  const out = new Map<string, PlaceSection>();
  for (const s of spots) {
    for (const e of s.events) {
      const key = e.place?.id ?? s.key;
      const sec = out.get(key) ?? { key, placeId: e.place?.id ?? null, name: e.place?.name ?? s.name, details: e.place?.details ?? null, events: [], whole: false };
      sec.events.push(e);
      if (!e.grave?.gps) sec.whole = true;
      out.set(key, sec);
    }
  }
  return [...out.values()];
}

/** Osoba w miejscu i jej zdarzenia; przy ślubie `partners` = druga osoba z pary. */
export type PlacePerson = { personId: string; events: { event: MapEvent; partners: string[] }[] };

const order = (e: MapEvent) => sortKey(e.date) ?? Infinity;

/** Osoby wg pierwszego zdarzenia w tym miejscu (bez daty na końcu, przy remisie wg nazwy); zdarzenie pary jest u obojga. */
export function placePeople(events: MapEvent[], name: (id: string) => string): PlacePerson[] {
  const out = new Map<string, PlacePerson>();
  for (const event of [...events].sort((a, b) => order(a) - order(b) || (a.id < b.id ? -1 : 1))) {
    for (const personId of new Set(event.personIds)) {
      const p = out.get(personId) ?? { personId, events: [] };
      p.events.push({ event, partners: event.personIds.filter((x) => x !== personId) });
      out.set(personId, p);
    }
  }
  const collator = new Intl.Collator("pl");
  return [...out.values()].sort((a, b) => {
    const [x, y] = [order(a.events[0]!.event), order(b.events[0]!.event)];
    return x === y ? collator.compare(name(a.personId), name(b.personId)) || (a.personId < b.personId ? -1 : 1) : x < y ? -1 : 1;
  });
}

/**
 * Szukanie w miejscu: każde słowo w nazwisku osoby albo w zdarzeniu (nazwa, rok). Gdy pasuje sama osoba — wszystkie jej
 * zdarzenia, w przeciwnym razie tylko te, które pasują razem z nią.
 */
export function filterPeople(people: PlacePerson[], query: string, name: (id: string) => string, title: (e: MapEvent) => string): PlacePerson[] {
  const terms = searchTerms(query);
  if (!terms.length) return people;
  const out: PlacePerson[] = [];
  for (const p of people) {
    const who = normalizeSearch(name(p.personId));
    const rest = terms.filter((t) => !who.includes(t));
    const events = p.events.filter(({ event }) => {
      const text = normalizeSearch([title(event), ...(eventYears(event.date) ?? [])].join(" "));
      return rest.every((t) => text.includes(t));
    });
    if (events.length) out.push({ ...p, events });
  }
  return out;
}

/** Lata, z których są zdarzenia: „1840–1952”, „1901” albo null. */
export function placeYears(events: MapEvent[]): string | null {
  const years = events.flatMap((e) => eventYears(e.date) ?? []);
  if (!years.length) return null;
  const [a, b] = [Math.min(...years), Math.max(...years)];
  return a === b ? String(a) : `${a}–${b}`;
}

/** Plik związany z miejscem: opisany tym miejscem (`atPlace`) albo dotyczący zdarzeń, które się tam odbyły. */
export type PlaceFile = MediaItem & { eventIds: string[] };

export function sectionFiles(section: PlaceSection, files: PlaceFile[]): PlaceFile[] {
  const events = new Set(section.events.map((e) => e.id));
  return files.filter((f) => f.eventIds.some((id) => events.has(id)) || (section.whole && section.placeId !== null && f.placeId === section.placeId));
}

/** O pliki ilu miejsc naraz pyta panel (wybrana grupa pinezek to zwykle jedno lub kilka miejsc). */
export const MAX_PLACES = 40;
