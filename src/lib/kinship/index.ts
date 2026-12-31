import type { Sex, TreeChild, TreeData, TreeUnion } from "@/lib/tree/model";

/*
  „Kim dla mnie jest?” (specyfikacja 9.3) — polska nazwa pokrewieństwa / powinowactwa i ścieżka między dwiema osobami.
  Czysta funkcja na danych drzewa (`TreeData`) — liczona w przeglądarce, bez zapytań do bazy.

  Pokrewieństwo: najbliższy wspólny przodek (wspólny przodek = także sama osoba). `up` = liczba pokoleń od osoby A
  w górę do wspólnego przodka, `down` = od wspólnego przodka w dół do osoby X. Z pary (up, down) wynika nazwa:
  (1,0) ojciec, (0,1) syn, (1,1) brat, (2,1) stryj/wuj/ciotka, (1,2) bratanek/siostrzeniec, (2,2) kuzyn 1. stopnia…
  Gdy krótkiej nazwy nie ma — opis ścieżki: „wnuk brata”, „kuzynka ojca”.
  Powinowactwo: jeden krok przez związek (małżeństwo, związek nieformalny) między dwoma odcinkami pokrewieństwa —
  ojczym, pasierb, teść, zięć, szwagier, bratowa, stryjenka, wujenka; reszta opisem („żona wnuka”, „ojciec żony syna”).
  Przy kilku drogach (pedigree collapse) wygrywa najkrótsza, przy remisie — z mniejszą liczbą adopcji, potem wg id.
*/

export type KinStep = {
  /** Osoba, do której prowadzi krok. */
  to: string;
  /** Kim jest `to` dla poprzedniej osoby na ścieżce. */
  kind: "rodzic" | "dziecko" | "partner";
  unionId: string;
  /** Kroki rodzic/dziecko: rodzaj powiązania dziecka ze związkiem. */
  relation?: TreeChild["relation"];
};

export type Relation = {
  kind: "ta-sama" | "pokrewienstwo" | "powinowactwo";
  /** „dziadek”, „brat przyrodni”, „kuzynka drugiego stopnia”, „żona wnuka”. */
  term: string;
  /** Wyjaśnienie krótkiej nazwy słowami: „brat ojca” (dla „stryj”). */
  explain: string | null;
  /** Dopiski: „ze strony matki”, „wspólny ojciec”, „przez adopcję”, „rozwód”. */
  details: string[];
  /** Tradycyjna nazwa: „brat stryjeczny”. */
  alias: string | null;
  /** Ścieżka od osoby A do osoby X (bez A). */
  path: KinStep[];
};

export type KinIndex = {
  sex: Map<string, Sex>;
  parentLinks: Map<string, { unionId: string; relation: TreeChild["relation"]; parents: string[] }[]>;
  childLinks: Map<string, { unionId: string; relation: TreeChild["relation"]; child: string }[]>;
  partnerLinks: Map<string, { unionId: string; partner: string }[]>;
  union: Map<string, TreeUnion>;
};

const byId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function kinIndex(tree: TreeData): KinIndex {
  const sex = new Map(tree.persons.map((p) => [p.id, p.sex]));
  const union = new Map(tree.unions.map((u) => [u.id, u]));
  const parentLinks: KinIndex["parentLinks"] = new Map();
  const childLinks: KinIndex["childLinks"] = new Map();
  const partnerLinks: KinIndex["partnerLinks"] = new Map();
  const push = <T>(m: Map<string, T[]>, k: string, v: T) => m.set(k, [...(m.get(k) ?? []), v]);
  const unions = [...tree.unions].sort((a, b) => byId(a.id, b.id));
  for (const u of unions) {
    if (u.partnerA && u.partnerB) {
      push(partnerLinks, u.partnerA, { unionId: u.id, partner: u.partnerB });
      push(partnerLinks, u.partnerB, { unionId: u.id, partner: u.partnerA });
    }
  }
  const children = [...tree.children].sort((a, b) => byId(a.unionId + a.childId, b.unionId + b.childId));
  for (const c of children) {
    const u = union.get(c.unionId);
    if (!u || !sex.has(c.childId)) continue;
    const parents = [u.partnerA, u.partnerB].filter((x): x is string => !!x && sex.has(x));
    push(parentLinks, c.childId, { unionId: u.id, relation: c.relation, parents });
    for (const p of parents) push(childLinks, p, { unionId: u.id, relation: c.relation, child: c.childId });
  }
  return { sex, parentLinks, childLinks, partnerLinks, union };
}

// ───────────────────────────── pokrewieństwo: wyszukiwanie ─────────────────────────────

type UpRec = { up: number; adoptive: number; pred: string | null; unionId: string | null; relation: TreeChild["relation"] | null };
type BloodRec = {
  total: number;
  up: number;
  lca: string;
  adoptive: number;
  /** Krok w dół: rodzic, od którego przyszliśmy; null = to jest wspólny przodek (źródło). */
  pred: string | null;
  unionId: string | null;
  relation: TreeChild["relation"] | null;
};
export type BloodMap = { from: string; anc: Map<string, UpRec>; best: Map<string, BloodRec> };

const nonBio = (r: TreeChild["relation"] | null) => (r && r !== "biologiczne" ? 1 : 0);

/** Wszyscy krewni osoby: najpierw przodkowie (w górę), potem ich potomkowie (w dół) — najkrótsze drogi. */
export function bloodFrom(index: KinIndex, from: string): BloodMap {
  const anc = new Map<string, UpRec>([[from, { up: 0, adoptive: 0, pred: null, unionId: null, relation: null }]]);
  let level = [from];
  while (level.length) {
    const next = new Set<string>();
    for (const id of [...level].sort(byId)) {
      const rec = anc.get(id)!;
      for (const link of index.parentLinks.get(id) ?? []) {
        for (const p of link.parents) {
          const cand: UpRec = { up: rec.up + 1, adoptive: rec.adoptive + nonBio(link.relation), pred: id, unionId: link.unionId, relation: link.relation };
          const cur = anc.get(p);
          if (!cur) {
            anc.set(p, cand);
            next.add(p);
          } else if (cur.up === cand.up && cand.adoptive < cur.adoptive) {
            anc.set(p, cand);
          }
        }
      }
    }
    level = [...next];
  }

  // W dół od każdego przodka — kolejka wg długości drogi (wszystkie kroki kosztują 1).
  const best = new Map<string, BloodRec>();
  const buckets: string[][] = [];
  const offer = (id: string, rec: BloodRec) => {
    const cur = best.get(id);
    if (cur && (cur.total < rec.total || (cur.total === rec.total && cur.adoptive <= rec.adoptive))) return;
    best.set(id, rec);
    (buckets[rec.total] ??= []).push(id);
  };
  for (const [id, a] of [...anc].sort((x, y) => byId(x[0], y[0]))) {
    offer(id, { total: a.up, up: a.up, lca: id, adoptive: a.adoptive, pred: null, unionId: null, relation: null });
  }
  for (let t = 0; t < buckets.length; t++) {
    const done = new Set<string>();
    for (const id of (buckets[t] ?? []).sort(byId)) {
      const rec = best.get(id)!;
      if (rec.total !== t || done.has(id)) continue;
      done.add(id);
      for (const link of index.childLinks.get(id) ?? []) {
        offer(link.child, {
          total: t + 1,
          up: rec.up,
          lca: rec.lca,
          adoptive: rec.adoptive + nonBio(link.relation),
          pred: id,
          unionId: link.unionId,
          relation: link.relation,
        });
      }
    }
  }
  return { from, anc, best };
}

/** Ścieżka krwi od `map.from` do `to`: kroki „rodzic” do wspólnego przodka, potem „dziecko”. */
export function bloodPath(map: BloodMap, to: string): KinStep[] | null {
  const rec = map.best.get(to);
  if (!rec) return null;
  const down: KinStep[] = [];
  let cur = to;
  let r = rec;
  while (r.pred) {
    down.unshift({ to: cur, kind: "dziecko", unionId: r.unionId!, relation: r.relation ?? undefined });
    cur = r.pred;
    r = map.best.get(cur)!;
  }
  // `cur` = wspólny przodek; droga w górę z map.anc (od przodka do osoby startowej).
  const up: KinStep[] = [];
  let a = cur;
  let ar = map.anc.get(a)!;
  while (ar.pred) {
    up.unshift({ to: a, kind: "rodzic", unionId: ar.unionId!, relation: ar.relation ?? undefined });
    a = ar.pred;
    ar = map.anc.get(a)!;
  }
  return [...up, ...down];
}

/** Odwrócenie ścieżki: od X do A. */
export function reversePath(from: string, path: KinStep[]): KinStep[] {
  const nodes = [from, ...path.map((s) => s.to)];
  const out: KinStep[] = [];
  for (let i = path.length - 1; i >= 0; i--) {
    const s = path[i];
    const kind = s.kind === "rodzic" ? "dziecko" : s.kind === "dziecko" ? "rodzic" : "partner";
    out.push({ to: nodes[i], kind, unionId: s.unionId, relation: s.relation });
  }
  return out;
}

// ───────────────────────────── słownik ─────────────────────────────

/** Nazwa w mianowniku i dopełniaczu („brat” / „brata”) — do opisów typu „syn brata”. */
type Term = { nom: string; gen: string };
const T = (nom: string, gen: string): Term => ({ nom, gen });
const by = (sex: Sex, m: Term, k: Term, n: Term) => (sex === "M" ? m : sex === "K" ? k : n);
const ORD = ["pierwszego", "drugiego", "trzeciego", "czwartego", "piątego", "szóstego", "siódmego", "ósmego", "dziewiątego", "dziesiątego"];
const degree = (k: number) => `${ORD[k - 1] ?? `${k}.`} stopnia`;

export function ancestorTerm(n: number, sex: Sex): Term {
  if (n === 1) return by(sex, T("ojciec", "ojca"), T("matka", "matki"), T("rodzic", "rodzica"));
  const pra = "pra".repeat(n - 2);
  const m = T(`${pra}dziadek`, `${pra}dziadka`);
  const k = T(`${pra}babcia`, `${pra}babci`);
  return by(sex, m, k, T(`${m.nom} lub ${k.nom}`, `${m.gen} lub ${k.gen}`));
}

export function descendantTerm(n: number, sex: Sex): Term {
  if (n === 1) return by(sex, T("syn", "syna"), T("córka", "córki"), T("dziecko", "dziecka"));
  const pra = "pra".repeat(n - 2);
  const m = T(`${pra}wnuk`, `${pra}wnuka`);
  const k = T(`${pra}wnuczka`, `${pra}wnuczki`);
  return by(sex, m, k, T(`${m.nom} lub ${k.nom}`, `${m.gen} lub ${k.gen}`));
}

function siblingTerm(sex: Sex, half = false): Term {
  if (half) return by(sex, T("brat przyrodni", "brata przyrodniego"), T("siostra przyrodnia", "siostry przyrodniej"), T("rodzeństwo przyrodnie", "rodzeństwa przyrodniego"));
  return by(sex, T("brat", "brata"), T("siostra", "siostry"), T("rodzeństwo", "rodzeństwa"));
}

/** Kuzyn k-tego stopnia; w opisach („kuzyn ojca”) pierwszy stopień bez dopisku. */
function cousinTerm(k: number, sex: Sex, short = false): Term {
  const d = short && k === 1 ? "" : ` ${degree(k)}`;
  return by(sex, T(`kuzyn${d}`, `kuzyna${d}`), T(`kuzynka${d}`, `kuzynki${d}`), T(`kuzyn lub kuzynka${d}`, `kuzyna lub kuzynki${d}`));
}

/** Krewny w tym samym pokoleniu: rodzeństwo (1) albo kuzyn (≥ 2). */
const sameGeneration = (n: number, sex: Sex, short = true) => (n === 1 ? siblingTerm(sex) : cousinTerm(n - 1, sex, short));
const compose = (a: Term, b: Term): Term => T(`${a.nom} ${b.gen}`, `${a.gen} ${b.gen}`);

/** Partner/partnerka w danym związku (z „były/była” po rozwodzie lub separacji). */
function partnerTerm(u: TreeUnion | undefined, sex: Sex): Term {
  const formal = u?.type === "malzenstwo";
  const t = formal
    ? by(sex, T("mąż", "męża"), T("żona", "żony"), T("małżonek", "małżonka"))
    : by(sex, T("partner", "partnera"), T("partnerka", "partnerki"), T("partner", "partnera"));
  const ended = u?.endReason === "rozwod" || u?.endReason === "separacja";
  if (!ended) return t;
  return sex === "K" ? T(`była ${t.nom}`, `byłej ${t.gen}`) : T(`były ${t.nom}`, `byłego ${t.gen}`);
}

// ───────────────────────────── nazwa pokrewieństwa ─────────────────────────────

type BloodName = { term: Term; generic: Term; details: string[]; alias: string | null; up: number; down: number };

function parentsOf(index: KinIndex, id: string): Set<string> {
  return new Set((index.parentLinks.get(id) ?? []).flatMap((l) => l.parents));
}

/** Nazwa pokrewieństwa na podstawie ścieżki krwi od osoby A (`from`) do osoby X. */
export function nameBlood(index: KinIndex, from: string, path: KinStep[]): BloodName {
  const nodes = [from, ...path.map((s) => s.to)];
  const up = path.filter((s) => s.kind === "rodzic").length;
  const down = path.length - up;
  const sx = (i: number): Sex => index.sex.get(nodes[i]) ?? "N";
  const xSex = sx(nodes.length - 1);
  const details: string[] = [];
  let alias: string | null = null;

  // Strona rodziny: przez ojca czy matkę osoby A.
  const side = up >= 2 ? (sx(1) === "M" ? "ze strony ojca" : sx(1) === "K" ? "ze strony matki" : "ze strony rodzica") : null;

  // Rodzeństwo przyrodnie na szczycie ścieżki (dzieci wspólnego przodka mają tylko jednego wspólnego rodzica).
  let half = false;
  let shared: string | null = null;
  if (up >= 1 && down >= 1) {
    const a = parentsOf(index, nodes[up - 1]);
    const common = [...parentsOf(index, nodes[up + 1])].filter((p) => a.has(p));
    half = common.length < 2;
    shared = common.length === 1 ? common[0] : null;
  }

  // Opis słowami (zawsze dostępny).
  let generic: Term;
  if (up === 0 && down === 0) generic = T("ta sama osoba", "tej samej osoby");
  else if (up === 0) generic = descendantTerm(down, xSex);
  else if (down === 0) generic = ancestorTerm(up, xSex);
  else if (up === down) generic = up === 1 ? siblingTerm(xSex, half) : cousinTerm(up - 1, xSex);
  else if (down > up) generic = compose(descendantTerm(down - up, xSex), sameGeneration(up, sx(2 * up)));
  else generic = compose(sameGeneration(down, xSex), ancestorTerm(up - down, sx(up - down)));

  // Krótkie nazwy.
  let term = generic;
  if (up === 2 && down === 1) {
    const ps = sx(1);
    if (xSex === "M") term = ps === "M" ? T("stryj", "stryja") : ps === "K" ? T("wuj", "wuja") : generic;
    else if (xSex === "K") term = T("ciotka", "ciotki");
  } else if (up === 1 && down === 2) {
    const s = sx(2);
    if (s === "M") term = by(xSex, T("bratanek", "bratanka"), T("bratanica", "bratanicy"), generic);
    else if (s === "K") term = by(xSex, T("siostrzeniec", "siostrzeńca"), T("siostrzenica", "siostrzenicy"), generic);
  } else if (up === 3 && down === 1) {
    term = by(xSex, T("dziadek cioteczny", "dziadka ciotecznego"), T("babcia cioteczna", "babci ciotecznej"), generic);
  } else if (up === 2 && down === 2) {
    const ps = sx(1);
    const auntUncle = sx(3);
    const kind = auntUncle === "K" ? "cioteczn" : auntUncle === "M" ? (ps === "M" ? "stryjeczn" : ps === "K" ? "wujeczn" : null) : null;
    if (kind) alias = xSex === "M" ? `brat ${kind}y` : xSex === "K" ? `siostra ${kind}a` : `rodzeństwo ${kind}e`;
  }

  // Stryj (brat ojca) i wuj (brat matki) — strona wynika z samej nazwy.
  if (side && !(up === 2 && down === 1 && (term.nom === "stryj" || term.nom === "wuj"))) details.push(side);
  if (up === 1 && down === 1 && half && shared) {
    details.push(index.sex.get(shared) === "M" ? "wspólny ojciec" : index.sex.get(shared) === "K" ? "wspólna matka" : "jeden wspólny rodzic");
  } else if (half && up >= 1 && down >= 1) {
    details.push("przez rodzeństwo przyrodnie");
  }
  const adoptive = path.filter((s) => s.relation && s.relation !== "biologiczne");
  if (adoptive.some((s) => s.relation === "adoptowane" || s.relation === "przysposobione")) details.push("przez adopcję");
  if (adoptive.some((s) => s.relation === "wychowanek")) details.push("przez wychowanie");
  return { term, generic, details, alias, up, down };
}

// ───────────────────────────── główna funkcja ─────────────────────────────

const affinityDetails = (u: TreeUnion | undefined) => (u?.endReason === "rozwod" ? ["rozwód"] : u?.endReason === "separacja" ? ["separacja"] : []);

/**
 * Kim jest osoba X dla osoby A? Lista relacji: pierwsza = główna. Partnerzy, którzy są też krewnymi (np. małżeństwo
 * kuzynów), dostają obie. Pusta lista = brak znanego pokrewieństwa i powinowactwa.
 */
export function relationship(index: KinIndex, a: string, x: string, maps?: { a?: BloodMap; x?: BloodMap }): Relation[] {
  if (!index.sex.has(a) || !index.sex.has(x)) return [];
  if (a === x) return [{ kind: "ta-sama", term: "ta sama osoba", explain: null, details: [], alias: null, path: [] }];
  const xSex = index.sex.get(x)!;
  const out: Relation[] = [];

  // Bezpośredni związek (bieżący przed zakończonym).
  const direct = (index.partnerLinks.get(a) ?? [])
    .filter((l) => l.partner === x)
    .map((l) => index.union.get(l.unionId)!)
    .sort((p, q) => Number(p.endReason === "rozwod" || p.endReason === "separacja") - Number(q.endReason === "rozwod" || q.endReason === "separacja"))[0];
  if (direct) {
    out.push({
      kind: "powinowactwo",
      term: partnerTerm(direct, xSex).nom,
      explain: null,
      details: affinityDetails(direct),
      alias: null,
      path: [{ to: x, kind: "partner", unionId: direct.id }],
    });
  }

  const ba = maps?.a ?? bloodFrom(index, a);
  const blood = bloodPath(ba, x);
  if (blood) {
    const n = nameBlood(index, a, blood);
    out.push({
      kind: "pokrewienstwo",
      term: n.term.nom,
      explain: n.term.nom !== n.generic.nom ? n.generic.nom : null,
      details: n.details,
      alias: n.alias,
      path: blood,
    });
  }
  if (out.length) return out;

  // Powinowactwo: A ~krew~ R ═ S ~krew~ X (R = A albo S = X dozwolone).
  const bx = maps?.x ?? bloodFrom(index, x);
  let bestCand: { cost: number; adoptive: number; key: string; r: string; s: string; unionId: string } | null = null;
  for (const [r, links] of [...index.partnerLinks].sort((p, q) => byId(p[0], q[0]))) {
    const ra = ba.best.get(r);
    if (!ra) continue;
    for (const l of links) {
      const sx = bx.best.get(l.partner);
      if (!sx) continue;
      const cand = { cost: ra.total + sx.total + 1, adoptive: ra.adoptive + sx.adoptive, key: `${r}|${l.partner}|${l.unionId}`, r, s: l.partner, unionId: l.unionId };
      if (
        !bestCand ||
        cand.cost < bestCand.cost ||
        (cand.cost === bestCand.cost && (cand.adoptive < bestCand.adoptive || (cand.adoptive === bestCand.adoptive && cand.key < bestCand.key)))
      ) {
        bestCand = cand;
      }
    }
  }
  if (!bestCand) return [];
  const { r, s, unionId } = bestCand;
  const u = index.union.get(unionId);
  const pathAR = bloodPath(ba, r)!;
  const pathXS = bloodPath(bx, s)!;
  const pathSX = reversePath(x, pathXS);
  const path = [...pathAR, { to: s, kind: "partner" as const, unionId }, ...pathSX];
  const sSex = index.sex.get(s) ?? "N";
  const rName = nameBlood(index, a, pathAR);
  const sxName = nameBlood(index, s, pathSX);
  const partner = partnerTerm(u, sSex);
  const details = [...rName.details, ...sxName.details.filter((d) => !d.startsWith("ze strony")), ...affinityDetails(u)];

  // Opis: „ojciec żony syna”, „żona wnuka”, „dziadek męża”.
  let generic: Term;
  if (r === a) generic = compose(sxName.term, partner);
  else if (s === x) generic = compose(partner, rName.term);
  else generic = compose(sxName.term, compose(partner, rName.term));

  // Nazwy powinowactwa (ojczym, teść, bratowa…) tylko przy trwającym małżeństwie; inaczej opis („partnerka brata”).
  const married = u?.type === "malzenstwo" && u.endReason !== "rozwod" && u.endReason !== "separacja";
  let term: Term | null = null;
  const rs = (rName.up * 10 + rName.down) as number; // R względem A
  const xs = (sxName.up * 10 + sxName.down) as number; // X względem S
  if (!married) {
    term = null;
  } else if (s === x) {
    const rSex = index.sex.get(r) ?? "N";
    if (rs === 10) term = by(xSex, T("ojczym", "ojczyma"), T("macocha", "macochy"), generic);
    else if (rs === 1) term = by(xSex, T("zięć", "zięcia"), T("synowa", "synowej"), generic);
    else if (rs === 11) term = xSex === "M" ? T("szwagier", "szwagra") : xSex === "K" ? (rSex === "M" ? T("bratowa", "bratowej") : T("szwagierka", "szwagierki")) : generic;
    else if (rs === 21 && xSex === "K" && rName.term.nom === "stryj") term = T("stryjenka", "stryjenki"); // strona wynika z nazwy
    else if (rs === 21 && xSex === "K" && rName.term.nom === "wuj") term = T("wujenka", "wujenki");
  } else if (r === a) {
    if (xs === 10) term = by(xSex, T("teść", "teścia"), T("teściowa", "teściowej"), generic);
    else if (xs === 1) term = by(xSex, T("pasierb", "pasierba"), T("pasierbica", "pasierbicy"), generic);
    else if (xs === 11) term = by(xSex, T("szwagier", "szwagra"), T("szwagierka", "szwagierki"), generic);
  }
  const main = term ?? generic;
  return [
    {
      kind: "powinowactwo",
      term: main.nom,
      explain: main.nom !== generic.nom ? generic.nom : null,
      details: [...new Set(details)],
      alias: null,
      path,
    },
  ];
}

/**
 * Osoby i związki na ścieżce — do podświetlenia na drzewie (ten sam kształt co tryb skupienia).
 * Na szczycie ścieżki (w górę i w dół przez ten sam związek) — oboje wspólni przodkowie.
 */
export function pathSet(index: KinIndex, from: string, path: KinStep[]): { persons: Set<string>; unions: Set<string> } {
  const persons = new Set([from, ...path.map((s) => s.to)]);
  for (let i = 1; i < path.length; i++) {
    if (path[i - 1].kind === "rodzic" && path[i].kind === "dziecko" && path[i - 1].unionId === path[i].unionId) {
      const u = index.union.get(path[i].unionId);
      for (const p of [u?.partnerA, u?.partnerB]) if (p) persons.add(p);
    }
  }
  return { persons, unions: new Set(path.map((s) => s.unionId)) };
}

/** Kim jest następna osoba na ścieżce dla poprzedniej: „ojciec”, „córka”, „żona”. */
export function stepLabel(index: KinIndex, step: KinStep): string {
  const sex = index.sex.get(step.to) ?? "N";
  if (step.kind === "rodzic") return ancestorTerm(1, sex).nom;
  if (step.kind === "dziecko") return descendantTerm(1, sex).nom;
  return partnerTerm(index.union.get(step.unionId), sex).nom;
}

/** Jedno zdanie do karty osoby: „stryj (brat ojca)”, „babcia, ze strony matki”; dwie relacje łączy „a także”. */
export function kinSummary(relations: Relation[]): string {
  return relations
    .map((r) => (r.explain ? `${r.term} (${[r.explain, ...r.details.filter((d) => !d.startsWith("ze strony"))].join(", ")})` : [r.term, ...r.details].join(", ")))
    .join(", a także ");
}
