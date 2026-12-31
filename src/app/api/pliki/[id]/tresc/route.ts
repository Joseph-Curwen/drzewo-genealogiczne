import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, requireApi } from "@/lib/auth/api";
import { db } from "@/lib/db";
import { loadText } from "@/lib/media/queries";

export const dynamic = "force-dynamic";

/** GET /api/pliki/:id/tresc — przepisana treść dokumentu i tłumaczenie (osobno, żeby galeria i karta nie wczytywały wszystkich naraz). */
export async function GET(req: Request, { params }: RouteContext<"/api/pliki/[id]/tresc">) {
  const auth = await requireApi(req, "viewer");
  if ("response" in auth) return auth.response;
  const { id } = await params;
  const text = z.uuid().safeParse(id).success ? await loadText(db(), id) : null;
  if (!text) return jsonError(404, "Nie ma takiego pliku (mógł zostać usunięty).");
  return NextResponse.json(text, { headers: { "Cache-Control": "no-store" } });
}
