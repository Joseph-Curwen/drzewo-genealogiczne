import { and, eq, isNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, requireApi } from "@/lib/auth/api";
import { db } from "@/lib/db";
import { media } from "@/lib/db/schema";
import { getStorage, SIGNED_URL_SECONDS } from "@/lib/storage";

export const dynamic = "force-dynamic";

/**
 * GET /api/pliki/:id/miniatura — miniatura (400 px) przez serwer, z pamięcią przeglądarki (stały adres → płótno
 *   z wieloma zdjęciami nie pobiera ich ponownie). Plik pod danym id nigdy się nie zmienia.
 * GET /api/pliki/:id/plik — pełny plik: przekierowanie na podpisany adres magazynu ważny 10 minut
 *   (pliki do 45 MB nie mieszczą się w odpowiedzi funkcji Vercel). PDF otwiera się w przeglądarce, `#page=N` działa.
 * Dostęp: każda zalogowana rola; plików w koszu nie pokazujemy.
 */
export async function GET(req: Request, { params }: RouteContext<"/api/pliki/[id]/[wariant]">) {
  const auth = await requireApi(req, "viewer");
  if ("response" in auth) return auth.response;
  const { id, wariant } = await params;
  if (!z.uuid().safeParse(id).success || (wariant !== "miniatura" && wariant !== "plik")) return jsonError(404, "Nie ma takiego pliku.");
  const [row] = await db()
    .select({ storagePath: media.storagePath, thumbPath: media.thumbPath, mimeType: media.mimeType })
    .from(media)
    .where(and(eq(media.id, id), isNull(media.deletedAt), isNull(media.purgedAt)));
  if (!row) return jsonError(404, "Nie ma takiego pliku (mógł zostać usunięty).");
  const store = getStorage();
  if (!store) return jsonError(503, "Magazyn plików nie jest skonfigurowany.");

  if (wariant === "miniatura") {
    if (!row.thumbPath) return jsonError(404, "Ten plik nie ma miniatury.");
    const bytes = await store.read(row.thumbPath);
    if (!bytes) return jsonError(404, "Nie znaleziono pliku w magazynie.");
    return new NextResponse(Buffer.from(bytes), {
      headers: {
        "Content-Type": row.thumbPath.endsWith(".jpg") ? "image/jpeg" : "image/webp",
        "Cache-Control": "private, max-age=31536000, immutable",
      },
    });
  }

  const signed = await store.signedUrl(row.storagePath);
  if (signed) {
    return new NextResponse(null, {
      status: 302,
      headers: { Location: signed, "Cache-Control": `private, max-age=${SIGNED_URL_SECONDS - 120}` },
    });
  }
  const bytes = await store.read(row.storagePath);
  if (!bytes) return jsonError(404, "Nie znaleziono pliku w magazynie.");
  return new NextResponse(Buffer.from(bytes), {
    headers: { "Content-Type": row.mimeType, "Content-Disposition": "inline", "Cache-Control": "private, max-age=3600" },
  });
}
