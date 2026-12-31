import type { GenerationRange } from "./generations";
import type { TreeViewFilter } from "./view";

/*
  Widok drzewa w adresie strony: gałąź albo nazwisko, liczba pokoleń, kolory czworga dziadków i wybrana osoba.
  Link wysłany rodzinie otwiera drzewo tak samo ustawione; u odbiorcy nic nie zapisuje się na urządzeniu.
  Czyste funkcje — te same po stronie serwera (odczyt adresu) i przeglądarki (budowanie linku).
*/

export type SharedView = {
  filter: TreeViewFilter | null;
  range: GenerationRange | null;
  /** Osoba, której czworo dziadków ma kolory. */
  colors: string | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALL = "w";
const count = (n: number | null) => (n === null ? ALL : String(n));
const toCount = (s: string | undefined): number | null | undefined => (s === ALL ? null : s !== undefined && /^\d{1,2}$/.test(s) ? Number(s) : undefined);

/** Parametry adresu dla widoku (i wybranej osoby). Odsłonięte krok po kroku plakietki nie wchodzą do linku. */
export function viewParams(view: SharedView, personId: string | null = null): [string, string][] {
  const out: [string, string][] = [];
  if (personId) out.push(["osoba", personId]);
  if (view.filter?.kind === "galaz") out.push(["galaz", view.filter.personId]);
  if (view.filter?.kind === "nazwisko") out.push(["nazwisko", view.filter.key]);
  if (view.range) out.push(["pokolenia", `${view.range.personId}:${count(view.range.up)}:${count(view.range.down)}`]);
  if (view.colors) out.push(["kolory", view.colors]);
  return out;
}

/** Względny adres drzewa z tym widokiem, np. `/drzewo?osoba=…&nazwisko=…`. */
export function viewHref(view: SharedView, personId: string | null = null): string {
  const query = new URLSearchParams(viewParams(view, personId)).toString();
  return query ? `/drzewo?${query}` : "/drzewo";
}

/** Widok z parametrów adresu; null, gdy adres żadnego nie niesie. Błędne wartości są pomijane. */
export function viewFromParams(get: (key: string) => string | null | undefined): SharedView | null {
  const id = (key: string) => {
    const v = get(key);
    return v && UUID.test(v) ? v.toLowerCase() : null;
  };
  const branch = id("galaz");
  const surname = get("nazwisko");
  const filter: TreeViewFilter | null = branch ? { kind: "galaz", personId: branch } : surname && surname.length <= 200 ? { kind: "nazwisko", key: surname } : null;
  const [who, up, down] = (get("pokolenia") ?? "").split(":");
  const upN = toCount(up);
  const downN = toCount(down);
  const range: GenerationRange | null =
    who && UUID.test(who) && upN !== undefined && downN !== undefined && !(upN === null && downN === null) ? { personId: who.toLowerCase(), up: upN, down: downN, open: [] } : null;
  const colors = id("kolory");
  return filter || range || colors ? { filter, range, colors } : null;
}
