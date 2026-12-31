import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { env } from "@/lib/env";
import * as schema from "./schema";

export type Db = PostgresJsDatabase<typeof schema>;

/**
 * Jedno połączenie na proces (w dev przeżywa hot-reload dzięki globalThis).
 * Pooler Supabase (Supavisor, port 6543, tryb transakcyjny):
 * - `prepare: false` — brak prepared statements w trybie transakcyjnym;
 * - `max_pipeline: 1` — Supavisor < 2.10 ZAWIESZA zapytania wysłane „gęsiego” jednym połączeniem (pipelining):
 *   odpowiedź nigdy nie przychodzi. Przy >5 równoległych zapytaniach (karta osoby: 9) postgres.js domyślnie je
 *   tak wysyła → karta wisiała na „Wczytywanie…”, a po starej sesji (dodatkowy zapis lastSeenAt) wisiało całe drzewo;
 * - `query_timeout` — gdyby pooler jednak przestał odpowiadać: błąd po 15 s i nowe połączenie zamiast wiecznego czekania.
 * Lokalnie (bez Supavisora) problem nie występuje — pilnuje tego test `db.test.ts`.
 */
const globalForDb = globalThis as unknown as { __drzewoDb?: Db; __drzewoSql?: postgres.Sql };

export const DB_OPTIONS = {
  prepare: false,
  max: 5,
  max_pipeline: 1,
  query_timeout: 15,
  idle_timeout: 20,
  connect_timeout: 10,
} as const;

export function createDb(url: string): { db: Db; sql: postgres.Sql } {
  const sql = postgres(url, { ...DB_OPTIONS, onnotice: () => {} });
  return { db: drizzle(sql, { schema, casing: "snake_case" }), sql };
}

export function db(): Db {
  if (!globalForDb.__drzewoDb) {
    const created = createDb(env().DATABASE_URL);
    globalForDb.__drzewoDb = created.db;
    globalForDb.__drzewoSql = created.sql;
  }
  return globalForDb.__drzewoDb;
}

export { schema };
