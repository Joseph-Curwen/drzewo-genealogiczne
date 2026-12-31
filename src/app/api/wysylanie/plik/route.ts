import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError } from "@/lib/auth/api";
import { getStorage } from "@/lib/storage";
import { requireSync } from "@/lib/sync/api";
import { storeImage, SyncFileError } from "@/lib/sync/files";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** PUT /api/wysylanie/plik?id=…&rodzaj=dokument|zdjecie — jedno zdjęcie (do 4 MB) w treści żądania. */
export async function PUT(req: Request) {
  const auth = await requireSync(req, { write: true });
  if ("response" in auth) return auth.response;
  const q = new URL(req.url).searchParams;
  const id = z.uuid().safeParse(q.get("id"));
  if (!id.success) return jsonError(400, "Nieprawidłowy identyfikator pliku.");
  const store = getStorage();
  if (!store) return jsonError(503, "Magazyn plików nie jest skonfigurowany.");
  try {
    await storeImage(auth.database, store, id.data, new Uint8Array(await req.arrayBuffer()), q.get("rodzaj") === "dokument");
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof SyncFileError) return jsonError(400, e.message);
    throw e;
  }
}
