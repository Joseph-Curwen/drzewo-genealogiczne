import { formatPl } from "@/lib/dates";
import { isDocument, type MediaItem, type MediaKind } from "@/lib/media/model";
import { normalizeSearch, searchTerms } from "@/lib/search/normalize";

/** Plik w galerii rodzinnej: jak w karcie osoby + wszystkie osoby, których dotyczy (oznaczone, ze zdarzeń i dowodów). */
export type GalleryItem = MediaItem & { personIds: string[] };

export const GALLERY_KINDS = ["rodzinne", "portret", "nagrobek", "dokument", "inne"] as const satisfies readonly MediaKind[];
export const GALLERY_KIND_LABEL: Record<MediaKind, string> = {
  rodzinne: "Zdjęcia rodzinne",
  portret: "Portrety",
  nagrobek: "Nagrobki",
  dokument: "Dokumenty",
  inne: "Inne",
};

/** PDF zawsze jest dokumentem — tak samo jak na karcie osoby. */
export const galleryKind = (m: Pick<MediaItem, "kind" | "mimeType">): MediaKind => (isDocument(m) ? "dokument" : m.kind);

/** „rodzina” — pliki przypisane do osób, „archiwum” — materiały bez wskazanej osoby (np. przejrzane księgi), null — wszystko. */
export type GalleryScope = "rodzina" | "archiwum" | null;

export type GalleryFilter = { scope?: GalleryScope; kind: MediaKind | null; personId: string | null; from: number | null; to: number | null; query: string };

/** Filtry galerii (bez rodzaju → `kind: null`). `inText` — trafienia w przepisanej treści (szuka serwer). Pliki bez daty wypadają, gdy ustawiono lata. */
export function filterGallery(items: GalleryItem[], f: GalleryFilter, name: (id: string) => string, inText: (term: string, id: string) => boolean = () => false): GalleryItem[] {
  const terms = searchTerms(f.query);
  return items.filter((m) => {
    if (f.scope && (f.scope === "archiwum") !== (m.personIds.length === 0)) return false;
    if (f.kind && galleryKind(m) !== f.kind) return false;
    if (f.personId && !m.personIds.includes(f.personId)) return false;
    if (f.from !== null || f.to !== null) {
      if (!m.date) return false;
      const end = m.date.qualifier === "miedzy" && m.date.year2 ? m.date.year2 : m.date.year;
      if ((f.from !== null && end < f.from) || (f.to !== null && m.date.year > f.to)) return false;
    }
    if (!terms.length) return true;
    const text = normalizeSearch([m.caption, m.place, m.source, formatPl(m.date), ...m.personIds.map(name)].filter(Boolean).join(" "));
    return terms.every((t) => text.includes(t) || inText(t, m.id));
  });
}

/** Proporcje kafelka (szerokość / wysokość); skrajnie wąskie i szerokie pliki przycinane, nieznane i PDF jak kartka A4. */
export function tileRatio(m: Pick<MediaItem, "width" | "height">): number {
  if (!m.width || !m.height) return 0.71;
  return Math.min(2.4, Math.max(0.6, m.width / m.height));
}
