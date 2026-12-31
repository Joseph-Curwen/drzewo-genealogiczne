/** Polskie etykiety wartości zapisanych w bazie jako ASCII. */

export const SEX_LABEL = { M: "mężczyzna", K: "kobieta", N: "nieznana" } as const;

export const PERSON_EVENT_TYPES = [
  "urodzenie",
  "chrzest",
  "bierzmowanie",
  "smierc",
  "pochowek",
  "edukacja",
  "praca",
  "sluzba_wojskowa",
  "przeprowadzka",
  "emigracja",
  "odznaczenie",
  "inne",
] as const;
export const UNION_EVENT_TYPES = ["zareczyny", "slub", "slub_cywilny", "slub_koscielny", "rozwod", "separacja", "inne"] as const;
/** Zdarzenia rozpoczynające związek (data związku = najwcześniejsze z nich). */
export const WEDDING_TYPES = ["slub", "slub_cywilny", "slub_koscielny"] as const;
export const EVENT_TYPES = [...new Set([...PERSON_EVENT_TYPES, ...UNION_EVENT_TYPES])] as [string, ...string[]];

export const EVENT_LABEL: Record<string, string> = {
  urodzenie: "Urodzenie",
  chrzest: "Chrzest",
  bierzmowanie: "Bierzmowanie",
  smierc: "Śmierć",
  pochowek: "Pochówek",
  edukacja: "Edukacja",
  praca: "Praca",
  sluzba_wojskowa: "Służba wojskowa",
  przeprowadzka: "Przeprowadzka",
  emigracja: "Emigracja",
  odznaczenie: "Odznaczenie",
  zareczyny: "Zaręczyny",
  slub: "Ślub",
  slub_cywilny: "Ślub cywilny",
  slub_koscielny: "Ślub kościelny",
  separacja: "Separacja",
  rozwod: "Rozwód",
  inne: "Inne",
};

export const UNION_TYPE_LABEL = { malzenstwo: "małżeństwo", nieformalny: "związek nieformalny", nieznany: "nieznany" } as const;
export const UNION_END_LABEL = { smierc: "śmierć", rozwod: "rozwód", separacja: "separacja", brak: "trwa" } as const;
export const CHILD_RELATION_LABEL = {
  biologiczne: "biologiczne",
  adoptowane: "adoptowane",
  przysposobione: "przysposobione",
  wychowanek: "wychowanek",
} as const;
export const PLACE_KIND_LABEL = { miejscowosc: "miejscowość", parafia: "parafia", cmentarz: "cmentarz", inne: "inne" } as const;
export const LINK_KIND_LABEL = {
  wikipedia: "Wikipedia",
  artykul: "artykuł",
  nekrolog: "nekrolog",
  baza: "baza genealogiczna",
  grob: "grób",
  inne: "inne",
} as const;

/** Biernik etykiet zdarzeń do historii zmian: „dodała datę chrztu”. */
export const EVENT_GEN: Record<string, string> = {
  urodzenie: "urodzenia",
  chrzest: "chrztu",
  bierzmowanie: "bierzmowania",
  smierc: "śmierci",
  pochowek: "pochówku",
  edukacja: "edukacji",
  praca: "pracy",
  sluzba_wojskowa: "służby wojskowej",
  przeprowadzka: "przeprowadzki",
  emigracja: "emigracji",
  odznaczenie: "odznaczenia",
  zareczyny: "zaręczyn",
  slub: "ślubu",
  slub_cywilny: "ślubu cywilnego",
  slub_koscielny: "ślubu kościelnego",
  rozwod: "rozwodu",
  separacja: "separacji",
};

/** Rodzaje plików (E4). */
export const MEDIA_KIND_LABEL = {
  rodzinne: "zdjęcie rodzinne",
  portret: "portret",
  nagrobek: "nagrobek",
  dokument: "dokument (akt, list, skan, zrzut ekranu)",
  inne: "inne",
} as const;
