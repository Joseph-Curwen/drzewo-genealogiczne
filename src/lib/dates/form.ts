import { validateFuzzyDate, type DateQualifier } from "./index";

/*
  Pole „data niepewna” w formularzu: tekstowe wartości pól ↔ kolumny bazy (date_qualifier, date_year, …).
  Puste pole roku = brak daty.
*/

export type DateFormValue = {
  qualifier: DateQualifier;
  day: string;
  month: string;
  year: string;
  day2: string;
  month2: string;
  year2: string;
};

export type DateColumns = {
  dateQualifier: DateQualifier | null;
  dateYear: number | null;
  dateMonth: number | null;
  dateDay: number | null;
  date2Year: number | null;
  date2Month: number | null;
  date2Day: number | null;
};

export const EMPTY_DATE: DateFormValue = { qualifier: "dokladna", day: "", month: "", year: "", day2: "", month2: "", year2: "" };

const s = (n: number | null | undefined) => (n == null ? "" : String(n));

export function dateToForm(c: Partial<DateColumns> | null | undefined): DateFormValue {
  if (!c || c.dateYear == null) return { ...EMPTY_DATE };
  return {
    qualifier: c.dateQualifier ?? "dokladna",
    day: s(c.dateDay),
    month: s(c.dateMonth),
    year: s(c.dateYear),
    day2: s(c.date2Day),
    month2: s(c.date2Month),
    year2: s(c.date2Year),
  };
}

const num = (v: string): number | null => {
  const t = v.trim();
  if (!t) return null;
  return /^\d+$/.test(t) ? Number(t) : NaN;
};

/** Wartości formularza → kolumny bazy albo komunikat błędu po polsku. */
export function formToDate(v: DateFormValue): { ok: true; value: DateColumns } | { ok: false; error: string } {
  const year = num(v.year);
  const empty: DateColumns = { dateQualifier: null, dateYear: null, dateMonth: null, dateDay: null, date2Year: null, date2Month: null, date2Day: null };
  if (year === null) {
    if (v.day.trim() || v.month.trim()) return { ok: false, error: "Podaj rok daty (dzień i miesiąc są opcjonalne)." };
    return { ok: true, value: empty };
  }
  const between = v.qualifier === "miedzy";
  const vals = [year, num(v.month), num(v.day), between ? num(v.year2) : null, between ? num(v.month2) : null, between ? num(v.day2) : null];
  if (vals.some((x) => Number.isNaN(x))) return { ok: false, error: "Dzień, miesiąc i rok wpisz cyframi." };
  const [y, m, d, y2, m2, d2] = vals as (number | null)[];
  const problem = validateFuzzyDate({ qualifier: v.qualifier, year: y!, month: m, day: d, year2: y2, month2: m2, day2: d2 });
  if (problem) return { ok: false, error: problem };
  return { ok: true, value: { dateQualifier: v.qualifier, dateYear: y!, dateMonth: m, dateDay: d, date2Year: y2, date2Month: m2, date2Day: d2 } };
}
