/*
  Tło historyczne osi czasu: okresy i wydarzenia z historii ziem polskich, które widać w życiorysach
  (wojny, powstania, zmiany państwa). Stała lista — bez danych z bazy. Czysta logika rozmieszczenia podpisów.
*/

export type HistoryKind = "epoka" | "wydarzenie";
export type HistoryPeriod = { key: string; label: string; from: number; /** Ostatni rok włącznie; null = trwa. */ to: number | null; kind: HistoryKind };

export const HISTORY: HistoryPeriod[] = [
  { key: "rp1", label: "I Rzeczpospolita", from: 1569, to: 1795, kind: "epoka" },
  { key: "zabory", label: "Zabory", from: 1795, to: 1918, kind: "epoka" },
  { key: "rp2", label: "II Rzeczpospolita", from: 1918, to: 1939, kind: "epoka" },
  { key: "okupacja", label: "Okupacja", from: 1939, to: 1945, kind: "epoka" },
  { key: "prl", label: "Polska Ludowa", from: 1945, to: 1989, kind: "epoka" },
  { key: "rp3", label: "III Rzeczpospolita", from: 1989, to: null, kind: "epoka" },

  { key: "potop", label: "Potop szwedzki", from: 1655, to: 1660, kind: "wydarzenie" },
  { key: "polnocna", label: "Wojna północna", from: 1700, to: 1721, kind: "wydarzenie" },
  { key: "rozbiory", label: "Rozbiory", from: 1772, to: 1795, kind: "wydarzenie" },
  { key: "napoleon", label: "Księstwo Warszawskie", from: 1807, to: 1815, kind: "wydarzenie" },
  { key: "listopadowe", label: "Powstanie listopadowe", from: 1830, to: 1831, kind: "wydarzenie" },
  { key: "wiosna", label: "Wiosna Ludów", from: 1848, to: 1849, kind: "wydarzenie" },
  { key: "styczniowe", label: "Powstanie styczniowe", from: 1863, to: 1864, kind: "wydarzenie" },
  { key: "ww1", label: "I wojna światowa", from: 1914, to: 1918, kind: "wydarzenie" },
  { key: "bolszewicka", label: "Wojna polsko-bolszewicka", from: 1919, to: 1921, kind: "wydarzenie" },
  { key: "ww2", label: "II wojna światowa", from: 1939, to: 1945, kind: "wydarzenie" },
  { key: "stan-wojenny", label: "Stan wojenny", from: 1981, to: 1983, kind: "wydarzenie" },
  { key: "ue", label: "Polska w Unii Europejskiej", from: 2004, to: 2004, kind: "wydarzenie" },
];

export type PlacedPeriod = HistoryPeriod & {
  /** Położenie w pikselach od początku osi (rok `min`). */
  x: number;
  width: number;
  /** Wiersz podpisu (epoki zawsze 0; wydarzenia 0…) albo null, gdy podpis się nie mieści — zostaje sam pasek i dymek. */
  lane: number | null;
  /** „1914–1918”, „od 1989”, „2004”. */
  years: string;
};

export const periodYears = (p: Pick<HistoryPeriod, "from" | "to">) => (p.to == null ? `od ${p.from}` : p.to === p.from ? String(p.from) : `${p.from}–${p.to}`);

/**
 * Okresy widoczne na osi [min, max] z położeniem i wierszem podpisu. Podpis epoki mieści się w jej pasku albo znika;
 * podpis wydarzenia może wystawać w prawo, a wydarzenia nachodzące na siebie idą do kolejnych wierszy (najwyżej `lanes`).
 * `textWidth` — szerokość podpisu w pikselach.
 */
export function placeHistory(min: number, max: number, px: number, textWidth: (label: string) => number, lanes = 3, list = HISTORY): { eras: PlacedPeriod[]; events: PlacedPeriod[]; lanes: number } {
  const clip = (p: HistoryPeriod) => {
    const from = Math.max(p.from, min);
    // Epoka kończy się w roku, w którym zaczyna się następna; wydarzenie obejmuje cały swój ostatni rok.
    const to = Math.min(p.to == null ? max : p.kind === "epoka" ? p.to : p.to + 1, max);
    return to > from || (p.to === p.from && p.from >= min && p.from < max) ? { x: (from - min) * px, width: Math.max((to - from) * px, 2) } : null;
  };
  const eras: PlacedPeriod[] = [];
  const events: PlacedPeriod[] = [];
  const ends: number[] = [];
  for (const p of [...list].sort((a, b) => a.from - b.from || (a.key < b.key ? -1 : 1))) {
    const box = clip(p);
    if (!box) continue;
    if (p.kind === "epoka") {
      eras.push({ ...p, ...box, lane: textWidth(p.label) <= box.width - 8 ? 0 : null, years: periodYears(p) });
      continue;
    }
    // Podpis wydarzenia to nazwa i lata.
    const extent = Math.max(box.width, textWidth(`${p.label} ${periodYears(p)}`) + 10);
    let lane: number | null = ends.findIndex((end) => end <= box.x);
    if (lane === -1) lane = ends.length < lanes ? ends.length : null;
    if (lane != null) ends[lane] = box.x + extent + 6;
    events.push({ ...p, ...box, lane, years: periodYears(p) });
  }
  return { eras, events, lanes: ends.length };
}
