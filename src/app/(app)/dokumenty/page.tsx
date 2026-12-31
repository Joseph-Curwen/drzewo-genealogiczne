import type { Metadata } from "next";
import { GalleryView } from "@/components/gallery/gallery-view";
import { db } from "@/lib/db";
import { isDocument } from "@/lib/media/model";
import { loadGallery } from "@/lib/media/queries";
import { loadTree } from "@/lib/tree/queries";
import { requirePage } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Dokumenty" };

/** Dokumenty: galeria zawężona do skanów i plików PDF, także tych bez wskazanej osoby. */
export default async function DocumentsPage() {
  await requirePage("viewer");
  const database = db();
  const [tree, items] = await Promise.all([loadTree(database), loadGallery(database)]);
  return (
    <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-4 sm:py-6">
      <GalleryView persons={tree.persons} items={items.filter(isDocument)} documents />
    </main>
  );
}
