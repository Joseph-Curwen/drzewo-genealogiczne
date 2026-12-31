import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, requireApi } from "@/lib/auth/api";
import { ChangeError, restoreToTime } from "@/lib/changes";
import { makeLabel } from "@/lib/changes/describe";
import { db } from "@/lib/db";
import { formatDateTimePl } from "@/lib/persons/format";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ at: z.iso.datetime({ offset: true }) });

/** POST /api/zmiany/przywroc — „Przywróć stan z dnia…” (jedna nowa paczka, którą można cofnąć). */
export async function POST(req: Request) {
  const auth = await requireApi(req, "editor", { write: true });
  if ("response" in auth) return auth.response;
  const body = bodySchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return jsonError(400, "Podaj prawidłową datę i godzinę.");
  const at = new Date(body.data.at);
  if (at.getTime() > Date.now()) return jsonError(400, "Data nie może być z przyszłości.");
  const { session } = auth;
  try {
    const result = await restoreToTime(
      db(),
      { role: session.role, editorName: session.editorName, sessionId: session.id },
      at,
      makeLabel("przywrocic", `stan z dnia ${formatDateTimePl(at)}`),
    );
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof ChangeError) return jsonError(e.status, e.message);
    throw e;
  }
}
