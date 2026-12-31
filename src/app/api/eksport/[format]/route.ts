import { jsonError, requireApi } from "@/lib/auth/api";
import { logSecurity } from "@/lib/auth/security-log";
import { requestMeta } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { exportJsonText, exportPackage } from "@/lib/export/package";
import { writeGedcom } from "@/lib/gedcom/from-package";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * GET /api/eksport/gedcom | /api/eksport/json — pełna kopia danych (tylko administrator), wpis w dzienniku bezpieczeństwa.
 * GEDCOM 5.5.1 w UTF-8 z BOM (MyHeritage i inne programy); JSON w formacie importu (`docs/import-format.md`).
 */
export async function GET(req: Request, ctx: RouteContext<"/api/eksport/[format]">) {
  const { format } = await ctx.params;
  if (format !== "gedcom" && format !== "json") return jsonError(404, "Nieznany format eksportu.");
  const auth = await requireApi(req, "admin");
  if ("response" in auth) return auth.response;
  const database = db();
  const now = new Date();
  const pkg = await exportPackage(database, now);
  const day = now.toISOString().slice(0, 10);
  await logSecurity(database, {
    type: "eksport",
    role: "admin",
    ...(await requestMeta()),
    details: { format, osoby: pkg.persons.length, zwiazki: pkg.unions.length },
  });
  const body = format === "json" ? exportJsonText(pkg) : "﻿" + writeGedcom(pkg, { now, familyName: pkg.rodzina });
  const name = `drzewo-${day}.${format === "json" ? "json" : "ged"}`;
  return new Response(body, {
    headers: {
      "Content-Type": format === "json" ? "application/json; charset=utf-8" : "text/plain; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}
