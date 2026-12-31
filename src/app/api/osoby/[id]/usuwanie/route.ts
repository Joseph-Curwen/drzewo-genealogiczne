import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, requireApi } from "@/lib/auth/api";
import { applyChange, ChangeError } from "@/lib/changes";
import { makeLabel } from "@/lib/changes/describe";
import { db } from "@/lib/db";
import { planPersonDelete } from "@/lib/persons/edit-data";

export const dynamic = "force-dynamic";

/** GET /api/osoby/:id/usuwanie — co zniknie razem z osobą (do potwierdzenia). */
export async function GET(req: Request, { params }: RouteContext<"/api/osoby/[id]/usuwanie">) {
  const auth = await requireApi(req, "editor");
  if ("response" in auth) return auth.response;
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return jsonError(404, "Nie ma takiej osoby.");
  const plan = await planPersonDelete(db(), id);
  if (!plan) return jsonError(404, "Nie ma takiej osoby.");
  return NextResponse.json({ name: plan.name, summary: plan.summary }, { headers: { "Cache-Control": "no-store" } });
}

/** POST /api/osoby/:id/usuwanie — miękkie usunięcie osoby z powiązaniami (jedna paczka, można cofnąć). */
export async function POST(req: Request, { params }: RouteContext<"/api/osoby/[id]/usuwanie">) {
  const auth = await requireApi(req, "editor", { write: true });
  if ("response" in auth) return auth.response;
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return jsonError(404, "Nie ma takiej osoby.");
  const database = db();
  const plan = await planPersonDelete(database, id);
  if (!plan) return jsonError(404, "Nie ma takiej osoby.");
  const { session } = auth;
  try {
    const result = await applyChange(
      database,
      { role: session.role, editorName: session.editorName, sessionId: session.id },
      plan.changes,
      { label: makeLabel("usunac", `osobę: ${plan.name}`) },
    );
    return NextResponse.json({ ...result, warnings: [] }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof ChangeError) return jsonError(e.status, e.message);
    throw e;
  }
}
