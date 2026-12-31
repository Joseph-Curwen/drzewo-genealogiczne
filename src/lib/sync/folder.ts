import { createHash } from "node:crypto";
import type { FuzzyDate } from "@/lib/dates";
import { readGedcom, uidToUuid } from "@/lib/gedcom/to-package";
import { parseImportDate } from "@/lib/import/dates";
import type { ImportPackage } from "@/lib/import/format";
import { buildKnown, deadTargets, findLinks, hasLink } from "@/lib/links/links";
import type { Rect } from "@/lib/media/model";
import { fileReferences } from "@/lib/stories/text";
import { csvRecords } from "./csv";

/*
  Folder badań → jedna, sprawdzona struktura. Klucze stałe: osoba i rodzina = _UID, plik = ścieżka, ciekawostka i opowieść = numer,
  fragment skanu = plik i nazwa fragmentu.
*/

export type FolderInput = {
  gedcom: string;
  pliki: string;
  ciekawostki: string;
  wycofane: string;
  /** Nieobowiązkowy tresci.csv (przepisane dokumenty); brak = folder nic o treści nie mówi. */
  tresci?: string | null;
  /** Nieobowiązkowe: fragmenty.csv (nazwane miejsca na skanach) i opowiesci.csv (opowieści i rozdziały kroniki). */
  fragmenty?: string | null;
  opowiesci?: string | null;
  /** Pliki wymienione w pliki.csv: ścieżka, SHA-256 (hex) i rozmiar. */
  files: { path: string; sha: string; size: number }[];
};

export type FolderFile = {
  path: string;
  sha: string;
  persons: string[];
  kind: "rodzinne" | "dokument" | "nagrobek";
  date: FuzzyDate | null;
  caption: string | null;
  source: string | null;
  url: string | null;
  /** Wiersz z tresci.csv; brak wiersza = treść na stronie zostaje bez zmian. */
  text?: { transcription: string | null; translation: string | null };
};
export type FolderCuriosity = { number: string; persons: string[]; body: string; source: string | null; certainty: "pewne" | "prawdopodobne" | "do_sprawdzenia"; /** Brak kolumny „ciekawość” = ocena na stronie zostaje bez zmian. */ interest?: number | null };

export type FolderRegion = { path: string; label: string; rect: Rect; position: number };
export type FolderStory = {
  number: string;
  kind: "opowiesc" | "rozdzial";
  date: FuzzyDate | null;
  title: string;
  body: string;
  persons: string[];
  /** Ścieżki plików w kolejności — „[plik 2]” w treści to drugi. */
  files: string[];
  source: string | null;
  certainty: FolderCuriosity["certainty"];
};

export type Folder = {
  /** Paczka z GED; `key` osób i związków zamienione na ich _UID (UUID). */
  pkg: ImportPackage;
  files: FolderFile[];
  curiosities: FolderCuriosity[];
  /** null — nie ma takiego pliku w folderze: wysłane wcześniej fragmenty i opowieści zostają bez zmian. */
  regions: FolderRegion[] | null;
  stories: FolderStory[] | null;
  /** Wycofany _UID → ostateczny następca albo null (usunięty bez następcy). */
  retired: Map<string, string | null>;
  errors: string[];
  warnings: string[];
};

/** Stały UUID (wersja 5) z tekstu. */
export function stableId(text: string): string {
  const h = createHash("sha1").update(`drzewo-wysylanie:${text}`).digest("hex");
  const variant = ((parseInt(h[16]!, 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Id pliku zależy od ścieżki i treści: podmieniony plik dostaje nowy adres, więc przeglądarki nie pokażą starej wersji. */
export const fileId = (path: string, sha: string) => stableId(`plik:${path}:${sha}`);

const PLIKI = ["nazwa pliku", "_UID osób", "rodzaj", "data", "opis", "źródło", "adres www"] as const;
const TRESCI = ["nazwa pliku", "treść", "tłumaczenie"] as const;
const CIEKAWOSTKI = ["stały numer", "_UID osoby", "treść", "źródło", "pewność"] as const;
const FRAGMENTY = ["nazwa pliku", "nazwa fragmentu", "x", "y", "szerokość", "wysokość"] as const;
const OPOWIESCI = ["stały numer", "rodzaj", "data", "tytuł", "treść", "_UID osób", "pliki", "źródło", "pewność"] as const;
const STORY_KIND = { "opowieść": "opowiesc", "rozdział": "rozdzial" } as const;
const WYCOFANE = ["stary _UID", "nowy _UID", "data"] as const;
const KIND = { "zdjęcie": "rodzinne", dokument: "dokument", nagrobek: "nagrobek" } as const;
const CERTAINTY = { pewne: "pewne", prawdopodobne: "prawdopodobne", "do sprawdzenia": "do_sprawdzenia" } as const;

const shortList = (items: string[]) => `${items.slice(0, 30).join(", ")}${items.length > 30 ? ` i ${items.length - 30} innych` : ""}`;

/** Źródła, które na stronie zostaną samym tekstem, i odnośniki [opis](cel) prowadzące donikąd. */
function linkWarnings(files: FolderFile[], curiosities: FolderCuriosity[], stories: FolderStory[]): string[] {
  const known = buildKnown(
    files.map((f) => ({ id: f.path, path: f.path, caption: f.caption, source: f.source, url: f.url })),
    new Map([...curiosities, ...stories].map((x) => [x.number, `#${x.number}`])),
  );
  const out: string[] = [];
  const bare: string[] = [];
  for (const [file, list] of [["ciekawostki.csv", curiosities], ["opowiesci.csv", stories]] as const) {
    for (const x of list) {
      for (const goal of [x.body, x.source ?? ""].flatMap((t) => deadTargets(t, known))) out.push(`${file}, ${x.number}: odnośnik „${goal}” nie prowadzi do pliku z pliki.csv, ciekawostki, opowieści ani strony www — na stronie będzie sam opis.`);
      // Opowieść z plikami ma już swoje dokumenty na stronie.
      if (x.source && !("files" in x && x.files.length) && !hasLink(x.source, findLinks([x.source], known))) bare.push(x.number);
    }
  }
  const noUrl = files.filter((f) => f.source && !f.url && !hasLink(f.source)).length;
  const parts = [
    bare.length ? shortList(bare) : "",
    noUrl ? `pliki z opisanym źródłem, ale bez adresu www: ${noUrl}` : "",
  ].filter(Boolean);
  if (parts.length) out.push(`Źródła bez odnośnika (na stronie będą samym tekstem): ${parts.join("; ")}. Żeby były klikalne, dopisz w źródle nazwę pliku z pliki.csv albo adres strony www.`);
  return out;
}

/** „12,5” albo „12.5” procent → ułamki 0–1 zaokrąglone do setnych procenta; null, gdy to nie jest prostokąt wewnątrz obrazu. */
function percentRect(r: { x: string; y: string; w: string; h: string }): Rect | null {
  const n = (t: string) => (/^\d{1,3}([.,]\d+)?\s*%?$/.test(t.trim()) ? Math.round(parseFloat(t.replace(",", ".")) * 100) / 10_000 : NaN);
  const rect = { x: n(r.x), y: n(r.y), w: n(r.w), h: n(r.h) };
  const inside = rect.w > 0 && rect.h > 0 && rect.x + rect.w <= 1.0001 && rect.y + rect.h <= 1.0001;
  return inside ? rect : null; // NaN daje fałsz w każdym porównaniu
}

function resolveRetired(rows: { from: string; to: string; line: number }[], errors: string[]): Map<string, string | null> {
  const direct = new Map<string, string | null>();
  for (const r of rows) {
    const from = uidToUuid(r.from);
    const to = r.to ? uidToUuid(r.to) : null;
    if (!from || (r.to && !to)) errors.push(`wycofane.csv, wpis ${r.line}: nieprawidłowy _UID.`);
    else if (direct.has(from)) errors.push(`wycofane.csv, wpis ${r.line}: _UID ${r.from} jest wycofany drugi raz.`);
    else direct.set(from, to);
  }
  const out = new Map<string, string | null>();
  for (const [from, first] of direct) {
    const seen = new Set([from]);
    let to = first;
    while (to && direct.has(to)) {
      if (seen.has(to)) {
        errors.push(`wycofane.csv: wpisy tworzą pętlę (${from}).`);
        to = null;
        break;
      }
      seen.add(to);
      to = direct.get(to)!;
    }
    out.set(from, to);
  }
  return out;
}

export function readFolder(input: FolderInput): Folder {
  const errors: string[] = [];
  const warnings: string[] = [];
  const retired = resolveRetired(csvRecords("wycofane.csv", input.wycofane, WYCOFANE, ["from", "to", "date"], errors), errors);

  let pkg: ImportPackage = { places: [], persons: [], unions: [], guardianships: [], links: [], citations: [] };
  try {
    const r = readGedcom(new TextEncoder().encode(input.gedcom));
    pkg = r.pkg;
    warnings.push(...r.warnings);
  } catch (e) {
    errors.push(`rodzina.ged: ${(e as Error).message}`);
  }

  // Numery @I…@ i @F…@ zmieniają się między wersjami pliku — wszędzie dalej używamy _UID.
  const personUid = new Map<string, string>();
  const unionUid = new Map<string, string>();
  const seen = new Set<string>();
  for (const [list, map, what] of [
    [pkg.persons, personUid, "Osoba"],
    [pkg.unions, unionUid, "Rodzina"],
  ] as const) {
    for (const o of list) {
      if (!o.id) errors.push(`${what} @${o.key}@ nie ma prawidłowego _UID (UUID v4).`);
      else if (seen.has(o.id)) errors.push(`${what} @${o.key}@: _UID ${o.id} powtarza się w pliku.`);
      else if (retired.has(o.id)) errors.push(`${what} @${o.key}@ jest w rodzina.ged, a jej _UID jest w wycofane.csv.`);
      else {
        seen.add(o.id);
        map.set(o.key!, o.id);
      }
    }
  }
  const pid = (k: string | null | undefined) => (k ? (personUid.get(k) ?? null) : null);
  if (!errors.length) {
    pkg = {
      ...pkg,
      persons: pkg.persons.map((p) => ({ ...p, key: p.id })),
      unions: pkg.unions.map((u) => ({ ...u, key: u.id, a: pid(u.a), b: pid(u.b), children: (u.children ?? []).map((c) => ({ ...c, child: pid(c.child)! })) })),
      guardianships: pkg.guardianships.map((g) => ({ ...g, child: pid(g.child)!, guardian: pid(g.guardian)! })),
      links: pkg.links.map((l) => ({ ...l, persons: (l.persons ?? []).map((p) => pid(p)!) })),
      citations: pkg.citations.map((c) => ({ ...c, person: pid(c.person), union: c.union ? unionUid.get(c.union)! : null })),
    };
  }

  const people = new Set(personUid.values());
  const uids = (text: string, where: string): string[] => {
    const out = new Set<string>();
    for (const raw of text.split("|").map((s) => s.trim()).filter(Boolean)) {
      let id = uidToUuid(raw);
      if (id && retired.has(id)) id = retired.get(id)!;
      if (id && people.has(id)) out.add(id);
      else if (id || !uidToUuid(raw)) errors.push(`${where}: nie ma w rodzina.ged osoby o _UID ${raw}.`);
    }
    return [...out];
  };

  const disk = new Map(input.files.map((f) => [f.path, f]));
  const files: FolderFile[] = [];
  const paths = new Set<string>();
  for (const r of csvRecords("pliki.csv", input.pliki, PLIKI, ["path", "persons", "kind", "date", "caption", "source", "url"], errors)) {
    const where = `pliki.csv, ${r.path || `wpis ${r.line}`}`;
    if (!r.path || r.path.includes("\\") || r.path.startsWith("/") || r.path.split("/").includes("..")) {
      errors.push(`${where}: ścieżka musi prowadzić od głównego folderu i mieć ukośniki „/”.`);
      continue;
    }
    if (paths.has(r.path)) {
      errors.push(`${where}: plik wymieniony drugi raz.`);
      continue;
    }
    paths.add(r.path);
    const onDisk = disk.get(r.path);
    if (!onDisk) errors.push(`${where}: nie ma takiego pliku w folderze.`);
    const kind = KIND[r.kind.toLowerCase() as keyof typeof KIND];
    if (!kind) errors.push(`${where}: rodzaj „${r.kind}” (dozwolone: zdjęcie, dokument, nagrobek).`);
    let date: FuzzyDate | null = null;
    try {
      date = parseImportDate(r.date);
    } catch (e) {
      errors.push(`${where}: ${(e as Error).message}`);
    }
    // Kilka adresów albo dopisek obok adresu: pierwszy adres jest linkiem, całość zostaje w źródle.
    const url = /https?:\/\/[^\s|;,<>"]+/i.exec(r.url)?.[0] ?? null;
    const source = [r.source, r.url && r.url !== url ? r.url : ""].filter(Boolean).join("; ") || null;
    const persons = uids(r.persons, where);
    if (onDisk && kind) files.push({ path: r.path, sha: onDisk.sha, persons, kind, date, caption: r.caption || null, source, url });
  }

  const texts = new Set<string>();
  const byPath = new Map(files.map((f) => [f.path, f]));
  // Jeden rodzaj końca wiersza — inaczej ten sam tekst z Windowsa i ze strony wyglądałby na zmieniony.
  const lines = (t: string) => t.replace(/\r\n?/g, "\n") || null;
  for (const r of input.tresci ? csvRecords("tresci.csv", input.tresci, TRESCI, ["path", "transcription", "translation"], errors) : []) {
    const where = `tresci.csv, ${r.path || `wpis ${r.line}`}`;
    if (texts.has(r.path)) errors.push(`${where}: plik wymieniony drugi raz.`);
    else if (!paths.has(r.path)) errors.push(`${where}: nie ma takiego pliku w pliki.csv.`);
    texts.add(r.path);
    const file = byPath.get(r.path);
    if (file) file.text = { transcription: lines(r.transcription), translation: lines(r.translation) };
  }

  const curiosities: FolderCuriosity[] = [];
  const numbers = new Set<string>();
  for (const r of csvRecords("ciekawostki.csv", input.ciekawostki, CIEKAWOSTKI, ["number", "persons", "body", "source", "certainty"], errors, { header: "ciekawość", field: "interest" })) {
    const where = `ciekawostki.csv, ${r.number || `wpis ${r.line}`}`;
    const certainty = CERTAINTY[r.certainty.toLowerCase() as keyof typeof CERTAINTY];
    if (!r.number || numbers.has(r.number)) errors.push(`${where}: brak numeru albo numer się powtarza.`);
    else if (!r.body) errors.push(`${where}: brak treści.`);
    else if (!certainty) errors.push(`${where}: pewność „${r.certainty}” (dozwolone: pewne, prawdopodobne, do sprawdzenia).`);
    else if (r.interest && !/^[1-5]$/.test(r.interest)) errors.push(`${where}: ciekawość „${r.interest}” (dozwolone: od 1 do 5, 5 = najciekawsza, albo puste).`);
    else {
      numbers.add(r.number);
      curiosities.push({ number: r.number, persons: uids(r.persons, where), body: r.body, source: r.source || null, certainty, ...(r.interest === undefined ? {} : { interest: r.interest ? Number(r.interest) : null }) });
    }
  }
  const unrated = curiosities.filter((c) => c.interest === null).map((c) => c.number);
  if (unrated.length) warnings.push(`Ciekawostki bez oceny w kolumnie „ciekawość” (na stronie będą na końcu listy): ${shortList(unrated)}.`);

  let regions: FolderRegion[] | null = null;
  if (input.fragmenty != null) {
    regions = [];
    const used = new Set<string>();
    const perFile = new Map<string, number>();
    for (const r of csvRecords("fragmenty.csv", input.fragmenty, FRAGMENTY, ["path", "label", "x", "y", "w", "h"], errors)) {
      const where = `fragmenty.csv, ${r.path || `wpis ${r.line}`}${r.label ? ` „${r.label}”` : ""}`;
      const key = `${r.path}|${r.label}`;
      const rect = percentRect(r);
      if (!paths.has(r.path)) errors.push(`${where}: nie ma takiego pliku w pliki.csv.`);
      else if (/\.pdf$/i.test(r.path)) errors.push(`${where}: fragmenty można zaznaczać tylko na obrazach (JPG, PNG, WebP), nie na PDF.`);
      else if (!r.label) errors.push(`${where}: brak nazwy fragmentu.`);
      else if (used.has(key)) errors.push(`${where}: ten plik ma już fragment o takiej nazwie.`);
      else if (!rect) errors.push(`${where}: położenie podaj w procentach obrazu (0–100): x i y lewego górnego rogu, szerokość i wysokość; fragment nie może wychodzić poza obraz.`);
      else {
        used.add(key);
        const position = perFile.get(r.path) ?? 0;
        perFile.set(r.path, position + 1);
        regions.push({ path: r.path, label: r.label, rect, position });
      }
    }
  }

  let stories: FolderStory[] | null = null;
  if (input.opowiesci != null) {
    stories = [];
    const used = new Set<string>();
    for (const r of csvRecords("opowiesci.csv", input.opowiesci, OPOWIESCI, ["number", "kind", "date", "title", "body", "persons", "files", "source", "certainty"], errors)) {
      const where = `opowiesci.csv, ${r.number || `wpis ${r.line}`}`;
      const kind = STORY_KIND[r.kind.toLowerCase() as keyof typeof STORY_KIND];
      const certainty = CERTAINTY[r.certainty.toLowerCase() as keyof typeof CERTAINTY];
      const list = r.files.split("|").map((x) => x.trim()).filter(Boolean);
      if (new Set(list).size < list.length) errors.push(`${where}: ten sam plik jest w kolumnie „pliki” dwa razy (numery [plik N] liczą się po kolei).`);
      let date: FuzzyDate | null = null;
      try {
        date = parseImportDate(r.date);
      } catch (e) {
        errors.push(`${where}: ${(e as Error).message}`);
      }
      for (const p of list) if (!paths.has(p)) errors.push(`${where}: pliku ${p} nie ma w pliki.csv.`);
      const wrong = fileReferences(r.body).filter((n) => n < 1 || n > list.length);
      if (wrong.length) errors.push(`${where}: w treści jest [plik ${wrong[0]}], a w kolumnie „pliki” jest ich ${list.length}.`);
      if (!r.number || used.has(r.number)) errors.push(`${where}: brak numeru albo numer się powtarza.`);
      else if (!kind) errors.push(`${where}: rodzaj „${r.kind}” (dozwolone: opowieść, rozdział).`);
      else if (!r.title) errors.push(`${where}: brak tytułu.`);
      else if (!r.body) errors.push(`${where}: brak treści.`);
      else if (!certainty) errors.push(`${where}: pewność „${r.certainty}” (dozwolone: pewne, prawdopodobne, do sprawdzenia).`);
      else {
        used.add(r.number);
        stories.push({ number: r.number, kind, date, title: r.title, body: lines(r.body)!, persons: uids(r.persons, where), files: list, source: r.source || null, certainty });
      }
    }
  }
  warnings.push(...linkWarnings(files, curiosities, stories ?? []));
  return { pkg, files, curiosities, regions, stories, retired, errors, warnings };
}
