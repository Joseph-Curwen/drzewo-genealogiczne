import { parentIndex } from "@/lib/fan";
import type { TreeData } from "./model";
import { bloodLine, type TreeIndex } from "./relations";

/*
  Kolory czterech gałęzi: każdy krewny osoby dostaje kolor tego z czworga jej dziadków, przez którego jest z nią
  spokrewniony (te same kolory co w wachlarzu: 0 i 1 — rodzice ojca, 2 i 3 — rodzice matki). Kto łączy kilka gałęzi (ojciec,
  rodzeństwo, sama osoba), ma kilka kolorów. Małżonkowie spoza rodziny — bez koloru.
*/

export type Branch = 0 | 1 | 2 | 3;
export type BranchHead = { branch: Branch; personId: string; role: string };
export type BranchColors = { personId: string; heads: BranchHead[]; of: Map<string, Branch[]> };

const ROLE = ["ojciec ojca", "matka ojca", "ojciec matki", "matka matki"] as const;

/** null — osoba nie ma wpisanych rodziców, więc nie ma czego kolorować. */
export function branchColors(tree: TreeData, index: TreeIndex, personId: string): BranchColors | null {
  const parents = parentIndex(tree);
  const own = parents.get(personId);
  if (!own) return null;
  const heads: BranchHead[] = [];
  for (const [side, parent] of [own.father, own.mother].entries()) {
    if (!parent) continue;
    const g = parents.get(parent);
    const pair = [g?.father, g?.mother];
    if (!pair[0] && !pair[1]) heads.push({ branch: (side * 2) as Branch, personId: parent, role: side ? "matka" : "ojciec" });
    pair.forEach((id, i) => id && heads.push({ branch: (side * 2 + i) as Branch, personId: id, role: ROLE[side * 2 + i]! }));
  }
  const of = new Map<string, Branch[]>();
  for (const h of heads) {
    const kin = new Set([h.personId, ...bloodLine(index, h.personId, "przodkowie")]);
    for (const a of [...kin]) for (const x of bloodLine(index, a, "potomkowie")) kin.add(x);
    for (const x of kin) of.set(x, [...(of.get(x) ?? []), h.branch]);
  }
  return { personId, heads, of };
}
