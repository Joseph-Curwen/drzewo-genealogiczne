import { NextResponse } from "next/server";
import { requireApi } from "@/lib/auth/api";
import { db } from "@/lib/db";
import { listPersons } from "@/lib/persons/queries";

export const dynamic = "force-dynamic";

/** GET /api/osoby?q=… — lista osób (podgląd i wyżej). */
export async function GET(req: Request) {
  const auth = await requireApi(req, "viewer");
  if ("response" in auth) return auth.response;
  const q = new URL(req.url).searchParams.get("q")?.slice(0, 100) ?? "";
  const persons = await listPersons(db(), q);
  return NextResponse.json({ persons }, { headers: { "Cache-Control": "no-store" } });
}
