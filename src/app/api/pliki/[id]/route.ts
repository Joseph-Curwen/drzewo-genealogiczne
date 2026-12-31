import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, requireApi } from "@/lib/auth/api";
import { db } from "@/lib/db";
import { loadMediaByIds } from "@/lib/media/queries";

export const dynamic = "force-dynamic";

/** GET /api/pliki/:id — opis jednego pliku (odnośnik ze źródła otwiera go w nakładce). */
export async function GET(req: Request, { params }: RouteContext<"/api/pliki/[id]">) {
  const auth = await requireApi(req, "viewer");
  if ("response" in auth) return auth.response;
  const { id } = await params;
  const [item] = z.uuid().safeParse(id).success ? await loadMediaByIds(db(), [id]) : [];
  if (!item) return jsonError(404, "Nie ma takiego pliku (mógł zostać usunięty).");
  return NextResponse.json(item, { headers: { "Cache-Control": "no-store" } });
}
