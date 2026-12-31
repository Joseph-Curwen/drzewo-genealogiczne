import type { Certainty } from "@/lib/curiosities/model";
import { sortKey, type FuzzyDate } from "@/lib/dates";
import type { MediaItem } from "@/lib/media/model";
import { normalizeSearch, searchTerms } from "@/lib/search/normalize";
import { plainText } from "./text";

/** Opowieść na osi czasu rodziny albo rozdział kroniki (oba przychodzą z folderu badań). */
export type StoryKind = "opowiesc" | "rozdzial";
export type StoryPerson = { id: string; name: string };
/** `n` = numer pliku w tekście („[plik 2]”). */
export type StoryFile = { n: number; media: MediaItem };
export type Story = {
  id: string;
  number: string;
  kind: StoryKind;
  title: string;
  date: FuzzyDate | null;
  body: string;
  source: string | null;
  certainty: Certainty;
  persons: StoryPerson[];
  files: StoryFile[];
};
/** Opowieść w karcie osoby: sam tytuł, data i link. */
export type StoryRef = Pick<Story, "id" | "number" | "kind" | "title" | "date">;

/** Kolejność rozdziałów: „R2” przed „R10”. */
const collator = new Intl.Collator("pl", { numeric: true });
export const byNumber = (a: { number: string }, b: { number: string }) => collator.compare(a.number, b.number);
/** Oś czasu: od najdawniejszych, bez daty na końcu. */
export const byDate = (a: StoryRef, b: StoryRef) => {
  const [x, y] = [sortKey(a.date) ?? Infinity, sortKey(b.date) ?? Infinity];
  return x === y ? byNumber(a, b) : x < y ? -1 : 1;
};

/** Adres opowieści (oś czasu) albo rozdziału (kronika). */
export const storyUrl = (s: Pick<Story, "kind" | "number">) => (s.kind === "rozdzial" ? `/kronika/${encodeURIComponent(s.number)}` : `/os-czasu#${encodeURIComponent(s.number)}`);

/** Szukanie w opowieściach: każde słowo w tytule, treści, źródle, dacie albo nazwisku (bez polskich znaków). */
export function filterStories(stories: Story[], query: string): Story[] {
  const terms = searchTerms(query);
  if (!terms.length) return stories;
  return stories.filter((s) => {
    const text = normalizeSearch([s.number, s.title, plainText(s.body), s.source, s.date?.year, s.date?.year2, ...s.persons.map((p) => p.name)].filter(Boolean).join(" "));
    return terms.every((t) => text.includes(t));
  });
}

/** Opowieści pogrupowane według dziesięcioleci („lata 1880.”); bez daty — na końcu jako null. */
export function byDecade(stories: Story[]): { decade: number | null; items: Story[] }[] {
  const out: { decade: number | null; items: Story[] }[] = [];
  for (const s of [...stories].sort(byDate)) {
    const decade = s.date?.year ? Math.floor(s.date.year / 10) * 10 : null;
    const last = out.at(-1);
    if (last && last.decade === decade) last.items.push(s);
    else out.push({ decade, items: [s] });
  }
  return out;
}
