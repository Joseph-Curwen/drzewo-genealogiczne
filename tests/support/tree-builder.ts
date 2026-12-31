import type { FuzzyDate } from "../../src/lib/dates";
import type { TreeChild, TreeData, TreePerson, TreeUnion } from "../../src/lib/tree/model";

/** Krótki zapis daty w testach: 1900, "1900-03-12", "ok. 1900", "przed 1900". */
export function d(input: number | string | null | undefined): FuzzyDate | null {
  if (input == null) return null;
  if (typeof input === "number") return { qualifier: "dokladna", year: input };
  const m = /^(ok\. |przed |po )?(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/.exec(input);
  if (!m) throw new Error(`Zła data w teście: ${input}`);
  const qualifier = m[1] === "ok. " ? "ok" : m[1] === "przed " ? "przed" : m[1] === "po " ? "po" : "dokladna";
  return { qualifier, year: Number(m[2]), month: m[3] ? Number(m[3]) : null, day: m[4] ? Number(m[4]) : null };
}

type PersonOpts = { sex?: TreePerson["sex"]; birth?: number | string | null; death?: number | string | null; name?: string; surname?: string; birthSurname?: string; birthPlace?: string; living?: boolean; baptism?: boolean };

/** Osoba do testów; imię domyślnie = id. */
export function person(id: string, o: PersonOpts = {}): TreePerson {
  const birth = d(o.birth);
  const death = d(o.death);
  return {
    id,
    givenNames: [o.name ?? id],
    surname: o.surname ?? "Testowy",
    birthSurname: o.birthSurname ?? null,
    otherSurnames: [],
    nickname: null,
    sex: o.sex ?? "N",
    occupation: null,
    birth: birth || o.birthPlace ? { date: birth, place: o.birthPlace ?? null, ...(o.baptism ? { substitute: true as const } : {}) } : null,
    death: death ? { date: death, place: null } : null,
    hasDeath: !!death,
    living: o.living ?? !death,
    photo: null,
  };
}

export function union(id: string, a: string | null, b: string | null, o: { start?: number | string; end?: number | string; type?: TreeUnion["type"]; endReason?: TreeUnion["endReason"] } = {}): TreeUnion {
  return { id, partnerA: a, partnerB: b, type: o.type ?? "malzenstwo", orderA: 1, orderB: 1, endReason: o.endReason ?? null, start: d(o.start), end: d(o.end) };
}

export function child(unionId: string, childId: string, relation: TreeChild["relation"] = "biologiczne", isPrimary = true): TreeChild {
  return { id: `${unionId}-${childId}`, unionId, childId, relation, isPrimary, birthOrder: null };
}

export function tree(persons: TreePerson[], unions: TreeUnion[] = [], children: TreeChild[] = []): TreeData {
  return { persons, unions, children, guardianships: [], familyName: null };
}
