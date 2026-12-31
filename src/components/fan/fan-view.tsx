"use client";

import "@xyflow/react/dist/base.css";
import { Background, BackgroundVariant, ReactFlow, ReactFlowProvider, useReactFlow, ViewportPortal } from "@xyflow/react";
import { useRouter, useSearchParams } from "next/navigation";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useEditOptional } from "@/components/edit/edit-context";
import type { EditRequest, EditView } from "@/components/edit/person-editor";
import { PersonCard } from "@/components/tree/person-card";
import { cardName, personSubtitle, SEX_BORDER } from "@/components/tree/person-node";
import { SearchDialog } from "@/components/tree/search-dialog";
import { ToolButton } from "@/components/tree/tool-button";
import { rememberPerson, useMyStart, useRecentPersons } from "@/components/tree/device-store";
import { ViewSwitch } from "@/components/tree/view-switch";
import { cellPath, cellText, computeFan, defaultFanPerson, FAN_CENTER, fanCenterFor, fanDepth, fanLabel, parentIndex, polar, type Fan, type FanCell } from "@/lib/fan";
import { childIndex, computeDescendants, defaultDescendantPerson, descendantCenterFor, descendantDepth } from "@/lib/fan/descendants";
import { ancestorTerm, descendantTerm } from "@/lib/kinship";
import { cropStyle } from "@/lib/media/model";
import { displayName, initials, lifeSpan, plural } from "@/lib/persons/format";
import type { TreeData, TreePerson } from "@/lib/tree/model";
import { searchIndex } from "@/lib/tree/relations";

/*
  Wachlarz przodków (drugi widok drzewa) i wykres potomków (trzeci): ten sam rysunek, inne pola. Kamera — React Flow bez
  węzłów (te same gesty co na drzewie), rysunek — jeden SVG. Osoba w środku jest w adresie (?osoba=), więc działa „wstecz”
  i można wysłać link.
*/

export type FanMode = "przodkowie" | "potomkowie";

const CLICK_DISTANCE = 8;
const TAP_DISTANCE = 14;
/** Poniżej tej skali podpisy są za małe — start nie oddala bardziej, resztę widać po przesunięciu albo „Cały wachlarz”. */
const MIN_START_ZOOM = 0.62;

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function FanView({ tree, mode = "przodkowie" }: { tree: TreeData; mode?: FanMode }) {
  return (
    <ReactFlowProvider>
      <FanCanvas tree={tree} mode={mode} />
    </ReactFlowProvider>
  );
}

function FanCanvas({ tree, mode }: { tree: TreeData; mode: FanMode }) {
  const down = mode === "potomkowie";
  const router = useRouter();
  const rf = useReactFlow();
  const edit = useEditOptional();
  const persons = useMemo(() => new Map(tree.persons.map((p) => [p.id, p])), [tree]);
  const parents = useMemo(() => parentIndex(tree), [tree]);
  const kids = useMemo(() => childIndex(tree), [tree]);
  const entries = useMemo(() => searchIndex(tree), [tree]);
  // Start: „Zacznij ode mnie” z tego urządzenia, potem wybór administratora, potem osoba z największą liczbą znanych przodków
  // (wykres potomków: z największą liczbą potomków).
  const [me] = useMyStart();
  const start = useMemo(
    () => [me, tree.startPersonId].find((id) => id && persons.has(id)) ?? (down ? defaultDescendantPerson(tree, kids) : defaultFanPerson(tree, parents)),
    [tree, parents, kids, persons, me, down],
  );
  const wanted = useSearchParams().get("osoba");
  const requested = wanted && persons.has(wanted) ? wanted : start;
  // Osoba bez wpisanych rodziców miałaby pusty wachlarz — pokazujemy ją zaznaczoną w wachlarzu potomka
  // (osoba bez dzieci: wśród potomków swojego przodka).
  const centerId = useMemo(
    () => (requested ? (down ? descendantCenterFor(tree, kids, requested) : fanCenterFor(tree, parents, requested)) : null),
    [tree, parents, kids, requested, down],
  );
  const marked = requested !== centerId ? requested : null;

  const [limit, setLimit] = useState<number | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [opened, setOpened] = useState(0);
  const [searchOpen, setSearchOpen] = useState(false);
  const [tip, setTip] = useState<{ x: number; y: number; key: string } | null>(null);
  const [editRequest, setEditRequest] = useState<EditRequest | null>(null);
  const wrapper = useRef<HTMLDivElement>(null);
  const tap = useRef<{ id: number; x: number; y: number; t: number } | null>(null);
  const tapClickUntil = useRef(0);

  const depth = useMemo(() => (centerId ? (down ? descendantDepth(kids, centerId) : fanDepth(parents, centerId)) : 0), [parents, kids, centerId, down]);
  const shownDepth = Math.min(limit ?? depth, depth);
  const fan = useMemo(
    () => (centerId ? (down ? computeDescendants(kids, centerId, shownDepth) : computeFan(parents, centerId, shownDepth)) : null),
    [parents, kids, centerId, shownDepth, down],
  );
  const cellByKey = useMemo(() => new Map(fan?.cells.map((c) => [c.key, c]) ?? []), [fan]);
  const known = useMemo(() => new Set(fan?.cells.flatMap((c) => c.personId ?? []) ?? []).size, [fan]);
  if (selected && !persons.has(selected)) setSelected(null);
  const recent = useRecentPersons();
  useEffect(() => {
    if (selected) rememberPerson(selected);
  }, [selected]);

  const setCenter = useCallback((id: string) => {
    setSelected(null);
    setLimit(null);
    setTip(null);
    const url = new URL(window.location.href);
    url.searchParams.set("osoba", id);
    window.history.pushState(null, "", url);
  }, []);

  /** Cały wachlarz albo (na start) nie mniejszy niż czytelny — wtedy osoba ze środka stoi u dołu, przodkowie nad nią. */
  const fit = useCallback(
    (f: Fan, opts: { readable: boolean; animate: boolean }) => {
      const el = wrapper.current;
      if (!el) return;
      const [w, h] = [el.clientWidth, el.clientHeight];
      // Miejsce na pasek u góry i przełącznik widoku na dole.
      const [top, bottom, side] = [opts.readable ? 68 : 140, 68, 16];
      const whole = Math.min((w - 2 * side) / f.bounds.width, (h - top - bottom) / f.bounds.height, 1.4);
      const zoom = opts.readable ? Math.max(whole, MIN_START_ZOOM) : whole;
      const fits = zoom === whole;
      const x = fits ? w / 2 - (f.bounds.x + f.bounds.width / 2) * zoom : w / 2;
      // Za duży na ekran: wachlarz przodków stoi u dołu (przodkowie nad osobą), wykres potomków ma osobę na środku.
      const y = fits
        ? top + (h - top - bottom) / 2 - (f.bounds.y + f.bounds.height / 2) * zoom
        : down
          ? top + (h - top - bottom) / 2
          : h - bottom - (f.bounds.y + f.bounds.height) * zoom;
      void rf.setViewport({ x, y, zoom }, { duration: opts.animate && !reducedMotion() ? 300 : 0 });
    },
    [rf, down],
  );
  // Nowa osoba w środku lub inna liczba pokoleń → kamera od nowa; zapis w edycji (ta sama osoba) zostawia widok w spokoju.
  const fitted = useRef("");
  const ready = useRef(false);
  const fitKey = `${requested}:${shownDepth}`;
  useEffect(() => {
    if (!ready.current || !fan || fitted.current === fitKey) return;
    fitted.current = fitKey;
    fit(fan, { readable: !marked, animate: false });
  }, [fan, fit, fitKey, marked]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName));
      if ((e.key.toLowerCase() === "f" || e.code === "KeyF") && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        setSearchOpen(true);
      } else if (e.key === "/" && !typing) {
        e.preventDefault();
        setSearchOpen(true);
      } else if (e.key === "Escape" && !typing && !searchOpen) setSelected(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [searchOpen]);

  const center = centerId ? persons.get(centerId) : undefined;
  if (!center || !fan) {
    return <p className="m-6 rounded-[var(--radius-card)] border border-dashed border-border px-4 py-8 text-center text-muted">W drzewie nie ma jeszcze żadnych osób.</p>;
  }

  /** Karta osoby zasłania część płótna — jeśli wybrane pole wypada pod nią (albo poza ekranem), przesuwamy wachlarz. */
  const reveal = (id: string, key?: string) => {
    const el = wrapper.current;
    const cell = (key ? cellByKey.get(key) : undefined) ?? fan.cells.find((c) => c.personId === id);
    if (!el || (!cell && id !== center.id)) return;
    const [px, py] = cell ? polar((cell.r0 + cell.r1) / 2, (cell.a0 + cell.a1) / 2) : [0, 0];
    const vp = rf.getViewport();
    const [w, h] = [el.clientWidth, el.clientHeight];
    const phone = w < 640;
    // Szerokość karty na komputerze jak w person-card.tsx (400 / 480 px + margines), na telefonie karta zajmuje dół (64%).
    const right = phone ? w : w - (window.innerWidth >= 1024 ? 492 : 412);
    const bottom = phone ? h * 0.36 : h;
    const m = 50;
    const [sx, sy] = [px * vp.zoom + vp.x, py * vp.zoom + vp.y];
    const tx = Math.min(Math.max(sx, m), right - m);
    const ty = Math.min(Math.max(sy, 64 + m), Math.max(64 + m, bottom - m));
    if (tx !== sx || ty !== sy) void rf.setViewport({ x: vp.x + tx - sx, y: vp.y + ty - sy, zoom: vp.zoom }, { duration: reducedMotion() ? 0 : 300 });
  };
  const select = (id: string, key?: string) => {
    setSelected(id);
    setOpened((n) => n + 1);
    reveal(id, key);
  };
  const openAt = (target: Element) => {
    const { osoba: id, pole } = target.closest<SVGElement | HTMLElement>("[data-osoba]")?.dataset ?? {};
    if (!id) return false;
    select(id, pole);
    setTip(null);
    return true;
  };
  const tipCell = tip ? cellByKey.get(tip.key) : undefined;
  const tipPerson = tipCell?.personId ? persons.get(tipCell.personId) : undefined;
  const pad = 500;

  return (
    <div
      ref={wrapper}
      className="absolute inset-0"
      data-testid={down ? "potomkowie" : "wachlarz"}
      onPointerDownCapture={(e) => {
        tap.current = e.pointerType !== "mouse" && e.isPrimary ? { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp } : null;
      }}
      onPointerUpCapture={(e) => {
        // Jak na drzewie: przesuwanie płótna połyka „kliknięcie” palcem przy najmniejszym drgnięciu — stuknięcie rozpoznajemy sami.
        const s = tap.current;
        tap.current = null;
        if (!s || s.id !== e.pointerId || e.timeStamp - s.t > 700 || Math.hypot(e.clientX - s.x, e.clientY - s.y) > TAP_DISTANCE) return;
        if (openAt(e.target as Element)) tapClickUntil.current = e.timeStamp + 800;
      }}
      onPointerCancelCapture={() => {
        tap.current = null;
      }}
      onClickCapture={(e) => {
        if (e.timeStamp < tapClickUntil.current && (e.target as Element).closest("[data-osoba]")) {
          e.stopPropagation();
          tapClickUntil.current = 0;
        }
      }}
      onClick={(e) => void openAt(e.target as Element)}
      onKeyDown={(e) => {
        if ((e.key === "Enter" || e.key === " ") && openAt(e.target as Element)) e.preventDefault();
      }}
      onPointerMove={(e) => {
        if (e.pointerType !== "mouse") return;
        const key = e.buttons ? undefined : (e.target as Element).closest<SVGElement>("[data-pole]")?.dataset.pole;
        const box = e.currentTarget.getBoundingClientRect();
        if (key) setTip({ key, x: e.clientX - box.left, y: e.clientY - box.top });
        else if (tip) setTip(null);
      }}
      onPointerLeave={() => setTip(null)}
    >
      <ReactFlow
        className="drzewo-flow"
        nodes={[]}
        edges={[]}
        onInit={() => {
          ready.current = true;
          fitted.current = fitKey;
          fit(fan, { readable: !marked, animate: false });
        }}
        paneClickDistance={CLICK_DISTANCE}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        minZoom={0.05}
        maxZoom={4}
        translateExtent={[
          [fan.bounds.x - pad, fan.bounds.y - pad],
          [fan.bounds.x + fan.bounds.width + pad, fan.bounds.y + fan.bounds.height + pad],
        ]}
        zoomOnDoubleClick={false}
        proOptions={{ hideAttribution: true }}
        aria-label={down ? "Wykres potomków" : "Wachlarz przodków"}
      >
        <Background variant={BackgroundVariant.Dots} gap={22} size={1} />
        <ViewportPortal>
          <FanDrawing fan={fan} persons={persons} selected={selected ?? marked} down={down} />
          <CenterPerson person={center} selected={selected === center.id} />
        </ViewportPortal>
      </ReactFlow>

      {!fan.cells.length ? (
        <p role="status" className="pointer-events-none absolute inset-x-3 top-18 z-10 mx-auto w-fit max-w-md rounded-[var(--radius-card)] border border-border bg-surface px-4 py-3 text-center text-sm text-muted shadow-[var(--shadow-soft)]">
          {down
            ? "W drzewie nie ma jeszcze dzieci tej osoby ani jej rodziców, więc nie ma czego pokazać. Wybierz inną osobę u góry."
            : "W drzewie nie ma jeszcze rodziców ani dzieci tej osoby, więc nie ma czego pokazać w wachlarzu. Wybierz inną osobę u góry."}
        </p>
      ) : null}
      {marked && !selected ? (
        <p
          role="status"
          data-testid="wachlarz-zastepczy"
          className="pointer-events-none absolute inset-x-3 top-17 z-10 w-fit max-w-lg rounded-[var(--radius-card)] border border-border bg-surface px-3.5 py-2 text-[13px] shadow-[var(--shadow-soft)]"
        >
          <strong className="font-semibold">{cardName(persons.get(marked)!)}</strong>{" "}
          {down
            ? `nie ma w drzewie wpisanych dzieci. Zaznaczamy tę osobę wśród potomków przodka: ${cardName(center)}.`
            : `nie ma jeszcze w drzewie wpisanych rodziców. Zaznaczamy tę osobę w wachlarzu potomka: ${cardName(center)}.`}
        </p>
      ) : null}

      {tip && tipPerson && tipCell ? (
        <div
          role="tooltip"
          className="pointer-events-none absolute z-30 -translate-x-1/2 -translate-y-full rounded-[9px] bg-fg px-3 py-1.5 text-center text-[12.5px] whitespace-nowrap text-bg shadow-[var(--shadow-card)]"
          style={{ left: tip.x, top: tip.y - 14 }}
        >
          <span className="block font-semibold">{displayName(tipPerson)}</span>
          <span className="block opacity-80">{cellNote(tipCell, tipPerson, down)}</span>
        </div>
      ) : null}

      <div className="pointer-events-none absolute inset-x-3 top-3 z-10 flex items-start gap-2">
        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          aria-label={`Zmień osobę w środku (teraz: ${displayName(center)})`}
          aria-keyshortcuts="Control+F Meta+F /"
          className={`pointer-events-auto flex h-11 min-w-0 items-center gap-2 rounded-[var(--radius-card)] border border-border bg-surface px-3 text-sm shadow-[var(--shadow-soft)] ${searchOpen ? "invisible" : ""}`}
        >
          <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" className="shrink-0">
            <circle cx="11" cy="11" r="6.5" />
            <path d="m16 16 4.5 4.5" />
          </svg>
          <span className="min-w-0 truncate">
            <span className="text-muted max-sm:hidden">{down ? "Potomkowie: " : "Przodkowie: "}</span>
            <strong className="font-semibold" data-testid="wachlarz-osoba">
              {cardName(center)}
            </strong>
          </span>
          <span className="shrink-0 text-[12px] text-accent">Zmień</span>
        </button>
        {depth > 1 ? (
          <label className="pointer-events-auto flex h-11 shrink-0 items-center rounded-[var(--radius-card)] border border-border bg-surface pr-1 pl-3 text-sm shadow-[var(--shadow-soft)]">
            <span className="sr-only">Liczba pokoleń</span>
            <select value={shownDepth} onChange={(e) => setLimit(Number(e.target.value))} className="h-9 bg-surface pr-1 text-[14px]">
              {Array.from({ length: depth }, (_, i) => i + 1).map((g) => (
                <option key={g} value={g}>
                  {g} {plural(g, "pokolenie", "pokolenia", "pokoleń")}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <p className="flex h-11 items-center text-[12.5px] text-muted max-lg:hidden" data-testid="wachlarz-licznik">
          {known} {down ? plural(known, "potomek", "potomków", "potomków") : plural(known, "znany przodek", "znanych przodków", "znanych przodków")}
        </p>
      </div>

      <div
        className={`absolute bottom-3 z-10 flex flex-col gap-1.5 ${selected ? "right-3 max-sm:hidden sm:right-[424px] lg:right-[504px]" : "right-3"}`}
        role="group"
        aria-label="Widok"
      >
        <ToolButton label="Przybliż" onClick={() => void rf.zoomIn({ duration: reducedMotion() ? 0 : 200 })}>
          +
        </ToolButton>
        <ToolButton label="Oddal" onClick={() => void rf.zoomOut({ duration: reducedMotion() ? 0 : 200 })}>
          −
        </ToolButton>
        <ToolButton label={down ? "Cały wykres" : "Cały wachlarz"} onClick={() => fit(fan, { readable: false, animate: true })}>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
          </svg>
        </ToolButton>
      </div>
      <ViewSwitch current={down ? "potomkowie" : "wachlarz"} personId={marked ?? center.id} />

      {selected ? (
        <PersonCard
          personId={selected}
          opened={opened}
          focusKind={null}
          onClose={() => setSelected(null)}
          onSelect={(id) => select(id)}
          onFocus={() => {}}
          onCenter={() => router.push(`/drzewo?osoba=${selected}`)}
          tree={tree}
          editRequest={edit?.editing ? editRequest : null}
          onEditRequest={(view: EditView) => setEditRequest((r) => ({ view, nonce: (r?.nonce ?? 0) + 1 }))}
          onDeleted={() => setSelected(null)}
          footer={
            <>
              {selected !== center.id && (down ? kids.get(selected)?.length : parents.has(selected)) ? (
                <button type="button" onClick={() => setCenter(selected)} className={FOOTER_BTN}>
                  {down ? "Potomkowie tej osoby" : "Wachlarz tej osoby"}
                </button>
              ) : null}
              <button type="button" onClick={() => router.push(`/drzewo?osoba=${selected}`)} className={FOOTER_BTN}>
                Przejdź do drzewa
              </button>
            </>
          }
        />
      ) : null}

      {searchOpen ? (
        <SearchDialog
          entries={entries}
          persons={persons}
          recent={recent}
          personsOnly
          onClose={() => setSearchOpen(false)}
          onPick={(id) => {
            setSearchOpen(false);
            setCenter(id);
          }}
        />
      ) : null}
    </div>
  );
}

const FOOTER_BTN =
  "inline-flex min-h-9 shrink-0 items-center justify-center rounded-[var(--radius-card)] border border-border bg-surface px-3 text-[13px] font-medium whitespace-nowrap hover:bg-bg max-sm:flex-1";

/** „prababcia · 1880–1950 · przez adopcję” — pokrewieństwo liczone od osoby w środku. */
function cellNote(c: FanCell, p: TreePerson, down: boolean): string {
  const how = c.relation === "adoptowane" ? "przez adopcję" : c.relation ? "przez opiekę" : null;
  return [(down ? descendantTerm : ancestorTerm)(c.gen, p.sex).nom, lifeSpan({ birth: p.birth?.date ?? null, death: p.death?.date ?? null, hasDeath: p.hasDeath }), how].filter(Boolean).join(" · ");
}

const FanDrawing = memo(function FanDrawing({ fan, persons, selected, down }: { fan: Fan; persons: Map<string, TreePerson>; selected: string | null; down: boolean }) {
  return (
    <svg className="wachlarz absolute top-0 left-0 overflow-visible" width="1" height="1" role="group" aria-label={down ? "Potomkowie" : "Przodkowie"}>
      {fan.cells.map((c) => {
        const p = c.personId ? persons.get(c.personId) : undefined;
        const label = p ? fanLabel(p) : { given: c.key.endsWith("o") ? "nieznany" : "nieznana", surname: "", years: "" };
        const text = cellText(c, label.given, label.surname, label.years);
        return (
          <g
            key={c.key}
            data-testid={p ? "pole-wachlarza" : "pole-nieznane"}
            data-pole={p ? c.key : undefined}
            data-osoba={p?.id}
            role={p ? "button" : undefined}
            tabIndex={p ? 0 : undefined}
            aria-label={p ? `${displayName(p)}, ${cellNote(c, p, down)}` : undefined}
            className={p ? `pole galaz-${c.branch}` : "nieznane"}
          >
            <path d={cellPath(c)} style={p ? { fillOpacity: Math.max(0.5, 1.1 - c.gen * 0.1) } : undefined} />
            {text ? (
              <text transform={`translate(${text.x.toFixed(2)} ${text.y.toFixed(2)}) rotate(${text.rotate.toFixed(2)})`} fontSize={text.size}>
                {text.lines.map((l, i) => (
                  <tspan key={i} x="0" y={((i - (text.lines.length - 1) / 2) * 1.22 + 0.35) * text.size} className={l.small ? "lata" : undefined} fontSize={l.small ? text.size * 0.84 : undefined}>
                    {l.text}
                  </tspan>
                ))}
              </text>
            ) : null}
          </g>
        );
      })}
      {/* Obwódka wybranej osoby na wierzchu — w samym polu chowałaby się pod sąsiednimi. */}
      {fan.cells.map((c) => (selected && c.personId === selected ? <path key={`w${c.key}`} className="wybrane" d={cellPath(c)} /> : null))}
    </svg>
  );
});

function CenterPerson({ person, selected }: { person: TreePerson; selected: boolean }) {
  const size = (FAN_CENTER - 8) * 2;
  return (
    <div
      role="button"
      tabIndex={0}
      data-osoba={person.id}
      data-testid="srodek-wachlarza"
      aria-label={`${displayName(person)} — osoba w środku`}
      className={`pointer-events-auto absolute flex cursor-pointer flex-col items-center justify-center rounded-full border-[1.5px] bg-surface text-center shadow-[var(--shadow-card)] ${SEX_BORDER[person.sex]} ${selected ? "karta-wybrana" : ""}`}
      style={{ width: size, height: size, left: -size / 2, top: -size / 2 }}
    >
      {person.photo ? (
        <span aria-hidden="true" className="h-11 w-11 rounded-full bg-avatar" style={cropStyle(person.photo.mediaId, person.photo.crop)} />
      ) : (
        <span aria-hidden="true" className="grid h-9 w-9 place-items-center rounded-full bg-avatar text-[13px] font-semibold">
          {initials(person)}
        </span>
      )}
      <span className="mt-1 line-clamp-2 max-w-[104px] text-[12.5px] leading-tight font-semibold">{cardName(person)}</span>
      <span className="max-w-[104px] truncate text-[10px] text-muted">{lifeSpan({ birth: person.birth?.date ?? null, death: person.death?.date ?? null, hasDeath: person.hasDeath }) || personSubtitle(person)}</span>
    </div>
  );
}
