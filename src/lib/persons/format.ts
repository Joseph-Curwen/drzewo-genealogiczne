import { formatPl, type FuzzyDate } from "@/lib/dates";

/*
  Formatowanie osoby — bez zależności od bazy (używane też w przeglądarce, na płótnie drzewa).
*/

type Named = { givenNames: string[]; surname: string | null; birthSurname: string | null };
type Dated = { birth: FuzzyDate | null; death: FuzzyDate | null; hasDeath: boolean };

/** „Bronisława Łęcka z d. Kamińska”; brak imienia → „N.N.”. */
export function displayName(p: Named): string {
  const given = p.givenNames.length ? p.givenNames.join(" ") : "N.N.";
  const surname = p.surname ?? p.birthSurname ?? "";
  const maiden = p.birthSurname && p.surname && p.birthSurname !== p.surname ? ` z d. ${p.birthSurname}` : "";
  return `${given} ${surname}${maiden}`.trim();
}

/** Krótki zapis lat życia: „1852–1921”, „ok. 1832 – 1895”, „1860/1862–1925”, „ur. 1948”, „zm. 1927”. */
export function lifeSpan(p: Dated): string {
  const yearOnly = (d: FuzzyDate) =>
    d.qualifier === "miedzy" && d.year2 && d.year2 !== d.year
      ? `${d.year}/${d.year2}`
      : formatPl({ ...d, qualifier: d.qualifier === "miedzy" ? "dokladna" : d.qualifier, month: null, day: null, month2: null, day2: null });
  const b = p.birth ? yearOnly(p.birth) : "";
  const d = p.death ? yearOnly(p.death) : p.hasDeath ? "?" : "";
  if (b && d) return b.includes(" ") || d.includes(" ") ? `${b} – ${d}` : `${b}–${d}`;
  if (b) return `ur. ${b}`;
  if (d) return `zm. ${d}`;
  return "";
}

export function initials(p: Named): string {
  const a = p.givenNames[0]?.[0] ?? "";
  const b = (p.surname ?? p.birthSurname ?? "")[0] ?? "";
  return (a + b).toUpperCase() || "?";
}

/** Polska odmiana liczebnika: 1 rok, 2 lata, 5 lat, 22 lata, 112 lat. */
export function plural(n: number, one: string, few: string, many: string): string {
  if (n === 1) return one;
  const d = n % 10;
  const t = n % 100;
  return d >= 2 && d <= 4 && (t < 12 || t > 14) ? few : many;
}

/**
 * Wiek w chwili śmierci (albo obecny dla żyjących): „66 lat”, „ok. 3 lata”. Pusty, gdy brak roku urodzenia
 * albo zmarła osoba nie ma roku śmierci. Data niepewna („ok.”, „przed”, „między”…) → wynik z „ok.”.
 */
export function ageText(birth: FuzzyDate | null, death: FuzzyDate | null, living: boolean, now = new Date()): string {
  if (!birth) return "";
  const end = death ?? (living ? { qualifier: "dokladna" as const, year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() } : null);
  if (!end) return "";
  const exact = (d: FuzzyDate) => d.qualifier === "dokladna" && !!d.month && !!d.day;
  let years = end.year - birth.year;
  if (exact(birth) && exact(end) && (end.month! < birth.month! || (end.month === birth.month && end.day! < birth.day!))) years--;
  if (years < 0 || years > 130) return "";
  if (years === 0) return "poniżej roku";
  const approx = birth.qualifier !== "dokladna" || end.qualifier !== "dokladna";
  return `${approx ? "ok. " : ""}${years} ${plural(years, "rok", "lata", "lat")}`;
}

const MONTHS_GEN = ["stycznia", "lutego", "marca", "kwietnia", "maja", "czerwca", "lipca", "sierpnia", "września", "października", "listopada", "grudnia"];

/** „8 listopada 2026, 14:05” (czas polski) — historia zmian. */
export function formatDateTimePl(d: Date | string): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Warsaw",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date(d))
      .map((p) => [p.type, p.value]),
  );
  return `${Number(parts.day)} ${MONTHS_GEN[Number(parts.month) - 1]} ${parts.year}, ${parts.hour}:${parts.minute}`;
}

/** Nazwisko w formie pasującej do płci: Łęcki ↔ Łęcka, Sawicki ↔ Sawicka, Zawadzki ↔ Zawadzka. Inne bez zmian. */
export function surnameForSex(surname: string, sex: "M" | "K" | "N"): string {
  if (sex === "K") return surname.replace(/(s|c|dz)ki$/, "$1ka");
  if (sex === "M") return surname.replace(/(s|c|dz)ka$/, "$1ki");
  return surname;
}
