import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { previewImport } from "@/lib/import";
import { readImportRequest } from "../shared";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** POST /api/import/podglad — podgląd importu (próbny zapis wycofywany): liczby, dopasowania, błędy, ostrzeżenia. */
export async function POST(req: Request) {
  const r = await readImportRequest(req);
  if ("response" in r) return r.response;
  const preview = await previewImport(db(), r.ctx, r.file, r.overrides);
  return NextResponse.json(preview, { headers: { "Cache-Control": "no-store" } });
}
