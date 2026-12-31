import { NextResponse } from "next/server";
import { requireApi } from "@/lib/auth/api";
import { db } from "@/lib/db";
import { countNews, newsFloor } from "@/lib/news/queries";

export const dynamic = "force-dynamic";

/** GET /api/nowosci?od=<chwila ISO> — ile osób, plików, opowieści i ciekawostek dodano od tej chwili (najdalej 90 dni wstecz). */
export async function GET(req: Request) {
  const auth = await requireApi(req, "viewer");
  if ("response" in auth) return auth.response;
  const since = newsFloor(new Date(), new URL(req.url).searchParams.get("od")?.slice(0, 40));
  return NextResponse.json({ since: since.toISOString(), counts: await countNews(db(), since) }, { headers: { "Cache-Control": "no-store" } });
}
