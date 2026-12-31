import { sql } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { fromRow, type DateQualifier } from "@/lib/dates";
import type { MapEvent } from "./model";

type Row = {
  id: string;
  type: string;
  custom_label: string | null;
  person_id: string | null;
  union_id: string | null;
  partner_a_id: string | null;
  partner_b_id: string | null;
  date_qualifier: DateQualifier | null;
  date_year: number | null;
  date_month: number | null;
  date_day: number | null;
  date2_year: number | null;
  date2_month: number | null;
  date2_day: number | null;
  place_id: string | null;
  place_name: string | null;
  place_kind: string | null;
  place_details: string | null;
  lat: number | null;
  lng: number | null;
  cemetery_section: string | null;
  grave_row: string | null;
  grave_number: string | null;
  grave_lat: number | null;
  grave_lng: number | null;
};

/**
 * Zdarzenia do mapy: wszystkie ze współrzędnymi (miejsca albo GPS grobu) + każdy pochówek (lista grobów, także bez GPS).
 * Bez usuniętych zdarzeń, osób, związków i miejsc.
 */
export async function loadMapEvents(database: Db): Promise<MapEvent[]> {
  const rows = await database.execute<Row>(sql`
    select e.id, e.type, e.custom_label, e.person_id, e.union_id,
      case when pa.id is null then null else u.partner_a_id end as partner_a_id,
      case when pb.id is null then null else u.partner_b_id end as partner_b_id,
      e.date_qualifier, e.date_year, e.date_month, e.date_day, e.date2_year, e.date2_month, e.date2_day,
      pl.id as place_id, pl.name as place_name, pl.kind as place_kind, pl.details as place_details, pl.lat, pl.lng,
      e.cemetery_section, e.grave_row, e.grave_number, e.grave_lat, e.grave_lng
    from events e
    left join persons p on p.id = e.person_id
    left join unions u on u.id = e.union_id and u.deleted_at is null
    left join persons pa on pa.id = u.partner_a_id and pa.deleted_at is null
    left join persons pb on pb.id = u.partner_b_id and pb.deleted_at is null
    left join places pl on pl.id = e.place_id and pl.deleted_at is null
    where e.deleted_at is null
      and ((e.person_id is not null and p.deleted_at is null) or (e.union_id is not null and (pa.id is not null or pb.id is not null)))
      and ((pl.lat is not null and pl.lng is not null) or (e.grave_lat is not null and e.grave_lng is not null) or e.type = 'pochowek')
    order by e.date_sort_key nulls last, e.id`);

  return rows.map((r) => {
    const graveGps = r.type === "pochowek" && r.grave_lat != null && r.grave_lng != null;
    const lat = graveGps ? r.grave_lat : r.lat;
    const lng = graveGps ? r.grave_lng : r.lng;
    return {
      id: r.id,
      type: r.type,
      customLabel: r.custom_label,
      personIds: r.person_id ? [r.person_id] : [r.partner_a_id, r.partner_b_id].filter((x): x is string => !!x),
      unionId: r.union_id,
      date: fromRow({
        dateQualifier: r.date_qualifier,
        dateYear: r.date_year,
        dateMonth: r.date_month,
        dateDay: r.date_day,
        date2Year: r.date2_year,
        date2Month: r.date2_month,
        date2Day: r.date2_day,
      }),
      place: r.place_id ? { id: r.place_id, name: r.place_name!, kind: r.place_kind!, details: r.place_details } : null,
      lat: lat ?? null,
      lng: lng ?? null,
      grave: r.type === "pochowek" ? { section: r.cemetery_section, row: r.grave_row, number: r.grave_number, gps: graveGps } : null,
    };
  });
}
