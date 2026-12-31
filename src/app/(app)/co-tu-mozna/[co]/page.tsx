import { notFound, redirect } from "next/navigation";
import { requirePage } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { loadRichness } from "@/lib/tour/queries";
import { exampleAncestor, examplePerson, exampleSurname, isTourKey } from "@/lib/tour/tour";
import { loadTree } from "@/lib/tree/queries";
import { buildIndex } from "@/lib/tree/relations";

/** „Pokaż” z samouczka: dobiera przykład z drzewa i przekierowuje na prawdziwą stronę z włączoną funkcją (`?pokaz=`). */
export default async function TourStepPage({ params }: PageProps<"/co-tu-mozna/[co]">) {
  await requirePage("viewer");
  const { co } = await params;
  if (!isTourKey(co)) notFound();
  if (co === "przodkowie") redirect("/wachlarz?pokaz=przodkowie");
  if (co === "ciekawostki") redirect("/ciekawostki?pokaz=ciekawostki");
  const [tree, rich, { tour_surname }] = await Promise.all([
    loadTree(db()),
    co === "czlowiek" ? loadRichness(db()) : null,
    getSettings(db(), ["tour_surname"]),
  ]);
  const index = buildIndex(tree);
  const [name, value] = co === "czlowiek" ? ["osoba", examplePerson(tree, rich!)] : co === "potomkowie" ? ["dla", exampleAncestor(tree, index)] : ["nazwisko", exampleSurname(tree, index, tour_surname)];
  redirect(`/drzewo?${new URLSearchParams({ pokaz: co, ...(value ? { [name!]: value } : {}) })}`);
}
