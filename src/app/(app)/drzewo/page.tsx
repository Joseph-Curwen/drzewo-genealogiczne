import type { Metadata } from "next";
import { TreeView } from "@/components/tree/tree-view";
import { db } from "@/lib/db";
import { isTourKey } from "@/lib/tour/tour";
import { loadTree } from "@/lib/tree/queries";
import { viewFromParams, viewHref } from "@/lib/tree/share";
import { requirePage } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Drzewo" };

/**
 * Strona główna: całe drzewo na jednym płótnie. `?osoba=<id>` otwiera kartę wskazanej osoby, `?sciezka=` podświetla pokrewieństwo,
 * `?pokaz=` (z samouczka) — potomkowie osoby `dla` albo sama rodzina `nazwisko`; `?galaz=`, `?nazwisko=`, `?pokolenia=`, `?kolory=` —
 * widok z linku wysłanego przez kogoś z rodziny (`src/lib/tree/share.ts`). */
export default async function TreePage({ searchParams }: PageProps<"/drzewo">) {
  await requirePage("viewer");
  const params = await searchParams;
  const osoba = typeof params.osoba === "string" ? params.osoba : null;
  // Ścieżka pokrewieństwa z „Kim dla mnie jest?”: ?sciezka=<osoba A>,<osoba X>.
  const sciezka = typeof params.sciezka === "string" ? params.sciezka.split(",") : [];
  const path = sciezka.length === 2 && sciezka.every((id) => /^[0-9a-f-]{36}$/i.test(id)) ? { a: sciezka[0], x: sciezka[1] } : null;
  const text = (x: unknown) => (typeof x === "string" && x.length <= 200 ? x : null);
  const dla = text(params.dla);
  const surname = text(params.nazwisko);
  const tour = !isTourKey(params.pokaz)
    ? null
    : params.pokaz === "potomkowie" && dla
      ? { cut: { personId: dla, kind: "potomkowie" as const, open: [] } }
      : params.pokaz === "rodzina" && surname
        ? { surname }
        : {};
  // Widok z linku (poza samouczkiem): nowy adres to nowe płótno, żeby widok nie zostawał po przejściu z menu.
  const view = tour ? null : viewFromParams((key) => text(params[key]));
  const tree = await loadTree(db());
  return (
    <main className="relative min-h-[360px] flex-1 overflow-hidden" aria-label="Drzewo">
      <h1 className="sr-only">Drzewo genealogiczne</h1>
      {/* Inny krok samouczka to nowe płótno, choć adres strony jest ten sam. */}
      <TreeView key={tour ? `${params.pokaz}:${dla ?? surname ?? ""}` : view ? viewHref(view) : "drzewo"} tree={tree} initialPersonId={osoba} initialPath={path} tour={tour} view={view} />
    </main>
  );
}
