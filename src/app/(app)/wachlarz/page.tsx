import type { Metadata } from "next";
import { FanView } from "@/components/fan/fan-view";
import { db } from "@/lib/db";
import { loadTree } from "@/lib/tree/queries";
import { requirePage } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Wachlarz przodków" };

/** Drugi widok drzewa: przodkowie jednej osoby w łukach. `?osoba=<id>` — osoba w środku (czyta ją komponent z adresu). */
export default async function FanPage() {
  await requirePage("viewer");
  const tree = await loadTree(db());
  return (
    <main className="relative min-h-[360px] flex-1 overflow-hidden" aria-label="Wachlarz przodków">
      <h1 className="sr-only">Wachlarz przodków</h1>
      <FanView tree={tree} />
    </main>
  );
}
