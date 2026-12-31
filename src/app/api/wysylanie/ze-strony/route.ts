import { gzipSync } from "node:zlib";
import { requireSync } from "@/lib/sync/api";
import { logSecurity } from "@/lib/auth/security-log";
import { siteCopy } from "@/lib/sync/copy";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** GET /api/wysylanie/ze-strony — kopia drzewa (JSON + GEDCOM), lista zmian rodziny i jej własnych plików. */
export async function GET(req: Request) {
  const auth = await requireSync(req);
  if ("response" in auth) return auth.response;
  const copy = await siteCopy(auth.database);
  await logSecurity(auth.database, { type: "eksport", role: "editor", details: { format: "ze-strony" } });
  return new Response(new Uint8Array(gzipSync(JSON.stringify(copy))), { headers: { "Content-Type": "application/gzip", "Cache-Control": "no-store" } });
}
