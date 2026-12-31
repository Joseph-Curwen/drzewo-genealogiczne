import { inArray } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/lib/db";
import { media } from "@/lib/db/schema";
import { applyChange, ChangeError, changeSchema, type ApplyResult, type ChangeContext } from "@/lib/changes";
import type { FileStorage } from "@/lib/storage";
import { isPdf, LIMITS, mediaPaths, sniff, STORED_MIME, THUMB_MIME } from "./files";

/*
  Zapis wgranych plików (E4). Przeglądarka:
    1) prosi o adresy wgrywania (`prepareUpload`) — serwer nadaje id i ścieżki,
    2) wysyła pliki prosto do magazynu,
    3) wysyła paczkę zmian z `create media` (pola opisowe) + np. oznaczenia osób, dowody — `finalizeUploads`.
  Serwer sprawdza każdy plik w magazynie (istnieje, rozmiar, typ po pierwszych bajtach), dopiero wtedy
  dopisuje pola techniczne i zapisuje całość jedną paczką przez applyChange() (cofanie jak każda zmiana).
*/

export const prepareSchema = z.object({
  files: z
    .array(
      z.object({
        mime: z.enum(STORED_MIME),
        thumbMime: z.enum(THUMB_MIME).nullable(),
      }),
    )
    .min(1)
    .max(LIMITS.filesAtOnce),
});

export type PreparedUpload = {
  mediaId: string;
  main: { path: string; url: string };
  thumb: { path: string; url: string } | null;
};

export async function prepareUploads(store: FileStorage, input: z.infer<typeof prepareSchema>): Promise<PreparedUpload[]> {
  return Promise.all(
    input.files.map(async (f) => {
      const mediaId = crypto.randomUUID();
      const p = mediaPaths(mediaId, f.mime, f.thumbMime);
      return {
        mediaId,
        main: { path: p.main, url: await store.createUploadUrl(p.main) },
        thumb: p.thumb ? { path: p.thumb, url: await store.createUploadUrl(p.thumb) } : null,
      };
    }),
  );
}

export const uploadSchema = z.object({
  mediaId: z.uuid(),
  mime: z.enum(STORED_MIME),
  thumbMime: z.enum(THUMB_MIME).nullable(),
  width: z.number().int().min(1).max(20000).nullable(),
  height: z.number().int().min(1).max(20000).nullable(),
  pageCount: z.number().int().min(1).max(100000).nullable(),
});
export type UploadedFile = z.infer<typeof uploadSchema>;

export const finalizeSchema = z.object({
  uploads: z.array(uploadSchema).max(LIMITS.filesAtOnce),
  changes: z.array(changeSchema).min(1).max(500),
  label: z.string().max(200).optional(),
});

async function checkObject(store: FileStorage, path: string, expected: string, maxBytes: number, what: string): Promise<number> {
  const info = await store.inspect(path);
  if (!info) throw new ChangeError(`${what} nie dotarł do magazynu. Spróbuj wgrać go ponownie.`, 400);
  if (info.size > maxBytes) throw new ChangeError(`${what} jest za duży.`, 400);
  if (sniff(info.head) !== expected) {
    throw new ChangeError(isPdf(expected) ? "Plik nie jest prawidłowym dokumentem PDF." : `${what} nie jest prawidłowym zdjęciem.`, 400);
  }
  return info.size;
}

/** Sprawdza wgrane pliki i zapisuje paczkę zmian. Plik, który nie przeszedł sprawdzenia, jest usuwany z magazynu. */
export async function finalizeUploads(
  database: Db,
  store: FileStorage,
  ctx: ChangeContext,
  input: z.infer<typeof finalizeSchema>,
): Promise<ApplyResult> {
  const ids = input.uploads.map((u) => u.mediaId);
  if (new Set(ids).size !== ids.length) throw new ChangeError("Ten sam plik podano dwa razy.", 400);
  for (const c of input.changes) {
    if (c.entity === "media" && c.op === "create" && (!c.id || !ids.includes(c.id))) {
      throw new ChangeError("Plik można dodać tylko przez wgranie.", 400);
    }
  }
  if (ids.length) {
    const existing = await database.select({ id: media.id }).from(media).where(inArray(media.id, ids));
    if (existing.length) throw new ChangeError("Ten plik został już zapisany.", 409);
  }

  const system = new Map<string, Record<string, unknown>>();
  for (const u of input.uploads) {
    const p = mediaPaths(u.mediaId, u.mime, u.thumbMime);
    const pdf = isPdf(u.mime);
    let size: number;
    try {
      size = await checkObject(store, p.main, u.mime, pdf ? LIMITS.pdfBytes : LIMITS.storedImageBytes, pdf ? "Dokument" : "Plik");
      if (p.thumb) await checkObject(store, p.thumb, u.thumbMime!, LIMITS.thumbBytes, "Miniatura");
    } catch (e) {
      await store.remove([p.main, ...(p.thumb ? [p.thumb] : [])]).catch(() => {});
      throw e;
    }
    system.set(u.mediaId, {
      mimeType: u.mime,
      storagePath: p.main,
      thumbPath: p.thumb,
      originalPath: null,
      width: pdf ? null : u.width,
      height: pdf ? null : u.height,
      pageCount: pdf ? u.pageCount : null,
      sizeBytes: size,
      uploadedBy: ctx.editorName,
    });
  }
  return applyChange(database, ctx, input.changes, { label: input.label, system });
}
