import type { Metadata } from "next";
import { FanView } from "@/components/fan/fan-view";
import { db } from "@/lib/db";
import { loadTree } from "@/lib/tree/queries";
import { requirePage } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Potomkowie" };

/** Trzeci widok drzewa: potomkowie jednej osoby w pierścieniach. `?osoba=<id>` — osoba w środku (czyta ją komponent z adresu). */
export default async function DescendantsPage() {
  await requirePage("viewer");
  const tree = await loadTree(db());
  return (
    <main className="relative min-h-[360px] flex-1 overflow-hidden" aria-label="Wykres potomków">
      <h1 className="sr-only">Wykres potomków</h1>
      <FanView tree={tree} mode="potomkowie" />
    </main>
  );
}
