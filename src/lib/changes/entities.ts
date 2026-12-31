import { getTableColumns, getTableName, type Table } from "drizzle-orm";
import { z } from "zod";
import { DATE_QUALIFIERS, validateFuzzyDate } from "@/lib/dates";
import {
  certaintyEnum,
  childRelationEnum,
  citations,
  curiosities,
  curiosityPersons,
  events,
  guardianships,
  linkKindEnum,
  linkPersons,
  links,
  media,
  mediaKindEnum,
  mediaRegions,
  mediaTags,
  persons,
  placeKindEnum,
  places,
  sexEnum,
  stories,
  storyKindEnum,
  storyMedia,
  storyPersons,
  unionChildren,
  unionEndEnum,
  unions,
  unionTypeEnum,
} from "@/lib/db/schema";
import { EVENT_TYPES, PERSON_EVENT_TYPES, UNION_EVENT_TYPES } from "@/lib/labels";
import { STORED_MIME } from "@/lib/media/files";

/*
  Rejestr encji zapisywanych przez applyChange(). Dla każdej: tabela, schemat zod danych wejściowych
  (klucze jak w Drizzle, camelCase) i informacja, czy usuwanie jest miękkie (deleted_at) czy twarde.
*/

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Tekst może mieć najwyżej ${max} znaków.`)
    .transform((s) => (s === "" ? null : s))
    .nullable();
const id = z.uuid("Nieprawidłowy identyfikator.");
const optId = id.nullable();
const nameList = z.array(z.string().trim().min(1).max(60)).max(10);
const fraction = z.number().min(0).max(1);
/** Prostokąt w ułamkach 0–1 obrazu (zaznaczenie twarzy, przycięcie zdjęcia profilowego). */
const rect = z
  .object({ x: fraction, y: fraction, w: fraction.positive(), h: fraction.positive() })
  .strict()
  .refine((r) => r.x + r.w <= 1.0001 && r.y + r.h <= 1.0001, { message: "Zaznaczenie wychodzi poza zdjęcie." });

const personSchema = z
  .object({
    givenNames: nameList.default([]),
    surname: text(80).default(null),
    birthSurname: text(80).default(null),
    otherSurnames: nameList.default([]),
    nickname: text(80).default(null),
    sex: z.enum(sexEnum.enumValues).default("N"),
    livingOverride: z.boolean().nullable().default(null),
    occupation: text(200).default(null),
    bio: text(20000).default(null),
    profileMediaId: optId.default(null),
    profileCrop: rect.nullable().default(null),
    gedcomXref: text(40).default(null),
  })
  .strict()
  .refine((p) => p.givenNames.length > 0 || !!p.surname || !!p.birthSurname || !!p.nickname, {
    message: "Podaj przynajmniej imię albo nazwisko.",
  });

const unionSchema = z
  .object({
    partnerAId: optId.default(null),
    partnerBId: optId.default(null),
    type: z.enum(unionTypeEnum.enumValues).default("malzenstwo"),
    orderA: z.number().int().min(1).max(20).default(1),
    orderB: z.number().int().min(1).max(20).default(1),
    endReason: z.enum(unionEndEnum.enumValues).nullable().default(null),
    notes: text(5000).default(null),
    gedcomXref: text(40).default(null),
  })
  .strict()
  .refine((u) => u.partnerAId || u.partnerBId, { message: "Związek musi mieć przynajmniej jedną osobę." })
  .refine((u) => u.partnerAId !== u.partnerBId, { message: "Osoba nie może być w związku sama ze sobą." });

const unionChildSchema = z
  .object({
    unionId: id,
    childId: id,
    relation: z.enum(childRelationEnum.enumValues).default("biologiczne"),
    birthOrder: z.number().int().min(1).max(50).nullable().default(null),
    isPrimary: z.boolean().default(true),
  })
  .strict();

const guardianshipSchema = z
  .object({ childId: id, guardianId: id, note: text(1000).default(null) })
  .strict()
  .refine((g) => g.childId !== g.guardianId, { message: "Osoba nie może być własnym opiekunem." });

const dateFields = {
  dateQualifier: z.enum(DATE_QUALIFIERS).nullable().default(null),
  dateYear: z.number().int().nullable().default(null),
  dateMonth: z.number().int().nullable().default(null),
  dateDay: z.number().int().nullable().default(null),
  date2Year: z.number().int().nullable().default(null),
  date2Month: z.number().int().nullable().default(null),
  date2Day: z.number().int().nullable().default(null),
};

type DateInput = {
  dateQualifier: (typeof DATE_QUALIFIERS)[number] | null;
  dateYear: number | null;
  dateMonth: number | null;
  dateDay: number | null;
  date2Year: number | null;
  date2Month: number | null;
  date2Day: number | null;
};

function checkDate(v: DateInput, ctx: z.RefinementCtx) {
  if (v.dateYear == null) {
    if (v.dateMonth || v.dateDay || v.date2Year || v.date2Month || v.date2Day) {
      ctx.addIssue({ code: "custom", message: "Podaj rok daty.", path: ["dateYear"] });
    }
    return;
  }
  const problem = validateFuzzyDate({
    qualifier: v.dateQualifier ?? "dokladna",
    year: v.dateYear,
    month: v.dateMonth,
    day: v.dateDay,
    year2: v.date2Year,
    month2: v.date2Month,
    day2: v.date2Day,
  });
  if (problem) ctx.addIssue({ code: "custom", message: problem, path: ["dateYear"] });
}

const lat = z.number().min(-90).max(90).nullable().default(null);
const lng = z.number().min(-180).max(180).nullable().default(null);

const eventSchema = z
  .object({
    personId: optId.default(null),
    unionId: optId.default(null),
    type: z.enum(EVENT_TYPES),
    customLabel: text(80).default(null),
    ...dateFields,
    placeId: optId.default(null),
    description: text(5000).default(null),
    cemeterySection: text(40).default(null),
    graveRow: text(40).default(null),
    graveNumber: text(40).default(null),
    graveLat: lat,
    graveLng: lng,
  })
  .strict()
  .transform((e) => ({ ...e, dateQualifier: e.dateYear == null ? null : (e.dateQualifier ?? "dokladna") }))
  .superRefine((e, ctx) => {
    if (!!e.personId === !!e.unionId) {
      ctx.addIssue({ code: "custom", message: "Zdarzenie dotyczy albo osoby, albo związku.", path: ["personId"] });
    }
    if (e.personId && !(PERSON_EVENT_TYPES as readonly string[]).includes(e.type)) {
      ctx.addIssue({ code: "custom", message: "Ten rodzaj zdarzenia dotyczy związku, nie osoby.", path: ["type"] });
    }
    if (e.unionId && !(UNION_EVENT_TYPES as readonly string[]).includes(e.type)) {
      ctx.addIssue({ code: "custom", message: "Ten rodzaj zdarzenia dotyczy osoby, nie związku.", path: ["type"] });
    }
    if (e.type === "inne" && !e.customLabel) {
      ctx.addIssue({ code: "custom", message: "Dla zdarzenia „inne” wpisz nazwę.", path: ["customLabel"] });
    }
    checkDate(e, ctx);
  });

const placeSchema = z
  .object({
    name: z.string().trim().min(1, "Podaj nazwę miejsca.").max(200),
    kind: z.enum(placeKindEnum.enumValues).default("miejscowosc"),
    details: text(300).default(null),
    lat,
    lng,
  })
  .strict();

const linkSchema = z
  .object({
    url: z
      .string()
      .trim()
      .max(2000)
      .regex(/^https?:\/\/\S+$/i, "Adres musi zaczynać się od http:// lub https://."),
    title: text(300).default(null),
    kind: z.enum(linkKindEnum.enumValues).default("inne"),
    note: text(2000).default(null),
  })
  .strict();

const linkPersonSchema = z.object({ linkId: id, personId: id }).strict();

const citationSchema = z
  .object({
    eventId: optId.default(null),
    personId: optId.default(null),
    unionId: optId.default(null),
    mediaId: optId.default(null),
    linkId: optId.default(null),
    page: z.number().int().min(1).max(100000).nullable().default(null),
    reference: text(500).default(null),
    note: text(2000).default(null),
  })
  .strict()
  .refine((c) => [c.eventId, c.personId, c.unionId].filter(Boolean).length === 1, {
    message: "Dowód dotyczy dokładnie jednego: zdarzenia, osoby albo związku.",
  })
  .refine((c) => [c.mediaId, c.linkId].filter(Boolean).length === 1, {
    message: "Dowodem jest dokładnie jeden plik albo link.",
  });

/**
 * Plik (zdjęcie, skan, PDF). Pola opisowe zmienia użytkownik; pola techniczne (ścieżki, typ, rozmiar) ustawia
 * wyłącznie serwer po sprawdzeniu wgranego pliku (`src/lib/media/finalize.ts`) — patrz `systemKeys`.
 */
const mediaSchema = z
  .object({
    kind: z.enum(mediaKindEnum.enumValues).default("inne"),
    caption: text(1000).default(null),
    ...dateFields,
    placeId: optId.default(null),
    /** Zdarzenie, którego dotyczy plik (np. nagrobek → pochówek). */
    eventId: optId.default(null),
    mimeType: z.enum(STORED_MIME),
    storagePath: z.string().regex(/^m\/[0-9a-f-]{36}\/plik\.(webp|jpg|pdf)$/),
    thumbPath: z
      .string()
      .regex(/^m\/[0-9a-f-]{36}\/miniatura\.(webp|jpg)$/)
      .nullable()
      .default(null),
    originalPath: z.null().default(null),
    width: z.number().int().min(1).max(20000).nullable().default(null),
    height: z.number().int().min(1).max(20000).nullable().default(null),
    pageCount: z.number().int().min(1).max(100000).nullable().default(null),
    sizeBytes: z.number().int().min(0).nullable().default(null),
    uploadedBy: text(80).default(null),
    source: text(1000).default(null),
    sourceUrl: z
      .string()
      .trim()
      .max(2000)
      .regex(/^https?:\/\/\S+$/i, "Adres musi zaczynać się od http:// lub https://.")
      .nullable()
      .default(null),
    transcription: text(200_000).default(null),
    translation: text(200_000).default(null),
  })
  .strict()
  .transform((m) => ({ ...m, dateQualifier: m.dateYear == null ? null : (m.dateQualifier ?? "dokladna") }))
  .superRefine((m, ctx) => checkDate(m, ctx));

const mediaTagSchema = z.object({ mediaId: id, personId: id, face: rect.nullable().default(null) }).strict();

const curiositySchema = z
  .object({
    number: z.string().trim().min(1).max(20),
    body: z.string().trim().min(1, "Ciekawostka nie ma treści.").max(20000),
    source: text(2000).default(null),
    certainty: z.enum(certaintyEnum.enumValues).default("do_sprawdzenia"),
    interest: z.number().int().min(1).max(5).nullable().default(null),
  })
  .strict();

const curiosityPersonSchema = z.object({ curiosityId: id, personId: id }).strict();

/** Kolejność na liście (fragmenty skanu, pliki opowieści). */
const position = z.number().int().min(0).max(10_000).default(0);

const mediaRegionSchema = z.object({ mediaId: id, label: z.string().trim().min(1, "Podaj nazwę fragmentu.").max(200), rect, position }).strict();

const storySchema = z
  .object({
    number: z.string().trim().min(1).max(20),
    kind: z.enum(storyKindEnum.enumValues).default("opowiesc"),
    title: z.string().trim().min(1, "Opowieść nie ma tytułu.").max(300),
    ...dateFields,
    body: z.string().trim().min(1, "Opowieść nie ma treści.").max(200_000),
    source: text(5000).default(null),
    certainty: z.enum(certaintyEnum.enumValues).default("do_sprawdzenia"),
  })
  .strict()
  .transform((s) => ({ ...s, dateQualifier: s.dateYear == null ? null : (s.dateQualifier ?? "dokladna") }))
  .superRefine((s, ctx) => checkDate(s, ctx));

const storyPersonSchema = z.object({ storyId: id, personId: id }).strict();
const storyMediaSchema = z.object({ storyId: id, mediaId: id, position }).strict();

type EntityDef = {
  table: Table & { id: unknown };
  schema: z.ZodType<Record<string, unknown>>;
  /** Miękkie usuwanie (deleted_at) — obiekt trafia do kosza; twarde — wiersz znika. */
  soft: boolean;
  label: string;
  /** Pola ustawiane tylko przez serwer (nie przez formularz). Utworzenie obiektu wymaga ich od serwera. */
  systemKeys?: readonly string[];
};

export const MEDIA_SYSTEM_KEYS = [
  "mimeType",
  "storagePath",
  "thumbPath",
  "originalPath",
  "width",
  "height",
  "pageCount",
  "sizeBytes",
  "uploadedBy",
] as const;

export const ENTITIES = {
  person: { table: persons, schema: personSchema, soft: true, label: "osoba" },
  union: { table: unions, schema: unionSchema, soft: true, label: "związek" },
  unionChild: { table: unionChildren, schema: unionChildSchema, soft: false, label: "dziecko w związku" },
  guardianship: { table: guardianships, schema: guardianshipSchema, soft: false, label: "opieka" },
  event: { table: events, schema: eventSchema, soft: true, label: "zdarzenie" },
  place: { table: places, schema: placeSchema, soft: true, label: "miejsce" },
  link: { table: links, schema: linkSchema, soft: true, label: "link" },
  linkPerson: { table: linkPersons, schema: linkPersonSchema, soft: false, label: "link przy osobie" },
  citation: { table: citations, schema: citationSchema, soft: false, label: "dowód" },
  media: { table: media, schema: mediaSchema, soft: true, label: "plik", systemKeys: MEDIA_SYSTEM_KEYS },
  mediaTag: { table: mediaTags, schema: mediaTagSchema, soft: false, label: "osoba na zdjęciu" },
  curiosity: { table: curiosities, schema: curiositySchema, soft: true, label: "ciekawostka" },
  curiosityPerson: { table: curiosityPersons, schema: curiosityPersonSchema, soft: false, label: "osoba przy ciekawostce" },
  mediaRegion: { table: mediaRegions, schema: mediaRegionSchema, soft: false, label: "fragment skanu" },
  story: { table: stories, schema: storySchema, soft: true, label: "opowieść" },
  storyPerson: { table: storyPersons, schema: storyPersonSchema, soft: false, label: "osoba w opowieści" },
  storyMedia: { table: storyMedia, schema: storyMediaSchema, soft: false, label: "plik w opowieści" },
} satisfies Record<string, EntityDef>;

export type EntityType = keyof typeof ENTITIES;
export const ENTITY_TYPES = Object.keys(ENTITIES) as [EntityType, ...EntityType[]];

export function entityDef(type: string): EntityDef {
  const def = (ENTITIES as Record<string, EntityDef>)[type];
  if (!def) throw new Error(`Nieznany typ obiektu: ${type}`);
  return def;
}

/** Nazwa tabeli SQL i kolumny zapisywalne (bez generowanych) — do odtwarzania stanu z migawki JSON. */
export function tableMeta(type: string): { name: string; writable: string[]; inputKeys: Set<string> } {
  const def = entityDef(type);
  const cols = Object.values(getTableColumns(def.table)) as { name: string; generated?: unknown }[];
  const keys = Object.keys(getTableColumns(def.table));
  return {
    name: getTableName(def.table),
    writable: cols.filter((c) => !c.generated).map((c) => c.name),
    inputKeys: new Set(keys),
  };
}
