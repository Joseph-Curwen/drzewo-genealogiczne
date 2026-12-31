import { sortKey } from "../../src/lib/dates";
import type { LayoutInput } from "../../src/lib/layout";
import type { SeedRows } from "../../src/lib/seed";
import type { TreeData } from "../../src/lib/tree/model";

/** Dane w formacie wierszy seeda → wejście algorytmu układu (testy i skrypty). */
export function layoutInputFromSeed(rows: SeedRows): LayoutInput {
  const birth = new Map<string, number | null>();
  for (const e of rows.events) {
    if (e.type !== "urodzenie" || !e.person_id) continue;
    birth.set(
      e.person_id as string,
      sortKey(
        e.date_year
          ? { qualifier: e.date_qualifier as "dokladna", year: e.date_year as number, month: e.date_month as number | null, day: e.date_day as number | null }
          : null,
      ),
    );
  }
  return {
    persons: rows.persons.map((p) => ({ id: p.id as string, sex: p.sex as "M" | "K" | "N", birthKey: birth.get(p.id as string) ?? null })),
    unions: rows.unions.map((u) => ({
      id: u.id as string,
      partnerA: (u.partner_a_id as string | null) ?? null,
      partnerB: (u.partner_b_id as string | null) ?? null,
      orderA: u.order_a as number,
      orderB: u.order_b as number,
    })),
    children: rows.union_children.map((c) => ({
      id: c.id as string,
      unionId: c.union_id as string,
      childId: c.child_id as string,
      isPrimary: c.is_primary as boolean,
      birthOrder: (c.birth_order as number | null) ?? null,
    })),
  };
}

/** Wiersze seeda → `TreeData` (tylko pola potrzebne do relacji i zwijania; bez dat i miejsc). */
export function treeFromSeed(rows: SeedRows): TreeData {
  return {
    persons: rows.persons.map((p) => ({
      id: p.id as string,
      givenNames: p.given_names as string[],
      surname: (p.surname as string | null) ?? null,
      birthSurname: (p.birth_surname as string | null) ?? null,
      otherSurnames: (p.other_surnames as string[]) ?? [],
      nickname: (p.nickname as string | null) ?? null,
      sex: p.sex as "M" | "K" | "N",
      occupation: null,
      birth: null,
      death: null,
      hasDeath: false,
      living: true,
      photo: null,
    })),
    unions: rows.unions.map((u) => ({
      id: u.id as string,
      partnerA: (u.partner_a_id as string | null) ?? null,
      partnerB: (u.partner_b_id as string | null) ?? null,
      type: u.type as TreeData["unions"][number]["type"],
      orderA: u.order_a as number,
      orderB: u.order_b as number,
      endReason: (u.end_reason as TreeData["unions"][number]["endReason"]) ?? null,
      start: null,
      end: null,
    })),
    children: rows.union_children.map((c) => ({
      id: c.id as string,
      unionId: c.union_id as string,
      childId: c.child_id as string,
      relation: c.relation as TreeData["children"][number]["relation"],
      isPrimary: c.is_primary as boolean,
      birthOrder: (c.birth_order as number | null) ?? null,
    })),
    guardianships: (rows.guardianships ?? []).map((g) => ({ id: g.id as string, childId: g.child_id as string, guardianId: g.guardian_id as string })),
    familyName: null,
  };
}
