import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError } from "@/lib/auth/api";
import { STORED_MIME } from "@/lib/media/files";
import { getStorage } from "@/lib/storage";
import { requireSync } from "@/lib/sync/api";
import { acceptUpload, SyncFileError, uploadUrl } from "@/lib/sync/files";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const schema = z.object({ id: z.uuid(), mime: z.enum(STORED_MIME), rodzaj: z.enum(["dokument", "zdjecie"]), gotowe: z.boolean().default(false) });

/** POST /api/wysylanie/adres — duży plik: najpierw adres do wysłania wprost do magazynu, potem (`gotowe`) sprawdzenie. */
export async function POST(req: Request) {
  const auth = await requireSync(req, { write: true });
  if ("response" in auth) return auth.response;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return jsonError(400, "Nieprawidłowe dane pliku.");
  const store = getStorage();
  if (!store) return jsonError(503, "Magazyn plików nie jest skonfigurowany.");
  const { id, mime, rodzaj, gotowe } = parsed.data;
  try {
    if (!gotowe) return NextResponse.json({ url: await uploadUrl(auth.database, store, id, mime) });
    await acceptUpload(auth.database, store, id, mime, rodzaj === "dokument");
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof SyncFileError) return jsonError(400, e.message);
    throw e;
  }
}
