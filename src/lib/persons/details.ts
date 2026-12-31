import { sql } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { fromRow, type DateQualifier, type FuzzyDate } from "@/lib/dates";
import type { MediaItem, ProfilePhoto, Rect } from "@/lib/media/model";
import { loadPersonMedia } from "@/lib/media/queries";
import { loadCuriosities, type Curiosity } from "@/lib/curiosities/queries";
import { hideCodes } from "@/lib/links/codes";
import type { Links } from "@/lib/links/links";
import { loadLinks } from "@/lib/links/queries";
import type { StoryRef } from "@/lib/stories/model";
import { loadPersonStories } from "@/lib/stories/queries";
import { isLiving } from "@/lib/tree/model";
import { displayName } from "./format";
import { certaintyOf, readNote, type ParentRole } from "./note";
import { loadUnionOrder } from "./union-order";

/*
  Szczegóły osoby do karty (zakładki: Informacje, Oś czasu, Zdjęcia, Dokumenty [z linkami], Grób).
  Rodzeństwo (także przyrodnie) wyliczane ze związków rodziców — nie jest zapisane.
*/

export type PersonRef = { id: string; name: string; sex: "M" | "K" | "N"; birthYear: number | null };

export type DetailEvent = {
  id: string;
  type: string;
  customLabel: string | null;
  date: FuzzyDate | null;
  place: string | null;
  description: string | null;
  /** Liczba dowodów (akt, link, zdjęcie) potwierdzających zdarzenie. */
  citations: number;
  /** Punkt na mini-mapie życia: GPS grobu (pochówek) albo współrzędne miejsca. */
  lat: number | null;
  lng: number | null;
};

/** Zdarzenia rodziny na osi czasu osoby (specyfikacja 9.2): narodziny dzieci, śmierć rodziców i partnerów. */
export type FamilyEvent = {
  kind: "narodziny-dziecka" | "smierc-rodzica" | "smierc-partnera";
  person: PersonRef;
  date: FuzzyDate | null;
  place: string | null;
};

export type DetailUnion = {
  id: string;
  /** „1.”, „2.” — kolejność związków tej osoby. */
  index: number;
  count: number;
  type: "malzenstwo" | "nieformalny" | "nieznany";
  endReason: "smierc" | "rozwod" | "separacja" | "brak" | null;
  partner: PersonRef | null;
  partnerDeath: FuzzyDate | null;
  notes: string | null;
  events: DetailEvent[];
  children: (PersonRef & { relation: string; isPrimary: boolean })[];
  citations: number;
};

export type DetailSource = {
  id: string;
  /** Co potwierdza: zdarzenie (osoby lub związku) / związek / osoba. */
  eventId: string | null;
  unionId: string | null;
  media: { id: string; mimeType: string; kind: string; caption: string | null; pageCount: number | null; hasThumb: boolean; hasText: boolean } | null;
  /** Czego dotyczy: „Urodzenie”, „Ślub”, „osoba”. */
  subject: string;
  reference: string | null;
  page: number | null;
  note: string | null;
  link: { url: string; title: string | null } | null;
};

export type PersonDetails = {
  id: string;
  givenNames: string[];
  surname: string | null;
  birthSurname: string | null;
  otherSurnames: string[];
  nickname: string | null;
  sex: "M" | "K" | "N";
  occupation: string | null;
  /** Notatka dla czytelnika: bez zapisu pewności pokrewieństwa (ten jest przy rodzicach). */
  bio: string | null;
  living: boolean;
  events: DetailEvent[];
  parents: { unionId: string; relation: string; isPrimary: boolean; persons: (PersonRef & { /** Pewność pokrewieństwa z badań. */ certainty?: { role: ParentRole; percent: number } })[] }[];
  siblings: (PersonRef & { half: boolean })[];
  unions: DetailUnion[];
  guardians: (PersonRef & { note: string | null })[];
  wards: (PersonRef & { note: string | null })[];
  links: { id: string; url: string; title: string | null; kind: string; note: string | null }[];
  sources: DetailSource[];
  grave: {
    cemetery: string | null;
    section: string | null;
    row: string | null;
    number: string | null;
    lat: number | null;
    lng: number | null;
    date: FuzzyDate | null;
  } | null;
  /** Zdjęcia i dokumenty osoby (oznaczona, przypięte do jej zdarzeń, dowody jej faktów). */
  media: MediaItem[];
  /** Ciekawostki z badań dotyczące tej osoby. */
  curiosities: Curiosity[];
  /** Opowieści i rozdziały kroniki, w których występuje. */
  stories: StoryRef[];
  /** Dokumenty, ciekawostki i opowieści wymienione w tekstach tej karty — klikalne odwołania. */
  targets: Links;
  /** Zdarzenia rodziny (z datą) — do osi czasu. */
  family: FamilyEvent[];
  profile: ProfilePhoto | null;
};

type EventRow = {
  id: string;
  person_id: string | null;
  union_id: string | null;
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
  place_kind: string | null;
  place_lat: number | null;
  place_lng: number | null;
  description: string | null;
  cemetery_section: string | null;
  grave_row: string | null;
  grave_number: string | null;
  grave_lat: number | null;
  grave_lng: number | null;
  citations: number;
};

type RefRow = { id: string; given_names: string[]; surname: string | null; birth_surname: string | null; sex: "M" | "K" | "N"; birth_year: number | null };

const ref = (r: RefRow): PersonRef => ({ id: r.id, name: displayName({ givenNames: r.given_names, surname: r.surname, birthSurname: r.birth_surname }), sex: r.sex, birthYear: r.birth_year });

type DateFields = Pick<EventRow, "date_qualifier" | "date_year" | "date_month" | "date_day" | "date2_year" | "date2_month" | "date2_day">;
type FactRow = RefRow & DateFields & { fact: "b" | "d"; place: string | null };

const eventDate = (e: DateFields) =>
  fromRow({
    dateQualifier: e.date_qualifier,
    dateYear: e.date_year,
    dateMonth: e.date_month,
    dateDay: e.date_day,
    date2Year: e.date2_year,
    date2Month: e.date2_month,
    date2Day: e.date2_day,
  });

const toEvent = (e: EventRow): DetailEvent => ({
  id: e.id,
  type: e.type,
  customLabel: e.custom_label,
  date: eventDate(e),
  place: e.place,
  description: e.description,
  citations: Number(e.citations),
  lat: e.type === "pochowek" && e.grave_lat != null && e.grave_lng != null ? e.grave_lat : e.place_lat,
  lng: e.type === "pochowek" && e.grave_lat != null && e.grave_lng != null ? e.grave_lng : e.place_lng,
});

/** Podpis bez oznaczeń roboczych badacza. */
const readable = (t: string | null) => (t && hideCodes(t)) || null;

/** Kolumny osoby powiązanej + rok urodzenia (do „Anna (1921)”). */
const REF_COLS = sql.raw(`p.id, p.given_names, p.surname, p.birth_surname, p.sex,
  (select e.date_year from events e where e.person_id = p.id and e.deleted_at is null and e.type in ('urodzenie','chrzest')
   order by (e.type = 'urodzenie') desc, e.date_sort_key nulls last limit 1) as birth_year`);

export async function getPersonDetails(database: Db, personId: string): Promise<PersonDetails | null> {
  const [person] = await database.execute<{
    id: string;
    given_names: string[];
    surname: string | null;
    birth_surname: string | null;
    other_surnames: string[];
    nickname: string | null;
    sex: "M" | "K" | "N";
    occupation: string | null;
    bio: string | null;
    living_override: boolean | null;
    profile_media_id: string | null;
    profile_crop: Rect | null;
  }>(sql`select p.id, p.given_names, p.surname, p.birth_surname, p.other_surnames, p.nickname, p.sex, p.occupation, p.bio, p.living_override,
           m.id as profile_media_id, p.profile_crop
         from persons p left join media m on m.id = p.profile_media_id and m.deleted_at is null and m.thumb_path is not null
         where p.id = ${personId} and p.deleted_at is null`);
  if (!person) return null;

  const unionRows = await database.execute<{
    id: string;
    partner_a_id: string | null;
    partner_b_id: string | null;
    order_a: number;
    order_b: number;
    type: DetailUnion["type"];
    end_reason: DetailUnion["endReason"];
    notes: string | null;
  }>(sql`select id, partner_a_id, partner_b_id, order_a, order_b, type, end_reason, notes from unions
         where deleted_at is null and (partner_a_id = ${personId} or partner_b_id = ${personId})`);
  const unionIds = unionRows.map((u) => u.id);
  const unionList = unionIds.length ? sql.join(unionIds.map((id) => sql`${id}::uuid`), sql`, `) : sql`null::uuid`;

  const [events, parentRows, childRows, siblingRows, guardianRows, wardRows, linkRows, sourceRows, mediaItems, curiosities, stories, unionOrder] = await Promise.all([
    database.execute<EventRow>(sql`
      select e.*, pl.name as place, pl.kind as place_kind, pl.lat as place_lat, pl.lng as place_lng,
        (select count(*)::int from citations c
          left join links l on l.id = c.link_id left join media m on m.id = c.media_id
          where c.event_id = e.id and (l.id is null or l.deleted_at is null) and (m.id is null or m.deleted_at is null)) as citations
      from events e left join places pl on pl.id = e.place_id and pl.deleted_at is null
      where e.deleted_at is null and (e.person_id = ${personId} or e.union_id in (${unionList}))
      order by e.date_sort_key nulls last, e.created_at`),
    database.execute<RefRow & { union_id: string; relation: string; is_primary: boolean }>(sql`
      select uc.union_id, uc.relation, uc.is_primary, ${REF_COLS}
      from union_children uc
      join unions u on u.id = uc.union_id and u.deleted_at is null
      left join persons p on p.id in (u.partner_a_id, u.partner_b_id) and p.deleted_at is null
      where uc.child_id = ${personId}
      order by uc.is_primary desc, uc.union_id, p.sex desc`),
    database.execute<RefRow & { union_id: string; relation: string; is_primary: boolean; birth_order: number | null }>(sql`
      select uc.union_id, uc.relation, uc.is_primary, uc.birth_order, ${REF_COLS}
      from union_children uc join persons p on p.id = uc.child_id and p.deleted_at is null
      where uc.union_id in (${unionList})`),
    // Rodzeństwo: dzieci tych samych związków rodziców + dzieci innych związków rodziców (przyrodnie).
    database.execute<RefRow & { same_union: boolean }>(sql`
      with my_unions as (
        select u.* from union_children uc join unions u on u.id = uc.union_id and u.deleted_at is null where uc.child_id = ${personId}
      ), my_parents as (
        select partner_a_id as pid from my_unions where partner_a_id is not null
        union select partner_b_id from my_unions where partner_b_id is not null
      ), parent_unions as (
        select u.id from unions u where u.deleted_at is null
          and (u.partner_a_id in (select pid from my_parents) or u.partner_b_id in (select pid from my_parents))
        union select id from my_unions
      )
      select distinct on (p.id) ${REF_COLS}, (uc.union_id in (select id from my_unions)) as same_union
      from union_children uc join persons p on p.id = uc.child_id and p.deleted_at is null
      where uc.union_id in (select id from parent_unions) and uc.child_id <> ${personId}
      order by p.id, (uc.union_id in (select id from my_unions)) desc`),
    database.execute<RefRow & { note: string | null }>(sql`
      select g.note, ${REF_COLS} from guardianships g join persons p on p.id = g.guardian_id and p.deleted_at is null
      where g.child_id = ${personId}`),
    database.execute<RefRow & { note: string | null }>(sql`
      select g.note, ${REF_COLS} from guardianships g join persons p on p.id = g.child_id and p.deleted_at is null
      where g.guardian_id = ${personId}`),
    database.execute<{ id: string; url: string; title: string | null; kind: string; note: string | null }>(sql`
      select l.id, l.url, l.title, l.kind, l.note from link_persons lp join links l on l.id = lp.link_id and l.deleted_at is null
      where lp.person_id = ${personId} order by l.kind, l.title`),
    database.execute<{
      id: string;
      event_id: string | null;
      event_type: string | null;
      event_label: string | null;
      union_id: string | null;
      reference: string | null;
      page: number | null;
      note: string | null;
      url: string | null;
      title: string | null;
      media_id: string | null;
      mime_type: string | null;
      media_kind: string | null;
      caption: string | null;
      page_count: number | null;
      has_thumb: boolean | null;
      has_text: boolean | null;
    }>(sql`
      select c.id, c.event_id, e.type as event_type, e.custom_label as event_label, c.union_id, c.reference, c.page, c.note,
        l.url, l.title, m.id as media_id, m.mime_type, m.kind as media_kind, m.caption, m.page_count, (m.thumb_path is not null) as has_thumb,
        (m.transcription is not null or m.translation is not null) as has_text
      from citations c
      left join events e on e.id = c.event_id
      left join links l on l.id = c.link_id and l.deleted_at is null
      left join media m on m.id = c.media_id and m.deleted_at is null
      where (c.person_id = ${personId} or c.union_id in (${unionList})
        or c.event_id in (select id from events where deleted_at is null and (person_id = ${personId} or union_id in (${unionList}))))
        and (c.link_id is null or l.id is not null) and (c.media_id is null or m.id is not null)
      order by c.created_at`),
    loadPersonMedia(database, personId, unionIds),
    loadCuriosities(database, personId),
    loadPersonStories(database, personId),
    loadUnionOrder(database, personId),
  ]);

  const personEvents = events.filter((e) => e.person_id === personId);
  const hasDeath = personEvents.some((e) => e.type === "smierc" || e.type === "pochowek");
  const birth = personEvents.find((e) => e.type === "urodzenie") ?? personEvents.find((e) => e.type === "chrzest");

  // Rodzice
  const parents = new Map<string, PersonDetails["parents"][number]>();
  for (const r of parentRows) {
    const entry = parents.get(r.union_id) ?? { unionId: r.union_id, relation: r.relation, isPrimary: r.is_primary, persons: [] };
    if (r.id) entry.persons.push(ref(r));
    parents.set(r.union_id, entry);
  }
  // Pewność pokrewieństwa z notatki dotyczy rodziców biologicznych (bez takiej rodziny — głównej).
  const { text: bio, certainty } = readNote(person.bio);
  const byBlood = [...parents.values()].find((u) => u.relation === "biologiczne") ?? [...parents.values()][0];
  if (byBlood) {
    const found = certaintyOf(certainty, byBlood.persons);
    byBlood.persons = byBlood.persons.map((p) => ({ ...p, certainty: found.get(p.id) }));
  }

  // Związki (kolejność: numer związku tej osoby, potem data ślubu)
  const partnerIds = unionRows.map((u) => (u.partner_a_id === personId ? u.partner_b_id : u.partner_a_id)).filter((x): x is string => !!x);
  const partnerRows = partnerIds.length
    ? await database.execute<RefRow & { death_year: number | null; d_q: DateQualifier | null; d_m: number | null; d_d: number | null }>(sql`
        select ${REF_COLS}, d.date_year as death_year, d.date_qualifier as d_q, d.date_month as d_m, d.date_day as d_d
        from persons p left join lateral (
          select * from events e where e.person_id = p.id and e.deleted_at is null and e.type in ('smierc','pochowek')
          order by (e.type = 'smierc') desc, e.date_sort_key nulls last limit 1) d on true
        where p.id in (${sql.join(partnerIds.map((id) => sql`${id}::uuid`), sql`, `)}) and p.deleted_at is null`)
    : [];
  const partnerById = new Map(partnerRows.map((r) => [r.id, r]));

  // Oś czasu: narodziny dzieci, śmierć rodziców i partnerów (pierwsze pasujące zdarzenie każdej osoby).
  const parentIds = [...new Set(parentRows.map((r) => r.id).filter(Boolean))];
  const childIds = [...new Set(childRows.map((r) => r.id))];
  const factIds = [...new Set([...parentIds, ...childIds, ...partnerIds])];
  const factRows = factIds.length
    ? await database.execute<FactRow>(sql`
        select f.fact, f.date_qualifier, f.date_year, f.date_month, f.date_day, f.date2_year, f.date2_month, f.date2_day, f.place, ${REF_COLS}
        from persons p
        cross join lateral (
          (select 'b' as fact, e.*, pl.name as place from events e left join places pl on pl.id = e.place_id and pl.deleted_at is null
            where e.person_id = p.id and e.deleted_at is null and e.type in ('urodzenie', 'chrzest') and e.date_year is not null
            order by (e.type = 'urodzenie') desc, e.date_sort_key limit 1)
          union all
          (select 'd' as fact, e.*, pl.name as place from events e left join places pl on pl.id = e.place_id and pl.deleted_at is null
            where e.person_id = p.id and e.deleted_at is null and e.type in ('smierc', 'pochowek') and e.date_year is not null
            order by (e.type = 'smierc') desc, e.date_sort_key limit 1)
        ) f
        where p.id in (${sql.join(factIds.map((id) => sql`${id}::uuid`), sql`, `)}) and p.deleted_at is null`)
    : [];
  const family: FamilyEvent[] = [];
  for (const r of factRows) {
    const kind =
      r.fact === "b" && childIds.includes(r.id)
        ? "narodziny-dziecka"
        : r.fact === "d" && parentIds.includes(r.id)
          ? "smierc-rodzica"
          : r.fact === "d" && partnerIds.includes(r.id)
            ? "smierc-partnera"
            : null;
    if (kind) family.push({ kind, person: ref(r), date: eventDate(r), place: r.place });
  }
  const unionCitations = new Map<string, number>();
  for (const s of sourceRows) if (s.union_id) unionCitations.set(s.union_id, (unionCitations.get(s.union_id) ?? 0) + 1);

  const sortedUnions = [...unionRows].sort((a, b) => unionOrder.get(a.id)! - unionOrder.get(b.id)!);
  const collator = new Intl.Collator("pl");
  const unions: DetailUnion[] = sortedUnions.map((u, i) => {
    const pid = u.partner_a_id === personId ? u.partner_b_id : u.partner_a_id;
    const pr = pid ? partnerById.get(pid) : undefined;
    return {
      id: u.id,
      index: i + 1,
      count: sortedUnions.length,
      type: u.type,
      endReason: u.end_reason,
      partner: pr ? ref(pr) : null,
      partnerDeath: pr?.death_year && pr.d_q ? { qualifier: pr.d_q, year: pr.death_year, month: pr.d_m, day: pr.d_d } : null,
      notes: u.notes,
      events: events.filter((e) => e.union_id === u.id).map(toEvent),
      children: childRows
        .filter((c) => c.union_id === u.id)
        .sort((a, b) => (a.birth_order ?? 99) - (b.birth_order ?? 99) || (a.birth_year ?? 9999) - (b.birth_year ?? 9999) || collator.compare(a.id, b.id))
        .map((c) => ({ ...ref(c), relation: c.relation, isPrimary: c.is_primary })),
      citations: unionCitations.get(u.id) ?? 0,
    };
  });

  const burial = personEvents.find((e) => e.type === "pochowek");
  const grave =
    burial && (burial.place || burial.cemetery_section || burial.grave_number || burial.grave_lat != null)
      ? {
          cemetery: burial.place,
          section: burial.cemetery_section,
          row: burial.grave_row,
          number: burial.grave_number,
          lat: burial.grave_lat,
          lng: burial.grave_lng,
          date: eventDate(burial),
        }
      : null;

  const subjectOf = (s: (typeof sourceRows)[number]) =>
    s.event_type ? (s.event_type === "inne" && s.event_label ? s.event_label : s.event_type) : s.union_id ? "zwiazek" : "osoba";

  return {
    id: person.id,
    givenNames: person.given_names,
    surname: person.surname,
    birthSurname: person.birth_surname,
    otherSurnames: person.other_surnames,
    nickname: person.nickname,
    sex: person.sex,
    occupation: person.occupation,
    bio,
    living: isLiving(person.living_override, birth?.date_year ?? null, hasDeath),
    events: personEvents.map(toEvent),
    parents: [...parents.values()],
    siblings: siblingRows
      .map((r) => ({ ...ref(r), half: !r.same_union }))
      .sort((a, b) => (a.birthYear ?? 9999) - (b.birthYear ?? 9999) || collator.compare(a.name, b.name)),
    unions,
    guardians: guardianRows.map((r) => ({ ...ref(r), note: r.note })),
    wards: wardRows.map((r) => ({ ...ref(r), note: r.note })),
    links: linkRows.map((l) => ({ ...l, title: readable(l.title) })),
    sources: sourceRows.map((s) => ({
      id: s.id,
      eventId: s.event_id,
      unionId: s.union_id,
      media: s.media_id
        ? { id: s.media_id, mimeType: s.mime_type!, kind: s.media_kind!, caption: s.caption, pageCount: s.page_count, hasThumb: !!s.has_thumb, hasText: !!s.has_text }
        : null,
      subject: subjectOf(s),
      reference: readable(s.reference),
      page: s.page,
      note: s.note,
      link: s.url ? { url: s.url, title: readable(s.title) } : null,
    })),
    grave,
    media: mediaItems,
    curiosities,
    stories,
    targets: await loadLinks(database, [bio, ...events.map((e) => e.description), ...curiosities.flatMap((c) => [c.body, c.source]), ...sourceRows.map((s) => s.note), ...linkRows.map((l) => l.note)]),
    family,
    profile: person.profile_media_id ? { mediaId: person.profile_media_id, crop: person.profile_crop } : null,
  };
}
