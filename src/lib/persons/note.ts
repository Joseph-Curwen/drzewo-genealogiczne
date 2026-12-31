/*
  Notatka osoby z folderu badań zawiera czasem zapis badacza:
    „Pewność pokrewieństwa: ojciec 75% (indeks, aktu nie widziałem (G:…); zgodne miejsce); matka 75% (…)”.
  Dla rodziny (uwaga właściciela 24.12.2026) zostaje z tego sam procent przy rodzicu, a reszta notatki jest zwykłym tekstem.
  Baza i zakładka Edycja mają nadal pełny zapis. Czego nie umiemy odczytać, zostaje w tekście — nic nie znika po cichu.
*/

export type ParentRole = "ojciec" | "matka";
export type ParentCertainty = Partial<Record<ParentRole, number>>;

const HEAD = /\**pewność\s+pokrewieństwa\**\s*:\**/giu;
const ENTRY = /[\s;,.•*–-]*(ojciec(?:\s+i\s+matka)?|matka(?:\s+i\s+ojciec)?|(?:oboje\s+)?rodzice)\**\s*[:–-]?\s*(?:ok\.\s*)?(\d{1,3})\s*%/iuy;
const TAIL = /[\s;,.]*/y;

const at = (re: RegExp, text: string, index: number) => {
  re.lastIndex = index;
  return re.exec(text);
};

/** Koniec nawiasu z uzasadnieniem (także z nawiasami w środku); niedomknięty kończy się przed następnym wpisem albo akapitem. */
function skipReasons(text: string, from: number): number {
  const start = from + /^\s*/.exec(text.slice(from))![0].length;
  if (text[start] !== "(") return from;
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    if (text[i] === "(") depth++;
    else if (text[i] === ")" && --depth === 0) return i + 1;
  }
  for (let i = start; i < text.length; i++) if (/^\s*\n\s*\n/.test(text.slice(i, i + 4)) || (text[i] === ";" && at(ENTRY, text, i))) return i;
  return text.length;
}

export function readNote(note: string | null): { text: string | null; certainty: ParentCertainty } {
  const certainty: ParentCertainty = {};
  if (!note) return { text: null, certainty };
  let out = "";
  let pos = 0;
  for (const head of note.matchAll(HEAD)) {
    if (head.index < pos) continue;
    let end = head.index + head[0].length;
    let found = false;
    for (let m = at(ENTRY, note, end); m; m = at(ENTRY, note, end)) {
      const percent = Number(m[2]);
      if (percent > 100) break;
      const who = m[1]!.toLowerCase();
      for (const role of ["ojciec", "matka"] as const) if (who.includes(role) || who.includes("rodzice")) certainty[role] ??= percent;
      end = skipReasons(note, m.index + m[0].length);
      found = true;
    }
    if (!found) continue;
    const tail = at(TAIL, note, end)![0];
    out += note.slice(pos, head.index);
    pos = end + tail.length;
    // Dalszy ciąg tego samego wyliczenia („…; dziadek niepewny”) bez nagłówka nie miałby sensu.
    if (!/[.\n]/.test(tail) && /\p{Ll}/u.test(note[pos] ?? "")) out += `${head[0]} `;
    else if (tail.includes("\n") && out.trim()) out = `${out.trimEnd()}\n\n`;
  }
  return { text: (out + note.slice(pos)).trim() || null, certainty };
}

/** Procent przy właściwym rodzicu: po płci; rodzic bez wpisanej płci tylko wtedy, gdy płeć drugiego jest znana. */
export function certaintyOf(certainty: ParentCertainty, persons: { id: string; sex: "M" | "K" | "N" }[]): Map<string, { role: ParentRole; percent: number }> {
  const out = new Map<string, { role: ParentRole; percent: number }>();
  for (const [role, sex] of [["ojciec", "M"], ["matka", "K"]] as const) {
    const percent = certainty[role];
    if (percent === undefined) continue;
    const unknown = persons.filter((p) => p.sex === "N");
    const person = persons.find((p) => p.sex === sex) ?? (persons.length === 2 && unknown.length === 1 ? unknown[0] : undefined);
    if (person) out.set(person.id, { role, percent });
  }
  return out;
}
