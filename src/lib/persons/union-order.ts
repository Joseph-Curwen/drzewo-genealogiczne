import { sql } from "drizzle-orm";
import { fromRow, type DateQualifier, type FuzzyDate } from "@/lib/dates";
import type { Db } from "@/lib/db";
import { orderUnions, type UnionTiming } from "@/lib/tree/union-order";

type DateJson = { q: DateQualifier | null; y: number | null; m: number | null; d: number | null; y2: number | null; m2: number | null; d2: number | null };
const date = (r: DateJson | null): FuzzyDate | null =>
  r ? fromRow({ dateQualifier: r.q, dateYear: r.y, dateMonth: r.m, dateDay: r.d, date2Year: r.y2, date2Month: r.m2, date2Day: r.d2 }) : null;

const json = sql.raw(`json_build_object('q', e.date_qualifier, 'y', e.date_year, 'm', e.date_month, 'd', e.date_day, 'y2', e.date2_year, 'm2', e.date2_month, 'd2', e.date2_day)`);

/** Miejsce każdego związku osoby (0 = pierwszy) — ta sama reguła co numery na drzewie (`numberUnions`). */
export async function loadUnionOrder(database: Db, personId: string): Promise<Map<string, number>> {
  const rows = await database.execute<{ id: string; ord: number; start: DateJson | null; first_child: DateJson | null; before: DateJson[] | null; births: DateJson[] | null }>(sql`
    select u.id, case when u.partner_a_id = ${personId} then u.order_a else u.order_b end as ord,
      (select ${json} from events e where e.union_id = u.id and e.deleted_at is null and e.type in ('slub', 'slub_cywilny', 'slub_koscielny')
        order by e.date_sort_key nulls last limit 1) as start,
      (select ${json} from union_children uc
        join persons c on c.id = uc.child_id and c.deleted_at is null
        join events e on e.person_id = c.id and e.deleted_at is null and e.type in ('urodzenie', 'chrzest') and e.date_year is not null
        where uc.union_id = u.id and uc.relation = 'biologiczne' order by e.date_sort_key limit 1) as first_child,
      (select json_agg(${json}) from events e where e.deleted_at is null and e.date_year is not null and (
        (e.union_id = u.id and e.type in ('rozwod', 'separacja')) or (e.person_id in (u.partner_a_id, u.partner_b_id) and e.type in ('smierc', 'pochowek')))) as before,
      (select json_agg(${json}) from events e where e.deleted_at is null and e.date_year is not null
        and e.person_id in (u.partner_a_id, u.partner_b_id) and e.type in ('urodzenie', 'chrzest')) as births
    from unions u where u.deleted_at is null and (u.partner_a_id = ${personId} or u.partner_b_id = ${personId})`);
  const timing = rows.map((r): UnionTiming => ({
    id: r.id,
    order: r.ord,
    start: date(r.start),
    firstChild: date(r.first_child),
    before: (r.before ?? []).map(date),
    births: (r.births ?? []).map(date),
  }));
  return new Map(orderUnions(timing).map((id, i) => [id, i]));
}
