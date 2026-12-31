import { NextResponse } from "next/server";
import { TOUR_COOKIE } from "@/lib/app";
import { requireApi } from "@/lib/auth/api";

export const dynamic = "force-dynamic";

/**
 * POST /api/samouczek — zapamiętuje na tym urządzeniu, że samouczek był widziany. Ciasteczko musi ustawić serwer:
 * Safari (iPhone) kasuje ciasteczka ustawione w przeglądarce po 7 dniach i samouczek wracałby co tydzień.
 */
export async function POST(req: Request) {
  const auth = await requireApi(req, "viewer", { write: true });
  if ("response" in auth) return auth.response;
  const res = NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  res.cookies.set(TOUR_COOKIE, "1", { path: "/", maxAge: 400 * 24 * 3600, sameSite: "lax", secure: new URL(req.headers.get("origin")!).protocol === "https:" });
  return res;
}
