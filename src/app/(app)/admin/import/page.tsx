import type { Metadata } from "next";
import Link from "next/link";
import { ImportView } from "./import-view";
import { requirePage } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Import danych" };

/** Import GEDCOM / JSON (tylko administrator — layout `/admin`). */
export default async function ImportPage() {
  await requirePage("admin");
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-6">
      <p className="mb-2 text-sm">
        <Link href="/admin" className="text-accent underline">
          ‹ Administracja
        </Link>
      </p>
      <h1 className="mb-1 text-2xl font-semibold tracking-tight">Import danych</h1>
      <p className="mb-6 text-muted">
        Plik GEDCOM (np. eksport z MyHeritage) albo JSON w formacie opisanym w dokumentacji. Osoby, które już są w drzewie, zostaną
        rozpoznane i uzupełnione — bez tworzenia duplikatów.
      </p>
      <ImportView />
    </main>
  );
}
