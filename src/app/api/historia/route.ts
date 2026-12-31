import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, requireApi } from "@/lib/auth/api";
import { listHistory } from "@/lib/changes/history";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  osoba: z.uuid().optional(),
  edytujacy: z.string().min(1).max(80).optional(),
  przed: z.coerce.number().int().positive().optional(),
});

/** GET /api/historia — lista zmian (edycja i administrator; podgląd nie widzi historii — decyzja właściciela). */
export async function GET(req: Request) {
  const auth = await requireApi(req, "editor");
  if ("response" in auth) return auth.response;
  const params = Object.fromEntries(new URL(req.url).searchParams);
  const q = querySchema.safeParse(params);
  if (!q.success) return jsonError(400, "Nieprawidłowy filtr.");
  const result = await listHistory(db(), { personId: q.data.osoba, editor: q.data.edytujacy, beforeId: q.data.przed });
  return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
}
