/**
 * Normalizacja do wyszukiwania odpornego na polskie znaki:
 * małe litery, rozkład NFD i usunięcie znaków diakrytycznych, ręcznie ł→l (NFD nie rozkłada „ł”).
 * Ta sama reguła działa w bazie: funkcja SQL `drzewo_normalize()` (migracja 0003) liczy `persons.search_text`.
 */
export function normalizeSearch(text: string | null | undefined): string {
  return (text ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/ł/g, "l")
    .replace(/\s+/g, " ")
    .trim();
}

/** Zapytanie → słowa do dopasowania (każde musi wystąpić). */
export function searchTerms(query: string): string[] {
  return normalizeSearch(query)
    .split(" ")
    .filter((w) => w.length > 0)
    .slice(0, 8);
}
