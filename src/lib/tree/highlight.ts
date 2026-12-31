import type { LayoutEdge } from "@/lib/layout";

/*
  Linie wybranej osoby na drzewie: do rodziców (także z drugiej rodziny — adopcja), do partnerów i do dzieci.
  Bez linii do rodzeństwa i do dalszych krewnych — to ma odpowiadać na pytanie „kto jest czyj” przy jednej karcie.
*/

type Edge = Pick<LayoutEdge, "id" | "kind" | "unionId" | "nodeId">;

/** Id linii i związków, które dotyczą bezpośrednio tej osoby. */
export function linesOf(edges: readonly Edge[], personId: string | null): { edges: Set<string>; unions: Set<string> } {
  const own = new Set<string>(); // związki, w których jest partnerem
  const parents = new Set<string>(); // związki, z których pochodzi
  if (personId) for (const e of edges) if (e.nodeId === personId) (e.kind === "partner" ? own : parents).add(e.unionId);
  const lit = new Set<string>();
  for (const e of edges) {
    if (own.has(e.unionId) || (parents.has(e.unionId) && (e.kind === "partner" || e.nodeId === personId))) lit.add(e.id);
  }
  return { edges: lit, unions: new Set([...own, ...parents]) };
}
