import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { runImport } from "@/lib/import";
import { readImportRequest } from "./shared";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/import — import pliku jako jedna paczka zmian (cofnięcie: POST /api/zmiany/cofnij z `batchId`).
 * Przy błędach zwraca 400 z podglądem (`preview.errors`).
 */
export async function POST(req: Request) {
  const r = await readImportRequest(req);
  if ("response" in r) return r.response;
  const result = await runImport(db(), r.ctx, r.file, r.overrides);
  if (!result.ok) {
    return NextResponse.json({ error: result.preview.errors[0] ?? "Import się nie udał.", preview: result.preview }, { status: 400 });
  }
  return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
}
