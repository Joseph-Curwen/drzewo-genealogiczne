import type { Metadata } from "next";
import { KinshipView } from "@/components/kinship/kinship-view";
import { db } from "@/lib/db";
import { loadTree } from "@/lib/tree/queries";
import { requirePage } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Kim dla mnie jest?" };

const uuid = (v: string | string[] | undefined) => (typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v) ? v : null);

/**
 * „Kim dla mnie jest?” (specyfikacja 9.3): wybór dwóch osób → polska nazwa pokrewieństwa/powinowactwa + ścieżka.
 * `?kto=<id>&dla=<id>`. Bez domyślnego „Ja” (decyzja właściciela: ze strony korzysta cała rodzina).
 */
export default async function KinshipPage({ searchParams }: PageProps<"/pokrewienstwo">) {
  await requirePage("viewer");
  const params = await searchParams;
  const tree = await loadTree(db());
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-6">
      <h1 className="mb-1 text-2xl font-semibold tracking-tight">Kim dla mnie jest?</h1>
      <p className="mb-5 text-sm text-muted">Wybierz dwie osoby — zobaczysz, jak są spokrewnione i przez kogo.</p>
      <KinshipView tree={tree} initialWho={uuid(params.kto)} initialFor={uuid(params.dla)} />
    </main>
  );
}
