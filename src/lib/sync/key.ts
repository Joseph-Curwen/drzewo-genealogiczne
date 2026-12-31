import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { settings, syncRuns } from "@/lib/db/schema";
import { getSettings, setSetting } from "@/lib/settings";

/*
  Klucz do wysyłania danych z komputera (program `drzewo-wyslij.py`). Losowe 256 bitów; w bazie tylko skrót SHA-256.
  Daje dostęp wyłącznie do `/api/wysylanie/*`: wysyłanie folderu i pobranie kopii drzewa. Jeden klucz naraz.
*/

const hash = (key: string) => createHash("sha256").update(key).digest("hex");

export async function createSyncKey(database: Db): Promise<string> {
  const key = `drzewo_${randomBytes(32).toString("base64url")}`;
  await setSetting(database, "sync_key", { hash: hash(key), createdAt: new Date().toISOString() });
  return key;
}

export async function disableSyncKey(database: Db): Promise<void> {
  await database.delete(settings).where(eq(settings.key, "sync_key"));
}

export async function checkSyncKey(database: Db, header: string | null): Promise<boolean> {
  const key = /^Bearer (drzewo_[A-Za-z0-9_-]{43})$/.exec(header ?? "")?.[1];
  if (!key) return false;
  const { sync_key } = await getSettings(database, ["sync_key"]);
  return !!sync_key && timingSafeEqual(Buffer.from(hash(key)), Buffer.from(sync_key.hash));
}

export async function lastSync(database: Db): Promise<Date | null> {
  const [row] = await database.select({ at: syncRuns.createdAt }).from(syncRuns).orderBy(desc(syncRuns.id)).limit(1);
  return row?.at ?? null;
}
