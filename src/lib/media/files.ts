/*
  Reguły plików wspólne dla przeglądarki i serwera (E4): dozwolone typy, limity, rozpoznawanie typu po
  pierwszych bajtach („magic bytes”) — rozszerzenie i nagłówek Content-Type nie są wiarygodne.
*/

/** Typy, które użytkownik może wybrać. HEIC nie jest obsługiwany (decyzja właściciela 8.11.2026). */
export const ACCEPT_INPUT = "image/jpeg,image/png,image/webp,application/pdf,.jpg,.jpeg,.png,.webp,.pdf";

/** Typy zapisywane w magazynie: zdjęcia po kompresji w przeglądarce (WebP, a w starszym Safari JPEG) i PDF bez zmian. */
export const STORED_MIME = ["image/webp", "image/jpeg", "application/pdf"] as const;
export type StoredMime = (typeof STORED_MIME)[number];
export const THUMB_MIME = ["image/webp", "image/jpeg"] as const;
export type ThumbMime = (typeof THUMB_MIME)[number];

export const EXT: Record<StoredMime, string> = { "image/webp": "webp", "image/jpeg": "jpg", "application/pdf": "pdf" };

const MB = 1024 * 1024;
export const LIMITS = {
  /** Zdjęcie przed kompresją (z aparatu, skanera). */
  imageInputBytes: 30 * MB,
  /** PDF — zapisywany bez zmian (limit jednego pliku w darmowym Supabase: 50 MB). */
  pdfBytes: 45 * MB,
  /** Zdjęcie po kompresji (WebP/JPEG) — z zapasem; dokument 4000 px w wysokiej jakości to zwykle 2–5 MB. */
  storedImageBytes: 15 * MB,
  thumbBytes: 2 * MB,
  filesAtOnce: 20,
  /** Dłuższy bok: zdjęcia / dokumenty (akty, skany — czytelne po powiększeniu) / miniatura. */
  photoSide: 2560,
  documentSide: 4000,
  thumbSide: 400,
} as const;

export type Sniffed = StoredMime | "image/png" | "image/heic" | null;

/** Typ pliku z pierwszych bajtów (wystarczy 16). */
export function sniff(head: Uint8Array): Sniffed {
  const at = (i: number, s: string) => [...s].every((ch, k) => head[i + k] === ch.charCodeAt(0));
  if (head.length >= 5 && at(0, "%PDF-")) return "application/pdf";
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "image/jpeg";
  if (head.length >= 12 && at(0, "RIFF") && at(8, "WEBP")) return "image/webp";
  if (head.length >= 8 && head[0] === 0x89 && at(1, "PNG")) return "image/png";
  if (head.length >= 12 && at(4, "ftyp") && ["heic", "heix", "hevc", "heim", "heis", "mif1", "msf1"].some((b) => at(8, b))) return "image/heic";
  return null;
}

/** Ścieżki w magazynie wynikają wyłącznie z identyfikatora — klient nie wybiera, gdzie zapisuje. */
export function mediaPaths(mediaId: string, mime: StoredMime, thumbMime: ThumbMime | null) {
  return {
    main: `m/${mediaId}/plik.${EXT[mime]}`,
    thumb: thumbMime ? `m/${mediaId}/miniatura.${EXT[thumbMime]}` : null,
  };
}

export function isPdf(mime: string): boolean {
  return mime === "application/pdf";
}

export function formatBytes(n: number): string {
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
}
