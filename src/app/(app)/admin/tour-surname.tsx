"use client";

import { useActionState, useState } from "react";
import { ErrorMessage, SuccessMessage } from "@/components/ui/form";
import type { SurnameOption } from "@/lib/tree/view";
import { setTourSurnameAction, type AdminActionState } from "./actions";

/** Rodzina pokazywana w samouczku „Co tu można zobaczyć?” (kafel „Jedna rodzina”). */
export function TourSurnameForm({ options, saved }: { options: SurnameOption[]; saved: string }) {
  const [chosen, setChosen] = useState(options.some((o) => o.key === saved) ? saved : "");
  const [state, action, pending] = useActionState<AdminActionState, FormData>(setTourSurnameAction, {});
  return (
    <form
      action={action}
      className="flex max-w-xl flex-col gap-3 rounded-[var(--radius-sheet)] border border-border bg-surface p-4 shadow-[var(--shadow-soft)]"
      data-testid="rodzina-w-samouczku"
    >
      <p className="text-sm text-muted">Tę rodzinę pokazuje wszystkim kafel „Jedna rodzina” w „Co tu można zobaczyć?”.</p>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        Nazwisko
        <select
          value={chosen}
          onChange={(e) => setChosen(e.target.value)}
          className="h-11 rounded-[var(--radius-card)] border border-border bg-bg px-3 text-base font-normal"
        >
          <option value="">Dobierz samo</option>
          {options.map((o) => (
            <option key={o.key} value={o.key}>
              {o.label} ({o.count})
            </option>
          ))}
        </select>
      </label>
      <input type="hidden" name="nazwisko" value={chosen} />
      {state.error ? <ErrorMessage>{state.error}</ErrorMessage> : null}
      {state.success && chosen === saved ? <SuccessMessage>{state.success}</SuccessMessage> : null}
      <button
        type="submit"
        disabled={pending || chosen === saved}
        className="h-11 self-start rounded-[var(--radius-card)] bg-accent px-4 text-sm font-medium text-on-accent disabled:opacity-60"
      >
        {pending ? "Zapisuję…" : "Zapisz"}
      </button>
    </form>
  );
}
