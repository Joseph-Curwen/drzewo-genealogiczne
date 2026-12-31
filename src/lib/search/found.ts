/* Wyniki „szukaj wszystkiego” — typy i stałe wspólne dla serwera (`everything.ts`) i okna szukania w przeglądarce. */

export type FoundKind = "miejsce" | "plik" | "ciekawostka" | "opowiesc";
export type Found = { id: string; title: string; note: string | null; href: string };
export type FoundGroup = { kind: FoundKind; label: string; items: Found[]; /** Ile trafień jest razem (pokazujemy pierwsze). */ total: number };

export const FOUND_LABEL: Record<FoundKind, string> = { miejsce: "Miejsca", plik: "Dokumenty i zdjęcia", ciekawostka: "Ciekawostki", opowiesc: "Opowieści i kronika" };
export const FOUND_LIMIT = 5;
/** Krótsze zapytanie trafiałoby prawie we wszystko. */
export const FOUND_MIN = 3;
