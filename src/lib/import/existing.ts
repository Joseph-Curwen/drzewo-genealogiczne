import { isNull, sql } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { fromRow, type FuzzyDate } from "@/lib/dates";
import { citations, events, guardianships, linkPersons, links, media, persons, places, unionChildren, unions } from "@/lib/db/schema";

/*
  Stan drzewa potrzebny do dopasowania importu (bez kosza). 500 osób → kilka zapytań, ułamek sekundy.
*/

export type ExEvent = {
  id: string;
  personId: string | null;
  unionId: string | null;
  type: string;
  customLabel: string | null;
  date: FuzzyDate | null;
  placeId: string | null;
  description: string | null;
  cemeterySection: string | null;
  graveRow: string | null;
  graveNumber: string | null;
  graveLat: number | null;
  graveLng: number | null;
};

export type ExPerson = {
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
  gedcomXref: string | null;
  profileMediaId: string | null;
  events: ExEvent[];
};

export type ExUnion = {
  id: string;
  partnerAId: string | null;
  partnerBId: string | null;
  type: "malzenstwo" | "nieformalny" | "nieznany";
  orderA: number;
  orderB: number;
  endReason: "smierc" | "rozwod" | "separacja" | "brak" | null;
  notes: string | null;
  gedcomXref: string | null;
  events: ExEvent[];
};

export type ExChild = { unionId: string; childId: string; isPrimary: boolean };
export type ExPlace = { id: string; name: string; kind: string; details: string | null; lat: number | null; lng: number | null };
export type ExLink = { id: string; url: string };

export type Existing = {
  persons: Map<string, ExPerson>;
  unions: Map<string, ExUnion>;
  children: ExChild[];
  places: Map<string, ExPlace>;
  links: Map<string, ExLink>;
  linkPersons: Set<string>;
  guardianships: Set<string>;
  citations: Set<string>;
  events: Map<string, ExEvent>;
  media: Set<string>;
  /** Identyfikatory zajęte (także przez obiekty w koszu) — nowego obiektu nie można utworzyć z takim id. */
  taken: Set<string>;
};

export const citationKey = (c: {
  eventId?: string | null;
  personId?: string | null;
  unionId?: string | null;
  linkId?: string | null;
  mediaId?: string | null;
  page?: number | null;
  reference?: string | null;
}) => [c.eventId, c.personId, c.unionId, c.linkId, c.mediaId, c.page, c.reference].map((v) => v ?? "").join("|");

export function emptyExisting(): Existing {
  return {
    persons: new Map(),
    unions: new Map(),
    children: [],
    places: new Map(),
    links: new Map(),
    linkPersons: new Set(),
    guardianships: new Set(),
    citations: new Set(),
    events: new Map(),
    media: new Set(),
    taken: new Set(),
  };
}

export async function loadExisting(database: Db): Promise<Existing> {
  const [p, u, e, c, pl, l, lp, g, ci, m, taken] = await Promise.all([
    database.select().from(persons).where(isNull(persons.deletedAt)),
    database.select().from(unions).where(isNull(unions.deletedAt)),
    database.select().from(events).where(isNull(events.deletedAt)),
    database.select().from(unionChildren),
    database.select().from(places).where(isNull(places.deletedAt)),
    database.select().from(links).where(isNull(links.deletedAt)),
    database.select().from(linkPersons),
    database.select().from(guardianships),
    database.select().from(citations),
    database.select({ id: media.id }).from(media).where(isNull(media.deletedAt)),
    database.execute<{ id: string }>(sql`
      select id::text from persons union all select id::text from unions union all select id::text from events
      union all select id::text from places union all select id::text from links`),
  ]);
  const ex = emptyExisting();
  for (const r of pl) ex.places.set(r.id, { id: r.id, name: r.name, kind: r.kind, details: r.details, lat: r.lat, lng: r.lng });
  for (const r of p) {
    ex.persons.set(r.id, {
      id: r.id,
      givenNames: r.givenNames,
      surname: r.surname,
      birthSurname: r.birthSurname,
      otherSurnames: r.otherSurnames,
      nickname: r.nickname,
      sex: r.sex,
      livingOverride: r.livingOverride,
      occupation: r.occupation,
      bio: r.bio,
      gedcomXref: r.gedcomXref,
      profileMediaId: r.profileMediaId,
      events: [],
    });
  }
  for (const r of u) {
    ex.unions.set(r.id, {
      id: r.id,
      partnerAId: r.partnerAId && ex.persons.has(r.partnerAId) ? r.partnerAId : null,
      partnerBId: r.partnerBId && ex.persons.has(r.partnerBId) ? r.partnerBId : null,
      type: r.type,
      orderA: r.orderA,
      orderB: r.orderB,
      endReason: r.endReason,
      notes: r.notes,
      gedcomXref: r.gedcomXref,
      events: [],
    });
  }
  for (const r of e) {
    const ev: ExEvent = {
      id: r.id,
      personId: r.personId,
      unionId: r.unionId,
      type: r.type,
      customLabel: r.customLabel,
      date: fromRow(r),
      placeId: r.placeId,
      description: r.description,
      cemeterySection: r.cemeterySection,
      graveRow: r.graveRow,
      graveNumber: r.graveNumber,
      graveLat: r.graveLat,
      graveLng: r.graveLng,
    };
    const owner = r.personId ? ex.persons.get(r.personId) : r.unionId ? ex.unions.get(r.unionId) : undefined;
    if (!owner) continue;
    owner.events.push(ev);
    ex.events.set(ev.id, ev);
  }
  for (const r of c) {
    if (ex.unions.has(r.unionId) && ex.persons.has(r.childId)) ex.children.push({ unionId: r.unionId, childId: r.childId, isPrimary: r.isPrimary });
  }
  for (const r of l) ex.links.set(r.id, { id: r.id, url: r.url });
  for (const r of lp) ex.linkPersons.add(`${r.linkId}|${r.personId}`);
  for (const r of g) ex.guardianships.add(`${r.childId}|${r.guardianId}`);
  for (const r of ci) ex.citations.add(citationKey(r));
  for (const r of m) ex.media.add(r.id);
  for (const r of taken) ex.taken.add(r.id);
  return ex;
}
