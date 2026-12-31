/**
 * applyChange() i cofanie na prawdziwym Postgresie (TEST_DATABASE_URL). Bez zmiennej — pominięte.
 */
import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db";
import { changeLog, events, persons, settings } from "@/lib/db/schema";
import { testDb, truncateGenealogy } from "@/lib/db/test-utils";
import { sortKey, type FuzzyDate } from "@/lib/dates";
import { normalizeSearch } from "@/lib/search/normalize";
import { sampleId, seedDatabase } from "@/lib/seed";
import { applyChange, ChangeError, undoBatch, type ChangeContext } from "./index";

const url = process.env.TEST_DATABASE_URL;
const editor: ChangeContext = { role: "editor", editorName: "Ciocia Basia", sessionId: null };

describe.skipIf(!url)("applyChange i cofanie (baza)", () => {
  let db: Db;
  let end: () => Promise<void>;

  beforeAll(() => {
    ({ db, end } = testDb());
  });
  beforeEach(async () => {
    await truncateGenealogy(db);
  });
  afterAll(async () => {
    await end?.();
  });

  async function personCount() {
    const rows = await db.execute<{ n: number }>(sql`select count(*)::int as n from persons where deleted_at is null`);
    return rows[0]!.n;
  }

  it("jedna paczka = jedna transakcja: osoba + zdarzenie, dwa wpisy historii ze wspólnym batch_id", async () => {
    const pid = randomUUID();
    const res = await applyChange(
      db,
      editor,
      [
        { op: "create", entity: "person", id: pid, data: { givenNames: ["Józef"], surname: "Łęcki", sex: "M" } },
        { op: "create", entity: "event", data: { personId: pid, type: "urodzenie", dateQualifier: "ok", dateYear: 1890 } },
      ],
      { label: "Dodanie osoby" },
    );
    expect(res.entries).toHaveLength(2);
    const log = await db.select().from(changeLog).where(eq(changeLog.batchId, res.batchId));
    expect(log).toHaveLength(2);
    expect(log.every((l) => l.before === null && l.after !== null && l.editorName === "Ciocia Basia")).toBe(true);
    const [p] = await db.select().from(persons).where(eq(persons.id, pid));
    expect(p!.searchText).toBe("jozef lecki");
  });

  it("błąd w dowolnej zmianie wycofuje całą paczkę", async () => {
    await expect(
      applyChange(db, editor, [
        { op: "create", entity: "person", data: { givenNames: ["Anna"] } },
        { op: "create", entity: "event", data: { personId: randomUUID(), type: "urodzenie" } },
      ]),
    ).rejects.toBeInstanceOf(ChangeError);
    expect(await personCount()).toBe(0);
    const [n] = await db.execute<{ n: number }>(sql`select count(*)::int as n from change_log`);
    expect(n!.n).toBe(0);
  });

  it("walidacja po polsku: data, puste imię i nazwisko, nieznane pole", async () => {
    await expect(applyChange(db, editor, { op: "create", entity: "person", data: {} })).rejects.toThrow(/imię albo nazwisko/);
    const pid = randomUUID();
    await applyChange(db, editor, { op: "create", entity: "person", id: pid, data: { surname: "Nowak" } });
    await expect(
      applyChange(db, editor, {
        op: "create",
        entity: "event",
        data: { personId: pid, type: "urodzenie", dateYear: 1900, dateMonth: 2, dateDay: 30 },
      }),
    ).rejects.toThrow(/nie istnieje/);
    await expect(applyChange(db, editor, { op: "update", entity: "person", id: pid, data: { hackerField: 1 } })).rejects.toThrow(
      /Nieznane pole/,
    );
  });

  it("podgląd nie może zapisywać; tryb tylko do odczytu blokuje edycję, ale nie administratora", async () => {
    await expect(
      applyChange(db, { ...editor, role: "viewer" }, { op: "create", entity: "person", data: { surname: "X" } }),
    ).rejects.toMatchObject({ status: 403 });
    await db.insert(settings).values({ key: "read_only_mode", value: true });
    await expect(applyChange(db, editor, { op: "create", entity: "person", data: { surname: "X" } })).rejects.toThrow(
      /tylko do odczytu/,
    );
    await applyChange(db, { ...editor, role: "admin" }, { op: "create", entity: "person", data: { surname: "X" } });
    expect(await personCount()).toBe(1);
  });

  it("cofnij i ponów utworzenie — działa z samych wpisów historii (np. po odświeżeniu strony)", async () => {
    const pid = randomUUID();
    const created = await applyChange(db, editor, [
      { op: "create", entity: "person", id: pid, data: { givenNames: ["Zofia"], surname: "Żółkiewska", sex: "K" } },
      { op: "create", entity: "event", data: { personId: pid, type: "urodzenie", dateYear: 1889 } },
    ]);
    const undo = await undoBatch(db, editor, created.batchId);
    expect(undo.ok).toBe(true);
    expect(await personCount()).toBe(0);
    if (!undo.ok) return;
    const redo = await undoBatch(db, editor, undo.batchId);
    expect(redo.ok).toBe(true);
    const [p] = await db.select().from(persons).where(eq(persons.id, pid));
    expect(p!.givenNames).toEqual(["Zofia"]);
    expect(p!.searchText).toBe("zofia zolkiewska");
    const ev = await db.select().from(events).where(eq(events.personId, pid));
    expect(ev).toHaveLength(1);
    // Ponowne cofnięcie tej samej paczki jest odrzucane.
    await expect(undoBatch(db, editor, created.batchId)).rejects.toThrow(/już cofnięta/);
  });

  it("cofnięcie edycji przywraca poprzednie wartości; późniejsza zmiana tego samego obiektu = konflikt", async () => {
    const pid = randomUUID();
    await applyChange(db, editor, { op: "create", entity: "person", id: pid, data: { givenNames: ["Jan"], surname: "Kowal" } });
    const first = await applyChange(db, editor, { op: "update", entity: "person", id: pid, data: { occupation: "stolarz" } });
    await applyChange(db, editor, { op: "update", entity: "person", id: pid, data: { nickname: "Jasiek" } });

    const conflict = await undoBatch(db, editor, first.batchId);
    expect(conflict.ok).toBe(false);
    if (!conflict.ok) expect(conflict.conflicts).toEqual([{ entity: "person", entityId: pid }]);

    const forced = await undoBatch(db, editor, first.batchId, { force: true });
    expect(forced.ok).toBe(true);
    const [p] = await db.select().from(persons).where(eq(persons.id, pid));
    expect(p!.occupation).toBeNull();
  });

  it("usunięcie osoby jest miękkie i da się je cofnąć", async () => {
    const pid = randomUUID();
    await applyChange(db, editor, { op: "create", entity: "person", id: pid, data: { surname: "Nowak" } });
    const del = await applyChange(db, editor, { op: "delete", entity: "person", id: pid });
    const [deleted] = await db.select().from(persons).where(eq(persons.id, pid));
    expect(deleted!.deletedAt).not.toBeNull();
    await expect(applyChange(db, editor, { op: "update", entity: "person", id: pid, data: { surname: "X" } })).rejects.toMatchObject({
      status: 404,
    });
    await undoBatch(db, editor, del.batchId);
    const [restored] = await db.select().from(persons).where(eq(persons.id, pid));
    expect(restored!.deletedAt).toBeNull();
  });

  it("nie pozwala, by osoba była własnym przodkiem", async () => {
    await seedDatabase(db);
    // Tomasz Łęcki (p13) jako dziecko związku swojego prawnuka Kazimierza (u08) → cykl.
    await expect(
      applyChange(db, editor, { op: "create", entity: "unionChild", data: { unionId: sampleId("u08"), childId: sampleId("p13") } }),
    ).rejects.toThrow(/własnym przodkiem/);
  });

  it("kolumna date_sort_key w bazie = sortKey() w TypeScript", async () => {
    const pid = randomUUID();
    await applyChange(db, editor, { op: "create", entity: "person", id: pid, data: { surname: "Test" } });
    const dates: FuzzyDate[] = [
      { qualifier: "dokladna", year: 1923, month: 3, day: 12 },
      { qualifier: "ok", year: 1890 },
      { qualifier: "przed", year: 1900 },
      { qualifier: "po", year: 1945, month: 5 },
      { qualifier: "miedzy", year: 1890, year2: 1895 },
    ];
    for (const d of dates) {
      const res = await applyChange(db, editor, {
        op: "create",
        entity: "event",
        data: {
          personId: pid,
          type: "inne",
          customLabel: "test",
          dateQualifier: d.qualifier,
          dateYear: d.year,
          dateMonth: d.month ?? null,
          dateDay: d.day ?? null,
          date2Year: d.year2 ?? null,
        },
      });
      const [row] = await db.select().from(events).where(eq(events.id, res.entries[0]!.entityId));
      expect(row!.dateSortKey).toBe(sortKey(d));
    }
  });

  it("normalizacja w bazie (drzewo_normalize) = normalizeSearch() w TypeScript", async () => {
    const samples = ["Łęcka", "ŻÓŁKIEWSKI", "Ściegienny-Wróbel", "ąęłżźćńóś ĄĘŁŻŹĆŃÓŚ", "Müller"];
    for (const s of samples) {
      const [r] = await db.execute<{ n: string }>(sql`select drzewo_normalize(${s}) as n`);
      expect(r!.n).toBe(normalizeSearch(s));
    }
  });

  it("dane przykładowe: 37 osób, każde dziecko ma dokładnie jedną rodzinę główną", async () => {
    await seedDatabase(db);
    expect(await personCount()).toBe(37);
    const bad = await db.execute(sql`select child_id from union_children group by child_id having count(*) filter (where is_primary) <> 1`);
    expect(bad).toHaveLength(0);
    const [me] = await db.select().from(settings).where(and(eq(settings.key, "me_person_id")));
    expect(me!.value).toBe(sampleId("p26"));
  });
});

describe.skipIf(!url)("bezpieczeństwo bazy", () => {
  let db: Db;
  let end: () => Promise<void>;
  beforeAll(() => {
    ({ db, end } = testDb());
  });
  afterAll(async () => {
    await end?.();
  });

  it("RLS jest włączone na każdej tabeli w schemacie public", async () => {
    const rows = await db.execute<{ relname: string }>(
      sql`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`,
    );
    expect(rows.map((r) => r.relname)).toEqual([]);
  });

  it("security_log: można dopisać, nie można zmienić ani usunąć", async () => {
    const [row] = await db.execute<{ id: number }>(sql`insert into security_log (type) values ('test') returning id`);
    await expect(db.execute(sql`update security_log set type = 'x' where id = ${row!.id}`)).rejects.toThrow();
    await expect(db.execute(sql`delete from security_log where id = ${row!.id}`)).rejects.toThrow();
    await expect(db.execute(sql`truncate security_log`)).rejects.toThrow();
  });
});
