/**
 * Lista „Osoby” na prawdziwym Postgresie (TEST_DATABASE_URL). Bez zmiennej — pominięte.
 */
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db";
import { testDb, truncateGenealogy } from "@/lib/db/test-utils";
import { listDocuments } from "@/lib/media/queries";
import { listPersons } from "./queries";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("lista osób (baza)", () => {
  let db: Db;
  let end: () => Promise<void>;

  beforeAll(async () => {
    ({ db, end } = testDb());
    await truncateGenealogy(db);
    await db.execute(sql`
      insert into persons (given_names, surname, sex)
      select array['Osoba'], 'Testowa', 'K' from generate_series(1, 1500)`);
  });
  afterAll(async () => {
    if (db) await truncateGenealogy(db);
    await end?.();
  });

  it("pokazuje wszystkich, także przy dużym drzewie", async () => {
    expect(await listPersons(db)).toHaveLength(1500);
    expect(await listPersons(db, "testowa")).toHaveLength(1500);
  });

  it("wybór istniejącego dokumentu: wszystkie, nie tylko 300 najnowszych", async () => {
    await db.execute(sql`
      insert into media (kind, storage_path, mime_type, caption)
      select 'dokument', 'm/test-' || n, 'application/pdf', 'Akt ' || n from generate_series(1, 700) n`);
    expect(await listDocuments(db)).toHaveLength(700);
  });
});
