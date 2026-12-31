import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { jsonError, requireApi } from "@/lib/auth/api";
import { db } from "@/lib/db";
import { searchTerms } from "@/lib/search/normalize";

export const dynamic = "force-dynamic";

export type PlaceHit = { id: string; name: string; kind: string; details: string | null; lat: number | null; lng: number | null };

/** GET /api/miejsca?q= — podpowiedzi z istniejących miejsc (edycja i wyżej), odporne na polskie znaki. */
export async function GET(req: Request) {
  const auth = await requireApi(req, "editor");
  if ("response" in auth) return auth.response;
  const q = new URL(req.url).searchParams.get("q") ?? "";
  if (q.length > 100) return jsonError(400, "Za długie zapytanie.");
  const terms = searchTerms(q).slice(0, 5);
  const where = terms.length
    ? sql.join(
        terms.map((t) => sql`drzewo_normalize(name || ' ' || coalesce(details, '')) like ${"%" + t.replace(/[%_\\]/g, "\\$&") + "%"}`),
        sql` and `,
      )
    : sql`true`;
  const rows = await db().execute<PlaceHit>(sql`
    select id, name, kind, details, lat, lng from places
    where deleted_at is null and ${where}
    order by name limit 12`);
  return NextResponse.json({ places: rows }, { headers: { "Cache-Control": "no-store" } });
}
