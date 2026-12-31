"use client";

import { createContext, useContext } from "react";
import type { BranchColors } from "@/lib/tree/branches";
import type { BranchDir } from "@/lib/tree/collapse";
import type { EdgeCount } from "@/lib/tree/generations";
import type { TreePerson } from "@/lib/tree/model";
import type { FocusSet } from "@/lib/tree/relations";

/** Poziom szczegółów karty zależny od powiększenia: daleko (inicjały), średnio (imię, lata), blisko (pełne daty i miejsca). */
export type Lod = "far" | "mid" | "near";

export function lodFor(zoom: number): Lod {
  if (zoom < 0.45) return "far";
  if (zoom >= 1.3) return "near";
  return "mid";
}

export type TreeUi = {
  lod: Lod;
  selectedId: string | null;
  focus: FocusSet | null;
  /** Kliknięte nazwisko: osoby z tym nazwiskiem od urodzenia — z daleka ich karty są wypełnione kolorem. */
  members: Set<string> | null;
  /** Osoby, przy których drzewo jest ucięte (zwinięta gałąź, liczba pokoleń) → ilu przodków i potomków jest schowanych. */
  edges: Map<string, EdgeCount>;
  openEdge: (personId: string, dir: BranchDir) => void;
  /** Żarówka na karcie: profil od razu na ciekawostkach. */
  onCuriosities: (personId: string) => void;
  /** Kolory czterech gałęzi (dziadkowie wybranej osoby). */
  colors: BranchColors | null;
  /** Tryb edycji: uchwyty „+” przy wybranej karcie i przeciąganie do innej osoby. */
  editing: boolean;
  onAdd: (personId: string, kind: "parent" | "partner" | "child" | "sibling") => void;
  onConnectStart: (personId: string, e: React.PointerEvent) => void;
};

export const TreeUiContext = createContext<TreeUi>({
  lod: "mid",
  selectedId: null,
  focus: null,
  members: null,
  edges: new Map(),
  openEdge: () => {},
  onCuriosities: () => {},
  colors: null,
  editing: false,
  onAdd: () => {},
  onConnectStart: () => {},
});
export const useTreeUi = () => useContext(TreeUiContext);

export type PersonNodeData = { person: TreePerson };
export type UnknownNodeData = { label: string };
