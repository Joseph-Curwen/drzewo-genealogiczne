import { NextResponse } from "next/server";
import { requireApi } from "@/lib/auth/api";
import { db } from "@/lib/db";
import { searchTexts } from "@/lib/media/queries";

export const dynamic = "force-dynamic";

/** GET /api/pliki/szukaj?q= — w których przepisanych dokumentach występują podane słowa (dla galerii). */
export async function GET(req: Request) {
  const auth = await requireApi(req, "viewer");
  if ("response" in auth) return auth.response;
  const q = (new URL(req.url).searchParams.get("q") ?? "").slice(0, 200);
  return NextResponse.json(await searchTexts(db(), q), { headers: { "Cache-Control": "no-store" } });
}
