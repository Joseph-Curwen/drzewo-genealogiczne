import { sortKey, type FuzzyDate } from "@/lib/dates";
import type { LayoutInput } from "@/lib/layout";
import type { ProfilePhoto } from "@/lib/media/model";

/*
  Dane całego drzewa przekazywane do przeglądarki (płótno, wyszukiwarka, tryb skupienia).
  Tylko to, co widać na kartach — szczegóły osoby pobiera karta osoby (`/api/osoby/[id]`).
*/

export type Sex = "M" | "K" | "N";

export type TreeFact = {
  date: FuzzyDate | null;
  place: string | null;
  /** Prawdziwego zdarzenia brak — to chrzest zamiast urodzenia albo pochówek zamiast śmierci. */
  substitute?: true;
};

export type TreePerson = {
  id: string;
  givenNames: string[];
  surname: string | null;
  birthSurname: string | null;
  otherSurnames: string[];
  nickname: string | null;
  sex: Sex;
  occupation: string | null;
  /** Urodzenie (albo chrzest, gdy brak urodzenia). */
  birth: TreeFact | null;
  /** Śmierć (albo pochówek, gdy brak śmierci). */
  death: TreeFact | null;
  hasDeath: boolean;
  living: boolean;
  /** Zdjęcie profilowe (miniatura z przycięciem) — na kartach przy dużym przybliżeniu. */
  photo: ProfilePhoto | null;
  /** Liczba ciekawostek o tej osobie — żarówka na karcie (brak pola = żadnej). */
  curiosities?: number;
};

export type TreeUnion = {
  id: string;
  partnerA: string | null;
  partnerB: string | null;
  type: "malzenstwo" | "nieformalny" | "nieznany";
  orderA: number;
  orderB: number;
  endReason: "smierc" | "rozwod" | "separacja" | "brak" | null;
  start: FuzzyDate | null;
  /** Data rozwodu/separacji, a przy końcu przez śmierć — data śmierci partnera, który zmarł pierwszy. */
  end: FuzzyDate | null;
};

export type TreeChild = {
  /** Identyfikator powiązania (union_children.id) — do edycji. */
  id: string;
  unionId: string;
  childId: string;
  relation: "biologiczne" | "adoptowane" | "przysposobione" | "wychowanek";
  isPrimary: boolean;
  birthOrder: number | null;
};

/** „Wychowywane przez” (bez adopcji) — cienka przerywana linia w karcie i trybie skupienia. */
export type TreeGuardianship = { id: string; childId: string; guardianId: string };

export type TreeData = {
  persons: TreePerson[];
  unions: TreeUnion[];
  children: TreeChild[];
  guardianships: TreeGuardianship[];
  familyName: string | null;
  /** Osoba na środku drzewa na starcie, wybrana przez administratora (brak = najmłodsze pokolenie). */
  startPersonId?: string | null;
};

/** `generations` — numery pokoleń z całego drzewa, gdy układamy tylko jego część (`computeGenerations`). */
export function toLayoutInput(tree: TreeData, generations?: Map<string, number>): LayoutInput {
  return {
    persons: tree.persons.map((p) => ({ id: p.id, sex: p.sex, birthKey: sortKey(p.birth?.date), generation: generations?.get(p.id) ?? null })),
    unions: tree.unions.map((u) => ({
      id: u.id,
      partnerA: u.partnerA,
      partnerB: u.partnerB,
      orderA: u.orderA,
      orderB: u.orderB,
      dateKey: sortKey(u.start),
    })),
    children: tree.children.map((c) => ({ unionId: c.unionId, childId: c.childId, isPrimary: c.isPrimary, birthOrder: c.birthOrder })),
  };
}

/** Żyje: ręczne nadpisanie albo brak zdarzenia śmierci i urodzenie mniej niż 110 lat temu (lub brak roku urodzenia). */
export function isLiving(override: boolean | null, birthYear: number | null, hasDeath: boolean, now = new Date()): boolean {
  if (override !== null) return override;
  if (hasDeath) return false;
  return birthYear === null || birthYear > now.getFullYear() - 110;
}
