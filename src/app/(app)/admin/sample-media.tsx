"use client";

import { useActionState } from "react";
import { ErrorMessage, SuccessMessage } from "@/components/ui/form";
import { loadSampleMediaAction, type SampleMediaState } from "./actions";

/** Przycisk „Wczytaj przykładowe zdjęcia i dokumenty” (tylko przy danych przykładowych). */
export function SampleMedia() {
  const [state, action, pending] = useActionState<SampleMediaState>(loadSampleMediaAction, {});
  return (
    <form action={action} className="flex flex-col items-start gap-3 rounded-[var(--radius-sheet)] border border-border bg-surface p-4 shadow-[var(--shadow-soft)]">
      <p className="text-sm text-muted">
        Kilka zastępczych plików (portret, zdjęcie rodzinne, nagrobek, skan metryki, zrzut ekranu z bazy, PDF) dla fikcyjnej rodziny — żeby
        zobaczyć galerię, dowody i grób. Ponowne kliknięcie wczytuje je od nowa.
      </p>
      {state.error ? <ErrorMessage>{state.error}</ErrorMessage> : null}
      {state.success ? <SuccessMessage>{state.success}</SuccessMessage> : null}
      <button type="submit" disabled={pending} className="h-11 rounded-[var(--radius-card)] bg-accent px-4 text-sm font-medium text-on-accent disabled:opacity-60">
        {pending ? "Wczytywanie…" : "Wczytaj przykładowe zdjęcia i dokumenty"}
      </button>
    </form>
  );
}
