/*
  Zdania historii zmian po polsku: „Anna dodała datę chrztu: Jan Kowalski, 3 maja 1921”.
  Etykieta paczki zapisywana jest jako „czasownik|reszta” (np. „dodac|datę chrztu: Jan Kowalski, 3 maja 1921”),
  a czasownik odmieniamy dopiero przy wyświetlaniu — wg imienia edytującego.
*/

export const VERBS = {
  dodac: ["dodał", "dodała", "dodał(a)", "Dodano"],
  zmienic: ["zmienił", "zmieniła", "zmienił(a)", "Zmieniono"],
  usunac: ["usunął", "usunęła", "usunął(ęła)", "Usunięto"],
  polaczyc: ["połączył", "połączyła", "połączył(a)", "Połączono"],
  odlaczyc: ["odłączył", "odłączyła", "odłączył(a)", "Odłączono"],
  przywrocic: ["przywrócił", "przywróciła", "przywrócił(a)", "Przywrócono"],
  cofnac: ["cofnął", "cofnęła", "cofnął(ęła)", "Cofnięto"],
  ponowic: ["ponowił", "ponowiła", "ponowił(a)", "Ponowiono"],
  ustawic: ["ustawił", "ustawiła", "ustawił(a)", "Ustawiono"],
  wyslac: ["wysłał", "wysłała", "wysłał(a)", "Wysłano"],
  zaimportowac: ["zaimportował", "zaimportowała", "zaimportował(a)", "Zaimportowano"],
} as const;
export type Verb = keyof typeof VERBS;

/** Imiona męskie zakończone na „-a” (polska reguła „imię żeńskie kończy się na -a” ma kilka wyjątków). */
const MALE_A = new Set(["kuba", "barnaba", "bonawentura", "kosma", "jarema", "zawisza", "dyzma", "boryna", "sasza", "misza", "nikita"]);

/** Forma czasownika z imienia edytującego: „Anna” → żeńska, „Jan” → męska; brak imienia → forma bezosobowa. */
export function verbForm(verb: Verb, editorName: string | null): string {
  const [m, k, unknown, impersonal] = VERBS[verb];
  const name = editorName?.trim();
  if (!name) return impersonal;
  const first = name.split(/\s+/)[0]!.toLocaleLowerCase("pl");
  if (!/^\p{L}+$/u.test(first)) return unknown;
  if (first.endsWith("a") && !MALE_A.has(first)) return k;
  return m;
}

export function makeLabel(verb: Verb, rest: string): string {
  return `${verb}|${rest}`.slice(0, 200);
}

export function parseLabel(label: string | null): { verb: Verb; rest: string } | null {
  if (!label) return null;
  const i = label.indexOf("|");
  if (i < 0) return { verb: "zmienic", rest: label };
  const verb = label.slice(0, i);
  if (!(verb in VERBS)) return { verb: "zmienic", rest: label.slice(i + 1) };
  return { verb: verb as Verb, rest: label.slice(i + 1) };
}

/** Rodzaj paczki: zwykła, cofnięcie, ponowienie (cofnięcie cofnięcia). */
export type BatchKind = "do" | "undo" | "redo";

const ENTITY_ACC: Record<string, string> = {
  person: "osobę",
  union: "związek",
  unionChild: "powiązanie rodzic–dziecko",
  guardianship: "opiekę",
  event: "datę",
  place: "miejsce",
  link: "link",
  linkPerson: "link",
  citation: "dowód",
  media: "plik",
  mediaTag: "osobę na zdjęciu",
  curiosity: "ciekawostkę",
  curiosityPerson: "osobę przy ciekawostce",
  mediaRegion: "fragment skanu",
  story: "opowieść",
  storyPerson: "osobę w opowieści",
  storyMedia: "plik w opowieści",
};

/** Opis paczki bez etykiety (np. z API) — z pierwszego wpisu. */
export function fallbackLabel(entries: { action: string; entityType: string }[]): { verb: Verb; rest: string } {
  const e = entries[0];
  if (!e) return { verb: "zmienic", rest: "dane" };
  const verb: Verb = e.action === "create" ? "dodac" : e.action === "delete" ? "usunac" : "zmienic";
  const more = entries.length > 1 ? ` (+${entries.length - 1})` : "";
  return { verb, rest: `${ENTITY_ACC[e.entityType] ?? "dane"}${more}` };
}

/**
 * Zdanie do historii. `subject` — imię edytującego (null → forma bezosobowa, np. „Dodano dziecko: …”).
 * Cofnięcie: „Anna cofnęła zmianę: dodanie…” — używamy etykiety oryginału w cudzysłowie.
 */
export function describeBatch(b: {
  editorName: string | null;
  label: string | null;
  kind: BatchKind;
  entries: { action: string; entityType: string }[];
}): string {
  const parsed = parseLabel(b.label) ?? fallbackLabel(b.entries);
  const name = b.editorName?.trim() || null;
  if (b.kind === "do") {
    const v = verbForm(parsed.verb, name);
    return name ? `${name} ${v} ${parsed.rest}` : `${v} ${parsed.rest}`;
  }
  const v = verbForm(b.kind === "undo" ? "cofnac" : "ponowic", name);
  const inner = `${VERBS[parsed.verb][3].toLocaleLowerCase("pl")} ${parsed.rest}`;
  return name ? `${name} ${v} zmianę: „${inner}”` : `${v} zmianę: „${inner}”`;
}
