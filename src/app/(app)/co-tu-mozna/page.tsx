import type { Metadata } from "next";
import { TourView } from "@/components/tour/tour-view";
import { requirePage } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Co tu można zobaczyć?" };

/** Samouczek: pięć kafli z możliwościami strony. Otwiera się sam przy pierwszej wizycie, potem z przycisku „Co tu można?”. */
export default async function TourPage() {
  await requirePage("viewer");
  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-4 sm:py-6">
      <TourView />
    </main>
  );
}
