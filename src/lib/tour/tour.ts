import { bloodLine, type TreeIndex } from "@/lib/tree/relations";
import type { TreeData } from "@/lib/tree/model";
import { surnameMembers, surnameOptions, viewPersons } from "@/lib/tree/view";

/*
  Samouczek „Co tu można zobaczyć?”: pięć kafli. „Pokaż” otwiera prawdziwą stronę z już włączoną funkcją, na przykładzie
  dobranym automatycznie z drzewa — nikt nie musi nic ustawiać ani mówić, kim jest.
*/

export const TOUR = [
  {
    key: "czlowiek",
    title: "Poznaj człowieka",
    text: "Zdjęcia, historia życia i ciekawostki o jednej osobie.",
    bar: "To jest profil jednej osoby. Kliknij kogokolwiek na drzewie, żeby otworzyć jego profil.",
  },
  {
    key: "przodkowie",
    title: "Wszyscy przodkowie",
    text: "Rodzice, dziadkowie, pradziadkowie i dalej, w jednym wachlarzu.",
    bar: "To są znani przodkowie osoby w środku. Przyciskiem „Zmień” wybierzesz kogoś innego.",
  },
  {
    key: "potomkowie",
    title: "Wszyscy potomkowie",
    text: "Dzieci, wnuki i prawnuki jednej osoby, bez reszty drzewa.",
    bar: "To są wszyscy potomkowie jednej osoby. Kliknij kogoś i wybierz „Potomkowie”, żeby zobaczyć jego potomków.",
  },
  {
    key: "rodzina",
    title: "Jedna rodzina",
    text: "Z całego drzewa zostaje tylko jedno nazwisko.",
    bar: "To jest jedna rodzina, reszta drzewa jest schowana. Inne nazwisko wybierzesz na dole, przyciskiem „Widok”.",
  },
  {
    key: "ciekawostki",
    title: "Ciekawostki",
    text: "Historie i odkrycia z badań rodzinnych.",
    bar: "Tu są wszystkie ciekawostki. Na drzewie poznasz je po żarówce: kliknij ją, a otworzy się ciekawostka o tej osobie.",
  },
] as const;

export type TourKey = (typeof TOUR)[number]["key"];
export const isTourKey = (x: unknown): x is TourKey => TOUR.some((t) => t.key === x);

/** Ile plików i opowieści ma osoba (liczone w bazie; reszta jest w danych drzewa). */
export type Richness = Map<string, { files: number; stories: number }>;

const byBest = <T extends { id: string; score: number }>(list: T[]) => [...list].sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1))[0] ?? null;

/** Osoba z najbogatszym profilem: ciekawostki, zdjęcie, opowieści, pliki. Żyjący tylko, gdy nie ma nikogo innego. */
export function examplePerson(tree: TreeData, rich: Richness): string | null {
  return (
    byBest(
      tree.persons.map((p) => {
        const { files = 0, stories = 0 } = rich.get(p.id) ?? {};
        const facts = [p.birth?.date, p.death?.date, p.occupation].filter(Boolean).length;
        const score = 3 * Math.min(p.curiosities ?? 0, 3) + (p.photo ? 4 : 0) + 2 * Math.min(stories, 2) + Math.min(files, 4) + facts;
        return { id: p.id, score: p.living ? score - 1000 : score };
      }),
    )?.id ?? null
  );
}

/** Tyle osób mieści się na ekranie tak, żeby widać było, o co chodzi. */
const MAX_DESCENDANTS = 25;
const MAX_FAMILY = 60;

/** Osoba z największą liczbą potomków, która jeszcze mieści się na ekranie; koniecznie z wnukami. */
export function exampleAncestor(tree: TreeData, index: TreeIndex): string | null {
  const list = tree.persons.flatMap((p) => {
    const count = bloodLine(index, p.id, "potomkowie").size;
    const children = new Set((index.ownUnions.get(p.id) ?? []).flatMap((u) => index.children.get(u) ?? [])).size;
    return count > children ? [{ id: p.id, count }] : [];
  });
  const small = list.filter((x) => x.count <= MAX_DESCENDANTS);
  return byBest(small.length ? small.map((x) => ({ id: x.id, score: x.count })) : list.map((x) => ({ id: x.id, score: -x.count })))?.id ?? null;
}

/**
 * Rodzina wybrana przez administratora (`chosen`), jeśli jest w drzewie. Bez wyboru: nazwisko, którego osoby tworzą największą połączoną grupę (rodziny rozsypane na kawałki wyglądają jak błąd).
 */
export function exampleSurname(tree: TreeData, index: TreeIndex, chosen?: string | null): string | null {
  if (chosen && surnameMembers(tree, chosen).size) return chosen;
  const list = surnameOptions(tree).flatMap(({ key }) => {
    const shown = viewPersons(tree, index, { kind: "nazwisko", key });
    if (!shown || shown.size > MAX_FAMILY) return [];
    const left = new Set(shown);
    let largest = 0;
    for (const start of shown) {
      if (!left.delete(start)) continue;
      const group = [start];
      for (let i = 0; i < group.length; i++) {
        const id = group[i]!;
        const near = [
          ...(index.parentUnions.get(id) ?? []).flatMap((u) => index.partners.get(u) ?? []),
          ...(index.ownUnions.get(id) ?? []).flatMap((u) => [...(index.partners.get(u) ?? []), ...(index.children.get(u) ?? [])]),
        ];
        for (const x of near) if (left.delete(x)) group.push(x);
      }
      largest = Math.max(largest, group.length);
    }
    return [{ id: key, score: largest }];
  });
  return byBest(list)?.id ?? null;
}
