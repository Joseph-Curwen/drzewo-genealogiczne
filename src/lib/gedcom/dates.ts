import { validateFuzzyDate, type FuzzyDate } from "@/lib/dates";

/*
  Daty GEDCOM ↔ data niepewna:
    12 MAR 1852 → dokładna · ABT/CAL/EST 1852 → ok. · BEF 1900 → przed · AFT MAY 1900 → po
    BET 1890 AND 1895, FROM 1914 TO 1918 → między · FROM 1914 → po · TO 1918 → przed
    INT 1852 (opis) → data + opis · (opis) → bez daty, opis zachowany · 1700/01 → 1701 (rok podwójny)
*/

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
/** Częste odmiany z różnych programów (także francuskie miesiące republikańskie pomijamy). */
const MONTH_ALIASES: Record<string, number> = {
  JANUARY: 1,
  FEBRUARY: 2,
  MARCH: 3,
  APRIL: 4,
  JUNE: 6,
  JULY: 7,
  AUGUST: 8,
  SEPT: 9,
  SEPTEMBER: 9,
  OCTOBER: 10,
  NOVEMBER: 11,
  DECEMBER: 12,
};

type Part = { year: number; month: number | null; day: number | null };

function parsePart(s: string): Part | null {
  const tokens = s.trim().toUpperCase().replace(/\./g, " ").split(/\s+/).filter(Boolean);
  if (tokens.length === 0 || tokens.length > 3) return null;
  const yearTok = tokens[tokens.length - 1]!;
  const ym = /^(\d{3,4})(?:\/(\d{1,2}))?$/.exec(yearTok);
  if (!ym) return null;
  let year = Number(ym[1]);
  if (ym[2]) {
    // Rok podwójny (np. 1700/01) — bierzemy drugi (rok według kalendarza gregoriańskiego).
    const tail = ym[2];
    const base = String(year).slice(0, 4 - tail.length);
    const second = Number(base + tail);
    year = second > year ? second : year;
  }
  let month: number | null = null;
  let day: number | null = null;
  if (tokens.length >= 2) {
    const mt = tokens[tokens.length - 2]!;
    const idx = MONTHS.indexOf(mt);
    month = idx >= 0 ? idx + 1 : (MONTH_ALIASES[mt] ?? null);
    if (!month) return null;
  }
  if (tokens.length === 3) {
    const dt = tokens[0]!;
    if (!/^\d{1,2}$/.test(dt)) return null;
    day = Number(dt);
  }
  return { year, month, day };
}

export type ParsedGedcomDate = {
  date: FuzzyDate | null;
  /** Opis słowny z daty („(w czasie wojny)”, „INT … (…)”) albo cały tekst, którego nie zrozumieliśmy. */
  phrase: string | null;
  /** true — tekst był niezrozumiały (ostrzeżenie w podglądzie). */
  unparsed: boolean;
};

const fuzzy = (qualifier: FuzzyDate["qualifier"], a: Part, b?: Part): FuzzyDate => ({
  qualifier,
  year: a.year,
  month: a.month,
  day: a.day,
  year2: b?.year ?? null,
  month2: b?.month ?? null,
  day2: b?.day ?? null,
});

export function parseGedcomDate(raw: string | null | undefined): ParsedGedcomDate {
  const text = (raw ?? "").trim();
  if (!text) return { date: null, phrase: null, unparsed: false };
  const fail: ParsedGedcomDate = { date: null, phrase: text, unparsed: true };
  // Kalendarz (@#DGREGORIAN@, @#DJULIAN@ …) — przyjmujemy liczby bez przeliczania.
  let s = text.replace(/@#D[A-Z ]+@\s*/gi, "");
  if (/^\(.*\)$/.test(s)) return { date: null, phrase: s.slice(1, -1).trim() || null, unparsed: false };
  let phrase: string | null = null;
  const intm = /^INT\s+(.+?)\s*\((.*)\)\s*$/i.exec(s);
  if (intm) {
    s = intm[1]!;
    phrase = intm[2]!.trim() || null;
  }
  if (/\bB\.?C\.?\b/i.test(s)) return fail;
  const up = s.toUpperCase().replace(/\s+/g, " ").trim();
  let result: FuzzyDate | null = null;
  let m: RegExpExecArray | null;
  if ((m = /^(?:BET|BETWEEN) (.+?) (?:AND|-) (.+)$/.exec(up)) || (m = /^FROM (.+?) TO (.+)$/.exec(up))) {
    const a = parsePart(m[1]!);
    const b = parsePart(m[2]!);
    if (a && b) result = fuzzy("miedzy", a, b);
  } else if ((m = /^(?:ABT|ABOUT|CAL|EST|CIRCA|CA|C) (.+)$/.exec(up))) {
    const a = parsePart(m[1]!);
    if (a) result = fuzzy("ok", a);
  } else if ((m = /^(?:BEF|BEFORE|TO) (.+)$/.exec(up))) {
    const a = parsePart(m[1]!);
    if (a) result = fuzzy("przed", a);
  } else if ((m = /^(?:AFT|AFTER|FROM) (.+)$/.exec(up))) {
    const a = parsePart(m[1]!);
    if (a) result = fuzzy("po", a);
  } else {
    const a = parsePart(up);
    if (a) result = fuzzy("dokladna", a);
  }
  if (!result) return fail;
  // „BET 1890 AND 1890” → dokładny rok.
  if (result.qualifier === "miedzy" && result.year === result.year2 && result.month === result.month2 && result.day === result.day2) {
    result = { ...result, qualifier: "dokladna", year2: null, month2: null, day2: null };
  }
  if (validateFuzzyDate(result)) return fail;
  return { date: result, phrase, unparsed: false };
}

function partOut(year: number, month?: number | null, day?: number | null): string {
  return [day && month ? String(day) : null, month ? MONTHS[month - 1] : null, String(year)].filter(Boolean).join(" ");
}

/** Data niepewna → tekst GEDCOM 5.5.1. */
export function formatGedcomDate(d: FuzzyDate | null | undefined): string | null {
  if (!d || !d.year) return null;
  const a = partOut(d.year, d.month, d.day);
  switch (d.qualifier) {
    case "dokladna":
      return a;
    case "ok":
      return `ABT ${a}`;
    case "przed":
      return `BEF ${a}`;
    case "po":
      return `AFT ${a}`;
    case "miedzy":
      return d.year2 ? `BET ${a} AND ${partOut(d.year2, d.month2, d.day2)}` : `ABT ${a}`;
  }
}
