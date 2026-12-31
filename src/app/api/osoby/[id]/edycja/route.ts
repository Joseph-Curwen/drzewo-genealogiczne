import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, requireApi } from "@/lib/auth/api";
import { db } from "@/lib/db";
import { getPersonEditData } from "@/lib/persons/edit-data";

export const dynamic = "force-dynamic";

/** GET /api/osoby/:id/edycja — dane osoby do formularzy edycji (edycja i wyżej). */
export async function GET(req: Request, { params }: RouteContext<"/api/osoby/[id]/edycja">) {
  const auth = await requireApi(req, "editor");
  if ("response" in auth) return auth.response;
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return jsonError(404, "Nie ma takiej osoby.");
  const data = await getPersonEditData(db(), id);
  if (!data) return jsonError(404, "Nie ma takiej osoby.");
  return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
}
