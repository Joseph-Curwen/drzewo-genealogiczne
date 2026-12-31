import { readFile } from "node:fs/promises";
import path from "node:path";
import { inArray, sql } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { citations, media, mediaTags } from "@/lib/db/schema";
import { mediaPaths, type StoredMime } from "@/lib/media/files";
import type { Rect } from "@/lib/media/model";
import type { FileStorage } from "@/lib/storage";
import { parseFixtureDate, sampleFixture, sampleId } from "./index";

/*
  Przykładowe pliki (E4): kilka zastępczych obrazków i jeden PDF (`src/lib/seed/pliki/`, generowane przez
  `scripts/gen-sample-media.mjs`) — bez zdjęć prawdziwych osób. Wgrywane do magazynu (lokalnego albo Supabase)
  i dopisywane do bazy bez historii zmian, jak reszta danych przykładowych. Wymagają wczytanych danych przykładowych.
  Na produkcji: przycisk w panelu administratora; lokalnie i w testach: `pnpm reset`, globalny setup e2e.
*/

export const SAMPLE_MEDIA_DIR = path.join(/* turbopackIgnore: true */ process.cwd(), "src", "lib", "seed", "pliki");

type FixtureMedia = {
  key: string;
  file: string;
  mime: StoredMime;
  kind: "portret" | "nagrobek" | "dokument" | "rodzinne" | "inne";
  caption: string;
  date?: string;
  place?: string;
  width?: number;
  height?: number;
  pageCount?: number;
  transcription?: string;
  translation?: string;
  event?: string;
  tags: { person: string; face?: Rect }[];
  profileOf?: { person: string; crop: Rect }[];
};
type FixtureMediaCitation = {
  event?: string;
  eventOf?: { person: string; type: string };
  media: string;
  page?: number;
  reference?: string;
};

const list = (sampleFixture as unknown as { media: FixtureMedia[] }).media;
const cites = (sampleFixture as unknown as { mediaCitations: FixtureMediaCitation[] }).mediaCitations;

export const sampleMediaId = (key: string) => sampleId(`media:${key}`);
export const SAMPLE_MEDIA_COUNT = list.length;

/** Wgrywa przykładowe pliki i zapisuje je w bazie (ponowne wywołanie podmienia je na świeże). */
export async function loadSampleMedia(database: Db, store: FileStorage, dir = SAMPLE_MEDIA_DIR): Promise<{ files: number }> {
  const personIds = [...new Set(list.flatMap((m) => [...m.tags.map((t) => t.person), ...(m.profileOf ?? []).map((p) => p.person)]))].map(sampleId);
  const present = await database.execute<{ id: string }>(sql`
    select id from persons where deleted_at is null and id in (${sql.join(personIds.map((id) => sql`${id}::uuid`), sql`, `)})`);
  if (present.length !== personIds.length) {
    throw new Error("Najpierw wczytaj dane przykładowe (docs/sql/dane-przykladowe.sql) — pliki dotyczą osób z tej fikcyjnej rodziny.");
  }

  // 1. Pliki do magazynu (najpierw pliki, potem wiersze — baza nigdy nie wskazuje na brakujący plik). Równolegle.
  const sizes = new Map<string, number>();
  await Promise.all(
    list.map(async (m) => {
      const id = sampleMediaId(m.key);
      const p = mediaPaths(id, m.mime, "image/webp");
      const ext = m.mime === "application/pdf" ? "pdf" : "webp";
      let main: Uint8Array;
      let thumb: Uint8Array;
      try {
        main = new Uint8Array(await readFile(path.join(/* turbopackIgnore: true */ dir, `${m.file}.${ext}`)));
        thumb = new Uint8Array(await readFile(path.join(/* turbopackIgnore: true */ dir, `${m.file}-miniatura.webp`)));
      } catch {
        throw new Error(`Brak pliku przykładowego „${m.file}” na serwerze.`);
      }
      await store.put(p.main, main, m.mime);
      await store.put(p.thumb!, thumb, "image/webp");
      sizes.set(id, main.byteLength);
    }),
  );

  // 2. Wiersze w jednej transakcji.
  const eventIdOf = async (c: FixtureMediaCitation | FixtureMedia, tx: Parameters<Parameters<Db["transaction"]>[0]>[0]) => {
    if ("eventOf" in c && c.eventOf) {
      const [row] = await tx.execute<{ id: string }>(sql`
        select id from events where deleted_at is null and person_id = ${sampleId(c.eventOf.person)} and type = ${c.eventOf.type}
        order by date_sort_key nulls last limit 1`);
      if (!row) throw new Error(`Brak zdarzenia ${c.eventOf.type} osoby ${c.eventOf.person} w danych przykładowych.`);
      return row.id;
    }
    return c.event ? sampleId(`event:${c.event}`) : null;
  };

  await database.transaction(async (tx) => {
    const ids = list.map((m) => sampleMediaId(m.key));
    await tx.delete(citations).where(inArray(citations.mediaId, ids));
    await tx.delete(mediaTags).where(inArray(mediaTags.mediaId, ids));
    await tx.execute(sql`update persons set profile_media_id = null, profile_crop = null
      where profile_media_id in (${sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `)})`);
    await tx.delete(media).where(inArray(media.id, ids));

    for (const m of list) {
      const id = sampleMediaId(m.key);
      const p = mediaPaths(id, m.mime, "image/webp");
      const d = parseFixtureDate(m.date);
      const size = sizes.get(id) ?? null;
      await tx.insert(media).values({
        id,
        kind: m.kind,
        mimeType: m.mime,
        storagePath: p.main,
        thumbPath: p.thumb,
        width: m.width ?? null,
        height: m.height ?? null,
        pageCount: m.pageCount ?? null,
        caption: m.caption,
        dateQualifier: d.date_qualifier,
        dateYear: d.date_year,
        dateMonth: d.date_month,
        dateDay: d.date_day,
        date2Year: d.date2_year,
        date2Month: d.date2_month,
        date2Day: d.date2_day,
        placeId: m.place ? sampleId(`place:${m.place}`) : null,
        eventId: await eventIdOf(m, tx),
        sizeBytes: size,
        uploadedBy: "dane przykładowe",
        transcription: m.transcription ?? null,
        translation: m.translation ?? null,
      });
      for (const t of m.tags) {
        await tx.insert(mediaTags).values({ id: sampleId(`mt:${m.key}:${t.person}`), mediaId: id, personId: sampleId(t.person), face: t.face ?? null });
      }
      for (const pr of m.profileOf ?? []) {
        await tx.execute(sql`update persons set profile_media_id = ${id}, profile_crop = ${JSON.stringify(pr.crop)}::jsonb where id = ${sampleId(pr.person)}`);
      }
    }
    for (const [i, c] of cites.entries()) {
      await tx.insert(citations).values({
        id: sampleId(`mcit:${i}`),
        eventId: await eventIdOf(c, tx),
        mediaId: sampleMediaId(c.media),
        page: c.page ?? null,
        reference: c.reference ?? null,
      });
    }
  });
  return { files: list.length };
}
