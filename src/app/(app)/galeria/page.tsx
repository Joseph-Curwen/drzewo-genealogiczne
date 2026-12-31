import type { Metadata } from "next";
import { GalleryView } from "@/components/gallery/gallery-view";
import { db } from "@/lib/db";
import { loadGallery } from "@/lib/media/queries";
import { loadTree } from "@/lib/tree/queries";
import { requirePage } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Galeria" };

/** Galeria rodzinna: wszystkie zdjęcia i dokumenty drzewa w jednym miejscu. */
export default async function GalleryPage({ searchParams }: { searchParams: Promise<{ plik?: string | string[]; szukaj?: string | string[] }> }) {
  await requirePage("viewer");
  const database = db();
  const { plik, szukaj } = await searchParams;
  const file = typeof plik === "string" ? plik : null;
  const search = typeof szukaj === "string" ? szukaj.slice(0, 200) : "";
  const [tree, items] = await Promise.all([loadTree(database), loadGallery(database)]);
  return (
    <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-4 sm:py-6">
      <GalleryView key={`${file}|${search}`} persons={tree.persons} items={items} file={file} search={search} />
    </main>
  );
}
