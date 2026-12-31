import { describe, expect, it } from "vitest";
import type { FuzzyDate } from "@/lib/dates";
import { filterGallery, galleryKind, tileRatio, type GalleryFilter, type GalleryItem } from "./model";

const item = (id: string, x: Partial<GalleryItem>): GalleryItem => ({
  id,
  kind: "rodzinne",
  mimeType: "image/webp",
  caption: null,
  source: null,
  sourceUrl: null,
  date: null,
  dateRow: { dateQualifier: null, dateYear: null, dateMonth: null, dateDay: null, date2Year: null, date2Month: null, date2Day: null },
  placeId: null,
  place: null,
  eventId: null,
  width: null,
  height: null,
  pageCount: null,
  hasThumb: true,
  hasText: false,
  tags: [],
  regions: [],
  personIds: [],
  ...x,
});
const year = (y: number, y2?: number): FuzzyDate => (y2 ? { qualifier: "miedzy", year: y, year2: y2 } : { qualifier: "ok", year: y });
const items = [
  item("a", { caption: "Ślub w Brzeźnie", date: year(1920), personIds: ["1", "2"] }),
  item("b", { kind: "portret", date: year(1890, 1899), personIds: ["2"] }),
  item("c", { kind: "inne", mimeType: "application/pdf", place: "Łódź" }),
];
const names: Record<string, string> = { "1": "Jan Żółkiewski", "2": "Anna Łęcka" };
const run = (f: Partial<GalleryFilter>) => filterGallery(items, { kind: null, personId: null, from: null, to: null, query: "", ...f }, (id) => names[id]!).map((m) => m.id);

describe("galeria: filtry", () => {
  it("rodzaj (PDF = dokument), osoba", () => {
    expect(galleryKind(items[2]!)).toBe("dokument");
    expect(run({ kind: "dokument" })).toEqual(["c"]);
    expect(run({ personId: "2" })).toEqual(["a", "b"]);
  });
  it("lata: przedział daty zachodzi na zakres, bez daty wypada", () => {
    expect(run({ from: 1895 })).toEqual(["a", "b"]);
    expect(run({ to: 1889 })).toEqual([]);
    expect(run({ from: 1900, to: 1930 })).toEqual(["a"]);
  });
  it("szukanie bez polskich znaków: podpis, miejsce, osoby", () => {
    expect(run({ query: "slub brzeznie" })).toEqual(["a"]);
    expect(run({ query: "lodz" })).toEqual(["c"]);
    expect(run({ query: "zolkiewski" })).toEqual(["a"]);
    // Każde słowo może być gdzie indziej: jedno w miejscu, drugie w przepisanej treści.
    const inText = (t: string, id: string) => t === "chrztu" && id === "c";
    expect(filterGallery(items, { kind: null, personId: null, from: null, to: null, query: "Łódź chrztu" }, (id) => names[id]!, inText).map((m) => m.id)).toEqual(["c"]);
  });
  it("proporcje kafelka", () => {
    expect(tileRatio({ width: 400, height: 200 })).toBe(2);
    expect(tileRatio({ width: 4000, height: 200 })).toBe(2.4);
    expect(tileRatio({ width: null, height: null })).toBe(0.71);
  });
});
