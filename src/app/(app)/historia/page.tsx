import { sql } from "drizzle-orm";
import type { Metadata } from "next";
import { HistoryView } from "@/components/edit/history-view";
import { requirePage } from "@/lib/auth/session";
import { historyEditors, listHistory } from "@/lib/changes/history";
import { db } from "@/lib/db";
import { displayName } from "@/lib/persons/format";

export const metadata: Metadata = { title: "Historia zmian" };

/** Historia zmian — tylko edycja i administrator (decyzja właściciela 8.11.2026: podgląd nie widzi historii). */
export default async function HistoryPage({ searchParams }: PageProps<"/historia">) {
  await requirePage("editor");
  const params = await searchParams;
  const osoba = typeof params.osoba === "string" && /^[0-9a-f-]{36}$/i.test(params.osoba) ? params.osoba : null;
  const database = db();
  const [first, editors, personRows] = await Promise.all([
    listHistory(database, { personId: osoba }),
    historyEditors(database),
    // Także osoby usunięte — żeby dało się znaleźć zmianę i przywrócić osobę.
    database.execute<{ id: string; given_names: string[]; surname: string | null; birth_surname: string | null; deleted: boolean }>(
      sql`select id, given_names, surname, birth_surname, deleted_at is not null as deleted from persons`,
    ),
  ]);
  const persons = personRows
    .map((p) => ({ id: p.id, name: displayName({ givenNames: p.given_names, surname: p.surname, birthSurname: p.birth_surname }) + (p.deleted ? " (usunięta)" : ""), deleted: p.deleted }))
    .sort((a, b) => a.name.localeCompare(b.name, "pl"));
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-6">
      <h1 className="mb-4 text-2xl font-semibold tracking-tight">Historia zmian</h1>
      <HistoryView initial={first} editors={editors} persons={persons} initialPerson={osoba} />
    </main>
  );
}
