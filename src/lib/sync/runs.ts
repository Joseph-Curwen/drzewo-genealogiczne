import { sql } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { syncRuns } from "@/lib/db/schema";
import { getSettings } from "@/lib/settings";

/** Które paczki są teraz w mocy (cofnięta i ponowiona liczy się jako obowiązująca). */
async function appliedBatches(database: Db, ids: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  if (!ids.length) return out;
  const rows = await database.execute<{ batch: string; undone: string | null }>(sql`
    select batch_id::text as batch, min(undone_by::text) as undone from change_log
    where batch_id in (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)}) or undo_of is not null group by batch_id`);
  const undone = new Map(rows.map((r) => [r.batch, r.undone]));
  const active = (id: string): boolean => {
    let on = true;
    for (let u = undone.get(id); u; u = undone.get(u)) on = !on;
    return on;
  };
  for (const id of ids) if (undone.has(id) && active(id)) out.add(id);
  return out;
}

/** Ostatnie wysłanie, którego ani ono, ani żadne z poprzedzających nie zostało cofnięte (także przez „Przywróć stan z dnia…”). */
export async function lastValidRunId(database: Db): Promise<number | null> {
  const runs = await database.select({ id: syncRuns.id, createdAt: syncRuns.createdAt, batchId: syncRuns.batchId, previousId: syncRuns.previousId }).from(syncRuns).orderBy(syncRuns.id);
  if (!runs.length) return null;
  const { sync_restores: restores = [] } = await getSettings(database, ["sync_restores"]);
  const applied = await appliedBatches(database, [...runs.map((r) => r.batchId), ...restores.map((r) => r.batch)].filter((x): x is string => !!x));
  const reverted = (r: (typeof runs)[number]) => restores.some((x) => applied.has(x.batch) && r.id <= x.upTo && r.createdAt.getTime() >= Date.parse(x.at));
  const valid = new Map<number, boolean>();
  for (const r of runs) valid.set(r.id, !reverted(r) && (!r.batchId || applied.has(r.batchId)) && (r.previousId === null || (valid.get(r.previousId) ?? true)));
  return runs.filter((r) => valid.get(r.id)).at(-1)?.id ?? null;
}

/** Ścieżka w folderze badań → id pliku na stronie (wg ostatniego wysłania). */
export async function folderPaths(database: Db): Promise<Map<string, string>> {
  const id = await lastValidRunId(database);
  if (id === null) return new Map();
  const rows = await database.execute<{ path: string; id: string }>(sql`
    select x.k as path, x.v ->> 'id' as id from sync_runs r, jsonb_each(coalesce(r.base -> 'media', '{}'::jsonb)) as x(k, v) where r.id = ${id}`);
  return new Map(rows.map((r) => [r.path, r.id]));
}
