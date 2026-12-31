import type { FuzzyDate } from "@/lib/dates";
import { normalizeSearch } from "@/lib/search/normalize";
import { dateRange } from "@/lib/warnings";

/*
  Dopasowanie osób z pliku do osób w drzewie (bez duplikatów przy dopisywaniu):
  1. to samo `id` albo ten sam identyfikator GEDCOM (_UID) — pewne;
  2. decyzja z ekranu podglądu („to ta osoba” / „nowa osoba”);
  3. podobieństwo: wspólne imię i nazwisko (bez polskich znaków), zgodna płeć, zgodne lata urodzenia i śmierci (±2 lata),
     bonus za krewnych dopasowanych już do krewnych kandydata. Automatycznie tylko wynik wyraźny i jednoznaczny —
     resztę pokazujemy jako „może to…” do decyzji.
  Jedna osoba z drzewa może być dopasowana tylko do jednej osoby z pliku.
*/

export type MatchFacts = {
  key: string;
  id?: string | null;
  gedcomXref?: string | null;
  givenNames: string[];
  surnames: string[];
  sex: "M" | "K" | "N";
  birth: FuzzyDate | null;
  death: FuzzyDate | null;
  /** Klucze krewnych (rodzice, partnerzy, dzieci) — w pliku albo id w drzewie. */
  relatives: string[];
};

export type MatchStatus = "id" | "uid" | "recznie" | "auto" | "niepewne" | "nowa";

export type Candidate = { id: string; score: number; reason: string };
export type PersonMatch = { key: string; id: string | null; status: MatchStatus; reason: string; candidates: Candidate[] };

const AUTO_SCORE = 5;
const YEAR_DAYS = 365.25;

/** null = sprzeczne, 0 = brak danych, >0 = zgodne (3 = ten sam dokładny rok). */
function dateScore(a: FuzzyDate | null, b: FuzzyDate | null): number | null {
  if (!a || !b) return 0;
  const ra = dateRange(a);
  const rb = dateRange(b);
  if (!ra || !rb) return 0;
  const tol = 2 * YEAR_DAYS;
  if (ra[1] + tol < rb[0] || rb[1] + tol < ra[0]) return null;
  if (a.year === b.year && a.qualifier === "dokladna" && b.qualifier === "dokladna") return 3;
  return 1;
}

const norm = (list: string[]) => new Set(list.map((s) => normalizeSearch(s)).filter(Boolean));

function compare(a: MatchFacts, b: MatchFacts, related: boolean): Candidate | null {
  if (a.sex !== "N" && b.sex !== "N" && a.sex !== b.sex) return null;
  const ga = norm(a.givenNames);
  const gb = norm(b.givenNames);
  if (![...ga].some((g) => gb.has(g))) return null;
  const sa = norm(a.surnames);
  const sb = norm(b.surnames);
  if (![...sa].some((s) => sb.has(s))) return null;
  const birth = dateScore(a.birth, b.birth);
  const death = dateScore(a.death, b.death);
  if (birth === null || death === null) return null;
  let score = 2;
  const why = ["imię i nazwisko"];
  if (ga.size === gb.size && [...ga].every((g) => gb.has(g))) score += 1;
  if (birth > 0) {
    score += birth;
    why.push(birth >= 3 ? "rok urodzenia" : "podobny rok urodzenia");
  }
  if (death > 0) {
    score += death === 3 ? 2 : 1;
    why.push(death >= 3 ? "rok śmierci" : "podobny rok śmierci");
  }
  if (related) {
    score += 3;
    why.push("krewni");
  }
  return { id: b.key, score, reason: why.join(", ") };
}

export function matchPersons(
  imported: MatchFacts[],
  existing: MatchFacts[],
  overrides: Record<string, string | null> = {},
): { matches: Map<string, PersonMatch>; errors: string[] } {
  const errors: string[] = [];
  const exById = new Map(existing.map((e) => [e.key, e]));
  const exByXref = new Map(existing.filter((e) => e.gedcomXref).map((e) => [e.gedcomXref!, e]));
  const matches = new Map<string, PersonMatch>();
  const taken = new Map<string, string>(); // id w drzewie → klucz z pliku

  const assign = (key: string, id: string | null, status: MatchStatus, reason: string, candidates: Candidate[] = []) => {
    matches.set(key, { key, id, status, reason, candidates });
    if (id) taken.set(id, key);
  };

  for (const p of imported) {
    if (Object.hasOwn(overrides, p.key)) {
      const target = overrides[p.key];
      if (target === null) assign(p.key, null, "nowa", "wybrano: nowa osoba");
      else if (!target || !exById.has(target)) errors.push(`Wybrana osoba z drzewa nie istnieje (już usunięta?) — sprawdź dopasowanie ponownie.`);
      else if (taken.has(target)) errors.push(`Dwie osoby z pliku wskazują tę samą osobę z drzewa — popraw dopasowanie.`);
      else assign(p.key, target, "recznie", "wybrano ręcznie");
      continue;
    }
    if (p.id && exById.has(p.id) && !taken.has(p.id)) assign(p.key, p.id, "id", "ten sam identyfikator");
    else if (p.gedcomXref && exByXref.has(p.gedcomXref) && !taken.has(exByXref.get(p.gedcomXref)!.key)) {
      assign(p.key, exByXref.get(p.gedcomXref)!.key, "uid", "ten sam identyfikator z pliku GEDCOM (_UID)");
    }
  }

  // Dopasowanie po podobieństwie — kilka przebiegów, bo dopasowani krewni zwiększają pewność kolejnych osób.
  const pending = imported.filter((p) => !matches.has(p.key));
  const relatedIds = (p: MatchFacts) =>
    new Set(
      p.relatives
        .map((r) => matches.get(r)?.id ?? (exById.has(r) ? r : null))
        .filter((x): x is string => !!x),
    );
  let candidatesOf = new Map<string, Candidate[]>();
  for (let pass = 0; pass < 4; pass++) {
    candidatesOf = new Map();
    const proposals: { key: string; c: Candidate; margin: number }[] = [];
    for (const p of pending) {
      if (matches.has(p.key)) continue;
      const rel = relatedIds(p);
      const list: Candidate[] = [];
      for (const e of existing) {
        const related = e.relatives.some((r) => rel.has(r));
        const c = compare(p, e, related);
        if (c) list.push(c);
      }
      list.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
      candidatesOf.set(p.key, list.slice(0, 5));
      const best = list.find((c) => !taken.has(c.id));
      if (!best || best !== list[0]) continue;
      const second = list[1];
      if (best.score >= AUTO_SCORE && (!second || second.score < best.score)) {
        proposals.push({ key: p.key, c: best, margin: best.score - (second?.score ?? 0) });
      }
    }
    if (proposals.length === 0) break;
    proposals.sort((a, b) => b.c.score - a.c.score || b.margin - a.margin || a.key.localeCompare(b.key));
    let progressed = false;
    for (const pr of proposals) {
      if (taken.has(pr.c.id) || matches.has(pr.key)) continue;
      assign(pr.key, pr.c.id, "auto", pr.c.reason, candidatesOf.get(pr.key) ?? []);
      progressed = true;
    }
    if (!progressed) break;
  }
  for (const p of pending) {
    if (matches.has(p.key)) continue;
    const list = (candidatesOf.get(p.key) ?? []).filter((c) => !taken.has(c.id));
    if (list.length) assign(p.key, null, "niepewne", "podobne osoby w drzewie — wybierz, czy to ta sama", list);
    else assign(p.key, null, "nowa", "brak podobnych osób w drzewie");
  }
  // Osoby z decyzją ręczną też dostają listę podobnych — żeby na podglądzie dało się zmienić zdanie.
  for (const p of imported) {
    const m = matches.get(p.key);
    if (!m || (m.status !== "recznie" && !(m.status === "nowa" && Object.hasOwn(overrides, p.key)))) continue;
    const rel = relatedIds(p);
    m.candidates = existing
      .map((e) => compare(p, e, e.relatives.some((r) => rel.has(r))))
      .filter((c): c is Candidate => !!c)
      .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
      .slice(0, 5);
  }
  return { matches, errors };
}
