import type { Metadata } from "next";
import { MapView } from "@/components/map/map-view";
import { db } from "@/lib/db";
import { loadMapEvents } from "@/lib/map/queries";
import { loadTree } from "@/lib/tree/queries";
import { requirePage } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Mapa" };

/** Mapa miejsc (specyfikacja 9.1): zdarzenia rodziny na mapie, warstwa „Groby” (`?warstwa=groby`) i „W czasie” (`?warstwa=czas&rok=1900`). */
export default async function MapPage({ searchParams }: PageProps<"/mapa">) {
  await requirePage("viewer");
  const params = await searchParams;
  const database = db();
  const [tree, events] = await Promise.all([loadTree(database), loadMapEvents(database)]);
  return (
    <main className="relative min-h-[520px] flex-1" aria-label="Mapa">
      <h1 className="sr-only">Mapa miejsc</h1>
      <MapView
        tree={tree}
        events={events}
        initialLayer={params.warstwa === "groby" ? "groby" : params.warstwa === "czas" ? "czas" : "zdarzenia"}
        initialYear={typeof params.rok === "string" && /^\d{3,4}$/.test(params.rok) ? Number(params.rok) : null}
        initialQuery={typeof params.szukaj === "string" ? params.szukaj.slice(0, 100) : ""}
      />
    </main>
  );
}
