import { createHash } from "node:crypto";
import { desc, eq, inArray, sql } from "drizzle-orm";
import { applyChange, ChangeError, type ChangeContext, type ChangeInput } from "@/lib/changes";
import { ENTITIES, ENTITY_TYPES, type EntityType } from "@/lib/changes/entities";
import { makeLabel } from "@/lib/changes/describe";
import type { Db } from "@/lib/db";
import { syncRuns } from "@/lib/db/schema";
import { computeLayout } from "@/lib/layout";
import { getSettings } from "@/lib/settings";
import { toLayoutInput } from "@/lib/tree/model";
import { loadTree } from "@/lib/tree/queries";
import { checkWarnings } from "@/lib/warnings";
import { readyFiles, systemFields } from "./files";
import { readFolder, type FolderInput } from "./folder";
import { canon, planSync, type Decisions, type SiteState, type SyncBase, type SyncPlan } from "./plan";
import { lastValidRunId } from "./runs";

/*
  Wysyłanie z folderu badań: `checkSync` (podgląd z próbnym zapisem, który jest wycofywany) i `runSync` (zapis).
  Obie funkcje liczą ten sam plan; `fingerprint` pilnuje, że zapisujemy dokładnie to, co było na podglądzie.
*/

export const SYNC_CONTEXT: ChangeContext = { role: "editor", editorName: "Badania (Claude)", sessionId: null };
const MAX_CHANGES = 100_000;
/** Ile stanów folderu trzymamy (potrzebne tylko do cofania ostatnich wysłań). */
const KEEP_RUNS = 10;

const SKIP = new Set(["createdAt", "updatedAt", "searchText", "dateSortKey", "geocodedAt", "purgedAt"]);

export async function loadSite(database: Db): Promise<SiteState> {
  const out = {} as SiteState;
  for (const entity of ENTITY_TYPES) {
    const rows = (await database.select().from(ENTITIES[entity].table as never)) as Record<string, unknown>[];
    out[entity] = new Map(
      rows.map((r) => {
        const { id, deletedAt, ...rest } = r;
        const d = Object.fromEntries(Object.entries(rest).filter(([k]) => !SKIP.has(k)));
        return [id as string, { id: id as string, d, deleted: !!deletedAt }];
      }),
    );
  }
  return out;
}

/** Stan folderu, z którym porównujemy (`lastValidRunId`). */
async function lastValidRun(database: Db): Promise<{ id: number; base: SyncBase } | null> {
  const id = await lastValidRunId(database);
  if (id === null) return null;
  const [row] = await database.select({ base: syncRuns.base }).from(syncRuns).where(eq(syncRuns.id, id));
  const base = (row?.base ?? {}) as SyncBase;
  // Wysłania sprzed migracji 0006 nie znały treści dokumentów — bez tego nie zauważylibyśmy treści dopisanej przez rodzinę.
  for (const m of Object.values(base.media ?? {})) m.d = { transcription: null, translation: null, ...m.d };
  for (const c of Object.values(base.curiosity ?? {})) c.d = { interest: null, ...c.d }; // wysłania sprzed migracji 0007
  return { id, base };
}

export const currentBase = async (database: Db): Promise<SyncBase> => (await lastValidRun(database))?.base ?? {};

/** Numer ostatniego wpisu w historii i ich liczba — każda zmiana drzewa go zmienia. */
async function historyMark(database: Db): Promise<string> {
  const [r] = await database.execute<{ mark: string }>(sql`select coalesce(max(id), 0) || '/' || count(*) as mark from change_log`);
  return r!.mark;
}

async function prepare(database: Db, input: FolderInput, decisions: Decisions) {
  const mark = await historyMark(database); // przed odczytem drzewa
  const [last] = await database.select({ id: syncRuns.id }).from(syncRuns).orderBy(desc(syncRuns.id)).limit(1);
  const { sample_data } = await getSettings(database, ["sample_data"]);
  const folder = readFolder(input);
  if (sample_data) folder.errors.unshift("Na stronie są jeszcze dane przykładowe. Najpierw wyczyść bazę plikiem docs/sql/wyczysc-przed-prawdziwymi-danymi.sql.");
  const before = await lastValidRun(database);
  const previous = before?.base ?? {};
  const plan = planSync(folder, previous, await loadSite(database), decisions);
  const ready = await readyFiles(database, plan.newFiles.map((f) => f.id));
  return { plan, ready, mark, lastRun: last?.id ?? 0, previousId: before?.id ?? null, previous };
}

/** Odcisk planu bez losowych identyfikatorów. */
function fingerprint(plan: SyncPlan): string {
  const created = new Map(plan.changes.flatMap((c, i) => (c.op === "create" ? [[c.id!, `#${i}`] as const] : [])));
  const text = JSON.stringify([plan.tally, plan.conflicts, plan.changes], (_k, v: unknown) => (typeof v === "string" ? (created.get(v) ?? v) : v));
  return createHash("sha256").update(text).digest("hex").slice(0, 16);
}

export type SyncReport = Pick<SyncPlan, "errors" | "warnings" | "conflicts" | "resolved" | "removals" | "vanished" | "tally" | "counts"> & {
  wycofane: number;
  zmian: number;
  /** Pliki do wgrania przed zapisem. */
  doWgrania: { id: string; path: string }[];
  odcisk: string;
  /** Nic się nie zmienia na stronie, ale trzeba zapamiętać stan folderu (np. decyzję o konflikcie). */
  zapamietac: boolean;
};

const report = (plan: SyncPlan, ready: Map<string, unknown>, previous: SyncBase): SyncReport => ({
  errors: plan.errors,
  warnings: plan.warnings,
  conflicts: plan.conflicts,
  resolved: plan.resolved,
  removals: plan.removals,
  vanished: plan.vanished,
  tally: plan.tally,
  counts: plan.counts,
  wycofane: plan.retired,
  zmian: plan.changes.length,
  doWgrania: plan.newFiles.filter((f) => !ready.has(f.id)),
  odcisk: fingerprint(plan),
  zapamietac: !plan.changes.length && canon(previous) !== canon(plan.base),
});

class Rollback extends Error {}

export async function checkSync(database: Db, input: FolderInput, decisions: Decisions): Promise<SyncReport> {
  const { plan, ready, previous } = await prepare(database, input, decisions);
  if (plan.errors.length || !plan.changes.length) return report(plan, ready, previous);
  const placeholder = { createdAt: new Date(), mime: "image/webp", thumbMime: null, width: null, height: null, sizeBytes: 0 };
  const system = new Map<string, Record<string, unknown>>(plan.newFiles.map((f) => [f.id, systemFields(ready.get(f.id) ?? { ...placeholder, mediaId: f.id }, null)]));
  try {
    await database.transaction(async (tx) => {
      const t = tx as unknown as Db;
      await applyChange(t, SYNC_CONTEXT, plan.changes, { label: "podglad", maxChanges: MAX_CHANGES, system });
      const tree = await loadTree(t);
      plan.warnings.push(...checkWarnings(tree, plan.touched));
      try {
        computeLayout(toLayoutInput(tree));
      } catch (e) {
        plan.errors.push(`Z tymi danymi nie da się narysować drzewa (${(e as Error).message}) — sprawdź powiązania rodzic–dziecko.`);
      }
      throw new Rollback();
    });
  } catch (e) {
    if (e instanceof ChangeError) plan.errors.push(e.message);
    else if (!(e instanceof Rollback)) throw e;
  }
  return report(plan, ready, previous);
}

export type SyncResult = { ok: true; batchId: string | null; report: SyncReport; naStronie: Record<string, number> } | { ok: false; report: SyncReport; error: string };

const label = (t: SyncPlan["tally"]) => {
  const part = (e: EntityType, name: string) => {
    const x = t[e];
    if (!x) return null;
    const bits = [x.nowe ? `+${x.nowe}` : "", x.zmienione ? `zmienione ${x.zmienione}` : "", x.usuniete ? `usunięte ${x.usuniete}` : ""].filter(Boolean);
    return bits.length ? `${name} ${bits.join(", ")}` : null;
  };
  const text = [part("person", "osoby"), part("union", "rodziny"), part("event", "daty"), part("media", "pliki"), part("curiosity", "ciekawostki"), part("mediaRegion", "fragmenty"), part("story", "opowieści")].filter(Boolean).join("; ");
  return makeLabel("wyslac", `dane z folderu badań${text ? `: ${text}` : ""}`);
};

export async function runSync(database: Db, input: FolderInput, decisions: Decisions, expected: string): Promise<SyncResult> {
  const { plan, ready, mark, lastRun, previousId, previous } = await prepare(database, input, decisions);
  const rep = report(plan, ready, previous);
  const fail = (error: string): SyncResult => ({ ok: false, report: rep, error });
  if (plan.errors.length) return fail("Folder ma błędy — nic nie zapisano.");
  if (plan.conflicts.length) return fail("Są nierozstrzygnięte konflikty — nic nie zapisano.");
  if (rep.odcisk !== expected) return fail("Folder albo strona zmieniły się od czasu sprawdzenia. Sprawdź jeszcze raz — nic nie zapisano.");
  if (rep.doWgrania.length) return fail(`Nie wszystkie pliki są wgrane (brakuje: ${rep.doWgrania.length}) — nic nie zapisano.`);

  const system = new Map(plan.newFiles.map((f) => [f.id, systemFields(ready.get(f.id)!, SYNC_CONTEXT.editorName)]));
  try {
    const batchId = await database.transaction(async (tx) => {
      const t = tx as unknown as Db;
      // Dwa wysłania naraz: drugie czeka, a potem odmawia, bo plan jest już nieaktualny.
      await tx.execute(sql`select pg_advisory_xact_lock(7203941)`);
      const [last] = await tx.select({ id: syncRuns.id }).from(syncRuns).orderBy(desc(syncRuns.id)).limit(1);
      if ((last?.id ?? 0) !== lastRun) throw new ChangeError("W tej samej chwili zapisano inne wysłanie. Sprawdź jeszcze raz.", 409);
      // Ktoś z rodziny zapisał zmianę między policzeniem planu a zapisem — nie nadpisujemy jej.
      await tx.execute(sql`lock table change_log in share row exclusive mode`);
      if ((await historyMark(t)) !== mark) throw new ChangeError("W tej samej chwili ktoś zmienił dane na stronie. Sprawdź jeszcze raz.", 409);
      const res = plan.changes.length ? await applyChange(t, SYNC_CONTEXT, plan.changes as ChangeInput[], { label: label(plan.tally), maxChanges: MAX_CHANGES, system }) : null;
      if (res) {
        const tree = await loadTree(t);
        try {
          computeLayout(toLayoutInput(tree));
        } catch (e) {
          throw new ChangeError(`Z tymi danymi nie da się narysować drzewa (${(e as Error).message}).`);
        }
      }
      await tx.insert(syncRuns).values({ batchId: res?.batchId ?? null, previousId, summary: { tally: plan.tally, counts: plan.counts }, base: plan.base });
      const old = await tx.select({ id: syncRuns.id }).from(syncRuns).orderBy(desc(syncRuns.id)).offset(KEEP_RUNS);
      if (old.length) await tx.delete(syncRuns).where(inArray(syncRuns.id, old.map((r) => r.id)));
      return res?.batchId ?? null;
    });
    return { ok: true, batchId, report: rep, naStronie: await siteCounts(database) };
  } catch (e) {
    if (e instanceof ChangeError) return fail(e.message);
    throw e;
  }
}

/** Ile obiektów z folderu jest teraz na stronie (i ile ma ich razem ze zmianami rodziny). */
export async function siteCounts(database: Db): Promise<Record<string, number>> {
  const [r] = await database.execute<Record<string, number>>(sql`select
    (select count(*)::int from persons where deleted_at is null) as osoby,
    (select count(*)::int from unions where deleted_at is null) as rodziny,
    (select count(*)::int from media where deleted_at is null) as pliki,
    (select count(*)::int from media where deleted_at is null and (transcription is not null or translation is not null)) as tresci,
    (select count(*)::int from curiosities where deleted_at is null) as ciekawostki,
    (select count(*)::int from media_regions r join media m on m.id = r.media_id and m.deleted_at is null) as fragmenty,
    (select count(*)::int from stories where deleted_at is null) as opowiesci`);
  return { ...r };
}
