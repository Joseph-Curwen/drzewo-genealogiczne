import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import type { Db } from "@/lib/db";
import type { DateQualifier } from "@/lib/dates";
import { GENEALOGY_TABLES } from "@/lib/db/tables";
import fixture from "../../../tests/fixtures/sample-family.json";
import { generateLargeFixture } from "./large";

/*
  Dane przykładowe (fikcyjna rodzina) → wiersze tabel z deterministycznymi identyfikatorami.
  Jedno źródło dla: `pnpm seed` / `pnpm reset` (lokalnie), testów oraz pliku SQL do wklejenia w Supabase
  (`docs/sql/dane-przykladowe.sql`, generowany przez `pnpm seed:sql`).
*/

export type SampleFixture = typeof fixture;
export const sampleFixture: SampleFixture = fixture;

/** Stały UUID z klucza (np. „p01”) — ten sam przy każdym seedzie, więc linki i testy są stabilne. */
export function sampleId(key: string): string {
  const h = createHash("sha1").update(`drzewo-dane-przykladowe:${key}`).digest("hex");
  // Format UUID w wersji 5 (oparty na SHA-1), wariant RFC 4122.
  const variant = ((parseInt(h[16]!, 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

type DateCols = {
  date_qualifier: DateQualifier | null;
  date_year: number | null;
  date_month: number | null;
  date_day: number | null;
  date2_year: number | null;
  date2_month: number | null;
  date2_day: number | null;
};

/** „1852-03-12” | „1852-03” | „1852” | „ok 1852” | „przed 1900” | „po 1900-05” | „1890..1895” */
export function parseFixtureDate(input: string | undefined | null): DateCols {
  const empty: DateCols = {
    date_qualifier: null,
    date_year: null,
    date_month: null,
    date_day: null,
    date2_year: null,
    date2_month: null,
    date2_day: null,
  };
  if (!input) return empty;
  const ymd = (s: string) => {
    const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/.exec(s.trim());
    if (!m) throw new Error(`Zły format daty w danych przykładowych: „${input}”`);
    return [Number(m[1]), m[2] ? Number(m[2]) : null, m[3] ? Number(m[3]) : null] as const;
  };
  if (input.includes("..")) {
    const [a, b] = input.split("..");
    const [y, mo, d] = ymd(a!);
    const [y2, mo2, d2] = ymd(b!);
    return { date_qualifier: "miedzy", date_year: y, date_month: mo, date_day: d, date2_year: y2, date2_month: mo2, date2_day: d2 };
  }
  const q = /^(ok|przed|po)\s+(.+)$/.exec(input);
  const [y, mo, d] = ymd(q ? q[2]! : input);
  return { ...empty, date_qualifier: (q?.[1] as DateQualifier) ?? "dokladna", date_year: y, date_month: mo, date_day: d };
}

type Row = Record<string, unknown>;
export type SeedRows = Record<(typeof INSERT_ORDER)[number], Row[]>;

/** Kolejność wstawiania (klucze obce). */
export const INSERT_ORDER = [
  "places",
  "persons",
  "unions",
  "union_children",
  "guardianships",
  "events",
  "links",
  "link_persons",
  "citations",
  "settings",
] as const;

type FixtureEvent = {
  key?: string;
  type: string;
  customLabel?: string;
  date?: string;
  place?: string;
  description?: string;
  cemeterySection?: string;
  graveRow?: string;
  graveNumber?: string;
  graveLat?: number;
  graveLng?: number;
};

export function buildSeedRows(f: SampleFixture = sampleFixture): SeedRows {
  const rows: SeedRows = {
    places: [],
    persons: [],
    unions: [],
    union_children: [],
    guardianships: [],
    events: [],
    links: [],
    link_persons: [],
    citations: [],
    settings: [],
  };
  const eventKeys = new Map<string, string>();
  const placeId = (key: string | undefined) => (key ? sampleId(`place:${key}`) : null);
  let eventCounter = 0;
  const event = (owner: { person_id?: string; union_id?: string }, e: FixtureEvent) => {
    const id = sampleId(e.key ? `event:${e.key}` : `event:auto:${++eventCounter}`);
    if (e.key) eventKeys.set(e.key, id);
    rows.events.push({
      id,
      person_id: owner.person_id ?? null,
      union_id: owner.union_id ?? null,
      type: e.type,
      custom_label: e.customLabel ?? null,
      ...parseFixtureDate(e.date),
      place_id: placeId(e.place),
      description: e.description ?? null,
      cemetery_section: e.cemeterySection ?? null,
      grave_row: e.graveRow ?? null,
      grave_number: e.graveNumber ?? null,
      grave_lat: e.graveLat ?? null,
      grave_lng: e.graveLng ?? null,
    });
  };

  for (const p of f.places as { key: string; name: string; kind: string; details?: string; lat: number; lng: number }[]) {
    rows.places.push({ id: placeId(p.key), name: p.name, kind: p.kind, details: p.details ?? null, lat: p.lat, lng: p.lng });
  }

  for (const p of f.persons as (Record<string, unknown> & { key: string; events: FixtureEvent[] })[]) {
    const id = sampleId(p.key);
    rows.persons.push({
      id,
      given_names: p.givenNames ?? [],
      surname: p.surname ?? null,
      birth_surname: p.birthSurname ?? null,
      other_surnames: p.otherSurnames ?? [],
      nickname: p.nickname ?? null,
      sex: p.sex ?? "N",
      living_override: null,
      occupation: p.occupation ?? null,
      bio: p.bio ?? null,
    });
    for (const e of p.events) event({ person_id: id }, e);
  }

  for (const u of f.unions as (Record<string, unknown> & {
    key: string;
    a: string | null;
    b: string | null;
    events: FixtureEvent[];
    children: { child: string; relation?: string; birthOrder?: number; primary?: boolean }[];
  })[]) {
    const id = sampleId(u.key);
    rows.unions.push({
      id,
      partner_a_id: u.a ? sampleId(u.a) : null,
      partner_b_id: u.b ? sampleId(u.b) : null,
      type: u.type ?? "malzenstwo",
      order_a: u.orderA ?? 1,
      order_b: u.orderB ?? 1,
      end_reason: u.end ?? null,
      notes: u.notes ?? null,
    });
    for (const e of u.events) event({ union_id: id }, e);
    for (const c of u.children) {
      rows.union_children.push({
        id: sampleId(`uc:${u.key}:${c.child}`),
        union_id: id,
        child_id: sampleId(c.child),
        relation: c.relation ?? "biologiczne",
        birth_order: c.birthOrder ?? null,
        is_primary: c.primary ?? true,
      });
    }
  }

  for (const g of f.guardianships) {
    rows.guardianships.push({
      id: sampleId(`g:${g.child}:${g.guardian}`),
      child_id: sampleId(g.child),
      guardian_id: sampleId(g.guardian),
      note: g.note ?? null,
    });
  }

  for (const l of f.links as { key: string; url: string; title?: string; kind: string; note?: string; persons: string[] }[]) {
    const id = sampleId(`link:${l.key}`);
    rows.links.push({ id, url: l.url, title: l.title ?? null, kind: l.kind, note: l.note ?? null });
    for (const p of l.persons) rows.link_persons.push({ id: sampleId(`lp:${l.key}:${p}`), link_id: id, person_id: sampleId(p) });
  }

  f.citations.forEach((c: { event?: string; person?: string; union?: string; link: string; page?: number; reference?: string; note?: string }, i) => {
    const eventId = c.event ? eventKeys.get(c.event) : null;
    if (c.event && !eventId) throw new Error(`Dowód odwołuje się do nieznanego zdarzenia „${c.event}”`);
    rows.citations.push({
      id: sampleId(`cit:${i}`),
      event_id: eventId ?? null,
      person_id: c.person ? sampleId(c.person) : null,
      union_id: c.union ? sampleId(c.union) : null,
      media_id: null,
      link_id: sampleId(`link:${c.link}`),
      page: c.page ?? null,
      reference: c.reference ?? null,
      note: c.note ?? null,
    });
  });

  rows.settings.push(
    { key: "me_person_id", value: sampleId(f.settings.me_person_id) },
    { key: "family_name", value: f.settings.family_name },
    { key: "sample_data", value: true },
  );
  return rows;
}

/** Instrukcje SQL wstawiające dane (jedna na tabelę; dane jako JSON w cudzysłowie dolarowym). */
export function seedStatements(rows: SeedRows = buildSeedRows()): string[] {
  const out: string[] = [];
  for (const table of INSERT_ORDER) {
    const list = rows[table];
    if (list.length === 0) continue;
    const cols = [...new Set(list.flatMap((r) => Object.keys(r)))];
    const colSql = cols.map((c) => `"${c}"`).join(", ");
    const json = JSON.stringify(list);
    if (json.includes("$dane$")) throw new Error("Niedozwolony ciąg w danych");
    const conflict = table === "settings" ? ` ON CONFLICT ("key") DO UPDATE SET "value" = EXCLUDED."value", "updated_at" = now()` : "";
    out.push(
      `INSERT INTO "${table}" (${colSql})\nSELECT ${colSql} FROM jsonb_populate_recordset(NULL::"${table}", $dane$${json}$dane$::jsonb)${conflict};`,
    );
  }
  return out;
}

/** Czyści dane genealogiczne i historię zmian (hasła, sesje i dziennik bezpieczeństwa zostają). */
export function resetStatement(): string {
  return `TRUNCATE ${GENEALOGY_TABLES.map((t) => `"${t}"`).join(", ")} RESTART IDENTITY CASCADE;`;
}

export type SeedKind = "przyklad" | "duze";

/** Dane dla rodzaju: przykładowa rodzina (37 osób) albo duże drzewo testowe (500 osób, `pnpm gen:large`). */
export function seedRowsFor(kind: SeedKind): SeedRows {
  if (kind === "przyklad") return buildSeedRows();
  const rows = buildSeedRows(generateLargeFixture());
  const flag = rows.settings.find((r) => r.key === "sample_data")!;
  flag.value = "Dane testowe — 500 fikcyjnych osób do sprawdzenia wydajności drzewa.";
  return rows;
}

/** Identyfikatory osób z obu zestawów — blokada przed nadpisaniem prawdziwych danych. */
export function generatedPersonIds(): string[] {
  return [...seedRowsFor("przyklad").persons, ...seedRowsFor("duze").persons].map((p) => p.id as string);
}

/** Plik SQL do wklejenia w Supabase SQL Editor: blokada bezpieczeństwa + czyszczenie + dane. */
export function seedSqlFile(kind: SeedKind = "przyklad"): string {
  const rows = seedRowsFor(kind);
  const ids = generatedPersonIds()
    .map((id) => `'${id}'`)
    .join(", ");
  const header =
    kind === "przyklad"
      ? [
          "-- Dane przykładowe: fikcyjna rodzina Żółkiewskich i Łęckich (opis: docs/sample-family.md).",
          "-- PLIK GENEROWANY: pnpm seed:sql — nie edytuj ręcznie.",
        ]
      : [
          "-- Duże drzewo testowe: 500 fikcyjnych osób do sprawdzenia wydajności (src/lib/seed/large.ts).",
          "-- PLIK GENEROWANY: pnpm gen:large sql — nie edytuj ręcznie. Powrót do danych przykładowych: docs/sql/dane-przykladowe.sql.",
        ];
  return [
    ...header,
    "-- Usuwa wszystkie osoby, związki, zdarzenia, miejsca, linki i historię zmian, a potem wczytuje dane.",
    "-- Hasła, sesje i dziennik bezpieczeństwa zostają. Blokada poniżej przerywa wszystko, jeśli w bazie są osoby",
    "-- spoza danych przykładowych i testowych (np. prawdziwe dane po etapie E9).",
    "BEGIN;",
    "DO $$",
    "BEGIN",
    `  IF EXISTS (SELECT 1 FROM "persons" WHERE "id" NOT IN (${ids})) THEN`,
    "    RAISE EXCEPTION 'W bazie są osoby spoza danych przykładowych — przerwano, nic nie zmieniono.';",
    "  END IF;",
    "END $$;",
    resetStatement(),
    ...seedStatements(rows),
    "COMMIT;",
    "",
  ].join("\n");
}

/** Wczytuje dane przykładowe (po wyczyszczeniu) w jednej transakcji. */
export async function seedDatabase(database: Db, options: { reset?: boolean; kind?: SeedKind } = { reset: true }): Promise<void> {
  await database.transaction(async (tx) => {
    if (options.reset !== false) await tx.execute(sql.raw(resetStatement()));
    for (const s of seedStatements(seedRowsFor(options.kind ?? "przyklad"))) await tx.execute(sql.raw(s));
  });
}
