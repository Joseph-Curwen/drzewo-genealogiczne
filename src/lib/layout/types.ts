/*
  Typy wejścia i wyjścia algorytmu układu drzewa.
  Moduł jest czystym TypeScriptem: bez Reacta, bez bazy, bez losowości — ten sam zbiór danych daje zawsze ten sam obraz.
*/

export type Sex = "M" | "K" | "N";

export type LayoutPersonInput = {
  id: string;
  sex: Sex;
  /** Klucz sortowania daty urodzenia (`sortKey()` z `src/lib/dates`) — rozstrzyga remisy kolejności. */
  birthKey?: number | null;
  /**
   * Numer pokolenia w całym drzewie (`computeGenerations`), gdy układamy tylko jego część: osobne kawałki stają wtedy
   * na wysokości swoich pokoleń, a wiersze zachowują numery.
   */
  generation?: number | null;
};

export type LayoutUnionInput = {
  id: string;
  partnerA: string | null;
  partnerB: string | null;
  /** Który to związek dla partnera A / B (1., 2., …). */
  orderA?: number | null;
  orderB?: number | null;
  /** Klucz sortowania daty ślubu — porządek związków o tym samym numerze. */
  dateKey?: number | null;
};

export type LayoutChildInput = {
  unionId: string;
  childId: string;
  /** Rodzina główna (układ). Druga rodzina (np. biologiczna przy adopcji) jest rysowana przerywaną linią. */
  isPrimary?: boolean | null;
  birthOrder?: number | null;
};

export type LayoutInput = {
  persons: LayoutPersonInput[];
  unions: LayoutUnionInput[];
  children: LayoutChildInput[];
};

export type LayoutOptions = {
  cardWidth: number;
  cardHeight: number;
  /** Szerokość węzła „nieznany” (brakujący rodzic). */
  unknownWidth: number;
  /** Odstęp między partnerami w bloku rodzinnym (tu leży punkt związku). */
  partnerGap: number;
  /** Odstęp między blokami w jednym wierszu. */
  blockGap: number;
  /** Pionowy odstęp między wierszami pokoleń. */
  rowGap: number;
  /** Odstęp między niezależnymi drzewami (osoby bez żadnego powiązania). */
  componentGap: number;
  /** Wysokość „mostka” nad kartą pośrednią (3. i kolejny związek). */
  bridgeHeight: number;
  /** Liczba przebiegów barycentrum (minimalizacja krzyżowań). */
  orderIterations: number;
  /** Liczba rund wyrównywania współrzędnych X. */
  coordIterations: number;
};

export const DEFAULT_LAYOUT_OPTIONS: LayoutOptions = {
  cardWidth: 184,
  cardHeight: 64,
  unknownWidth: 96,
  partnerGap: 40,
  blockGap: 28,
  rowGap: 88,
  componentGap: 120,
  bridgeHeight: 14,
  orderIterations: 12,
  coordIterations: 8,
};

export type Point = [number, number];

export type LayoutNode = {
  /** Id osoby albo `?<id związku>` dla węzła „nieznany”. */
  id: string;
  kind: "person" | "unknown";
  personId: string | null;
  /** Dla węzła „nieznany”: związek, którego brakującego partnera zastępuje. */
  unionId: string | null;
  x: number;
  y: number;
  width: number;
  height: number;
  row: number;
  /** Która z niezależnych części drzewa (0 = największa). */
  component: number;
};

export type LayoutUnion = {
  id: string;
  /** Punkt związku (środek kropki). */
  x: number;
  y: number;
  row: number;
  /** Węzły partnerów (osoby lub „nieznany”), od lewej. */
  nodeIds: string[];
  /** Numer związku („1.”, „2.”) z punktu widzenia partnera, który ma więcej niż jeden związek; null = jedyny związek. */
  label: number | null;
  /** Indeks stylu linii (1 = pierwszy związek, 2 = drugi, …). */
  styleIndex: number;
};

export type LayoutEdge = {
  id: string;
  /** partner: osoba → punkt związku; child: punkt związku → dziecko (rodzina główna); secondary: druga rodzina (przerywana). */
  kind: "partner" | "child" | "secondary";
  unionId: string;
  /** Węzeł po drugiej stronie linii (partner albo dziecko). */
  nodeId: string;
  points: Point[];
  styleIndex: number;
};

export type LayoutRow = {
  index: number;
  /** Górna krawędź kart w tym wierszu. */
  y: number;
  /** Numer pokolenia, licząc od najstarszego w całym drzewie. */
  generation: number;
};

export type LayoutResult = {
  nodes: LayoutNode[];
  unions: LayoutUnion[];
  edges: LayoutEdge[];
  rows: LayoutRow[];
  bounds: { x: number; y: number; width: number; height: number };
};

/** Dane, których nie da się ułożyć (np. osoba jest własnym przodkiem). Komunikat po polsku, `personIds` do wskazania osób. */
export class LayoutError extends Error {
  constructor(
    public readonly code: "cycle" | "generation-loop",
    message: string,
    public readonly personIds: string[],
  ) {
    super(message);
    this.name = "LayoutError";
  }
}
