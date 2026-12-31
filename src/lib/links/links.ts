import { normalizeSearch } from "@/lib/search/normalize";
import { hideCodes } from "./codes";

/*
  Klikalne źródła i odwołania (prośba właściciela 23.12.2026). W tekstach z badań (źródła, przypisy, ciekawostki, opisy)
  odnośnikiem staje się, w tej kolejności:
    1. nasz dokument: ścieżka albo nazwa pliku z folderu, dokładny podpis lub źródło pliku ze strony,
    2. ciekawostka, opowieść lub rozdział: „C72”, „O05”, „R1” (tylko istniejące),
    3. adres www, także bez „https://”.
  Własny podpis odnośnika: [Księga chrztów 1852, akt 23](zrodla/akty/a.jpg) — w nawiasie plik, numer albo adres.

  Serwer szuka znanych dokumentów w tekstach (`findLinks`) i wysyła tylko trafienia; przeglądarka dzieli tekst (`splitLinks`).
*/

export type Target =
  /** `label` — podpis dokumentu zamiast surowej ścieżki; null = zostaje tekst ze źródła. */
  | { kind: "plik"; id: string; label: string | null }
  /** Kilka dokumentów z tego samego źródła → galeria z tym źródłem w wyszukiwarce. */
  | { kind: "galeria"; query: string }
  | { kind: "strona"; href: string }
  | { kind: "www"; url: string };
/** Dosłowny fragment tekstu → dokąd prowadzi. */
export type Links = Record<string, Target>;
export type Part = { text: string; target: Target | null };

export type KnownFile = { id: string; path: string | null; caption: string | null; source: string | null; url: string | null };
type Candidate = { text: string; words: string[]; target: Target };
export type Known = {
  /** Wszystko, co można znaleźć w tekście dosłownie. */
  candidates: Candidate[];
  /** Cały wpis (między średnikami) równy podpisowi albo źródłu, bez względu na wielkość liter i polskie znaki. */
  whole: Map<string, Target>;
  exact: Map<string, Target>;
  numbers: Map<string, string>;
};

/** Krótsze podpisy i źródła („Kronika”, „USC”) tylko jako cały wpis — w środku zdania byłyby przypadkowe. */
const MIN_INSIDE = 12;
const MIN_WHOLE = 5;
/** Więcej dokumentów z jednego źródła („FamilySearch”) niczego już nie wskazuje. */
const MAX_SAME = 40;

const NUMBER = /(?<![\p{L}\d])\p{Lu}{1,2}\d{1,4}(?![\p{L}\d])/gu;
const LABELLED = String.raw`\[(?<label>[^[\]\n]{1,300})\]\((?<goal>[^()\n]+(?:\([^()\n]*\)[^()\n]*)*)\)`;
const WWW = String.raw`(?:https?:\/\/|(?<![\p{L}\d.@/_-])www\.)[^\s<>"„”\]]+`;
const DOMAIN = String.raw`(?<![\p{L}\d.@/_-])(?:[a-z0-9-]+\.)+(?:pl|org|com|net|eu|de|info|gov|edu|uk|lt|ua|cz|fr)(?![\p{L}\d.-]*[\p{L}\d])(?:\/[^\s<>"„”\]]*)?`;

const LABELLED_ALL = new RegExp(LABELLED, "gu");
const ALWAYS = new RegExp(`${LABELLED}|(?<www>${WWW})|(?<domain>${DOMAIN})`, "giu");

const words = (t: string) => normalizeSearch(t).split(/[^\p{L}\d]+/u).filter(Boolean);
const norm = (t: string) => words(t).join(" ");
const baseName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** Kropka albo nawias kończące zdanie nie należą do adresu (chyba że nawias otwarto w adresie). */
function trimUrl(url: string): string {
  let u = url;
  while (/[.,;:!?'*]$/.test(u) || (u.endsWith(")") && u.split(")").length > u.split("(").length)) u = u.slice(0, -1);
  return u;
}
const absolute = (url: string) => (/^https?:\/\//i.test(url) ? url : `https://${url}`);
const URL_ONLY = new RegExp(`^(?:${WWW}|${DOMAIN})$`, "iu");
const isUrl = (t: string) => URL_ONLY.test(t);

/** Adres do pokazania: bez „https://” i bez długiego ogona. */
export function prettyUrl(url: string, max = 60): string {
  const t = url.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "");
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

export function buildKnown(files: KnownFile[], numbers: Map<string, string>): Known {
  const exact = new Map<string, Target>();
  const group = (key: (f: KnownFile) => string | null) => {
    const out = new Map<string, KnownFile[]>();
    for (const f of files) {
      const k = key(f)?.trim();
      if (k) out.set(k, [...(out.get(k) ?? []), f]);
    }
    return out;
  };
  const file = (f: KnownFile, own: boolean): Target => ({ kind: "plik", id: f.id, label: own ? (f.caption ?? baseName(f.path!)) : null });
  for (const f of files) if (f.path) exact.set(f.path, file(f, true));
  // Sama nazwa pliku (także bez rozszerzenia, jeśli jest dość długa) — gdy w folderze jest tylko jeden taki plik.
  for (const [name, list] of group((f) => (f.path ? baseName(f.path) : null))) if (list.length === 1 && !exact.has(name)) exact.set(name, file(list[0]!, true));
  for (const [stem, list] of group((f) => (f.path ? baseName(f.path).replace(/\.[^.]+$/, "") : null))) {
    if (list.length === 1 && stem.length >= 8 && !exact.has(stem)) exact.set(stem, file(list[0]!, true));
  }
  const described = new Map<string, Target>();
  const describe = (text: string, list: KnownFile[]) => {
    if (described.has(text) || isUrl(text)) return;
    const urls = new Set(list.map((f) => f.url));
    const [url] = urls;
    if (list.length === 1) described.set(text, file(list[0]!, false));
    else if (urls.size === 1 && url) described.set(text, { kind: "www", url });
    else if (list.length <= MAX_SAME) described.set(text, { kind: "galeria", query: text });
  };
  for (const [text, list] of group((f) => f.caption)) describe(text, list);
  for (const [text, list] of group((f) => f.source)) describe(text, list);

  const whole = new Map<string, Target>();
  for (const [text, target] of described) {
    const key = norm(text);
    if (key.length >= MIN_WHOLE && !whole.has(key)) whole.set(key, target);
  }
  const candidates = [...exact, ...[...described].filter(([t]) => t.length >= MIN_INSIDE)].map(([text, target]) => ({ text, target, words: words(text) }));
  return { candidates, whole, exact, numbers };
}

const LETTER = /[\p{L}\d]/u;
/** Pierwsze wystąpienie całych słów (nie część dłuższego wyrazu ani liczby) albo -1. Bez wyrażeń regularnych na każdy podpis — są za wolne. */
function indexOfWhole(text: string, part: string, from = 0): number {
  for (let i = text.indexOf(part, from); i >= 0; i = text.indexOf(part, i + 1)) {
    if (!LETTER.test(text[i - 1] ?? "") && !LETTER.test(text[i + part.length] ?? "")) return i;
  }
  return -1;
}

/** Co z tych tekstów jest znanym dokumentem albo numerem. */
export function findLinks(texts: (string | null | undefined)[], known: Known): Links {
  const list = texts.filter((t): t is string => !!t);
  const all = list.join("\n");
  const links: Links = {};
  if (!all) return links;
  const add = (text: string) => {
    const href = known.numbers.get(text);
    const target = known.exact.get(text) ?? (href ? ({ kind: "strona", href } as const) : known.whole.get(norm(text)));
    if (target) links[text] = target;
  };
  for (const m of all.matchAll(LABELLED_ALL)) add(m.groups!.goal!.trim());
  for (const m of all.matchAll(NUMBER)) if (known.numbers.has(m[0])) add(m[0]);
  // Najpierw tani test: wszystkie słowa podpisu muszą być w tekstach; dopiero potem szukanie dosłowne.
  const present = new Set(words(all));
  for (const c of known.candidates) if (c.words.every((w) => present.has(w)) && indexOfWhole(all, c.text) >= 0) links[c.text] = c.target;
  for (const t of list) {
    for (const piece of t.split(/[;\n|]/)) {
      const text = piece.replace(/[.\s]+$/, "").trim();
      if (text && !links[text]) {
        const target = known.whole.get(norm(text));
        if (target) links[text] = target;
      }
    }
  }
  return links;
}

/** Tekst podzielony na zwykłe fragmenty i odnośniki, bez oznaczeń roboczych (`hideCodes`). */
export function splitLinks(text: string, links: Links = {}): Part[] {
  type Hit = { start: number; end: number; rank: number; part: Part };
  const hits: Hit[] = [];
  for (const m of text.matchAll(ALWAYS)) {
    const g = m.groups!;
    if (g.label) {
      const goal = g.goal!.trim();
      // Tylko własne klucze — „[x](constructor)” nie może trafić w metody obiektu.
      const target = isUrl(goal) ? ({ kind: "www", url: absolute(goal) } as const) : Object.hasOwn(links, goal) ? links[goal]! : null;
      hits.push({ start: m.index, end: m.index + m[0].length, rank: 0, part: { text: g.label, target } });
    } else {
      const url = trimUrl(m[0]);
      hits.push({ start: m.index, end: m.index + url.length, rank: g.www ? 1 : 3, part: { text: prettyUrl(url), target: { kind: "www", url: absolute(url) } } });
    }
  }
  for (const [key, target] of Object.entries(links)) {
    for (let i = indexOfWhole(text, key); i >= 0; i = indexOfWhole(text, key, i + key.length)) {
      hits.push({ start: i, end: i + key.length, rank: 2, part: { text: (target.kind === "plik" && target.label) || key, target } });
    }
  }
  // W tym samym miejscu: własny podpis, pełny adres, najdłuższa znana nazwa, na końcu sama domena.
  hits.sort((a, b) => a.start - b.start || a.rank - b.rank || b.end - a.end);
  const out: Part[] = [];
  const push = (p: Part) => {
    const last = out.at(-1);
    if (!p.text) return;
    if (!p.target && last && !last.target) last.text += p.text;
    else out.push({ ...p });
  };
  let at = 0;
  for (const h of hits) {
    if (h.start < at) continue;
    push({ text: text.slice(at, h.start), target: null });
    push(h.part);
    at = h.end;
  }
  push({ text: text.slice(at), target: null });
  return out.map((p) => ({ ...p, text: hideCodes(p.text) })).filter((p) => p.text);
}

export const hasLink = (text: string, links: Links = {}) => splitLinks(text, links).some((p) => p.target);

/** Sam tekst: [opis](cel) → opis. */
export const withoutTargets = (text: string) => hideCodes(text.replace(LABELLED_ALL, "$<label>"));

/** Cele [opis](cel), które nigdzie nie prowadzą (kontrola folderu przed wysłaniem). */
export function deadTargets(text: string, known: Known): string[] {
  return [...text.matchAll(LABELLED_ALL)]
    .map((m) => m.groups!.goal!.trim())
    .filter((goal) => !isUrl(goal) && !known.exact.has(goal) && !known.numbers.has(goal) && !known.whole.has(norm(goal)));
}
