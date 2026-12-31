import type { FuzzyDate } from "@/lib/dates";

/** Prostokąt w ułamkach 0–1 obrazu (twarz na zdjęciu, przycięcie zdjęcia profilowego). */
export type Rect = { x: number; y: number; w: number; h: number };

export type MediaKind = "portret" | "nagrobek" | "dokument" | "rodzinne" | "inne";

export type MediaTag = { id: string; personId: string; name: string; /** Samo imię — podpis twarzy na małym ekranie. */ shortName: string; face: Rect | null };

/** Nazwany fragment skanu — stuknięcie w nazwę przybliża to miejsce. */
export type MediaRegion = { id: string; label: string; rect: Rect; position: number };

/** Plik w karcie osoby (galeria, dokumenty, grób, dowody). */
export type MediaItem = {
  id: string;
  kind: MediaKind;
  mimeType: string;
  caption: string | null;
  date: FuzzyDate | null;
  /** Surowe pola daty — do formularza edycji. */
  dateRow: {
    dateQualifier: FuzzyDate["qualifier"] | null;
    dateYear: number | null;
    dateMonth: number | null;
    dateDay: number | null;
    date2Year: number | null;
    date2Month: number | null;
    date2Day: number | null;
  };
  /** Skąd pochodzi plik (archiwum, sygnatura) i jego adres w internecie. */
  source: string | null;
  sourceUrl: string | null;
  placeId: string | null;
  place: string | null;
  eventId: string | null;
  width: number | null;
  height: number | null;
  pageCount: number | null;
  hasThumb: boolean;
  /** Jest przepisana treść albo tłumaczenie (sam tekst: `GET /api/pliki/<id>/tresc`). */
  hasText: boolean;
  tags: MediaTag[];
  regions: MediaRegion[];
};

/** Treść dokumentu w języku oryginału i po polsku. */
export type MediaText = { transcription: string | null; translation: string | null };
/** Wynik szukania w treści dokumentów: słowo → id plików, id pliku → urywek. */
export type TextSearch = { terms: string[]; hits: Record<string, string[]>; fragments: Record<string, string> };

/** Zdjęcie profilowe na karcie: miniatura + przycięcie. */
export type ProfilePhoto = { mediaId: string; crop: Rect | null };

export const thumbUrl = (id: string) => `/api/pliki/${id}/miniatura`;
export const fileUrl = (id: string, page?: number | null) => `/api/pliki/${id}/plik${page ? `#page=${page}` : ""}`;

export const isPdfItem = (m: Pick<MediaItem, "mimeType">) => m.mimeType === "application/pdf";
/** Dokumenty (akty, skany, PDF) — zakładka „Dokumenty” (z linkami); reszta to „Zdjęcia”. */
export const isDocument = (m: Pick<MediaItem, "mimeType" | "kind">) => isPdfItem(m) || m.kind === "dokument";

/**
 * Styl tła dla przyciętego kwadratu (zdjęcie profilowe) z miniatury. Brak przycięcia → środek obrazu
 * (`background-size: cover`).
 */
export function cropStyle(mediaId: string, crop: Rect | null): Record<string, string> {
  const image = `url("${thumbUrl(mediaId)}")`;
  if (!crop) return { backgroundImage: image, backgroundSize: "cover", backgroundPosition: "center" };
  const pos = (start: number, size: number) => (size >= 0.999 ? 50 : (start / (1 - size)) * 100);
  return {
    backgroundImage: image,
    backgroundSize: `${(100 / crop.w).toFixed(3)}% ${(100 / crop.h).toFixed(3)}%`,
    backgroundPosition: `${pos(crop.x, crop.w).toFixed(3)}% ${pos(crop.y, crop.h).toFixed(3)}%`,
  };
}
