import type { SampleFixture } from "./index";

/*
  Losowe, ale powtarzalne (stałe ziarno) drzewo ~500 fikcyjnych osób do testów wydajności i układu: `pnpm gen:large`.
  Zawiera te same rodzaje przypadków co dane przykładowe: powtórne małżeństwa, nieznanego ojca, adopcję,
  małżeństwa kuzynów, daty niepewne i brak dat. Wszystkie imiona, nazwiska i miejsca są zmyślone.
*/

const MALE = ["Jan", "Józef", "Stanisław", "Antoni", "Franciszek", "Wojciech", "Kazimierz", "Tadeusz", "Władysław", "Michał", "Piotr", "Paweł", "Andrzej", "Tomasz", "Marek", "Zbigniew", "Henryk", "Ludwik", "Szymon", "Łukasz"];
const FEMALE = ["Maria", "Anna", "Zofia", "Helena", "Józefa", "Agnieszka", "Bronisława", "Leokadia", "Teofila", "Stanisława", "Barbara", "Ewa", "Krystyna", "Jadwiga", "Irena", "Danuta", "Małgorzata", "Katarzyna", "Łucja", "Genowefa"];
const SURNAMES: [string, string][] = [
  ["Nowak", "Nowak"], ["Kowalski", "Kowalska"], ["Wiśniewski", "Wiśniewska"], ["Wójcik", "Wójcik"], ["Kamiński", "Kamińska"],
  ["Lewandowski", "Lewandowska"], ["Zieliński", "Zielińska"], ["Szymański", "Szymańska"], ["Woźniak", "Woźniak"], ["Dąbrowski", "Dąbrowska"],
  ["Kozłowski", "Kozłowska"], ["Jankowski", "Jankowska"], ["Mazur", "Mazur"], ["Krawczyk", "Krawczyk"], ["Piotrowski", "Piotrowska"],
  ["Grabowski", "Grabowska"], ["Pawłowski", "Pawłowska"], ["Michalski", "Michalska"], ["Król", "Król"], ["Wieczorek", "Wieczorek"],
  ["Jabłoński", "Jabłońska"], ["Wróbel", "Wróbel"], ["Nowicki", "Nowicka"], ["Majewski", "Majewska"], ["Olszewski", "Olszewska"],
  ["Stępień", "Stępień"], ["Malinowski", "Malinowska"], ["Jaworski", "Jaworska"], ["Adamczyk", "Adamczyk"], ["Dudek", "Dudek"],
];
const PLACES = [
  { key: "g_dabrowka", name: "Dąbrówka Mała", kind: "miejscowosc", lat: 52.31, lng: 21.55 },
  { key: "g_lipowiec", name: "Lipowiec", kind: "miejscowosc", lat: 52.18, lng: 21.71 },
  { key: "g_olszyny", name: "Olszyny", kind: "miejscowosc", lat: 52.42, lng: 21.38 },
  { key: "g_zawady", name: "Zawady Stare", kind: "miejscowosc", lat: 52.05, lng: 21.9 },
  { key: "g_krzywda", name: "Krzywda Górna", kind: "miejscowosc", lat: 51.98, lng: 22.12 },
  { key: "g_poznan", name: "Poznań", kind: "miejscowosc", lat: 52.4064, lng: 16.9252 },
] as const;

/** Prosty generator liczb pseudolosowych (mulberry32) — ten sam wynik przy każdym uruchomieniu. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type GenPerson = {
  key: string;
  sex: "M" | "K";
  givenNames: string[];
  surname: string;
  birthSurname?: string;
  family: number;
  born: number;
  died: number | null;
  parentsUnion: string | null;
  events: { type: string; date?: string; place?: string }[];
  married: boolean;
};

type GenUnion = {
  key: string;
  a: string | null;
  b: string | null;
  orderA?: number;
  orderB?: number;
  type: string;
  end?: string;
  events: { type: string; date?: string; place?: string }[];
  children: { child: string; birthOrder?: number; relation?: string; primary?: boolean }[];
};

const CURRENT_YEAR = 2026;

export function generateLargeFixture(target = 500, seed = 2026): SampleFixture {
  const rand = rng(seed);
  const pick = <T,>(list: readonly T[]) => list[Math.floor(rand() * list.length)]!;
  const between = (a: number, b: number) => a + Math.floor(rand() * (b - a + 1));
  const persons: GenPerson[] = [];
  const unions: GenUnion[] = [];
  const queue: GenPerson[] = [];

  const fuzzy = (year: number, month = between(1, 12), day = between(1, 28)) => {
    const r = rand();
    if (r < 0.45) return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    if (r < 0.7) return `${year}`;
    if (r < 0.82) return `ok ${year}`;
    if (r < 0.88) return `${year}-${String(month).padStart(2, "0")}`;
    if (r < 0.93) return `przed ${year + 1}`;
    if (r < 0.96) return `${year - 1}..${year + 1}`;
    return "";
  };

  const addPerson = (sex: "M" | "K", family: number, born: number, parentsUnion: string | null, birthSurname?: string): GenPerson => {
    const [m, f] = SURNAMES[family % SURNAMES.length]!;
    const surname = sex === "M" ? m : f;
    const names = [pick(sex === "M" ? MALE : FEMALE)];
    if (rand() < 0.2) names.push(pick(sex === "M" ? MALE : FEMALE));
    const lifespan = rand() < 0.08 ? between(0, 10) : between(35, 95);
    const died = born + lifespan <= CURRENT_YEAR - 1 ? born + lifespan : null;
    const p: GenPerson = {
      key: `g${String(persons.length + 1).padStart(4, "0")}`,
      sex,
      givenNames: rand() < 0.01 ? [] : names,
      surname,
      birthSurname,
      family,
      born,
      died,
      parentsUnion,
      married: false,
      events: [],
    };
    const birth = fuzzy(born);
    if (birth) p.events.push({ type: "urodzenie", date: birth, place: pick(PLACES).key });
    if (died !== null) p.events.push({ type: "smierc", date: fuzzy(died) || undefined, place: rand() < 0.7 ? pick(PLACES).key : undefined });
    persons.push(p);
    return p;
  };

  const full = () => persons.length >= target;

  const addUnion = (a: GenPerson | null, b: GenPerson | null, year: number, orderA = 1, orderB = 1, type = "malzenstwo"): GenUnion => {
    const u: GenUnion = {
      key: `gu${String(unions.length + 1).padStart(4, "0")}`,
      a: a?.key ?? null,
      b: b?.key ?? null,
      orderA,
      orderB,
      type,
      events: type === "malzenstwo" && rand() < 0.8 ? [{ type: "slub", date: fuzzy(year) || undefined, place: pick(PLACES).key }] : [],
      children: [],
    };
    if (a) a.married = true;
    if (b) b.married = true;
    unions.push(u);
    return u;
  };

  const haveChildren = (u: GenUnion, mother: GenPerson | null, father: GenPerson | null, family: number, startYear: number) => {
    const count = Math.min(pick([0, 1, 1, 2, 2, 2, 3, 3, 4, 5, 6]), target - persons.length);
    let year = startYear + between(1, 2);
    const motherEnd = mother ? Math.min(mother.born + 42, mother.died ?? 9999) : year + 15;
    for (let i = 0; i < count && year <= motherEnd && year <= CURRENT_YEAR - 1 && !full(); i++) {
      const twins = rand() < 0.03 ? 2 : 1;
      for (let t = 0; t < twins && !full(); t++) {
        const child = addPerson(rand() < 0.5 ? "M" : "K", family, year, u.key);
        const adopted = !father && !mother ? false : rand() < 0.02;
        u.children.push({ child: child.key, birthOrder: u.children.length + 1, ...(adopted ? { relation: "adoptowane" } : {}) });
        queue.push(child);
      }
      year += between(1, 4);
    }
  };

  // Założyciele: kilka par z różnych rodów, urodzonych 1790–1820.
  let familyCounter = 0;
  for (let f = 0; f < 6; f++) {
    const fam = familyCounter++;
    const husband = addPerson("M", fam, between(1790, 1820), null);
    const wife = addPerson("K", familyCounter++, husband.born + between(-2, 6), null);
    wife.surname = SURNAMES[fam % SURNAMES.length]![1];
    wife.birthSurname = SURNAMES[(fam + 1) % SURNAMES.length]![1];
    const u = addUnion(husband, wife, husband.born + between(20, 28));
    haveChildren(u, wife, husband, fam, husband.born + 22);
  }

  let head = 0;
  while (head < queue.length && !full()) {
    const p = queue[head++]!;
    if (p.married || (p.died !== null && p.died - p.born < 18) || p.born > CURRENT_YEAR - 20) continue;
    const r = rand();
    if (r < 0.2) continue; // bez związku
    const marriageYear = p.born + between(19, 30);
    if (marriageYear > CURRENT_YEAR - 1) continue;

    if (p.sex === "K" && rand() < 0.05) {
      // Nieznany ojciec.
      const u = addUnion(p, null, marriageYear, 1, 1, "nieznany");
      haveChildren(u, p, null, p.family, marriageYear);
      continue;
    }

    // Małżonek: zwykle spoza drzewa; czasem ktoś z drzewa (kuzyni, łączenie rodów).
    let spouse: GenPerson | null = null;
    if (rand() < 0.12) {
      spouse =
        persons.find(
          (o) =>
            o.sex !== p.sex &&
            !o.married &&
            o.parentsUnion &&
            o.parentsUnion !== p.parentsUnion &&
            Math.abs(o.born - p.born) <= 4 &&
            o.family !== p.family,
        ) ?? null;
    }
    if (!spouse) {
      if (full()) break;
      const fam = familyCounter++;
      spouse = addPerson(p.sex === "M" ? "K" : "M", fam, p.born + between(-4, 4), null);
    }
    const [husband, wife] = p.sex === "M" ? [p, spouse] : [spouse, p];
    wife.birthSurname ??= wife.surname;
    wife.surname = SURNAMES[husband.family % SURNAMES.length]![1];
    const u = addUnion(husband, wife, marriageYear, 1, 1, rand() < 0.06 ? "nieformalny" : "malzenstwo");
    const firstDeath = Math.min(husband.died ?? 9999, wife.died ?? 9999);
    if (rand() < 0.05 && firstDeath > marriageYear + 8) {
      u.end = "rozwod";
      u.events.push({ type: "rozwod", date: String(marriageYear + between(3, 8)) });
    } else if (firstDeath < 9999) u.end = "smierc";
    haveChildren(u, wife, husband, husband.family, marriageYear);

    // Wdowiec / wdowa: drugi związek.
    const survivor = husband.died !== null && (wife.died ?? 9999) > husband.died ? wife : wife.died !== null && (husband.died ?? 9999) > wife.died ? husband : null;
    const widowYear = Math.min(husband.died ?? 9999, wife.died ?? 9999);
    if (survivor && rand() < 0.35 && widowYear < CURRENT_YEAR - 2 && widowYear - survivor.born < 55 && !full()) {
      const fam = familyCounter++;
      const second = addPerson(survivor.sex === "M" ? "K" : "M", fam, survivor.born + between(-6, 6), null);
      const [h2, w2] = survivor.sex === "M" ? [survivor, second] : [second, survivor];
      const u2 = addUnion(h2, w2, widowYear + between(1, 3), survivor === h2 ? 2 : 1, survivor === w2 ? 2 : 1);
      haveChildren(u2, w2, h2, h2.family, widowYear + 2);
    }
  }

  const me = [...persons].reverse().find((p) => p.parentsUnion && p.born >= 1960 && p.born <= 1990) ?? persons[persons.length - 1]!;
  return {
    $comment: "WYGENEROWANE (src/lib/seed/large.ts) — fikcyjne drzewo do testów wydajności.",
    settings: { me_person_id: me.key, family_name: "Duże drzewo testowe" },
    places: PLACES.map((p) => ({ ...p })),
    persons: persons.map((p) => ({
      key: p.key,
      givenNames: p.givenNames,
      surname: p.surname,
      ...(p.birthSurname && p.birthSurname !== p.surname ? { birthSurname: p.birthSurname } : {}),
      sex: p.sex,
      events: p.events.map((e) => Object.fromEntries(Object.entries(e).filter(([, v]) => v !== undefined))),
    })),
    unions: unions.map((u) => ({ ...u, events: u.events.map((e) => Object.fromEntries(Object.entries(e).filter(([, v]) => v !== undefined))) })),
    guardianships: [],
    links: [],
    citations: [],
  } as unknown as SampleFixture;
}
