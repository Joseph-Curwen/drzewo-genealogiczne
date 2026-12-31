import { NextResponse } from "next/server";
import { jsonError, requireApi } from "@/lib/auth/api";
import { geocode, GeocodeError } from "@/lib/places/geocode";

export const dynamic = "force-dynamic";

/** GET /api/miejsca/geokoduj?q= — wyszukanie współrzędnych w OpenStreetMap (Nominatim), tylko na żądanie edytującego. */
export async function GET(req: Request) {
  const auth = await requireApi(req, "editor");
  if ("response" in auth) return auth.response;
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim();
  if (q.length < 2 || q.length > 200) return jsonError(400, "Wpisz nazwę miejsca.");
  try {
    return NextResponse.json({ results: await geocode(q) }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof GeocodeError) return jsonError(502, e.message);
    throw e;
  }
}
