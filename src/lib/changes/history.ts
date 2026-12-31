import { sql } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { describeBatch, type BatchKind } from "./describe";

/*
  Odczyt historii zmian: lista paczek (ekran „Historia zmian”) i stos cofnij/ponów bieżącej sesji.
  Rodzaj paczki wynika z łańcucha `undo_of`: zwykła → cofnięcie → ponowienie → cofnięcie…
*/

export type StackBatch = { batchId: string; undoOf: string | null; undone: boolean; kind: BatchKind };

/**
 * Cofnij/Ponów w sesji (paczki od najnowszej).
 * - cofnij: najnowsza nie-cofnięta paczka zwykła albo ponowienie;
 * - ponów: najnowsze nie-cofnięte cofnięcie, o ile od tego czasu nie było nowej zwykłej zmiany.
 */
export function resolveStack(newestFirst: StackBatch[]): { undo: string | null; redo: string | null } {
  let undo: string | null = null;
  let redo: string | null = null;
  let redoClosed = false;
  for (const b of newestFirst) {
    if (b.undone) continue;
    if (!undo && b.kind !== "undo") undo = b.batchId;
    if (!redoClosed && !redo) {
      if (b.undoOf === null) redoClosed = true;
      else if (b.kind === "undo") redo = b.batchId;
    }
    if (undo && (redo || redoClosed)) break;
  }
  return { undo, redo };
}

/** Rodzaj paczek: głębokość łańcucha `undo_of` (0 = zwykła, nieparzysta = cofnięcie, parzysta > 0 = ponowienie). */
const KIND_CTE = sql`
  batches as (
    select batch_id, min(undo_of::text)::uuid as undo_of, bool_or(undone_by is not null) as undone,
      max(id) as last_id, min(created_at) as at, min(editor_name) as editor_name, min(batch_label) as batch_label,
      min(session_id) as session_id
    from change_log group by batch_id
  ),
  chain(batch_id, cur, depth) as (
    select batch_id, undo_of, 0 from batches
    union all
    select c.batch_id, b.undo_of, c.depth + 1 from chain c join batches b on b.batch_id = c.cur where c.depth < 1000
  ),
  kinds as (select batch_id, max(depth) as depth from chain group by batch_id)`;

const kindOf = (depth: number, undoOf: string | null): BatchKind => (!undoOf ? "do" : depth % 2 === 1 ? "undo" : "redo");

export async function sessionStack(database: Db, sessionId: string) {
  const rows = await database.execute<{ batch_id: string; undo_of: string | null; undone: boolean; depth: number }>(sql`
    with recursive ${KIND_CTE}
    select b.batch_id, b.undo_of, b.undone, k.depth
    from batches b join kinds k using (batch_id)
    where b.session_id = ${sessionId}
    order by b.last_id desc limit 200`);
  return resolveStack(rows.map((r) => ({ batchId: r.batch_id, undoOf: r.undo_of, undone: r.undone, kind: kindOf(Number(r.depth), r.undo_of) })));
}

export type HistoryItem = {
  batchId: string;
  at: string;
  editorName: string | null;
  text: string;
  kind: BatchKind;
  undone: boolean;
  count: number;
  /** Osoby, których dotyczy paczka (do skoku na drzewo). */
  personIds: string[];
};

export type HistoryFilter = { personId?: string | null; editor?: string | null; beforeId?: number | null; limit?: number };

export async function listHistory(database: Db, filter: HistoryFilter = {}): Promise<{ items: HistoryItem[]; nextBefore: number | null }> {
  const limit = Math.min(Math.max(filter.limit ?? 50, 1), 200);
  const person = filter.personId ?? null;
  const editor = filter.editor ?? null;
  const before = filter.beforeId ?? null;
  const rows = await database.execute<{
    batch_id: string;
    undo_of: string | null;
    undone: boolean;
    last_id: number;
    at: Date | string;
    editor_name: string | null;
    batch_label: string | null;
    depth: number;
    entries: { action: string; entityType: string }[];
    person_ids: string[] | null;
  }>(sql`
    with recursive ${KIND_CTE},
    touched as (
      select cl.batch_id, unnest(array[
        case when cl.entity_type = 'person' then cl.entity_id::text end,
        coalesce(cl.after, cl.before) ->> 'person_id',
        coalesce(cl.after, cl.before) ->> 'child_id',
        coalesce(cl.after, cl.before) ->> 'partner_a_id',
        coalesce(cl.after, cl.before) ->> 'partner_b_id',
        coalesce(cl.after, cl.before) ->> 'guardian_id'
      ]) as pid
      from change_log cl
    )
    select b.batch_id, b.undo_of, b.undone, b.last_id, b.at, b.editor_name, b.batch_label, k.depth,
      (select jsonb_agg(jsonb_build_object('action', cl.action, 'entityType', cl.entity_type) order by cl.id)
         from change_log cl where cl.batch_id = b.batch_id) as entries,
      (select array_agg(distinct t.pid) from touched t where t.batch_id = b.batch_id and t.pid is not null) as person_ids
    from batches b join kinds k using (batch_id)
    where (${before}::bigint is null or b.last_id < ${before}::bigint)
      and (${editor}::text is null or b.editor_name = ${editor}::text)
      and (${person}::text is null or exists (select 1 from touched t where t.batch_id = b.batch_id and t.pid = ${person}::text))
    order by b.last_id desc
    limit ${limit + 1}`);
  const page = rows.slice(0, limit);
  const items = page.map((r): HistoryItem => {
    const kind = kindOf(Number(r.depth), r.undo_of);
    return {
      batchId: r.batch_id,
      at: new Date(r.at).toISOString(),
      editorName: r.editor_name,
      text: describeBatch({ editorName: r.editor_name, label: r.batch_label, kind, entries: r.entries ?? [] }),
      kind,
      undone: r.undone,
      count: r.entries?.length ?? 0,
      personIds: r.person_ids ?? [],
    };
  });
  return { items, nextBefore: rows.length > limit ? Number(page[page.length - 1]!.last_id) : null };
}

export async function historyEditors(database: Db): Promise<string[]> {
  const rows = await database.execute<{ editor_name: string }>(
    sql`select distinct editor_name from change_log where editor_name is not null order by editor_name`,
  );
  return rows.map((r) => r.editor_name);
}
