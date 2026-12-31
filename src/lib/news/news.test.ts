import { describe, expect, it } from "vitest";
import { dayLabel, groupNews, newsSince, newsSummary, newsTotal, nextVisits, parseVisits, warsawDayOf, type NewsItem } from "./index";

const item = (kind: NewsItem["kind"], id: string, at: string): NewsItem => ({ kind, id, title: id, note: null, href: `/${id}`, at });

describe("co nowego", () => {
  it("opis liczb po polsku", () => {
    expect(newsSummary({ osoba: 3, plik: 12, opowiesc: 1, ciekawostka: 0 })).toBe("3 osoby, 12 zdjęć i dokumentów, 1 opowieść");
    expect(newsSummary({ osoba: 1, plik: 1, opowiesc: 5, ciekawostka: 22 })).toBe("1 osoba, 1 zdjęcie lub dokument, 5 opowieści, 22 ciekawostki");
    expect(newsSummary({ osoba: 0, plik: 0, opowiesc: 0, ciekawostka: 0 })).toBe("");
    expect(newsTotal({ osoba: 3, plik: 12, opowiesc: 1, ciekawostka: 0 })).toBe(16);
  });

  it("dzień liczony w Warszawie", () => {
    expect(warsawDayOf("2026-12-28T23:30:00Z")).toBe("2026-12-29");
    expect(warsawDayOf("2026-06-30T21:59:00Z")).toBe("2026-06-30");
    expect(dayLabel("2026-12-29")).toBe("29 grudnia 2026");
  });

  it("grupy: dni od najnowszego, rodzaje w stałej kolejności, limit na rodzaj i znacznik nowości", () => {
    const items = [
      item("plik", "f1", "2026-12-20T10:00:00Z"),
      item("osoba", "a", "2026-12-20T09:00:00Z"),
      item("osoba", "b", "2026-12-20T11:00:00Z"),
      item("osoba", "c", "2026-12-20T12:00:00Z"),
      item("ciekawostka", "k", "2026-12-22T08:00:00Z"),
    ];
    const days = groupNews(items, "2026-12-21T00:00:00Z", 2);
    expect(days.map((d) => d.day)).toEqual(["2026-12-22", "2026-12-20"]);
    expect(days.map((d) => d.fresh)).toEqual([true, false]);
    expect(days[1].groups.map((g) => [g.kind, g.total, g.items.map((i) => i.id)])).toEqual([
      ["osoba", 3, ["c", "b"]],
      ["plik", 1, ["f1"]],
    ]);
    expect(groupNews(items).every((d) => !d.fresh)).toBe(true);
    expect(groupNews([])).toEqual([]);
  });

  it("wizyty: pierwsza bez poprzedniej, krótka przerwa niczego nie zmienia, długa przesuwa", () => {
    const t = (h: number) => new Date(Date.UTC(2026, 11, 29, h));
    const first = nextVisits(null, t(8));
    expect(first).toEqual({ prev: null, cur: t(8).toISOString() });
    expect(nextVisits(first, t(9))).toBe(first);
    const second = nextVisits(first, t(12));
    expect(second).toEqual({ prev: t(8).toISOString(), cur: t(12).toISOString() });
    // Zegar cofnięty: od nowa.
    expect(nextVisits(second, t(1))).toEqual({ prev: null, cur: t(1).toISOString() });
    expect(parseVisits(JSON.stringify(second))).toEqual(second);
    expect(parseVisits("{zepsute")).toBeNull();
    expect(parseVisits('{"cur":"nie data"}')).toBeNull();
    expect(parseVisits('{"cur":"2026-12-29T08:00:00.000Z","prev":5}')).toEqual({ prev: null, cur: "2026-12-29T08:00:00.000Z" });
  });

  it("od kiedy liczyć: poprzednia wizyta, najdalej 90 dni wstecz", () => {
    const now = new Date("2026-12-29T12:00:00Z");
    expect(newsSince(null, now)).toBeNull();
    expect(newsSince({ prev: null, cur: now.toISOString() }, now)).toBeNull();
    expect(newsSince({ prev: "2026-12-20T00:00:00.000Z", cur: now.toISOString() }, now)).toBe("2026-12-20T00:00:00.000Z");
    expect(newsSince({ prev: "2025-01-01T00:00:00.000Z", cur: now.toISOString() }, now)).toBe("2026-09-30T12:00:00.000Z");
  });
});
