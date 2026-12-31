import { rm } from "node:fs/promises";
import path from "node:path";
import { createDb } from "../../src/lib/db";
import { resetStatement, seedStatements } from "../../src/lib/seed";
import { loadSampleMedia } from "../../src/lib/seed/media";
import { localStorageDriver } from "../../src/lib/storage";

/**
 * Przed testami: czyścimy próby logowania i sesje (limit 5 prób / 15 min z poprzednich uruchomień),
 * wczytujemy od nowa dane przykładowe i przykładowe pliki (magazyn lokalny, ten sam katalog co serwer testowy).
 */
export default async function globalSetup() {
  const url = process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!url) throw new Error("Testy e2e wymagają E2E_DATABASE_URL lub DATABASE_URL.");
  const { db, sql } = createDb(url);
  await sql`delete from login_attempts`;
  await sql`delete from sessions`;
  await sql.begin(async (tx) => {
    await tx.unsafe(resetStatement());
    for (const s of seedStatements()) await tx.unsafe(s);
  });
  const dir = process.env.E2E_STORAGE_DIR ?? path.resolve(".data/pliki-e2e");
  await rm(dir, { recursive: true, force: true });
  await loadSampleMedia(db, localStorageDriver(dir));
  await sql.end();
}
