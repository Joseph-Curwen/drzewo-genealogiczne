import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, requireApi } from "@/lib/auth/api";
import { logSecurity } from "@/lib/auth/security-log";
import { requestMeta } from "@/lib/auth/session";
import { sessionTag } from "@/lib/backup";
import { db } from "@/lib/db";
import { REPORT_MAX, REPORT_MIN, REPORT_NAME_MAX, sendReport } from "@/lib/reports";

export const dynamic = "force-dynamic";
export const maxDuration = 40;

const bodySchema = z.object({
  personId: z.uuid(),
  text: z.string().trim().min(REPORT_MIN).max(REPORT_MAX),
  name: z.string().trim().max(REPORT_NAME_MAX).optional(),
});

/**
 * POST /api/zgloszenia — „Zgłoś błąd lub uzupełnienie” z karty osoby: e-mail do administratora (każda zalogowana rola).
 * Niczego nie zapisuje w drzewie; w dzienniku bezpieczeństwa zostaje wpis bez treści zgłoszenia.
 */
export async function POST(req: Request) {
  const auth = await requireApi(req, "viewer", { write: true });
  if ("response" in auth) return auth.response;
  const body = bodySchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return jsonError(400, `Napisz, co trzeba poprawić (od ${REPORT_MIN} do ${REPORT_MAX} znaków).`);
  const { session } = auth;
  const database = db();
  const result = await sendReport(database, {
    sessionId: session.id,
    role: session.role,
    personId: body.data.personId,
    text: body.data.text,
    reporter: body.data.name || session.editorName || null,
    // Sprawdzony wyżej (requireApi): równy adresowi strony, także za pośrednikiem Vercel.
    origin: req.headers.get("origin")!,
  });
  if (result.ok || (result.code !== "cooldown" && result.code !== "limit" && result.code !== "osoba")) {
    await logSecurity(database, {
      type: "zgloszenie",
      role: session.role,
      ...(await requestMeta()),
      details: result.ok ? { ok: true, osoba: body.data.personId, wiadomosc: result.id, sesja: sessionTag(session.id) } : { ok: false, kod: result.code },
    });
  }
  if (!result.ok) return jsonError(result.status, result.error);
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
