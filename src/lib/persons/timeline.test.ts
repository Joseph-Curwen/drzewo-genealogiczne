import { describe, expect, it } from "vitest";
import type { FuzzyDate } from "@/lib/dates";
import type { MediaItem } from "@/lib/media/model";
import type { DetailEvent, DetailSource, DetailUnion, FamilyEvent } from "./details";
import { buildTimeline, eventFiles } from "./timeline";

const d = (year: number, month?: number, day?: number, qualifier: FuzzyDate["qualifier"] = "dokladna"): FuzzyDate => ({ qualifier, year, month, day });
const event = (id: string, type: string, date: FuzzyDate | null): DetailEvent => ({ id, type, customLabel: null, date, place: null, description: null, citations: 0, lat: null, lng: null });
const ref = (id: string, sex: "M" | "K" | "N") => ({ id, name: id, sex, birthYear: null });

describe("oś czasu osoby", () => {
  const union: DetailUnion = {
    id: "u1",
    index: 1,
    count: 1,
    type: "malzenstwo",
    endReason: "smierc",
    partner: ref("Maria", "K"),
    partnerDeath: null,
    notes: null,
    events: [event("slub", "slub", d(1946, 6, 15))],
    children: [],
    citations: 0,
  };
  const family: FamilyEvent[] = [
    { kind: "narodziny-dziecka", person: ref("Andrzej", "M"), date: d(1948, 2, 10), place: "Warszawa" },
    { kind: "smierc-rodzica", person: ref("Stanisław", "M"), date: d(1944, 8, 1), place: null },
    { kind: "smierc-rodzica", person: ref("Bronisława", "K"), date: d(1960), place: null },
    { kind: "smierc-partnera", person: ref("Maria", "K"), date: d(2008), place: null },
    // Przed urodzeniem i po śmierci osoby — pomijane.
    { kind: "smierc-rodzica", person: ref("Dziadek", "M"), date: d(1900), place: null },
    { kind: "narodziny-dziecka", person: ref("Późne", "K"), date: d(2005), place: null },
  ];
  const items = buildTimeline({
    events: [event("ur", "urodzenie", d(1921, 3, 12)), event("zm", "smierc", d(1999, 3, 11)), event("bez", "edukacja", null)],
    unions: [union],
    family,
  });

  it("chronologicznie, z wiekiem; zdarzenia rodziny tylko w czasie życia", () => {
    expect(items.map((i) => [i.label, i.who?.name ?? null, i.age])).toEqual([
      ["Urodzenie", null, ""],
      ["Śmierć ojca", "Stanisław", "23 lata"],
      ["Ślub", "Maria", "25 lat"],
      ["Narodziny syna", "Andrzej", "26 lat"],
      ["Śmierć matki", "Bronisława", "ok. 39 lat"],
      ["Śmierć", null, "77 lat"],
      ["Edukacja", null, ""],
    ]);
  });

  it("śmierć żony po śmierci osoby nie trafia na oś", () => {
    expect(items.some((i) => i.label === "Śmierć żony")).toBe(false);
  });
});

describe("miniatury przy zdarzeniu", () => {
  const media = (id: string, eventId: string | null, mimeType = "image/webp") => ({ id, eventId, mimeType, caption: id, hasThumb: true, hasText: false }) as MediaItem;
  const source = (id: string, eventId: string, mediaId: string | null, page: number | null = null): DetailSource => ({
    id,
    eventId,
    unionId: null,
    media: mediaId ? { id: mediaId, mimeType: "application/pdf", kind: "dokument", caption: mediaId, pageCount: 3, hasThumb: true, hasText: false } : null,
    subject: "slub",
    reference: null,
    page,
    note: null,
    link: mediaId ? null : { url: "https://example.com", title: null },
  });

  it("dowody przed zdjęciami zdarzenia, każdy plik raz, bez linków i cudzych zdarzeń", () => {
    const d = {
      sources: [source("s1", "e1", "akt", 2), source("s2", "e1", "akt", 3), source("s3", "e1", null), source("s4", "e2", "inny")],
      media: [media("zdjecie", "e1"), media("akt", "e1", "application/pdf"), media("luzne", null)],
    };
    const files = eventFiles(d, "e1");
    expect(files.map((f) => [f.mediaId, f.pdf, f.source?.page ?? null])).toEqual([
      ["akt", true, 2],
      ["zdjecie", false, null],
    ]);
    expect(eventFiles(d, "e3")).toEqual([]);
  });
});
