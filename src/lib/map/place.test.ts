import { describe, expect, it } from "vitest";
import type { MapEvent, MapSpot } from "./model";
import { filterPeople, placePeople, placeSections, placeYears, sectionFiles, type PlaceFile } from "./place";

const year = (y: number) => ({ qualifier: "dokladna" as const, year: y, month: null, day: null, year2: null, month2: null, day2: null });
const wies = { id: "wies", name: "Brzeźno", kind: "miejscowosc", details: null };
const cmentarz = { id: "cm", name: "Cmentarz", kind: "cmentarz", details: "Brzeźno" };
const ev = (id: string, type: string, personIds: string[], y: number | null, over: Partial<MapEvent> = {}): MapEvent => ({
  id, type, customLabel: null, personIds, unionId: null, date: y ? year(y) : null, place: wies, lat: 52, lng: 17, grave: null, ...over,
});
const spot = (key: string, events: MapEvent[]): MapSpot => ({ key, lat: 52, lng: 17, name: events[0]!.place!.name, events });
const NAMES: Record<string, string> = { jan: "Jan Żółty", ewa: "Ewa Próbna", adam: "Adam Żółty" };
const name = (id: string) => NAMES[id] ?? id;
const TITLE: Record<string, string> = { urodzenie: "Urodzenie", slub: "Ślub", pochowek: "Pochówek" };
const title = (e: MapEvent) => TITLE[e.type] ?? e.type;

const birth = ev("e1", "urodzenie", ["jan"], 1885);
const wedding = ev("e2", "slub", ["jan", "ewa"], 1909);
const child = ev("e3", "urodzenie", ["adam"], null);
const gps = { section: null, row: null, number: null, gps: true };

describe("panel miejsca", () => {
  it("osoby wg pierwszego zdarzenia, ślub u obojga z drugą osobą obok", () => {
    const people = placePeople([child, wedding, birth], name);
    expect(people.map((p) => [p.personId, p.events.map((e) => [e.event.id, e.partners])])).toEqual([
      ["jan", [["e1", []], ["e2", ["ewa"]]]],
      ["ewa", [["e2", ["jan"]]]],
      ["adam", [["e3", []]]],
    ]);
    expect(placeYears([child, wedding, birth])).toBe("1885–1909");
    expect(placeYears([child])).toBeNull();
  });

  it("szukanie: po osobie wszystkie jej zdarzenia, po zdarzeniu lub roku tylko pasujące, bez polskich znaków", () => {
    const people = placePeople([child, wedding, birth], name);
    const ids = (q: string) => filterPeople(people, q, name, title).map((p) => `${p.personId}:${p.events.map((e) => e.event.id).join("+")}`);
    expect(ids("zolty")).toEqual(["jan:e1+e2", "adam:e3"]);
    expect(ids("slub")).toEqual(["jan:e2", "ewa:e2"]);
    expect(ids("jan 1909")).toEqual(["jan:e2"]);
    expect(ids("  ")).toHaveLength(3);
    expect(ids("krakow")).toEqual([]);
  });

  it("kilka grobów z GPS na jednym cmentarzu to jedno miejsce; pliki miejsca tylko przy pinezce miejsca", () => {
    const grave = (id: string, p: string, exact: boolean) => ev(id, "pochowek", [p], 1950, { place: cmentarz, grave: { ...gps, gps: exact } });
    const [a, b, c] = [grave("g1", "jan", true), grave("g2", "ewa", true), grave("g3", "adam", false)];
    const file = (id: string, placeId: string | null, eventIds: string[]) => ({ id, placeId, eventIds }) as unknown as PlaceFile;
    const files = [file("nagrobek", null, ["g1"]), file("brama", "cm", []), file("inny", "wies", ["e1"])];

    const graves = placeSections([spot("1", [a]), spot("2", [b])]);
    expect(graves).toHaveLength(1);
    expect(graves[0]).toMatchObject({ name: "Cmentarz", details: "Brzeźno", whole: false });
    expect(sectionFiles(graves[0]!, files).map((f) => f.id)).toEqual(["nagrobek"]);

    const all = placeSections([spot("3", [c, birth])]);
    expect(all.map((s) => s.name)).toEqual(["Cmentarz", "Brzeźno"]);
    expect(sectionFiles(all[0]!, files).map((f) => f.id)).toEqual(["brama"]);
    expect(sectionFiles(all[1]!, files).map((f) => f.id)).toEqual(["inny"]);
  });
});
