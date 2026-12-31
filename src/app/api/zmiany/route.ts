import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, requireApi } from "@/lib/auth/api";
import { applyChange, ChangeError, changeSchema } from "@/lib/changes";
import { db } from "@/lib/db";
import { batchPersonIds } from "@/lib/persons/edit-data";
import { loadTree } from "@/lib/tree/queries";
import { checkWarnings } from "@/lib/warnings";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  changes: z.array(changeSchema).min(1).max(500),
  /** Opis do historii: „czasownik|reszta”, np. „dodac|dziecko: Jan Kowalski” (`src/lib/changes/describe.ts`). */
  label: z.string().max(200).optional(),
});

/**
 * POST /api/zmiany — zapis paczki zmian przez applyChange() (edycja i wyżej).
 * Odpowiedź zawiera ostrzeżenia nieblokujące (np. śmierć przed urodzeniem) dla osób, których dotyczy zmiana.
 */
export async function POST(req: Request) {
  const auth = await requireApi(req, "editor", { write: true });
  if ("response" in auth) return auth.response;
  const body = bodySchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return jsonError(400, "Nieprawidłowy format żądania.");
  const { session } = auth;
  try {
    const database = db();
    const result = await applyChange(
      database,
      { role: session.role, editorName: session.editorName, sessionId: session.id },
      body.data.changes,
      { label: body.data.label },
    );
    const touched = await batchPersonIds(database, result.batchId);
    const warnings = touched.length ? checkWarnings(await loadTree(database), touched) : [];
    return NextResponse.json({ ...result, warnings }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof ChangeError) return jsonError(e.status, e.message);
    throw e;
  }
}
