import { validateFuzzyDate, type DateQualifier, type FuzzyDate } from "@/lib/dates";

/*
  Daty w formacie importu JSON (`docs/import-format.md`) i danych przykładowych:
    „1852-03-12” | „1852-03” | „1852” | „ok 1852” (też „ok. 1852”) | „przed 1900” | „po 1900-05” | „1890..1895”
*/

const YMD = /^(\d{4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?$/;

function ymd(s: string, whole: string): [number, number | null, number | null] {
  const m = YMD.exec(s.trim());
  if (!m) throw new Error(`Nie rozumiem daty „${whole}” (przykłady: 1852-03-12, ok 1852, przed 1900, 1890..1895).`);
  return [Number(m[1]), m[2] ? Number(m[2]) : null, m[3] ? Number(m[3]) : null];
}

/** Tekst → data niepewna (null dla pustego). Błąd z polskim komunikatem dla złego zapisu. */
export function parseImportDate(input: string | null | undefined): FuzzyDate | null {
  const text = (input ?? "").trim();
  if (!text) return null;
  let d: FuzzyDate;
  if (text.includes("..")) {
    const [a, b] = text.split("..");
    const [year, month, day] = ymd(a!, text);
    const [year2, month2, day2] = ymd(b!, text);
    d = { qualifier: "miedzy", year, month, day, year2, month2, day2 };
  } else {
    const q = /^(ok\.?|przed|po)\s+(.+)$/i.exec(text);
    const [year, month, day] = ymd(q ? q[2]! : text, text);
    const qualifier: DateQualifier = q ? (q[1]!.toLowerCase().replace(".", "") as DateQualifier) : "dokladna";
    d = { qualifier, year, month, day, year2: null, month2: null, day2: null };
  }
  const problem = validateFuzzyDate(d);
  if (problem) throw new Error(`Data „${text}”: ${problem}`);
  return d;
}

const pad = (n: number) => String(n).padStart(2, "0");
function part(y: number, m?: number | null, d?: number | null): string {
  return `${y}${m ? `-${pad(m)}` : ""}${m && d ? `-${pad(d)}` : ""}`;
}

/** Data niepewna → tekst formatu importu (odwrotność `parseImportDate`). */
export function formatImportDate(d: FuzzyDate | null | undefined): string | null {
  if (!d || !d.year) return null;
  const a = part(d.year, d.month, d.day);
  switch (d.qualifier) {
    case "dokladna":
      return a;
    case "ok":
      return `ok ${a}`;
    case "przed":
      return `przed ${a}`;
    case "po":
      return `po ${a}`;
    case "miedzy":
      return d.year2 ? `${a}..${part(d.year2, d.month2, d.day2)}` : `ok ${a}`;
  }
}
