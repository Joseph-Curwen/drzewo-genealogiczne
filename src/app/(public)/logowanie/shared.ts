/**
 * Dozwolone cele przekierowania po logowaniu: tylko ścieżki wewnątrz aplikacji. Adres rozbiera ten sam parser, którego
 * używa przeglądarka — sztuczki typu „/<tabulator>/obca.pl” albo „/x/..//obca.pl” wychodzą na jaw jako „//”.
 */
export function safeNext(target: string | undefined | null): string {
  if (!target || !target.startsWith("/") || /[\u0000-\u001f\u007f\\]/.test(target)) return "/";
  try {
    const base = "http://wewnatrz.invalid";
    const url = new URL(target, base);
    if (url.origin !== base || url.pathname.startsWith("//")) return "/";
    return url.pathname + url.search + url.hash;
  } catch {
    return "/";
  }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
