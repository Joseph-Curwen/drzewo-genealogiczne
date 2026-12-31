/**
 * Data niepewna: „12 marca 1923”, „ok. 1890”, „przed 1900”, „1890–1895”, „marzec 1923”.
 * Kwalifikatory (ASCII, jak w bazie): dokladna | ok | przed | po | miedzy.
 */
export const DATE_QUALIFIERS = ["dokladna", "ok", "przed", "po", "miedzy"] as const;
export type DateQualifier = (typeof DATE_QUALIFIERS)[number];

export type FuzzyDate = {
  qualifier: DateQualifier;
  year: number;
  month?: number | null;
  day?: number | null;
  year2?: number | null;
  month2?: number | null;
  day2?: number | null;
};

const MONTH_NOM = ["styczeń", "luty", "marzec", "kwiecień", "maj", "czerwiec", "lipiec", "sierpień", "wrzesień", "październik", "listopad", "grudzień"];
const MONTH_GEN = ["stycznia", "lutego", "marca", "kwietnia", "maja", "czerwca", "lipca", "sierpnia", "września", "października", "listopada", "grudnia"];
/** „przed marcem 1923” (narzędnik) i „po marcu 1923” (miejscownik). */
const MONTH_INS = ["styczniem", "lutym", "marcem", "kwietniem", "majem", "czerwcem", "lipcem", "sierpniem", "wrześniem", "październikiem", "listopadem", "grudniem"];
const MONTH_LOC = ["styczniu", "lutym", "marcu", "kwietniu", "maju", "czerwcu", "lipcu", "sierpniu", "wrześniu", "październiku", "listopadzie", "grudniu"];

type Case = "nom" | "gen" | "ins" | "loc";
const MONTHS: Record<Case, string[]> = { nom: MONTH_NOM, gen: MONTH_GEN, ins: MONTH_INS, loc: MONTH_LOC };

function part(year: number, month: number | null | undefined, day: number | null | undefined, monthCase: Case): string {
  if (month && day) return `${day} ${MONTH_GEN[month - 1]} ${year}`;
  if (month) return `${MONTHS[monthCase][month - 1]} ${year}`;
  return String(year);
}

/** Format polski do wyświetlania. */
export function formatPl(d: FuzzyDate | null | undefined): string {
  if (!d || !d.year) return "";
  switch (d.qualifier) {
    case "dokladna":
      return part(d.year, d.month, d.day, "nom");
    case "ok":
      return `ok. ${part(d.year, d.month, d.day, "gen")}`;
    case "przed":
      return `przed ${part(d.year, d.month, d.day, "ins")}`;
    case "po":
      return `po ${part(d.year, d.month, d.day, "loc")}`;
    case "miedzy": {
      const a = part(d.year, d.month, d.day, "nom");
      if (!d.year2) return `ok. ${part(d.year, d.month, d.day, "gen")}`;
      const b = part(d.year2, d.month2, d.day2, "nom");
      return a.includes(" ") || b.includes(" ") ? `${a} – ${b}` : `${a}–${b}`;
    }
  }
}

/**
 * Klucz sortowania — identyczna formuła jak kolumna generowana `events.date_sort_key` (schema.ts):
 * „przed X” tuż przed X, „po X” tuż po całym X, „między” wg początku przedziału.
 */
export function sortKey(d: FuzzyDate | null | undefined): number | null {
  if (!d || !d.year) return null;
  if (d.qualifier === "przed") return (d.year * 10000 + (d.month ?? 0) * 100 + (d.day ?? 0)) * 10 - 1;
  if (d.qualifier === "po") return (d.year * 10000 + (d.month ?? 99) * 100 + (d.day ?? 99)) * 10 + 9;
  return (d.year * 10000 + (d.month ?? 0) * 100 + (d.day ?? 0)) * 10 + 5;
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function checkPart(year: number, month: number | null | undefined, day: number | null | undefined): string | null {
  if (!Number.isInteger(year) || year < 1000 || year > 2200) return "Rok musi być liczbą od 1000 do 2200.";
  if (day && !month) return "Podając dzień, podaj też miesiąc.";
  if (month && (month < 1 || month > 12)) return "Miesiąc musi być od 1 do 12.";
  if (month && day && (day < 1 || day > daysInMonth(year, month))) return "Taki dzień nie istnieje w tym miesiącu.";
  return null;
}

/** Zwraca komunikat błędu po polsku albo null, gdy data jest poprawna. */
export function validateFuzzyDate(d: FuzzyDate): string | null {
  const first = checkPart(d.year, d.month, d.day);
  if (first) return first;
  if (d.qualifier === "miedzy") {
    if (!d.year2) return "Dla „między” podaj drugą datę.";
    const second = checkPart(d.year2, d.month2, d.day2);
    if (second) return second;
    const k1 = d.year * 10000 + (d.month ?? 0) * 100 + (d.day ?? 0);
    const k2 = d.year2 * 10000 + (d.month2 ?? 12) * 100 + (d.day2 ?? 31);
    if (k2 < k1) return "Druga data musi być późniejsza niż pierwsza.";
  } else if (d.year2 || d.month2 || d.day2) {
    return "Druga data jest dozwolona tylko dla „między”.";
  }
  return null;
}

/** Pola daty z wiersza bazy (events/media) → FuzzyDate lub null. */
export function fromRow(row: {
  dateQualifier: DateQualifier | null;
  dateYear: number | null;
  dateMonth?: number | null;
  dateDay?: number | null;
  date2Year?: number | null;
  date2Month?: number | null;
  date2Day?: number | null;
}): FuzzyDate | null {
  if (!row.dateYear || !row.dateQualifier) return null;
  return {
    qualifier: row.dateQualifier,
    year: row.dateYear,
    month: row.dateMonth,
    day: row.dateDay,
    year2: row.date2Year,
    month2: row.date2Month,
    day2: row.date2Day,
  };
}
