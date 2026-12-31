import { sql } from "drizzle-orm";
import type { Db } from "@/lib/db";
import type { DateQualifier } from "@/lib/dates";
import type { ChangeInput } from "@/lib/changes";
import type { MediaItem, ProfilePhoto, Rect } from "@/lib/media/model";
import { loadPersonMedia } from "@/lib/media/queries";
import { displayName } from "./format";
import { loadUnionOrder } from "./union-order";

/*
  Dane osoby do formularzy edycji (rola „edycja” i wyżej): surowe pola z identyfikatorami,
  żeby formularz mógł wysłać zmiany przez applyChange() (`POST /api/zmiany`).
*/

export type EditRef = { id: string; name: string; sex: "M" | "K" | "N" };

export type EditCitation = {
  id: string;
  linkId: string | null;
  mediaId: string | null;
  mediaCaption: string | null;
  mediaMime: string | null;
  url: string | null;
  title: string | null;
  reference: string | null;
  page: number | null;
  note: string | null;
};

export type EditEvent = {
  id: string;
  type: string;
  customLabel: string | null;
  dateQualifier: DateQualifier | null;
  dateYear: number | null;
  dateMonth: number | null;
  dateDay: number | null;
  date2Year: number | null;
  date2Month: number | null;
  date2Day: number | null;
  placeId: string | null;
  placeName: string | null;
  description: string | null;
  cemeterySection: string | null;
  graveRow: string | null;
  graveNumber: string | null;
  graveLat: number | null;
  graveLng: number | null;
  citations: EditCitation[];
};

export type EditUnion = {
  id: string;
  partnerAId: string | null;
  partnerBId: string | null;
  type: "malzenstwo" | "nieformalny" | "nieznany";
  orderA: number;
  orderB: number;
  endReason: "smierc" | "rozwod" | "separacja" | "brak" | null;
  notes: string | null;
  /** Druga osoba związku (z perspektywy edytowanej osoby). */
  partner: EditRef | null;
  events: EditEvent[];
  children: { ucId: string; child: EditRef; relation: string; isPrimary: boolean; birthOrder: number | null }[];
};

export type EditParents = {
  ucId: string;
  unionId: string;
  relation: "biologiczne" | "adoptowane" | "przysposobione" | "wychowanek";
  isPrimary: boolean;
  birthOrder: number | null;
  parents: EditRef[];
  /** Wszystkie związki rodziców tej rodziny — do listy „z którego związku?”. */
  candidateUnions: { id: string; label: string }[];
};

export type PersonEditData = {
  person: {
    id: string;
    givenNames: string[];
    surname: string | null;
    birthSurname: string | null;
    otherSurnames: string[];
    nickname: string | null;
    sex: "M" | "K" | "N";
    livingOverride: boolean | null;
    occupation: string | null;
    bio: string | null;
  };
  events: EditEvent[];
  unions: EditUnion[];
  parents: EditParents[];
  guardians: { id: string; guardian: EditRef; note: string | null }[];
  links: { id: string; linkPersonId: string; url: string; title: string | null; kind: string; note: string | null; personCount: number }[];
  media: MediaItem[];
  profile: ProfilePhoto | null;
};

type RefRow = { id: string; given_names: string[]; surname: string | null; birth_surname: string | null; sex: "M" | "K" | "N" };
const ref = (r: RefRow): EditRef => ({
  id: r.id,
  name: displayName({ givenNames: r.given_names, surname: r.surname, birthSurname: r.birth_surname }),
  sex: r.sex,
});

const ids = (list: string[]) => (list.length ? sql.join(list.map((id) => sql`${id}::uuid`), sql`, `) : sql`null::uuid`);

export async function getPersonEditData(database: Db, personId: string): Promise<PersonEditData | null> {
  const [p] = await database.execute<RefRow & {
    other_surnames: string[];
    nickname: string | null;
    living_override: boolean | null;
    occupation: string | null;
    bio: string | null;
    profile_media_id: string | null;
    profile_crop: Rect | null;
  }>(sql`select p.id, p.given_names, p.surname, p.birth_surname, p.other_surnames, p.nickname, p.sex, p.living_override, p.occupation, p.bio,
           m.id as profile_media_id, p.profile_crop
         from persons p left join media m on m.id = p.profile_media_id and m.deleted_at is null
         where p.id = ${personId} and p.deleted_at is null`);
  if (!p) return null;

  const unionRows = await database.execute<{
    id: string;
    partner_a_id: string | null;
    partner_b_id: string | null;
    type: EditUnion["type"];
    order_a: number;
    order_b: number;
    end_reason: EditUnion["endReason"];
    notes: string | null;
  }>(sql`select id, partner_a_id, partner_b_id, type, order_a, order_b, end_reason, notes from unions
         where deleted_at is null and (partner_a_id = ${personId} or partner_b_id = ${personId})`);
  const unionIds = unionRows.map((u) => u.id);

  const [eventRows, citationRows, childRows, parentRows, guardianRows, linkRows, mediaItems, unionOrder] = await Promise.all([
    database.execute<Record<string, unknown> & { id: string; person_id: string | null; union_id: string | null; place_name: string | null }>(sql`
      select e.*, pl.name as place_name from events e left join places pl on pl.id = e.place_id and pl.deleted_at is null
      where e.deleted_at is null and (e.person_id = ${personId} or e.union_id in (${ids(unionIds)}))
      order by e.date_sort_key nulls last, e.created_at`),
    database.execute<{
      id: string;
      event_id: string;
      link_id: string | null;
      url: string | null;
      title: string | null;
      media_id: string | null;
      caption: string | null;
      mime_type: string | null;
      reference: string | null;
      page: number | null;
      note: string | null;
    }>(sql`
      select c.id, c.event_id, c.link_id, l.url, l.title, c.media_id, m.caption, m.mime_type, c.reference, c.page, c.note
      from citations c left join links l on l.id = c.link_id left join media m on m.id = c.media_id
      where (c.link_id is null or l.deleted_at is null) and (c.media_id is null or m.deleted_at is null) and c.event_id in (select id from events where deleted_at is null and (person_id = ${personId} or union_id in (${ids(unionIds)})))
      order by c.created_at`),
    database.execute<RefRow & { uc_id: string; union_id: string; relation: string; is_primary: boolean; birth_order: number | null }>(sql`
      select uc.id as uc_id, uc.union_id, uc.relation, uc.is_primary, uc.birth_order, c.id, c.given_names, c.surname, c.birth_surname, c.sex
      from union_children uc join persons c on c.id = uc.child_id and c.deleted_at is null
      where uc.union_id in (${ids(unionIds)})
      order by uc.birth_order nulls last, c.id`),
    database.execute<{ uc_id: string; union_id: string; relation: EditParents["relation"]; is_primary: boolean; birth_order: number | null; partner_a_id: string | null; partner_b_id: string | null }>(sql`
      select uc.id as uc_id, uc.union_id, uc.relation, uc.is_primary, uc.birth_order, u.partner_a_id, u.partner_b_id
      from union_children uc join unions u on u.id = uc.union_id and u.deleted_at is null
      where uc.child_id = ${personId} order by uc.is_primary desc, uc.id`),
    database.execute<RefRow & { g_id: string; note: string | null }>(sql`
      select g.id as g_id, g.note, p.id, p.given_names, p.surname, p.birth_surname, p.sex
      from guardianships g join persons p on p.id = g.guardian_id and p.deleted_at is null where g.child_id = ${personId}`),
    database.execute<{ id: string; lp_id: string; url: string; title: string | null; kind: string; note: string | null; person_count: number }>(sql`
      select l.id, lp.id as lp_id, l.url, l.title, l.kind, l.note,
        (select count(*)::int from link_persons x where x.link_id = l.id) as person_count
      from link_persons lp join links l on l.id = lp.link_id and l.deleted_at is null
      where lp.person_id = ${personId} order by l.kind, l.title`),
    loadPersonMedia(database, personId, unionIds),
    loadUnionOrder(database, personId),
  ]);

  // Osoby powiązane: partnerzy i rodzice (także partnerzy innych związków rodziców — do „z którego związku?”).
  const parentIds = parentRows.flatMap((r) => [r.partner_a_id, r.partner_b_id]).filter((x): x is string => !!x);
  const parentUnionRows = parentIds.length
    ? await database.execute<{ id: string; partner_a_id: string | null; partner_b_id: string | null; type: string }>(sql`
        select id, partner_a_id, partner_b_id, type from unions where deleted_at is null
          and (partner_a_id in (${ids(parentIds)}) or partner_b_id in (${ids(parentIds)}))`)
    : [];
  const refIds = [
    ...new Set([
      ...unionRows.flatMap((u) => [u.partner_a_id, u.partner_b_id]),
      ...parentUnionRows.flatMap((u) => [u.partner_a_id, u.partner_b_id]),
      ...parentIds,
    ]),
  ].filter((x): x is string => !!x && x !== personId);
  const refRows = refIds.length
    ? await database.execute<RefRow>(sql`select id, given_names, surname, birth_surname, sex from persons where id in (${ids(refIds)}) and deleted_at is null`)
    : [];
  const refs = new Map(refRows.map((r) => [r.id, ref(r)]));
  refs.set(p.id, ref(p));

  const citationsBy = new Map<string, EditCitation[]>();
  for (const c of citationRows) {
    citationsBy.set(c.event_id, [
      ...(citationsBy.get(c.event_id) ?? []),
      {
        id: c.id,
        linkId: c.link_id,
        mediaId: c.media_id,
        mediaCaption: c.caption,
        mediaMime: c.mime_type,
        url: c.url,
        title: c.title,
        reference: c.reference,
        page: c.page,
        note: c.note,
      },
    ]);
  }
  const toEvent = (e: Record<string, unknown>): EditEvent => ({
    id: e.id as string,
    type: e.type as string,
    customLabel: (e.custom_label as string | null) ?? null,
    dateQualifier: (e.date_qualifier as DateQualifier | null) ?? null,
    dateYear: (e.date_year as number | null) ?? null,
    dateMonth: (e.date_month as number | null) ?? null,
    dateDay: (e.date_day as number | null) ?? null,
    date2Year: (e.date2_year as number | null) ?? null,
    date2Month: (e.date2_month as number | null) ?? null,
    date2Day: (e.date2_day as number | null) ?? null,
    placeId: (e.place_id as string | null) ?? null,
    placeName: (e.place_name as string | null) ?? null,
    description: (e.description as string | null) ?? null,
    cemeterySection: (e.cemetery_section as string | null) ?? null,
    graveRow: (e.grave_row as string | null) ?? null,
    graveNumber: (e.grave_number as string | null) ?? null,
    graveLat: (e.grave_lat as number | null) ?? null,
    graveLng: (e.grave_lng as number | null) ?? null,
    citations: citationsBy.get(e.id as string) ?? [],
  });

  const unionLabel = (u: { partner_a_id: string | null; partner_b_id: string | null }) =>
    [u.partner_a_id, u.partner_b_id].map((id) => (id ? (refs.get(id)?.name ?? "osoba usunięta") : "nieznany")).join(" i ");

  return {
    person: {
      id: p.id,
      givenNames: p.given_names,
      surname: p.surname,
      birthSurname: p.birth_surname,
      otherSurnames: p.other_surnames,
      nickname: p.nickname,
      sex: p.sex,
      livingOverride: p.living_override,
      occupation: p.occupation,
      bio: p.bio,
    },
    events: eventRows.filter((e) => e.person_id === personId).map(toEvent),
    unions: [...unionRows]
      .sort((a, b) => unionOrder.get(a.id)! - unionOrder.get(b.id)!)
      .map((u) => {
        const other = u.partner_a_id === personId ? u.partner_b_id : u.partner_a_id;
        return {
          id: u.id,
          partnerAId: u.partner_a_id,
          partnerBId: u.partner_b_id,
          type: u.type,
          orderA: u.order_a,
          orderB: u.order_b,
          endReason: u.end_reason,
          notes: u.notes,
          partner: other ? (refs.get(other) ?? null) : null,
          events: eventRows.filter((e) => e.union_id === u.id).map(toEvent),
          children: childRows
            .filter((c) => c.union_id === u.id)
            .map((c) => ({ ucId: c.uc_id, child: ref(c), relation: c.relation, isPrimary: c.is_primary, birthOrder: c.birth_order })),
        };
      }),
    parents: parentRows.map((r) => {
      const ps = [r.partner_a_id, r.partner_b_id].filter((x): x is string => !!x);
      return {
        ucId: r.uc_id,
        unionId: r.union_id,
        relation: r.relation,
        isPrimary: r.is_primary,
        birthOrder: r.birth_order,
        parents: ps.map((id) => refs.get(id)).filter((x): x is EditRef => !!x),
        candidateUnions: parentUnionRows
          .filter((u) => ps.includes(u.partner_a_id ?? "") || ps.includes(u.partner_b_id ?? ""))
          .map((u) => ({ id: u.id, label: unionLabel(u) }))
          .sort((a, b) => a.label.localeCompare(b.label, "pl")),
      };
    }),
    guardians: guardianRows.map((g) => ({ id: g.g_id, guardian: ref(g), note: g.note })),
    links: linkRows.map((l) => ({ id: l.id, linkPersonId: l.lp_id, url: l.url, title: l.title, kind: l.kind, note: l.note, personCount: l.person_count })),
    media: mediaItems,
    profile: p.profile_media_id ? { mediaId: p.profile_media_id, crop: p.profile_crop } : null,
  };
}

export type DeletePlan = {
  name: string;
  changes: ChangeInput[];
  /** Co zniknie razem z osobą (do potwierdzenia). */
  summary: { parentLinks: number; childLinks: number; unionsRemoved: number; unionsKept: number; guardianships: number; links: number };
};

/**
 * Usunięcie osoby (miękkie) razem z powiązaniami: osoba jako dziecko w związkach, opieka, linki, dowody osoby.
 * Związek bez dzieci znika razem z osobą; związek z dziećmi zostaje (w miejscu osoby — „nieznany”), żeby dzieci nie zawisły.
 */
export async function planPersonDelete(database: Db, personId: string): Promise<DeletePlan | null> {
  const [p] = await database.execute<RefRow>(
    sql`select id, given_names, surname, birth_surname, sex from persons where id = ${personId} and deleted_at is null`,
  );
  if (!p) return null;
  const [asChild, unionRows, guard, linkRows, citeRows] = await Promise.all([
    database.execute<{ id: string }>(sql`select id from union_children where child_id = ${personId}`),
    database.execute<{ id: string; children: number }>(sql`
      select u.id, (select count(*)::int from union_children uc join persons c on c.id = uc.child_id and c.deleted_at is null
                    where uc.union_id = u.id) as children
      from unions u where u.deleted_at is null and (u.partner_a_id = ${personId} or u.partner_b_id = ${personId})`),
    database.execute<{ id: string }>(sql`select id from guardianships where child_id = ${personId} or guardian_id = ${personId}`),
    database.execute<{ id: string }>(sql`select id from link_persons where person_id = ${personId}`),
    database.execute<{ id: string }>(sql`select id from citations where person_id = ${personId}`),
  ]);
  const removed = unionRows.filter((u) => u.children === 0);
  const changes: ChangeInput[] = [
    ...asChild.map((r) => ({ op: "delete" as const, entity: "unionChild" as const, id: r.id })),
    ...guard.map((r) => ({ op: "delete" as const, entity: "guardianship" as const, id: r.id })),
    ...linkRows.map((r) => ({ op: "delete" as const, entity: "linkPerson" as const, id: r.id })),
    ...citeRows.map((r) => ({ op: "delete" as const, entity: "citation" as const, id: r.id })),
    ...removed.map((r) => ({ op: "delete" as const, entity: "union" as const, id: r.id })),
    { op: "delete", entity: "person", id: personId },
  ];
  return {
    name: ref(p).name,
    changes,
    summary: {
      parentLinks: asChild.length,
      childLinks: unionRows.reduce((s, u) => s + u.children, 0),
      unionsRemoved: removed.length,
      unionsKept: unionRows.length - removed.length,
      guardianships: guard.length,
      links: linkRows.length,
    },
  };
}

/** Osoby, których dotyczy paczka zmian (do ostrzeżeń i odświeżenia kart). */
export async function batchPersonIds(database: Db, batchId: string): Promise<string[]> {
  const rows = await database.execute<{ pid: string }>(sql`
    select distinct pid from (
      select unnest(array[
        case when entity_type = 'person' then entity_id::text end,
        coalesce(after, before) ->> 'person_id',
        coalesce(after, before) ->> 'child_id',
        coalesce(after, before) ->> 'partner_a_id',
        coalesce(after, before) ->> 'partner_b_id',
        coalesce(after, before) ->> 'guardian_id'
      ]) as pid from change_log where batch_id = ${batchId}
      union all
      select unnest(array[u.partner_a_id::text, u.partner_b_id::text]) from change_log cl
        join unions u on u.id::text = coalesce(cl.after, cl.before) ->> 'union_id' or (cl.entity_type = 'union' and u.id = cl.entity_id)
        where cl.batch_id = ${batchId}
    ) t where pid is not null`);
  return rows.map((r) => r.pid);
}
