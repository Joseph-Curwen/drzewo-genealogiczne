import { describe, expect, it } from "vitest";
import { HISTORY, periodYears, placeHistory } from "./index";

const width = (label: string) => label.length * 6;

describe("tło historyczne osi czasu", () => {
  it("lista: poprawne lata, epoki bez przerw i bez nakładania", () => {
    for (const p of HISTORY) expect(p.to == null || p.to >= p.from, p.key).toBe(true);
    expect(new Set(HISTORY.map((p) => p.key)).size).toBe(HISTORY.length);
    const eras = HISTORY.filter((p) => p.kind === "epoka");
    for (let i = 1; i < eras.length; i++) expect(eras[i].from, eras[i].key).toBe(eras[i - 1].to);
    expect(periodYears({ from: 1914, to: 1918 })).toBe("1914–1918");
    expect(periodYears({ from: 1989, to: null })).toBe("od 1989");
    expect(periodYears({ from: 2004, to: 2004 })).toBe("2004");
  });

  it("tylko okresy z zakresu osi, przycięte do niego", () => {
    const { eras, events } = placeHistory(1900, 1950, 10, width);
    expect(eras.map((e) => e.key)).toEqual(["zabory", "rp2", "okupacja", "prl"]);
    expect(eras[0]).toMatchObject({ x: 0, width: 180 });
    expect(eras[3]).toMatchObject({ x: 450, width: 50 });
    expect(events.map((e) => e.key)).toEqual(["ww1", "bolszewicka", "ww2"]);
    // Wojna 1914–1918 obejmuje pięć lat kalendarzowych.
    expect(events[0]).toMatchObject({ x: 140, width: 50 });
  });

  it("podpisy wydarzeń nie nachodzą na siebie: kolejne wiersze, a gdy ich brak — sam pasek", () => {
    const { events, lanes } = placeHistory(1900, 1950, 4, width);
    const byKey = Object.fromEntries(events.map((e) => [e.key, e.lane]));
    expect(byKey.ww1).toBe(0);
    expect(byKey.bolszewicka).toBe(1);
    expect(byKey.ww2).toBe(2);
    expect(lanes).toBe(3);
    const one = placeHistory(1900, 1950, 10, width, 1);
    expect(one.events.find((e) => e.key === "bolszewicka")!.lane).toBeNull();
    expect(one.events.find((e) => e.key === "ww2")!.lane).toBe(0);
  });

  it("podpis epoki tylko, gdy mieści się w pasku", () => {
    const { eras } = placeHistory(1900, 1950, 2, width);
    expect(eras.find((e) => e.key === "okupacja")!.lane).toBeNull();
    expect(placeHistory(1700, 2030, 4, width).eras.find((e) => e.key === "zabory")!.lane).toBe(0);
  });
});
