import { and, eq, isNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError } from "@/lib/auth/api";
import { media } from "@/lib/db/schema";
import { getStorage } from "@/lib/storage";
import { requireSync } from "@/lib/sync/api";

export const dynamic = "force-dynamic";

/** GET /api/wysylanie/pobierz/:id — adres (10 minut) do pobrania pliku dodanego na stronie. */
export async function GET(req: Request, { params }: RouteContext<"/api/wysylanie/pobierz/[id]">) {
  const auth = await requireSync(req);
  if ("response" in auth) return auth.response;
  const { id } = await params;
  const [row] = z.uuid().safeParse(id).success
    ? await auth.database.select({ path: media.storagePath }).from(media).where(and(eq(media.id, id), isNull(media.deletedAt), isNull(media.purgedAt)))
    : [];
  const url = row ? await getStorage()?.signedUrl(row.path) : null;
  return url ? NextResponse.json({ url }, { headers: { "Cache-Control": "no-store" } }) : jsonError(404, "Nie ma takiego pliku.");
}
