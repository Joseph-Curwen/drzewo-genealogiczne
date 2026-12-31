import { NextResponse } from "next/server";
import { requireApi } from "@/lib/auth/api";
import { db } from "@/lib/db";
import { searchEverything } from "@/lib/search/everything";

export const dynamic = "force-dynamic";

/** GET /api/szukaj?q= — miejsca, dokumenty i zdjęcia, ciekawostki i opowieści pasujące do zapytania (osoby szuka przeglądarka). */
export async function GET(req: Request) {
  const auth = await requireApi(req, "viewer");
  if ("response" in auth) return auth.response;
  const q = (new URL(req.url).searchParams.get("q") ?? "").slice(0, 200);
  return NextResponse.json({ groups: await searchEverything(db(), q) }, { headers: { "Cache-Control": "no-store" } });
}
