import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, requireApi } from "@/lib/auth/api";
import { db } from "@/lib/db";
import { getPersonDetails } from "@/lib/persons/details";

export const dynamic = "force-dynamic";

/** GET /api/osoby/:id — szczegóły osoby do karty (podgląd i wyżej). */
export async function GET(req: Request, { params }: RouteContext<"/api/osoby/[id]">) {
  const auth = await requireApi(req, "viewer");
  if ("response" in auth) return auth.response;
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return jsonError(404, "Nie ma takiej osoby.");
  const person = await getPersonDetails(db(), id);
  if (!person) return jsonError(404, "Nie ma takiej osoby.");
  return NextResponse.json({ person }, { headers: { "Cache-Control": "no-store" } });
}
