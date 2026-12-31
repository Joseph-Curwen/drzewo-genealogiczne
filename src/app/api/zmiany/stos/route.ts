import { NextResponse } from "next/server";
import { requireApi } from "@/lib/auth/api";
import { sessionStack } from "@/lib/changes/history";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

/** GET /api/zmiany/stos — co da się cofnąć / ponowić w tej sesji (działa także po odświeżeniu strony). */
export async function GET(req: Request) {
  const auth = await requireApi(req, "editor");
  if ("response" in auth) return auth.response;
  const stack = await sessionStack(db(), auth.session.id);
  return NextResponse.json(stack, { headers: { "Cache-Control": "no-store" } });
}
