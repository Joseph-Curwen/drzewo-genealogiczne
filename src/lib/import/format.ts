import { z } from "zod";

/*
  Format importu JSON (opis dla ludzi: `docs/import-format.md`). Ten sam kształt ma:
  - eksport JSON (pełna kopia danych, obiekty z `id`),
  - wynik odczytu pliku GEDCOM (`src/lib/gedcom/to-package.ts`),
  - dane przykładowe (`tests/fixtures/sample-family.json`, bez sekcji plików).
  Każdy obiekt ma `key` (dowolny tekst, do odwołań w pliku) i/lub `id` (UUID — gdy taki obiekt jest już w drzewie,
  import go dopasowuje zamiast tworzyć nowy). Odwołania (`a`, `b`, `child`, `place`, `persons`…) podają `key` albo `id`.
*/

const comment = { $comment: z.string().optional() };
const str = (max: number) => z.string().max(max, `Tekst może mieć najwyżej ${max} znaków.`);
const opt = (max: number) => str(max).nullish();
const ref = z.string().min(1).max(100);
const uuid = z.uuid("Pole „id” musi być identyfikatorem UUID.");

export const importEventSchema = z
  .object({
    ...comment,
    id: uuid.optional(),
    key: ref.optional(),
    type: z.string().min(1),
    customLabel: opt(80),
    date: opt(40),
    place: ref.nullish(),
    description: opt(5000),
    cemeterySection: opt(40),
    graveRow: opt(40),
    graveNumber: opt(40),
    graveLat: z.number().nullish(),
    graveLng: z.number().nullish(),
  })
  .strict();

export const importPlaceSchema = z
  .object({
    ...comment,
    id: uuid.optional(),
    key: ref.optional(),
    name: str(200).min(1, "Miejsce musi mieć nazwę."),
    kind: z.enum(["miejscowosc", "parafia", "cmentarz", "inne"]).optional(),
    details: opt(300),
    lat: z.number().nullish(),
    lng: z.number().nullish(),
  })
  .strict();

export const importPersonSchema = z
  .object({
    ...comment,
    id: uuid.optional(),
    key: ref.optional(),
    givenNames: z.array(str(60)).max(10).optional(),
    surname: opt(80),
    birthSurname: opt(80),
    otherSurnames: z.array(str(60)).max(10).optional(),
    nickname: opt(80),
    sex: z.enum(["M", "K", "N"]).optional(),
    /** true/false — nadpisuje wyliczenie „żyje” (brak = wyliczane). */
    living: z.boolean().nullish(),
    occupation: opt(200),
    bio: opt(20000),
    gedcomXref: opt(40),
    /** Zdjęcie profilowe — `id` pliku już wgranego do drzewa (z eksportu JSON); inaczej pomijane. */
    profileMedia: uuid.nullish(),
    profileCrop: z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() }).nullish(),
    events: z.array(importEventSchema).optional(),
  })
  .strict();

export const importChildSchema = z
  .object({
    ...comment,
    child: ref,
    relation: z.enum(["biologiczne", "adoptowane", "przysposobione", "wychowanek"]).optional(),
    birthOrder: z.number().int().min(1).max(50).nullish(),
    /** false — to nie jest rodzina główna dziecka (np. biologiczna przy adopcji); linia przerywana. */
    primary: z.boolean().optional(),
  })
  .strict();

export const importUnionSchema = z
  .object({
    ...comment,
    id: uuid.optional(),
    key: ref.optional(),
    a: ref.nullish(),
    b: ref.nullish(),
    type: z.enum(["malzenstwo", "nieformalny", "nieznany"]).optional(),
    orderA: z.number().int().min(1).max(20).optional(),
    orderB: z.number().int().min(1).max(20).optional(),
    end: z.enum(["smierc", "rozwod", "separacja", "brak"]).nullish(),
    notes: opt(5000),
    gedcomXref: opt(40),
    events: z.array(importEventSchema).optional(),
    children: z.array(importChildSchema).optional(),
  })
  .strict();

export const importGuardianshipSchema = z.object({ ...comment, child: ref, guardian: ref, note: opt(1000) }).strict();

export const importLinkSchema = z
  .object({
    ...comment,
    id: uuid.optional(),
    key: ref.optional(),
    url: str(2000).regex(/^https?:\/\/\S+$/i, "Adres linku musi zaczynać się od http:// lub https://."),
    title: opt(300),
    kind: z.enum(["wikipedia", "artykul", "nekrolog", "baza", "grob", "inne"]).optional(),
    note: opt(2000),
    persons: z.array(ref).optional(),
  })
  .strict();

export const importCitationSchema = z
  .object({
    ...comment,
    /** Czego dowodzi: zdarzenia (key/id zdarzenia), osoby albo związku — dokładnie jedno. */
    event: ref.nullish(),
    person: ref.nullish(),
    union: ref.nullish(),
    /** Czym: link z sekcji `links` albo plik już wgrany do drzewa (`id` pliku) — dokładnie jedno. */
    link: ref.nullish(),
    media: uuid.nullish(),
    page: z.number().int().min(1).max(100000).nullish(),
    reference: opt(500),
    note: opt(2000),
  })
  .strict();

export const importPackageSchema = z
  .object({
    ...comment,
    format: z.literal("drzewo-genealogiczne").optional(),
    wersja: z.literal(1).optional(),
    eksport: z.string().optional(),
    rodzina: z.string().nullish(),
    settings: z.record(z.string(), z.unknown()).optional(),
    places: z.array(importPlaceSchema).default([]),
    persons: z.array(importPersonSchema).default([]),
    unions: z.array(importUnionSchema).default([]),
    guardianships: z.array(importGuardianshipSchema).default([]),
    links: z.array(importLinkSchema).default([]),
    citations: z.array(importCitationSchema).default([]),
    /** Opisy plików z eksportu (same pliki nie są częścią eksportu) — przy imporcie pomijane. */
    media: z.array(z.unknown()).optional(),
    mediaCitations: z.array(z.unknown()).optional(),
  })
  .strict();

export type ImportEvent = z.infer<typeof importEventSchema>;
export type ImportPlace = z.infer<typeof importPlaceSchema>;
export type ImportPerson = z.infer<typeof importPersonSchema>;
export type ImportUnion = z.infer<typeof importUnionSchema>;
export type ImportChild = z.infer<typeof importChildSchema>;
export type ImportLink = z.infer<typeof importLinkSchema>;
export type ImportCitation = z.infer<typeof importCitationSchema>;
export type ImportPackage = z.infer<typeof importPackageSchema>;
export type ImportPackageInput = z.input<typeof importPackageSchema>;

/** Ścieżka błędu zod → „osoby[3].events[0].date”. */
const PATH_PL: Record<string, string> = {
  persons: "osoby",
  unions: "związki",
  places: "miejsca",
  links: "linki",
  citations: "dowody",
  guardianships: "opieka",
  events: "zdarzenia",
  children: "dzieci",
};

export function issuePath(path: readonly PropertyKey[]): string {
  let out = "";
  for (const p of path) {
    if (typeof p === "number") out += `[${p + 1}]`;
    else out += (out ? "." : "") + (PATH_PL[String(p)] ?? String(p));
  }
  return out;
}

/** Odczyt pliku JSON → paczka albo lista błędów po polsku. */
export function parseImportJson(text: string): { pkg: ImportPackage | null; errors: string[] } {
  let raw: unknown;
  try {
    raw = JSON.parse(text.replace(/^﻿/, ""));
  } catch (e) {
    return { pkg: null, errors: [`To nie jest poprawny plik JSON: ${(e as Error).message}`] };
  }
  const parsed = importPackageSchema.safeParse(raw);
  if (!parsed.success) {
    const errors = parsed.error.issues.slice(0, 20).map((i) => {
      const where = issuePath(i.path);
      const msg = i.code === "unrecognized_keys" ? `nieznane pole: ${i.keys.join(", ")}` : i.message;
      return where ? `${where}: ${msg}` : msg;
    });
    if (parsed.error.issues.length > 20) errors.push(`…oraz ${parsed.error.issues.length - 20} innych błędów.`);
    return { pkg: null, errors };
  }
  return { pkg: parsed.data, errors: [] };
}
