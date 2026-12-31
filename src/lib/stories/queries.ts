import { sql } from "drizzle-orm";
import type { Db } from "@/lib/db";
import type { Certainty } from "@/lib/curiosities/model";
import { fromRow, type DateQualifier } from "@/lib/dates";
import { loadMediaByIds } from "@/lib/media/queries";
import { displayName } from "@/lib/persons/format";
import { byDate, byNumber, type Story, type StoryKind, type StoryRef } from "./model";

type DateRow = {
  date_qualifier: DateQualifier | null;
  date_year: number | null;
  date_month: number | null;
  date_day: number | null;
  date2_year: number | null;
  date2_month: number | null;
  date2_day: number | null;
};
const DATE = sql`s.date_qualifier, s.date_year, s.date_month, s.date_day, s.date2_year, s.date2_month, s.date2_day`;
const dateOf = (r: DateRow) =>
  fromRow({ dateQualifier: r.date_qualifier, dateYear: r.date_year, dateMonth: r.date_month, dateDay: r.date_day, date2Year: r.date2_year, date2Month: r.date2_month, date2Day: r.date2_day });

/** Opowieści albo rozdziały (bez kosza) z osobami i plikami; `number` — tylko jeden. Opowieści wg daty, rozdziały wg numeru. */
export async function loadStories(database: Db, kind: StoryKind, number?: string): Promise<Story[]> {
  const rows = await database.execute<
    DateRow & {
      id: string;
      number: string;
      kind: StoryKind;
      title: string;
      body: string;
      source: string | null;
      certainty: Certainty;
      persons: { id: string; given_names: string[]; surname: string | null; birth_surname: string | null }[];
      files: { id: string; position: number }[];
    }
  >(sql`
    select s.id, s.number, s.kind, s.title, ${DATE}, s.body, s.source, s.certainty,
      coalesce((select json_agg(json_build_object('id', p.id, 'given_names', p.given_names, 'surname', p.surname, 'birth_surname', p.birth_surname) order by p.surname, p.id)
        from story_persons sp join persons p on p.id = sp.person_id and p.deleted_at is null where sp.story_id = s.id), '[]'::json) as persons,
      coalesce((select json_agg(json_build_object('id', sm.media_id, 'position', sm.position) order by sm.position, sm.id)
        from story_media sm where sm.story_id = s.id), '[]'::json) as files
    from stories s where s.deleted_at is null and s.kind = ${kind} ${number === undefined ? sql`` : sql`and s.number = ${number}`}`);
  const media = new Map((await loadMediaByIds(database, [...new Set(rows.flatMap((r) => r.files.map((f) => f.id)))])).map((m) => [m.id, m]));
  return rows
    .map((r): Story => ({
      id: r.id,
      number: r.number,
      kind: r.kind,
      title: r.title,
      date: dateOf(r),
      body: r.body,
      source: r.source,
      certainty: r.certainty,
      persons: r.persons.map((p) => ({ id: p.id, name: displayName({ givenNames: p.given_names, surname: p.surname, birthSurname: p.birth_surname }) })),
      files: r.files.flatMap((f) => (media.has(f.id) ? [{ n: f.position + 1, media: media.get(f.id)! }] : [])),
    }))
    .sort(kind === "rozdzial" ? byNumber : byDate);
}

export async function countStories(database: Db, kind: StoryKind): Promise<number> {
  const [row] = await database.execute<{ n: number }>(sql`select count(*)::int as n from stories where deleted_at is null and kind = ${kind}`);
  return row?.n ?? 0;
}

export type ChapterRef = StoryRef & { body: string; cover: string | null };

/** Spis rozdziałów: tytuł, daty, początek tekstu i miniatura pierwszego pliku. */
export async function loadChapters(database: Db): Promise<ChapterRef[]> {
  const rows = await database.execute<DateRow & { id: string; number: string; title: string; body: string; cover: string | null }>(sql`
    select s.id, s.number, s.title, ${DATE}, left(s.body, 1500) as body,
      (select m.id from story_media sm join media m on m.id = sm.media_id and m.deleted_at is null and m.thumb_path is not null
        where sm.story_id = s.id order by sm.position, sm.id limit 1) as cover
    from stories s where s.deleted_at is null and s.kind = 'rozdzial'`);
  return rows.map((r) => ({ id: r.id, number: r.number, kind: "rozdzial" as const, title: r.title, date: dateOf(r), body: r.body, cover: r.cover })).sort(byNumber);
}

/** Opowieści i rozdziały o tej osobie (karta osoby). */
export async function loadPersonStories(database: Db, personId: string): Promise<StoryRef[]> {
  const rows = await database.execute<DateRow & { id: string; number: string; kind: StoryKind; title: string }>(sql`
    select s.id, s.number, s.kind, s.title, ${DATE} from stories s
    where s.deleted_at is null and s.id in (select story_id from story_persons where person_id = ${personId})`);
  return rows.map((r) => ({ id: r.id, number: r.number, kind: r.kind, title: r.title, date: dateOf(r) })).sort(byDate);
}
