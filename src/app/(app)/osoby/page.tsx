import type { Metadata } from "next";
import { db } from "@/lib/db";
import { displayName, initials, lifeSpan, listPersons } from "@/lib/persons/queries";
import { requirePage } from "@/lib/auth/session";
import { PersonsView } from "./persons-view";

export const metadata: Metadata = { title: "Osoby" };

export default async function PersonsPage() {
  await requirePage("viewer");
  const persons = await listPersons(db());

  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6">
      <PersonsView
        persons={persons.map((p) => ({
          id: p.id,
          name: displayName(p),
          initials: initials(p),
          nickname: p.nickname,
          dead: p.hasDeath,
          sub: [lifeSpan(p), p.occupation].filter(Boolean).join(" · "),
          sex: p.sex,
          text: p.searchText,
        }))}
      />
    </main>
  );
}
