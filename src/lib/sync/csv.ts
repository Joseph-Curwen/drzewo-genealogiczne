/** Plik CSV z folderu badań: UTF-8, średnik, pola ze średnikiem, cudzysłowem albo nową linią w cudzysłowie. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const s = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (quoted) {
      if (c !== '"') field += c;
      else if (s[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = false;
    } else if (c === '"' && field.trim() === "") {
      field = "";
      quoted = true;
    } else if (c === ";") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (quoted) throw new Error("niezamknięty cudzysłów");
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.map((r) => r.map((f) => f.trim())).filter((r) => r.some(Boolean));
}

/**
 * Wiersze jako obiekty o podanych polach; nagłówki muszą się zgadzać co do kolejności i liczby. `extra` — nieobowiązkowa
 * ostatnia kolumna (nagłówek i pole): gdy jej nie ma, pola nie ma w obiekcie.
 */
export function csvRecords<K extends string, X extends string = never>(
  file: string,
  text: string,
  header: readonly string[],
  fields: readonly K[],
  errors: string[],
  extra?: { header: string; field: X },
): (Record<K, string> & Partial<Record<X, string>> & { line: number })[] {
  let rows: string[][];
  try {
    rows = parseCsv(text);
  } catch (e) {
    errors.push(`${file}: ${(e as Error).message}.`);
    return [];
  }
  const norm = (h: string) => h.toLowerCase().replace(/[_\s]+/g, " ").trim();
  if (extra && rows[0]?.length === header.length + 1 && norm(rows[0].at(-1)!) === norm(extra.header)) {
    header = [...header, extra.header];
    fields = [...fields, extra.field as unknown as K];
  }
  if (!rows.length || rows[0]!.map(norm).join(";") !== header.map(norm).join(";")) {
    errors.push(`${file}: pierwszy wiersz musi mieć nagłówki „${header.join(";")}”${extra && !header.includes(extra.header) ? ` (na końcu może być jeszcze „${extra.header}”)` : ""}.`);
    return [];
  }
  const out: (Record<K, string> & Partial<Record<X, string>> & { line: number })[] = [];
  rows.slice(1).forEach((r, i) => {
    if (r.length !== header.length) {
      errors.push(`${file}, wpis ${i + 1}: ${r.length} kolumn zamiast ${header.length} (pole ze średnikiem musi być w cudzysłowie).`);
      return;
    }
    out.push({ ...(Object.fromEntries(fields.map((f, j) => [f, r[j]!])) as Record<K, string> & Partial<Record<X, string>>), line: i + 1 });
  });
  return out;
}
