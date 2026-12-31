"use client";

import { useMemo } from "react";
import { useMyStart } from "@/components/tree/device-store";
import { bloodFrom, kinIndex, kinSummary, relationship, type BloodMap, type KinIndex } from "@/lib/kinship";
import type { TreeData } from "@/lib/tree/model";

/*
  „Dla Ciebie: …” — pokrewieństwo względem osoby wybranej na tym urządzeniu („Zacznij ode mnie”).
  Bez tego wyboru nic się nie pokazuje, więc strona nie zakłada, kto ją ogląda (decyzja właściciela z E2).
  Indeks i mapa krewnych liczone raz na wersję danych drzewa, nie przy każdej karcie.
*/

const indexes = new WeakMap<TreeData, KinIndex>();
const maps = new WeakMap<KinIndex, Map<string, BloodMap>>();

function kinFor(tree: TreeData, me: string): (id: string) => string | null {
  const index = indexes.get(tree) ?? kinIndex(tree);
  indexes.set(tree, index);
  if (!index.sex.has(me)) return () => null; // osoba usunięta z drzewa
  const known = maps.get(index) ?? new Map<string, BloodMap>();
  maps.set(index, known);
  const mine = known.get(me) ?? bloodFrom(index, me);
  known.set(me, mine);
  return (id) => (id === me ? "to Ty" : kinSummary(relationship(index, me, id, { a: mine })) || null);
}

/** `me` — wybrana osoba (null = nie wybrano); `kin(id)` — kim jest ta osoba dla niej (null = brak znanej relacji). */
export function useMyKin(tree: TreeData): { me: string | null; kin: (id: string) => string | null } {
  const [me] = useMyStart();
  return useMemo(() => ({ me, kin: me ? kinFor(tree, me) : () => null }), [tree, me]);
}
