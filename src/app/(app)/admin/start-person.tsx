"use client";

import { useActionState, useState } from "react";
import { PersonPicker } from "@/components/edit/person-picker";
import { ErrorMessage, SuccessMessage } from "@/components/ui/form";
import type { TreeData } from "@/lib/tree/model";
import { setStartPersonAction, type AdminActionState } from "./actions";

/** Osoba, od której zaczyna się drzewo u wszystkich, którzy nie wybrali u siebie „Zacznij ode mnie”. */
export function StartPersonForm({ tree }: { tree: TreeData }) {
  const saved = tree.startPersonId ?? null;
  const [chosen, setChosen] = useState(saved);
  const [state, action, pending] = useActionState<AdminActionState, FormData>(setStartPersonAction, {});
  return (
    <form
      action={action}
      className="flex max-w-xl flex-col gap-3 rounded-[var(--radius-sheet)] border border-border bg-surface p-4 shadow-[var(--shadow-soft)]"
      data-testid="srodek-drzewa"
    >
      <p className="text-sm text-muted">
        Od tej osoby zaczyna się drzewo i wachlarz u całej rodziny. Mąż albo żona stanie na środku razem z nią. Kto wybierze u siebie „Zacznij ode
        mnie”, zobaczy najpierw siebie.
      </p>
      <PersonPicker tree={tree} exclude={[]} value={chosen} onChange={setChosen} label="Osoba na środku" chosenLabel="Osoba na środku" autoFocus={false} />
      <input type="hidden" name="osoba" value={chosen ?? ""} />
      {state.error ? <ErrorMessage>{state.error}</ErrorMessage> : null}
      {state.success && chosen === saved ? <SuccessMessage>{state.success}</SuccessMessage> : null}
      <button
        type="submit"
        disabled={pending || chosen === saved}
        className="h-11 self-start rounded-[var(--radius-card)] bg-accent px-4 text-sm font-medium text-on-accent disabled:opacity-60"
      >
        {pending ? "Zapisuję…" : chosen || !saved ? "Zapisz" : "Usuń wybór"}
      </button>
    </form>
  );
}
