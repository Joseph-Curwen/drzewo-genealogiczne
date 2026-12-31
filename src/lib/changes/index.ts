import { randomUUID } from "node:crypto";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/lib/db";
import { changeLog, settings, syncRuns, type Role } from "@/lib/db/schema";
import { getSettings, setSetting } from "@/lib/settings";
import { ENTITY_TYPES, entityDef, tableMeta, type EntityType } from "./entities";

/*
  applyChange() — jedyna droga zapisu danych genealogicznych.
  Jedno wywołanie = jedna transakcja = jedna „paczka” (batch_id) wpisów w change_log z pełnym stanem przed/po.
  Cofanie (undoBatch) odtwarza stan „przed” z wpisów, więc działa także po odświeżeniu strony;
  ponowienie to cofnięcie paczki cofającej.
*/

export type ChangeContext = { role: Role; editorName: string | null; sessionId: string | null };

export class ChangeError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 403 | 404 | 409 = 400,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export const changeSchema = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("create"),
    entity: z.enum(ENTITY_TYPES),
    /** Opcjonalny identyfikator nadany przez klienta — pozwala odwołać się do nowego obiektu w tej samej paczce. */
    id: z.uuid().optional(),
    data: z.record(z.string(), z.unknown()),
  }),
  z.object({
    op: z.literal("update"),
    entity: z.enum(ENTITY_TYPES),
    id: z.uuid(),
    data: z.record(z.string(), z.unknown()),
  }),
  z.object({ op: z.literal("delete"), entity: z.enum(ENTITY_TYPES), id: z.uuid() }),
]);
export type ChangeInput = z.infer<typeof changeSchema>;

export type AppliedEntry = { logId: number; entity: EntityType; entityId: string; action: "create" | "update" | "delete" };
export type ApplyResult = { batchId: string; entries: AppliedEntry[] };

/** Kolumny techniczne — nie przychodzą od użytkownika. */
const SYSTEM_KEYS = new Set(["id", "createdAt", "updatedAt", "deletedAt", "searchText", "dateSortKey", "geocodedAt", "purgedAt"]);

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

const ROLE_RANK: Record<Role, number> = { viewer: 1, editor: 2, admin: 3 };

async function snapshot(tx: Tx, entity: EntityType, id: string): Promise<Record<string, unknown> | null> {
  const { name } = tableMeta(entity);
  const rows = await tx.execute<{ j: Record<string, unknown> }>(
    sql`select to_jsonb(t) as j from ${sql.identifier(name)} t where t.id = ${id}`,
  );
  return rows[0]?.j ?? null;
}

/** Odtwarza wiersz dokładnie do stanu z migawki (null = wiersza ma nie być). */
async function restore(tx: Tx, entity: EntityType, id: string, target: Record<string, unknown> | null): Promise<void> {
  const { name, writable } = tableMeta(entity);
  const table = sql.identifier(name);
  if (target === null) {
    await tx.execute(sql`delete from ${table} where id = ${id}`);
    return;
  }
  const cols = sql.join(
    writable.map((c) => sql.identifier(c)),
    sql`, `,
  );
  const json = JSON.stringify(target);
  if (entity === "media" && !target.deleted_at) {
    const [purged] = await tx.execute<{ purged: boolean }>(sql`select purged_at is not null as purged from media where id = ${id}`);
    if (purged?.purged) {
      throw new ChangeError("Plik został już trwale usunięty z kosza (po 30 dniach) — nie można go przywrócić.", 409);
    }
  }
  const exists = await tx.execute(sql`select 1 from ${table} where id = ${id}`);
  if (exists.length > 0) {
    await tx.execute(
      sql`update ${table} set (${cols}) = (select ${cols} from jsonb_populate_record(null::${table}, ${json}::jsonb)) where id = ${id}`,
    );
  } else {
    await tx.execute(sql`insert into ${table} (${cols}) select ${cols} from jsonb_populate_record(null::${table}, ${json}::jsonb)`);
  }
}

async function assertWritable(tx: Tx, ctx: ChangeContext): Promise<void> {
  if (ROLE_RANK[ctx.role] < ROLE_RANK.editor) throw new ChangeError("Brak uprawnień do edycji.", 403);
  if (ctx.role === "admin") return;
  const [ro] = await tx.select({ value: settings.value }).from(settings).where(eq(settings.key, "read_only_mode"));
  if (ro?.value === true) throw new ChangeError("Strona jest w trybie tylko do odczytu. Edycja jest chwilowo wyłączona.", 403);
}

/** Dziecko nie może być własnym przodkiem (cykl rodzic–dziecko). */
async function assertNoCycle(tx: Tx, unionId: string, childId: string): Promise<void> {
  const rows = await tx.execute<{ hit: boolean }>(sql`
    with recursive ancestors(pid) as (
      select p from unions u, lateral (values (u.partner_a_id), (u.partner_b_id)) v(p)
        where u.id = ${unionId} and p is not null
      union
      select v.p from ancestors a
        join union_children uc on uc.child_id = a.pid
        join unions u on u.id = uc.union_id and u.deleted_at is null
        cross join lateral (values (u.partner_a_id), (u.partner_b_id)) v(p)
        where v.p is not null
    )
    select exists(select 1 from ancestors where pid = ${childId}) as hit`);
  if (rows[0]?.hit) {
    throw new ChangeError("Ta osoba byłaby własnym przodkiem — sprawdź, czy nie pomylono rodzica z dzieckiem.", 400);
  }
}

function toRowValues(data: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(data).filter(([k]) => !SYSTEM_KEYS.has(k)));
}

function parseData(entity: EntityType, data: Record<string, unknown>): Record<string, unknown> {
  const def = entityDef(entity);
  const parsed = def.schema.safeParse(data);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const msg = first?.code === "unrecognized_keys" ? `Nieznane pole: ${first.keys.join(", ")}.` : (first?.message ?? "Nieprawidłowe dane.");
    throw new ChangeError(msg, 400, parsed.error.issues);
  }
  return parsed.data;
}

function assertNoSystemKeys(keys: readonly string[], data: Record<string, unknown>): void {
  const forbidden = Object.keys(data).filter((k) => keys.includes(k));
  if (forbidden.length) throw new ChangeError(`Tego pola nie można zmienić: ${forbidden.join(", ")}.`, 400);
}

/** Nowy plik: pola opisowe z formularza + pola techniczne ustalone przez serwer po sprawdzeniu pliku. */
function withSystem(change: Extract<ChangeInput, { op: "create" }>, batch: BatchMeta): Record<string, unknown> {
  assertNoSystemKeys(entityDef(change.entity).systemKeys ?? [], change.data);
  const sys = change.id ? batch.system?.get(change.id) : undefined;
  if (!sys) throw new ChangeError("Plik można dodać tylko przez wgranie (formularz zdjęć i dokumentów).", 400);
  return { ...change.data, ...sys };
}

async function applyOne(tx: Tx, change: ChangeInput, batch: BatchMeta): Promise<AppliedEntry> {
  const def = entityDef(change.entity);
  const table = def.table as typeof def.table & Record<string, never>;
  const idCol = (table as unknown as { id: Parameters<typeof eq>[0] }).id;
  const softCols = def.soft ? { deletedAt: (table as unknown as { deletedAt: Parameters<typeof isNull>[0] }).deletedAt } : null;

  let entityId: string;
  let action: AppliedEntry["action"];
  let before: Record<string, unknown> | null;

  if (def.systemKeys && change.op === "update") assertNoSystemKeys(def.systemKeys, change.data);

  if (change.op === "create") {
    const values = parseData(change.entity, def.systemKeys ? withSystem(change, batch) : change.data);
    if (change.entity === "unionChild") await assertNoCycle(tx, values.unionId as string, values.childId as string);
    entityId = change.id ?? randomUUID();
    before = null;
    action = "create";
    await tx.insert(def.table).values({ ...values, id: entityId } as never);
  } else {
    entityId = change.id;
    before = await snapshot(tx, change.entity, entityId);
    if (!before || (def.soft && before.deleted_at)) {
      throw new ChangeError(`Nie znaleziono obiektu (${def.label}). Mógł zostać usunięty w międzyczasie.`, 404);
    }
    if (change.op === "update") {
      action = "update";
      const [current] = await tx.select().from(def.table).where(eq(idCol, entityId));
      const merged = { ...toRowValues(current as Record<string, unknown>), ...change.data };
      const values = parseData(change.entity, merged);
      if (change.entity === "unionChild") await assertNoCycle(tx, values.unionId as string, values.childId as string);
      await tx
        .update(def.table)
        .set({ ...values, updatedAt: new Date() } as never)
        .where(eq(idCol, entityId));
      if (change.entity === "union" && ("partnerAId" in change.data || "partnerBId" in change.data)) {
        const children = await tx.execute<{ id: string }>(sql`select child_id as id from union_children where union_id = ${entityId}`);
        for (const c of children) await assertNoCycle(tx, entityId, c.id);
      }
    } else {
      action = "delete";
      if (softCols) {
        await tx
          .update(def.table)
          .set({ deletedAt: new Date(), updatedAt: new Date() } as never)
          .where(and(eq(idCol, entityId), isNull(softCols.deletedAt)));
      } else {
        await tx.delete(def.table).where(eq(idCol, entityId));
      }
    }
  }

  const after = await snapshot(tx, change.entity, entityId);
  const [log] = await tx
    .insert(changeLog)
    .values({
      editorName: batch.ctx.editorName,
      role: batch.ctx.role,
      sessionId: batch.ctx.sessionId,
      action,
      entityType: change.entity,
      entityId,
      before,
      after,
      batchId: batch.batchId,
      batchLabel: batch.label,
    })
    .returning({ id: changeLog.id });
  return { logId: log!.id, entity: change.entity, entityId, action };
}

/** Wiele wierszy na jedno zapytanie (parametrów ≤ 65 535). */
const CHUNK = 200;

function chunks<T>(list: T[], size = CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** Lista UUID jako jeden parametr zapytania (drizzle rozwija tablice JS na listę parametrów). */
const uuids = (ids: string[]) => sql`string_to_array(${ids.join(",")}, ',')::uuid[]`;

/** Migawki wielu wierszy naraz (id → wiersz jako JSON). */
async function snapshots(tx: Tx, entity: EntityType, ids: string[]): Promise<Map<string, Record<string, unknown>>> {
  const { name } = tableMeta(entity);
  const out = new Map<string, Record<string, unknown>>();
  for (const part of chunks(ids, 1000)) {
    const rows = await tx.execute<{ id: string; j: Record<string, unknown> }>(
      sql`select t.id::text as id, to_jsonb(t) as j from ${sql.identifier(name)} t where t.id = any(${uuids(part)})`,
    );
    for (const r of rows) out.set(r.id, r.j);
  }
  return out;
}

/** Dopisuje wpisy historii wieloma wierszami; zwraca ich id w kolejności wejścia. */
async function insertLogs(tx: Tx, rows: (typeof changeLog.$inferInsert)[]): Promise<number[]> {
  const ids: number[] = [];
  for (const part of chunks(rows)) {
    const res = await tx.insert(changeLog).values(part).returning({ id: changeLog.id });
    ids.push(...res.map((r) => r.id).sort((a, b) => a - b));
  }
  return ids;
}

/** Każda osoba z `childIds` nie może być własnym przodkiem (sprawdzane po wstawieniu wielu powiązań naraz). */
async function assertNoCycles(tx: Tx, childIds: string[]): Promise<void> {
  if (childIds.length === 0) return;
  const rows = await tx.execute<{ hit: boolean }>(sql`
    with recursive anc(start, pid) as (
      select uc.child_id, v.p from union_children uc
        join unions u on u.id = uc.union_id and u.deleted_at is null
        cross join lateral (values (u.partner_a_id), (u.partner_b_id)) v(p)
        where uc.child_id = any(${uuids(childIds)}) and v.p is not null
      union
      select a.start, v.p from anc a
        join union_children uc on uc.child_id = a.pid
        join unions u on u.id = uc.union_id and u.deleted_at is null
        cross join lateral (values (u.partner_a_id), (u.partner_b_id)) v(p)
        where v.p is not null and a.pid <> a.start
    )
    select exists(select 1 from anc where start = pid) as hit`);
  if (rows[0]?.hit) {
    throw new ChangeError("Ta osoba byłaby własnym przodkiem — sprawdź, czy nie pomylono rodzica z dzieckiem.", 400);
  }
}

/** Seria utworzeń obiektów tego samego typu — kilka zapytań zamiast kilku na obiekt (import, duże paczki). */
async function applyCreates(tx: Tx, run: Extract<ChangeInput, { op: "create" }>[], batch: BatchMeta): Promise<AppliedEntry[]> {
  const entity = run[0]!.entity;
  const def = entityDef(entity);
  const rows: (Record<string, unknown> & { id: string })[] = run.map((c) => ({
    ...parseData(entity, def.systemKeys ? withSystem(c, batch) : c.data),
    id: c.id ?? randomUUID(),
  }));
  for (const part of chunks(rows)) await tx.insert(def.table).values(part as never);
  if (entity === "unionChild") await assertNoCycles(tx, [...new Set(rows.map((r) => r.childId as string))]);
  const after = await snapshots(
    tx,
    entity,
    rows.map((r) => r.id),
  );
  const logIds = await insertLogs(
    tx,
    rows.map((r) => ({
      editorName: batch.ctx.editorName,
      role: batch.ctx.role,
      sessionId: batch.ctx.sessionId,
      action: "create" as const,
      entityType: entity,
      entityId: r.id,
      before: null,
      after: after.get(r.id) ?? null,
      batchId: batch.batchId,
      batchLabel: batch.label,
    })),
  );
  return rows.map((r, i) => ({ logId: logIds[i]!, entity, entityId: r.id, action: "create" as const }));
}

type BatchMeta = {
  batchId: string;
  ctx: ChangeContext;
  label: string | null;
  /** Dane techniczne nowych plików (id → pola systemowe) — tylko z `finalizeUploads()`, po sprawdzeniu plików. */
  system?: ReadonlyMap<string, Record<string, unknown>>;
};

/** Błędy bazy → czytelne komunikaty po polsku. */
function translateDbError(e: unknown, undo = false): never {
  if (e instanceof ChangeError) throw e;
  const err = e as { code?: string; cause?: { code?: string } };
  const code = err.code ?? err.cause?.code;
  if (code === "23503" && undo) {
    throw new ChangeError("Od tej zmiany zależą późniejsze zmiany (np. dodane do tej osoby daty). Najpierw cofnij je.", 409);
  }
  if (code === "23503") throw new ChangeError("Ta zmiana odwołuje się do nieistniejącego obiektu albo inne dane od niej zależą.", 409);
  if (code === "23505") throw new ChangeError("Takie powiązanie już istnieje.", 409);
  if (code === "23514") throw new ChangeError("Dane nie spełniają reguł bazy (sprawdź daty i powiązania).", 400);
  throw e;
}

/**
 * Wykonuje zmiany w jednej transakcji. Każda zmiana → wpis change_log z `before/after` i wspólnym `batch_id`.
 * Błąd w dowolnej zmianie wycofuje całą paczkę.
 */
export async function applyChange(
  database: Db,
  ctx: ChangeContext,
  input: ChangeInput | ChangeInput[],
  options: {
    label?: string;
    system?: ReadonlyMap<string, Record<string, unknown>>;
    /** Limit liczby zmian w paczce (domyślnie 500; import pliku — więcej). */
    maxChanges?: number;
  } = {},
): Promise<ApplyResult> {
  const list = (Array.isArray(input) ? input : [input]).map((c) => changeSchema.parse(c));
  const max = options.maxChanges ?? 500;
  if (list.length === 0) throw new ChangeError("Brak zmian do zapisania.");
  if (list.length > max) throw new ChangeError(`Za dużo zmian naraz (maks. ${max}).`);
  const batch: BatchMeta = { batchId: randomUUID(), ctx, label: options.label?.slice(0, 200) ?? null, system: options.system };
  try {
    return await database.transaction(async (tx) => {
      await assertWritable(tx, ctx);
      const entries: AppliedEntry[] = [];
      for (let i = 0; i < list.length; ) {
        const first = list[i]!;
        if (first.op === "create") {
          let j = i + 1;
          while (j < list.length && list[j]!.op === "create" && list[j]!.entity === first.entity) j++;
          if (j - i >= 2) {
            entries.push(...(await applyCreates(tx, list.slice(i, j) as Extract<ChangeInput, { op: "create" }>[], batch)));
            i = j;
            continue;
          }
        }
        entries.push(await applyOne(tx, first, batch));
        i++;
      }
      return { batchId: batch.batchId, entries };
    });
  } catch (e) {
    translateDbError(e);
  }
}

export type UndoResult =
  | { ok: true; batchId: string; entries: AppliedEntry[] }
  | { ok: false; conflicts: { entity: string; entityId: string }[] };

/**
 * Cofa całą paczkę: przywraca stan „przed” każdego wpisu (w odwrotnej kolejności) i zapisuje to jako nową paczkę.
 * Jeśli obiekt zmienił się później (bieżący stan ≠ „po”), zwraca konflikt — chyba że `force`.
 * Ponowienie = undoBatch(id paczki cofającej).
 */
export async function undoBatch(
  database: Db,
  ctx: ChangeContext,
  batchId: string,
  options: { force?: boolean } = {},
): Promise<UndoResult> {
  try {
    return await database.transaction(async (tx) => {
      await assertWritable(tx, ctx);
      const entries = await tx.execute<{
        id: number;
        entity_type: EntityType;
        entity_id: string;
        before: Record<string, unknown> | null;
        undone_by: string | null;
        batch_label: string | null;
      }>(sql`select id, entity_type, entity_id, before, undone_by, batch_label
             from change_log where batch_id = ${batchId} order by id desc for update`);
      if (entries.length === 0) throw new ChangeError("Nie znaleziono tej zmiany w historii.", 404);
      if (entries.some((e) => e.undone_by)) throw new ChangeError("Ta zmiana została już cofnięta.", 409);

      // Konflikt: bieżący stan obiektu różni się od stanu „po” zapisanego w paczce (jedno zapytanie na typ obiektu).
      // Bez pustych pól: wpisy sprzed migracji nie znają kolumn dodanych później, a to nie jest zmiana danych.
      const conflicts: { entity: string; entityId: string }[] = [];
      for (const type of new Set(entries.map((e) => e.entity_type))) {
        const { name } = tableMeta(type);
        const rows = await tx.execute<{ entity_id: string }>(sql`
          select c.entity_id::text as entity_id from change_log c
          where c.batch_id = ${batchId} and c.entity_type = ${type}
            and (select jsonb_strip_nulls(to_jsonb(t)) from ${sql.identifier(name)} t where t.id = c.entity_id) is distinct from jsonb_strip_nulls(c.after)
          order by c.id desc`);
        for (const r of rows) conflicts.push({ entity: type, entityId: r.entity_id });
      }
      if (conflicts.length > 0 && !options.force) return { ok: false as const, conflicts };

      const newBatch = randomUUID();
      const label = entries[0]!.batch_label;
      const applied: AppliedEntry[] = [];
      const logRow = (e: (typeof entries)[number], current: Record<string, unknown> | null, after: Record<string, unknown> | null) => ({
        editorName: ctx.editorName,
        role: ctx.role,
        sessionId: ctx.sessionId,
        action: (current === null ? "create" : after === null ? "delete" : "update") as AppliedEntry["action"],
        entityType: e.entity_type,
        entityId: e.entity_id,
        before: current,
        after,
        batchId: newBatch,
        batchLabel: label,
        undoOf: batchId,
      });
      for (let i = 0; i < entries.length; ) {
        const first = entries[i]!;
        // Seria wpisów tego samego typu, w której każdy obiekt znika (cofnięcie dodania) albo wraca (ponowienie dodania).
        let j = i + 1;
        const removing = first.before === null;
        while (j < entries.length && entries[j]!.entity_type === first.entity_type && (entries[j]!.before === null) === removing) j++;
        const run = entries.slice(i, j);
        const ids = run.map((e) => e.entity_id);
        if (run.length >= 2 && first.entity_type !== "media" && new Set(ids).size === ids.length) {
          const { name, writable } = tableMeta(first.entity_type);
          const table = sql.identifier(name);
          const current = await snapshots(tx, first.entity_type, ids);
          if (removing || current.size === 0) {
            if (removing) {
              for (const part of chunks(ids, 1000)) await tx.execute(sql`delete from ${table} where id = any(${uuids(part)})`);
            } else {
              const cols = sql.join(
                writable.map((c) => sql.identifier(c)),
                sql`, `,
              );
              for (const part of chunks(run)) {
                const json = JSON.stringify(part.map((e) => e.before));
                await tx.execute(
                  sql`insert into ${table} (${cols}) select ${cols} from jsonb_populate_recordset(null::${table}, ${json}::jsonb)`,
                );
              }
            }
            const after = removing ? new Map<string, Record<string, unknown>>() : await snapshots(tx, first.entity_type, ids);
            const rows = run.map((e) => logRow(e, current.get(e.entity_id) ?? null, after.get(e.entity_id) ?? null));
            const logIds = await insertLogs(tx, rows);
            rows.forEach((r, k) => applied.push({ logId: logIds[k]!, entity: r.entityType, entityId: r.entityId, action: r.action }));
            i = j;
            continue;
          }
        }
        for (const e of run) {
          const current = await snapshot(tx, e.entity_type, e.entity_id);
          await restore(tx, e.entity_type, e.entity_id, e.before);
          const after = await snapshot(tx, e.entity_type, e.entity_id);
          const [logId] = await insertLogs(tx, [logRow(e, current, after)]);
          applied.push({ logId: logId!, entity: e.entity_type, entityId: e.entity_id, action: logRow(e, current, after).action });
        }
        i = j;
      }
      await tx.update(changeLog).set({ undoneBy: newBatch }).where(eq(changeLog.batchId, batchId));
      return { ok: true as const, batchId: newBatch, entries: applied };
    });
  } catch (e) {
    translateDbError(e, true);
  }
}

/** Kolejność odtwarzania: najpierw usuwamy powiązania, potem obiekty, od których zależą (odwrotnie przy tworzeniu). */
const DEPENDENCY_RANK: Record<EntityType, number> = {
  citation: 0,
  unionChild: 0,
  guardianship: 0,
  linkPerson: 0,
  mediaTag: 0,
  curiosityPerson: 0,
  mediaRegion: 0,
  storyPerson: 0,
  storyMedia: 0,
  media: 1,
  curiosity: 1,
  story: 1,
  event: 2,
  union: 3,
  link: 4,
  place: 5,
  person: 6,
};

/**
 * „Przywróć stan z dnia…”: każdy obiekt zmieniony po chwili `at` wraca do stanu sprzed pierwszej późniejszej zmiany.
 * Zapisywane jako jedna nowa paczka (można ją cofnąć). Wcześniejsze paczki nie są oznaczane jako cofnięte —
 * próba ich cofnięcia później zgłosi konflikt zamiast cicho nadpisać dane.
 */
export async function restoreToTime(database: Db, ctx: ChangeContext, at: Date, label: string): Promise<ApplyResult> {
  try {
    return await database.transaction(async (tx) => {
      await assertWritable(tx, ctx);
      await tx.execute(sql`lock table change_log in share row exclusive mode`);
      const rows = await tx.execute<{ entity_type: EntityType; entity_id: string; target: Record<string, unknown> | null }>(sql`
        select distinct on (entity_type, entity_id) entity_type, entity_id, before as target
        from change_log where created_at > ${at.toISOString()}::timestamptz
        order by entity_type, entity_id, id asc`);
      if (rows.length === 0) throw new ChangeError("Od tej chwili nie było żadnych zmian.", 400);
      // Kolejność chroni klucze obce i unikalne pary: (0) znikają powiązania, na które nic nie wskazuje, (1) wracają usunięte
      // obiekty, (2) zmienione wracają do dawnych wartości — dopiero wtedy nic nie wskazuje na (3) obiekty do usunięcia.
      const present = new Set<string>();
      for (const type of new Set(rows.map((r) => r.entity_type))) {
        for (const id of (await snapshots(tx, type, rows.filter((r) => r.entity_type === type).map((r) => r.entity_id))).keys()) present.add(`${type}:${id}`);
      }
      const step = (r: (typeof rows)[number]) =>
        r.target === null ? (DEPENDENCY_RANK[r.entity_type] === 0 ? 0 : 3) : present.has(`${r.entity_type}:${r.entity_id}`) ? 2 : 1;
      const ordered = [...rows].sort((a, b) => {
        const by = step(a) - step(b);
        const rank = DEPENDENCY_RANK[a.entity_type] - DEPENDENCY_RANK[b.entity_type];
        return by || (a.target === null ? rank : -rank);
      });
      const batchId = randomUUID();
      const entries: AppliedEntry[] = [];
      for (const r of ordered) {
        const current = await snapshot(tx, r.entity_type, r.entity_id);
        if (JSON.stringify(current) === JSON.stringify(r.target)) continue;
        await restore(tx, r.entity_type, r.entity_id, r.target);
        const after = await snapshot(tx, r.entity_type, r.entity_id);
        const action: AppliedEntry["action"] = current === null ? "create" : after === null ? "delete" : "update";
        const [log] = await tx
          .insert(changeLog)
          .values({
            editorName: ctx.editorName,
            role: ctx.role,
            sessionId: ctx.sessionId,
            action,
            entityType: r.entity_type,
            entityId: r.entity_id,
            before: current,
            after,
            batchId,
            batchLabel: label.slice(0, 200),
          })
          .returning({ id: changeLog.id });
        entries.push({ logId: log!.id, entity: r.entity_type, entityId: r.entity_id, action });
      }
      if (entries.length === 0) throw new ChangeError("Dane są już w stanie z tej chwili.", 400);
      // Wysłania z folderu badań zapisane po `at` przestały obowiązywać (patrz `lastValidRun` w src/lib/sync).
      const [last] = await tx.select({ id: syncRuns.id }).from(syncRuns).orderBy(desc(syncRuns.id)).limit(1);
      if (last) {
        const t = tx as unknown as Db;
        const { sync_restores: old = [] } = await getSettings(t, ["sync_restores"]);
        await setSetting(t, "sync_restores", [...old.slice(-49), { batch: batchId, at: at.toISOString(), upTo: last.id }]);
      }
      return { batchId, entries };
    });
  } catch (e) {
    translateDbError(e);
  }
}
