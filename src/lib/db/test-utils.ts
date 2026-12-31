import { sql } from "drizzle-orm";
import { createDb, type Db } from "./index";
import { GENEALOGY_TABLES } from "./tables";

/** Czyści dane genealogiczne. Tylko dla baz testowych! */
export async function truncateGenealogy(database: Db): Promise<void> {
  await database.execute(sql.raw(`truncate ${GENEALOGY_TABLES.join(", ")} restart identity cascade`));
}

export function testDb(): { db: Db; end: () => Promise<void> } {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("Brak TEST_DATABASE_URL");
  const { db, sql: client } = createDb(url);
  return { db, end: () => client.end() };
}
