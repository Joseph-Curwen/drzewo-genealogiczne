/*
  Wyszukiwanie w przepisanej treści dokumentów: miejsca trafień w oryginalnym tekście (z polskimi znakami),
  choć szukamy bez nich — ta sama reguła co `normalizeSearch()`.
*/

/** Tekst bez polskich znaków i dla każdego jego znaku pozycja w oryginale. */
function foldWithMap(text: string): { folded: string; at: number[] } {
  let folded = "";
  const at: number[] = [];
  let i = 0;
  for (const ch of text) {
    const f = ch.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/ł/g, "l");
    for (let k = 0; k < f.length; k++) at.push(i);
    folded += f;
    i += ch.length;
  }
  return { folded, at };
}

/** Trafienia słów (`terms` po `searchTerms()`) jako rozłączne przedziały w tekście. */
export function findTerms(text: string, terms: string[]): [number, number][] {
  const { folded, at } = foldWithMap(text);
  const hits: [number, number][] = [];
  for (const t of terms) {
    if (!t) continue;
    for (let i = folded.indexOf(t); i >= 0; i = folded.indexOf(t, i + t.length)) hits.push([at[i]!, at[i + t.length] ?? text.length]);
  }
  hits.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const out: [number, number][] = [];
  for (const h of hits) {
    const last = out.at(-1);
    if (last && h[0] <= last[1]) last[1] = Math.max(last[1], h[1]);
    else out.push([...h]);
  }
  return out;
}

export type TextPart = { text: string; hit: boolean };

/** Tekst pocięty na zwykłe i wyróżnione kawałki. */
export function highlight(text: string, terms: string[]): TextPart[] {
  const out: TextPart[] = [];
  let pos = 0;
  for (const [a, b] of findTerms(text, terms)) {
    if (a > pos) out.push({ text: text.slice(pos, a), hit: false });
    out.push({ text: text.slice(a, b), hit: true });
    pos = b;
  }
  if (pos < text.length) out.push({ text: text.slice(pos), hit: false });
  return out;
}

/** Krótki urywek wokół pierwszego trafienia (pełne słowa), albo null. */
export function textFragment(text: string, terms: string[], radius = 60): string | null {
  const first = findTerms(text, terms)[0];
  if (!first) return null;
  let from = Math.max(0, first[0] - radius);
  let to = Math.min(text.length, first[1] + radius);
  if (from > 0) from = Math.min(first[0], from + Math.max(0, text.slice(from, first[0]).search(/\s/) + 1));
  if (to < text.length) {
    const space = text.slice(first[1], to).search(/\s\S*$/);
    if (space >= 0) to = first[1] + space;
  }
  return `${from > 0 ? "…" : ""}${text.slice(from, to).replace(/\s+/g, " ").trim()}${to < text.length ? "…" : ""}`;
}
