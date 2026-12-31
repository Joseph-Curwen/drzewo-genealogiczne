import { sql } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { fromRow, type DateQualifier, type FuzzyDate } from "@/lib/dates";
import { getSettings } from "@/lib/settings";
import { isLiving, type TreeChild, type TreeData, type TreePerson, type TreeUnion } from "./model";
import { numberUnions } from "./union-order";

type DateCols = {
  q: DateQualifier | null;
  y: number | null;
  m: number | null;
  d: number | null;
  y2: number | null;
  m2: number | null;
  d2: number | null;
};
const date = (c: DateCols): FuzzyDate | null =>
  fromRow({ dateQualifier: c.q, dateYear: c.y, dateMonth: c.m, dateDay: c.d, date2Year: c.y2, date2Month: c.m2, date2Day: c.d2 });

const dateSql = (alias: string) =>
  sql.raw(
    `jsonb_build_object('q', ${alias}.date_qualifier, 'y', ${alias}.date_year, 'm', ${alias}.date_month, 'd', ${alias}.date_day, ` +
      `'y2', ${alias}.date2_year, 'm2', ${alias}.date2_month, 'd2', ${alias}.date2_day)`,
  );

type PersonRow = {
  id: string;
  given_names: string[];
  surname: string | null;
  birth_surname: string | null;
  other_surnames: string[];
  nickname: string | null;
  sex: "M" | "K" | "N";
  occupation: string | null;
  living_override: boolean | null;
  b_date: DateCols | null;
  b_place: string | null;
  b_type: string | null;
  d_date: DateCols | null;
  d_place: string | null;
  d_type: string | null;
  has_death: boolean;
  photo_id: string | null;
  photo_crop: { x: number; y: number; w: number; h: number } | null;
  curiosities: number;
};

/** Całe drzewo (bez usuniętych) jednym zestawem zapytań — 500 osób to ułamek sekundy. */
export async function loadTree(database: Db): Promise<TreeData> {
  const [personRows, unionRows, childRows, settings, guardRows] = await Promise.all([
    database.execute<PersonRow>(sql`
      select p.id, p.given_names, p.surname, p.birth_surname, p.other_surnames, p.nickname, p.sex, p.occupation, p.living_override,
        case when b.id is null then null else ${dateSql("b")} end as b_date, bp.name as b_place, b.type as b_type,
        case when d.id is null then null else ${dateSql("d")} end as d_date, dp.name as d_place, d.type as d_type,
        (d.id is not null) as has_death,
        ph.id as photo_id, p.profile_crop as photo_crop,
        (select count(*)::int from curiosity_persons cp join curiosities c on c.id = cp.curiosity_id and c.deleted_at is null where cp.person_id = p.id) as curiosities
      from persons p
      left join media ph on ph.id = p.profile_media_id and ph.deleted_at is null and ph.thumb_path is not null
      left join lateral (
        select * from events e where e.person_id = p.id and e.deleted_at is null and e.type in ('urodzenie', 'chrzest')
        order by (e.type = 'urodzenie') desc, e.date_sort_key nulls last limit 1
      ) b on true
      left join places bp on bp.id = b.place_id and bp.deleted_at is null
      left join lateral (
        select * from events e where e.person_id = p.id and e.deleted_at is null and e.type in ('smierc', 'pochowek')
        order by (e.type = 'smierc') desc, e.date_sort_key nulls last limit 1
      ) d on true
      left join places dp on dp.id = d.place_id and dp.deleted_at is null
      where p.deleted_at is null`),
    database.execute<{
      id: string;
      partner_a_id: string | null;
      partner_b_id: string | null;
      type: TreeUnion["type"];
      order_a: number;
      order_b: number;
      end_reason: TreeUnion["endReason"];
      start: DateCols | null;
      end_event: DateCols | null;
    }>(sql`
      select u.id,
        case when pa.id is null then null else u.partner_a_id end as partner_a_id,
        case when pb.id is null then null else u.partner_b_id end as partner_b_id,
        u.type, u.order_a, u.order_b, u.end_reason,
        (select ${dateSql("e")} from events e where e.union_id = u.id and e.deleted_at is null and e.type in ('slub', 'slub_cywilny', 'slub_koscielny')
          order by e.date_sort_key nulls last limit 1) as start,
        (select ${dateSql("e")} from events e where e.union_id = u.id and e.deleted_at is null and e.type in ('rozwod', 'separacja')
          order by e.date_sort_key nulls last limit 1) as end_event
      from unions u
      left join persons pa on pa.id = u.partner_a_id and pa.deleted_at is null
      left join persons pb on pb.id = u.partner_b_id and pb.deleted_at is null
      where u.deleted_at is null and (pa.id is not null or pb.id is not null)`),
    database.execute<{
      id: string;
      union_id: string;
      child_id: string;
      relation: TreeChild["relation"];
      is_primary: boolean;
      birth_order: number | null;
    }>(sql`
      select uc.id, uc.union_id, uc.child_id, uc.relation, uc.is_primary, uc.birth_order
      from union_children uc
      join unions u on u.id = uc.union_id and u.deleted_at is null
      join persons c on c.id = uc.child_id and c.deleted_at is null`),
    getSettings(database, ["family_name", "start_person_id"]),
    database.execute<{ id: string; child_id: string; guardian_id: string }>(sql`
      select g.id, g.child_id, g.guardian_id from guardianships g
      join persons c on c.id = g.child_id and c.deleted_at is null
      join persons p on p.id = g.guardian_id and p.deleted_at is null
      order by g.id`),
  ]);

  const persons: TreePerson[] = personRows.map((r) => {
    const birth = r.b_date ? date(r.b_date) : null;
    const death = r.d_date ? date(r.d_date) : null;
    return {
      id: r.id,
      givenNames: r.given_names,
      surname: r.surname,
      birthSurname: r.birth_surname,
      otherSurnames: r.other_surnames,
      nickname: r.nickname,
      sex: r.sex,
      occupation: r.occupation,
      birth: r.b_date ? { date: birth, place: r.b_place, ...(r.b_type === "chrzest" ? { substitute: true as const } : {}) } : null,
      death: r.d_date ? { date: death, place: r.d_place, ...(r.d_type === "pochowek" ? { substitute: true as const } : {}) } : null,
      hasDeath: r.has_death,
      living: isLiving(r.living_override, birth?.year ?? null, r.has_death),
      photo: r.photo_id ? { mediaId: r.photo_id, crop: r.photo_crop } : null,
      ...(r.curiosities ? { curiosities: r.curiosities } : {}),
    };
  });
  const byId = new Map(persons.map((p) => [p.id, p]));
  const personIds = new Set(byId.keys());

  const unions: TreeUnion[] = unionRows.map((r) => {
    let end: FuzzyDate | null = r.end_event ? date(r.end_event) : null;
    if (!end && r.end_reason === "smierc") {
      const deaths = [r.partner_a_id, r.partner_b_id]
        .map((id) => (id ? byId.get(id)?.death?.date : null))
        .filter((d): d is FuzzyDate => !!d)
        .sort((a, b) => a.year - b.year);
      end = deaths[0] ?? null;
    }
    return {
      id: r.id,
      partnerA: r.partner_a_id,
      partnerB: r.partner_b_id,
      type: r.type,
      orderA: r.order_a,
      orderB: r.order_b,
      endReason: r.end_reason,
      start: r.start ? date(r.start) : null,
      end,
    };
  });

  const children: TreeChild[] = childRows
    .filter((r) => personIds.has(r.child_id))
    .map((r) => ({ id: r.id, unionId: r.union_id, childId: r.child_id, relation: r.relation, isPrimary: r.is_primary, birthOrder: r.birth_order }));

  // Numery związków z dat (wcześniejszy = 1.), nie z kolejności zapisu.
  const numbered = numberUnions({ persons, unions, children });

  const cmp = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  persons.sort(cmp);
  numbered.sort(cmp);
  children.sort((a, b) => (a.unionId + a.childId < b.unionId + b.childId ? -1 : 1));

  const guardianships = guardRows.map((r) => ({ id: r.id, childId: r.child_id, guardianId: r.guardian_id }));
  return { persons, unions: numbered, children, guardianships, familyName: settings.family_name ?? null, startPersonId: settings.start_person_id ?? null };
}
