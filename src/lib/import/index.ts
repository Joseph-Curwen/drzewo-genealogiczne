import type { Db } from "@/lib/db";
import { applyChange, ChangeError, type ChangeContext } from "@/lib/changes";
import { makeLabel } from "@/lib/changes/describe";
import { readGedcom, type GedcomInfo } from "@/lib/gedcom/to-package";
import { computeLayout } from "@/lib/layout";
import { plural } from "@/lib/persons/format";
import { toLayoutInput } from "@/lib/tree/model";
import { loadTree } from "@/lib/tree/queries";
import { checkWarnings } from "@/lib/warnings";
import { loadExisting } from "./existing";
import { parseImportJson, type ImportPackage } from "./format";
import { planImport, type Overrides, type PlanSummary, type PreviewPerson } from "./plan";

/*
  Import pliku (GEDCOM albo JSON) — dwa kroki:
  1. `previewImport` — odczyt, dopasowanie, plan i PRÓBNY zapis w transakcji, która jest wycofywana: podgląd pokazuje
     dokładnie to, co zrobi import (liczby, ostrzeżenia z całego drzewa po imporcie, błędy), niczego nie zapisując;
  2. `runImport` — to samo naprawdę: jedna paczka w historii zmian (cofnięcie jednym kliknięciem).
  Plik wysyłany jest dwa razy (podgląd, import) — serwer niczego nie przechowuje między krokami.
*/

export const MAX_IMPORT_BYTES = 4 * 1024 * 1024;
/** Limit zmian w jednej paczce importu (≈ 2 500 osób z datami). */
export const MAX_IMPORT_CHANGES = 20_000;

export type ImportFile = { name: string; bytes: Uint8Array };

export type ImportRead = {
  kind: "gedcom" | "json";
  pkg: ImportPackage | null;
  gedcom: GedcomInfo | null;
  warnings: string[];
  errors: string[];
};

export function readImportFile(file: ImportFile): ImportRead {
  if (file.bytes.length === 0) return { kind: "json", pkg: null, gedcom: null, warnings: [], errors: ["Plik jest pusty."] };
  if (file.bytes.length > MAX_IMPORT_BYTES) {
    return { kind: "json", pkg: null, gedcom: null, warnings: [], errors: ["Plik jest za duży (maks. 4 MB)."] };
  }
  const name = file.name.toLowerCase();
  let start = 0;
  if (file.bytes[0] === 0xef && file.bytes[1] === 0xbb && file.bytes[2] === 0xbf) start = 3;
  const firstChar = file.bytes[start];
  const looksJson = name.endsWith(".json") || firstChar === 0x7b; // „{”
  if (looksJson) {
    const { pkg, errors } = parseImportJson(new TextDecoder("utf-8").decode(file.bytes));
    return { kind: "json", pkg, gedcom: null, warnings: [], errors };
  }
  try {
    const r = readGedcom(file.bytes);
    return { kind: "gedcom", pkg: r.pkg, gedcom: r.info, warnings: r.warnings, errors: [] };
  } catch (e) {
    return { kind: "gedcom", pkg: null, gedcom: null, warnings: [], errors: [(e as Error).message] };
  }
}

export type ImportPreview = {
  kind: "gedcom" | "json";
  fileName: string;
  gedcom: GedcomInfo | null;
  summary: PlanSummary | null;
  changes: number;
  persons: PreviewPerson[];
  /** Błędy blokujące import. */
  errors: string[];
  /** Uwagi z odczytu pliku i planu (co pominięto, jak zapisano). */
  notes: string[];
  /** Ostrzeżenia nieblokujące na drzewie po imporcie (np. śmierć przed urodzeniem, możliwy duplikat). */
  warnings: string[];
};

class Rollback extends Error {}

/** Etykieta paczki w historii: „Anna zaimportowała plik „rodzina.ged”: 37 osób, 16 związków”. */
export function importLabel(fileName: string, s: PlanSummary): string {
  const parts = [
    `${s.personsNew} ${plural(s.personsNew, "osobę", "osoby", "osób")}`,
    s.unionsNew ? `${s.unionsNew} ${plural(s.unionsNew, "związek", "związki", "związków")}` : null,
    s.personsUpdated ? `uzupełnienia u ${s.personsUpdated} ${plural(s.personsUpdated, "osoby", "osób", "osób")}` : null,
  ].filter(Boolean);
  const short = fileName.length > 60 ? `${fileName.slice(0, 57)}…` : fileName;
  return makeLabel("zaimportowac", `plik „${short}”: ${parts.join(", ")}`);
}

async function prepare(database: Db, file: ImportFile, overrides: Overrides) {
  const read = readImportFile(file);
  const base: ImportPreview = {
    kind: read.kind,
    fileName: file.name,
    gedcom: read.gedcom,
    summary: null,
    changes: 0,
    persons: [],
    errors: read.errors,
    notes: read.warnings,
    warnings: [],
  };
  if (!read.pkg) return { base, plan: null };
  const plan = planImport(read.pkg, await loadExisting(database), overrides);
  return {
    base: { ...base, summary: plan.summary, changes: plan.changes.length, persons: plan.persons, errors: plan.errors, notes: [...read.warnings, ...plan.notes] },
    plan,
  };
}

/** Podgląd: plan + próbny zapis (wycofany) → liczby, błędy i ostrzeżenia na drzewie po imporcie. */
export async function previewImport(database: Db, ctx: ChangeContext, file: ImportFile, overrides: Overrides = {}): Promise<ImportPreview> {
  const { base, plan } = await prepare(database, file, overrides);
  if (!plan || base.errors.length) return base;
  if (plan.changes.length === 0) return { ...base, notes: [...base.notes, "Wszystkie dane z pliku są już w drzewie — nie ma czego importować."] };
  if (plan.changes.length > MAX_IMPORT_CHANGES) {
    return { ...base, errors: [`Plik jest za duży na jeden import (${plan.changes.length} zmian, maks. ${MAX_IMPORT_CHANGES}). Podziel go na części.`] };
  }
  let warnings: string[] = [];
  let error: string | null = null;
  try {
    await database.transaction(async (tx) => {
      const t = tx as unknown as Db;
      await applyChange(t, ctx, plan.changes, { label: "podglad", maxChanges: MAX_IMPORT_CHANGES });
      const tree = await loadTree(t);
      warnings = checkWarnings(tree, plan.touched);
      try {
        computeLayout(toLayoutInput(tree));
      } catch (e) {
        error = `Po imporcie nie da się narysować drzewa (${(e as Error).message}) — sprawdź powiązania rodzic–dziecko w pliku.`;
      }
      throw new Rollback();
    });
  } catch (e) {
    if (e instanceof ChangeError) return { ...base, errors: [e.message] };
    if (!(e instanceof Rollback)) throw e;
  }
  return { ...base, warnings, errors: error ? [error] : [] };
}

export type ImportResult = { ok: true; batchId: string; summary: PlanSummary; warnings: string[] } | { ok: false; preview: ImportPreview };

/** Import naprawdę — jedna paczka zmian. Gdy plan ma błędy, zwraca podgląd z błędami. */
export async function runImport(database: Db, ctx: ChangeContext, file: ImportFile, overrides: Overrides = {}): Promise<ImportResult> {
  const { base, plan } = await prepare(database, file, overrides);
  if (!plan || base.errors.length) return { ok: false, preview: base };
  if (plan.changes.length === 0) return { ok: false, preview: { ...base, errors: ["Wszystkie dane z pliku są już w drzewie — nie ma czego importować."] } };
  try {
    const res = await applyChange(database, ctx, plan.changes, { label: importLabel(file.name, plan.summary), maxChanges: MAX_IMPORT_CHANGES });
    const warnings = checkWarnings(await loadTree(database), plan.touched);
    return { ok: true, batchId: res.batchId, summary: plan.summary, warnings };
  } catch (e) {
    if (e instanceof ChangeError) return { ok: false, preview: { ...base, errors: [e.message] } };
    throw e;
  }
}
