import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, requireApi } from "@/lib/auth/api";
import { db } from "@/lib/db";
import { MAX_PLACES } from "@/lib/map/place";
import { loadPlaceFiles } from "@/lib/media/queries";

export const dynamic = "force-dynamic";

const querySchema = z.array(z.uuid()).min(1).max(MAX_PLACES);

/** GET /api/miejsca/pliki?id=a,b — zdjęcia i dokumenty z wybranych miejsc (panel mapy). */
export async function GET(req: Request) {
  const auth = await requireApi(req, "viewer");
  if ("response" in auth) return auth.response;
  const ids = querySchema.safeParse((new URL(req.url).searchParams.get("id") ?? "").split(","));
  if (!ids.success) return jsonError(400, "Nieprawidłowe miejsce.");
  return NextResponse.json({ files: await loadPlaceFiles(db(), ids.data) }, { headers: { "Cache-Control": "no-store" } });
}
