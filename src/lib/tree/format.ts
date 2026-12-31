import { formatPl, type FuzzyDate } from "@/lib/dates";
import { UNION_TYPE_LABEL } from "@/lib/labels";
import type { TreePerson, TreeUnion } from "./model";

const yearText = (d: FuzzyDate) => (d.qualifier === "dokladna" || d.qualifier === "miedzy" ? String(d.year) : formatPl({ ...d, month: null, day: null }));

/**
 * Opis związku do podpowiedzi przy punkcie związku: „1. małżeństwo · 1920–1935 (zm. żony)”, „związek nieformalny”,
 * „2. małżeństwo · od 1983”. `label` = numer związku z punktu widzenia osoby, która ma ich kilka.
 */
export function unionSummary(u: TreeUnion, persons: Map<string, TreePerson>, label: number | null): string {
  const type = u.type === "nieznany" ? "rodzic nieznany" : UNION_TYPE_LABEL[u.type];
  const head = label ? `${label}. ${type}` : type.charAt(0).toUpperCase() + type.slice(1);
  let span = "";
  if (u.start && u.end) span = `${yearText(u.start)}–${yearText(u.end)}`;
  else if (u.start) span = `od ${yearText(u.start)}`;
  else if (u.end) span = `do ${yearText(u.end)}`;

  let reason = "";
  if (u.endReason === "rozwod") reason = "rozwód";
  else if (u.endReason === "separacja") reason = "separacja";
  else if (u.endReason === "smierc" && u.end) {
    const died = [u.partnerA, u.partnerB]
      .map((id) => (id ? persons.get(id) : undefined))
      .find((p) => p?.death?.date && p.death.date.year === u.end!.year);
    if (died) reason = died.sex === "K" ? "zm. żony" : died.sex === "M" ? "zm. męża" : "śmierć";
  }
  return [head, [span, reason ? `(${reason})` : ""].filter(Boolean).join(" ")].filter(Boolean).join(" · ");
}
