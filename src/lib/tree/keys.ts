import type { LayoutNode } from "@/lib/layout";
import type { TreeIndex } from "./relations";

/*
  Strzałki na drzewie: od wybranej osoby do rodzica (w górę), dziecka (w dół) albo sąsiedniej karty w tym samym wierszu
  (w lewo / w prawo — małżonek, rodzeństwo, dalej kuzyni). Tylko osoby widoczne w obecnym widoku. Czysta funkcja.
*/

export type ArrowKey = "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight";
export const isArrowKey = (key: string): key is ArrowKey => key === "ArrowUp" || key === "ArrowDown" || key === "ArrowLeft" || key === "ArrowRight";

const center = (n: LayoutNode) => n.x + n.width / 2;

/**
 * Osoba, do której prowadzi strzałka, albo null, gdy w tę stronę nikogo nie ma.
 * `index` — indeks widocznego drzewa; `nodes` — karty z układu (id osoby → położenie).
 */
export function arrowTarget(index: TreeIndex, nodes: Map<string, LayoutNode>, personId: string, key: ArrowKey): string | null {
  const from = nodes.get(personId);
  if (!from) return null;
  const visible = (ids: string[]) => [...new Set(ids)].filter((id) => id !== personId && nodes.has(id) && index.person.has(id));
  const nearest = (ids: string[]) => ids.sort((a, b) => Math.abs(center(nodes.get(a)!) - center(from)) - Math.abs(center(nodes.get(b)!) - center(from)) || (a < b ? -1 : 1))[0] ?? null;

  if (key === "ArrowUp") {
    // Rodzice z wiersza wyżej; ojciec pierwszy (stoi z lewej), przy kilku rodzinach — ta bliżej na ekranie.
    const parents = visible((index.parentUnions.get(personId) ?? []).flatMap((u) => index.partners.get(u) ?? [])).filter((id) => nodes.get(id)!.row < from.row);
    const fathers = parents.filter((id) => index.person.get(id)!.sex === "M");
    return nearest(fathers.length ? fathers : parents);
  }
  if (key === "ArrowDown") {
    // Najstarsze dziecko = pierwsze z lewej.
    const children = visible((index.ownUnions.get(personId) ?? []).flatMap((u) => index.children.get(u) ?? [])).filter((id) => nodes.get(id)!.row > from.row);
    return children.sort((a, b) => nodes.get(a)!.x - nodes.get(b)!.x || (a < b ? -1 : 1))[0] ?? null;
  }
  const dir = key === "ArrowLeft" ? -1 : 1;
  let best: LayoutNode | null = null;
  for (const n of nodes.values()) {
    if (n.kind !== "person" || n.row !== from.row || n.component !== from.component || n.id === personId) continue;
    const d = (n.x - from.x) * dir;
    if (d > 0 && (!best || d < (best.x - from.x) * dir)) best = n;
  }
  return best?.id ?? null;
}
