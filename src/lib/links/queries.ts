import { sql } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { storyUrl, type StoryKind } from "@/lib/stories/model";
import { folderPaths } from "@/lib/sync/runs";
import { buildKnown, findLinks, type Known, type Links } from "./links";

/** Spis dokumentów i numerów trzymany w pamięci procesu, dopóki nic się w nich nie zmieni. */
const cache = new WeakMap<Db, { mark: string; known: Known }>();

async function loadKnown(database: Db): Promise<Known> {
  const [m] = await database.execute<{ mark: string }>(sql`select concat_ws('/',
    (select coalesce(max(id), 0) from change_log), (select coalesce(max(id), 0) from sync_runs),
    (select count(*) || ':' || coalesce(max(updated_at)::text, '') || ':' || count(deleted_at) from media),
    (select count(*) || ':' || coalesce(max(updated_at)::text, '') || ':' || count(deleted_at) from curiosities),
    (select count(*) || ':' || coalesce(max(updated_at)::text, '') || ':' || count(deleted_at) from stories)) as mark`);
  const hit = cache.get(database);
  if (hit?.mark === m!.mark) return hit.known;
  const [paths, files, curiosities, stories] = await Promise.all([
    folderPaths(database),
    database.execute<{ id: string; caption: string | null; source: string | null; source_url: string | null }>(sql`select id, caption, source, source_url from media where deleted_at is null order by created_at, id`),
    database.execute<{ number: string }>(sql`select number from curiosities where deleted_at is null`),
    database.execute<{ number: string; kind: StoryKind }>(sql`select number, kind from stories where deleted_at is null`),
  ]);
  const pathOf = new Map([...paths].map(([path, id]) => [id, path]));
  const known = buildKnown(
    files.map((f) => ({ id: f.id, path: pathOf.get(f.id) ?? null, caption: f.caption, source: f.source, url: f.source_url })),
    new Map([...stories.map((s) => [s.number, storyUrl(s)] as const), ...curiosities.map((c) => [c.number, `/ciekawostki#${encodeURIComponent(c.number)}`] as const)]),
  );
  cache.set(database, { mark: m!.mark, known });
  return known;
}

/** Dokumenty, ciekawostki i opowieści wymienione w tych tekstach. */
export async function loadLinks(database: Db, texts: (string | null | undefined)[]): Promise<Links> {
  return texts.some((t) => t) ? findLinks(texts, await loadKnown(database)) : {};
}
