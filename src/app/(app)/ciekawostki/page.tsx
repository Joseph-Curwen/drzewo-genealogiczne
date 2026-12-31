import type { Metadata } from "next";
import { CuriositiesView } from "@/components/curiosities/curiosities-view";
import { PageTabs } from "@/components/ui/page-tabs";
import { loadCuriosities } from "@/lib/curiosities/queries";
import { db } from "@/lib/db";
import { loadLinks } from "@/lib/links/queries";
import { loadTree } from "@/lib/tree/queries";
import { buildIndex } from "@/lib/tree/relations";
import { personFamilies, surnameOptions } from "@/lib/tree/view";
import { requirePage } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Ciekawostki" };

/** Ciekawostki z badań rodzinnych — wszystkie, także bez wskazanej osoby. */
export default async function CuriositiesPage() {
  await requirePage("viewer");
  const [items, tree] = await Promise.all([loadCuriosities(db()), loadTree(db())]);
  const families = { of: personFamilies(tree, buildIndex(tree)), labels: new Map(surnameOptions(tree).map((o) => [o.key, o.label])) };
  const links = await loadLinks(db(), items.flatMap((c) => [c.body, c.source]));
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-4 sm:py-6">
      <PageTabs
        label="Ciekawostki i liczby"
        className="mb-4"
        tabs={[
          { href: "/ciekawostki", label: "Ciekawostki", current: true },
          { href: "/ciekawostki/liczby", label: "Rodzina w liczbach", current: false },
          { href: "/ciekawostki/nowosci", label: "Co nowego", current: false },
        ]}
      />
      <CuriositiesView items={items} links={links} families={families} />
    </main>
  );
}
