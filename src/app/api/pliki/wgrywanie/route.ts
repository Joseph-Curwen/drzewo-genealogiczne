import { NextResponse } from "next/server";
import { jsonError, requireApi } from "@/lib/auth/api";
import { db } from "@/lib/db";
import { prepareSchema, prepareUploads } from "@/lib/media/finalize";
import { isReadOnly } from "@/lib/settings";
import { getStorage } from "@/lib/storage";

export const dynamic = "force-dynamic";

/**
 * POST /api/pliki/wgrywanie — adresy, pod które przeglądarka wysyła pliki (edycja i wyżej).
 * Identyfikator i ścieżkę nadaje serwer; adres pozwala zapisać tylko ten jeden plik.
 */
export async function POST(req: Request) {
  const auth = await requireApi(req, "editor", { write: true });
  if ("response" in auth) return auth.response;
  // Tryb tylko do odczytu: bez tego plik trafiłby do magazynu, a dopiero zapis opisu zostałby odrzucony.
  if (auth.session.role !== "admin" && (await isReadOnly(db()))) {
    return jsonError(403, "Strona jest w trybie tylko do odczytu. Edycja jest chwilowo wyłączona.");
  }
  const store = getStorage();
  if (!store) return jsonError(503, "Magazyn plików nie jest jeszcze skonfigurowany. Poproś administratora o dokończenie konfiguracji.");
  const body = prepareSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return jsonError(400, "Nieprawidłowy format żądania.");
  const uploads = await prepareUploads(store, body.data);
  return NextResponse.json({ uploads }, { headers: { "Cache-Control": "no-store" } });
}
