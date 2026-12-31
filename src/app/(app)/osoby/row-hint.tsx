"use client";

import { useEditOptional } from "@/components/edit/edit-context";

/** Podpis po prawej stronie wiersza listy osób: w trybie edycji karta otwiera się od razu na zakładce „Edycja”. */
export function RowHint() {
  const editing = !!useEditOptional()?.editing;
  return (
    <span className="ml-auto flex shrink-0 items-center gap-1 text-sm font-medium text-accent">
      <span className="max-sm:sr-only">{editing ? "Edytuj" : "Pokaż"}</span>
      <span aria-hidden="true" className="text-lg leading-none">
        ›
      </span>
    </span>
  );
}
