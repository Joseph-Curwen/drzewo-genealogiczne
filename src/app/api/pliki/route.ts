import { NextResponse } from "next/server";
import { jsonError, requireApi } from "@/lib/auth/api";
import { ChangeError } from "@/lib/changes";
import { db } from "@/lib/db";
import { finalizeSchema, finalizeUploads } from "@/lib/media/finalize";
import { getStorage } from "@/lib/storage";

export const dynamic = "force-dynamic";

/**
 * POST /api/pliki — zapis wgranych plików razem z paczką zmian (opis, osoby na zdjęciu, dowody…).
 * Serwer sprawdza pliki w magazynie przed zapisem (`finalizeUploads`).
 */
export async function POST(req: Request) {
  const auth = await requireApi(req, "editor", { write: true });
  if ("response" in auth) return auth.response;
  const store = getStorage();
  if (!store) return jsonError(503, "Magazyn plików nie jest jeszcze skonfigurowany.");
  const body = finalizeSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return jsonError(400, "Nieprawidłowy format żądania.");
  const { session } = auth;
  try {
    const result = await finalizeUploads(db(), store, { role: session.role, editorName: session.editorName, sessionId: session.id }, body.data);
    return NextResponse.json({ ...result, warnings: [] }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof ChangeError) return jsonError(e.status, e.message);
    throw e;
  }
}
