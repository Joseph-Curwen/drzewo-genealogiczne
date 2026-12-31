import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { jsonError } from "@/lib/auth/api";
import { logSecurity } from "@/lib/auth/security-log";
import { runSync } from "@/lib/sync";
import { readSyncBody, requireSync } from "@/lib/sync/api";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** POST /api/wysylanie/zapisz — zapisuje to, co pokazało `sprawdz` (`odcisk`), jako jedną paczkę zmian. */
export async function POST(req: Request) {
  const auth = await requireSync(req, { write: true });
  if ("response" in auth) return auth.response;
  const body = await readSyncBody(req);
  if ("response" in body) return body.response;
  if (!body.odcisk) return jsonError(400, "Najpierw sprawdź folder.");
  const res = await runSync(auth.database, body.input, body.decisions, body.odcisk);
  await logSecurity(auth.database, { type: "wysylanie", role: "editor", details: { ok: res.ok, zmian: res.report.zmian } });
  if (res.ok) revalidatePath("/", "layout");
  return NextResponse.json(res, { status: res.ok ? 200 : 409, headers: { "Cache-Control": "no-store" } });
}
