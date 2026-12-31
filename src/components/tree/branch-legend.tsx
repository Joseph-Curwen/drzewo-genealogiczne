"use client";

import type { TreePerson } from "@/lib/tree/model";
import type { BranchColors } from "@/lib/tree/branches";
import { cardName } from "./person-node";

/** Legenda „Kolory gałęzi”: kto z dziadków ma który kolor. Kliknięcie nazwiska przenosi do tej osoby. */
export function BranchLegend({ colors, persons, onSelect, onClose }: { colors: BranchColors; persons: Map<string, TreePerson>; onSelect: (id: string) => void; onClose: () => void }) {
  return (
    <section
      aria-label={`Kolory gałęzi: ${cardName(persons.get(colors.personId)!)}`}
      data-testid="legenda-galezi"
      className="pointer-events-auto flex w-fit max-w-full items-center gap-1 rounded-[var(--radius-card)] border border-border bg-surface py-1 pr-1 pl-3 text-[12.5px] shadow-[var(--shadow-soft)]"
    >
      <h2 className="mr-1 shrink-0 font-semibold max-md:sr-only">Dziadkowie: {cardName(persons.get(colors.personId)!)}</h2>
      <ul className="grid min-w-0 grid-cols-2 gap-x-2 sm:flex sm:flex-wrap">
        {colors.heads.map((h) => (
          <li key={h.branch} className="min-w-0">
            <button type="button" onClick={() => onSelect(h.personId)} title={h.role} className="flex min-h-7 w-full items-center gap-1.5 rounded-full px-1 text-left hover:underline pointer-coarse:min-h-8">
              <span aria-hidden="true" className="h-3 w-3 shrink-0 rounded-full" style={{ background: `var(--gal-${h.branch})` }} />
              <span className="truncate">{cardName(persons.get(h.personId)!)}</span>
              <span className="sr-only"> ({h.role})</span>
            </button>
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={onClose}
        aria-label="Wyłącz kolory gałęzi"
        title="Wyłącz kolory gałęzi"
        className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-lg leading-none text-muted hover:bg-bg pointer-coarse:h-11 pointer-coarse:w-11"
      >
        <span aria-hidden="true">×</span>
      </button>
    </section>
  );
}
