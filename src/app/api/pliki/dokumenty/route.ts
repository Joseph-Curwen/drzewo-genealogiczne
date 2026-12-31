import { NextResponse } from "next/server";
import { requireApi } from "@/lib/auth/api";
import { db } from "@/lib/db";
import { listDocuments } from "@/lib/media/queries";

export const dynamic = "force-dynamic";

/** GET /api/pliki/dokumenty — dokumenty całego drzewa do wyboru jako dowód („wybierz istniejący dokument”). */
export async function GET(req: Request) {
  const auth = await requireApi(req, "editor");
  if ("response" in auth) return auth.response;
  return NextResponse.json({ documents: await listDocuments(db()) }, { headers: { "Cache-Control": "no-store" } });
}
