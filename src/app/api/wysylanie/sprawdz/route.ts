import { NextResponse } from "next/server";
import { checkSync } from "@/lib/sync";
import { readSyncBody, requireSync } from "@/lib/sync/api";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** POST /api/wysylanie/sprawdz — porównuje folder ze stroną; niczego nie zapisuje. */
export async function POST(req: Request) {
  const auth = await requireSync(req);
  if ("response" in auth) return auth.response;
  const body = await readSyncBody(req);
  if ("response" in body) return body.response;
  return NextResponse.json(await checkSync(auth.database, body.input, body.decisions), { headers: { "Cache-Control": "no-store" } });
}
