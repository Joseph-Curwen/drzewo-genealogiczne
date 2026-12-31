import { eq, inArray } from "drizzle-orm";
import sharp from "sharp";
import type { Db } from "@/lib/db";
import { media, syncFiles } from "@/lib/db/schema";
import { isPdf, LIMITS, mediaPaths, sniff, type StoredMime } from "@/lib/media/files";
import type { FileStorage } from "@/lib/storage";

/*
  Pliki z folderu badań. Zdjęcia do 4 MB idą wprost do serwera (limit Vercel 4,5 MB na żądanie); większe i PDF-y pod
  podpisany adres magazynu, a serwer je potem sprawdza. Zdjęcia są zapisywane jak w formularzu: WebP bez danych EXIF,
  najwyżej 4000 px (dokument) albo 2560 px, plus miniatura. PDF bez zmian, bez miniatury.
*/

export class SyncFileError extends Error {}

// Jeden obraz na raz w jednym wątku: duże skany inaczej przekraczają pamięć funkcji na Vercel.
sharp.concurrency(1);

const TOO_BIG = 120_000_000; // pikseli — skan 10 000 × 12 000

export async function processImage(bytes: Uint8Array, document: boolean) {
  const kind = sniff(bytes.slice(0, 32));
  if (kind !== "image/jpeg" && kind !== "image/png" && kind !== "image/webp") {
    throw new SyncFileError(kind === "image/heic" ? "Zdjęcie w formacie HEIC — zapisz jako JPG." : "To nie jest prawidłowe zdjęcie JPG, PNG ani WebP.");
  }
  const side = document ? LIMITS.documentSide : LIMITS.photoSide;
  try {
    // rotate(): obraca według EXIF, a same dane EXIF (GPS, aparat) nie trafiają do wyniku.
    const main = await sharp(bytes, { limitInputPixels: TOO_BIG })
      .rotate()
      .flatten({ background: "#ffffff" })
      .resize({ width: side, height: side, fit: "inside", withoutEnlargement: true })
      .webp({ quality: document ? 90 : 85 })
      .toBuffer({ resolveWithObject: true });
    const thumb = await sharp(main.data).resize({ width: LIMITS.thumbSide, height: LIMITS.thumbSide, fit: "inside", withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
    return { main: main.data, thumb, width: main.info.width, height: main.info.height };
  } catch {
    throw new SyncFileError("Zdjęcia nie da się odczytać (uszkodzone albo za duże).");
  }
}

/** Które z podanych plików są już w magazynie, gotowe do użycia. */
export async function readyFiles(database: Db, ids: string[]): Promise<Map<string, typeof syncFiles.$inferSelect>> {
  if (!ids.length) return new Map();
  const rows = await database.select().from(syncFiles).where(inArray(syncFiles.mediaId, ids));
  return new Map(rows.map((r) => [r.mediaId, r]));
}

/** Pola techniczne nowego pliku (jak po `finalizeUploads`). */
export function systemFields(f: typeof syncFiles.$inferSelect, uploadedBy: string | null) {
  const p = mediaPaths(f.mediaId, f.mime as StoredMime, f.thumbMime as "image/webp" | null);
  return {
    mimeType: f.mime,
    storagePath: p.main,
    thumbPath: p.thumb,
    originalPath: null,
    width: f.width,
    height: f.height,
    pageCount: null,
    sizeBytes: f.sizeBytes,
    uploadedBy,
  };
}

async function assertFree(database: Db, id: string): Promise<void> {
  const [row] = await database.select({ id: media.id }).from(media).where(eq(media.id, id));
  if (row) throw new SyncFileError("Ten plik jest już na stronie.");
}

async function save(database: Db, row: typeof syncFiles.$inferInsert): Promise<void> {
  await database.insert(syncFiles).values(row).onConflictDoUpdate({ target: syncFiles.mediaId, set: { ...row, createdAt: new Date() } });
}

export async function storeImage(database: Db, store: FileStorage, id: string, bytes: Uint8Array, document: boolean): Promise<void> {
  await assertFree(database, id);
  const img = await processImage(bytes, document);
  const p = mediaPaths(id, "image/webp", "image/webp");
  await Promise.all([store.put(p.main, img.main, "image/webp"), store.put(p.thumb!, img.thumb, "image/webp")]);
  await save(database, { mediaId: id, mime: "image/webp", thumbMime: "image/webp", width: img.width, height: img.height, sizeBytes: img.main.byteLength });
}

/** Adres do wysłania dużego pliku wprost do magazynu (PDF albo zdjęcie JPG/WebP ponad 4 MB). */
export async function uploadUrl(database: Db, store: FileStorage, id: string, mime: StoredMime): Promise<string> {
  await assertFree(database, id);
  const p = mediaPaths(id, mime, null).main;
  await store.remove([p]).catch(() => {}); // resztka po przerwanym wysyłaniu blokowałaby adres
  return store.createUploadUrl(p);
}

export async function acceptUpload(database: Db, store: FileStorage, id: string, mime: StoredMime, document: boolean): Promise<void> {
  await assertFree(database, id);
  const p = mediaPaths(id, mime, null).main;
  const info = await store.inspect(p);
  if (!info) throw new SyncFileError("Plik nie dotarł do magazynu — wyślij ponownie.");
  const max = isPdf(mime) ? LIMITS.pdfBytes : LIMITS.imageInputBytes;
  if (info.size > max || sniff(info.head) !== mime) {
    await store.remove([p]).catch(() => {});
    throw new SyncFileError(info.size > max ? "Plik jest za duży." : "Zawartość pliku nie zgadza się z jego rodzajem.");
  }
  if (isPdf(mime)) {
    await save(database, { mediaId: id, mime, thumbMime: null, width: null, height: null, sizeBytes: info.size });
    return;
  }
  const bytes = await store.read(p);
  if (!bytes) throw new SyncFileError("Plik nie dotarł do magazynu — wyślij ponownie.");
  await storeImage(database, store, id, bytes, document);
  if (p !== mediaPaths(id, "image/webp", null).main) await store.remove([p]);
}
