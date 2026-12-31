import { EVENT_LABEL } from "@/lib/labels";
import { normalizeSearch } from "@/lib/search/normalize";

/*
  Mapowanie zdarzeń GEDCOM ↔ typy zdarzeń Drzewa. Eksport używa tagów standardowych, gdzie się da;
  tam, gdzie GEDCOM nie ma odpowiednika — `EVEN` + `TYPE <polska nazwa>` + `_EVTYPE <typ>` (rozszerzenie Drzewa,
  żeby ponowny import był bezstratny).
*/

/** Zdarzenia osoby: tag → typ Drzewa (import). */
export const INDI_EVENT_TAGS: Record<string, string> = {
  BIRT: "urodzenie",
  CHR: "chrzest",
  BAPM: "chrzest",
  CONF: "bierzmowanie",
  DEAT: "smierc",
  BURI: "pochowek",
  EDUC: "edukacja",
  EMIG: "emigracja",
  _MILT: "sluzba_wojskowa",
  _MILI: "sluzba_wojskowa",
  MILI: "sluzba_wojskowa",
  _MILITARY_SERVICE: "sluzba_wojskowa",
  _AWAR: "odznaczenie",
  _AWARD: "odznaczenie",
};

/** Tagi bez odpowiednika → „inne” z polską nazwą. */
export const INDI_OTHER_TAGS: Record<string, string> = {
  CREM: "Kremacja",
  GRAD: "Ukończenie szkoły",
  RESI: "Miejsce zamieszkania",
  IMMI: "Imigracja",
  NATU: "Naturalizacja",
  CENS: "Spis ludności",
  RETI: "Emerytura",
  WILL: "Testament",
  PROB: "Postępowanie spadkowe",
  ADOP: "Adopcja",
  FCOM: "Pierwsza komunia",
  ORDN: "Święcenia",
  BARM: "Bar micwa",
  BASM: "Bat micwa",
  BLES: "Błogosławieństwo",
  CHRA: "Chrzest dorosłego",
  NATI: "Narodowość",
  RELI: "Wyznanie",
  TITL: "Tytuł",
  DSCR: "Wygląd",
  PROP: "Majątek",
  CAST: "Stan",
  _DEG: "Stopień naukowy",
  _ELEC: "Wybory",
  _EXCM: "Ekskomunika",
  _FUN: "Pogrzeb",
  _MDCL: "Stan zdrowia",
  _MISN: "Misja",
  _NAMS: "Imieniny",
  _ORDI: "Święcenia",
};

/** Zdarzenia związku. */
export const FAM_EVENT_TAGS: Record<string, string> = {
  MARR: "slub",
  ENGA: "zareczyny",
  DIV: "rozwod",
  _SEPR: "separacja",
  _SEP: "separacja",
};
export const FAM_OTHER_TAGS: Record<string, string> = {
  MARB: "Zapowiedzi",
  MARC: "Intercyza",
  MARL: "Licencja małżeńska",
  MARS: "Umowa małżeńska",
  DIVF: "Wniosek o rozwód",
  ANUL: "Unieważnienie małżeństwa",
  RESI: "Miejsce zamieszkania",
  CENS: "Spis ludności",
};

/** Eksport: typ Drzewa → tag standardowy (brak = EVEN + TYPE). */
export const EXPORT_TAG: Record<string, string> = {
  urodzenie: "BIRT",
  chrzest: "CHR",
  bierzmowanie: "CONF",
  smierc: "DEAT",
  pochowek: "BURI",
  edukacja: "EDUC",
  emigracja: "EMIG",
  sluzba_wojskowa: "_MILT",
  slub: "MARR",
  slub_cywilny: "MARR",
  slub_koscielny: "MARR",
  zareczyny: "ENGA",
  rozwod: "DIV",
};

/** Angielskie i polskie nazwy z `EVEN … TYPE …` → typ Drzewa. */
const TYPE_SYNONYMS: Record<string, string> = {
  "military service": "sluzba_wojskowa",
  military: "sluzba_wojskowa",
  wojsko: "sluzba_wojskowa",
  award: "odznaczenie",
  medal: "odznaczenie",
  moved: "przeprowadzka",
  move: "przeprowadzka",
  moving: "przeprowadzka",
  separation: "separacja",
  separated: "separacja",
  emigration: "emigracja",
  education: "edukacja",
  occupation: "praca",
  job: "praca",
  employment: "praca",
  baptism: "chrzest",
  christening: "chrzest",
  confirmation: "bierzmowanie",
  burial: "pochowek",
  funeral: "pochowek",
  engagement: "zareczyny",
  "civil marriage": "slub_cywilny",
  "religious marriage": "slub_koscielny",
  "church marriage": "slub_koscielny",
};

const LABEL_TO_TYPE = new Map<string, string>(Object.entries(EVENT_LABEL).map(([type, label]) => [normalizeSearch(label), type]));

/** „Służba wojskowa” / „Military service” → „sluzba_wojskowa”; nieznane → null. */
export function typeFromLabel(label: string | null | undefined): string | null {
  const n = normalizeSearch(label);
  if (!n) return null;
  const t = LABEL_TO_TYPE.get(n) ?? TYPE_SYNONYMS[n] ?? null;
  return t === "inne" ? null : t;
}

/** Rodzaj ślubu z `MARR / TYPE …`. */
export function weddingType(typeText: string | null | undefined): "slub" | "slub_cywilny" | "slub_koscielny" {
  const n = normalizeSearch(typeText);
  if (!n) return "slub";
  if (/civil|cywil|urzed/.test(n)) return "slub_cywilny";
  if (/relig|church|kosc|wyzna|sakram/.test(n)) return "slub_koscielny";
  return "slub";
}

/** Tagi, które pomijamy bez ostrzeżenia (techniczne). */
export const IGNORED_TAGS = new Set([
  "RIN",
  "_UPD",
  "CHAN",
  "REFN",
  "AFN",
  "RFN",
  "SUBM",
  "ANCI",
  "DESI",
  "RESN",
  "_PRIM",
  "_CUTOUT",
  "_PARENTRIN",
  "_PERSONALPHOTO",
  "_PRIM_CUTOUT",
  "_PHOTO_RIN",
  "_POSITION",
  "_FILESIZE",
  "_ALBUM",
  "_PROJECT_GUID",
  "_EXPORTED_FROM_SITE_ID",
  "_RINS",
  "_SDATE",
  "_FLGS",
  "_STAT",
  "NCHI",
  "NMR",
  "IDNO",
  "SSN",
  "_TODO",
]);
