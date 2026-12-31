import { randomUUID } from "node:crypto";
import type { ChangeInput } from "@/lib/changes";
import { entityDef, type EntityType } from "@/lib/changes/entities";
import { formatPl, type FuzzyDate } from "@/lib/dates";
import { EVENT_LABEL, PERSON_EVENT_TYPES, UNION_EVENT_TYPES } from "@/lib/labels";
import { displayName, lifeSpan } from "@/lib/persons/format";
import { normalizeSearch } from "@/lib/search/normalize";
import { parseImportDate } from "./dates";
import { citationKey, type ExEvent, type Existing, type ExPerson } from "./existing";
import type { ImportEvent, ImportPackage, ImportPerson } from "./format";
import { matchPersons, type MatchFacts, type MatchStatus } from "./match";

/*
  Plan importu: paczka z pliku + stan drzewa + decyzje z podglądu → lista zmian dla applyChange() (jedna paczka).
  Zasady dopisywania do istniejących osób (nic nie jest nadpisywane bez pytania):
  - puste pola osoby/związku/zdarzenia są uzupełniane z pliku, różne wartości trafiają do listy „różnice” na podglądzie;
  - urodzenie, chrzest, bierzmowanie, śmierć, pochówek — najwyżej jedno: zdarzenie z pliku uzupełnia istniejące;
  - inne zdarzenia — dodawane, chyba że takie samo (typ, nazwa, data) już jest;
  - związek — ten sam (id, ta sama para albo ten sam samotny rodzic z tym samym dzieckiem) albo nowy;
  - dzieci, opieka, linki (po adresie), dowody — dodawane, jeśli jeszcze ich nie ma.
*/

export type Overrides = Record<string, string | null>;

export type PreviewPerson = {
  key: string;
  name: string;
  life: string;
  status: MatchStatus;
  matchId: string | null;
  reason: string;
  candidates: { id: string; name: string; life: string; reason: string }[];
  /** Różnice wobec osoby w drzewie (dane z pliku NIE nadpisują istniejących). */
  differences: string[];
};

export type PlanSummary = {
  personsNew: number;
  personsMatched: number;
  personsUpdated: number;
  unionsNew: number;
  unionsMatched: number;
  children: number;
  eventsNew: number;
  eventsUpdated: number;
  places: number;
  links: number;
  citations: number;
  guardianships: number;
};

export type ImportPlan = {
  changes: ChangeInput[];
  errors: string[];
  notes: string[];
  summary: PlanSummary;
  persons: PreviewPerson[];
  /** Osoby z pliku (nowe i dopasowane) — do ostrzeżeń po imporcie. */
  touched: string[];
};

const SINGLE_EVENTS = new Set(["urodzenie", "chrzest", "bierzmowanie", "smierc", "pochowek"]);
const BIRTH = ["urodzenie", "chrzest"];
const DEATH = ["smierc", "pochowek"];

const same = (a: string | null | undefined, b: string | null | undefined) => normalizeSearch(a) === normalizeSearch(b);
const dateText = (d: FuzzyDate | null) => (d ? formatPl(d) : "");

function firstDate(evs: { type: string; date: FuzzyDate | null }[], types: string[]): FuzzyDate | null {
  for (const t of types) {
    const e = evs.find((x) => x.type === t && x.date);
    if (e) return e.date;
  }
  return null;
}

type PersonEntry = { key: string; p: ImportPerson; implicit: boolean };

export function planImport(pkg: ImportPackage, ex: Existing, overrides: Overrides = {}): ImportPlan {
  const errors: string[] = [];
  const notes: string[] = [];
  const creates = new Map<EntityType, ChangeInput[]>();
  const updates: ChangeInput[] = [];
  const summary: PlanSummary = {
    personsNew: 0,
    personsMatched: 0,
    personsUpdated: 0,
    unionsNew: 0,
    unionsMatched: 0,
    children: 0,
    eventsNew: 0,
    eventsUpdated: 0,
    places: 0,
    links: 0,
    citations: 0,
    guardianships: 0,
  };
  const newId = (wanted?: string | null) => (wanted && !ex.taken.has(wanted) && !usedIds.has(wanted) ? wanted : randomUUID());
  const usedIds = new Set<string>();
  const create = (entity: EntityType, data: Record<string, unknown>, label: string, wantedId?: string | null): string | null => {
    const parsed = entityDef(entity).schema.safeParse(data);
    if (!parsed.success) {
      errors.push(`${label}: ${parsed.error.issues[0]?.message ?? "nieprawidłowe dane"}`);
      return null;
    }
    const id = newId(wantedId);
    usedIds.add(id);
    creates.set(entity, [...(creates.get(entity) ?? []), { op: "create", entity, id, data }]);
    return id;
  };
  const update = (entity: EntityType, id: string, data: Record<string, unknown>) => {
    if (Object.keys(data).length) updates.push({ op: "update", entity, id, data });
  };
  const parseDate = (text: string | null | undefined, label: string): FuzzyDate | null => {
    try {
      return parseImportDate(text);
    } catch (e) {
      errors.push(`${label}: ${(e as Error).message}`);
      return null;
    }
  };

  // ───────────── miejsca ─────────────
  const placeRef = new Map<string, string>();
  const placeByName = new Map<string, string>();
  for (const p of ex.places.values()) placeByName.set(`${normalizeSearch(p.name)}|${normalizeSearch(p.details)}`, p.id);
  pkg.places.forEach((pl, i) => {
    const ref = pl.key ?? pl.id;
    const label = `Miejsce „${pl.name}”`;
    if (!ref) return errors.push(`Miejsce nr ${i + 1} nie ma ani „key”, ani „id”.`);
    if (placeRef.has(ref)) return errors.push(`${label}: klucz „${ref}” powtarza się w pliku.`);
    const existing = (pl.id && ex.places.get(pl.id)) || ex.places.get(placeByName.get(`${normalizeSearch(pl.name)}|${normalizeSearch(pl.details)}`) ?? "");
    let id: string | null;
    if (existing) {
      id = existing.id;
      if (existing.lat == null && pl.lat != null && pl.lng != null) update("place", id, { lat: pl.lat, lng: pl.lng });
    } else {
      id = create(
        "place",
        { name: pl.name, kind: pl.kind ?? "miejscowosc", details: pl.details ?? null, lat: pl.lat ?? null, lng: pl.lng ?? null },
        label,
        pl.id,
      );
      if (id) {
        summary.places++;
        placeByName.set(`${normalizeSearch(pl.name)}|${normalizeSearch(pl.details)}`, id);
      }
    }
    if (id) {
      placeRef.set(ref, id);
      if (pl.id && pl.key) placeRef.set(pl.id, id);
    }
  });
  const resolvePlace = (ref: string | null | undefined, label: string): string | null => {
    if (!ref) return null;
    const id = placeRef.get(ref) ?? (ex.places.has(ref) ? ref : null);
    if (!id) errors.push(`${label}: nieznane miejsce „${ref}” (brak w sekcji „places”).`);
    return id;
  };

  // ───────────── osoby: odwołania i dopasowanie ─────────────
  const entries = new Map<string, PersonEntry>();
  const byRef = new Map<string, string>();
  pkg.persons.forEach((p, i) => {
    const key = p.key ?? p.id;
    if (!key) return errors.push(`Osoba nr ${i + 1} nie ma ani „key”, ani „id”.`);
    if (byRef.has(key)) return errors.push(`Osoba „${key}” powtarza się w pliku.`);
    entries.set(key, { key, p, implicit: false });
    byRef.set(key, key);
    if (p.id && p.key) byRef.set(p.id, key);
  });
  /** Odwołanie do osoby: klucz z pliku albo id osoby z drzewa (wtedy nie trzeba jej wypisywać w „persons”). */
  const personKey = (ref: string | null | undefined, label: string): string | null => {
    if (!ref) return null;
    const k = byRef.get(ref);
    if (k) return k;
    if (ex.persons.has(ref)) {
      entries.set(ref, { key: ref, p: { id: ref }, implicit: true });
      byRef.set(ref, ref);
      return ref;
    }
    errors.push(`${label}: nieznana osoba „${ref}” (brak w sekcji „persons” i w drzewie).`);
    return null;
  };

  // Krewni z pliku (do dopasowania) — przed dopasowaniem trzeba rozwiązać odwołania w związkach.
  const relatives = new Map<string, Set<string>>();
  const relate = (a: string | null, b: string | null) => {
    if (!a || !b || a === b) return;
    relatives.set(a, (relatives.get(a) ?? new Set()).add(b));
    relatives.set(b, (relatives.get(b) ?? new Set()).add(a));
  };
  const unionRefs = pkg.unions.map((u, i) => {
    const label = `Związek ${u.key ?? u.id ?? `nr ${i + 1}`}`;
    const a = personKey(u.a, label);
    const b = personKey(u.b, label);
    const kids = (u.children ?? []).map((c) => ({ c, key: personKey(c.child, label) }));
    relate(a, b);
    for (const k of kids) {
      relate(a, k.key);
      relate(b, k.key);
    }
    return { u, label, a, b, kids };
  });
  const guardRefs = pkg.guardianships.map((g, i) => ({
    g,
    child: personKey(g.child, `Opieka nr ${i + 1}`),
    guardian: personKey(g.guardian, `Opieka nr ${i + 1}`),
  }));

  const evDate = (e: ImportEvent) => {
    try {
      return parseImportDate(e.date);
    } catch {
      return null;
    }
  };
  // Odwołania wprost do id osoby z drzewa nie biorą udziału w dopasowaniu (to po prostu ta osoba).
  const importedFacts: MatchFacts[] = [...entries.values()].filter((e) => !e.implicit).map(({ key, p }) => {
    const evs = (p.events ?? []).map((e) => ({ type: e.type, date: evDate(e) }));
    return {
      key,
      id: p.id ?? null,
      gedcomXref: p.gedcomXref ?? null,
      givenNames: p.givenNames ?? [],
      surnames: [p.surname, p.birthSurname, ...(p.otherSurnames ?? [])].filter((s): s is string => !!s),
      sex: p.sex ?? "N",
      birth: firstDate(evs, BIRTH),
      death: firstDate(evs, DEATH),
      relatives: [...(relatives.get(key) ?? [])],
    };
  });
  const exRelatives = new Map<string, Set<string>>();
  const exRelate = (a: string | null, b: string | null) => {
    if (!a || !b || a === b) return;
    exRelatives.set(a, (exRelatives.get(a) ?? new Set()).add(b));
    exRelatives.set(b, (exRelatives.get(b) ?? new Set()).add(a));
  };
  for (const u of ex.unions.values()) exRelate(u.partnerAId, u.partnerBId);
  for (const c of ex.children) {
    const u = ex.unions.get(c.unionId);
    exRelate(u?.partnerAId ?? null, c.childId);
    exRelate(u?.partnerBId ?? null, c.childId);
  }
  const exFacts = (p: ExPerson): MatchFacts => ({
    key: p.id,
    gedcomXref: p.gedcomXref,
    givenNames: p.givenNames,
    surnames: [p.surname, p.birthSurname, ...p.otherSurnames].filter((s): s is string => !!s),
    sex: p.sex,
    birth: firstDate(p.events, BIRTH),
    death: firstDate(p.events, DEATH),
    relatives: [...(exRelatives.get(p.id) ?? [])],
  });
  const existingFacts = [...ex.persons.values()].map(exFacts);
  const { matches, errors: matchErrors } = matchPersons(importedFacts, existingFacts, overrides);
  errors.push(...matchErrors);

  // ───────────── osoby: zapis ─────────────
  const personId = new Map<string, string>();
  const preview: PreviewPerson[] = [];
  const exPersonView = (id: string) => {
    const p = ex.persons.get(id)!;
    return {
      name: displayName(p),
      life: lifeSpan({ birth: firstDate(p.events, BIRTH), death: firstDate(p.events, DEATH), hasDeath: p.events.some((e) => DEATH.includes(e.type)) }),
    };
  };
  for (const { key, p, implicit } of entries.values()) {
    if (implicit) {
      personId.set(key, key);
      continue;
    }
    const m = matches.get(key)!;
    const label = `Osoba „${displayName({ givenNames: p.givenNames ?? [], surname: p.surname ?? null, birthSurname: p.birthSurname ?? null })}” (${key})`;
    const differences: string[] = [];
    const profile = p.profileMedia && ex.media.has(p.profileMedia) ? p.profileMedia : null;
    if (m.id) {
      const cur = ex.persons.get(m.id)!;
      personId.set(key, m.id);
      summary.personsMatched++;
      const upd: Record<string, unknown> = {};
      const fill = (field: keyof ExPerson & string, value: unknown, labelPl: string) => {
        if (value == null || value === "" || (Array.isArray(value) && value.length === 0)) return;
        const current = cur[field];
        const empty = current == null || current === "" || (Array.isArray(current) && current.length === 0) || (field === "sex" && current === "N");
        if (empty) upd[field] = value;
        else if (Array.isArray(value) ? !same((current as string[]).join(" "), value.join(" ")) : !same(String(current), String(value))) {
          const show = (v: unknown) => {
            const t = Array.isArray(v) ? v.join(" ") : String(v);
            return t.length > 60 ? `${t.slice(0, 57)}…` : t;
          };
          differences.push(`${labelPl}: w drzewie „${show(current)}”, w pliku „${show(value)}”`);
        }
      };
      fill("givenNames", p.givenNames, "Imiona");
      fill("surname", p.surname, "Nazwisko");
      if (p.birthSurname && !same(p.birthSurname, cur.surname)) fill("birthSurname", p.birthSurname, "Nazwisko rodowe");
      fill("nickname", p.nickname, "Przydomek");
      fill("sex", p.sex === "N" ? null : p.sex, "Płeć");
      fill("occupation", p.occupation, "Zawód");
      fill("bio", p.bio, "Notatka");
      if (p.living != null && cur.livingOverride == null) upd.livingOverride = p.living;
      if (p.gedcomXref && !cur.gedcomXref) upd.gedcomXref = p.gedcomXref;
      if (profile && !cur.profileMediaId) Object.assign(upd, { profileMediaId: profile, profileCrop: p.profileCrop ?? null });
      const known = new Set([cur.surname, cur.birthSurname, ...cur.otherSurnames, upd.surname as string, upd.birthSurname as string].filter(Boolean).map((s) => normalizeSearch(s)));
      const extra = [...(p.otherSurnames ?? []), ...(p.surname && cur.surname && !same(p.surname, cur.surname) ? [p.surname] : [])].filter(
        (s) => !known.has(normalizeSearch(s)),
      );
      if (extra.length) upd.otherSurnames = [...cur.otherSurnames, ...new Set(extra)].slice(0, 10);
      if (Object.keys(upd).length) {
        update("person", m.id, upd);
        summary.personsUpdated++;
      }
    } else {
      if (implicit) continue;
      const id = create(
        "person",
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
          gedcomXref: p.gedcomXref ?? null,
          profileMediaId: profile,
          profileCrop: profile ? (p.profileCrop ?? null) : null,
        },
        label,
        p.id,
      );
      if (id) {
        personId.set(key, id);
        summary.personsNew++;
      }
    }
    if (implicit) continue;
    const evs = (p.events ?? []).map((e) => ({ type: e.type, date: evDate(e) }));
    preview.push({
      key,
      name: displayName({ givenNames: p.givenNames ?? [], surname: p.surname ?? null, birthSurname: p.birthSurname ?? null }),
      life: lifeSpan({ birth: firstDate(evs, BIRTH), death: firstDate(evs, DEATH), hasDeath: evs.some((e) => DEATH.includes(e.type)) }),
      status: m.status,
      matchId: m.id,
      reason: m.reason,
      candidates: m.candidates.filter((c) => ex.persons.has(c.id)).map((c) => ({ id: c.id, ...exPersonView(c.id), reason: c.reason })),
      differences,
    });
  }

  // ───────────── zdarzenia ─────────────
  const eventRef = new Map<string, string>();
  const plannedEvents = new Map<string, { type: string; label: string | null; date: string | null }[]>();
  const planEvents = (owner: "person" | "union", ownerId: string, existing: ExEvent[], list: ImportEvent[], ownerLabel: string, previewDiffs?: string[]) => {
    const allowed = (owner === "person" ? PERSON_EVENT_TYPES : UNION_EVENT_TYPES) as readonly string[];
    list.forEach((e, i) => {
      const label = `${ownerLabel}, zdarzenie ${i + 1} („${e.type}”)`;
      if (!allowed.includes(e.type)) {
        errors.push(`${label}: nieznany rodzaj zdarzenia${owner === "union" ? " związku" : " osoby"}.`);
        return;
      }
      const refs = [e.key, e.id].filter((r): r is string => !!r);
      for (const r of refs) if (eventRef.has(r)) errors.push(`${label}: klucz zdarzenia „${r}” powtarza się w pliku.`);
      if (e.id && ex.events.has(e.id)) {
        for (const r of refs) eventRef.set(r, e.id);
        return;
      }
      const date = parseDate(e.date, label);
      const placeId = resolvePlace(e.place, label);
      const dText = dateText(date);
      const found = existing.find((x) =>
        SINGLE_EVENTS.has(e.type) ? x.type === e.type : x.type === e.type && same(x.customLabel, e.customLabel) && dateText(x.date) === dText,
      );
      const planned = plannedEvents.get(ownerId) ?? [];
      if (!found && planned.some((x) => x.type === e.type && (SINGLE_EVENTS.has(e.type) || (same(x.label, e.customLabel) && x.date === dText)))) {
        // To samo zdarzenie dwa razy w pliku (np. dwie daty urodzenia) — zostaje pierwsze.
        if (SINGLE_EVENTS.has(e.type)) previewDiffs?.push(`W pliku jest drugie zdarzenie „${EVENT_LABEL[e.type]}”${dText ? ` (${dText})` : ""} — pominięto.`);
        return;
      }
      if (found) {
        for (const r of refs) eventRef.set(r, found.id);
        const upd: Record<string, unknown> = {};
        if (!found.date && date) {
          Object.assign(upd, {
            dateQualifier: date.qualifier,
            dateYear: date.year,
            dateMonth: date.month ?? null,
            dateDay: date.day ?? null,
            date2Year: date.year2 ?? null,
            date2Month: date.month2 ?? null,
            date2Day: date.day2 ?? null,
          });
        } else if (found.date && date && dateText(found.date) !== dText) {
          previewDiffs?.push(`${EVENT_LABEL[e.type]}: w drzewie ${dateText(found.date)}, w pliku ${dText}`);
        }
        if (!found.placeId && placeId) upd.placeId = placeId;
        if (!found.description && e.description) upd.description = e.description;
        if (!found.cemeterySection && e.cemeterySection) upd.cemeterySection = e.cemeterySection;
        if (!found.graveRow && e.graveRow) upd.graveRow = e.graveRow;
        if (!found.graveNumber && e.graveNumber) upd.graveNumber = e.graveNumber;
        if (found.graveLat == null && e.graveLat != null && e.graveLng != null) Object.assign(upd, { graveLat: e.graveLat, graveLng: e.graveLng });
        if (Object.keys(upd).length) {
          update("event", found.id, upd);
          summary.eventsUpdated++;
        }
        return;
      }
      const id = create(
        "event",
        {
          personId: owner === "person" ? ownerId : null,
          unionId: owner === "union" ? ownerId : null,
          type: e.type,
          customLabel: e.customLabel ?? null,
          dateQualifier: date?.qualifier ?? null,
          dateYear: date?.year ?? null,
          dateMonth: date?.month ?? null,
          dateDay: date?.day ?? null,
          date2Year: date?.year2 ?? null,
          date2Month: date?.month2 ?? null,
          date2Day: date?.day2 ?? null,
          placeId,
          description: e.description ?? null,
          cemeterySection: e.cemeterySection ?? null,
          graveRow: e.graveRow ?? null,
          graveNumber: e.graveNumber ?? null,
          graveLat: e.graveLat ?? null,
          graveLng: e.graveLng ?? null,
        },
        label,
        e.id,
      );
      if (id) {
        for (const r of refs) eventRef.set(r, id);
        plannedEvents.set(ownerId, [...planned, { type: e.type, label: e.customLabel ?? null, date: dText }]);
        summary.eventsNew++;
      }
    });
  };
  const previewByKey = new Map(preview.map((p) => [p.key, p]));
  for (const { key, p, implicit } of entries.values()) {
    if (implicit) continue;
    const id = personId.get(key);
    if (!id) continue;
    const matched = matches.get(key)!.id;
    planEvents("person", id, matched ? ex.persons.get(matched)!.events : [], p.events ?? [], `Osoba ${key}`, previewByKey.get(key)?.differences);
  }

  // ───────────── związki i dzieci ─────────────
  const unionId = new Map<string, string>();
  const nextOrder = new Map<string, number>();
  const exOrder = (pid: string) => {
    let max = 0;
    for (const u of ex.unions.values()) {
      if (u.partnerAId === pid) max = Math.max(max, u.orderA);
      if (u.partnerBId === pid) max = Math.max(max, u.orderB);
    }
    return max;
  };
  const orderFor = (pid: string | null, given: number | undefined, matchedPerson: boolean): number => {
    if (!pid) return 1;
    const n = (nextOrder.get(pid) ?? (matchedPerson ? exOrder(pid) : 0)) + 1;
    nextOrder.set(pid, n);
    return matchedPerson ? Math.min(n, 20) : (given ?? Math.min(n, 20));
  };
  const childLinks = new Set(ex.children.map((c) => `${c.unionId}|${c.childId}`));
  const hasPrimary = new Set(ex.children.filter((c) => c.isPrimary).map((c) => c.childId));
  for (const { u, label, a, b, kids } of unionRefs) {
    const ref = u.key ?? u.id;
    if (!ref) {
      errors.push(`${label}: brak „key” i „id”.`);
      continue;
    }
    if (unionId.has(ref)) {
      errors.push(`${label}: klucz „${ref}” powtarza się w pliku.`);
      continue;
    }
    const pa = a ? (personId.get(a) ?? null) : null;
    const pb = b ? (personId.get(b) ?? null) : null;
    if ((a && !pa) || (b && !pb)) continue; // błąd osoby już zgłoszony
    if (!pa && !pb) {
      errors.push(`${label}: związek musi mieć przynajmniej jedną osobę.`);
      continue;
    }
    if (pa && pa === pb) {
      errors.push(`${label}: obie strony związku to ta sama osoba.`);
      continue;
    }
    const childIds = kids.map((k) => (k.key ? personId.get(k.key) : undefined)).filter((x): x is string => !!x);
    let found = u.id ? ex.unions.get(u.id) : undefined;
    if (!found && pa && pb) {
      found = [...ex.unions.values()].find(
        (x) => (x.partnerAId === pa && x.partnerBId === pb) || (x.partnerAId === pb && x.partnerBId === pa),
      );
    }
    if (!found && (!pa || !pb)) {
      const single = (pa ?? pb)!;
      found = [...ex.unions.values()].find(
        (x) =>
          ((x.partnerAId === single && !x.partnerBId) || (x.partnerBId === single && !x.partnerAId)) &&
          ex.children.some((c) => c.unionId === x.id && childIds.includes(c.childId)),
      );
    }
    let id: string | null;
    if (found) {
      id = found.id;
      summary.unionsMatched++;
      const upd: Record<string, unknown> = {};
      if (!found.endReason && u.end) upd.endReason = u.end;
      if (!found.notes && u.notes) upd.notes = u.notes;
      if (!found.gedcomXref && u.gedcomXref) upd.gedcomXref = u.gedcomXref;
      // Brakujący partner (np. w drzewie „nieznany”, w pliku znany) — uzupełniamy.
      const known = [found.partnerAId, found.partnerBId];
      for (const pid of [pa, pb]) {
        if (!pid || known.includes(pid)) continue;
        if (!found.partnerAId && !upd.partnerAId) upd.partnerAId = pid;
        else if (!found.partnerBId && !upd.partnerBId) upd.partnerBId = pid;
      }
      update("union", found.id, upd);
    } else {
      const inTree = (k: string | null) => !!k && (!!entries.get(k)?.implicit || !!matches.get(k)?.id);
      const aMatched = inTree(a);
      const bMatched = inTree(b);
      id = create(
        "union",
        {
          partnerAId: pa,
          partnerBId: pb,
          type: u.type ?? "malzenstwo",
          orderA: orderFor(pa, u.orderA, aMatched),
          orderB: orderFor(pb, u.orderB, bMatched),
          endReason: u.end ?? null,
          notes: u.notes ?? null,
          gedcomXref: u.gedcomXref ?? null,
        },
        label,
        u.id,
      );
      if (id) summary.unionsNew++;
    }
    if (!id) continue;
    unionId.set(ref, id);
    if (u.id && u.key) unionId.set(u.id, id);
    planEvents("union", id, found ? found.events : [], u.events ?? [], label);
    for (const { c, key } of kids) {
      const cid = key ? personId.get(key) : undefined;
      if (!cid) continue;
      if (childLinks.has(`${id}|${cid}`)) continue;
      childLinks.add(`${id}|${cid}`);
      let primary = c.primary ?? true;
      if (primary && hasPrimary.has(cid)) {
        primary = false;
        if (c.primary === undefined) {
          const pv = previewByKey.get(key!);
          notes.push(
            `${pv?.name ?? key} ma już rodzinę główną — kolejną rodzinę z pliku dodano jako dodatkową (linia przerywana; można to zmienić w edycji).`,
          );
        }
      }
      if (primary) hasPrimary.add(cid);
      if (create("unionChild", { unionId: id, childId: cid, relation: c.relation ?? "biologiczne", birthOrder: c.birthOrder ?? null, isPrimary: primary }, label)) {
        summary.children++;
      }
    }
  }

  // ───────────── opieka, linki, dowody ─────────────
  const guardPairs = new Set(ex.guardianships);
  for (const { g, child, guardian } of guardRefs) {
    const c = child ? personId.get(child) : undefined;
    const gd = guardian ? personId.get(guardian) : undefined;
    if (!c || !gd) continue;
    if (guardPairs.has(`${c}|${gd}`)) continue;
    guardPairs.add(`${c}|${gd}`);
    if (create("guardianship", { childId: c, guardianId: gd, note: g.note ?? null }, "Opieka")) summary.guardianships++;
  }

  const linkRef = new Map<string, string>();
  const linkByUrl = new Map([...ex.links.values()].map((l) => [l.url, l.id]));
  const linkPairs = new Set(ex.linkPersons);
  pkg.links.forEach((l, i) => {
    const ref = l.key ?? l.id;
    const label = `Link ${l.title ?? l.url}`;
    if (!ref) return errors.push(`Link nr ${i + 1} nie ma ani „key”, ani „id”.`);
    if (linkRef.has(ref)) return errors.push(`${label}: klucz „${ref}” powtarza się w pliku.`);
    let id: string | null = (l.id && ex.links.has(l.id) ? l.id : null) ?? linkByUrl.get(l.url) ?? null;
    if (!id) {
      id = create("link", { url: l.url, title: l.title ?? null, kind: l.kind ?? "inne", note: l.note ?? null }, label, l.id);
      if (!id) return;
      summary.links++;
      linkByUrl.set(l.url, id);
    }
    linkRef.set(ref, id);
    if (l.id && l.key) linkRef.set(l.id, id);
    for (const pr of l.persons ?? []) {
      const k = personKey(pr, label);
      const pid = k ? personId.get(k) : undefined;
      if (!pid || linkPairs.has(`${id}|${pid}`)) continue;
      linkPairs.add(`${id}|${pid}`);
      create("linkPerson", { linkId: id, personId: pid }, label);
    }
  });

  const citationKeys = new Set(ex.citations);
  let skippedMediaCitations = 0;
  pkg.citations.forEach((c, i) => {
    const label = `Dowód nr ${i + 1}`;
    const eventId = c.event ? (eventRef.get(c.event) ?? (ex.events.has(c.event) ? c.event : null)) : null;
    if (c.event && !eventId) return errors.push(`${label}: nieznane zdarzenie „${c.event}”.`);
    const pk = c.person ? personKey(c.person, label) : null;
    const pid = pk ? (personId.get(pk) ?? null) : null;
    const uid = c.union ? (unionId.get(c.union) ?? (ex.unions.has(c.union) ? c.union : null)) : null;
    if (c.union && !uid) return errors.push(`${label}: nieznany związek „${c.union}”.`);
    if ([eventId, pid, uid].filter(Boolean).length !== 1) return errors.push(`${label}: podaj dokładnie jedno z: event, person, union.`);
    const linkId = c.link ? (linkRef.get(c.link) ?? (ex.links.has(c.link) ? c.link : null)) : null;
    if (c.link && !linkId) return errors.push(`${label}: nieznany link „${c.link}”.`);
    const mediaId = c.media && ex.media.has(c.media) ? c.media : null;
    if (c.media && !mediaId) {
      skippedMediaCitations++;
      return;
    }
    if ([linkId, mediaId].filter(Boolean).length !== 1) return errors.push(`${label}: podaj dokładnie jedno z: link, media.`);
    const data = { eventId, personId: pid, unionId: uid, linkId, mediaId, page: c.page ?? null, reference: c.reference ?? null, note: c.note ?? null };
    const k = citationKey(data);
    if (citationKeys.has(k)) return;
    citationKeys.add(k);
    if (create("citation", data, label)) summary.citations++;
  });

  const missingMedia = (pkg.media ?? []).filter((m) => {
    const id = (m as { id?: unknown })?.id;
    return !(typeof id === "string" && ex.media.has(id));
  }).length;
  if (missingMedia || skippedMediaCitations) {
    notes.push(
      `Pominięto ${missingMedia} opisów plików${skippedMediaCitations ? ` i ${skippedMediaCitations} dowodów-plików` : ""}: same pliki (zdjęcia, skany) nie są częścią eksportu — wgraj je ponownie w karcie osoby.`,
    );
  }

  const ORDER: EntityType[] = ["place", "person", "union", "event", "unionChild", "guardianship", "link", "linkPerson", "citation"];
  const changes: ChangeInput[] = [];
  for (const entity of ORDER.slice(0, 2)) changes.push(...(creates.get(entity) ?? []));
  changes.push(...updates.filter((c) => c.entity === "place" || c.entity === "person"));
  changes.push(...(creates.get("union") ?? []));
  changes.push(...updates.filter((c) => c.entity === "union"));
  changes.push(...(creates.get("event") ?? []));
  changes.push(...updates.filter((c) => c.entity === "event"));
  for (const entity of ORDER.slice(4)) changes.push(...(creates.get(entity) ?? []));

  const touched = [...new Set([...entries.values()].filter((e) => !e.implicit).map((e) => personId.get(e.key)).filter((x): x is string => !!x))];
  return { changes, errors: [...new Set(errors)], notes, summary, persons: preview, touched };
}
