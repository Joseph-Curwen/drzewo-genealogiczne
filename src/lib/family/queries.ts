import { sql } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { fromRow, type DateQualifier, type FuzzyDate } from "@/lib/dates";

export type UnionEvent = { id: string; type: string; customLabel: string | null; date: FuzzyDate | null; place: string | null; description: string | null };

/** Zdarzenia związku (ślub, rozwód…) z miejscem — do karty rodziny. Bez usuniętych. */
export async function loadUnionEvents(database: Db, unionId: string): Promise<UnionEvent[]> {
  const rows = await database.execute<{
    id: string;
    type: string;
    custom_label: string | null;
    date_qualifier: DateQualifier | null;
    date_year: number | null;
    date_month: number | null;
    date_day: number | null;
    date2_year: number | null;
    date2_month: number | null;
    date2_day: number | null;
    place: string | null;
    description: string | null;
  }>(sql`
    select e.id, e.type, e.custom_label, e.date_qualifier, e.date_year, e.date_month, e.date_day, e.date2_year, e.date2_month, e.date2_day,
      pl.name as place, e.description
    from events e
    left join places pl on pl.id = e.place_id and pl.deleted_at is null
    where e.union_id = ${unionId} and e.deleted_at is null
    order by e.date_sort_key nulls last, e.id`);
  return rows.map((r) => ({
    id: r.id,
    type: r.type,
    customLabel: r.custom_label,
    date: fromRow({ dateQualifier: r.date_qualifier, dateYear: r.date_year, dateMonth: r.date_month, dateDay: r.date_day, date2Year: r.date2_year, date2Month: r.date2_month, date2Day: r.date2_day }),
    place: r.place,
    description: r.description,
  }));
}
