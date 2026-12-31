"use client";

import { useId, useMemo, useState } from "react";
import type { TreeData } from "@/lib/tree/model";
import { searchIndex, searchPersons } from "@/lib/tree/relations";
import { SEX_BORDER, cardName, personSubtitle } from "@/components/tree/person-node";
import { fieldClass, Label } from "./fields";

/** Wybór istniejącej osoby (wyszukiwarka odporna na polskie znaki). */
export function PersonPicker({
  tree,
  exclude,
  value,
  onChange,
  label = "Wyszukaj osobę",
  autoFocus = true,
  chosenLabel = "Wybrana osoba",
}: {
  tree: TreeData;
  exclude: string[];
  value: string | null;
  onChange: (id: string | null) => void;
  label?: string;
  autoFocus?: boolean;
  chosenLabel?: string;
}) {
  const id = useId();
  const [q, setQ] = useState("");
  const entries = useMemo(() => searchIndex(tree), [tree]);
  const persons = useMemo(() => new Map(tree.persons.map((p) => [p.id, p])), [tree]);
  const results = useMemo(() => searchPersons(entries, q, 8).filter((x) => !exclude.includes(x)), [entries, q, exclude]);
  const chosen = value ? persons.get(value) : null;
  if (chosen) {
    return (
      <div>
        <p className="mb-1 text-[13px] font-medium text-muted">{chosenLabel}</p>
        <div className={`flex items-center gap-2 rounded-[10px] border-[1.5px] px-3 py-2 ${SEX_BORDER[chosen.sex]}`}>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{cardName(chosen, true)}</span>
            <span className="block truncate text-[12px] text-muted">{personSubtitle(chosen)}</span>
          </span>
          <button type="button" className="inline-flex min-h-9 items-center rounded-full border border-border px-3 text-[13px]" onClick={() => onChange(null)}>
            Zmień
          </button>
        </div>
      </div>
    );
  }
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <input id={id} type="search" className={fieldClass} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Imię, nazwisko…" autoFocus={autoFocus} />
      {q.trim() ? (
        <ul role="listbox" aria-label="Znalezione osoby" className="mt-1 max-h-60 overflow-y-auto rounded-[10px] border border-border">
          {results.length === 0 ? <li className="px-3 py-3 text-sm text-muted">Nikogo nie znaleziono.</li> : null}
          {results.map((pid) => {
            const p = persons.get(pid)!;
            return (
              <li key={pid} role="option" aria-selected={false} onClick={() => onChange(pid)} className="flex min-h-11 cursor-pointer items-center gap-2 px-3 py-1.5 hover:bg-accent-soft">
                <span aria-hidden="true" className={`h-7 w-1 shrink-0 rounded-full border-l-[3px] ${SEX_BORDER[p.sex]}`} />
                <span className="min-w-0">
                  <span className="block truncate">{cardName(p, true)}</span>
                  <span className="block truncate text-[12px] text-muted">{personSubtitle(p)}</span>
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
