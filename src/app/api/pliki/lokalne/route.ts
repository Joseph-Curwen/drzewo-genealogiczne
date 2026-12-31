import { NextResponse } from "next/server";
import { LIMITS } from "@/lib/media/files";
import { getStorage, verifyLocalUpload } from "@/lib/storage";

export const dynamic = "force-dynamic";

/**
 * PUT /api/pliki/lokalne?p=…&e=…&s=… — odpowiednik podpisanego adresu Supabase dla magazynu lokalnego
 * (testy e2e, praca bez Supabase). Uprawnienie daje podpis HMAC w adresie, ważny 2 godziny, na jedną ścieżkę.
 */
export async function PUT(req: Request) {
  const store = getStorage();
  if (store?.kind !== "local") return new NextResponse(null, { status: 404 });
  const url = new URL(req.url);
  const objectPath = url.searchParams.get("p") ?? "";
  if (!verifyLocalUpload(objectPath, Number(url.searchParams.get("e")), url.searchParams.get("s") ?? "")) {
    return NextResponse.json({ error: "Adres wgrywania jest nieważny." }, { status: 403 });
  }
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.byteLength > LIMITS.pdfBytes + 1024 * 1024) return NextResponse.json({ error: "Plik jest za duży." }, { status: 413 });
  if (await store.read(objectPath)) return NextResponse.json({ error: "Plik już istnieje." }, { status: 409 });
  await store.put(objectPath, bytes, req.headers.get("content-type") ?? "application/octet-stream");
  return NextResponse.json({ ok: true });
}
