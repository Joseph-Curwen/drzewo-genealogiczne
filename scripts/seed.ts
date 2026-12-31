import "dotenv/config";
import { mkdirSync, writeFileSync } from "node:fs";
import { count, notInArray } from "drizzle-orm";
import { createDb } from "../src/lib/db";
import { persons } from "../src/lib/db/schema";
import { generatedPersonIds, seedDatabase, seedRowsFor, seedSqlFile, type SeedKind } from "../src/lib/seed";
import { loadSampleMedia } from "../src/lib/seed/media";
import { getStorage } from "../src/lib/storage";

/**
 *   pnpm seed           — wczytuje dane przykładowe do pustej bazy (DATABASE_URL)
 *   pnpm reset          — czyści dane genealogiczne i historię zmian, potem wczytuje dane przykładowe
 *   pnpm seed:sql       — zapisuje docs/sql/dane-przykladowe.sql (do wklejenia w Supabase SQL Editor)
 *   pnpm gen:large      — jak reset, ale wczytuje duże drzewo testowe (500 fikcyjnych osób)
 *   pnpm gen:large sql  — zapisuje docs/sql/duze-drzewo-500.sql
 * Hasła, sesje i dziennik bezpieczeństwa nie są ruszane. Reset przerywa, jeśli w bazie są osoby spoza danych
 * przykładowych i testowych (chyba że dodasz --force).
 */
const SQL_FILES: Record<SeedKind, string> = { przyklad: "docs/sql/dane-przykladowe.sql", duze: "docs/sql/duze-drzewo-500.sql" };

async function main() {
  const mode = process.argv[2] ?? "seed";
  const kind: SeedKind = mode === "large" ? "duze" : "przyklad";
  if (mode === "sql" || (mode === "large" && process.argv[3] === "sql")) {
    mkdirSync("docs/sql", { recursive: true });
    writeFileSync(SQL_FILES[kind], seedSqlFile(kind));
    console.log(`Zapisano ${SQL_FILES[kind]}`);
    return;
  }
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Ustaw DATABASE_URL (np. w .env.local).");
  const { db, sql } = createDb(url);
  try {
    if (mode === "seed") {
      const [n] = await db.select({ n: count() }).from(persons);
      if ((n?.n ?? 0) > 0) throw new Error("W bazie są już osoby. Użyj `pnpm reset`, żeby wczytać dane przykładowe od nowa.");
    } else if (mode === "reset" || mode === "large") {
      const [foreign] = await db.select({ n: count() }).from(persons).where(notInArray(persons.id, generatedPersonIds()));
      if ((foreign?.n ?? 0) > 0 && !process.argv.includes("--force")) {
        throw new Error("W bazie są osoby spoza danych przykładowych. Przerwano (dodaj --force, jeśli na pewno).");
      }
    } else {
      throw new Error(`Nieznany tryb: ${mode}`);
    }
    await seedDatabase(db, { reset: true, kind });
    console.log(`Wczytano ${seedRowsFor(kind).persons.length} osób (${kind === "duze" ? "duże drzewo testowe" : "dane przykładowe"}).`);
    // Przykładowe zdjęcia i dokumenty (E4) — do magazynu z konfiguracji (Supabase albo katalog lokalny).
    const store = kind === "przyklad" ? getStorage() : null;
    if (store) {
      const { files } = await loadSampleMedia(db, store);
      console.log(`Wgrano przykładowe pliki: ${files} (magazyn: ${store.kind === "local" ? "katalog lokalny" : "Supabase"}).`);
    }
  } finally {
    await sql.end();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
