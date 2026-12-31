import "server-only";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";
import { z } from "zod";
import { jsonError } from "@/lib/auth/api";
import { db, type Db } from "@/lib/db";
import { isReadOnly } from "@/lib/settings";
import type { FolderInput } from "./folder";
import { checkSyncKey } from "./key";
import type { Decisions } from "./plan";

/*
  Wspólne dla `/api/wysylanie/*`: dostęp tylko z kluczem w nagłówku Authorization (bez ciasteczek, więc CSRF nie dotyczy).
*/

export async function requireSync(req: Request, options: { write?: boolean } = {}): Promise<{ database: Db } | { response: Response }> {
  const database = db();
  if (!(await checkSyncKey(database, req.headers.get("authorization")))) {
    return { response: jsonError(401, "Klucz jest nieprawidłowy albo wyłączony. Nowy utworzysz na stronie: Administracja → Wysyłanie z folderu badań.") };
  }
  if (options.write && (await isReadOnly(database))) return { response: jsonError(403, "Strona jest w trybie tylko do odczytu — wysyłanie jest wstrzymane.") };
  return { database };
}

const text = z.string().max(40_000_000);
const bodySchema = z.object({
  gedcom: text,
  pliki: text,
  ciekawostki: text,
  wycofane: text,
  tresci: text.nullish(),
  fragmenty: text.nullish(),
  opowiesci: text.nullish(),
  files: z.array(z.object({ path: z.string().min(1).max(500), sha: z.string().regex(/^[0-9a-f]{64}$/), size: z.number().int().min(0) })).max(20_000),
  decisions: z.object({
    conflicts: z.record(z.string().regex(/^[0-9a-f]{8}$/), z.enum(["folder", "strona"])),
    otherConflicts: z.enum(["folder", "strona"]).optional(),
    remove: z.array(z.string().max(500)).max(5000),
  }),
  odcisk: z.string().max(64).optional(),
});

/** Treść żądania: JSON spakowany gzipem (GED ma kilka MB, a Vercel przyjmuje najwyżej 4,5 MB). */
export async function readSyncBody(req: Request): Promise<{ input: FolderInput; decisions: Decisions; odcisk: string | null } | { response: Response }> {
  try {
    const raw = await promisify(gunzip)(Buffer.from(await req.arrayBuffer()), { maxOutputLength: 80 * 1024 * 1024 });
    const { decisions, odcisk, ...input } = bodySchema.parse(JSON.parse(raw.toString("utf8")));
    return { input, decisions, odcisk: odcisk ?? null };
  } catch {
    return { response: jsonError(400, "Nieprawidłowe dane — pobierz najnowszy program do wysyłania z panelu administratora.") };
  }
}
