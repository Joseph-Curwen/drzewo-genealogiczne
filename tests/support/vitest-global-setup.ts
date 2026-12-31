import { migrate } from "drizzle-orm/postgres-js/migrator";
import { createDb } from "../../src/lib/db";

/** Migracje bazy testowej raz przed wszystkimi plikami (gdy ustawiono TEST_DATABASE_URL). */
export default async function setup() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) return;
  const { db, sql } = createDb(url);
  await migrate(db, { migrationsFolder: "./drizzle" });
  await sql.end();
}
