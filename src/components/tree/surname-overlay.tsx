"use client";

import { useStore } from "@xyflow/react";
import { useMemo } from "react";
import { createPortal } from "react-dom";
import type { LayoutNode } from "@/lib/layout";
import { plural } from "@/lib/persons/format";
import type { TreeData } from "@/lib/tree/model";
import { surnameLabels } from "@/lib/tree/surname-labels";

/** Powiększenie co 12% — podpisy liczymy od nowa tylko przy zmianie stopnia, a nie przy każdej klatce. */
const STEP = Math.log(1.12);
const stepOf = (zoom: number) => Math.round(Math.log(zoom) / STEP);

/** Szerokość pogrubionego napisu (Figtree) — z lekkim zapasem, żeby podpisy na pewno na siebie nie nachodziły. */
const textWidth = (text: string, size: number) => text.length * size * 0.6;

/**
 * Nazwiska rodzin nad oddalonym drzewem — jak nazwy miast na mapie. Kliknięcie wyróżnia rodzinę (`onPick` z kluczem nazwiska),
 * ponowne wyłącza. Rysowane wewnątrz ruchomej warstwy React Flow (nad kartami), więc płótno można przesuwać i przybliżać
 * także wtedy, gdy kursor stoi na nazwisku. Stuknięcie palcem rozpoznaje `tree-view.tsx` po `data-nazwisko`.
 */
export function SurnameOverlay({ nodes, tree, chosen, onPick }: { nodes: LayoutNode[]; tree: TreeData; chosen: string | null; onPick: (surname: string) => void }) {
  const layer = useStore((s) => s.domNode?.querySelector(".react-flow__viewport") ?? null);
  const step = useStore((s) => stepOf(s.transform[2]));
  const scale = Math.exp(step * STEP);
  const labels = useMemo(() => surnameLabels(nodes, tree, scale, textWidth), [nodes, tree, scale]);
  if (!layer) return null;
  return createPortal(
    <svg className="nazwiska-z-daleka anim-pojaw absolute top-0 left-0 overflow-visible" width="1" height="1" aria-hidden="true">
      {labels.map((l) => (
        <text
          key={l.key}
          x={l.x}
          y={l.y}
          fontSize={l.size / scale}
          strokeWidth={6 / scale}
          className={chosen === l.surname ? "wybrane" : undefined}
          data-nazwisko={l.surname}
          data-testid="nazwisko-z-daleka"
          onClick={() => onPick(l.surname)}
        >
          <title>{chosen === l.surname ? "Kliknij, aby znów pokazać wszystkich" : `${l.text}: ${l.count} ${plural(l.count, "osoba", "osoby", "osób")} w tym miejscu. Kliknij, aby wyróżnić to nazwisko.`}</title>
          {l.text}
        </text>
      ))}
    </svg>,
    layer,
  );
}
