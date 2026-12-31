import { z } from "zod";
import { jsonError, requireApi } from "@/lib/auth/api";
import type { ChangeContext } from "@/lib/changes";
import { MAX_IMPORT_BYTES, type ImportFile } from "@/lib/import";
import type { Overrides } from "@/lib/import/plan";

const overridesSchema = z.record(z.string().max(100), z.uuid().nullable());

/** Wspólne dla podglądu i importu: administrator, CSRF, plik z formularza (multipart) i decyzje z podglądu. */
export async function readImportRequest(
  req: Request,
): Promise<{ response: Response } | { ctx: ChangeContext; file: ImportFile; overrides: Overrides }> {
  const auth = await requireApi(req, "admin", { write: true });
  if ("response" in auth) return auth;
  const form = await req.formData().catch(() => null);
  const file = form?.get("plik");
  if (!form || !(file instanceof File)) return { response: jsonError(400, "Wybierz plik GEDCOM (.ged) albo JSON.") };
  if (file.size > MAX_IMPORT_BYTES) return { response: jsonError(413, "Plik jest za duży (maks. 4 MB).") };
  let overrides: Overrides = {};
  const raw = form.get("dopasowania");
  if (typeof raw === "string" && raw) {
    let json: unknown = null;
    try {
      json = JSON.parse(raw);
    } catch {
      /* zły JSON → błąd niżej */
    }
    const parsed = overridesSchema.safeParse(json);
    if (!parsed.success) return { response: jsonError(400, "Nieprawidłowe dopasowania.") };
    overrides = parsed.data;
  }
  const { session } = auth;
  return {
    ctx: { role: session.role, editorName: session.editorName, sessionId: session.id },
    file: { name: file.name.slice(0, 200) || "plik", bytes: new Uint8Array(await file.arrayBuffer()) },
    overrides,
  };
}
