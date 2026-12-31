import { sql } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { fromRow, type DateQualifier } from "@/lib/dates";
import { displayName } from "@/lib/persons/format";
import type { GalleryItem } from "@/lib/gallery/model";
import type { PlaceFile } from "@/lib/map/place";
import { searchTerms } from "@/lib/search/normalize";
import type { MediaItem, MediaKind, MediaRegion, MediaText, Rect, TextSearch } from "./model";
import { textFragment } from "./text";

type Row = {
  id: string;
  kind: MediaKind;
  mime_type: string;
  caption: string | null;
  date_qualifier: DateQualifier | null;
  date_year: number | null;
  date_month: number | null;
  date_day: number | null;
  date2_year: number | null;
  date2_month: number | null;
  date2_day: number | null;
  place_id: string | null;
  place: string | null;
  event_id: string | null;
  width: number | null;
  height: number | null;
  page_count: number | null;
  thumb_path: string | null;
  source: string | null;
  source_url: string | null;
  has_text: boolean;
  created_at: string;
};

type TagRow = {
  id: string;
  media_id: string;
  person_id: string;
  face: Rect | null;
  given_names: string[];
  surname: string | null;
  birth_surname: string | null;
};

const COLS = sql`m.id, m.kind, m.mime_type, m.caption, m.date_qualifier, m.date_year, m.date_month, m.date_day,
  m.date2_year, m.date2_month, m.date2_day, m.place_id, pl.name as place, m.event_id, m.width, m.height,
  m.page_count, m.thumb_path, m.source, m.source_url, (m.transcription is not null or m.translation is not null) as has_text, m.created_at::text`;
/** Od najstarszych, bez daty na końcu. */
const OLDEST_FIRST = sql`m.date_year nulls last, m.date_month nulls first, m.date_day nulls first, m.created_at, m.id`;
const idList = (ids: string[]) => sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `);

/**
 * Pliki osoby: oznaczona na zdjęciu, plik przypięty do jej zdarzenia (np. nagrobek → pochówek)
 * albo dowód jej faktów (zdarzeń osoby i jej związków). Bez plików w koszu.
 */
export async function loadPersonMedia(database: Db, personId: string, unionIds: string[]): Promise<MediaItem[]> {
  const unions = unionIds.length ? sql.join(unionIds.map((id) => sql`${id}::uuid`), sql`, `) : sql`null::uuid`;
  const rows = await database.execute<Row>(sql`
    with my_events as (
      select id from events where deleted_at is null and (person_id = ${personId} or union_id in (${unions}))
    )
    select ${COLS}
    from media m left join places pl on pl.id = m.place_id and pl.deleted_at is null
    where m.deleted_at is null and (
      m.id in (select media_id from media_tags where person_id = ${personId})
      or m.event_id in (select id from my_events)
      or m.id in (select media_id from citations where media_id is not null and (
        person_id = ${personId} or union_id in (${unions}) or event_id in (select id from my_events)))
    )
    order by ${OLDEST_FIRST}`);
  return withTags(database, rows);
}

/** Pliki o podanych id (np. dokumenty do wyboru jako dowód). */
export async function loadMediaByIds(database: Db, ids: string[]): Promise<MediaItem[]> {
  if (!ids.length) return [];
  const rows = await database.execute<Row>(sql`
    select ${COLS}
    from media m left join places pl on pl.id = m.place_id and pl.deleted_at is null
    where m.deleted_at is null and m.id in (${idList(ids)})
    order by m.created_at desc`);
  return withTags(database, rows);
}

async function withTags(database: Db, rows: Row[]): Promise<MediaItem[]> {
  const ids = rows.map((r) => r.id);
  if (!ids.length) return [];
  const [tags, regions] = await Promise.all([
    database.execute<TagRow>(sql`
        select t.id, t.media_id, t.person_id, t.face, p.given_names, p.surname, p.birth_surname
        from media_tags t join persons p on p.id = t.person_id and p.deleted_at is null
        where t.media_id in (${idList(ids)})
        order by coalesce((t.face ->> 'x')::float, 2), t.created_at`),
    database.execute<{ media_id: string; id: string; label: string; rect: Rect; position: number }>(sql`
        select media_id, id, label, rect, position from media_regions
        where media_id in (${idList(ids)}) order by position, created_at, id`),
  ]);
  const regionsOf = new Map<string, MediaRegion[]>();
  for (const { media_id, ...r } of regions) regionsOf.set(media_id, [...(regionsOf.get(media_id) ?? []), r]);
  const byMedia = new Map<string, TagRow[]>();
  for (const t of tags) byMedia.set(t.media_id, [...(byMedia.get(t.media_id) ?? []), t]);
  return rows.map((r) => {
    const dateRow = {
      dateQualifier: r.date_qualifier,
      dateYear: r.date_year,
      dateMonth: r.date_month,
      dateDay: r.date_day,
      date2Year: r.date2_year,
      date2Month: r.date2_month,
      date2Day: r.date2_day,
    };
    return {
      id: r.id,
      kind: r.kind,
      mimeType: r.mime_type,
      caption: r.caption,
      date: fromRow(dateRow),
      dateRow,
      source: r.source,
      sourceUrl: r.source_url,
      placeId: r.place_id,
      place: r.place,
      eventId: r.event_id,
      width: r.width,
      height: r.height,
      pageCount: r.page_count,
      hasThumb: !!r.thumb_path,
      hasText: r.has_text,
      tags: (byMedia.get(r.id) ?? [])
        .map((t) => ({
          id: t.id,
          personId: t.person_id,
          name: displayName({ givenNames: t.given_names, surname: t.surname, birthSurname: t.birth_surname }),
          shortName: t.given_names[0] ?? t.surname ?? "N.N.",
          face: t.face,
        })),
      regions: regionsOf.get(r.id) ?? [],
    };
  });
}

/** Wszystkie dokumenty (do wyboru „istniejący dokument” przy dodawaniu dowodu). */
export async function listDocuments(database: Db): Promise<MediaItem[]> {
  const rows = await database.execute<{ id: string }>(sql`
    select id from media where deleted_at is null and (kind = 'dokument' or mime_type = 'application/pdf')
    order by created_at desc`);
  return loadMediaByIds(database, rows.map((r) => r.id));
}

/**
 * Galeria rodzinna: wszystkie pliki drzewa (bez kosza), od najstarszych, bez daty na końcu. `personIds` — osoby
 * oznaczone, osoby ze zdarzenia, do którego plik jest przypięty, i te, których faktów dowodzi (przy związku oboje partnerzy).
 */
export async function loadGallery(database: Db): Promise<GalleryItem[]> {
  const [rows, people] = await Promise.all([
    database.execute<Row>(sql`
      select ${COLS}
      from media m left join places pl on pl.id = m.place_id and pl.deleted_at is null
      where m.deleted_at is null
      order by ${OLDEST_FIRST}`),
    database.execute<{ media_id: string; person_id: string }>(sql`
      with subjects as (
        select id as media_id, event_id, null::uuid as person_id, null::uuid as union_id from media where event_id is not null
        union all
        select media_id, event_id, person_id, union_id from citations where media_id is not null
      ), resolved as (
        select s.media_id, coalesce(s.person_id, e.person_id) as person_id, coalesce(s.union_id, e.union_id) as union_id
        from subjects s left join events e on e.id = s.event_id and e.deleted_at is null
      ), linked as (
        select media_id, person_id from media_tags
        union select media_id, person_id from resolved
        union select r.media_id, unnest(array[u.partner_a_id, u.partner_b_id])
          from resolved r join unions u on u.id = r.union_id and u.deleted_at is null
      )
      select l.media_id, l.person_id from linked l join persons p on p.id = l.person_id and p.deleted_at is null
      order by l.media_id, p.birth_surname, p.surname, p.id`),
  ]);
  const byMedia = new Map<string, string[]>();
  for (const r of people) byMedia.set(r.media_id, [...(byMedia.get(r.media_id) ?? []), r.person_id]);
  return (await withTags(database, rows)).map((m) => ({ ...m, personIds: byMedia.get(m.id) ?? [] }));
}

/**
 * Pliki związane z miejscami (panel mapy): opisane miejscem, przypięte do zdarzenia, które się tam odbyło, albo będące
 * jego dowodem. Bez kosza, od najstarszych.
 */
export async function loadPlaceFiles(database: Db, placeIds: string[]): Promise<PlaceFile[]> {
  if (!placeIds.length) return [];
  const rows = await database.execute<Row & { event_ids: string[] | null }>(sql`
    with here as (
      select id from events where deleted_at is null and place_id in (${idList(placeIds)})
    ), linked as (
      select id as media_id, event_id from media where event_id in (select id from here)
      union select media_id, event_id from citations where media_id is not null and event_id in (select id from here)
    )
    select ${COLS}, (select array_agg(l.event_id::text order by l.event_id) from linked l where l.media_id = m.id) as event_ids
    from media m left join places pl on pl.id = m.place_id and pl.deleted_at is null
    where m.deleted_at is null and (m.place_id in (${idList(placeIds)}) or m.id in (select media_id from linked))
    order by ${OLDEST_FIRST}`);
  const events = new Map(rows.map((r) => [r.id, r.event_ids ?? []]));
  return (await withTags(database, rows)).map((m) => ({ ...m, eventIds: events.get(m.id) ?? [] }));
}

/** Przepisana treść jednego pliku (bez kosza). */
export async function loadText(database: Db, id: string): Promise<MediaText | null> {
  const [row] = await database.execute<MediaText>(sql`select transcription, translation from media where id = ${id} and deleted_at is null`);
  return row ? { transcription: row.transcription, translation: row.translation } : null;
}

/** Ile urywków treści odsyłamy najwyżej (częste słowo bywa w setkach dokumentów). */
const MAX_FRAGMENTS = 200;

/** Słowo → pliki, w których treści występuje (bez polskich znaków), i urywek z pierwszym trafieniem najdłuższego słowa. */
export async function searchTexts(database: Db, query: string): Promise<TextSearch> {
  const terms = [...new Set(searchTerms(query))];
  if (!terms.length) return { terms, hits: {}, fragments: {} };
  const rows = await database.execute<{ id: string } & Record<string, boolean>>(sql`
    with t as (
      select id, drzewo_normalize(concat_ws(' ', translation, transcription)) as body from media
      where deleted_at is null and (transcription is not null or translation is not null)
    ), f as (
      select id, ${sql.join(terms.map((x, i) => sql`position(${x}::text in body) > 0 as ${sql.identifier(`t${i}`)}`), sql`, `)} from t
    )
    select * from f where ${sql.join(terms.map((_, i) => sql.identifier(`t${i}`)), sql` or `)}`);
  const hits = Object.fromEntries(terms.map((x, i) => [x, rows.filter((r) => r[`t${i}`]).map((r) => r.id)]));
  const longest = terms.reduce((a, b) => (b.length > a.length ? b : a));
  const ids = hits[longest]!.slice(0, MAX_FRAGMENTS);
  const texts = ids.length
    ? await database.execute<{ id: string } & MediaText>(sql`select id, transcription, translation from media where id in (${sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `)})`)
    : [];
  const fragments: Record<string, string> = {};
  for (const t of texts) {
    const part = textFragment(t.translation ?? "", [longest]) ?? textFragment(t.transcription ?? "", [longest]);
    if (part) fragments[t.id] = part;
  }
  return { terms, hits, fragments };
}
