import { eq, inArray } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { settings } from "@/lib/db/schema";

export type AppSettings = {
  me_person_id?: string;
  family_name?: string;
  /** Osoba na środku drzewa na starcie, wspólna dla wszystkich (wybiera administrator). */
  start_person_id?: string;
  /** Rodzina pokazywana w samouczku — klucz nazwiska (`surnameKey`); brak = dobierana z drzewa. */
  tour_surname?: string;
  read_only_mode?: boolean;
  /** true = dane przykładowe; tekst = własny opis paska (np. duże drzewo testowe). */
  sample_data?: boolean | string;
  /** Klucz do wysyłania danych z komputera — tylko skrót (`src/lib/sync/key.ts`). */
  sync_key?: { hash: string; createdAt: string };
  /** „Przywróć stan z dnia…” po wysłaniach z folderu: paczka, chwila i ostatnie wtedy wysłanie (`sync_runs.id`). */
  sync_restores?: { batch: string; at: string; upTo: number }[];
};

export async function getSettings<K extends keyof AppSettings>(database: Db, keys: K[]): Promise<Pick<AppSettings, K>> {
  const rows = await database.select().from(settings).where(inArray(settings.key, keys));
  return Object.fromEntries(rows.map((r) => [r.key, r.value])) as Pick<AppSettings, K>;
}

/** Zapisuje ustawienie (wstawia albo nadpisuje). Ustawienia administracyjne — poza historią zmian drzewa. */
export async function setSetting<K extends keyof AppSettings>(database: Db, key: K, value: NonNullable<AppSettings[K]>): Promise<void> {
  await database
    .insert(settings)
    .values({ key, value })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } });
}

/** Usuwa ustawienie (wraca zachowanie domyślne). */
export async function clearSetting(database: Db, key: keyof AppSettings): Promise<void> {
  await database.delete(settings).where(eq(settings.key, key));
}

/** Tryb tylko do odczytu: edycja zablokowana dla roli „edycja” (administrator może dalej zmieniać). */
export async function isReadOnly(database: Db): Promise<boolean> {
  const [row] = await database.select({ value: settings.value }).from(settings).where(eq(settings.key, "read_only_mode"));
  return row?.value === true;
}
