"use client";

import { useStore } from "@xyflow/react";
import { DEFAULT_LAYOUT_OPTIONS } from "@/lib/layout";
import type { RowLabel } from "@/lib/tree/generations";
import { plural } from "@/lib/persons/format";
import type { Lod } from "./context";

const PITCH = DEFAULT_LAYOUT_OPTIONS.cardHeight + DEFAULT_LAYOUT_OPTIONS.rowGap;
/** Najmniejszy odstęp podpisów na ekranie (px) — przy mocnym oddaleniu podpisujemy co drugi, co trzeci wiersz… */
const MIN_STEP = 24;

/**
 * Podpisy pokoleń przy lewej krawędzi: jadą z drzewem w górę i w dół, w poziomie stoją w miejscu. Kliknięcie wyróżnia całe
 * pokolenie. Bez „dziadkowie” / „rodzice” — ze strony korzystają różne osoby.
 */
export function RowLabels({ labels, lod, top, chosen, onPick }: { labels: RowLabel[]; lod: Lod; top: number; chosen: number | null; onPick: (generation: number) => void }) {
  const ty = useStore((s) => s.transform[1]);
  const zoom = useStore((s) => s.transform[2]);
  const height = useStore((s) => s.height);
  const step = Math.max(1, Math.ceil(MIN_STEP / (PITCH * zoom)));
  return (
    <ul className="pointer-events-none absolute inset-y-0 left-0 z-[5]" data-testid="pokolenia" aria-label="Pokolenia">
      {labels.map((l, i) => {
        // Z bliska w przerwie nad wierszem, z daleka (karty są małe) na wysokości wiersza.
        const y = lod === "far" ? (l.y + DEFAULT_LAYOUT_OPTIONS.cardHeight / 2) * zoom + ty : l.y * zoom + ty - 18;
        const on = chosen === l.generation;
        if (i % step || y < top + 12 || y > height - 12) return null;
        return (
          <li key={l.generation} className="absolute left-2 -translate-y-1/2" style={{ top: y }}>
            <button
              type="button"
              aria-pressed={on}
              onClick={() => onPick(l.generation)}
              title={on ? "Pokaż wszystkich" : "Wyróżnij całe pokolenie"}
              aria-label={`Pokolenie ${l.generation}${l.years ? `, urodzeni ${l.years}` : ""}: ${l.count} ${plural(l.count, "osoba", "osoby", "osób")}`}
              className={`nopan pointer-events-auto relative inline-flex h-[22px] items-center gap-1 rounded-full border px-2 text-[11.5px] whitespace-nowrap shadow-[var(--shadow-soft)] before:absolute before:-inset-x-1 before:-inset-y-1.5 before:content-[''] ${
                on ? "border-transparent bg-accent text-on-accent" : "border-border bg-surface hover:bg-bg"
              }`}
            >
              <b className="font-semibold">
                {lod === "far" ? null : <span className="max-sm:hidden">Pokolenie </span>}
                {l.generation}
              </b>
              {l.years ? (
                <span className={on ? "" : "text-muted"}>
                  · {lod === "far" ? null : <span className="max-sm:hidden">ur. </span>}
                  {l.years}
                </span>
              ) : null}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
