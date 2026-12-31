import { describe, expect, it } from "vitest";
import { dateToForm, EMPTY_DATE, formToDate } from "./form";

describe("pole daty niepewnej w formularzu", () => {
  it("pusty rok = brak daty", () => {
    expect(formToDate(EMPTY_DATE)).toEqual({ ok: true, value: { dateQualifier: null, dateYear: null, dateMonth: null, dateDay: null, date2Year: null, date2Month: null, date2Day: null } });
  });

  it("„ok. 1850”, „przed 1900”, dokładna z dniem i miesiącem", () => {
    expect(formToDate({ ...EMPTY_DATE, qualifier: "ok", year: "1850" })).toMatchObject({ ok: true, value: { dateQualifier: "ok", dateYear: 1850, dateMonth: null } });
    expect(formToDate({ ...EMPTY_DATE, qualifier: "przed", year: "1900" })).toMatchObject({ ok: true, value: { dateQualifier: "przed", dateYear: 1900 } });
    expect(formToDate({ ...EMPTY_DATE, day: "3", month: "5", year: "1921" })).toMatchObject({ ok: true, value: { dateYear: 1921, dateMonth: 5, dateDay: 3 } });
  });

  it("„między 1890 a 1895” wymaga drugiej daty; drugie pola ignorowane dla innych kwalifikatorów", () => {
    expect(formToDate({ ...EMPTY_DATE, qualifier: "miedzy", year: "1890" })).toEqual({ ok: false, error: "Dla „między” podaj drugą datę." });
    expect(formToDate({ ...EMPTY_DATE, qualifier: "miedzy", year: "1890", year2: "1895" })).toMatchObject({ ok: true, value: { date2Year: 1895 } });
    expect(formToDate({ ...EMPTY_DATE, qualifier: "ok", year: "1890", year2: "1895" })).toMatchObject({ ok: true, value: { date2Year: null } });
  });

  it("błędy po polsku: dzień bez roku, nieistniejący dzień, litery", () => {
    expect(formToDate({ ...EMPTY_DATE, day: "3", month: "5" })).toMatchObject({ ok: false, error: expect.stringContaining("Podaj rok") });
    expect(formToDate({ ...EMPTY_DATE, day: "31", month: "2", year: "1921" })).toMatchObject({ ok: false, error: "Taki dzień nie istnieje w tym miesiącu." });
    expect(formToDate({ ...EMPTY_DATE, year: "19x1" })).toMatchObject({ ok: false });
  });

  it("w obie strony: kolumny bazy → formularz → kolumny", () => {
    const cols = { dateQualifier: "miedzy" as const, dateYear: 1890, dateMonth: 3, dateDay: null, date2Year: 1895, date2Month: null, date2Day: null };
    expect(formToDate(dateToForm(cols))).toEqual({ ok: true, value: cols });
  });
});
