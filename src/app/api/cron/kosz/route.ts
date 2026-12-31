import { timingSafeEqual } from "node:crypto";
import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { logSecurity } from "@/lib/auth/security-log";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { purgeTrash } from "@/lib/media/purge";
import { getStorage } from "@/lib/storage";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * GET /api/cron/kosz — codzienne sprzątanie kosza plików (Vercel Cron, `vercel.json`).
 * Vercel wysyła nagłówek `Authorization: Bearer <CRON_SECRET>`; bez zgodnego sekretu nic się nie dzieje.
 */
export async function GET(req: Request) {
  const secret = env().CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "Brak CRON_SECRET." }, { status: 503 });
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return NextResponse.json({ error: "Brak uprawnień." }, { status: 401 });
  }
  const store = getStorage();
  if (!store) return NextResponse.json({ error: "Magazyn plików nie jest skonfigurowany." }, { status: 503 });
  const database = db();
  const result = await purgeTrash(database, store);
  if (result.skipped) {
    console.error(`Sprzątanie wstrzymane: ${result.skipped} plików w magazynie nie ma śladu w bazie.`);
    await logSecurity(database, { type: "alert", details: { opis: `sprzątanie plików wstrzymane — ${result.skipped} plików w magazynie nie ma śladu w bazie, nic nie skasowano` } });
  }
  // Próby logowania trzymamy 12 miesięcy (specyfikacja, sekcja 3).
  await database.execute(sql`delete from login_attempts where at < now() - interval '12 months'`);
  return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
}
