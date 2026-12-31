import "dotenv/config";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { createDb } from "../src/lib/db";

/** Uruchamia migracje z katalogu ./drizzle na bazie z DATABASE_URL. */
async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Ustaw DATABASE_URL (np. w .env.local).");
  const { db, sql } = createDb(url);
  await migrate(db, { migrationsFolder: "./drizzle" });
  await sql.end();
  console.log("Migracje wykonane.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
