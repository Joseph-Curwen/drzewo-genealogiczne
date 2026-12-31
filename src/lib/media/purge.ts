import { sql } from "drizzle-orm";
import type { Db } from "@/lib/db";
import type { FileStorage } from "@/lib/storage";

/*
  Sprzątanie kosza plików (codziennie, Vercel Cron → `/api/cron/kosz`):
  - pliki usunięte (w koszu) dłużej niż 30 dni → usunięcie z magazynu, `media.purged_at` (wiersz zostaje w historii,
    ale „Cofnij” zgłosi, że pliku nie da się już przywrócić),
  - foldery w magazynie bez wiersza w bazie: porzucone wgrania (nigdy niezapisane) po 7 dniach, a pliki, których
    dodanie cofnięto — 30 dni po ostatniej zmianie (do tego czasu „Ponów” je przywróci).
  Bezpiecznik (audyt E8, S7): plik, o którym ta baza nic nie wie, może znaczyć, że to baza jest zła (odtworzona z kopii,
  inny `DATABASE_URL`). Gdy w bazie nie ma żadnego śladu plików albo nieznanych jest za dużo — nic nie kasujemy.
*/

export const TRASH_DAYS = 30;
const UPLOAD_DAYS = 7;
export const MAX_UNKNOWN = 20;
const DAY = 24 * 3600 * 1000;

const candidatePaths = (id: string) => ["plik.webp", "plik.jpg", "plik.pdf", "miniatura.webp", "miniatura.jpg"].map((f) => `m/${id}/${f}`);

export async function purgeTrash(database: Db, store: FileStorage, now = new Date()): Promise<{ purged: number; orphans: number; skipped: number }> {
  const limit = new Date(now.getTime() - TRASH_DAYS * DAY);
  const expired = await database.execute<{ id: string; storage_path: string; thumb_path: string | null }>(sql`
    select id, storage_path, thumb_path from media
    where deleted_at is not null and deleted_at < ${limit.toISOString()}::timestamptz and purged_at is null`);
  for (const m of expired) {
    await store.remove([m.storage_path, ...(m.thumb_path ? [m.thumb_path] : [])]);
    await database.execute(sql`delete from sync_files where media_id = ${m.id}`);
    await database.execute(sql`update media set purged_at = ${now.toISOString()}::timestamptz where id = ${m.id}`);
  }

  let orphans = 0;
  let skipped = 0;
  const folders = (await store.listMediaFolders()).filter((id) => /^[0-9a-f-]{36}$/.test(id));
  if (folders.length) {
    const ids = sql.join(folders.map((id) => sql`${id}::uuid`), sql`, `);
    const known = new Set((await database.execute<{ id: string }>(sql`select id from media where id in (${ids})`)).map((r) => r.id));
    const history = new Map(
      (
        await database.execute<{ id: string; last: string }>(sql`
          select entity_id as id, max(created_at)::text as last from change_log
          where entity_type = 'media' and entity_id in (${ids}) group by entity_id`)
      ).map((r) => [r.id, new Date(r.last)]),
    );
    const pending = new Map(
      (await database.execute<{ id: string; at: string }>(sql`select media_id as id, created_at::text as at from sync_files where media_id in (${ids})`)).map((r) => [r.id, new Date(r.at)]),
    );
    const stale: string[] = [];
    let unknown = 0;
    for (const id of folders) {
      if (known.has(id)) continue;
      const last = history.get(id);
      const queued = pending.get(id);
      const since = last ?? queued ?? (await store.folderDate(id));
      if (!since || since.getTime() > now.getTime() - (last ? TRASH_DAYS : UPLOAD_DAYS) * DAY) continue;
      stale.push(id);
      if (!last && !queued) unknown++;
    }
    const [trace] = await database.execute<{ any: boolean }>(
      sql`select exists(select 1 from media) or exists(select 1 from change_log where entity_type = 'media') as any`,
    );
    const suspicious = unknown > MAX_UNKNOWN || (unknown > 0 && !trace?.any);
    for (const id of stale) {
      if (suspicious && !history.has(id) && !pending.has(id)) {
        skipped++;
        continue;
      }
      await store.remove(candidatePaths(id));
      await database.execute(sql`delete from sync_files where media_id = ${id}`);
      orphans++;
    }
  }
  return { purged: expired.length, orphans, skipped };
}
