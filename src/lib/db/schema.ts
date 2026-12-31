import { sql } from "drizzle-orm";
import {
  bigint,
  bigserial,
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/*
  Konwencje: klucze uuid, created_at/updated_at wszędzie, miękkie usuwanie (deleted_at) dla obiektów,
  które użytkownik może „wyrzucić do kosza”. Wartości enumów są ASCII (np. „miedzy”, „malzenstwo”),
  polskie etykiety nadaje interfejs (`src/lib/labels.ts`).
  Każdy zapis danych genealogicznych idzie przez applyChange() (`src/lib/changes`).
*/

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
};
const softDelete = { deletedAt: timestamp("deleted_at", { withTimezone: true }) };

// ───────────────────────────── dostęp i bezpieczeństwo ─────────────────────────────

/** Role dostępu: podgląd < edycja < administrator. */
export const roleEnum = pgEnum("role", ["viewer", "editor", "admin"]);
export type Role = (typeof roleEnum.enumValues)[number];

/**
 * Hasła ról. Jeden wiersz na rolę, hasło wyłącznie jako hash argon2id.
 * `session_version` rośnie przy zmianie hasła → wszystkie sesje roli stają się nieważne.
 */
export const credentials = pgTable("credentials", {
  role: roleEnum("role").primaryKey(),
  passwordHash: text("password_hash").notNull(),
  sessionVersion: integer("session_version").notNull().default(1),
  totpSecretEnc: text("totp_secret_enc"),
  totpEnabled: boolean("totp_enabled").notNull().default(false),
  /** Ostatni użyty krok TOTP (30 s) — ten sam kod nie zadziała drugi raz. */
  totpLastStep: bigint("totp_last_step", { mode: "number" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Sesje. `id` to SHA-256 losowego tokena z ciasteczka — wyciek bazy nie daje działających sesji.
 */
export const sessions = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    role: roleEnum("role").notNull(),
    sessionVersion: integer("session_version").notNull(),
    editorName: text("editor_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ip: text("ip"),
    userAgent: text("user_agent"),
    country: text("country"),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [index("sessions_role_idx").on(t.role, t.expiresAt)],
);

/** Próby logowania — źródło limitów i widoku „Logowania” w panelu administratora. */
export const loginAttempts = pgTable(
  "login_attempts",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    role: roleEnum("role"),
    ip: text("ip").notNull(),
    success: boolean("success").notNull(),
    userAgent: text("user_agent"),
    country: text("country"),
    reason: text("reason"),
  },
  (t) => [index("login_attempts_ip_at_idx").on(t.ip, t.at), index("login_attempts_at_idx").on(t.at)],
);

/**
 * Dziennik bezpieczeństwa — wyłącznie dopisywanie (trigger blokuje UPDATE i DELETE; patrz migracja 0003).
 * Typy: logowanie, wylogowanie, zmiana_hasla, konfiguracja_2fa, alert, eksport.
 */
export const securityLog = pgTable(
  "security_log",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    type: text("type").notNull(),
    role: roleEnum("role"),
    ip: text("ip"),
    userAgent: text("user_agent"),
    country: text("country"),
    details: jsonb("details"),
  },
  (t) => [index("security_log_at_idx").on(t.at)],
);

// ───────────────────────────── dane genealogiczne ─────────────────────────────

export const sexEnum = pgEnum("sex", ["M", "K", "N"]);
export const dateQualifierEnum = pgEnum("date_qualifier", ["dokladna", "ok", "przed", "po", "miedzy"]);
export const unionTypeEnum = pgEnum("union_type", ["malzenstwo", "nieformalny", "nieznany"]);
export const unionEndEnum = pgEnum("union_end", ["smierc", "rozwod", "separacja", "brak"]);
export const childRelationEnum = pgEnum("child_relation", ["biologiczne", "adoptowane", "przysposobione", "wychowanek"]);
export const placeKindEnum = pgEnum("place_kind", ["miejscowosc", "parafia", "cmentarz", "inne"]);
export const mediaKindEnum = pgEnum("media_kind", ["portret", "nagrobek", "dokument", "rodzinne", "inne"]);
export const linkKindEnum = pgEnum("link_kind", ["wikipedia", "artykul", "nekrolog", "baza", "grob", "inne"]);
export const changeActionEnum = pgEnum("change_action", ["create", "update", "delete"]);

/**
 * Data niepewna (`src/lib/dates`). `date_sort_key` jest kolumną generowaną — ta sama formuła co `sortKey()` w TS:
 *   dokładna/ok/między: (r·10000 + m·100 + d)·10 + 5 · przed: (…)·10 − 1 · po: (r·10000 + (m|99)·100 + (d|99))·10 + 9
 */
const SORT_KEY_SQL = sql.raw(`CASE WHEN date_year IS NULL THEN NULL
  WHEN date_qualifier = 'przed' THEN ((date_year::bigint * 10000) + COALESCE(date_month, 0) * 100 + COALESCE(date_day, 0)) * 10 - 1
  WHEN date_qualifier = 'po' THEN ((date_year::bigint * 10000) + COALESCE(date_month, 99) * 100 + COALESCE(date_day, 99)) * 10 + 9
  ELSE ((date_year::bigint * 10000) + COALESCE(date_month, 0) * 100 + COALESCE(date_day, 0)) * 10 + 5 END`);

const fuzzyDate = {
  dateQualifier: dateQualifierEnum("date_qualifier"),
  dateYear: smallint("date_year"),
  dateMonth: smallint("date_month"),
  dateDay: smallint("date_day"),
  date2Year: smallint("date2_year"),
  date2Month: smallint("date2_month"),
  date2Day: smallint("date2_day"),
};

function fuzzyDateChecks(table: string) {
  return [
    check(`${table}_date_month_chk`, sql.raw("date_month IS NULL OR date_month BETWEEN 1 AND 12")),
    check(`${table}_date_day_chk`, sql.raw("date_day IS NULL OR (date_day BETWEEN 1 AND 31 AND date_month IS NOT NULL)")),
    check(`${table}_date2_month_chk`, sql.raw("date2_month IS NULL OR date2_month BETWEEN 1 AND 12")),
    check(`${table}_date2_day_chk`, sql.raw("date2_day IS NULL OR (date2_day BETWEEN 1 AND 31 AND date2_month IS NOT NULL)")),
    check(`${table}_date_year_chk`, sql.raw("date_year IS NULL OR date_qualifier IS NOT NULL")),
  ];
}

export const places = pgTable("places", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  kind: placeKindEnum("kind").notNull().default("miejscowosc"),
  /** Dopisek do nazwy (np. „pow. sokołowski”, „parafia św. Anny”). */
  details: text("details"),
  lat: doublePrecision("lat"),
  lng: doublePrecision("lng"),
  geocodedAt: timestamp("geocoded_at", { withTimezone: true }),
  ...timestamps,
  ...softDelete,
});

export const persons = pgTable(
  "persons",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    givenNames: text("given_names").array().notNull().default(sql`'{}'::text[]`),
    surname: text("surname"),
    birthSurname: text("birth_surname"),
    otherSurnames: text("other_surnames").array().notNull().default(sql`'{}'::text[]`),
    nickname: text("nickname"),
    sex: sexEnum("sex").notNull().default("N"),
    /** null = wyliczane (brak zgonu i urodzenie < 110 lat temu); true/false = nadpisane ręcznie. */
    livingOverride: boolean("living_override"),
    occupation: text("occupation"),
    bio: text("bio"),
    profileMediaId: uuid("profile_media_id"),
    /** Przycięcie zdjęcia profilowego {x,y,w,h} w ułamkach 0–1 miniatury (kwadrat w pikselach). null = środek. */
    profileCrop: jsonb("profile_crop"),
    gedcomXref: text("gedcom_xref"),
    /** Tekst do wyszukiwania bez polskich znaków (ł→l). Utrzymywany triggerem — nie zapisywać ręcznie. */
    searchText: text("search_text").notNull().default(""),
    ...timestamps,
    ...softDelete,
  },
  (t) => [index("persons_surname_idx").on(t.surname, t.birthSurname)],
);

export const unions = pgTable(
  "unions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    partnerAId: uuid("partner_a_id").references(() => persons.id),
    partnerBId: uuid("partner_b_id").references(() => persons.id),
    type: unionTypeEnum("type").notNull().default("malzenstwo"),
    /** Który to związek dla partnera A / B (1., 2., …) — kolejność w bloku rodzinnym. */
    orderA: smallint("order_a").notNull().default(1),
    orderB: smallint("order_b").notNull().default(1),
    endReason: unionEndEnum("end_reason"),
    notes: text("notes"),
    gedcomXref: text("gedcom_xref"),
    ...timestamps,
    ...softDelete,
  },
  (t) => [
    index("unions_partner_a_idx").on(t.partnerAId),
    index("unions_partner_b_idx").on(t.partnerBId),
    check("unions_partners_chk", sql`${t.partnerAId} IS DISTINCT FROM ${t.partnerBId} OR ${t.partnerAId} IS NULL`),
  ],
);

/** Dziecko należy do związku. Adoptowane może być w dwóch — `is_primary` wskazuje rodzinę główną (układ). */
export const unionChildren = pgTable(
  "union_children",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    unionId: uuid("union_id")
      .notNull()
      .references(() => unions.id),
    childId: uuid("child_id")
      .notNull()
      .references(() => persons.id),
    relation: childRelationEnum("relation").notNull().default("biologiczne"),
    birthOrder: smallint("birth_order"),
    isPrimary: boolean("is_primary").notNull().default(true),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("union_children_union_child_uq").on(t.unionId, t.childId),
    index("union_children_child_idx").on(t.childId),
  ],
);

/** „Wychowywane przez” bez adopcji. */
export const guardianships = pgTable(
  "guardianships",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    childId: uuid("child_id")
      .notNull()
      .references(() => persons.id),
    guardianId: uuid("guardian_id")
      .notNull()
      .references(() => persons.id),
    note: text("note"),
    ...timestamps,
  },
  (t) => [uniqueIndex("guardianships_uq").on(t.childId, t.guardianId)],
);

export const events = pgTable(
  "events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: uuid("person_id").references(() => persons.id),
    unionId: uuid("union_id").references(() => unions.id),
    /** urodzenie, chrzest, smierc, pochowek, slub, rozwod, … , inne (lista w `src/lib/labels.ts`). */
    type: text("type").notNull(),
    customLabel: text("custom_label"),
    ...fuzzyDate,
    dateSortKey: bigint("date_sort_key", { mode: "number" }).generatedAlwaysAs(SORT_KEY_SQL),
    placeId: uuid("place_id").references(() => places.id),
    description: text("description"),
    cemeterySection: text("cemetery_section"),
    graveRow: text("grave_row"),
    graveNumber: text("grave_number"),
    graveLat: doublePrecision("grave_lat"),
    graveLng: doublePrecision("grave_lng"),
    ...timestamps,
    ...softDelete,
  },
  (t) => [
    index("events_person_idx").on(t.personId),
    index("events_union_idx").on(t.unionId),
    check("events_owner_chk", sql`num_nonnulls(${t.personId}, ${t.unionId}) = 1`),
    ...fuzzyDateChecks("events"),
  ],
);

export const media = pgTable("media", {
  id: uuid("id").primaryKey().defaultRandom(),
  kind: mediaKindEnum("kind").notNull(),
  mimeType: text("mime_type").notNull(),
  storagePath: text("storage_path").notNull(),
  thumbPath: text("thumb_path"),
  originalPath: text("original_path"),
  width: integer("width"),
  height: integer("height"),
  pageCount: integer("page_count"),
  caption: text("caption"),
  ...fuzzyDate,
  placeId: uuid("place_id").references(() => places.id),
  eventId: uuid("event_id").references(() => events.id),
  sizeBytes: integer("size_bytes"),
  uploadedBy: text("uploaded_by"),
  /** Źródło pliku (np. „AP Poznań, USC Kościan”) i strona, z której pochodzi. */
  source: text("source"),
  sourceUrl: text("source_url"),
  /** Przepisana treść dokumentu (w języku oryginału) i jej tłumaczenie na polski. */
  transcription: text("transcription"),
  translation: text("translation"),
  ...timestamps,
  ...softDelete,
  /** Pliki trwale usunięte z magazynu (30 dni po przeniesieniu do kosza) — wiersza nie da się już przywrócić. */
  purgedAt: timestamp("purged_at", { withTimezone: true }),
}, (t) => [...fuzzyDateChecks("media"), index("media_event_idx").on(t.eventId)]);

export const mediaTags = pgTable(
  "media_tags",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    mediaId: uuid("media_id")
      .notNull()
      .references(() => media.id),
    personId: uuid("person_id")
      .notNull()
      .references(() => persons.id),
    /** Zaznaczenie twarzy {x,y,w,h} w ułamkach 0–1. */
    face: jsonb("face"),
    ...timestamps,
  },
  (t) => [uniqueIndex("media_tags_uq").on(t.mediaId, t.personId), index("media_tags_person_idx").on(t.personId)],
);

/** Nazwany fragment skanu („wpis nr 12”, „podpis ojca”): prostokąt {x,y,w,h} w ułamkach 0–1 obrazu. Tylko obrazy, nie PDF. */
export const mediaRegions = pgTable(
  "media_regions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    mediaId: uuid("media_id")
      .notNull()
      .references(() => media.id),
    label: text("label").notNull(),
    rect: jsonb("rect").notNull(),
    position: integer("position").notNull().default(0),
    ...timestamps,
  },
  (t) => [index("media_regions_media_idx").on(t.mediaId)],
);

export const links = pgTable(
  "links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    url: text("url").notNull(),
    title: text("title"),
    kind: linkKindEnum("kind").notNull().default("inne"),
    note: text("note"),
    ...timestamps,
    ...softDelete,
  },
  (t) => [check("links_url_chk", sql`${t.url} ~* '^https?://'`)],
);

export const linkPersons = pgTable(
  "link_persons",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    linkId: uuid("link_id")
      .notNull()
      .references(() => links.id),
    personId: uuid("person_id")
      .notNull()
      .references(() => persons.id),
    ...timestamps,
  },
  (t) => [uniqueIndex("link_persons_uq").on(t.linkId, t.personId), index("link_persons_person_idx").on(t.personId)],
);

/** Dowód: wskazuje, *co* potwierdza (zdarzenie / osobę / związek) i *czym* (plik / link). */
export const citations = pgTable(
  "citations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: uuid("event_id").references(() => events.id),
    personId: uuid("person_id").references(() => persons.id),
    unionId: uuid("union_id").references(() => unions.id),
    mediaId: uuid("media_id").references(() => media.id),
    linkId: uuid("link_id").references(() => links.id),
    page: integer("page"),
    reference: text("reference"),
    note: text("note"),
    ...timestamps,
  },
  (t) => [
    check("citations_subject_chk", sql`num_nonnulls(${t.eventId}, ${t.personId}, ${t.unionId}) = 1`),
    check("citations_source_chk", sql`num_nonnulls(${t.mediaId}, ${t.linkId}) = 1`),
    index("citations_event_idx").on(t.eventId),
    index("citations_person_idx").on(t.personId),
  ],
);

export const certaintyEnum = pgEnum("certainty", ["pewne", "prawdopodobne", "do_sprawdzenia"]);

/** Ciekawostka z badań (jedna może dotyczyć kilku osób albo żadnej). `number` = stały numer, np. „C72”. */
export const curiosities = pgTable("curiosities", {
  id: uuid("id").primaryKey().defaultRandom(),
  number: text("number").notNull(),
  body: text("body").notNull(),
  source: text("source"),
  certainty: certaintyEnum("certainty").notNull().default("do_sprawdzenia"),
  /** Jak ciekawa jest dla rodziny: 5 = najciekawsza, 1 = drobiazg; null = jeszcze nieoceniona. */
  interest: smallint("interest"),
  ...timestamps,
  ...softDelete,
});

export const curiosityPersons = pgTable(
  "curiosity_persons",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    curiosityId: uuid("curiosity_id")
      .notNull()
      .references(() => curiosities.id),
    personId: uuid("person_id")
      .notNull()
      .references(() => persons.id),
    ...timestamps,
  },
  (t) => [uniqueIndex("curiosity_persons_uq").on(t.curiosityId, t.personId), index("curiosity_persons_person_idx").on(t.personId)],
);

export const storyKindEnum = pgEnum("story_kind", ["opowiesc", "rozdzial"]);

/** Opowieść (na osi czasu rodziny) albo rozdział kroniki. `number` = stały numer z folderu badań, np. „O05”, „R1”. */
export const stories = pgTable(
  "stories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    number: text("number").notNull(),
    kind: storyKindEnum("kind").notNull().default("opowiesc"),
    title: text("title").notNull(),
    ...fuzzyDate,
    body: text("body").notNull(),
    source: text("source"),
    certainty: certaintyEnum("certainty").notNull().default("do_sprawdzenia"),
    ...timestamps,
    ...softDelete,
  },
  () => [...fuzzyDateChecks("stories")],
);

export const storyPersons = pgTable(
  "story_persons",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    storyId: uuid("story_id")
      .notNull()
      .references(() => stories.id),
    personId: uuid("person_id")
      .notNull()
      .references(() => persons.id),
    ...timestamps,
  },
  (t) => [uniqueIndex("story_persons_uq").on(t.storyId, t.personId), index("story_persons_person_idx").on(t.personId)],
);

/** Pliki opowieści w kolejności — w tekście „[plik 2]” oznacza drugi. */
export const storyMedia = pgTable(
  "story_media",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    storyId: uuid("story_id")
      .notNull()
      .references(() => stories.id),
    mediaId: uuid("media_id")
      .notNull()
      .references(() => media.id),
    position: integer("position").notNull().default(0),
    ...timestamps,
  },
  (t) => [uniqueIndex("story_media_uq").on(t.storyId, t.mediaId), index("story_media_media_idx").on(t.mediaId)],
);

/**
 * Wysyłanie danych z folderu badań (`src/lib/sync`). Każde wysłanie = jedna paczka zmian + stan folderu z tej chwili
 * (`base`), z którym porównujemy następne wysłanie. Paczka cofnięta w Historii → jej stan się nie liczy.
 */
export const syncRuns = pgTable("sync_runs", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  /** null — wysłanie bez zmian w drzewie (np. tylko rozstrzygnięte konflikty). */
  batchId: uuid("batch_id"),
  /** Wysłanie, względem którego policzono to (null — pierwsze). Cofnięcie tamtego unieważnia też ten stan. */
  previousId: bigint("previous_id", { mode: "number" }),
  summary: jsonb("summary").notNull(),
  base: jsonb("base").notNull(),
});

/** Pliki przyjęte z folderu, sprawdzone i gotowe w magazynie (zanim powstanie wiersz `media`). */
export const syncFiles = pgTable("sync_files", {
  mediaId: uuid("media_id").primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  mime: text("mime").notNull(),
  thumbMime: text("thumb_mime"),
  width: integer("width"),
  height: integer("height"),
  sizeBytes: integer("size_bytes").notNull(),
});

/** Ustawienia: `me_person_id`, `family_name`, `read_only_mode`, `sex_colors`, … */
export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Historia zmian. Każda zmiana danych = jeden wpis z pełnym stanem przed i po (wiersz jako JSON, nazwy kolumn z bazy).
 * Wpisy jednej operacji użytkownika mają wspólne `batch_id`. Cofnięcie tworzy nową paczkę wpisów,
 * a oryginalne dostają `undone_by` = id paczki cofającej.
 */
export const changeLog = pgTable(
  "change_log",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    editorName: text("editor_name"),
    role: roleEnum("role"),
    action: changeActionEnum("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: uuid("entity_id").notNull(),
    before: jsonb("before"),
    after: jsonb("after"),
    batchId: uuid("batch_id").notNull(),
    batchLabel: text("batch_label"),
    /** Paczka, która jest cofnięciem tej (null = paczka zwykła). */
    undoOf: uuid("undo_of"),
    /** Paczka, która cofnęła ten wpis. */
    undoneBy: uuid("undone_by"),
    sessionId: text("session_id"),
  },
  (t) => [
    index("change_log_created_idx").on(t.createdAt),
    index("change_log_entity_idx").on(t.entityType, t.entityId),
    index("change_log_batch_idx").on(t.batchId),
  ],
);
