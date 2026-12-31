import type { ImportChild, ImportCitation, ImportEvent, ImportLink, ImportPackage, ImportPerson, ImportPlace, ImportUnion } from "@/lib/import/format";
import { formatImportDate } from "@/lib/import/dates";
import { normalizeSearch } from "@/lib/search/normalize";
import { parseGedcomDate } from "./dates";
import { decodeGedcom, type GedcomEncoding } from "./encoding";
import { child, childValue, children, parseLines, type GedNode } from "./lines";
import {
  FAM_EVENT_TAGS,
  FAM_OTHER_TAGS,
  IGNORED_TAGS,
  INDI_EVENT_TAGS,
  INDI_OTHER_TAGS,
  typeFromLabel,
  weddingType,
} from "./tags";

/*
  Plik GEDCOM (MyHeritage, Family Tree Builder, eksport Drzewa…) → paczka importu (`src/lib/import/format.ts`).
  Dalej import GEDCOM i JSON idą tą samą drogą: dopasowanie do drzewa → podgląd → jedna paczka zmian.
  Czego nie da się zapisać w modelu Drzewa, trafia do ostrzeżeń (podgląd) albo do opisu zdarzenia / notatki.
*/

export type GedcomInfo = {
  encoding: GedcomEncoding;
  declaredCharset: string | null;
  /** Program, który zapisał plik (HEAD → SOUR → NAME), np. „MyHeritage Family Tree Builder”. */
  source: string | null;
  version: string | null;
};

export type GedcomReadResult = { pkg: ImportPackage; info: GedcomInfo; warnings: string[] };

const URL_RE = /https?:\/\/[^\s<>"']+/i;
const UUID_HEX = /^[0-9A-F]{32}/i;

/** _UID (32 znaki szesnastkowe, czasem + 4 znaki sumy kontrolnej) → postać UUID. */
export function uidToUuid(uid: string | null): string | null {
  if (!uid) return null;
  const hex = uid.replace(/[{}-]/g, "");
  if (!UUID_HEX.test(hex)) return null;
  const h = hex.slice(0, 32).toLowerCase();
  const id = `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
  // Tylko poprawny UUID (wersja 1–8, wariant RFC) — inne _UID (np. z MyHeritage) zostają jako `gedcomXref`.
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id) ? id : null;
}

/** Postać UUID → _UID (32 wielkie znaki szesnastkowe). */
export function uuidToUid(id: string): string {
  return id.replace(/-/g, "").toUpperCase();
}

const keyOf = (xref: string) => xref.replace(/@/g, "");

function parseCoord(v: string | null): number | null {
  if (!v) return null;
  const m = /^([NSEW])?\s*(-?\d+(?:[.,]\d+)?)$/i.exec(v.trim());
  if (!m) return null;
  let n = Number(m[2]!.replace(",", "."));
  if (m[1] && /[SW]/i.test(m[1])) n = -Math.abs(n);
  return Number.isFinite(n) ? n : null;
}

const cut = (s: string | null | undefined, max: number) => {
  const t = s?.trim();
  return t ? ([...t].length > max ? [...t].slice(0, max - 1).join("") + "…" : t) : null;
};

class Reader {
  warnings: string[] = [];
  private skipped = new Map<string, number>();
  private counters = new Map<string, number>();
  private places = new Map<string, ImportPlace>();
  private links = new Map<string, ImportLink>();
  private notes = new Map<string, string>();
  private sources = new Map<string, GedNode>();
  private objects = new Map<string, GedNode>();
  private noUrlMedia = 0;
  private noUrlSources = 0;
  private badDates: string[] = [];
  private unnamed = 0;
  citations: ImportCitation[] = [];

  constructor(records: GedNode[]) {
    for (const r of records) {
      if (!r.xref) continue;
      if (r.tag === "NOTE") this.notes.set(r.xref, r.value.trim());
      if (r.tag === "SOUR") this.sources.set(r.xref, r);
      if (r.tag === "OBJE") this.objects.set(r.xref, r);
    }
  }

  skip(tag: string) {
    if (IGNORED_TAGS.has(tag)) return;
    this.skipped.set(tag, (this.skipped.get(tag) ?? 0) + 1);
  }

  count(what: string) {
    this.counters.set(what, (this.counters.get(what) ?? 0) + 1);
  }

  /** Treść NOTE: tekst w linii albo odwołanie do rekordu `0 @N1@ NOTE`. */
  note(n: GedNode): string | null {
    const v = n.value.trim();
    if (/^@[^@]+@$/.test(v)) return this.notes.get(v) ?? null;
    return v || null;
  }

  notesOf(node: GedNode): string | null {
    const parts = children(node, "NOTE")
      .map((n) => this.note(n))
      .filter((s): s is string => !!s);
    return parts.length ? parts.join("\n\n") : null;
  }

  place(plac: GedNode | undefined): string | null {
    const full = plac?.value.trim();
    if (!full || !plac) return null;
    const segments = full
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (!segments.length) return null;
    const map = child(plac, "MAP");
    const lat = parseCoord(childValue(map, "LATI"));
    const lng = parseCoord(childValue(map, "LONG"));
    const kindRaw = childValue(plac, "_TYPE")?.toLowerCase();
    const name = cut(segments[0], 200)!;
    const n = normalizeSearch(name);
    const kind: ImportPlace["kind"] =
      kindRaw === "miejscowosc" || kindRaw === "parafia" || kindRaw === "cmentarz" || kindRaw === "inne"
        ? kindRaw
        : /cmentarz|cemetery|friedhof/.test(n)
          ? "cmentarz"
          : /^parafia|parish/.test(n)
            ? "parafia"
            : "miejscowosc";
    const key = `plac:${normalizeSearch(full)}`;
    const existing = this.places.get(key);
    if (existing) {
      if (existing.lat == null && lat != null && lng != null) Object.assign(existing, { lat, lng });
      return key;
    }
    this.places.set(key, {
      key,
      name,
      kind,
      details: cut(segments.slice(1).join(", "), 300),
      lat: lat != null && lng != null ? lat : null,
      lng: lat != null && lng != null ? lng : null,
    });
    return key;
  }

  date(node: GedNode, where: string): { date: string | null; phrase: string | null } {
    const raw = childValue(node, "DATE");
    if (!raw) return { date: null, phrase: null };
    const p = parseGedcomDate(raw);
    if (p.unparsed) this.badDates.push(`${where}: „${raw}”`);
    return { date: formatImportDate(p.date), phrase: p.unparsed ? `Data w pliku: ${raw}` : p.phrase ? `Data: ${p.phrase}` : null };
  }

  /** Link z OBJE (zdjęcie z MyHeritage, link z eksportu Drzewa). */
  linkFromObje(obje: GedNode, personKey: string | null): void {
    const v = obje.value.trim();
    const rec = /^@[^@]+@$/.test(v) ? this.objects.get(v) : obje;
    if (!rec) return;
    const files = children(rec, "FILE");
    const url = files.map((f) => f.value.trim()).find((f) => /^https?:\/\//i.test(f)) ?? childValue(rec, "_URL");
    if (!url || !/^https?:\/\/\S+$/i.test(url)) {
      this.noUrlMedia++;
      return;
    }
    const title = childValue(rec, "TITL") ?? files.map((f) => childValue(f, "TITL")).find(Boolean) ?? null;
    const kindRaw = childValue(rec, "_TYPE")?.toLowerCase();
    const kinds = ["wikipedia", "artykul", "nekrolog", "baza", "grob", "inne"] as const;
    const kind = (kinds as readonly string[]).includes(kindRaw ?? "") ? (kindRaw as ImportLink["kind"]) : "inne";
    const isPhoto = files.some((f) => /^(jpe?g|png|gif|bmp|tiff?|webp|heic)$/i.test(childValue(f, "FORM") ?? childValue(rec, "FORM") ?? ""));
    this.addLink({
      url: cut(url, 2000)!,
      title: cut(title ?? (isPhoto ? "Zdjęcie (z pliku GEDCOM)" : null), 300),
      kind,
      note: cut(this.notesOf(rec), 2000),
      uid: childValue(rec, "_UID"),
      person: personKey,
    });
  }

  addLink(l: { url: string; title: string | null; kind: ImportLink["kind"]; note: string | null; uid?: string | null; person: string | null }): string {
    const key = `link:${l.url}`;
    let link = this.links.get(key);
    if (!link) {
      const id = uidToUuid(l.uid ?? null);
      link = { key, url: l.url, title: l.title, kind: l.kind, note: l.note, persons: [], ...(id ? { id } : {}) };
      this.links.set(key, link);
    }
    if (l.person && !link.persons!.includes(l.person)) link.persons!.push(l.person);
    return key;
  }

  /** Cytowanie źródła (`n SOUR @S1@` + PAGE) → dowód z linkiem; bez adresu → tekst do opisu. */
  citation(sour: GedNode, subject: { event?: string; person?: string; union?: string }): string | null {
    const v = sour.value.trim();
    const rec = /^@[^@]+@$/.test(v) ? this.sources.get(v) : undefined;
    const title = rec ? (childValue(rec, "TITL") ?? childValue(rec, "ABBR")) : v || null;
    const pageText = childValue(sour, "PAGE");
    const pageNum = childValue(sour, "_PAGE") ?? (pageText && /^\d+$/.test(pageText) ? pageText : null);
    const reference = pageText && !/^\d+$/.test(pageText) ? pageText : null;
    const dataText = childValue(child(sour, "DATA"), "TEXT");
    const note = [this.notesOf(sour), dataText].filter(Boolean).join("\n\n") || null;
    const candidates = [
      childValue(sour, "_LINK"),
      childValue(sour, "_URL"),
      childValue(sour, "WWW"),
      rec && childValue(rec, "_URL"),
      rec && childValue(rec, "WWW"),
      rec && childValue(rec, "URL"),
      rec && childValue(rec, "_LINK"),
      ...(rec ? [childValue(rec, "PUBL"), childValue(rec, "TEXT"), this.notesOf(rec), title] : []),
      dataText,
    ];
    const url = candidates.map((c) => (c ? URL_RE.exec(c)?.[0] : null)).find(Boolean) ?? null;
    if (!url) {
      this.noUrlSources++;
      return [title, pageText].filter(Boolean).join(", ") || null;
    }
    const kindRaw = rec ? childValue(rec, "_TYPE")?.toLowerCase() : null;
    const kinds = ["wikipedia", "artykul", "nekrolog", "baza", "grob", "inne"] as const;
    const kind = (kinds as readonly string[]).includes(kindRaw ?? "") ? (kindRaw as ImportLink["kind"]) : "baza";
    // Adres przy samym cytacie (źródło ogólne „WWW” z wieloma stronami) — nazwą linku jest to, co cytat wskazuje.
    const own = [childValue(sour, "WWW"), childValue(sour, "_LINK"), childValue(sour, "_URL")].some((v) => v?.includes(url));
    const linkKey = this.addLink({
      url: cut(url, 2000)!,
      title: cut(own && childValue(sour, "WWW") ? (reference ?? title) : title, 300),
      kind,
      note: rec ? cut(this.notesOf(rec), 2000) : null,
      uid: rec ? childValue(rec, "_UID") : null,
      person: null,
    });
    this.citations.push({
      ...subject,
      link: linkKey,
      page: pageNum ? Math.min(Math.max(Number(pageNum), 1), 100000) : null,
      reference: cut(reference, 500),
      note: cut(note, 2000),
    });
    return null;
  }

  event(node: GedNode, type: string, customLabel: string | null, owner: string, index: number): ImportEvent {
    const key = `${owner}:e${index}`;
    const { date, phrase } = this.date(node, owner);
    const descr: string[] = [];
    const value = node.value.trim();
    if (value && value.toUpperCase() !== "Y" && !(type === "inne" && customLabel === value)) descr.push(value);
    const cause = childValue(node, "CAUS");
    if (cause) descr.push(`Przyczyna: ${cause}`);
    const notes = this.notesOf(node);
    if (notes) descr.push(notes);
    if (phrase) descr.push(phrase);
    for (const s of children(node, "SOUR")) {
      const text = this.citation(s, { event: key });
      if (text) descr.push(`Źródło: ${text}`);
    }
    const grave = child(node, "_GRAV");
    const gmap = child(grave, "MAP");
    const glat = parseCoord(childValue(gmap, "LATI"));
    const glng = parseCoord(childValue(gmap, "LONG"));
    const label = childValue(node, "_LABEL");
    const e: ImportEvent = {
      key,
      type,
      customLabel: cut(customLabel ?? label, 80),
      date,
      place: this.place(child(node, "PLAC")),
      description: cut(descr.join("\n"), 5000),
      cemeterySection: cut(childValue(grave, "_SECT"), 40),
      graveRow: cut(childValue(grave, "_ROW"), 40),
      graveNumber: cut(childValue(grave, "_NUMB"), 40),
      graveLat: glat != null && glng != null ? glat : null,
      graveLng: glat != null && glng != null ? glng : null,
    };
    for (const [k, v] of Object.entries(e)) if (v == null) delete (e as Record<string, unknown>)[k];
    return e;
  }

  finish(): { places: ImportPlace[]; links: ImportLink[] } {
    if (this.badDates.length) {
      this.warnings.push(
        `Nie rozpoznano ${this.badDates.length} dat — zapisano je w opisie zdarzenia: ${this.badDates.slice(0, 5).join("; ")}${this.badDates.length > 5 ? "…" : ""}`,
      );
    }
    if (this.noUrlMedia) this.warnings.push(`Pominięto ${this.noUrlMedia} zdjęć/plików bez adresu internetowego (pliki trzeba wgrać osobno).`);
    if (this.noUrlSources) this.warnings.push(`${this.noUrlSources} źródeł bez adresu internetowego zapisano jako tekst w opisie zdarzenia lub notatce.`);
    if (this.unnamed) this.warnings.push(`${this.unnamed} osób bez imienia i nazwiska zapisano jako „N.N.”.`);
    if (this.skipped.size) {
      const list = [...this.skipped.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 12)
        .map(([t, n]) => `${t} (${n})`);
      this.warnings.push(`Pominięto nieobsługiwane dane: ${list.join(", ")}.`);
    }
    return { places: [...this.places.values()], links: [...this.links.values()] };
  }

  markUnnamed() {
    this.unnamed++;
  }
}

/** „Jan Józef /Kowalski/ jr” → imiona i nazwisko. */
function splitName(value: string): { given: string[]; surname: string | null } {
  const m = /^(.*?)\/(.*?)\/(.*)$/.exec(value);
  const givenText = m ? `${m[1]} ${m[3]}` : value;
  return {
    given: givenText
      .split(/\s+/)
      .map((s) => s.trim())
      .filter(Boolean),
    surname: m ? m[2]!.trim() || null : null,
  };
}

const SEX: Record<string, "M" | "K" | "N"> = { M: "M", F: "K", K: "K", U: "N", N: "N" };

type FamcInfo = { fam: string; relation: ImportChild["relation"]; primary: boolean | null };

function relationFrom(pedi: string | null, rel: string | null): ImportChild["relation"] | undefined {
  const r = (rel ?? "").toLowerCase();
  if (r === "biologiczne" || r === "adoptowane" || r === "przysposobione" || r === "wychowanek") return r;
  const p = (pedi ?? "").toLowerCase();
  if (/adopt/.test(p)) return "adoptowane";
  if (/foster|guardian/.test(p)) return "wychowanek";
  if (/step/.test(p)) return "przysposobione";
  if (/birth|natural|biolog/.test(p)) return "biologiczne";
  return undefined;
}

export function readGedcom(bytes: Uint8Array): GedcomReadResult {
  const decoded = decodeGedcom(bytes);
  const parsed = parseLines(decoded.text);
  const warnings = [...decoded.warnings, ...parsed.warnings];
  const records = parsed.records;
  const head = records.find((r) => r.tag === "HEAD");
  const info: GedcomInfo = {
    encoding: decoded.encoding,
    declaredCharset: decoded.declared,
    source: childValue(child(head, "SOUR"), "NAME") ?? childValue(head, "SOUR"),
    version: childValue(child(head, "GEDC"), "VERS"),
  };
  if (!head && !records.some((r) => r.tag === "INDI")) {
    throw new Error("To nie wygląda na plik GEDCOM (brak nagłówka HEAD i osób INDI).");
  }
  const reader = new Reader(records);
  const indis = records.filter((r) => r.tag === "INDI" && r.xref);
  const fams = records.filter((r) => r.tag === "FAM" && r.xref);
  const indiKeys = new Set(indis.map((r) => keyOf(r.xref!)));
  const famKeys = new Set(fams.map((r) => keyOf(r.xref!)));

  const persons: ImportPerson[] = [];
  const famc = new Map<string, FamcInfo[]>(); // osoba → rodziny, w których jest dzieckiem
  const fams_ = new Map<string, string[]>(); // osoba → kolejność związków
  const guardianships: ImportPackage["guardianships"] = [];

  for (const r of indis) {
    const key = keyOf(r.xref!);
    const names = children(r, "NAME");
    const primary = names.find((n) => !childValue(n, "TYPE") || /birth|birt/i.test(childValue(n, "TYPE")!)) ?? names[0];
    const split = primary ? splitName(primary.value) : { given: [], surname: null };
    const givn = childValue(primary, "GIVN");
    const given = givn ? givn.split(/\s+/).filter(Boolean) : split.given;
    const birthName = childValue(primary, "SURN") ?? split.surname;
    let married = childValue(primary, "_MARNM") ?? childValue(r, "_MARNM");
    const others = new Set<string>();
    for (const n of names) {
      if (n === primary) continue;
      const t = (childValue(n, "TYPE") ?? "").toLowerCase();
      const s = childValue(n, "SURN") ?? splitName(n.value).surname;
      if (!s) continue;
      if (/marri/.test(t) && !married) married = s;
      else others.add(s);
    }
    for (const n of names) {
      for (const extra of children(n, "_AKA")) {
        const s = splitName(extra.value).surname;
        if (s) others.add(s);
      }
    }
    const surname = married && married !== birthName ? married : birthName;
    const birthSurname = married && married !== birthName ? birthName : null;
    for (const s of [surname, birthSurname]) if (s) others.delete(s);
    const nickname = childValue(primary, "NICK");

    const occupations: string[] = [];
    const events: ImportEvent[] = [];
    const bio: string[] = [];
    const uid = childValue(r, "_UID");
    const id = uidToUuid(uid);
    let living: boolean | null = null;
    let index = 0;
    for (const c of r.children) {
      const tag = c.tag;
      if (tag === "NAME" || tag === "SEX" || tag === "_UID" || tag === "_MARNM") continue;
      if (tag === "FAMC") {
        const f = keyOf(c.value.trim());
        const prim = childValue(c, "_PRIMARY") ?? childValue(c, "_PRIM");
        famc.set(key, [
          ...(famc.get(key) ?? []),
          {
            fam: f,
            relation: relationFrom(childValue(c, "PEDI"), childValue(c, "_REL")),
            primary: prim ? /^y/i.test(prim) : null,
          },
        ]);
        continue;
      }
      if (tag === "FAMS") {
        fams_.set(key, [...(fams_.get(key) ?? []), keyOf(c.value.trim())]);
        continue;
      }
      if (tag === "NOTE") {
        const t = reader.note(c);
        if (t) bio.push(t);
        continue;
      }
      if (tag === "OBJE") {
        reader.linkFromObje(c, key);
        continue;
      }
      if (tag === "SOUR") {
        const text = reader.citation(c, { person: key });
        if (text) bio.push(`Źródło: ${text}`);
        continue;
      }
      if (tag === "_LIVING") {
        living = /^y/i.test(c.value.trim()) ? true : /^n/i.test(c.value.trim()) ? false : null;
        continue;
      }
      if (tag === "ASSO") {
        const rela = childValue(c, "RELA") ?? "";
        const target = keyOf(c.value.trim());
        if (/opiek|wychow|guardian|foster|raised/i.test(rela) && indiKeys.has(target)) {
          guardianships.push({ child: key, guardian: target, note: cut(reader.notesOf(c), 1000) });
        } else reader.skip("ASSO");
        continue;
      }
      if (tag === "OCCU" && !child(c, "DATE") && !child(c, "PLAC") && !child(c, "_EVTYPE")) {
        if (c.value.trim()) occupations.push(c.value.trim());
        continue;
      }
      let type: string | null = null;
      let label: string | null = null;
      const evtype = childValue(c, "_EVTYPE");
      if (evtype) {
        type = evtype;
        label = type === "inne" ? childValue(c, "TYPE") : null;
      } else if (tag === "OCCU") {
        type = "praca";
      } else if (INDI_EVENT_TAGS[tag]) {
        type = INDI_EVENT_TAGS[tag];
      } else if (INDI_OTHER_TAGS[tag]) {
        type = "inne";
        label = INDI_OTHER_TAGS[tag];
      } else if (tag === "EVEN" || tag === "FACT") {
        const t = childValue(c, "TYPE");
        type = typeFromLabel(t) ?? "inne";
        if (type === "inne") label = t ?? (c.value.trim() || "Zdarzenie");
        if (type === "slub" || type === "separacja" || type === "rozwod" || type === "zareczyny" || type.startsWith("slub_")) {
          type = "inne";
          label = t;
        }
      } else {
        reader.skip(tag);
        continue;
      }
      // Gołe „1 BIRT” bez treści nic nie mówi — poza zgonem („1 DEAT” / „1 DEAT Y” = osoba nie żyje).
      if (c.children.length === 0 && !c.value.trim() && type !== "smierc") continue;
      if (type === "inne" && !label) label = "Zdarzenie";
      events.push(reader.event(c, type, label, key, index++));
    }
    if (!given.length && !surname && !birthSurname && !nickname) reader.markUnnamed();
    const p: ImportPerson = {
      key,
      ...(id ? { id } : {}),
      givenNames: given.length || surname || birthSurname || nickname ? given.slice(0, 10).map((g) => cut(g, 60)!) : ["N.N."],
      surname: cut(surname, 80),
      birthSurname: cut(birthSurname, 80),
      otherSurnames: [...others].slice(0, 10).map((s) => cut(s, 60)!),
      nickname: cut(nickname, 80),
      sex: SEX[(childValue(r, "SEX") ?? "U").toUpperCase()[0]!] ?? "N",
      occupation: cut(occupations.join(", "), 200),
      bio: cut(bio.join("\n\n"), 20000),
      events,
    };
    if (living !== null) p.living = living;
    if (uid && !id) p.gedcomXref = cut(uid, 40);
    persons.push(p);
  }

  const unions: ImportUnion[] = [];
  const famChildren = new Map<string, Map<string, ImportChild>>();
  for (const r of fams) {
    const key = keyOf(r.xref!);
    const husb = childValue(r, "HUSB");
    const wife = childValue(r, "WIFE");
    const a = husb && indiKeys.has(keyOf(husb)) ? keyOf(husb) : null;
    const b = wife && indiKeys.has(keyOf(wife)) ? keyOf(wife) : null;
    if ((husb && !a) || (wife && !b)) warnings.push(`Rodzina ${key} odwołuje się do nieistniejącej osoby — pominięto to odwołanie.`);
    const events: ImportEvent[] = [];
    let index = 0;
    let end: ImportUnion["end"] = null;
    const notes: string[] = [];
    let type: ImportUnion["type"] = "malzenstwo";
    const uid = childValue(r, "_UID");
    const id = uidToUuid(uid);
    const kids = new Map<string, ImportChild>();
    for (const c of r.children) {
      const tag = c.tag;
      if (tag === "HUSB" || tag === "WIFE" || tag === "_UID") continue;
      if (tag === "CHIL") {
        const ck = keyOf(c.value.trim());
        if (!indiKeys.has(ck)) {
          warnings.push(`Rodzina ${key} ma dziecko, którego nie ma w pliku (${ck}) — pominięto.`);
          continue;
        }
        const rel = relationFrom(childValue(c, "_FREL") ?? childValue(c, "_MREL") ?? childValue(c, "PEDI"), childValue(c, "_REL"));
        const ord = childValue(c, "_ORD");
        if (!kids.has(ck)) kids.set(ck, { child: ck, ...(rel ? { relation: rel } : {}), ...(ord && /^\d+$/.test(ord) ? { birthOrder: Number(ord) } : {}) });
        continue;
      }
      if (tag === "NOTE") {
        const t = reader.note(c);
        if (t) notes.push(t);
        continue;
      }
      if (tag === "_TYPE") {
        const v = c.value.trim().toLowerCase();
        if (v === "nieformalny" || v === "nieznany" || v === "malzenstwo") type = v;
        continue;
      }
      if (tag === "_END") {
        const v = c.value.trim().toLowerCase();
        if (v === "smierc" || v === "rozwod" || v === "separacja" || v === "brak") end = v;
        continue;
      }
      if (tag === "SOUR") {
        const text = reader.citation(c, { union: key });
        if (text) notes.push(`Źródło: ${text}`);
        continue;
      }
      if (tag === "OBJE") {
        reader.linkFromObje(c, a ?? b);
        continue;
      }
      let evType: string | null = null;
      let label: string | null = null;
      const evtype = childValue(c, "_EVTYPE");
      if (evtype) {
        evType = evtype;
        label = evType === "inne" ? childValue(c, "TYPE") : null;
      } else if (tag === "MARR") evType = weddingType(childValue(c, "TYPE"));
      else if (FAM_EVENT_TAGS[tag]) evType = FAM_EVENT_TAGS[tag];
      else if (FAM_OTHER_TAGS[tag]) {
        evType = "inne";
        label = FAM_OTHER_TAGS[tag];
      } else if (tag === "EVEN") {
        const t = childValue(c, "TYPE");
        const mapped = typeFromLabel(t);
        evType = mapped && ["zareczyny", "slub", "slub_cywilny", "slub_koscielny", "rozwod", "separacja"].includes(mapped) ? mapped : "inne";
        if (evType === "inne") label = t ?? (c.value.trim() || "Zdarzenie");
      } else {
        reader.skip(tag);
        continue;
      }
      // Gołe „1 MARR” / „1 DIV” bez szczegółów — nie tworzymy pustego zdarzenia (rozwód zapisujemy jako koniec związku).
      if (c.children.length === 0 && !c.value.trim()) {
        if (evType === "rozwod" && !end) end = "rozwod";
        continue;
      }
      if (evType === "inne" && !label) label = "Zdarzenie";
      if (evType === "rozwod" && !end) end = "rozwod";
      if (evType === "separacja" && !end) end = "separacja";
      events.push(reader.event(c, evType, label, key, index++));
    }
    famChildren.set(key, kids);
    if (!a && !b) {
      if (kids.size) warnings.push(`Rodzina ${key} nie ma żadnego z rodziców — dzieci zapisano z jednym nieznanym rodzicem.`);
      else continue;
    }
    const u: ImportUnion = {
      key,
      ...(id ? { id } : {}),
      a,
      b,
      type,
      end,
      notes: cut(notes.join("\n\n"), 5000),
      events,
      children: [],
    };
    if (uid && !id) u.gedcomXref = cut(uid, 40);
    unions.push(u);
  }

  // Kolejność związków (FAMS) i dzieci z relacją z FAMC (PEDI) — rodzina główna dziecka.
  const unionByKey = new Map(unions.map((u) => [u.key!, u]));
  for (const u of unions) {
    for (const [side, pid] of [
      ["orderA", u.a],
      ["orderB", u.b],
    ] as const) {
      if (!pid) continue;
      const order = fams_.get(pid) ?? [];
      const i = order.indexOf(u.key!);
      const n = i >= 0 ? i + 1 : order.length + 1;
      u[side] = Math.min(n, 20);
    }
  }
  const childLinks = new Map<string, { union: string; entry: ImportChild }[]>();
  for (const [fk, kids] of famChildren) {
    const u = unionByKey.get(fk);
    if (!u) continue;
    for (const entry of kids.values()) {
      const info = famc.get(entry.child)?.find((f) => f.fam === fk);
      if (info?.relation && !entry.relation) entry.relation = info.relation;
      u.children!.push(entry);
      childLinks.set(entry.child, [...(childLinks.get(entry.child) ?? []), { union: fk, entry }]);
    }
  }
  // Dzieci podane tylko w FAMC (bez CHIL w rodzinie).
  for (const [pk, list] of famc) {
    for (const f of list) {
      const u = unionByKey.get(f.fam);
      if (!u || !famKeys.has(f.fam)) continue;
      if (u.children!.some((c) => c.child === pk)) continue;
      const entry: ImportChild = { child: pk, ...(f.relation ? { relation: f.relation } : {}) };
      u.children!.push(entry);
      childLinks.set(pk, [...(childLinks.get(pk) ?? []), { union: f.fam, entry }]);
    }
  }
  for (const [pk, links] of childLinks) {
    if (links.length < 2) continue;
    const infos = famc.get(pk) ?? [];
    const explicit = links.find((l) => infos.find((f) => f.fam === l.union)?.primary === true);
    const ordered = infos.map((f) => links.find((l) => l.union === f.fam)).filter((l): l is NonNullable<typeof l> => !!l);
    const fallback = ordered.find((l) => infos.find((f) => f.fam === l.union)?.primary !== false) ?? links[0]!;
    const main = explicit ?? fallback;
    for (const l of links) if (l !== main) l.entry.primary = false;
  }

  const { places, links } = reader.finish();
  warnings.push(...reader.warnings);
  return {
    pkg: {
      places,
      persons,
      unions,
      guardianships,
      links,
      citations: reader.citations,
    },
    info,
    warnings,
  };
}
