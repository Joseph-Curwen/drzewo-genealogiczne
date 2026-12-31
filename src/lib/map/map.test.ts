import { describe, expect, it } from "vitest";
import { categoryOf, cemeteries, clusterLabel, clusterSpots, eventYears, filterEvents, MAP_CATEGORIES, placeLabels, searchPlaces, spotsOf, type MapCluster, type MapEvent } from "./model";

const ev = (id: string, type: string, year: number | null, lat: number | null, lng: number | null, extra: Partial<MapEvent> = {}): MapEvent => ({
  id,
  type,
  customLabel: null,
  personIds: [`p-${id}`],
  unionId: null,
  date: year ? { qualifier: "dokladna", year } : null,
  place: lat != null ? { id: `pl-${lat}`, name: `Miejsce ${lat}`, kind: "miejscowosc", details: null } : null,
  lat,
  lng,
  grave: null,
  ...extra,
});

const all = { categories: new Set(MAP_CATEGORIES), persons: null, from: null, to: null };

describe("mapa: kategorie i filtry", () => {
  it("rodzaje zdarzeń → kategorie", () => {
    expect(categoryOf("chrzest")).toBe("urodzenia");
    expect(categoryOf("slub_koscielny")).toBe("sluby");
    expect(categoryOf("emigracja")).toBe("zamieszkanie");
    expect(categoryOf("smierc")).toBe("zgony");
    expect(categoryOf("pochowek")).toBe("pochowki");
    expect(categoryOf("sluzba_wojskowa")).toBe("inne");
  });

  it("lata: przedział „między” i brak daty", () => {
    expect(eventYears({ qualifier: "miedzy", year: 1890, year2: 1895 })).toEqual([1890, 1895]);
    expect(eventYears(null)).toBeNull();
    const events = [ev("a", "urodzenie", 1890, 52, 21), ev("b", "urodzenie", 1950, 52, 21), ev("c", "urodzenie", null, 52, 21), ev("d", "smierc", 1900, 52, 21)];
    expect(filterEvents(events, all).map((e) => e.id)).toEqual(["a", "b", "c", "d"]);
    expect(filterEvents(events, { ...all, from: 1880, to: 1920 }).map((e) => e.id)).toEqual(["a", "d"]);
    expect(filterEvents(events, { ...all, categories: new Set(["zgony"] as const) }).map((e) => e.id)).toEqual(["d"]);
    expect(filterEvents(events, { ...all, persons: new Set(["p-b"]) }).map((e) => e.id)).toEqual(["b"]);
  });
});

describe("mapa: punkty i grupowanie", () => {
  const events = [ev("a", "urodzenie", 1890, 52.2, 21.0), ev("b", "smierc", 1950, 52.2, 21.0), ev("c", "urodzenie", 1900, 52.25, 21.05), ev("d", "urodzenie", 1900, 41.8, -87.6), ev("e", "urodzenie", 1900, null, null)];
  const spots = spotsOf(events);

  it("te same współrzędne = jedno miejsce; bez współrzędnych — pomijane", () => {
    expect(spots.map((s) => s.events.map((e) => e.id))).toEqual([["d"], ["a", "b"], ["c"]]);
  });

  it("bliskie miejsca łączą się w grupę, dalekie nie; deterministycznie", () => {
    // Prosty rzut: 1° = 100 px.
    const project = (lat: number, lng: number) => ({ x: lng * 100, y: -lat * 100 });
    const clusters = clusterSpots(spots, project, 44);
    expect(clusters.map((c) => c.count)).toEqual([3, 1]);
    expect(clusters[0].spots.map((s) => s.events[0].id)).toEqual(["a", "c"]);
    // Przybliżenie (1° = 10 000 px): każde miejsce osobno.
    expect(clusterSpots(spots, (lat, lng) => ({ x: lng * 10000, y: -lat * 10000 }), 44).length).toBe(3);
    expect(clusterSpots(spots, project, 44)).toEqual(clusterSpots([...spots].reverse(), project, 44));
  });
});

describe("mapa: groby", () => {
  it("cmentarze z grobami; GPS grobu = dokładne położenie; pochówek bez miejsca na końcu", () => {
    const burial = (id: string, place: string | null, gps: boolean, lat: number | null) =>
      ev(id, "pochowek", 1900, lat, lat, {
        place: place ? { id: place, name: place === "c1" ? "Cmentarz w Brzeźnie" : "Cmentarz w Zalesiu", kind: "cmentarz", details: null } : null,
        grave: { section: "A", row: "3", number: "12", gps },
      });
    const list = cemeteries([burial("x", "c2", false, 50), burial("y", "c1", true, 52.0001), burial("z", "c1", false, 52), burial("w", null, false, null), ev("u", "urodzenie", 1900, 1, 1)], (id) => id);
    expect(list.map((c) => [c.name, c.graves.map((g) => g.event.id)])).toEqual([
      ["Cmentarz w Brzeźnie", ["y", "z"]],
      ["Cmentarz w Zalesiu", ["x"]],
      ["Miejsce pochówku nieznane", ["w"]],
    ]);
    // Punkt cmentarza = współrzędne miejsca (nie GPS pojedynczego grobu).
    expect(list[0].lat).toBe(52);
    expect(list[0].graves.map((g) => g.exact)).toEqual([true, false]);
  });
});

describe("mapa: nazwy miejsc i szukanie", () => {
  const place = (id: string, name: string, details: string | null = null) => ({ id, name, kind: "miejscowosc", details });
  const at = (key: string, x: number, y: number, count: number, name = key): MapCluster => ({
    key,
    x,
    y,
    count,
    spots: [{ key, lat: 0, lng: 0, name, events: Array.from({ length: count }, (_, i) => ev(`${key}${i}`, "urodzenie", 1900, 0, 0)) }],
  });

  it("podpis grupy: największe miejsce i liczba pozostałych", () => {
    const a = at("a", 0, 0, 1, "Zalesie");
    const b = at("b", 0, 0, 3, "Brzeźno");
    expect(clusterLabel(a)).toBe("Zalesie");
    expect(clusterLabel({ ...a, spots: [...a.spots, ...b.spots], count: 4 })).toBe("Brzeźno +1");
  });

  it("podpisy nie nachodzą na siebie ani na pinezki; ważniejsze miejsce ma pierwszeństwo", () => {
    const width = () => 60;
    expect([...placeLabels([at("a", 0, 0, 1)], width)]).toEqual([["a", "right"]]);
    // Sąsiad z prawej zasłania miejsce → podpis z lewej.
    const two = placeLabels([at("a", 0, 0, 5), at("b", 50, 0, 1)], width);
    expect(two.get("a")).toBe("left");
    expect(two.get("b")).toBe("right");
    // Ciasny rząd pinezek (z każdej strony sąsiad, pod spodem rząd niżej) → środkowa bez podpisu.
    const tight = [-40, 0, 40].flatMap((x) => [0, 30].map((y) => at(`${x}/${y}`, x, y, x === 0 && y === 0 ? 1 : 2)));
    expect(placeLabels(tight, width).has("0/0")).toBe(false);
  });

  it("szukanie bez polskich znaków, po nazwie i szczegółach; cmentarz z kilkoma grobami to jeden wynik", () => {
    const cemetery = place("c", "Cmentarz w Łodzi");
    const spots = spotsOf([
      ev("a", "urodzenie", 1890, 51.7, 19.4, { place: place("l", "Łódź") }),
      ev("b", "pochowek", 1950, 51.71, 19.41, { place: cemetery }),
      ev("c", "pochowek", 1960, 51.72, 19.42, { place: cemetery }),
      ev("d", "emigracja", 1910, 41.8, -87.6, { place: place("ch", "Chicago", "Illinois, USA") }),
    ]);
    expect(searchPlaces(spots, "lod").map((h) => [h.name, h.count, h.spots.length])).toEqual([
      ["Łódź", 1, 1],
      ["Cmentarz w Łodzi", 2, 2],
    ]);
    expect(searchPlaces(spots, "usa").map((h) => h.name)).toEqual(["Chicago"]);
    expect(searchPlaces(spots, "  ")).toEqual([]);
    expect(searchPlaces(spots, "Kraków")).toEqual([]);
  });
});
