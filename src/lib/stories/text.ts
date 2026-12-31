import { withoutTargets } from "@/lib/links/links";

/*
  Tekst opowieści i rozdziałów kroniki → bloki do narysowania w React (nigdy HTML). Prosty zapis z folderu badań:
    pusta linia          nowy akapit
    ## Śródtytuł         nagłówek w środku tekstu
    **mocno**, *kursywa*
    [plik 2]             w osobnej linii: obraz drugiego pliku z podpisem; w środku zdania: odsyłacz do niego
    [[treść przypisu]]   przypis: numer w tekście, treść na końcu
    [opis](cel)          odnośnik: plik z folderu, numer (C72, O05, R1) albo adres www; adresy i nazwy plików działają też same
*/

export type Inline = { t: "text" | "b" | "i"; text: string } | { t: "note"; n: number } | { t: "file"; n: number };
export type Block = { t: "p"; content: Inline[] } | { t: "h"; text: string } | { t: "file"; n: number };
export type StoryText = { blocks: Block[]; notes: Inline[][]; /** Numery plików użytych w tekście (od 1). */ files: Set<number> };

const FILE = /\[plik\s+(\d{1,3})\]/gi;
const NOTE = /\[\[([\s\S]+?)\]\](?!\])/g;
/** Znacznik przypisu na czas dzielenia tekstu (znak sterujący nie występuje w zwykłym tekście). */
const MARK = "\u0001";
const INLINE = /(\u0001\d+\u0001|\[plik\s+\d{1,3}\]|\*\*[^*\n]+\*\*|\*[^*\s][^*\n]*\*|\[[^[\]\n]+\]\([^()\n]+(?:\([^()\n]*\)[^()\n]*)*\)|https?:\/\/[^\s<>"\]]+)/i;

/** Numery wszystkich „[plik N]” w tekście, także w przypisach. */
export const fileReferences = (body: string): number[] => [...body.matchAll(FILE)].map((m) => Number(m[1]));

function inline(text: string): Inline[] {
  const out: Inline[] = [];
  for (const part of text.split(INLINE)) {
    if (!part) continue;
    const file = /^\[plik\s+(\d+)\]$/i.exec(part);
    if (part.startsWith(MARK)) out.push({ t: "note", n: Number(part.slice(1, -1)) });
    else if (file) out.push({ t: "file", n: Number(file[1]) });
    else if (/^\*\*[^*]+\*\*$/.test(part)) out.push({ t: "b", text: part.slice(2, -2) });
    else if (/^\*[^*]+\*$/.test(part)) out.push({ t: "i", text: part.slice(1, -1) });
    // Zwykły tekst razem z adresami i [opisami](celami) — odnośniki robi z nich dopiero `splitLinks`.
    else if (out.at(-1)?.t === "text") (out.at(-1) as { text: string }).text += part;
    else out.push({ t: "text", text: part });
  }
  return out;
}

export function parseStory(body: string): StoryText {
  const notes: Inline[][] = [];
  const text = body
    .replaceAll(MARK, "")
    .replace(/\r\n?/g, "\n")
    .replace(NOTE, (_all, note: string) => {
      notes.push(inline(note.trim()));
      return `${MARK}${notes.length}${MARK}`;
    });
  const blocks: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) blocks.push({ t: "p", content: inline(para.join("\n")) });
    para = [];
  };
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    const file = /^\[plik\s+(\d{1,3})\]$/i.exec(line);
    const heading = /^#{1,4}\s+(.+)$/.exec(line);
    if (!line || file || heading) flush();
    if (file) blocks.push({ t: "file", n: Number(file[1]) });
    else if (heading) blocks.push({ t: "h", text: heading[1]!.replaceAll(new RegExp(`${MARK}\\d+${MARK}`, "g"), "").trim() });
    else if (line) para.push(line);
  }
  flush();
  return { blocks, notes, files: new Set(fileReferences(body)) };
}

/** Sam tekst bez znaczników i przypisów — do skrótu na liście i do szukania. */
export function plainText(body: string): string {
  return withoutTargets(body.replace(NOTE, ""))
    .replace(FILE, "")
    .replace(/^#{1,4}\s+/gm, "")
    .replace(/\*\*([^*\n]+)\*\*/g, "$1")
    .replace(/\*([^*\s][^*\n]*)\*/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/** Początek tekstu do `max` znaków, ucięty na granicy słowa. */
export function excerpt(body: string, max = 220): string {
  const t = plainText(body.replace(/^\s*#{1,4}\s.*$/gm, "")); // zajawka bez śródtytułów
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 40)).replace(/[\s,;:.–-]+$/, "")}…`;
}
