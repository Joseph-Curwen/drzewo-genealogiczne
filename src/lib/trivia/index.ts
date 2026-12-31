import { formatPl, type FuzzyDate } from "@/lib/dates";
import { displayName, lifeSpan, plural } from "@/lib/persons/format";
import type { TreeData, TreePerson, TreeUnion } from "@/lib/tree/model";

/*
  „Ciekawostka na dziś” / „Czy wiesz, że…” — krótkie zdania wyliczone z danych drzewa (czysta funkcja, bez bazy).

  Zasady:
  - tylko to, co wynika z danych na pewno: rekordy wyłącznie z dat dokładnych i tylko, gdy nikt inny nie może być lepszy;
    data chrztu nie udaje daty urodzenia, a pochówku — śmierci (`substitute`);
  - bez spraw drażliwych: rozwody, adopcje, nieznani rodzice, wcześnie zmarłe dzieci; o osobach żyjących
    tylko urodziny, rocznice ślubu i zestawienia ogólne;
  - imion i miejsc nie odmieniamy (nie da się tego zrobić pewnie) — zdania układane tak, by stały w mianowniku.
*/

export type TriviaLink = { label: string; href: string; /** Osoba do pokazania wprost na płótnie (bez zmiany strony). */ personId?: string };
export type Trivia = { id: string; kind: string; text: string; link: TriviaLink };
/** Dzień kalendarzowy u oglądającego. */
export type Day = { year: number; month: number; day: number };

type Exact = Day;
type Range = { lo: number; hi: number };

const MONTHS = ["stycznia", "lutego", "marca", "kwietnia", "maja", "czerwca", "lipca", "sierpnia", "września", "października", "listopada", "grudnia"];

export const today = (now = new Date()): Day => ({ year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() });

/** Pełna, dokładna data (dzień, miesiąc, rok). */
function fullDate(d: FuzzyDate | null | undefined): Exact | null {
  return d && d.qualifier === "dokladna" && d.month && d.day ? { year: d.year, month: d.month, day: d.day } : null;
}

/** Ile pełnych lat minęło między datami — przedział, gdy brakuje dnia lub miesiąca. null = data przybliżona albo jej brak. */
function yearsBetween(a: FuzzyDate | null | undefined, b: FuzzyDate | null | undefined): Range | null {
  if (!a || !b || a.qualifier !== "dokladna" || b.qualifier !== "dokladna" || b.year < a.year) return null;
  const n = b.year - a.year;
  if (a.month && b.month && a.month !== b.month) return b.month > a.month ? { lo: n, hi: n } : { lo: n - 1, hi: n - 1 };
  if (a.month && b.month && a.day && b.day) return b.day >= a.day ? { lo: n, hi: n } : { lo: n - 1, hi: n - 1 };
  return { lo: Math.max(0, n - 1), hi: n };
}

const yearsText = (n: number) => `${n} ${plural(n, "rok", "lata", "lat")}`;
const passes = (n: number) => plural(n, "mija", "mijają", "mija");
const about = (r: Range) => (r.lo === r.hi ? yearsText(r.hi) : `ok. ${yearsText(r.hi)}`);

/** Jedyny niekwestionowany rekordzista: jego najmniejszy możliwy wynik jest większy od największego możliwego u innych. */
function winner<T>(items: { item: T; range: Range }[]): { item: T; range: Range } | null {
  const sorted = [...items].sort((a, b) => b.range.lo - a.range.lo);
  const top = sorted[0];
  return top && sorted.length > 1 && sorted.slice(1).every((x) => x.range.hi < top.range.lo) ? top : null;
}

function withYears(p: TreePerson): string {
  const span = lifeSpan({ birth: p.birth?.date ?? null, death: p.death?.date ?? null, hasDeath: p.hasDeath });
  return span ? `${displayName(p)} (${span})` : displayName(p);
}

const personLink = (p: TreePerson): TriviaLink => ({ label: "Pokaż osobę", href: `/drzewo?osoba=${p.id}`, personId: p.id });
const pairLink = (a: TreePerson, b: TreePerson): TriviaLink => ({ label: "Zobacz, co ich łączy", href: `/pokrewienstwo?kto=${a.id}&dla=${b.id}` });

export function triviaFacts(tree: TreeData, now: Day): Trivia[] {
  const out: Trivia[] = [];
  const add = (kind: string, key: string, text: string, link: TriviaLink) => out.push({ id: `${kind}:${key}`, kind, text, link });
  const person = new Map(tree.persons.map((p) => [p.id, p]));
  const nowDate: FuzzyDate = { qualifier: "dokladna", ...now };
  const birthOf = (p: TreePerson) => (p.birth && !p.birth.substitute ? p.birth.date : null);
  const deathOf = (p: TreePerson) => (p.death && !p.death.substitute ? p.death.date : null);
  const named = (p: TreePerson) => p.givenNames.length > 0;

  const couples = tree.unions.flatMap((u: TreeUnion) => {
    const a = u.partnerA ? person.get(u.partnerA) : undefined;
    const b = u.partnerB ? person.get(u.partnerB) : undefined;
    return a && b && u.type === "malzenstwo" ? [{ u, a, b }] : [];
  });
  const together = couples.filter((c) => c.u.endReason !== "rozwod" && c.u.endReason !== "separacja");

  // ——— Rocznice: dziś i okrągłe w tym roku ———
  const isToday = (d: Exact) => d.month === now.month && d.day === now.day && d.year < now.year;
  const isRound = (year: number) => now.year - year >= 100 && (now.year - year) % 25 === 0;
  for (const p of tree.persons.filter(named)) {
    const birth = birthOf(p);
    const b = fullDate(birth);
    if (b && isToday(b)) {
      const n = now.year - b.year;
      if (p.living && n <= 100) add("dzis", `ur:${p.id}`, `Dziś urodziny: ${displayName(p)} — ${yearsText(n)}.`, personLink(p));
      else add("dzis", `ur:${p.id}`, `Dziś ${passes(n)} ${yearsText(n)} od narodzin: ${withYears(p)}.`, personLink(p));
    } else if (birth?.qualifier === "dokladna" && isRound(birth.year) && !p.living) {
      add("rocznica", `ur:${p.id}`, `W tym roku mija ${yearsText(now.year - birth.year)} od narodzin: ${displayName(p)} (${formatPl(birth)}).`, personLink(p));
    }
    const d = fullDate(deathOf(p));
    if (d && isToday(d)) {
      const n = now.year - d.year;
      add("dzis", `zm:${p.id}`, `Dziś ${passes(n)} ${yearsText(n)} od śmierci: ${withYears(p)}.`, personLink(p));
    }
  }
  for (const { u, a, b } of together) {
    const pair = `${displayName(a)} i ${displayName(b)}`;
    const s = fullDate(u.start);
    if (s && isToday(s)) {
      const n = now.year - s.year;
      add("dzis", `sl:${u.id}`, `Dziś ${passes(n)} ${yearsText(n)} od ślubu: ${pair}.`, personLink(a));
    } else if (u.start?.qualifier === "dokladna" && isRound(u.start.year)) {
      add("rocznica", `sl:${u.id}`, `W tym roku mija ${yearsText(now.year - u.start.year)} od ślubu: ${pair} (${formatPl(u.start)}).`, personLink(a));
    }
  }

  // ——— Rekordy ———
  const lives = tree.persons.flatMap((p) => {
    const range = yearsBetween(birthOf(p), p.living ? nowDate : deathOf(p));
    return range ? [{ item: p, range }] : [];
  });
  const longest = winner(lives);
  if (longest && !longest.item.living) {
    add("rekord", "wiek", `Najdłuższe życie wśród osób ze znanymi datami: ${withYears(longest.item)} — ${about(longest.range)}.`, personLink(longest.item));
  }

  const marriages = couples.flatMap((c) => {
    const divorced = !together.includes(c);
    const deaths = [c.a, c.b].filter((p) => p.hasDeath);
    // Koniec: rozwód albo pierwsza śmierć; gdy któraś z dat jest nieznana — małżeństwo pomijamy.
    const ends = deaths.map(deathOf);
    if (!divorced && ends.some((e) => !e)) return [];
    const end = divorced
      ? c.u.end
      : ends.length
        ? ends.reduce((x, y) => (x!.year * 100 + (x!.month ?? 0) <= y!.year * 100 + (y!.month ?? 0) ? x : y))
        : c.a.living && c.b.living
          ? nowDate
          : null;
    const range = yearsBetween(c.u.start, end);
    return range ? [{ item: { ...c, divorced, lasting: !divorced && !deaths.length }, range }] : [];
  });
  const bond = winner(marriages);
  if (bond && !bond.item.divorced) {
    const { a, b, u, lasting } = bond.item;
    add(
      "rekord",
      "malzenstwo",
      `Najdłuższe małżeństwo wśród par ze znanymi datami: ${displayName(a)} i ${displayName(b)} — ${about(bond.range)}${lasting ? " i nadal trwa" : ""} (ślub: ${formatPl(u.start)}).`,
      personLink(a),
    );
  }

  const births = tree.persons.flatMap((p) => {
    const d = birthOf(p);
    return d && named(p) && (d.qualifier === "dokladna" || d.qualifier === "ok") ? [{ p, d }] : [];
  });
  if (births.length > 1) {
    const first = births.reduce((x, y) => (y.d.year < x.d.year ? y : x));
    const lastYear = Math.max(...births.map((x) => x.d.year));
    if (births.filter((x) => x.d.year === first.d.year).length === 1) {
      add("rekord", "najstarsza-data", `Najwcześniejsza znana data urodzenia w drzewie to ${formatPl(first.d)}: ${displayName(first.p)}.`, personLink(first.p));
    }
    const gap = lastYear - first.d.year;
    if (gap >= 50) {
      add(
        "drzewo",
        "rozpietosc",
        `Między najstarszą a najmłodszą osobą ze znaną datą urodzenia jest w drzewie ${first.d.qualifier === "ok" ? "ok. " : ""}${yearsText(gap)} różnicy.`,
        { label: "Zobacz oś czasu", href: "/os-czasu?widok=paski" },
      );
    }
  }

  // ——— Rodziny ———
  const partners = new Map(tree.unions.map((u) => [u.id, [u.partnerA, u.partnerB].filter((x): x is string => !!x)]));
  const childrenOf = new Map<string, Set<string>>();
  for (const c of tree.children) {
    for (const id of partners.get(c.unionId) ?? []) childrenOf.set(id, (childrenOf.get(id) ?? new Set()).add(c.childId));
  }
  for (const p of tree.persons.filter((x) => named(x) && !x.living)) {
    const kids = childrenOf.get(p.id)?.size ?? 0;
    if (kids >= 4) add("rodzina", `dzieci:${p.id}`, `${withYears(p)} ma w drzewie ${kids} ${plural(kids, "dziecko", "dzieci", "dzieci")}.`, personLink(p));
    const weddings = couples.filter((c) => c.a.id === p.id || c.b.id === p.id).length;
    // Wzmianka tylko wtedy, gdy żadne z małżeństw nie skończyło się rozwodem.
    if (weddings >= 3 && together.filter((c) => c.a.id === p.id || c.b.id === p.id).length === weddings) {
      add("rodzina", `malzenstwa:${p.id}`, `${withYears(p)} ma w drzewie ${weddings} ${plural(weddings, "małżeństwo", "małżeństwa", "małżeństw")}.`, personLink(p));
    }
  }

  // Bliźnięta: ten sam biologiczny związek rodziców i ta sama pełna data urodzenia.
  const byBirth = new Map<string, TreePerson[]>();
  const bioParents = new Map<string, string[]>();
  for (const c of tree.children) {
    if (c.relation !== "biologiczne") continue;
    bioParents.set(c.childId, [...(bioParents.get(c.childId) ?? []), ...(partners.get(c.unionId) ?? [])]);
    const p = person.get(c.childId);
    const b = p && named(p) ? fullDate(birthOf(p)) : null;
    if (p && b) byBirth.set(`${c.unionId}|${b.year}-${b.month}-${b.day}`, [...(byBirth.get(`${c.unionId}|${b.year}-${b.month}-${b.day}`) ?? []), p]);
  }
  const multiples = new Set<string>();
  for (const [key, group] of byBirth) {
    if (group.length < 2) continue;
    group.forEach((p) => multiples.add(p.id));
    if (group.length > 3) continue;
    const list = group.map(displayName);
    add(
      "rodzina",
      `bliznieta:${key}`,
      `${list.slice(0, -1).join(", ")} i ${list.at(-1)} to ${group.length === 2 ? "bliźnięta" : "trojaczki"} (data urodzenia: ${formatPl(birthOf(group[0]!))}).`,
      personLink(group[0]!),
    );
  }

  // Ten sam dzień urodzin (różne lata).
  const byDay = new Map<string, TreePerson[]>();
  for (const p of tree.persons.filter(named)) {
    const b = fullDate(birthOf(p));
    if (b && !multiples.has(p.id)) byDay.set(`${b.month}-${b.day}`, [...(byDay.get(`${b.month}-${b.day}`) ?? []), p]);
  }
  for (const [key, group] of byDay) {
    if (group.length !== 2) continue;
    const [m, d] = key.split("-").map(Number);
    const [a, b] = group as [TreePerson, TreePerson];
    add("rodzina", `urodziny:${key}`, `${displayName(a)} i ${displayName(b)} mają urodziny tego samego dnia: ${d} ${MONTHS[m! - 1]}.`, pairLink(a, b));
  }

  // Małżonkowie ze wspólnym przodkiem (tylko pary nieżyjące).
  const ancestors = (id: string) => {
    const seen = new Set<string>();
    const queue = [id];
    while (queue.length) {
      for (const p of bioParents.get(queue.pop()!) ?? []) {
        if (!seen.has(p)) {
          seen.add(p);
          queue.push(p);
        }
      }
    }
    return seen;
  };
  for (const { u, a, b } of together) {
    if (a.living || b.living || !named(a) || !named(b)) continue;
    const ofA = ancestors(a.id);
    if ([...ancestors(b.id)].some((x) => ofA.has(x))) {
      add("rodzina", `krewni:${u.id}`, `${displayName(a)} i ${displayName(b)} — małżeństwo, a zarazem krewni: mają wspólnych przodków.`, pairLink(a, b));
    }
  }

  // ——— Imiona, miejsca, zajęcia, przydomki ———
  const top = (values: string[]) => {
    const count = new Map<string, number>();
    for (const v of values) count.set(v, (count.get(v) ?? 0) + 1);
    const max = Math.max(0, ...count.values());
    return { max, names: [...count].filter(([, n]) => n === max).map(([v]) => v).sort((x, y) => x.localeCompare(y, "pl")) };
  };
  for (const [sex, label] of [["K", "żeńskie"], ["M", "męskie"]] as const) {
    const t = top(tree.persons.filter((p) => p.sex === sex && named(p)).map((p) => p.givenNames[0]!));
    if (t.max >= 2 && t.names.length === 1) {
      add("drzewo", `imie:${sex}`, `Najczęstsze imię ${label} w drzewie to ${t.names[0]} — ${t.max} ${plural(t.max, "osoba", "osoby", "osób")}.`, {
        label: "Pokaż te osoby",
        href: `/osoby?q=${encodeURIComponent(t.names[0]!)}`,
      });
    }
  }
  const places = top(tree.persons.flatMap((p) => (p.birth?.place && !p.birth.substitute ? [p.birth.place] : [])));
  if (places.max >= 3 && places.names.length === 1) {
    add("drzewo", "miejsce", `Najczęstsze miejsce urodzenia w drzewie to ${places.names[0]} — ${places.max} ${plural(places.max, "osoba", "osoby", "osób")}.`, {
      label: "Zobacz na mapie",
      href: "/mapa",
    });
  }
  for (const p of tree.persons.filter((x) => named(x) && !x.living)) {
    if (p.occupation) add("zajecie", p.id, `W drzewie jest ${p.occupation}: ${withYears(p)}.`, personLink(p));
    if (p.nickname) add("przydomek", p.id, `${withYears(p)} — przydomek: „${p.nickname}”.`, personLink(p));
  }
  return out;
}

/** Prosty, powtarzalny skrót tekstu (FNV-1a z domieszaniem) — kolejność „losowa”, ale tego samego dnia zawsze ta sama. */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Ciekawostki w kolejności na dany dzień: pierwsza = „Ciekawostka na dziś”, kolejne po „Następna”. Tego samego dnia
 * wszyscy widzą to samo. Dzisiejsze rocznice zawsze na początku; dalej rodzaje na przemian (np. nie pięć zajęć z rzędu).
 */
export function dailyTrivia(tree: TreeData, day: Day): Trivia[] {
  const seed = `${day.year}-${day.month}-${day.day}`;
  const mixed = triviaFacts(tree, day)
    .map((t) => ({ t, h: hash(`${seed}|${t.id}`) }))
    .sort((a, b) => a.h - b.h || (a.t.id < b.t.id ? -1 : 1));
  const seen = new Map<string, number>();
  return mixed
    .map(({ t }, i) => {
      const round = seen.get(t.kind) ?? 0;
      seen.set(t.kind, round + 1);
      return { t, i, round: t.kind === "dzis" ? -1 : round };
    })
    .sort((a, b) => a.round - b.round || a.i - b.i)
    .map((x) => x.t);
}
