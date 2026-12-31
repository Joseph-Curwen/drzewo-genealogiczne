import { createHash } from "node:crypto";
import type { ChangeInput } from "@/lib/changes";
import { entityDef, type EntityType } from "@/lib/changes/entities";
import { formatPl, fromRow, type FuzzyDate } from "@/lib/dates";
import { parseImportDate } from "@/lib/import/dates";
import type { ImportEvent } from "@/lib/import/format";
import { EVENT_LABEL } from "@/lib/labels";
import type { Rect } from "@/lib/media/model";
import { displayName } from "@/lib/persons/format";
import { normalizeSearch } from "@/lib/search/normalize";
import { fileId, stableId, type Folder, type FolderRegion } from "./folder";

/*
  Plan wysyłania z folderu badań: porównanie trzech stanów każdego obiektu, pole po polu:
    baza  = folder przy poprzednim wysłaniu (`sync_runs.base`),  folder = teraz,  strona = teraz w drzewie.
  - zmiana tylko w folderze → strona się aktualizuje;  zmiana tylko na stronie → zostaje;
  - zmiana w obu miejscach i różne wartości → konflikt, o którym decyduje właściciel (`decisions`);
  - obiekt usunięty na stronie nie wraca; obiekt dodany na stronie (spoza bazy) nie jest ruszany;
  - osoba, rodzina, plik, ciekawostka, opowieść znikły z folderu → tylko ostrzeżenie (oprócz osoby i rodziny można je usunąć decyzją);
    drobne części (data, dowód, powiązanie), które znikły przy istniejącym właścicielu i których nikt na stronie nie
    zmienił → usuwane i wymienione w podsumowaniu.
*/

type Fields = Record<string, unknown>;
export type BaseRow = { id: string; d: Fields; own?: string[] };
/** Stan folderu z poprzedniego wysłania: typ → klucz → identyfikator i pola. */
export type SyncBase = Partial<Record<EntityType, Record<string, BaseRow>>>;
export type SiteRow = { id: string; d: Fields; deleted: boolean };
export type SiteState = Record<EntityType, Map<string, SiteRow>>;

export type Decisions = {
  /** Kod konfliktu → czyja wersja zostaje. */
  conflicts: Record<string, "folder" | "strona">;
  /** Pozostałe konflikty (bez osobnej decyzji). */
  otherConflicts?: "folder" | "strona";
  /** Pliki (ścieżka), ciekawostki i opowieści (numer), które znikły z folderu i mają zniknąć ze strony. */
  remove: string[];
};

export type Conflict = { code: string; what: string; field: string; site: string; folder: string };
export type Tally = { nowe: number; zmienione: number; usuniete: number };
export type SyncPlan = {
  changes: ChangeInput[];
  base: SyncBase;
  errors: string[];
  warnings: string[];
  conflicts: Conflict[];
  /** Konflikty z podaną decyzją — pokazujemy, co zostanie nadpisane. */
  resolved: (Conflict & { decision: "folder" | "strona" })[];
  /** Usuwane drobne części (daty, dowody, powiązania) — do pokazania przed zapisem. */
  removals: string[];
  /** Znikły z folderu, zostają na stronie. */
  vanished: { what: string; key: string; removable: boolean }[];
  retired: number;
  tally: Partial<Record<EntityType, Tally>>;
  /** Nowe pliki: identyfikator → ścieżka (muszą być wgrane przed zapisem). */
  newFiles: { id: string; path: string }[];
  counts: { osoby: number; rodziny: number; pliki: number; ciekawostki: number; tresci: number; fragmenty: number; opowiesci: number };
  touched: string[];
};

export const REFS: Partial<Record<EntityType, Record<string, EntityType>>> = {
  union: { partnerAId: "person", partnerBId: "person" },
  unionChild: { unionId: "union", childId: "person" },
  guardianship: { childId: "person", guardianId: "person" },
  event: { personId: "person", unionId: "union", placeId: "place" },
  linkPerson: { linkId: "link", personId: "person" },
  citation: { eventId: "event", personId: "person", unionId: "union", mediaId: "media", linkId: "link" },
  media: { eventId: "event", placeId: "place" },
  mediaTag: { mediaId: "media", personId: "person" },
  curiosityPerson: { curiosityId: "curiosity", personId: "person" },
  mediaRegion: { mediaId: "media" },
  storyPerson: { storyId: "story", personId: "person" },
  storyMedia: { storyId: "story", mediaId: "media" },
};
/** Powiązania „każda para najwyżej raz” — wiersz dodany na stronie rozpoznajemy po parze. */
const PAIRS: Partial<Record<EntityType, [string, string]>> = {
  unionChild: ["unionId", "childId"],
  guardianship: ["childId", "guardianId"],
  linkPerson: ["linkId", "personId"],
  mediaTag: ["mediaId", "personId"],
  curiosityPerson: ["curiosityId", "personId"],
  mediaRegion: ["mediaId", "label"],
  storyPerson: ["storyId", "personId"],
  storyMedia: ["storyId", "mediaId"],
};
const DATE_KEYS = ["dateQualifier", "dateYear", "dateMonth", "dateDay", "date2Year", "date2Month", "date2Day"];
/** Pola zmieniane tylko razem (data, punkt na mapie). */
const GROUPS: { name: string; keys: string[] }[] = [
  { name: "data", keys: DATE_KEYS },
  { name: "punkt na mapie", keys: ["lat", "lng"] },
  { name: "punkt grobu", keys: ["graveLat", "graveLng"] },
];
/** Porządkowe pola — przy różnicy po cichu zostaje wersja strony. */
export const QUIET = new Set(["orderA", "orderB", "birthOrder", "isPrimary", "punkt na mapie", "kind", "position"]);
const FIELD_LABEL: Record<string, string> = {
  givenNames: "imiona",
  surname: "nazwisko",
  birthSurname: "nazwisko rodowe",
  otherSurnames: "inne nazwiska",
  nickname: "przydomek",
  sex: "płeć",
  livingOverride: "czy żyje",
  occupation: "zawód",
  bio: "notatka",
  partnerAId: "pierwsza osoba",
  partnerBId: "druga osoba",
  type: "rodzaj",
  endReason: "zakończenie",
  notes: "notatka",
  relation: "rodzaj pokrewieństwa",
  note: "notatka",
  placeId: "miejsce",
  description: "opis",
  customLabel: "nazwa",
  cemeterySection: "kwatera",
  graveRow: "rząd",
  graveNumber: "numer grobu",
  title: "tytuł",
  details: "dopisek",
  name: "nazwa",
  caption: "opis",
  source: "źródło",
  sourceUrl: "adres www",
  transcription: "treść dokumentu",
  translation: "tłumaczenie",
  body: "treść",
  certainty: "pewność",
  interest: "ciekawość",
  label: "nazwa fragmentu",
  rect: "zaznaczone miejsce",
};
const SINGLE_EVENTS = new Set(["urodzenie", "chrzest", "bierzmowanie", "smierc", "pochowek"]);
const CREATE_ORDER: EntityType[] = [
  "place", "person", "union", "event", "unionChild", "guardianship", "link", "linkPerson", "media", "mediaTag", "citation", "curiosity", "curiosityPerson",
  "mediaRegion", "story", "storyPerson", "storyMedia",
];

/** Porównanie niezależne od kolejności kluczy (stan bazowy wraca z JSONB z innym porządkiem). */
export const canon = (v: unknown): string =>
  v === undefined || v === null || v === ""
    ? "null"
    : Array.isArray(v)
      ? v.length
        ? `[${v.map(canon).join(",")}]`
        : "null"
      : typeof v === "object"
        ? `{${Object.entries(v)
            .sort(([a], [b]) => (a < b ? -1 : 1))
            .map(([k, x]) => `${k}:${canon(x)}`)
            .join(",")}}`
        : JSON.stringify(v);
export const pick = (d: Fields | undefined, keys: string[]) => canon(keys.map((k) => canon(d?.[k])));
const NOTHING: Record<string, string> = { sex: '"N"' };
const isEmpty = (d: Fields, keys: string[]) => keys.every((k) => canon(d[k]) === "null" || canon(d[k]) === NOTHING[k]);

const dateFields = (d: FuzzyDate | null): Fields => ({
  dateQualifier: d?.qualifier ?? null,
  dateYear: d?.year ?? null,
  dateMonth: d?.month ?? null,
  dateDay: d?.day ?? null,
  date2Year: d?.year2 ?? null,
  date2Month: d?.month2 ?? null,
  date2Day: d?.day2 ?? null,
});

export function fieldGroups(d: Fields): { name: string; keys: string[] }[] {
  const keys = Object.keys(d);
  const grouped = GROUPS.filter((g) => g.keys.some((k) => keys.includes(k)));
  const inGroup = new Set(grouped.flatMap((g) => g.keys));
  return [...grouped, ...keys.filter((k) => !inGroup.has(k)).map((k) => ({ name: k, keys: [k] }))];
}

/** Zaznaczone miejsce w procentach obrazu — tak samo jak w fragmenty.csv: „x 12,5; y 40; szerokość 30; wysokość 6”. */
export function showRect(r: Rect): string {
  const p = (n: number) => String(Math.round(n * 10_000) / 100).replace(".", ",");
  return `x ${p(r.x)}; y ${p(r.y)}; szerokość ${p(r.w)}; wysokość ${p(r.h)}`;
}

/** Nazwy obiektów i wartości po polsku — do podglądu i listy zmian rodziny. */
export function describer(site: SiteState, folderPersons = new Map<string, Fields>(), placeNames = new Map<string, string>()) {
  const personName = (id: string | null | undefined): string => {
    const p = id ? site.person.get(id)?.d : undefined;
    const f = folderPersons.get(id ?? "");
    const src = p ?? f;
    return src ? displayName({ givenNames: (src.givenNames as string[]) ?? [], surname: (src.surname as string) ?? null, birthSurname: (src.birthSurname as string) ?? null }) : "osoba nieznana";
  };
  const unionName = (d: Fields | undefined) => (d ? `Związek: ${personName(d.partnerAId as string)} i ${personName(d.partnerBId as string)}` : "Związek");
  const eventName = (d: Fields) =>
    `${(d.customLabel as string) ?? EVENT_LABEL[d.type as string] ?? d.type} — ${d.personId ? personName(d.personId as string) : unionName(site.union.get(d.unionId as string)?.d)}`;
  const nameOf = (entity: EntityType, key: string, d: Fields): string => {
    switch (entity) {
      case "person":
        return displayName({ givenNames: (d.givenNames as string[]) ?? [], surname: (d.surname as string) ?? null, birthSurname: (d.birthSurname as string) ?? null });
      case "union":
        return unionName(d);
      case "event":
        return eventName(d);
      case "unionChild":
        return `Rodzic–dziecko: ${personName(d.childId as string)}`;
      case "guardianship":
        return `Opieka: ${personName(d.childId as string)}`;
      case "place":
        return `Miejsce ${d.name}`;
      case "link":
        return `Link ${d.title ?? d.url}`;
      case "linkPerson":
        return `Link przy osobie: ${personName(d.personId as string)}`;
      case "citation": {
        const ev = d.eventId ? site.event.get(d.eventId as string)?.d : undefined;
        return `Dowód: ${ev ? eventName(ev) : d.personId ? personName(d.personId as string) : "związek"}${d.reference ? ` (${d.reference})` : ""}`;
      }
      case "media":
        return `Plik ${key}`;
      case "mediaTag":
        return `Osoba na pliku ${key.split("|")[0]}: ${personName(d.personId as string)}`;
      case "curiosity":
        return `Ciekawostka ${key}`;
      case "curiosityPerson":
        return `Osoba przy ciekawostce ${key.split("|")[0]}: ${personName(d.personId as string)}`;
      case "mediaRegion":
        return `Fragment „${d.label}” na pliku ${key.split("|")[0] || `„${show("caption", site.media.get(d.mediaId as string)?.d ?? {})}”`}`;
      case "story":
        return `${d.kind === "rozdzial" ? "Rozdział" : "Opowieść"} ${key} „${d.title}”`;
      case "storyPerson":
        return `Osoba w opowieści ${key.split("|")[0]}: ${personName(d.personId as string)}`;
      case "storyMedia":
        return `Plik w opowieści ${key.split("|").join(": ")}`;
    }
  };
  const show = (group: string, d: Fields, limit = 300): string => {
    const v = d[group];
    let t: string;
    if (group === "data") t = formatPl(fromRow(d as never)) || "";
    else if (group.startsWith("punkt")) t = [d.lat ?? d.graveLat, d.lng ?? d.graveLng].filter((x) => x != null).join(", ");
    else if (group === "rect") t = v ? showRect(v as Rect) : "";
    else if (group === "placeId") t = v ? String(site.place.get(v as string)?.d.name ?? placeNames.get(v as string) ?? "inne miejsce") : "";
    else if (group === "partnerAId" || group === "partnerBId") t = v ? personName(v as string) : "";
    else t = Array.isArray(v) ? v.join(" ") : v == null ? "" : String(v);
    return t ? (t.length > limit ? `${t.slice(0, limit - 3)}…` : t) : "(puste)";
  };
  /** Obie wersje do porównania; długie teksty od miejsca, w którym się różnią (początek zwykle mają ten sam). */
  const showBoth = (group: string, a: Fields, b: Fields): [string, string] => {
    const [x, y] = [show(group, a, Infinity), show(group, b, Infinity)];
    if (x.length <= 300 && y.length <= 300) return [x, y];
    let i = 0;
    while (i < x.length && x[i] === y[i]) i++;
    const from = i > 200 ? i - 60 : 0;
    const cut = (t: string) => `${from ? "…" : ""}${t.slice(from, from + 300)}${t.length > from + 300 ? "…" : ""}`;
    return [cut(x), cut(y)];
  };
  return { personName, eventName, nameOf, show, showBoth };
}

export const fieldLabel = (group: string) => FIELD_LABEL[group] ?? group;

export function planSync(folder: Folder, base: SyncBase, site: SiteState, decisions: Decisions): SyncPlan {
  const errors: string[] = [...folder.errors];
  const warnings: string[] = [...folder.warnings];
  const conflicts: Conflict[] = [];
  const resolved: SyncPlan["resolved"] = [];
  /** true = wersja z folderu, false = ze strony, null = właściciel jeszcze nie zdecydował. */
  const decide = (identity: string[], c: Omit<Conflict, "code">): boolean | null => {
    const code = createHash("sha1").update(identity.join("\n")).digest("hex").slice(0, 8);
    const decision = decisions.conflicts[code] ?? decisions.otherConflicts;
    if (!decision) conflicts.push({ code, ...c });
    else resolved.push({ code, ...c, decision });
    return decision ? decision === "folder" : null;
  };
  const removals: string[] = [];
  const vanished: SyncPlan["vanished"] = [];
  const tally: SyncPlan["tally"] = {};
  const count = (e: EntityType, k: keyof Tally) => ((tally[e] ??= { nowe: 0, zmienione: 0, usuniete: 0 })[k] += 1);
  const next: SyncBase = {};
  const newFiles: SyncPlan["newFiles"] = [];
  const touched = new Set<string>();
  const empty: SyncPlan = {
    changes: [], base: next, errors, warnings, conflicts, resolved, removals, vanished, retired: 0, tally, newFiles, touched: [],
    counts: { osoby: folder.pkg.persons.length, rodziny: folder.pkg.unions.length, pliki: folder.files.length, ciekawostki: folder.curiosities.length, tresci: folder.files.filter((f) => f.text?.transcription || f.text?.translation).length, fragmenty: folder.regions?.length ?? 0, opowiesci: folder.stories?.length ?? 0 },
  };
  if (errors.length) return empty;

  // Zmiany zbierane w grupach, żeby zapis szedł w kolejności zależności.
  const hardDeletes: ChangeInput[] = [];
  const softDeletes: ChangeInput[] = [];
  const creates = new Map<EntityType, ChangeInput[]>();
  const updates = new Map<EntityType, Map<string, Fields>>();
  const update = (entity: EntityType, id: string, d: Fields) => {
    const m = updates.get(entity) ?? new Map<string, Fields>();
    m.set(id, { ...m.get(id), ...d });
    updates.set(entity, m);
    const row = site[entity].get(id);
    if (row) Object.assign(row.d, d);
  };
  const removed = new Set<string>();
  const remove = (entity: EntityType, id: string) => {
    if (removed.has(id)) return;
    removed.add(id);
    (entityDef(entity).soft ? softDeletes : hardDeletes).push({ op: "delete", entity, id });
    updates.get(entity)?.delete(id);
    site[entity].get(id)!.deleted = true;
    count(entity, "usuniete");
  };
  /** Kolejny wolny identyfikator — zawsze ten sam przy sprawdzeniu i przy zapisie. */
  const freeId = (entity: EntityType, id: string): string => {
    let next = id;
    for (let n = 1; site[entity].has(next); n++) next = stableId(`${entity}:${id}:${n}`);
    return next;
  };
  const live = (entity: EntityType, id: string | undefined) => {
    const r = id ? site[entity].get(id) : undefined;
    return r && !r.deleted ? r : undefined;
  };

  const baseIds = new Map<string, { entity: EntityType; key: string }>();
  for (const [entity, rows] of Object.entries(base) as [EntityType, Record<string, BaseRow>][]) {
    for (const [key, r] of Object.entries(rows)) baseIds.set(r.id, { entity, key });
  }

  const placeNames = new Map<string, string>();
  const { eventName, nameOf, show, showBoth } = describer(site, new Map(folder.pkg.persons.map((p) => [p.id!, p as unknown as Fields])), placeNames);

  // ───────────── wycofane _UID: dopiski ze strony przechodzą na następcę ─────────────
  const retiredIds = new Set<string>();
  const toRetire: { entity: EntityType; id: string; key: string; what: string }[] = [];
  const profileMoves = new Map<string, Fields>();
  const idByKey = new Map<string, string>();
  const eventKey = new Map<string, string>();
  /** Przenosi wiersze dodane na stronie (spoza folderu) ze starego obiektu na nowy. */
  const retarget = (target: EntityType, from: string, to: string, what: string) => {
    for (const [entity, refs] of Object.entries(REFS) as [EntityType, Record<string, EntityType>][]) {
      const keys = Object.entries(refs).filter(([, t]) => t === target).map(([k]) => k);
      if (!keys.length) continue;
      for (const row of [...site[entity].values()]) {
        if (row.deleted || baseIds.has(row.id)) continue;
        const hit = keys.filter((k) => row.d[k] === from);
        if (!hit.length) continue;
        const moved = { ...row.d, ...Object.fromEntries(hit.map((k) => [k, to])) };
        const pair = PAIRS[entity] ?? (entity === "union" ? (["partnerAId", "partnerBId"] as [string, string]) : null);
        const all = [...site[entity].values()].filter((x) => !x.deleted && x.id !== row.id);
        const clash =
          (pair && moved[pair[0]] === moved[pair[1]]) ||
          (pair && all.some((x) => pick(x.d, pair) === pick(moved, pair))) ||
          (entity === "event" && SINGLE_EVENTS.has(row.d.type as string) && (all.some((x) => x.d.personId === to && x.d.type === row.d.type) || folderHasEvent(to, row.d.type as string)));
        if (clash) {
          if (entity === "event" || entity === "union") warnings.push(`${what}: „${nameOf(entity, "", row.d)}” dodane na stronie nie zostało przeniesione, bo następca ma już taki wpis.`);
          remove(entity, row.id);
        } else update(entity, row.id, Object.fromEntries(hit.map((k) => [k, to])));
      }
    }
  };
  const folderHasEvent = (personId: string, type: string) => !!folder.pkg.persons.find((p) => p.id === personId)?.events?.some((e) => e.type === type);
  const inFolder = new Set([...folder.pkg.persons.map((p) => p.id!), ...folder.pkg.unions.map((u) => u.id!)]);
  let retiredCount = 0;
  const changedGroups = (entity: EntityType, b: BaseRow, cur: SiteRow) =>
    fieldGroups(b.d).filter((g) => !QUIET.has(g.name) && g.name !== "sha" && pick(cur.d, g.keys) !== pick(b.d, g.keys));
  /** Co rodzina dołączyła na stronie do obiektu: wiersze spoza folderu i pliki przypięte do zdarzenia. */
  const attached = (target: EntityType, id: string): string[] =>
    (Object.entries(REFS) as [EntityType, Record<string, EntityType>][]).flatMap(([entity, refs]) => {
      const keys = Object.entries(refs).filter(([, t]) => t === target).map(([k]) => k);
      return [...site[entity].values()]
        .filter((r) => !r.deleted && (!baseIds.has(r.id) || entity === "media") && keys.some((k) => r.d[k] === id))
        .map((r) => (entity === "media" ? `plik „${show("caption", r.d)}”` : nameOf(entity, baseIds.get(r.id)?.key ?? "", r.d)));
    });
  const ownedBy = (row: BaseRow, key: string): boolean =>
    !!row.own?.some((o) => o === `person:${key}` || o === `union:${key}` || (o.startsWith("event:") && !!base.event?.[o.slice(6)]?.own?.some((x) => x === `person:${key}` || x === `union:${key}`)));
  /** Praca rodziny, która zniknęłaby razem z wycofanym obiektem (przy następcy dopiski przechodzą na niego — poza zmienionymi polami). */
  const lostWith = (entity: EntityType, key: string, id: string, hasHeir: boolean): string[] => {
    const lost: string[] = [];
    for (const [e, rows] of Object.entries(base) as [EntityType, Record<string, BaseRow>][]) {
      for (const [k, b] of Object.entries(rows)) {
        if (!ownedBy(b, key)) continue;
        const cur = live(e, b.id);
        if (!cur) continue;
        for (const g of changedGroups(e, b, cur)) lost.push(`${nameOf(e, k, cur.d)}: ${FIELD_LABEL[g.name] ?? g.name} „${show(g.name, cur.d)}”`);
        if (e === "mediaTag" && cur.d.face && !hasHeir) lost.push(`${nameOf(e, k, cur.d)}: ramka twarzy`);
        if (e === "event") lost.push(...attached("event", cur.id).map((x) => `${nameOf(e, k, cur.d)}: ${x}`));
      }
    }
    if (!hasHeir) lost.push(...attached(entity, id));
    return lost;
  };
  /** Ramki twarzy narysowane przy wycofanej osobie — dla następcy. */
  const faces: { mediaId: string; to: string; face: unknown }[] = [];
  const replacedFiles = new Map<string, string>();
  for (const [from, to] of folder.retired) {
    const personRow = live("person", base.person?.[from]?.id ?? from);
    const unionRow = live("union", base.union?.[from]?.id ?? from);
    if (to && !inFolder.has(to)) errors.push(`wycofane.csv: następcy ${to} nie ma w rodzina.ged ani dalej w wycofane.csv.`);
    const row = personRow ?? unionRow;
    if (!row) continue;
    const entity: EntityType = personRow ? "person" : "union";
    const what = `Wycofano: ${nameOf(entity, from, row.d)}`;
    const old = base[entity]?.[from];
    const target = to ? (base[entity]?.[to]?.id ?? to) : null;
    const heirGone = !!target && !live(entity, target) && site[entity].has(target);
    const mine = old
      ? fieldGroups(old.d)
          .filter((g) => pick(row.d, g.keys) !== pick(old.d, g.keys) && pick(row.d, g.keys) !== pick({}, g.keys))
          .map((g) => `${FIELD_LABEL[g.name] ?? g.name} „${show(g.name, row.d)}”`)
      : [];
    const lost = [...mine, ...lostWith(entity, from, row.id, !!to && !heirGone)];
    if (heirGone || (!to && lost.length)) {
      // Nie ma na kogo przenieść pracy rodziny — decyduje właściciel. „strona” = ta osoba (rodzina) zostaje.
      const drop = decide(["wycofane", entity, from, String(heirGone), ...lost], {
        what,
        field: heirGone ? "następcę usunięto na stronie" : "dopiski rodziny, które znikną razem z nią",
        site: lost.join("; ") || nameOf(entity, from, row.d),
        folder: "(usunięcie)",
      });
      if (drop !== true) continue;
    } else if (lost.length) {
      warnings.push(`${what}. Rodzina zmieniła tam na stronie: ${lost.join("; ")} — to ZNIKNIE razem z wycofanym wpisem. Sprawdź, czy przepisać to do folderu.`);
    }
    retiredIds.add(from);
    retiredCount++;
    if (target && !heirGone) {
      if (entity === "person") {
        for (const t of site.mediaTag.values()) if (!t.deleted && t.d.personId === row.id && t.d.face) faces.push({ mediaId: t.d.mediaId as string, to: target, face: t.d.face });
      }
      retarget(entity, row.id, target, what);
      const photo = row.d.profileMediaId;
      if (entity === "person" && photo && !live("person", target)?.d.profileMediaId) profileMoves.set(target, { profileMediaId: photo, profileCrop: row.d.profileCrop ?? null });
    }
    toRetire.push({ entity, id: row.id, key: from, what });
  }
  if (errors.length) return { ...empty, retired: retiredCount };

  // ───────────── porównanie jednego obiektu ─────────────
  const wanted = new Map<EntityType, Set<string>>();
  /** Obiekty z folderu, które ktoś usunął na stronie — ich części zostawiamy w spokoju. */
  const dead = new Set<string>();
  /** Zwraca identyfikator obiektu na stronie albo null, gdy usunięto go na stronie (wtedy pomijamy też zależne). */
  const put = (entity: EntityType, key: string, raw: Fields, opts: { own?: string[]; siteId?: string; id?: string } = {}): string | null => {
    const set = wanted.get(entity) ?? new Set<string>();
    if (set.has(key)) return idByKey.get(`${entity}:${key}`) ?? null;
    set.add(key);
    wanted.set(entity, set);
    const parsed = entityDef(entity).schema.safeParse(entity === "media" ? { ...raw, mimeType: "image/webp", storagePath: `m/${stableId("x")}/plik.webp` } : raw);
    if (!parsed.success) {
      errors.push(`${nameOf(entity, key, raw)}: ${parsed.error.issues[0]?.message ?? "nieprawidłowe dane"}`);
      return null;
    }
    const d: Fields = Object.fromEntries(Object.keys(raw).map((k) => [k, (parsed.data as Fields)[k] ?? null]));
    const b = base[entity]?.[key];
    const keep = (id: string, data: Fields) => {
      (next[entity] ??= {})[key] = { id, d: data, ...(opts.own ? { own: opts.own } : {}) };
      idByKey.set(`${entity}:${key}`, id);
      return id;
    };
    const cur = b ? live(entity, b.id) : live(entity, opts.siteId);
    if (b && !cur) {
      // Usunięte na stronie: nie wraca, ale mówimy o tym, gdy folder ma nowszą wersję.
      keep(b.id, d);
      dead.add(b.id);
      if (canon(b.d) !== canon(d) && ["person", "union", "media", "curiosity", "story"].includes(entity)) {
        warnings.push(`${nameOf(entity, key, d)}: usunięte na stronie, więc nowsza wersja z folderu nie została wysłana.`);
      }
      return null;
    }
    if (!cur) {
      let id = opts.id ?? stableId(`${entity}:${key}`);
      if (site[entity].has(id)) id = freeId(entity, id); // ten identyfikator leży w koszu
      creates.set(entity, [...(creates.get(entity) ?? []), { op: "create", entity, id, data: d }]);
      site[entity].set(id, { id, d: { ...d }, deleted: false });
      count(entity, "nowe");
      if (entity === "person") touched.add(id);
      return keep(id, d);
    }
    const change: Fields = {};
    for (const g of fieldGroups(d)) {
      const D = pick(d, g.keys);
      const C = pick(cur.d, g.keys);
      if (D === C || (b && D === pick(b.d, g.keys))) continue;
      const free = b ? C === pick(b.d, g.keys) : isEmpty(cur.d, g.keys);
      let take = free;
      if (!free) {
        if (!b && isEmpty(d, g.keys)) continue;
        if (QUIET.has(g.name)) continue;
        const [onSite, inFile] = showBoth(g.name, cur.d, d);
        take = decide([entity, key, g.name, D, C], { what: nameOf(entity, key, cur.d), field: FIELD_LABEL[g.name] ?? g.name, site: onSite, folder: inFile }) === true;
      }
      if (take) for (const k of g.keys) change[k] = d[k] ?? null;
    }
    if (Object.keys(change).length) {
      update(entity, cur.id, change);
      count(entity, "zmienione");
      if (entity === "person") touched.add(cur.id);
    }
    return keep(cur.id, d);
  };

  // ───────────── folder → obiekty ─────────────
  const { pkg } = folder;
  const placeByName = new Map<string, string>();
  for (const r of site.place.values()) if (!r.deleted) placeByName.set(`${normalizeSearch(r.d.name as string)}|${normalizeSearch(r.d.details as string)}`, r.id);
  const placeId = new Map<string, string | null>();
  for (const pl of pkg.places) {
    const id = put(
      "place",
      pl.key!,
      { name: pl.name, kind: pl.kind ?? "miejscowosc", details: pl.details ?? null, lat: pl.lat ?? null, lng: pl.lng ?? null },
      { siteId: placeByName.get(`${normalizeSearch(pl.name)}|${normalizeSearch(pl.details)}`) },
    );
    placeId.set(pl.key!, id);
    if (id) placeNames.set(id, pl.name);
  }

  const personId = new Map<string, string | null>();
  for (const p of pkg.persons) {
    const id = put(
      "person",
      p.id!,
      {
        givenNames: p.givenNames ?? [],
        surname: p.surname ?? null,
        birthSurname: p.birthSurname && p.birthSurname !== p.surname ? p.birthSurname : null,
        otherSurnames: p.otherSurnames ?? [],
        nickname: p.nickname ?? null,
        sex: p.sex ?? "N",
        livingOverride: p.living ?? null,
        occupation: p.occupation ?? null,
        bio: p.bio ?? null,
      },
      { id: p.id!, siteId: p.id! },
    );
    personId.set(p.id!, id);
  }

  // Zdarzenia nie mają w GED stałych numerów — rozpoznajemy je po właścicielu, rodzaju i treści.
  const eventRef = new Map<string, string | null>();
  const baseEvents = new Map<string, { key: string; row: BaseRow }[]>();
  for (const [key, row] of Object.entries(base.event ?? {})) {
    const o = row.own?.[0] ?? "";
    baseEvents.set(o, [...(baseEvents.get(o) ?? []), { key, row }]);
  }
  const siteEvents = new Map<string, SiteRow[]>();
  for (const r of site.event.values()) {
    if (r.deleted || baseIds.has(r.id)) continue;
    const o = (r.d.personId ?? r.d.unionId) as string;
    siteEvents.set(o, [...(siteEvents.get(o) ?? []), r]);
  }
  const putEvents = (owner: "person" | "union", ownerKey: string, ownerId: string, list: ImportEvent[]) => {
    const own = [`${owner}:${ownerKey}`];
    const items: { e: ImportEvent; d: Fields; key?: string; siteId?: string }[] = [];
    const single = new Map<string, ImportEvent>();
    for (const e of list) {
      if (SINGLE_EVENTS.has(e.type)) {
        if (single.has(e.type)) {
          warnings.push(`${eventName({ type: e.type, [`${owner}Id`]: ownerId })}: w pliku jest drugi raz${e.date ? ` (${e.date})` : ""} — pokazujemy tylko pierwszy zapis.`);
          eventRef.set(e.key!, null);
          continue;
        }
        single.set(e.type, e);
      }
      let date: FuzzyDate | null = null;
      try {
        date = parseImportDate(e.date);
      } catch (err) {
        errors.push(`${eventName({ type: e.type, [`${owner}Id`]: ownerId })}: ${(err as Error).message}`);
      }
      items.push({
        e,
        d: {
          personId: owner === "person" ? ownerId : null,
          unionId: owner === "union" ? ownerId : null,
          type: e.type,
          customLabel: e.customLabel ?? null,
          ...dateFields(date),
          placeId: e.place ? (placeId.get(e.place) ?? null) : null,
          description: e.description ?? null,
          cemeterySection: e.cemeterySection ?? null,
          graveRow: e.graveRow ?? null,
          graveNumber: e.graveNumber ?? null,
          graveLat: e.graveLat ?? null,
          graveLng: e.graveLng ?? null,
        },
      });
    }
    const left = [...(baseEvents.get(own[0]!) ?? [])];
    const match = (same: (a: Fields, b: Fields) => boolean) => {
      for (const it of items) {
        if (it.key) continue;
        const i = left.findIndex((x) => same(it.d, x.row.d));
        if (i >= 0) it.key = left.splice(i, 1)[0]!.key;
      }
    };
    const type = (a: Fields, b: Fields) => a.type === b.type;
    const label = (a: Fields, b: Fields) => type(a, b) && normalizeSearch(a.customLabel as string) === normalizeSearch(b.customLabel as string);
    const date = (a: Fields, b: Fields) => label(a, b) && pick(a, DATE_KEYS) === pick(b, DATE_KEYS);
    match((a, b) => canon(a) === canon(b));
    match((a, b) => date(a, b) && canon(a.placeId) === canon(b.placeId));
    match(date);
    match((a, b) => label(a, b) && canon(a.description) === canon(b.description) && !!a.description);
    // Niżej już tylko, gdy nie ma wątpliwości: po obu stronach dokładnie jedno pasujące zdarzenie. Inaczej poprawiony
    // „pobyt w Kościanie” przejąłby wpis (i dopisek rodziny) usuniętego „pobytu w Poznaniu”.
    const matchOnly = (same: (a: Fields, b: Fields) => boolean) => {
      for (const it of items) {
        if (it.key) continue;
        const hits = left.filter((x) => same(it.d, x.row.d));
        if (hits.length !== 1 || items.filter((o) => !o.key && same(o.d, hits[0]!.row.d)).length !== 1) continue;
        it.key = hits[0]!.key;
        left.splice(left.indexOf(hits[0]!), 1);
      }
    };
    matchOnly((a, b) => label(a, b) && !!a.placeId && canon(a.placeId) === canon(b.placeId));
    matchOnly(label);
    match((a, b) => type(a, b) && SINGLE_EVENTS.has(a.type as string));
    // Zdarzenie dopisane wcześniej na stronie (albo dawnym importem) — nie dublujemy.
    const extra = [...(siteEvents.get(ownerId) ?? [])];
    for (const it of items) {
      if (it.key) continue;
      const i = extra.findIndex((r) => (SINGLE_EVENTS.has(it.d.type as string) ? type(it.d, r.d) : date(it.d, r.d)));
      if (i >= 0) it.siteId = extra.splice(i, 1)[0]!.id;
    }
    const used = new Set([...(baseEvents.get(own[0]!) ?? []).map((x) => x.key)]);
    for (const it of items) {
      if (!it.key) {
        let n = 1;
        while (used.has(`${ownerKey}|${it.d.type}|${n}`)) n++;
        it.key = `${ownerKey}|${it.d.type}|${n}`;
        used.add(it.key);
      }
      eventRef.set(it.e.key!, put("event", it.key, it.d, { own, siteId: it.siteId }));
      eventKey.set(it.e.key!, it.key);
    }
  };
  for (const p of pkg.persons) {
    const id = personId.get(p.id!);
    if (id) putEvents("person", p.id!, id, p.events ?? []);
  }

  const pairIds = new Map<EntityType, Map<string, string>>();
  for (const [entity, pair] of Object.entries(PAIRS) as [EntityType, [string, string]][]) {
    const m = new Map<string, string>();
    for (const r of site[entity].values()) if (!r.deleted && !baseIds.has(r.id)) m.set(`${r.d[pair[0]]}|${r.d[pair[1]]}`, r.id);
    pairIds.set(entity, m);
  }
  const pairSite = (entity: EntityType, a: string, b: string) => pairIds.get(entity)?.get(`${a}|${b}`);

  const unionId = new Map<string, string | null>();
  for (const u of pkg.unions) {
    const a = u.a ? personId.get(u.a) : null;
    const b = u.b ? personId.get(u.b) : null;
    if (!a && !b) {
      if (!u.a && !u.b) warnings.push(`Rodzina ${u.id} nie ma żadnego z rodziców — pominięto.`);
      unionId.set(u.id!, null);
      if (base.union?.[u.id!]) (wanted.get("union") ?? wanted.set("union", new Set()).get("union")!).add(u.id!);
      continue;
    }
    const id = put(
      "union",
      u.id!,
      { partnerAId: a ?? null, partnerBId: b ?? null, type: u.type ?? "malzenstwo", orderA: u.orderA ?? 1, orderB: u.orderB ?? 1, endReason: u.end ?? null, notes: u.notes ?? null },
      { id: u.id!, siteId: u.id! },
    );
    unionId.set(u.id!, id);
    if (!id) continue;
    putEvents("union", u.id!, id, u.events ?? []);
    for (const c of u.children ?? []) {
      const cid = personId.get(c.child);
      if (!cid) continue;
      put(
        "unionChild",
        `${u.id}|${c.child}`,
        { unionId: id, childId: cid, relation: c.relation ?? "biologiczne", birthOrder: c.birthOrder ?? null, isPrimary: c.primary ?? true },
        { own: [`union:${u.id}`, `person:${c.child}`], siteId: pairSite("unionChild", id, cid) },
      );
    }
  }
  for (const gd of pkg.guardianships) {
    const c = personId.get(gd.child);
    const o = personId.get(gd.guardian);
    if (c && o) put("guardianship", `${gd.child}|${gd.guardian}`, { childId: c, guardianId: o, note: gd.note ?? null }, { own: [`person:${gd.child}`, `person:${gd.guardian}`], siteId: pairSite("guardianship", c, o) });
  }

  const linkByUrl = new Map<string, string>();
  for (const r of site.link.values()) if (!r.deleted) linkByUrl.set(r.d.url as string, r.id);
  const linkId = new Map<string, string | null>();
  for (const l of pkg.links) {
    const id = put("link", l.url, { url: l.url, title: l.title ?? null, kind: l.kind ?? "inne", note: l.note ?? null }, { siteId: linkByUrl.get(l.url) });
    linkId.set(l.key!, id);
    if (!id) continue;
    for (const p of l.persons ?? []) {
      const pid = personId.get(p);
      if (pid) put("linkPerson", `${l.url}|${p}`, { linkId: id, personId: pid }, { own: [`person:${p}`], siteId: pairSite("linkPerson", id, pid) });
    }
  }
  const siteCitations = new Map<string, string>();
  const citePair = (d: Fields) => canon([d.eventId, d.personId, d.unionId, d.linkId, d.page, d.reference].map((x) => x ?? null));
  for (const r of site.citation.values()) if (!r.deleted && !baseIds.has(r.id)) siteCitations.set(citePair(r.d), r.id);
  for (const c of pkg.citations) {
    const subject = c.event ? eventRef.get(c.event) : c.person ? personId.get(c.person) : unionId.get(c.union!);
    const link = linkId.get(c.link!);
    if (!subject || !link) continue;
    const ownerOfEvent = c.event ? `event:${eventKey.get(c.event)}` : c.person ? `person:${c.person}` : `union:${c.union}`;
    const d = { eventId: c.event ? subject : null, personId: c.person ? subject : null, unionId: c.union ? subject : null, linkId: link, page: c.page ?? null, reference: c.reference ?? null, note: c.note ?? null };
    put("citation", `${ownerOfEvent}|${pkg.links.find((l) => l.key === c.link)!.url}|${c.page ?? ""}|${c.reference ?? ""}`, d, { own: [ownerOfEvent], siteId: siteCitations.get(citePair(d)) });
  }

  // ───────────── pliki ─────────────
  // Bez fragmenty.csv folder nic o fragmentach nie mówi: zostają te z poprzedniego wysłania (przy podmienionym pliku przechodzą na nowy).
  const knownRegions = Object.values(base.mediaRegion ?? {}).map((r): FolderRegion => ({ path: r.own![0]!.slice("media:".length), label: r.d.label as string, rect: r.d.rect as Rect, position: r.d.position as number }));
  if (!folder.regions && knownRegions.length) warnings.push("Nie ma już pliku fragmenty.csv — wysłane wcześniej fragmenty skanów zostają na stronie bez zmian.");
  const regionsOf = new Map<string, FolderRegion[]>();
  for (const r of folder.regions ?? knownRegions) regionsOf.set(r.path, [...(regionsOf.get(r.path) ?? []), r]);
  const mediaIds = new Map<string, string>();
  for (const f of folder.files) {
    const id = fileId(f.path, f.sha);
    const old = base.media?.[f.path];
    // Bez wiersza w tresci.csv folder nic nie mówi o treści: porównujemy z tym, co było przy poprzednim wysłaniu.
    const text = f.text ?? { transcription: old?.d.transcription ?? null, translation: old?.d.translation ?? null };
    if (!f.text && (text.transcription || text.translation) && live("media", old?.id)) warnings.push(`Plik ${f.path}: nie ma go już w tresci.csv — przepisana treść zostaje na stronie (żeby ją usunąć, zostaw wiersz z pustymi polami).`);
    const d: Fields = { kind: f.kind, caption: f.caption, ...dateFields(f.date), source: f.source, sourceUrl: f.url, ...text };
    let mediaId: string | null;
    if (old && old.d.sha !== f.sha && live("media", old.id)) {
      // Podmieniony plik: nowy obiekt, a to, co dodała rodzina (opis, twarze, dowody, zdjęcie profilowe), przechodzi na niego.
      const cur = live("media", old.id)!;
      const merged: Fields = { ...d };
      for (const g of fieldGroups(d)) if (pick(cur.d, g.keys) !== pick(old.d, g.keys)) for (const k of g.keys) merged[k] = cur.d[k] ?? null;
      for (const k of ["placeId", "eventId"]) if (cur.d[k]) merged[k] = cur.d[k];
      const fresh = site.media.has(id) ? freeId("media", id) : id;
      creates.set("media", [...(creates.get("media") ?? []), { op: "create", entity: "media", id: fresh, data: merged }]);
      site.media.set(fresh, { id: fresh, d: merged, deleted: false });
      retarget("media", old.id, fresh, `Podmieniono ${f.path}`);
      for (const p of site.person.values()) if (!p.deleted && p.d.profileMediaId === old.id) update("person", p.id, { profileMediaId: fresh });
      remove("media", old.id);
      replacedFiles.set(old.id, fresh);
      tally.media!.usuniete--;
      count("media", "zmienione");
      newFiles.push({ id: fresh, path: f.path });
      (next.media ??= {})[f.path] = { id: fresh, d: { ...d, sha: f.sha } };
      (wanted.get("media") ?? wanted.set("media", new Set()).get("media")!).add(f.path);
      mediaId = fresh;
    } else {
      const known = site.media.size;
      mediaId = put("media", f.path, d, { id, siteId: id });
      if (site.media.size > known && mediaId) newFiles.push({ id: mediaId, path: f.path });
      const row = next.media?.[f.path];
      if (row) row.d = { ...row.d, sha: f.sha };
    }
    if (!mediaId) continue;
    mediaIds.set(f.path, mediaId);
    for (const r of regionsOf.get(f.path) ?? []) {
      put("mediaRegion", `${f.path}|${r.label}`, { mediaId, label: r.label, rect: r.rect, position: r.position }, { own: [`media:${f.path}`], siteId: pairSite("mediaRegion", mediaId, r.label) });
    }
    for (const p of f.persons) {
      const pid = personId.get(p);
      if (pid) put("mediaTag", `${f.path}|${p}`, { mediaId, personId: pid }, { own: [`media:${f.path}`, `person:${p}`], siteId: pairSite("mediaTag", mediaId, pid) });
    }
  }

  // ───────────── ciekawostki ─────────────
  const curiosityByNumber = new Map([...site.curiosity.values()].filter((r) => !r.deleted).map((r) => [r.d.number as string, r.id]));
  for (const c of folder.curiosities) {
    // Bez kolumny „ciekawość” folder nic nie mówi o ocenie: zostaje ta z poprzedniego wysłania.
    const interest = c.interest === undefined ? ((base.curiosity?.[c.number]?.d.interest as number | undefined) ?? null) : c.interest;
    const id = put("curiosity", c.number, { number: c.number, body: c.body, source: c.source, certainty: c.certainty, interest }, { siteId: curiosityByNumber.get(c.number) });
    if (!id) continue;
    for (const p of c.persons) {
      const pid = personId.get(p);
      if (pid) put("curiosityPerson", `${c.number}|${p}`, { curiosityId: id, personId: pid }, { own: [`curiosity:${c.number}`, `person:${p}`], siteId: pairSite("curiosityPerson", id, pid) });
    }
  }

  // ───────────── opowieści i rozdziały ─────────────
  if (!folder.stories && Object.keys(base.story ?? {}).length) warnings.push("Nie ma już pliku opowiesci.csv — wysłane wcześniej opowieści i rozdziały zostają na stronie bez zmian.");
  const storyByNumber = new Map([...site.story.values()].filter((r) => !r.deleted).map((r) => [r.d.number as string, r.id]));
  for (const s of folder.stories ?? []) {
    const id = put(
      "story",
      s.number,
      { number: s.number, kind: s.kind, title: s.title, ...dateFields(s.date), body: s.body, source: s.source, certainty: s.certainty },
      { siteId: storyByNumber.get(s.number) },
    );
    if (!id) continue;
    for (const p of s.persons) {
      const pid = personId.get(p);
      if (pid) put("storyPerson", `${s.number}|${p}`, { storyId: id, personId: pid }, { own: [`story:${s.number}`, `person:${p}`], siteId: pairSite("storyPerson", id, pid) });
    }
    s.files.forEach((path, position) => {
      const mediaId = mediaIds.get(path);
      if (mediaId) put("storyMedia", `${s.number}|${path}`, { storyId: id, mediaId, position }, { own: [`story:${s.number}`, `media:${path}`], siteId: pairSite("storyMedia", id, mediaId) });
    });
  }
  if (errors.length) return { ...empty, retired: retiredCount };

  // ───────────── czego już nie ma w folderze ─────────────
  const carry = (entity: EntityType, key: string) => ((next[entity] ??= {})[key] = base[entity]![key]!);
  const present = (ref: string) => {
    const i = ref.indexOf(":");
    const entity = ref.slice(0, i) as EntityType;
    const key = ref.slice(i + 1);
    return !!wanted.get(entity)?.has(key) || retiredIds.has(key) || dropped.has(ref);
  };
  const dropped = new Set<string>();
  const wantRemove = new Set(decisions.remove);
  for (const entity of ["media", "curiosity", "story", "person", "union", "event", "unionChild", "guardianship", "linkPerson", "mediaTag", "mediaRegion", "curiosityPerson", "storyPerson", "storyMedia", "citation"] as EntityType[]) {
    for (const [key, row] of Object.entries(base[entity] ?? {})) {
      if (wanted.get(entity)?.has(key) || retiredIds.has(key)) continue;
      const cur = live(entity, row.id);
      const top = !row.own;
      if (!cur) {
        if (top) dropped.add(`${entity}:${key}`);
        continue;
      }
      if (top) {
        const removable = entity === "media" || entity === "curiosity" || entity === "story";
        if (removable && wantRemove.has(key)) {
          remove(entity, cur.id);
          dropped.add(`${entity}:${key}`);
        } else {
          if (entity !== "story" || folder.stories) vanished.push({ what: nameOf(entity, key, cur.d), key, removable });
          carry(entity, key);
        }
        continue;
      }
      // Część obiektu, którego samego nie ma w folderze, zostaje razem z nim.
      if (!row.own!.every(present) || Object.keys(REFS[entity] ?? {}).some((k) => dead.has(row.d[k] as string))) {
        carry(entity, key);
        continue;
      }
      // Części wycofanej osoby lub rodziny znikną razem z nią (niżej); co przy tym ginie, powiedziano wyżej.
      if ([...retiredIds].some((r) => ownedBy(row, r))) continue;
      const changedOnSite = changedGroups(entity, row, cur).length > 0 || (entity === "event" && attached("event", cur.id).length > 0);
      if (changedOnSite) {
        warnings.push(`${nameOf(entity, key, cur.d)}: nie ma tego już w folderze, ale rodzina zmieniła to na stronie albo coś do tego dodała — zostaje.`);
        continue;
      }
      removals.push(nameOf(entity, key, cur.d));
      if (entity === "event") dropped.add(`event:${key}`);
      remove(entity, cur.id);
    }
  }
  for (const key of decisions.remove) if (!base.media?.[key] && !base.curiosity?.[key] && !base.story?.[key]) warnings.push(`Nie ma czego usunąć: „${key}” nie był wysłany z folderu.`);

  // Wycofane osoby i rodziny usuwamy na końcu, gdy nic z folderu już od nich nie zależy.
  for (const r of toRetire) {
    if (r.entity === "person") {
      for (const u of site.union.values()) {
        if (u.deleted || (u.d.partnerAId !== r.id && u.d.partnerBId !== r.id)) continue;
        if ([...site.unionChild.values()].some((c) => !c.deleted && c.d.unionId === u.id)) warnings.push(`${r.what}: ma na stronie związek z dziećmi, który zostaje z nieznanym rodzicem.`);
        else remove("union", u.id);
      }
      for (const entity of ["unionChild", "guardianship", "linkPerson", "citation", "mediaTag", "curiosityPerson", "storyPerson", "event"] as EntityType[]) {
        for (const row of site[entity].values()) if (!row.deleted && Object.entries(REFS[entity]!).some(([k, t]) => t === "person" && row.d[k] === r.id)) remove(entity, row.id);
      }
    } else {
      for (const c of site.unionChild.values()) if (!c.deleted && c.d.unionId === r.id) remove("unionChild", c.id);
      for (const e of site.event.values()) if (!e.deleted && e.d.unionId === r.id) remove("event", e.id);
    }
    if (live(r.entity, r.id)) remove(r.entity, r.id);
  }
  for (const f of faces) {
    const media = replacedFiles.get(f.mediaId) ?? f.mediaId;
    const tag = [...site.mediaTag.values()].find((t) => !t.deleted && t.d.personId === f.to && t.d.mediaId === media);
    if (tag && !tag.d.face) update("mediaTag", tag.id, { face: f.face });
  }
  for (const [id, d] of profileMoves) if (live("person", id)) update("person", id, d);
  if (dead.size) warnings.push(`Pominięto to, co wcześniej usunięto na stronie (obiektów: ${dead.size}).`);

  const updatesOf = (e: EntityType): ChangeInput[] => [...(updates.get(e) ?? [])].filter(([id]) => !removed.has(id) && !created.has(id)).map(([id, data]) => ({ op: "update", entity: e, id, data }));
  // Obiekt utworzony w tej samej paczce, a potem zmieniony (np. zdjęcie profilowe następcy) — jedna operacja.
  const created = new Set([...creates.values()].flat().map((c) => (c as { id: string }).id));
  const createsOf = (e: EntityType): ChangeInput[] => {
    const list = (creates.get(e) ?? []) as Extract<ChangeInput, { op: "create" }>[];
    return list.map((c) => ({ ...c, data: { ...c.data, ...(updates.get(e)?.get(c.id!) ?? {}) } }));
  };
  // Zdjęcie profilowe wskazuje plik, który może powstać w tej samej paczce → osoby zmieniamy po plikach.
  const late: ChangeInput[] = [];
  const changes: ChangeInput[] = [...hardDeletes];
  for (const e of CREATE_ORDER) {
    changes.push(...createsOf(e));
    for (const c of updatesOf(e)) (e === "person" && "profileMediaId" in (c as { data: Fields }).data ? late : changes).push(c);
  }
  changes.push(...late, ...softDeletes);
  return { ...empty, changes, base: next, retired: retiredCount, touched: [...touched] };
}
