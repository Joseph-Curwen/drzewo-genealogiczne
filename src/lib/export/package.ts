import { and, asc, isNull } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { fromRow } from "@/lib/dates";
import { citations, events, guardianships, linkPersons, links, media, mediaTags, persons, places, unionChildren, unions } from "@/lib/db/schema";
import { formatImportDate } from "@/lib/import/dates";
import type { ImportCitation, ImportEvent, ImportPackage, ImportPerson, ImportUnion } from "@/lib/import/format";
import { getSettings } from "@/lib/settings";

/*
  Cała baza (bez kosza i historii) → paczka w formacie importu JSON. Źródło eksportu JSON i GEDCOM.
  Każdy obiekt ma swoje `id`, więc ponowny import do tej samej bazy niczego nie dubluje,
  a import do pustej bazy odtwarza te same identyfikatory (linki `?osoba=` dalej działają).
  Kolejność: po identyfikatorach (zdarzenia osoby — po dacie) — ten sam stan bazy = ten sam plik.
*/

/** Usuwa pola null/undefined i puste tablice — krótszy, czytelniejszy plik. */
function compact<T extends Record<string, unknown>>(o: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) {
    if (v === null || v === undefined) continue;
    if (Array.isArray(v) && v.length === 0 && k !== "givenNames") continue;
    out[k] = v;
  }
  return out as T;
}

type EventRow = typeof events.$inferSelect;

function eventOut(e: EventRow): ImportEvent {
  return compact({
    id: e.id,
    type: e.type,
    customLabel: e.customLabel,
    date: formatImportDate(fromRow(e)),
    place: e.placeId,
    description: e.description,
    cemeterySection: e.cemeterySection,
    graveRow: e.graveRow,
    graveNumber: e.graveNumber,
    graveLat: e.graveLat,
    graveLng: e.graveLng,
  });
}

export type ExportMedia = {
  id: string;
  kind: string;
  mimeType: string;
  caption?: string;
  date?: string;
  place?: string;
  event?: string;
  width?: number;
  height?: number;
  pageCount?: number;
  sizeBytes?: number;
  transcription?: string;
  translation?: string;
  persons?: { person: string; face?: unknown }[];
};

export type ExportPackage = ImportPackage & { media: ExportMedia[] };

export async function exportPackage(database: Db, now = new Date()): Promise<ExportPackage> {
  const live = <T extends { deletedAt: unknown }>(t: T) => isNull(t.deletedAt as never);
  const [placeRows, personRows, unionRows, eventRows, childRows, guardRows, linkRows, linkPersonRows, citationRows, mediaRows, tagRows, s] =
    await Promise.all([
      database.select().from(places).where(live(places)).orderBy(asc(places.id)),
      database.select().from(persons).where(live(persons)).orderBy(asc(persons.id)),
      database.select().from(unions).where(live(unions)).orderBy(asc(unions.id)),
      database.select().from(events).where(live(events)).orderBy(asc(events.dateSortKey), asc(events.id)),
      database.select().from(unionChildren).orderBy(asc(unionChildren.birthOrder), asc(unionChildren.id)),
      database.select().from(guardianships).orderBy(asc(guardianships.id)),
      database.select().from(links).where(live(links)).orderBy(asc(links.id)),
      database.select().from(linkPersons).orderBy(asc(linkPersons.id)),
      database.select().from(citations).orderBy(asc(citations.id)),
      database
        .select()
        .from(media)
        .where(and(isNull(media.deletedAt), isNull(media.purgedAt)))
        .orderBy(asc(media.id)),
      database.select().from(mediaTags).orderBy(asc(mediaTags.id)),
      getSettings(database, ["family_name"]),
    ]);

  const personIds = new Set(personRows.map((p) => p.id));
  const unionIds = new Set(unionRows.map((u) => u.id));
  const placeIds = new Set(placeRows.map((p) => p.id));
  const linkIds = new Set(linkRows.map((l) => l.id));
  const mediaIds = new Set(mediaRows.map((m) => m.id));
  const liveEvents = eventRows.filter((e) => (e.personId ? personIds.has(e.personId) : !!e.unionId && unionIds.has(e.unionId)));
  const eventIds = new Set(liveEvents.map((e) => e.id));
  const placeRef = (id: string | null) => (id && placeIds.has(id) ? id : null);

  const personEvents = new Map<string, ImportEvent[]>();
  const unionEvents = new Map<string, ImportEvent[]>();
  for (const e of liveEvents) {
    const out = eventOut({ ...e, placeId: placeRef(e.placeId) });
    const map = e.personId ? personEvents : unionEvents;
    const owner = (e.personId ?? e.unionId)!;
    map.set(owner, [...(map.get(owner) ?? []), out]);
  }

  const personsOut: ImportPerson[] = personRows.map((p) =>
    compact({
      id: p.id,
      givenNames: p.givenNames,
      surname: p.surname,
      birthSurname: p.birthSurname,
      otherSurnames: p.otherSurnames,
      nickname: p.nickname,
      sex: p.sex,
      living: p.livingOverride,
      occupation: p.occupation,
      bio: p.bio,
      gedcomXref: p.gedcomXref,
      profileMedia: p.profileMediaId && mediaIds.has(p.profileMediaId) ? p.profileMediaId : null,
      profileCrop: p.profileMediaId && mediaIds.has(p.profileMediaId) ? (p.profileCrop as ImportPerson["profileCrop"]) : null,
      events: personEvents.get(p.id) ?? [],
    }),
  );

  const childrenOf = new Map<string, ImportUnion["children"]>();
  // Kolejność niezależna od identyfikatorów powiązań (te zmieniają się przy imporcie do innej bazy).
  const byContent = <T,>(list: T[]) => list.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  childRows.sort((a, b) => (a.birthOrder ?? 99) - (b.birthOrder ?? 99) || a.childId.localeCompare(b.childId));
  for (const c of childRows) {
    if (!unionIds.has(c.unionId) || !personIds.has(c.childId)) continue;
    childrenOf.set(c.unionId, [
      ...(childrenOf.get(c.unionId) ?? []),
      compact({ child: c.childId, relation: c.relation, birthOrder: c.birthOrder, primary: c.isPrimary ? null : false }) as NonNullable<
        ImportUnion["children"]
      >[number],
    ]);
  }
  const unionsOut: ImportUnion[] = unionRows
    .map((u) => {
      const a = u.partnerAId && personIds.has(u.partnerAId) ? u.partnerAId : null;
      const b = u.partnerBId && personIds.has(u.partnerBId) ? u.partnerBId : null;
      return compact({
        id: u.id,
        a,
        b,
        type: u.type,
        orderA: u.orderA,
        orderB: u.orderB,
        end: u.endReason,
        notes: u.notes,
        gedcomXref: u.gedcomXref,
        events: unionEvents.get(u.id) ?? [],
        children: childrenOf.get(u.id) ?? [],
      });
    })
    .filter((u) => u.a || u.b);

  const linkPeople = new Map<string, string[]>();
  for (const lp of linkPersonRows) {
    if (!personIds.has(lp.personId) || !linkIds.has(lp.linkId)) continue;
    linkPeople.set(lp.linkId, [...(linkPeople.get(lp.linkId) ?? []), lp.personId].sort());
  }

  const citationsOut: ImportCitation[] = byContent(citationRows
    .filter(
      (c) =>
        (c.eventId ? eventIds.has(c.eventId) : c.personId ? personIds.has(c.personId) : !!c.unionId && unionIds.has(c.unionId)) &&
        (c.linkId ? linkIds.has(c.linkId) : !!c.mediaId && mediaIds.has(c.mediaId)),
    )
    .map((c) =>
      compact({
        event: c.eventId,
        person: c.personId,
        union: c.unionId,
        link: c.linkId,
        media: c.mediaId,
        page: c.page,
        reference: c.reference,
        note: c.note,
      }),
    ));

  const tagsOf = new Map<string, { person: string; face?: unknown }[]>();
  for (const t of tagRows) {
    if (!personIds.has(t.personId) || !mediaIds.has(t.mediaId)) continue;
    tagsOf.set(t.mediaId, byContent([...(tagsOf.get(t.mediaId) ?? []), compact({ person: t.personId, face: t.face ?? null })]));
  }

  return {
    format: "drzewo-genealogiczne",
    wersja: 1,
    eksport: now.toISOString(),
    rodzina: s.family_name ?? null,
    places: placeRows.map((p) => compact({ id: p.id, name: p.name, kind: p.kind, details: p.details, lat: p.lat, lng: p.lng })),
    persons: personsOut,
    unions: unionsOut,
    guardianships: byContent(
      guardRows
        .filter((g) => personIds.has(g.childId) && personIds.has(g.guardianId))
        .map((g) => compact({ child: g.childId, guardian: g.guardianId, note: g.note })),
    ),
    links: linkRows.map((l) => compact({ id: l.id, url: l.url, title: l.title, kind: l.kind, note: l.note, persons: linkPeople.get(l.id) ?? [] })),
    citations: citationsOut,
    media: mediaRows.map((m) =>
      compact({
        id: m.id,
        kind: m.kind,
        mimeType: m.mimeType,
        caption: m.caption ?? undefined,
        date: formatImportDate(fromRow(m)) ?? undefined,
        place: placeRef(m.placeId) ?? undefined,
        event: m.eventId && eventIds.has(m.eventId) ? m.eventId : undefined,
        width: m.width ?? undefined,
        height: m.height ?? undefined,
        pageCount: m.pageCount ?? undefined,
        sizeBytes: m.sizeBytes ?? undefined,
        transcription: m.transcription ?? undefined,
        translation: m.translation ?? undefined,
        persons: tagsOf.get(m.id) ?? [],
      }),
    ),
  };
}

/** Plik JSON eksportu (wcięcia 2 spacje, znak nowej linii na końcu). */
export function exportJsonText(pkg: ExportPackage): string {
  return JSON.stringify(pkg, null, 2) + "\n";
}
