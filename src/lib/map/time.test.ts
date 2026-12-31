import { describe, expect, it } from "vitest";
import type { TreePerson } from "@/lib/tree/model";
import type { MapEvent } from "./model";
import { buildStays, movesUntil, presentIn, stayIn, timeRange } from "./time";

const A = { lat: 50.1, lng: 20.1, name: "Wieś" };
const B = { lat: 52.2, lng: 21.0, name: "Miasto" };

let n = 0;
function event(personIds: string[], type: string, year: number | null, at: { lat: number; lng: number; name: string } | null, qualifier: "dokladna" | "przed" = "dokladna"): MapEvent {
  return {
    id: `z${String(++n).padStart(3, "0")}`,
    type,
    customLabel: null,
    personIds,
    unionId: null,
    date: year ? { qualifier, year } : null,
    place: at ? { id: at.name, name: at.name, kind: "miejscowosc", details: null } : null,
    lat: at?.lat ?? null,
    lng: at?.lng ?? null,
    grave: null,
  };
}
function person(id: string, death: number | null, living = false): TreePerson {
  return {
    id,
    givenNames: [id],
    surname: "X",
    birthSurname: null,
    otherSurnames: [],
    nickname: null,
    sex: "N",
    occupation: null,
    birth: null,
    death: death ? { date: { qualifier: "dokladna", year: death }, place: null } : null,
    hasDeath: death != null,
    living,
    photo: null,
  };
}
const NOW = new Date("2026-06-01");

describe("mapa w czasie", () => {
  it("osoba stoi w ostatnim znanym miejscu, a po śmierci znika", () => {
    const stays = buildStays([event(["jan"], "urodzenie", 1850, A), event(["jan"], "przeprowadzka", 1880, B)], [person("jan", 1910)], NOW);
    expect(stays.get("jan")!.map((s) => [s.name, s.from, s.to])).toEqual([
      ["Wieś", 1850, 1879],
      ["Miasto", 1880, 1910],
    ]);
    expect(presentIn(stays, 1849)).toEqual([]);
    expect(presentIn(stays, 1879).map((s) => s.name)).toEqual(["Wieś"]);
    expect(presentIn(stays, 1880).map((s) => s.name)).toEqual(["Miasto"]);
    expect(presentIn(stays, 1911)).toEqual([]);
    expect(stayIn(stays, "jan", 1900)?.from).toBe(1880);
    expect(timeRange(stays)).toEqual([1850, 1910]);
  });

  it("żyjący zostają do dziś, zmarli bez daty do ostatniego znanego zdarzenia", () => {
    const events = [event(["ewa"], "urodzenie", 1990, A), event(["piotr"], "urodzenie", 1800, A), event(["piotr"], "slub", 1825, null)];
    const stays = buildStays(events, [person("ewa", null, true), person("piotr", null)], NOW);
    expect(stays.get("ewa")![0].to).toBe(2026);
    expect(stays.get("piotr")![0].to).toBe(1825);
  });

  it("pochówek, zdarzenia po śmierci i daty „przed” nie są pobytem", () => {
    const events = [event(["jan"], "urodzenie", 1850, A), event(["jan"], "pochowek", 1910, B), event(["jan"], "inne", 1930, B), event(["jan"], "przeprowadzka", 1870, B, "przed")];
    const stays = buildStays(events, [person("jan", 1910)], NOW);
    expect(stays.get("jan")!.map((s) => s.name)).toEqual(["Wieś"]);
  });

  it("ślub liczy się obojgu, a powrót w to samo miejsce nie tworzy przeprowadzki", () => {
    const events = [event(["a"], "urodzenie", 1850, A), event(["b"], "urodzenie", 1852, B), event(["a", "b"], "slub", 1875, B), event(["b"], "smierc", 1900, B)];
    const stays = buildStays(events, [person("a", 1905), person("b", 1900)], NOW);
    expect(stays.get("b")).toHaveLength(1);
    const spot = presentIn(stays, 1880);
    expect(spot).toHaveLength(1);
    expect(spot[0].events.map((e) => e.personIds[0]).sort()).toEqual(["a", "b"]);
    expect(new Set(spot[0].events.map((e) => e.id)).size).toBe(2);
  });

  it("przeprowadzki zbierane wg drogi, świeże wyróżnione", () => {
    const events = [event(["a"], "urodzenie", 1850, A), event(["a"], "przeprowadzka", 1880, B), event(["b"], "urodzenie", 1851, A), event(["b"], "przeprowadzka", 1885, B)];
    const stays = buildStays(events, [person("a", 1920), person("b", 1920)], NOW);
    expect(movesUntil(stays, 1879)).toEqual([]);
    expect(movesUntil(stays, 1882)).toMatchObject([{ count: 1, recent: true, from: [A.lat, A.lng], to: [B.lat, B.lng] }]);
    expect(movesUntil(stays, 1890)).toMatchObject([{ count: 2, recent: true }]);
    expect(movesUntil(stays, 1900)).toMatchObject([{ count: 2, recent: false }]);
  });

  it("dwa miejsca w tym samym roku: liczy się późniejsze", () => {
    const stays = buildStays([event(["a"], "urodzenie", 1850, A), event(["a"], "chrzest", 1850, B)], [person("a", 1900)], NOW);
    expect(stays.get("a")!.map((s) => s.name)).toEqual(["Miasto"]);
  });
});
