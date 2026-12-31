"use client";

import "@xyflow/react/dist/base.css";
import {
  Background,
  BackgroundVariant,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  useStore,
  ViewportPortal,
  type Node,
  type NodeMouseHandler,
} from "@xyflow/react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useEditOptional } from "@/components/edit/edit-context";
import { FirstPersonButton } from "@/components/edit/first-person";
import { Modal } from "@/components/edit/modal";
import { EditTutorial, tutorialSeen } from "@/components/edit/tutorial";
import type { EditRequest, EditView } from "@/components/edit/person-editor";
import { computeGenerations, computeLayout, LayoutError, type LayoutResult } from "@/lib/layout";
import { displayName, plural } from "@/lib/persons/format";
import { unionSummary } from "@/lib/tree/format";
import { branchColors } from "@/lib/tree/branches";
import { applyCollapse, branchKey, branchPerson, hasDescendants, hiddenByCollapse, type BranchDir } from "@/lib/tree/collapse";
import { cutCounts, cutPersons, type Cut } from "@/lib/tree/cut";
import { hiddenRelatives, openKey, rangePersons, rowLabels, rowSet, type EdgeCount, type GenerationRange } from "@/lib/tree/generations";
import { toLayoutInput, type TreeData } from "@/lib/tree/model";
import { arrowTarget, isArrowKey } from "@/lib/tree/keys";
import { viewHref, type SharedView } from "@/lib/tree/share";
import { NewsNotice } from "@/components/news/news-notice";
import { hiddenByView, startPartner, surnameFocus, surnameMembers, surnameOptions, viewPersons, type TreeViewFilter } from "@/lib/tree/view";
import { bloodLine, buildIndex, FOCUS_LABEL, searchIndex, type FocusKind } from "@/lib/tree/relations";
import { TOUR_URL } from "@/lib/app";
import { kinIndex, pathSet, relationship } from "@/lib/kinship";
import { useCollapsedBranches } from "./collapsed-store";
import { rememberPerson, useBranchColors, useGenerationRange, useMyStart, useOnDevice, useRecentPersons, useRowLabels, useTreeFilter } from "./device-store";
import { lodFor, TreeUiContext, type PersonNodeData, type UnknownNodeData } from "./context";
import { PersonCard } from "./person-card";
import { BranchLegend } from "./branch-legend";
import { MiniTree } from "./mini-tree";
import { cardName, PersonNode, UnknownNode } from "./person-node";
import { RowLabels } from "./row-labels";
import { SearchDialog } from "./search-dialog";
import { SurnameOverlay } from "./surname-overlay";
import { TreeLines } from "./tree-lines";
import { ToolButton } from "./tool-button";
import { TriviaCard } from "./trivia-card";
import { ViewDialog } from "./view-dialog";
import { ViewSwitch } from "./view-switch";

const nodeTypes = { person: PersonNode, unknown: UnknownNode };
const MIN_ZOOM = 0.03;
const MAX_ZOOM = 2.5;
/** Ruch (px) między naciśnięciem a puszczeniem, który nadal liczy się jako kliknięcie / dotknięcie. */
const CLICK_DISTANCE = 8;
/** To samo dla palca (większy rozrzut). */
const TAP_DISTANCE = 14;

type Props = {
  tree: TreeData;
  initialPersonId: string | null;
  initialPath?: { a: string; x: string } | null;
  /** „Co tu można?”: drzewo z już włączoną funkcją (nic nie zapisuje się na urządzeniu) i bez okienek z podpowiedziami. */
  tour?: { cut?: Cut; surname?: string } | null;
  /** Widok z adresu (link wysłany przez kogoś z rodziny): gałąź albo nazwisko, pokolenia, kolory. Nie zapisuje się na urządzeniu. */
  view?: SharedView | null;
};

export function TreeView(props: Props) {
  return (
    <ReactFlowProvider>
      <TreeCanvas {...props} />
    </ReactFlowProvider>
  );
}

/*
  Podpowiedź dla osoby, która widzi drzewo pierwszy raz na tym urządzeniu (localStorage): jak przesuwać i co kliknąć.
  Znika po „Rozumiem” albo po otwarciu pierwszej karty osoby. Na serwerze i przy hydratacji uznajemy ją za widzianą.
*/
const HINT_KEY = "drzewo:podpowiedz-drzewa";
const hintListeners = new Set<() => void>();
let hintMemory = false;
function hintSeen(): boolean {
  try {
    return hintMemory || window.localStorage.getItem(HINT_KEY) === "1";
  } catch {
    return hintMemory;
  }
}
function markHintSeen() {
  hintMemory = true;
  try {
    window.localStorage.setItem(HINT_KEY, "1");
  } catch {
    /* tryb prywatny — zostaje w pamięci */
  }
  hintListeners.forEach((l) => l());
}
function subscribeHint(l: () => void) {
  hintListeners.add(l);
  return () => void hintListeners.delete(l);
}

/** Szerokość karty osoby na komputerze (zgodna z klasami `sm:w-[400px] lg:w-[480px]` w person-card.tsx). */
function subscribeWide(l: () => void) {
  const mq = window.matchMedia("(min-width: 1024px)");
  mq.addEventListener("change", l);
  return () => mq.removeEventListener("change", l);
}
/** „Przodkowie / Dzieci / Potomkowie / Rodzina”, gdy nie mieszczą się na ekranie: na jakiej wysokości stoi osoba (0 = góra, 1 = dół). */
const FOCUS_AT: Record<FocusKind, number> = { przodkowie: 0.72, dzieci: 0.25, potomkowie: 0.25, rodzina: 0.48 };

function usePanelWidth(): number {
  const wide = useSyncExternalStore(subscribeWide, () => window.matchMedia("(min-width: 1024px)").matches, () => false);
  return wide ? 480 : 400;
}

function reducedMotion() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function TreeCanvas({ tree, initialPersonId, initialPath = null, tour = null, view: sharedView = null }: Props) {
  // Zwinięte gałęzie: filtrowanie danych przed układem.
  const [storedCollapsed, setCollapsed] = useCollapsedBranches();
  const personIds = useMemo(() => new Set(tree.persons.map((p) => p.id)), [tree]);
  const collapsedIds = useMemo(() => storedCollapsed.filter((key) => personIds.has(branchPerson(key))), [storedCollapsed, personIds]);
  // „Pokaż tylko…” (gałąź / nazwisko): najpierw wycinamy osoby spoza widoku, potem działa zwijanie.
  const index = useMemo(() => buildIndex(tree), [tree]);
  const onDevice = useOnDevice();
  const [myStart, setMyStart] = useMyStart();
  const me = myStart && personIds.has(myStart) ? myStart : null;
  // „Przodkowie / Dzieci / Potomkowie / Rodzina” z karty osoby: tylko te osoby z całego drzewa. Na ten czas okno „Widok”
  // i zwinięte gałęzie nie działają — wracają po „Pokaż wszystkich”.
  const [focus, setFocus] = useState<Cut | null>(tour?.cut && index.person.has(tour.cut.personId) ? tour.cut : null);
  const cut = useMemo(() => (focus ? cutPersons(index, focus) : null), [index, focus]);
  const [savedFilter, saveFilter] = useTreeFilter();
  const [savedRange, saveRange] = useGenerationRange();
  const [savedColors, saveColors] = useBranchColors();
  /**
   * Widok z adresu: link od kogoś z rodziny albo nazwisko pokazane przez „Co tu można?”. Zastępuje widok zapisany na urządzeniu
   * i niczego na nim nie zmienia, dopóki ktoś sam nie wybierze czegoś w oknie „Widok” — wtedy jego wybór zapisuje się jak zwykle.
   */
  const [linked, setLinked] = useState<(SharedView & { tour: boolean }) | null>(
    tour?.surname != null ? { filter: { kind: "nazwisko", key: tour.surname }, range: null, colors: null, tour: true } : sharedView ? { ...sharedView, tour: false } : null,
  );
  const tourSurname = linked?.tour && linked.filter?.kind === "nazwisko" ? linked.filter.key : null;
  const setFilter = useCallback((next: TreeViewFilter | null) => (linked ? setLinked({ ...linked, filter: next }) : saveFilter(next)), [linked, saveFilter]);
  const setRange = useCallback((next: GenerationRange | null) => (linked ? setLinked({ ...linked, range: next }) : saveRange(next)), [linked, saveRange]);
  const setColorsOf = useCallback((next: string | null) => (linked ? setLinked({ ...linked, colors: next }) : saveColors(next)), [linked, saveColors]);
  const filter = useMemo(() => {
    const wanted = linked ? linked.filter : savedFilter;
    return !focus && wanted && viewPersons(tree, index, wanted) ? wanted : null;
  }, [tree, index, savedFilter, linked, focus]);
  const outside = useMemo(
    () => (cut ? new Set(tree.persons.filter((p) => !cut.shown.has(p.id)).map((p) => p.id)) : hiddenByView(tree, index, filter)),
    [tree, index, filter, cut],
  );
  const base = useMemo(() => applyCollapse(tree, outside), [tree, outside]);
  const surnames = useMemo(() => surnameOptions(tree), [tree]);
  // „Ile pokoleń”: z tego, co zostało, tylko kilka pokoleń wokół jednej osoby (i to, co ktoś dalej odsłonił plakietkami).
  const baseIndex = useMemo(() => (base === tree ? index : buildIndex(base)), [base, tree, index]);
  const storedRange = linked ? linked.range : savedRange;
  const ranged = useMemo(() => (storedRange && !focus ? rangePersons(baseIndex, storedRange) : null), [baseIndex, storedRange, focus]);
  const range = ranged ? storedRange : null;
  const beyond = useMemo(() => new Set(ranged ? base.persons.filter((p) => !ranged.shown.has(p.id)).map((p) => p.id) : []), [base, ranged]);
  const near = useMemo(() => applyCollapse(base, beyond), [base, beyond]);
  const activeCollapsed = useMemo(
    () => (focus ? [] : collapsedIds.filter((key) => !outside.has(branchPerson(key)) && !beyond.has(branchPerson(key)))),
    [collapsedIds, outside, beyond, focus],
  );
  const hidden = useMemo(() => hiddenByCollapse(near, activeCollapsed), [near, activeCollapsed]);
  const visibleTree = useMemo(() => applyCollapse(near, hidden), [near, hidden]);
  /** Zwinięte gałęzie, które faktycznie coś chowają (do „Rozwiń wszystko”). */
  const collapsedShown = useMemo(
    () => activeCollapsed.filter((key) => !hidden.has(branchPerson(key)) && hiddenByCollapse(near, [key]).size > 0),
    [near, activeCollapsed, hidden],
  );
  // Plakietki „+N” tam, gdzie drzewo jest ucięte: na brzegu zakresu pokoleń i przy zwiniętych gałęziach.
  const edges = useMemo(() => {
    if (cut) return cut.edges;
    const out = new Map<string, EdgeCount>();
    if (ranged) for (const [id, count] of hiddenRelatives(baseIndex, ranged.shown, ranged.blood)) if (!hidden.has(id)) out.set(id, count);
    for (const key of collapsedShown) {
      const id = branchPerson(key);
      const up = key !== id;
      const n = [...bloodLine(baseIndex, id, up ? "przodkowie" : "potomkowie")].filter((x) => beyond.has(x) || hidden.has(x)).length;
      if (n) out.set(id, { ...(out.get(id) ?? { up: 0, down: 0 }), [up ? "up" : "down"]: n });
    }
    return out;
  }, [cut, baseIndex, ranged, hidden, beyond, collapsedShown]);
  // Wycinek drzewa: wiersze zachowują numery pokoleń z całego drzewa.
  const generations = useMemo(() => {
    if (visibleTree === tree) return undefined;
    try {
      return computeGenerations(toLayoutInput(tree));
    } catch {
      return undefined; // błędne dane — komunikat pokaże układ całego drzewa
    }
  }, [visibleTree, tree]);

  const computed = useMemo((): { layout: LayoutResult; error: null } | { layout: null; error: LayoutError } => {
    try {
      return { layout: computeLayout(toLayoutInput(visibleTree, generations)), error: null };
    } catch (e) {
      if (e instanceof LayoutError) return { layout: null, error: e };
      throw e;
    }
  }, [visibleTree, generations]);
  const layout = computed.layout;
  const entries = useMemo(() => searchIndex(tree), [tree]);
  const nodeById = useMemo(() => new Map(layout?.nodes.map((n) => [n.id, n]) ?? []), [layout]);

  const [selectedId, setSelectedId] = useState<string | null>(initialPersonId && index.person.has(initialPersonId) ? initialPersonId : null);
  // Ścieżka pokrewieństwa („Kim dla mnie jest?”) — podświetlona, reszta drzewa przygasa.
  const [kinPath, setKinPath] = useState(initialPath && index.person.has(initialPath.a) && index.person.has(initialPath.x) ? initialPath : null);
  const kin = useMemo(() => kinIndex(tree), [tree]);
  const kinRelation = useMemo(() => (kinPath ? (relationship(kin, kinPath.a, kinPath.x)[0] ?? null) : null), [kin, kinPath]);
  const kinFocus = useMemo(() => (kinPath && kinRelation ? pathSet(kin, kinPath.a, kinRelation.path) : null), [kin, kinPath, kinRelation]);
  // Podpisy pokoleń z boku; kliknięte pokolenie wyróżnione, reszta przygasa (numer pokolenia, nie wiersza).
  const [labelsOn, setLabelsOn] = useRowLabels();
  const labels = useMemo(() => (layout ? rowLabels(layout, visibleTree) : []), [layout, visibleTree]);
  const [generation, setGeneration] = useState<number | null>(null);
  const chosenRow = generation === null ? undefined : labels.find((l) => l.generation === generation);
  // Kliknięte nazwisko (podpis z daleka): ta rodzina wyraźna, reszta przygaszona.
  const [surname, setSurname] = useState<string | null>(null);
  const family = useMemo(() => {
    const focus = surname === null ? null : surnameFocus(visibleTree, buildIndex(visibleTree), surname);
    return focus ? { focus, members: surnameMembers(visibleTree, surname!) } : null;
  }, [visibleTree, surname]);
  // Kolory czworga dziadków wybranej osoby.
  const colorsOf = linked ? linked.colors : savedColors;
  const colors = useMemo(() => (colorsOf && index.person.has(colorsOf) ? branchColors(tree, index, colorsOf) : null), [tree, index, colorsOf]);
  const [searchOpen, setSearchOpen] = useState(false);
  /** Okno „Widok”: otwarte zwykle albo z karty osoby (od razu pokolenia tej osoby). */
  const [viewOpen, setViewOpen] = useState<{ who: string | null; toGenerations: boolean } | null>(null);
  const [hoverUnion, setHoverUnion] = useState<string | null>(null);
  const wrapper = useRef<HTMLDivElement>(null);
  const tap = useRef<{ id: number; x: number; y: number; t: number } | null>(null);
  const tapClickUntil = useRef(0);
  const edit = useEditOptional();
  const editing = !!edit?.editing;
  const [editRequest, setEditRequest] = useState<EditRequest | null>(null);
  /** Ile razy otwarto kartę i czy ostatnio żarówką (od razu na ciekawostkach). */
  const [opened, setOpened] = useState({ n: 0, toCuriosities: false });
  const requestEdit = useCallback((personId: string, view: EditView) => {
    setSelectedId(personId);
    setEditRequest((r) => ({ view, nonce: (r?.nonce ?? 0) + 1 }));
  }, []);
  // Samouczek edycji: sam przy pierwszym wejściu w edycję na tym urządzeniu, potem z przycisku „?”.
  // (Na serwerze i przy hydratacji `editing` jest false, więc odczyt localStorage przy montowaniu nie psuje hydratacji.)
  const hintDone = useSyncExternalStore(subscribeHint, hintSeen, () => true);
  const panelWidth = usePanelWidth();
  useEffect(() => {
    if (selectedId && !hintDone) markHintSeen();
  }, [selectedId, hintDone]);
  // „Ostatnio oglądane” w wyszukiwarce: każda otwarta karta osoby.
  const recent = useRecentPersons();
  useEffect(() => {
    if (selectedId) rememberPerson(selectedId);
  }, [selectedId]);
  const [tutorial, setTutorial] = useState<"auto" | "open" | "closed">(() => (tutorialSeen() ? "closed" : "auto"));
  const onAdd = useCallback((personId: string, kind: "parent" | "partner" | "child" | "sibling") => requestEdit(personId, { k: "add", kind }), [requestEdit]);

  // Przeciąganie od osoby do osoby (tryb edycji) → wybór: związek albo relacja rodzic–dziecko.
  const [drag, setDrag] = useState<{ from: string; x0: number; y0: number; x: number; y: number } | null>(null);
  const [connect, setConnect] = useState<{ from: string; to: string } | null>(null);
  const onConnectStart = useCallback((personId: string, e: React.PointerEvent) => {
    const box = wrapper.current?.getBoundingClientRect();
    if (!box) return;
    e.preventDefault();
    const x = e.clientX - box.left;
    const y = e.clientY - box.top;
    setDrag({ from: personId, x0: x, y0: y, x, y });
  }, []);
  useEffect(() => {
    if (!drag) return;
    const move = (e: PointerEvent) => {
      const box = wrapper.current?.getBoundingClientRect();
      if (box) setDrag((d) => (d ? { ...d, x: e.clientX - box.left, y: e.clientY - box.top } : d));
    };
    const from = drag.from;
    const up = (e: PointerEvent) => {
      const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>(".react-flow__node-person");
      const to = el?.dataset.id;
      setDrag(null);
      if (to && to !== from) setConnect({ from, to });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
  }, [drag?.from]); // eslint-disable-line react-hooks/exhaustive-deps

  // Po zapisie układ liczy się od nowa — krótka animacja przejścia kart (bez niej przy „ogranicz ruch”).
  const prevTree = useRef(tree);
  useEffect(() => {
    if (prevTree.current === tree) return;
    prevTree.current = tree;
    const el = wrapper.current;
    if (!el || reducedMotion()) return;
    el.classList.add("drzewo-anim");
    const t = setTimeout(() => el.classList.remove("drzewo-anim"), 400);
    return () => clearTimeout(t);
  }, [tree]);
  const rf = useReactFlow();
  const lod = useStore((s) => lodFor(s.transform[2]));

  const generationSet = useMemo(() => {
    const l = generation === null ? undefined : labels.find((x) => x.generation === generation);
    return layout && l ? rowSet(layout, l.row) : null;
  }, [layout, labels, generation]);
  const focused = useMemo(() => kinFocus ?? generationSet ?? family?.focus ?? null, [kinFocus, generationSet, family]);
  /** Członkowie klikniętej rodziny — tylko gdy to ona jest teraz wyróżniona. */
  const members = family && focused === family.focus ? family.members : null;
  const pickSurname = useCallback((key: string) => {
    setKinPath(null);
    setGeneration(null);
    setSurname((s) => (s === key ? null : key));
  }, [setSurname]);
  /** Podpisy z daleka: przy wyróżnieniu tylko jego osoby, przy klikniętym nazwisku tylko to nazwisko. */
  const labelled = useMemo(() => {
    const only = members ?? focused?.persons;
    return !layout ? [] : only ? layout.nodes.filter((n) => n.personId && only.has(n.personId)) : layout.nodes;
  }, [layout, members, focused]);

  // Po zwinięciu/rozwinięciu układ liczy się od nowa — osoba, którą kliknięto, zostaje w tym samym miejscu ekranu.
  const anchor = useRef<{ id: string; sx: number; sy: number } | null>(null);
  const pendingCenter = useRef<string | null>(null);
  const pendingFit = useRef(false);
  /** Po „Przodkowie / Dzieci / …”: kamera pokazuje wynik. */
  const pendingCut = useRef(false);
  /** Po zmianie widoku lub osoby startowej: kamera wraca na start (licznik — także gdy układ się nie zmienił). */
  const pendingStart = useRef(false);
  const [startAsked, setStartAsked] = useState(0);
  /** Rozwija (plakietka „+N”, przycisk w karcie) albo zwija przodków lub potomków osoby. */
  const toggleBranch = useCallback(
    (personId: string, dir: BranchDir) => {
      const n = nodeById.get(personId);
      if (n) {
        const vp = rf.getViewport();
        anchor.current = { id: personId, sx: (n.x + n.width / 2) * vp.zoom + vp.x, sy: (n.y + n.height / 2) * vp.zoom + vp.y };
      }
      const key = branchKey(personId, dir);
      if (focus) return setFocus({ ...focus, open: [...focus.open, openKey(personId, dir)] });
      if (collapsedIds.includes(key)) setCollapsed(collapsedIds.filter((k) => k !== key));
      else if (range && edges.get(personId)?.[dir === "gora" ? "up" : "down"]) setRange({ ...range, open: [...range.open, openKey(personId, dir)] });
      else setCollapsed([...collapsedIds, key]);
    },
    [nodeById, rf, focus, collapsedIds, setCollapsed, range, setRange, edges],
  );
  /**
   * Osoba ukryta (np. wybrana w wyszukiwarce): poza widokiem → znów całe drzewo; poza zakresem pokoleń → te same pokolenia,
   * ale wokół niej; w zwiniętej gałęzi → rozwinięcie.
   */
  const revealInView = useCallback(
    (personId: string) => {
      if (!hidden.has(personId) && !outside.has(personId) && !beyond.has(personId)) return false;
      if (outside.has(personId)) setFilter(null);
      if (range && (outside.has(personId) || beyond.has(personId))) setRange({ ...range, personId, open: [] });
      const open = collapsedIds.filter((c) => !hiddenByCollapse(tree, [c]).has(personId));
      if (open.length < collapsedIds.length) setCollapsed(open);
      return true;
    },
    [hidden, outside, beyond, range, collapsedIds, setCollapsed, setFilter, setRange, tree],
  );
  /** To samo, gdy na drzewie są tylko „Potomkowie: …” itp.: wraca zwykły widok (jeśli i on ją chowa, odsłania ją efekt niżej). */
  const reveal = useCallback(
    (personId: string) => {
      if (!focus) return revealInView(personId);
      if (!outside.has(personId)) return false;
      setFocus(null);
      setCollapsed(collapsedIds.filter((c) => !hiddenByCollapse(tree, [c]).has(personId)));
      return true;
    },
    [focus, outside, revealInView, collapsedIds, setCollapsed, tree],
  );

  // Osoba zniknęła z drzewa (usunięta, cofnięte dodanie) → zamknięcie karty.
  if (selectedId && !index.person.has(selectedId)) setSelectedId(null);
  if (focus && !index.person.has(focus.personId)) setFocus(null);
  if (kinPath && (!index.person.has(kinPath.a) || !index.person.has(kinPath.x))) setKinPath(null);

  // „Wychowywane przez”: cienka przerywana linia, gdy wybrano dziecko/opiekuna albo w trybie skupienia.
  const guardLines = useMemo(() => {
    const out: { id: string; x1: number; y1: number; x2: number; y2: number }[] = [];
    for (const g of tree.guardianships) {
      const show = selectedId === g.childId || selectedId === g.guardianId || focus || (focused && focused.persons.has(g.childId) && focused.persons.has(g.guardianId));
      const a = nodeById.get(g.guardianId);
      const b = nodeById.get(g.childId);
      if (!show || !a || !b) continue;
      out.push({ id: g.id, x1: a.x + a.width / 2, y1: a.y + a.height, x2: b.x + b.width / 2, y2: b.y });
    }
    return out;
  }, [tree.guardianships, selectedId, focus, focused, nodeById]);

  const nodes = useMemo<Node[]>(
    () =>
      layout?.nodes.map((n) =>
        n.kind === "person"
          ? ({
              id: n.id,
              type: "person",
              position: { x: n.x, y: n.y },
              width: n.width,
              height: n.height,
              data: { person: index.person.get(n.personId!)! },
              draggable: false,
              connectable: false,
              ariaLabel: displayName(index.person.get(n.personId!)!),
            } satisfies Node<PersonNodeData>)
          : ({
              id: n.id,
              type: "unknown",
              position: { x: n.x, y: n.y },
              width: n.width,
              height: n.height,
              data: { label: "nieznany" },
              draggable: false,
              connectable: false,
              focusable: false,
            } satisfies Node<UnknownNodeData>),
      ) ?? [],
    [layout, index],
  );
  // Wybrana karta nad sąsiednimi, żeby jej obwódka i poświata nie chowały się pod nimi (pozostałe obiekty bez zmian).
  const shownNodes = useMemo(() => nodes.map((n) => (n.id === selectedId ? { ...n, zIndex: 5 } : n)), [nodes, selectedId]);

  // Adres strony odzwierciedla wybraną osobę (?osoba=…) — można go wysłać rodzinie.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (selectedId) url.searchParams.set("osoba", selectedId);
    else url.searchParams.delete("osoba");
    if (kinPath) url.searchParams.set("sciezka", `${kinPath.a},${kinPath.x}`);
    else url.searchParams.delete("sciezka");
    if (url.href !== window.location.href) window.history.replaceState(window.history.state, "", url);
  }, [selectedId, kinPath]);

  const centerOn = useCallback(
    (personId: string, opts: { zoom?: number; animate?: boolean; card?: boolean; lower?: boolean; at?: number; also?: string[]; beside?: string | null } = {}) => {
      const n = nodeById.get(personId);
      if (!n) return;
      const el = wrapper.current;
      let zoom = opts.zoom ?? Math.max(rf.getZoom(), 0.9);
      let cx = n.x + n.width / 2;
      // Para na środku: tylko gdy małżonek stoi tuż obok; na wąskim ekranie tak, żeby zmieściły się obie karty.
      const b = opts.beside ? nodeById.get(opts.beside) : undefined;
      if (b && b.row === n.row && Math.abs(b.x - n.x) < 2 * n.width) {
        cx = (n.x + b.x + b.width) / 2;
        if (b.x < n.x) cx = (b.x + n.x + n.width) / 2;
        zoom = Math.min(zoom, ((el?.clientWidth ?? 1000) - 24) / (Math.abs(b.x - n.x) + n.width));
      }
      // `also` — osoby, które mają się zmieścić razem z nią (rodzice bywają daleko w bok); gdy się nie da, zostaje ona.
      const others = (opts.also ?? []).flatMap((id) => nodeById.get(id) ?? []);
      if (others.length) {
        const all = [n, ...others];
        const left = Math.min(...all.map((x) => x.x));
        const right = Math.max(...all.map((x) => x.x + x.width));
        const room = (el?.clientWidth ?? 1000) - 24;
        zoom = Math.max(Math.min(zoom, room / (right - left)), Math.min(zoom, 0.45));
        const reach = Math.max(0, (room / zoom - n.width) / 2);
        cx = Math.min(Math.max((left + right) / 2, cx - reach), cx + reach);
      }
      const h = el?.clientHeight ?? 800;
      const phone = (el?.clientWidth ?? 1000) < 640;
      // Na telefonie karta osoby zasłania dół ekranu — osoba ląduje w górnej części płótna.
      // Na starcie osoba stoi niżej, żeby było widać przodków.
      const card = opts.card ?? true;
      // `at` — na jakiej części wysokości ekranu ma stanąć osoba (telefon: karta schowana do paska).
      const dy = opts.at !== undefined ? (h * (0.5 - opts.at)) / zoom : phone && card ? (h / 2 - h * 0.18) / zoom : opts.lower ? -(h * 0.18) / zoom : 0;
      // Na komputerze karta zajmuje prawą część ekranu — przesuwamy osobę w lewo.
      const dx = card && !phone && (el?.clientWidth ?? 0) > 900 ? panelWidth / 2 / zoom : 0;
      void rf.setCenter(cx + dx, n.y + n.height / 2 + dy, {
        zoom,
        duration: opts.animate === false || reducedMotion() ? 0 : 350,
      });
    },
    [nodeById, rf, panelWidth],
  );

  const select = useCallback(
    (id: string, move: boolean, toCuriosities = false) => {
      setSelectedId(id);
      setOpened((o) => ({ n: o.n + 1, toCuriosities }));
      setHoverUnion(null);
      if (reveal(id)) pendingCenter.current = id;
      else if (move) centerOn(id);
    },
    [centerOn, reveal],
  );
  const onCuriosities = useCallback((id: string) => select(id, (wrapper.current?.clientWidth ?? 1000) < 640, true), [select]);

  const ui = useMemo(
    () => ({ lod, selectedId, focus: focused, members, edges, openEdge: toggleBranch, onCuriosities, colors, editing, onAdd, onConnectStart }),
    [lod, selectedId, focused, members, edges, toggleBranch, onCuriosities, colors, editing, onAdd, onConnectStart],
  );

  /** Cały wycinek na ekranie, jeśli zostaje czytelny (w miejscu, którego nie zajmują karta osoby, przyciski i podpisy pokoleń). */
  const fitWhole = useCallback(() => {
    const el = wrapper.current;
    if (!layout || !el) return false;
    const [w, h] = [el.clientWidth, el.clientHeight];
    const phone = w < 640;
    const [left, right] = phone ? [12, w - 12] : [170, w - 64 - (selectedId ? panelWidth + 12 : 0)];
    const [top, bottom] = [phone ? 90 : 68, h - (phone && selectedId ? 110 : phone ? 76 : 24)];
    const b = layout.bounds;
    const zoom = Math.min((right - left) / b.width, (bottom - top) / b.height, 1);
    if (zoom < (phone ? 0.6 : 0.5)) return false;
    void rf.setViewport({ x: (left + right) / 2 - (b.x + b.width / 2) * zoom, y: (top + bottom) / 2 - (b.y + b.height / 2) * zoom, zoom }, { duration: 0 });
    return true;
  }, [layout, rf, selectedId, panelWidth]);
  /** „Przodkowie / Dzieci / …”: całość albo osoba tak, żeby było widać tych, o których chodzi. */
  const showCut = useCallback(() => {
    if (!focus || fitWhole()) return;
    const parents = focus.kind === "przodkowie" ? (index.parentUnions.get(focus.personId) ?? []).flatMap((u) => index.partners.get(u) ?? []) : [];
    centerOn(focus.personId, { zoom: (wrapper.current?.clientWidth ?? 1000) < 640 ? 0.7 : 0.8, at: FOCUS_AT[focus.kind], also: parents, card: !!selectedId, animate: false });
  }, [focus, fitWhole, selectedId, index, centerOn]);

  // Nowy układ (zwinięcie / rozwinięcie): utrzymanie kotwicy albo przejście do osoby, która właśnie się pojawiła.
  useEffect(() => {
    const a = anchor.current;
    anchor.current = null;
    const n = a ? nodeById.get(a.id) : undefined;
    if (a && n) {
      const { zoom } = rf.getViewport();
      void rf.setViewport({ x: a.sx - (n.x + n.width / 2) * zoom, y: a.sy - (n.y + n.height / 2) * zoom, zoom });
    }
    if (pendingCut.current) {
      pendingCut.current = false;
      showCut();
    }
    const pc = pendingCenter.current;
    if (pc && nodeById.has(pc)) {
      pendingCenter.current = null;
      centerOn(pc, selectedId ? {} : { card: false });
    }
  }, [nodeById, rf, centerOn, showCut, selectedId]);
  const clearFocus = () => {
    if (!focus) return;
    pendingCenter.current = selectedId ?? focus.personId;
    setFocus(null);
  };

  const fitPath = useCallback(() => {
    if (!kinFocus) return false;
    const ids = [...kinFocus.persons].filter((id) => nodeById.has(id));
    if (!ids.length) return false;
    void rf.fitView({ nodes: ids.map((id) => ({ id })), padding: 0.2, maxZoom: 1.1, duration: 0 });
    return true;
  }, [kinFocus, nodeById, rf]);
  useEffect(() => {
    if (pendingFit.current && fitPath()) pendingFit.current = false;
  }, [fitPath]);

  // Start: osoba z „Zacznij ode mnie” (to urządzenie) → wybrana przez administratora → środek najmłodszego (dolnego) wiersza.
  // Przy widoku jednej gałęzi — osoba, której to gałąź. Nikt nie jest na drzewie wyróżniony: ze strony korzysta cała rodzina.
  const startPerson = useMemo(() => {
    const persons = layout?.nodes.filter((n) => n.kind === "person") ?? [];
    if (!persons.length) return null;
    const chosen = [range?.personId, filter?.kind === "galaz" ? filter.personId : null, me, tree.startPersonId].find((id) => id && nodeById.has(id));
    if (chosen) return { id: chosen, partner: startPartner(visibleTree, chosen), lower: !hasDescendants(visibleTree, chosen) };
    const lastRow = Math.max(...persons.map((n) => n.row));
    const row = persons.filter((n) => n.row === lastRow);
    const mid = row.reduce((s, n) => s + n.x + n.width / 2, 0) / row.length;
    const id = row.reduce((best, n) => (Math.abs(n.x + n.width / 2 - mid) < Math.abs(best.x + best.width / 2 - mid) ? n : best)).id;
    return { id, partner: null, lower: true };
  }, [layout, nodeById, visibleTree, filter, range, me, tree.startPersonId]);

  const showStart = useCallback(() => {
    const el = wrapper.current;
    // Samouczek, „Jedna rodzina”: cała rodzina albo jej najstarsi przodkowie u góry.
    if (tourSurname !== null && layout) {
      if (fitWhole()) return;
      const oldest = layout.nodes.filter((n) => n.personId && n.component === 0).sort((a, b) => a.row - b.row || a.x - b.x)[0];
      if (oldest) return centerOn(oldest.id, { zoom: 0.8, at: 0.25, card: false, animate: false });
    }
    // Mały wycinek drzewa mieści się cały i pozostaje czytelny — nie trzeba nic przesuwać.
    if ((filter || range) && layout && el && Math.min(el.clientWidth / layout.bounds.width, el.clientHeight / layout.bounds.height) * 0.84 >= 0.6) {
      void rf.fitView({ padding: 0.08, maxZoom: 1, duration: 0 });
    } else if (startPerson) {
      // Telefon: 100% — przy 85% podpisy kart miały poniżej 10 px.
      centerOn(startPerson.id, { zoom: window.innerWidth < 640 ? 1 : 0.85, animate: false, card: false, lower: startPerson.lower, beside: startPerson.partner });
    } else void rf.fitView({ padding: 0.1, duration: 0 });
  }, [filter, range, layout, rf, startPerson, centerOn, tourSurname, fitWhole]);
  useEffect(() => {
    if (!pendingStart.current) return;
    pendingStart.current = false;
    showStart();
  }, [showStart, startAsked]);
  // Wybrana albo właśnie dodana osoba spoza widoku (np. krewny o innym nazwisku) — wracamy do całego drzewa, żeby było ją
  // widać. Dodany krewny o pokolenie dalej niż zakres: odsłaniamy tylko ten krok.
  const knownIds = useRef(personIds);
  useEffect(() => {
    const added = [...personIds].filter((id) => !knownIds.current.has(id) && (outside.has(id) || beyond.has(id)));
    const lost = selectedId && (outside.has(selectedId) || beyond.has(selectedId)) ? selectedId : null;
    if (focus && (added.length || lost)) {
      // Najpierw wraca zwykły widok; to, co i on chowa, odsłoni następny przebieg.
      pendingCenter.current = selectedId;
      setFocus(null);
      return;
    }
    knownIds.current = personIds;
    if (!added.length && !lost) return;
    pendingCenter.current = selectedId;
    if ([...added, ...(lost ? [lost] : [])].some((id) => outside.has(id))) setFilter(null);
    if (!range || !ranged) return;
    const steps = added.flatMap((id) => {
      const parentOf = (index.ownUnions.get(id) ?? []).flatMap((u) => index.children.get(u) ?? []).find((x) => ranged.shown.has(x));
      const childOf = (index.parentUnions.get(id) ?? []).flatMap((u) => index.partners.get(u) ?? []).find((x) => ranged.shown.has(x));
      return parentOf ? [openKey(parentOf, "gora")] : childOf ? [openKey(childOf, "dol")] : [];
    });
    if (steps.length) setRange({ ...range, open: [...range.open, ...steps] });
    else if (lost) setRange({ ...range, personId: lost, open: [] });
  }, [selectedId, personIds, outside, beyond, focus, range, ranged, index, setFilter, setRange]);
  const askStart = () => {
    pendingStart.current = true;
    setStartAsked((n) => n + 1);
  };
  const changeView = (nextFilter: TreeViewFilter | null, nextRange: GenerationRange | null) => {
    setViewOpen(null);
    setFocus(null);
    setKinPath(null);
    setGeneration(null);
    setSurname(null);
    if (linked) {
      // Własny wybór kończy widok z linku: zapisuje się na urządzeniu jak zwykle. Samo „pokaż wszystkich” wraca do widoku z urządzenia.
      setLinked(null);
      if (nextFilter || nextRange) {
        saveFilter(nextFilter);
        saveRange(nextRange);
        if (!linked.tour) saveColors(linked.colors);
      }
    } else {
      setFilter(nextFilter);
      setRange(nextRange);
    }
    // Powrót do całego drzewa z otwartą kartą: zostajemy przy tej osobie. Nowy widok: karta nie zasłania wyniku.
    if (!nextFilter && !nextRange && selectedId) pendingCenter.current = selectedId;
    else {
      setSelectedId(null);
      askStart();
    }
  };
  /** Nowa gałąź / nazwisko: liczba pokoleń zostaje, o ile jej osoba jest w tym widoku (gałąź — wokół osoby z gałęzi). */
  const changeFilter = (next: TreeViewFilter | null) => {
    if (!next || !range || viewPersons(tree, index, next)?.has(range.personId)) return changeView(next, next ? range : null);
    changeView(next, next.kind === "galaz" ? { ...range, personId: next.personId, open: [] } : null);
  };
  const changeRange = (next: GenerationRange | null) => changeView(next && outside.has(next.personId) ? null : filter, next);

  // Pierwsze ustawienie kamery. Ustawienia z urządzenia (zwinięte gałęzie, widok, „Zacznij ode mnie”) znamy dopiero po
  // hydratacji, a React Flow bywa gotowy wcześniej albo później — ustawiamy, gdy jest jedno i drugie.
  const flowReady = useRef(false);
  const placeRef = useRef(() => {});
  useEffect(() => {
    placeRef.current = () => {
      if (kinFocus && !pendingFit.current && fitPath()) return;
      if (selectedId && nodeById.has(selectedId)) centerOn(selectedId, { zoom: 1, animate: false });
      else if (focus) showCut();
      else showStart();
    };
  });
  const onInit = useCallback(() => {
    flowReady.current = true;
    placeRef.current();
  }, []);
  useEffect(() => {
    if (!onDevice) return;
    // Link ?osoba= do osoby ukrytej (zwinięta gałąź, inny widok) — odsłonięcie przy wejściu.
    // Jednorazowo, dopiero po hydratacji: ustawienia z urządzenia nie są znane wcześniej.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (initialPersonId && !focus && revealInView(initialPersonId)) pendingCenter.current = initialPersonId;
    // Ścieżka pokrewieństwa: rozwinięcie gałęzi, które ją zasłaniają, i powrót do całego drzewa.
    const path = kinFocus ? [...kinFocus.persons] : [];
    if (path.some((id) => hidden.has(id) || outside.has(id) || beyond.has(id))) {
      setFilter(null);
      setRange(null);
      setCollapsed(collapsedIds.filter((c) => !path.some((id) => hiddenByCollapse(tree, [c]).has(id))));
      pendingFit.current = true;
    }
    if (flowReady.current) placeRef.current();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onDevice]);

  const onNodeClick: NodeMouseHandler = useCallback(
    (_, node) => {
      if (node.type !== "person") return;
      const phone = (wrapper.current?.clientWidth ?? 1000) < 640;
      select(node.id, phone);
    },
    [select],
  );

  // Skróty: Ctrl+F / ⌘F (zamiast wyszukiwania przeglądarki) lub „/” — wyszukiwarka; Esc — zamknięcie karty / wyłączenie skupienia;
  // strzałki — od wybranej osoby do rodzica, dziecka albo sąsiedniej karty w wierszu.
  const shownIndex = useMemo(() => (visibleTree === tree ? index : buildIndex(visibleTree)), [visibleTree, tree, index]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName));
      if ((e.key === "f" || e.key === "F" || e.code === "KeyF") && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        setSearchOpen(true);
      } else if (e.key === "/" && !typing) {
        e.preventDefault();
        setSearchOpen(true);
      } else if (e.key === "Escape" && !typing && !searchOpen) {
        if (kinPath) setKinPath(null);
        else if (generation !== null) setGeneration(null);
        else if (surname !== null) setSurname(null);
        else if (focus) clearFocus();
        else setSelectedId(null);
      } else if (isArrowKey(e.key) && selectedId && !typing && !searchOpen && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        // Nie w oknach, zakładkach, suwakach i oglądaniu zdjęć — tam strzałki mają własne znaczenie.
        if (e.target instanceof Element && e.target.closest('[role="dialog"], [role="tablist"], [role="listbox"], [role="slider"], [role="radiogroup"]')) return;
        if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
        const next = arrowTarget(shownIndex, nodeById, selectedId, e.key);
        e.preventDefault();
        if (next) select(next, true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [focus, searchOpen, kinPath, generation, surname, selectedId, shownIndex, nodeById, select]); // eslint-disable-line react-hooks/exhaustive-deps

  if (computed.error) {
    const names = computed.error.personIds.map((id) => (index.person.get(id) ? displayName(index.person.get(id)!) : id));
    return (
      <div className="mx-auto max-w-xl p-6">
        <p role="alert" className="rounded-[var(--radius-card)] bg-danger-soft px-4 py-3 text-danger">
          {computed.error.message}
          {names.length ? <span className="mt-1 block font-medium">{names.join(", ")}</span> : null}
        </p>
        <p className="mt-3 text-sm text-muted">
          Lista wszystkich osób jest dostępna w zakładce{" "}
          <a href="/osoby" className="text-accent underline">
            Osoby
          </a>
          .
        </p>
      </div>
    );
  }
  if (!layout || !layout.nodes.length) {
    return (
      <div className="m-6 rounded-[var(--radius-card)] border border-dashed border-border px-4 py-8 text-center text-muted">
        <p>W drzewie nie ma jeszcze żadnych osób.</p>
        {editing ? <FirstPersonButton onCreated={(id) => setSelectedId(id)} /> : null}
      </div>
    );
  }

  /** Przycisk w karcie: co da się zwinąć albo rozwinąć i ile to osób. */
  const branchState = (id: string, dir: BranchDir): { state: "open" | "collapsed"; count: number } | null => {
    if (focus) return null; // „Potomkowie: …” itp. pokazuje swoje osoby w całości
    const hiddenCount = edges.get(id)?.[dir === "gora" ? "up" : "down"];
    if (hiddenCount) return { state: "collapsed", count: hiddenCount };
    const gone = hiddenByCollapse(visibleTree, [branchKey(id, dir)]);
    const count = [...bloodLine(baseIndex, id, dir === "gora" ? "przodkowie" : "potomkowie")].filter((x) => gone.has(x)).length;
    return count ? { state: "open", count } : null;
  };

  const pad = 600;
  const extent: [[number, number], [number, number]] = [
    [layout.bounds.x - pad, layout.bounds.y - pad],
    [layout.bounds.x + layout.bounds.width + pad, layout.bounds.y + layout.bounds.height + pad],
  ];
  const focusPerson = focus ? index.person.get(focus.personId) : null;

  return (
    <TreeUiContext.Provider value={ui}>
      <div
        ref={wrapper}
        className={`absolute inset-0 ${drag ? "cursor-crosshair select-none" : ""}`}
        data-testid="plotno"
        onPointerDownCapture={(e) => {
          tap.current = e.pointerType !== "mouse" && e.isPrimary ? { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp } : null;
        }}
        onPointerUpCapture={(e) => {
          // Dotknięcie karty palcem: przesuwanie płótna anuluje „kliknięcie” przy najmniejszym ruchu palca,
          // więc stuknięcie rozpoznajemy sami (mały ruch, krótko). Mysz obsługuje onNodeClick.
          const s = tap.current;
          tap.current = null;
          if (!s || s.id !== e.pointerId || e.timeStamp - s.t > 700) return;
          if (Math.hypot(e.clientX - s.x, e.clientY - s.y) > TAP_DISTANCE) return;
          const target = e.target as Element;
          if (target.closest("button, a, input, .nopan")) return;
          const name = target.closest<SVGElement>("[data-nazwisko]")?.dataset.nazwisko;
          if (name) {
            tapClickUntil.current = e.timeStamp + 800;
            pickSurname(name);
            return;
          }
          const id = target.closest<HTMLElement>(".react-flow__node-person")?.dataset.id;
          if (!id) return;
          tapClickUntil.current = e.timeStamp + 800;
          select(id, (wrapper.current?.clientWidth ?? 1000) < 640);
        }}
        onPointerCancelCapture={() => {
          tap.current = null;
        }}
        onClickCapture={(e) => {
          // Kliknięcie, które przeglądarka i tak wyśle po stuknięciu — już obsłużone.
          if (e.timeStamp < tapClickUntil.current && !(e.target as Element).closest("button, a, input, .nopan")) {
            e.stopPropagation();
            tapClickUntil.current = 0;
          }
        }}
        onKeyDown={(e) => {
          if (e.key !== "Enter" && e.key !== " ") return;
          const el = (e.target as HTMLElement).closest<HTMLElement>(".react-flow__node-person");
          const id = el?.dataset.id;
          if (id) {
            e.preventDefault();
            select(id, false);
          }
        }}
      >
        <ReactFlow
          className="drzewo-flow"
          nodes={shownNodes}
          edges={[]}
          nodeTypes={nodeTypes}
          onInit={onInit}
          onNodeClick={onNodeClick}
          onPaneClick={() => setHoverUnion(null)}
          // Prawdziwe kliknięcie myszą/palcem prawie zawsze drgnie o 1–3 px. Przy domyślnym progu 0 px płótno traktuje
          // to jako przesunięcie i gubi kliknięcie (karta osoby się nie otwierała, „+” i kropki związków nie reagowały).
          paneClickDistance={CLICK_DISTANCE}
          nodeClickDistance={CLICK_DISTANCE}
          nodesDraggable={false}
          nodesConnectable={false}
          elementsSelectable={false}
          nodesFocusable
          edgesFocusable={false}
          onlyRenderVisibleElements
          minZoom={MIN_ZOOM}
          maxZoom={MAX_ZOOM}
          translateExtent={extent}
          zoomOnDoubleClick={false}
          proOptions={{ hideAttribution: true }}
          aria-label="Drzewo genealogiczne"
        >
          <Background variant={BackgroundVariant.Dots} gap={22} size={1} />
          <ViewportPortal>
            <TreeLines layout={layout} focus={focused} onUnion={setHoverUnion} guards={guardLines} selectedId={selectedId} far={lod === "far"} />
          </ViewportPortal>
        </ReactFlow>

        {onDevice ? (
          <MiniTree layout={layout} tree={visibleTree} focus={focused?.persons ?? null} colors={colors} selectedId={selectedId} right={selectedId ? panelWidth + 80 : 68} part={!!cut || tourSurname !== null} />
        ) : null}
        {lod === "far" && onDevice ? <SurnameOverlay nodes={labelled} tree={visibleTree} chosen={members ? surname : null} onPick={pickSurname} /> : null}
        {labelsOn && onDevice ? (
          <RowLabels
            labels={labels}
            lod={lod}
            top={colors ? 112 : 58}
            chosen={!kinPath ? generation : null}
            onPick={(g) => {
              setKinPath(null);
              setSurname(null);
              setGeneration(g === generation && !kinPath ? null : g);
            }}
          />
        ) : null}

        {hoverUnion ? <UnionTip layout={layout} unionId={hoverUnion} tree={tree} onClose={() => setHoverUnion(null)} /> : null}

        <div className="pointer-events-none absolute inset-x-3 top-3 z-10 flex items-start gap-2">
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className={`pointer-events-auto flex h-11 ${searchOpen ? "invisible" : ""} min-w-11 items-center gap-2 rounded-[var(--radius-card)] border border-border bg-surface px-3 text-sm text-muted shadow-[var(--shadow-soft)] sm:w-72`}
            aria-label="Szukaj osoby, miejsca, dokumentu"
            aria-keyshortcuts="Control+F Meta+F /"
          >
            <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" className="shrink-0 text-fg">
              <circle cx="11" cy="11" r="6.5" />
              <path d="m16 16 4.5 4.5" />
            </svg>
            <span className="hidden sm:inline">Szukaj…</span>
            <kbd className="ml-auto hidden rounded border border-border px-1.5 text-[11px] sm:inline">Ctrl F</kbd>
          </button>
          {/* Telefon i tablet: w pasku górnym nie ma miejsca na „Co tu można?” — stoi obok lupy, dopóki nie ma tam nic ważniejszego. */}
          {!kinPath && !focus && !chosenRow && !members && !filter && !range && !editing && !collapsedShown.length && !tour ? (
            <Link href={TOUR_URL} className="pointer-events-auto flex h-11 items-center rounded-full border border-border bg-surface px-4 text-sm font-medium text-accent shadow-[var(--shadow-soft)] lg:hidden">
              Co tu można?
            </Link>
          ) : null}
          {collapsedShown.length ? (
            <button
              type="button"
              onClick={() => setCollapsed([])}
              className="pointer-events-auto flex h-11 shrink-0 items-center gap-1.5 rounded-full border border-border bg-surface px-3.5 text-sm font-medium shadow-[var(--shadow-soft)] hover:bg-bg"
            >
              Rozwiń wszystko
              <span className="rounded-full bg-accent-soft px-1.5 text-[12px]" aria-label={`zwinięte gałęzie: ${collapsedShown.length}`}>
                {collapsedShown.length}
              </span>
            </button>
          ) : null}
          {editing ? (
            <div className="pointer-events-auto flex h-11 shrink-0 items-center gap-1 rounded-full border border-border bg-surface px-1 shadow-[var(--shadow-soft)]" role="group" aria-label="Historia zmian">
              <button
                type="button"
                onClick={() => void edit?.undo()}
                disabled={!edit?.stack.undo}
                aria-keyshortcuts="Control+Z"
                title="Cofnij (Ctrl+Z)"
                className="inline-flex h-9 items-center gap-1 rounded-full px-3 text-sm font-medium hover:bg-bg disabled:opacity-40"
              >
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M9 14 4 9l5-5" />
                  <path d="M4 9h10a6 6 0 0 1 0 12h-3" />
                </svg>
                <span className="max-sm:sr-only">Cofnij</span>
              </button>
              <button
                type="button"
                onClick={() => void edit?.redo()}
                disabled={!edit?.stack.redo}
                aria-keyshortcuts="Control+Shift+Z"
                title="Ponów (Ctrl+Shift+Z)"
                className="inline-flex h-9 items-center gap-1 rounded-full px-3 text-sm font-medium hover:bg-bg disabled:opacity-40"
              >
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="m15 14 5-5-5-5" />
                  <path d="M20 9H10a6 6 0 0 0 0 12h3" />
                </svg>
                <span className="max-sm:sr-only">Ponów</span>
              </button>
              <button
                type="button"
                onClick={() => setTutorial("open")}
                title="Jak edytować drzewo?"
                aria-label="Jak edytować drzewo? (samouczek)"
                data-testid="samouczek-otworz"
                className="grid h-9 w-9 place-items-center rounded-full border border-border text-sm font-semibold text-accent hover:bg-bg"
              >
                ?
              </button>
            </div>
          ) : null}
          {kinPath && kinRelation ? (
            // Cały pasek wyłącza podświetlenie (wcześniej napis był linkiem do „Kim dla mnie jest?” — stuknięcie w niego
            // zamiast w mały przycisk wyglądało na telefonie jak „nie da się tego wyłączyć”).
            <div role="status" data-testid="sciezka-pokrewienstwa" className="pointer-events-auto min-w-0">
              <ClearBar onClear={() => setKinPath(null)}>
                {cardName(index.person.get(kinPath.x)!)} — <strong className="font-semibold">{kinRelation.term}</strong>
                <span className="max-sm:hidden"> (dla: {cardName(index.person.get(kinPath.a)!)})</span>
              </ClearBar>
            </div>
          ) : null}
          {!kinPath && !chosenRow && !members && focus && focusPerson ? (
            <div role="status" data-testid="pasek-skupienia" className="pointer-events-auto min-w-0">
              <ClearBar onClear={clearFocus}>
                {FOCUS_LABEL[focus.kind]}: <strong className="font-semibold">{cardName(focusPerson)}</strong>
              </ClearBar>
            </div>
          ) : null}
          {!kinPath && chosenRow ? (
            <div role="status" data-testid="pasek-pokolenia" className="pointer-events-auto min-w-0">
              <ClearBar onClear={() => setGeneration(null)}>
                <strong className="font-semibold">Pokolenie {chosenRow.generation}</strong>
                {chosenRow.years ? <span className="max-sm:hidden"> · ur. {chosenRow.years}</span> : null}
                <span> · {chosenRow.count} {plural(chosenRow.count, "osoba", "osoby", "osób")}</span>
              </ClearBar>
            </div>
          ) : null}
          {members ? (
            <div role="status" data-testid="pasek-nazwiska" className="pointer-events-auto min-w-0">
              <ClearBar
                onClear={() => setSurname(null)}
                action={filter?.kind === "nazwisko" && filter.key === surname ? null : { label: "Tylko to nazwisko", short: "Tylko to", onClick: () => changeFilter({ kind: "nazwisko", key: surname! }) }}
              >
                <strong className="font-semibold">{surnames.find((o) => o.key === surname)?.label}</strong>
                <span className="max-sm:hidden">
                  {" "}
                  · {members.size} {plural(members.size, "osoba", "osoby", "osób")}
                </span>
              </ClearBar>
            </div>
          ) : null}
          {!kinPath && !focus && !chosenRow && !members && (filter || range) ? (
            <div role="status" data-testid="pasek-widoku" className="pointer-events-auto min-w-0">
              <ClearBar onClear={() => changeView(null, null)}>
                {/* Telefon: bez wstępu — zostaje miejsce na samo imię i nazwisko. */}
                <span className="max-sm:hidden">{filter?.kind === "galaz" ? "Tylko gałąź" : filter ? "Tylko nazwisko" : "Pokolenia wokół"}: </span>
                <strong className="font-semibold">
                  {filter?.kind === "nazwisko" ? surnames.find((o) => o.key === filter.key)?.label : cardName(index.person.get(filter?.personId ?? range!.personId)!)}
                </strong>
                {range ? <span className="max-sm:hidden"> · {rangeText(range)}</span> : null}
              </ClearBar>
            </div>
          ) : null}
        </div>
        {/* Nowości od poprzedniej wizyty — w miejscu legendy kolorów; na telefonie ustępuje karcie osoby. */}
        {!colors && !editing && !tour ? (
          <div className={`pointer-events-none absolute top-[62px] left-3 z-10 max-w-[calc(100%-1.5rem)] *:pointer-events-auto ${selectedId ? "max-sm:hidden sm:max-w-[calc(100%-440px)] lg:max-w-[calc(100%-520px)]" : ""}`}>
            <NewsNotice />
          </div>
        ) : null}
        {colors ? (
          <div className={`pointer-events-none absolute left-3 z-10 max-w-[calc(100%-1.5rem)] top-[62px] ${selectedId ? "max-sm:hidden sm:max-w-[calc(100%-440px)] lg:max-w-[calc(100%-520px)]" : ""}`}>
            <BranchLegend colors={colors} persons={index.person} onSelect={(id) => select(id, true)} onClose={() => setColorsOf(null)} />
          </div>
        ) : null}

        <div
          className={`absolute bottom-3 z-10 flex flex-col gap-1.5 transition-[right] ${selectedId ? "right-3 max-sm:hidden sm:right-[424px] lg:right-[504px]" : "right-3"}`}
          role="group"
          aria-label="Widok"
        >
          <ToolButton label="Przybliż" onClick={() => void rf.zoomIn({ duration: reducedMotion() ? 0 : 200 })}>
            +
          </ToolButton>
          <ToolButton label="Oddal" onClick={() => void rf.zoomOut({ duration: reducedMotion() ? 0 : 200 })}>
            −
          </ToolButton>
          <ToolButton label="Całe drzewo" onClick={() => void rf.fitView({ padding: 0.08, duration: reducedMotion() ? 0 : 300 })}>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
            </svg>
          </ToolButton>
        </div>

        <ViewSwitch current="drzewo" personId={selectedId}>
          <button
            type="button"
            onClick={() => setViewOpen({ who: null, toGenerations: false })}
            aria-label="Widok: zacznij ode mnie, pokolenia, kolory gałęzi, jedno nazwisko"
            data-testid="otworz-widok"
            className={`inline-flex h-11 items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-medium shadow-[var(--shadow-soft)] pointer-coarse:h-[50px] ${
              filter || range ? "border-transparent bg-accent text-on-accent" : "border-border bg-surface hover:bg-bg"
            }`}
          >
            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M4 7h16M7 12h10M10 17h4" />
            </svg>
            Widok
          </button>
        </ViewSwitch>

        {selectedId ? (
          <PersonCard
            personId={selectedId}
            opened={opened.n}
            toCuriosities={opened.toCuriosities}
            focusKind={!kinPath && focus?.personId === selectedId ? focus.kind : null}
            onClose={() => setSelectedId(null)}
            onSelect={(id) => select(id, true)}
            onFocus={(kind) => {
              setKinPath(null);
              setGeneration(null);
              setSurname(null);
              if (!kind) return clearFocus();
              pendingCut.current = true;
              setFocus({ personId: selectedId, kind, open: [] });
            }}
            counts={cutCounts(index, selectedId)}
            onCenter={(cardHidden) => centerOn(selectedId, cardHidden ? { at: 0.45 } : {})}
            view={{
              isStart: me === selectedId,
              onStart: () => setMyStart(me === selectedId ? null : selectedId),
              isBranch: filter?.kind === "galaz" && filter.personId === selectedId,
              onBranch: () => changeFilter(filter?.kind === "galaz" && filter.personId === selectedId ? null : { kind: "galaz", personId: selectedId }),
              isRange: range?.personId === selectedId || colorsOf === selectedId,
              onRange: () => setViewOpen({ who: selectedId, toGenerations: true }),
              descendants: branchState(selectedId, "dol"),
              onDescendants: () => toggleBranch(selectedId, "dol"),
              ancestors: branchState(selectedId, "gora"),
              share: () => viewHref({ filter, range, colors: colors?.personId ?? null }, selectedId),
              onAncestors: () => {
                toggleBranch(selectedId, "gora");
                // Telefon: osoba stoi pod górną krawędzią ekranu — schodzi niżej, żeby było widać przodków nad nią.
                const el = wrapper.current;
                if (anchor.current && el && el.clientWidth < 640) anchor.current.sy = el.clientHeight * FOCUS_AT.przodkowie;
              },
            }}
            tree={tree}
            editRequest={editRequest}
            onEditRequest={(view) => requestEdit(selectedId, view)}
            onDeleted={() => setSelectedId(null)}
          />
        ) : null}

        {!hintDone && !selectedId && !editing && !tour ? (
          <div
            role="note"
            data-testid="podpowiedz-drzewa"
            className="absolute bottom-17 left-3 z-10 flex max-w-[calc(100%-5.5rem)] items-center gap-3 rounded-[var(--radius-card)] border border-border bg-surface py-2 pr-2 pl-3.5 text-[13px] shadow-[var(--shadow-card)] sm:max-w-md"
          >
            <p className="min-w-0 flex-1">
              <span className="pointer-coarse:hidden">Przeciągaj drzewo myszą, kółkiem przybliżaj i oddalaj. Kliknij osobę, aby zobaczyć szczegóły; strzałki na klawiaturze przechodzą do rodziców, dzieci i sąsiadów.</span>
              <span className="hidden pointer-coarse:inline">Przesuwaj drzewo palcem, rozsuń dwa palce, żeby przybliżyć. Stuknij osobę, aby zobaczyć szczegóły.</span>
            </p>
            <button type="button" onClick={markHintSeen} className="inline-flex h-9 shrink-0 items-center rounded-full bg-accent px-3.5 text-[13px] font-medium text-on-accent">
              Rozumiem
            </button>
          </div>
        ) : null}

        {/* Ciekawostka — po podpowiedzi pierwszej wizyty; na telefonie ustępuje miejsca karcie osoby. */}
        {hintDone && !editing && !tour ? (
          <div className={selectedId ? "max-sm:hidden" : undefined}>
            <TriviaCard tree={tree} onSelect={(id) => select(id, true)} />
          </div>
        ) : null}

        {drag ? (
          <svg className="pointer-events-none absolute inset-0 z-30 h-full w-full" aria-hidden="true">
            <line x1={drag.x0} y1={drag.y0} x2={drag.x} y2={drag.y} stroke="var(--accent)" strokeWidth="2.5" strokeDasharray="6 5" strokeLinecap="round" />
            <circle cx={drag.x} cy={drag.y} r="6" fill="var(--accent)" />
          </svg>
        ) : null}

        {editing && tutorial !== "closed" ? <EditTutorial onClose={() => setTutorial("closed")} /> : null}
        {connect && index.person.get(connect.from) && index.person.get(connect.to) ? (
          <ConnectChooser
            from={index.person.get(connect.from)!}
            to={index.person.get(connect.to)!}
            onClose={() => setConnect(null)}
            onPick={(kind) => {
              setConnect(null);
              requestEdit(connect.from, { k: "add", kind, preselected: connect.to });
            }}
          />
        ) : null}

        {viewOpen ? (
          <ViewDialog
            tree={tree}
            me={me}
            who={viewOpen.who ?? range?.personId ?? colors?.personId ?? (filter?.kind === "galaz" ? filter.personId : null) ?? me ?? (tree.startPersonId && personIds.has(tree.startPersonId) ? tree.startPersonId : null)}
            toGenerations={viewOpen.toGenerations}
            filter={filter}
            range={range}
            rowLabels={labelsOn}
            colorsOf={colors?.personId ?? null}
            canColor={(id) => (index.parentUnions.get(id) ?? []).some((u) => (index.partners.get(u) ?? []).length > 0)}
            surnames={surnames}
            onRange={changeRange}
            onRowLabels={setLabelsOn}
            onColors={(id) => {
              setColorsOf(id);
              setViewOpen(null);
              // Telefon: karta osoby zasłaniałaby kolory i legendę, a legenda (u góry) — samą osobę i jej przodków.
              if (id && (wrapper.current?.clientWidth ?? 1000) < 640) {
                setSelectedId(null);
                centerOn(id, { at: 0.6 });
              }
            }}
            onMe={(id) => {
              setMyStart(id);
              if (id) askStart();
            }}
            onShowMe={() => {
              setViewOpen(null);
              if (!me) return;
              setSelectedId(null);
              if (reveal(me)) askStart();
              else centerOn(me, { card: false });
            }}
            onFilter={changeFilter}
            share={() => viewHref({ filter, range, colors: colors?.personId ?? null }, selectedId)}
            onClose={() => setViewOpen(null)}
          />
        ) : null}

        {searchOpen ? (
          <SearchDialog
            entries={entries}
            persons={index.person}
            recent={recent}
            onClose={() => setSearchOpen(false)}
            onPick={(id) => {
              setSearchOpen(false);
              select(id, true);
            }}
          />
        ) : null}
      </div>
    </TreeUiContext.Provider>
  );
}

/** Po przeciągnięciu od osoby A do osoby B: jak je połączyć? */
function ConnectChooser({
  from,
  to,
  onPick,
  onClose,
}: {
  from: TreeData["persons"][number];
  to: TreeData["persons"][number];
  onPick: (kind: "partner" | "child" | "parent") => void;
  onClose: () => void;
}) {
  const a = cardName(from);
  const b = cardName(to);
  const options = [
    ["partner", `${a} i ${b} — para (związek)`],
    ["child", `${b} jest dzieckiem: ${a}`],
    ["parent", `${b} jest rodzicem: ${a}`],
  ] as const;
  return (
    <Modal title="Jak połączyć te osoby?" onClose={onClose}>
      <div className="flex flex-col gap-2">
        {options.map(([kind, label]) => (
          <button key={kind} type="button" onClick={() => onPick(kind)} className="min-h-12 rounded-[12px] border border-border px-4 py-2 text-left text-sm font-medium hover:bg-accent-soft">
            {label}
          </button>
        ))}
      </div>
      <p className="mt-3 text-[12px] text-muted">W następnym kroku wybierzesz szczegóły (np. z którego związku) i zapiszesz.</p>
    </Modal>
  );
}

/** Podpowiedź przy punkcie związku: „1. małżeństwo · 1920–1935 (zm. żony)”. */
function UnionTip({ layout, unionId, tree, onClose }: { layout: LayoutResult; unionId: string; tree: TreeData; onClose: () => void }) {
  const [tx, ty, zoom] = useStore((s) => s.transform);
  const lu = layout.unions.find((u) => u.id === unionId);
  const u = tree.unions.find((x) => x.id === unionId);
  const persons = useMemo(() => new Map(tree.persons.map((p) => [p.id, p])), [tree]);
  if (!lu || !u) return null;
  const names = [u.partnerA, u.partnerB]
    .map((id) => (id ? persons.get(id) : null))
    .filter(Boolean)
    .map((p) => p!.givenNames[0] ?? "N.N.")
    .join(" i ");
  return (
    <div
      role="tooltip"
      data-testid="podpowiedz-zwiazku"
      onClick={onClose}
      className="absolute z-30 -translate-x-1/2 rounded-[7px] bg-fg px-2.5 py-1 text-[12px] whitespace-nowrap text-bg shadow-[var(--shadow-card)]"
      style={{ left: lu.x * zoom + tx, top: lu.y * zoom + ty + 14 }}
    >
      {names ? <span className="opacity-75">{names} · </span> : null}
      {unionSummary(u, persons, lu.label)}
    </div>
  );
}

/** „3 w górę, 2 w dół” / „wszystkie w górę, 1 w dół”. */
const rangeText = (r: GenerationRange) => `${r.up ?? "wszystkie"} w górę, ${r.down ?? "wszystkie"} w dół`;

/**
 * Pasek „tryb skupienia / ścieżka pokrewieństwa / nazwisko”: stuknięcie w dowolne miejsce paska pokazuje z powrotem wszystkich.
 * `action` — drugi przycisk; na telefonie „Pokaż wszystkich” zostaje wtedy samym krzyżykiem, żeby zmieściło się nazwisko.
 */
function ClearBar({ onClear, action = null, children }: { onClear: () => void; action?: { label: string; short: string; onClick: () => void } | null; children: ReactNode }) {
  const button = "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-surface px-3 text-[13px] font-semibold text-fg";
  return (
    <div
      onClick={onClear}
      className="flex h-11 min-w-0 cursor-pointer items-center gap-2 rounded-full border border-transparent bg-accent pr-1 pl-4 text-sm text-on-accent shadow-[var(--shadow-soft)]"
    >
      <span className="min-w-0 truncate">{children}</span>
      {action ? (
        <button
          type="button"
          aria-label={action.label}
          onClick={(e) => {
            e.stopPropagation();
            action.onClick();
          }}
          className={button}
        >
          <span className="max-sm:hidden">{action.label}</span>
          <span className="sm:hidden">{action.short}</span>
        </button>
      ) : null}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onClear();
        }}
        className={button}
      >
        <span aria-hidden="true" className="text-base leading-none">
          ×
        </span>
        <span className={action ? "max-sm:sr-only" : ""}>Pokaż wszystkich</span>
      </button>
    </div>
  );
}
