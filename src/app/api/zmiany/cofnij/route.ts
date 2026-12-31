import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, requireApi } from "@/lib/auth/api";
import { ChangeError, undoBatch } from "@/lib/changes";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ batchId: z.uuid(), force: z.boolean().optional() });

/**
 * POST /api/zmiany/cofnij — cofa paczkę zmian. Ponowienie = cofnięcie paczki cofającej (zwracane `batchId`).
 * 409 z listą `conflicts`, gdy obiekt zmienił się później (ponów z `force: true`, żeby mimo to cofnąć).
 */
export async function POST(req: Request) {
  const auth = await requireApi(req, "editor", { write: true });
  if ("response" in auth) return auth.response;
  const body = bodySchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return jsonError(400, "Nieprawidłowy format żądania.");
  const { session } = auth;
  try {
    const result = await undoBatch(
      db(),
      { role: session.role, editorName: session.editorName, sessionId: session.id },
      body.data.batchId,
      { force: body.data.force },
    );
    if (!result.ok) {
      return jsonError(409, "Te dane zmieniły się później. Cofnięcie nadpisze nowsze zmiany.", { conflicts: result.conflicts });
    }
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof ChangeError) return jsonError(e.status, e.message);
    throw e;
  }
}
