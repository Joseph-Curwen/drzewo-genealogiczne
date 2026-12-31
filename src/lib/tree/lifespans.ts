import { computeLayout } from "@/lib/layout";
import { displayName, lifeSpan } from "@/lib/persons/format";
import { toLayoutInput, type TreeData, type TreePerson } from "./model";

/*
  „Oś czasu rodziny” (specyfikacja 9.2): paski życia osób ułożone wg pokoleń (te same wiersze co na drzewie).
  Czysta funkcja — rok początku/końca paska i to, czy krawędź jest niepewna (data „ok.”, „przed”, brak daty).
*/

export type LifeBar = {
  id: string;
  name: string;
  sex: TreePerson["sex"];
  span: string;
  start: number;
  end: number;
  /** Początek / koniec niepewny (data przybliżona albo nieznana) — pasek wygaszany na krawędzi. */
  fuzzyStart: boolean;
  fuzzyEnd: boolean;
  living: boolean;
};

export type Generation = { index: number; bars: LifeBar[] };

/** Długość „domyślnego” odcinka, gdy znamy tylko jedną z dat (pasek z wygaszonym końcem). */
const STUB = 10;

export function lifeBars(tree: TreeData, now = new Date()): { generations: Generation[]; undated: TreePerson[]; min: number; max: number } {
  const year = now.getFullYear();
  let rows = new Map<string, number>();
  try {
    const layout = computeLayout(toLayoutInput(tree));
    rows = new Map(layout.nodes.filter((n) => n.kind === "person").map((n) => [n.personId!, n.row]));
  } catch {
    // Błąd układu (pętla pokoleń) — wszystko w jednym pokoleniu; drzewo i tak pokaże komunikat.
  }
  const collator = new Intl.Collator("pl");
  const byRow = new Map<number, LifeBar[]>();
  const undated: TreePerson[] = [];
  for (const p of tree.persons) {
    const b = p.birth?.date ?? null;
    const d = p.death?.date ?? null;
    const dead = !p.living;
    let start: number;
    let end: number;
    let fuzzyStart = !b || b.qualifier !== "dokladna";
    let fuzzyEnd = dead && (!d || d.qualifier !== "dokladna");
    if (b) {
      start = b.year;
      end = d ? (d.qualifier === "miedzy" && d.year2 ? d.year2 : d.year) : dead ? Math.min(start + STUB, year) : year;
    } else if (d) {
      end = d.qualifier === "miedzy" && d.year2 ? d.year2 : d.year;
      start = end - STUB;
      fuzzyStart = true;
    } else {
      undated.push(p);
      continue;
    }
    if (end < start) end = start;
    if (!dead) fuzzyEnd = false;
    const row = rows.get(p.id) ?? 0;
    const list = byRow.get(row) ?? [];
    list.push({
      id: p.id,
      name: displayName(p),
      sex: p.sex,
      span: lifeSpan({ birth: b, death: d, hasDeath: p.hasDeath }),
      start,
      end,
      fuzzyStart,
      fuzzyEnd,
      living: p.living,
    });
    byRow.set(row, list);
  }
  const generations = [...byRow.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([row, bars]) => ({ index: row + 1, bars: bars.sort((a, b) => a.start - b.start || collator.compare(a.name, b.name)) }));
  const all = generations.flatMap((g) => g.bars);
  const min = all.length ? Math.floor((Math.min(...all.map((b) => b.start)) - 5) / 10) * 10 : year - 100;
  const max = Math.ceil((year + 1) / 10) * 10;
  return { generations, undated: undated.sort((a, b) => collator.compare(displayName(a), displayName(b))), min, max };
}
