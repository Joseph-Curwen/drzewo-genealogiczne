"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { Fragment, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { LinkedText } from "@/components/links/linked-text";
import { ShareLink } from "@/components/ui/share-link";
import { ReportDialog } from "./report-dialog";
import type { Links } from "@/lib/links/links";
import { ThumbRow } from "@/components/media/thumb-row";
import { mediaSlide, sourceSlide, type Slide } from "@/components/media/slides";
import { Viewer } from "@/components/media/viewer";
import { cropStyle, isDocument, isPdfItem, thumbUrl, type MediaItem } from "@/lib/media/model";
import { navigationLinks } from "@/lib/media/navigation";
import { useEditOptional } from "@/components/edit/edit-context";
import { PersonEditor, type EditRequest, type EditView } from "@/components/edit/person-editor";
import { formatPl, type FuzzyDate } from "@/lib/dates";
import { CHILD_RELATION_LABEL, EVENT_LABEL, LINK_KIND_LABEL } from "@/lib/labels";
import { storyUrl } from "@/lib/stories/model";
import type { DetailSource, DetailUnion, PersonDetails, PersonRef } from "@/lib/persons/details";
import { ageText, displayName, initials, lifeSpan } from "@/lib/persons/format";
import { buildTimeline, eventFiles } from "@/lib/persons/timeline";
import type { TreeData } from "@/lib/tree/model";
import type { FocusKind } from "@/lib/tree/relations";
import { SEX_BORDER } from "./person-node";
import { useMyKin } from "@/components/kinship/my-kin";
import { CuriosityDetails } from "@/components/curiosities/curiosity";
import { KinshipCertainty } from "./kinship-certainty";
import { ScrollTabs } from "./scroll-tabs";

const GraveMap = dynamic(() => import("@/components/media/grave-map").then((m) => m.GraveMap), { ssr: false });
const LifeMap = dynamic(() => import("@/components/map/life-map").then((m) => m.LifeMap), { ssr: false });

type Tab = "edycja" | "info" | "os" | "zdjecia" | "dokumenty" | "grob";

type Props = {
  personId: string;
  /** Rośnie przy każdym wybraniu osoby — schowana karta (telefon) wraca także po ponownym stuknięciu tej samej osoby. */
  opened: number;
  /** Otwarta żarówką na drzewie — od razu przewinięta do ciekawostek. */
  toCuriosities?: boolean;
  focusKind: FocusKind | null;
  onClose: () => void;
  onSelect: (id: string) => void;
  onFocus: (kind: FocusKind | null) => void;
  /** Liczby na przyciskach „Przodkowie (34) · Dzieci (4)…”; zero = przycisku nie ma. */
  counts?: Record<FocusKind, number>;
  /** `hidden` — karta jest schowana do paska, więc osoba może stanąć na środku ekranu. */
  onCenter: (hidden: boolean) => void;
  /** Tryb edycji: dane drzewa (listy związków, wyszukiwarka osób) i prośby o otwarcie formularza z płótna. */
  tree: TreeData;
  editRequest: EditRequest | null;
  onEditRequest: (view: EditView) => void;
  onDeleted: () => void;
  /** Drzewo: „Zacznij ode mnie”, „Tylko ta gałąź”, pokolenia i kolory (zapamiętane na tym urządzeniu). */
  view?: PersonViewActions;
  /** Inne przyciski na dole karty (wachlarz przodków) zamiast trybu skupienia i zwijania gałęzi. */
  footer?: ReactNode;
};

export type PersonViewActions = {
  isStart: boolean;
  onStart: () => void;
  isBranch: boolean;
  onBranch: () => void;
  /** Liczba pokoleń i kolory gałęzi — okno „Widok” z tą osobą. */
  isRange: boolean;
  onRange: () => void;
  /** Gałąź przodków / potomków: zwinięta albo rozwinięta (count = liczba krewnych); null — nie ma czego zwijać. */
  ancestors: { state: "open" | "collapsed"; count: number } | null;
  onAncestors: () => void;
  descendants: { state: "open" | "collapsed"; count: number } | null;
  onDescendants: () => void;
  /** Adres drzewa z tą osobą i obecnym widokiem (do wysłania rodzinie). */
  share: () => string;
};

/** Telefon: od tylu pikseli ruch palca to przesunięcie karty, a nie stuknięcie. */
const SWIPE = 30;

/** Pamięć podręczna kart: klucz zawiera numer wersji danych (rośnie po każdym zapisie). */
const cache = new Map<string, PersonDetails>();

/** Odmiana etykiety wg płci: Urodzony / Urodzona / Urodzenie. */
const g = (sex: "M" | "K" | "N", m: string, k: string, n: string) => (sex === "M" ? m : sex === "K" ? k : n);

/** Otwarcie dowodów faktu w nakładce: zdarzenia (eventIds) i/lub związku (unionId). */
type OpenEvidence = (q: { eventIds: string[]; unionId?: string }, subject: string) => void;

/** Spinacz z liczbą dowodów — kliknięcie otwiera dowody w nakładce. Fakty bez dowodów nie mają ikonki. */
function Clip({ n, onOpen }: { n: number; onOpen?: () => void }) {
  if (!n) return null;
  const label = `${n} ${n === 1 ? "dowód" : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? "dowody" : "dowodów"}`;
  return (
    <button
      type="button"
      onClick={onOpen}
      data-testid="spinacz"
      className="ml-1 inline-flex min-h-6 items-center rounded-full bg-accent-soft px-1.5 align-baseline text-[11px] whitespace-nowrap text-accent hover:bg-accent hover:text-on-accent"
      title={`${label} — pokaż`}
      aria-label={`Pokaż dowody (${label})`}
    >
      📎 {n}
    </button>
  );
}

const noopSubscribe = () => () => {};
function useUserAgent(): string {
  return useSyncExternalStore(noopSubscribe, () => navigator.userAgent, () => "");
}

function PersonLink({ p, onSelect, suffix }: { p: PersonRef; onSelect: (id: string) => void; suffix?: string }) {
  return (
    <button type="button" className="text-left underline decoration-border underline-offset-2 hover:decoration-accent" onClick={() => onSelect(p.id)}>
      {p.name}
      {suffix ?? (p.birthYear ? ` (${p.birthYear})` : "")}
    </button>
  );
}

function List({ items }: { items: ReactNode[] }) {
  return (
    <>
      {items.map((x, i) => (
        <Fragment key={i}>
          {i > 0 ? ", " : null}
          {x}
        </Fragment>
      ))}
    </>
  );
}

/** „ (1921, przyrodnie)” — pomija puste części. */
const paren = (...parts: (string | number | null | false | undefined)[]) => {
  const xs = parts.filter((x) => x !== null && x !== false && x !== undefined && x !== "");
  return xs.length ? ` (${xs.join(", ")})` : "";
};

const when = (d: FuzzyDate | null, place: string | null) => [formatPl(d), place].filter(Boolean).join(", ");


/** Minimalny Markdown notatki: akapity, **pogrubienie**, *kursywa*. Bez HTML — tekst nigdy nie jest wstrzykiwany jako kod. */
function Markdown({ text, links }: { text: string; links: Links }) {
  return (
    <>
      {text.split(/\n\s*\n/).map((para, i) => (
        <p key={i} className="mb-2 last:mb-0">
          {para.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/).map((part, j) =>
            part.startsWith("**") && part.endsWith("**") ? (
              <strong key={j}><LinkedText text={part.slice(2, -2)} links={links} /></strong>
            ) : part.startsWith("*") && part.endsWith("*") && part.length > 2 ? (
              <em key={j}><LinkedText text={part.slice(1, -1)} links={links} /></em>
            ) : (
              <LinkedText key={j} text={part} links={links} />
            ),
          )}
        </p>
      ))}
    </>
  );
}

function unionEnd(u: DetailUnion, sex: "M" | "K" | "N"): string {
  const end = u.events.find((e) => e.type === "rozwod");
  if (u.endReason === "rozwod") return end?.date ? `rozwód ${formatPl(end.date)}` : "rozwód";
  if (u.endReason === "separacja") return "separacja";
  if (u.endReason === "smierc" && u.partnerDeath) {
    const who = u.partner?.sex === "K" ? "żony" : u.partner?.sex === "M" ? "męża" : "partnera";
    return `do ${u.partnerDeath.year} (śmierć ${who})`;
  }
  if (u.endReason === "smierc") return g(sex, "do śmierci jednego z małżonków", "do śmierci jednego z małżonków", "do śmierci");
  return "";
}

function unionTitle(u: DetailUnion): string {
  const type = u.type === "nieznany" ? "Związek" : u.type === "nieformalny" ? "Związek nieformalny" : "Małżeństwo";
  return u.count > 1 ? `${u.index}. ${type.toLowerCase()}` : type;
}

export function PersonCard({
  personId,
  opened,
  toCuriosities = false,
  focusKind,
  onClose,
  onSelect,
  onFocus,
  counts,
  onCenter,
  tree,
  editRequest,
  onEditRequest,
  onDeleted,
  view,
  footer,
}: Props) {
  const edit = useEditOptional();
  const editing = !!edit?.editing;
  const version = edit?.version ?? 0;
  const key = `${version}:${personId}`;
  const [state, setState] = useState<{ key: string; data: PersonDetails | null; error: string | null }>(() => ({
    key,
    data: cache.get(key) ?? null,
    error: null,
  }));
  const [tab, setTab] = useState<Tab>(editing && !toCuriosities ? "edycja" : "info");
  const [expanded, setExpanded] = useState(toCuriosities);
  /** Telefon: karta schowana do paska z nazwiskiem na dole ekranu (na komputerze bez znaczenia). */
  const [mini, setMini] = useState(false);
  const [seen, setSeen] = useState({ personId, editing, nonce: editRequest?.nonce ?? 0, opened });

  // Inna osoba lub nowa wersja danych → nowe dane (stare zostają widoczne do czasu wczytania nowych).
  if (state.key !== key) {
    setState({ key, data: cache.get(key) ?? (state.key.endsWith(personId) ? state.data : null), error: null });
  }
  const nonce = editRequest?.nonce ?? 0;
  if (seen.personId !== personId || seen.editing !== editing || seen.nonce !== nonce || seen.opened !== opened) {
    const requested = seen.nonce !== nonce;
    setSeen({ personId, editing, nonce, opened });
    setMini(false);
    if (requested && editing) {
      setTab("edycja");
      setExpanded(true);
    } else if (seen.personId !== personId || seen.editing !== editing) {
      setTab(editing ? "edycja" : "info");
      setExpanded(false);
    }
    if (toCuriosities && seen.opened !== opened) {
      setTab("info");
      setExpanded(true);
    }
  }

  // Telefon: przesunięcie palcem zmienia wielkość karty (w dół: duża → zwykła → pasek, w górę odwrotnie).
  const smaller = () => (expanded ? setExpanded(false) : setMini(true));
  const larger = () => (mini ? setMini(false) : setExpanded(true));
  // Stuknięcie osoby otwiera kartę już przy uniesieniu palca, a przeglądarka dosyła potem „kliknięcie” w to samo miejsce —
  // czyli w kartę, która właśnie się tam pojawiła. Liczą się tylko kliknięcia zaczęte na karcie (klawiatura: detail = 0).
  const pressed = useRef(false);
  useEffect(() => {
    pressed.current = false;
  }, [opened]);
  const touch = useRef<{ x: number; y: number; top: boolean } | null>(null);
  /** Pionowe przesunięcie od początku dotyku w px (dodatnie = w dół); 0, gdy ruch jest raczej w bok. */
  const swiped = (t: { clientX: number; clientY: number } | undefined) => {
    const s = touch.current;
    if (!s || !t) return 0;
    const dy = t.clientY - s.y;
    return Math.abs(dy) > Math.abs(t.clientX - s.x) ? dy : 0;
  };

  const [attempt, setAttempt] = useState(0);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (cache.has(key)) return;
    const ctrl = new AbortController();
    let timedOut = false;
    // Serwer, który nie odpowiada, nie może zostawić karty w wiecznym „Wczytywanie…”.
    const slowTimer = setTimeout(() => setSlow(true), 4000);
    const timeout = setTimeout(() => {
      timedOut = true;
      ctrl.abort();
    }, 20000);
    fetch(`/api/osoby/${personId}`, { signal: ctrl.signal, headers: { accept: "application/json" }, cache: "no-store" })
      .then(async (res) => {
        const body = (await res.json().catch(() => ({}))) as { person?: PersonDetails; error?: string };
        if (!res.ok || !body.person) throw new Error(body.error ?? `Nie udało się wczytać danych osoby (błąd ${res.status}).`);
        cache.set(key, body.person);
        setState({ key, data: body.person, error: null });
      })
      .catch((e: unknown) => {
        if (ctrl.signal.aborted && !timedOut) return;
        setState({
          key,
          data: null,
          error: timedOut ? "Serwer nie odpowiada. Spróbuj ponownie za chwilę." : e instanceof Error && e.message ? e.message : "Błąd połączenia.",
        });
      })
      .finally(() => {
        clearTimeout(slowTimer);
        clearTimeout(timeout);
        setSlow(false);
      });
    return () => {
      clearTimeout(slowTimer);
      clearTimeout(timeout);
      ctrl.abort();
    };
  }, [key, personId, attempt]);
  const retry = () => {
    setState((st) => ({ ...st, error: null }));
    setAttempt((a) => a + 1);
  };

  const d = state.data;
  // Żarówka: gdy dane już są, treść przewija się do ciekawostek (raz na kliknięcie).
  const panel = useRef<HTMLDivElement>(null);
  const scrolled = useRef(-1);
  useEffect(() => {
    if (!toCuriosities || !d || tab !== "info" || scrolled.current === opened) return;
    scrolled.current = opened;
    const box = panel.current;
    const target = box?.querySelector('[data-testid="ciekawostki-osoby"]');
    if (box && target) box.scrollTop += target.getBoundingClientRect().top - box.getBoundingClientRect().top;
  }, [toCuriosities, d, tab, opened]);
  const { me, kin } = useMyKin(tree);
  const mine = useMemo(() => kin(personId), [kin, personId]);
  const anchor = tree.persons.find((p) => p.id === personId);
  const photo = d ? d.profile : (anchor?.photo ?? null);
  const [viewer, setViewer] = useState<{ slides: Slide[]; start: number; label: string } | null>(null);
  const openEvidence: OpenEvidence = (q, subject) => {
    if (!d) return;
    const list = d.sources.filter((s) => (s.eventId && q.eventIds.includes(s.eventId)) || (q.unionId && !s.eventId && s.unionId === q.unionId));
    if (!list.length) return;
    setViewer({ slides: list.map((s) => sourceSlide(s, subject, d.media.find((m) => m.id === s.media?.id))), start: 0, label: `Dowody: ${subject}` });
  };
  const openMedia = (items: MediaItem[], start: number, label: string) => setViewer({ slides: items.map(mediaSlide), start, label });
  const photos = d ? d.media.filter((m) => !isDocument(m)) : [];
  const documents = d ? d.media.filter(isDocument) : [];
  // „Potomkowie” dopiero, gdy są wnuki — inaczej to to samo co „Dzieci”.
  const buttons = (
    [
      ["przodkowie", "Pokaż przodków", "Przodkowie"],
      ["dzieci", "Pokaż dzieci", "Dzieci"],
      ["potomkowie", "Pokaż potomków", "Potomkowie"],
      ["rodzina", "Pokaż rodzinę", "Rodzina"],
    ] as const
  ).filter(([kind]) => !!counts && counts[kind] > (kind === "potomkowie" ? counts.dzieci : 0));

  return (
    <section
      aria-label="Karta osoby"
      data-testid="karta-osoby"
      onPointerDownCapture={() => {
        pressed.current = true;
      }}
      onClickCapture={(e) => {
        if (pressed.current || e.detail === 0) return;
        e.preventDefault();
        e.stopPropagation();
      }}
      className={`anim-arkusz pointer-events-auto absolute inset-x-0 bottom-0 z-20 flex flex-col overflow-hidden rounded-t-[22px] border-t border-border bg-surface shadow-[0_-12px_32px_rgba(0,0,0,0.18)] sm:inset-x-auto sm:top-3 sm:right-3 sm:bottom-3 sm:w-[400px] lg:w-[480px] sm:rounded-[var(--radius-sheet)] sm:border sm:shadow-[var(--shadow-card)] ${
        expanded ? "max-h-[88%]" : "max-h-[64%]"
      } sm:max-h-none`}
    >
      <div
        data-testid="naglowek-karty"
        className={`shrink-0 max-sm:touch-none ${mini ? "max-sm:pb-[max(0.75rem,env(safe-area-inset-bottom))]" : ""}`}
        onTouchStart={(e) => {
          const t = e.touches[0]!;
          touch.current = e.touches.length === 1 ? { x: t.clientX, y: t.clientY, top: true } : null;
        }}
        onTouchEnd={(e) => {
          const dy = swiped(e.changedTouches[0]);
          touch.current = null;
          if (dy > SWIPE) smaller();
          else if (dy < -SWIPE) larger();
        }}
      >
        <button
          type="button"
          className="block h-7 w-full sm:hidden"
          aria-label={mini ? "Rozwiń kartę" : "Zmniejsz kartę"}
          onClick={() => (mini ? setMini(false) : smaller())}
        >
          <span className="mx-auto block h-1 w-10 rounded-full bg-muted/60" />
        </button>

        <div className="flex items-center gap-3 px-4 pt-1 max-sm:gap-2 sm:pt-4">
          {photo ? (
            <button
              type="button"
              aria-label="Pokaż zdjęcie profilowe"
              onClick={() => {
                const item = d?.media.find((m) => m.id === photo.mediaId);
                if (item) setViewer({ slides: [mediaSlide(item)], start: 0, label: "Zdjęcie profilowe" });
              }}
              className={`h-12 w-12 shrink-0 rounded-full border-[1.5px] bg-avatar ${mini ? "max-sm:hidden" : ""} ${SEX_BORDER[d?.sex ?? anchor?.sex ?? "N"]}`}
              style={cropStyle(photo.mediaId, photo.crop)}
              data-testid="zdjecie-karty"
            />
          ) : (
            <span
              aria-hidden="true"
              className={`inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full border-[1.5px] bg-avatar text-[15px] font-semibold ${mini ? "max-sm:hidden" : ""} ${
                SEX_BORDER[d?.sex ?? anchor?.sex ?? "N"]
              }`}
            >
              {d ? initials(d) : anchor ? initials(anchor) : ""}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <h2 className={`text-lg leading-tight font-semibold ${mini ? "max-sm:truncate max-sm:text-base" : ""}`}>
              {d ? displayName(d) : anchor ? displayName(anchor) : "Wczytywanie…"}
              {(d ?? anchor)?.nickname ? <span className="font-normal text-muted"> „{(d ?? anchor)!.nickname}”</span> : null}
              {(d ? !d.living : anchor ? !anchor.living : false) ? <span className="text-[0.9em] font-normal text-muted"> †</span> : null}
            </h2>
            {d ? (
              <p className="mt-0.5 truncate text-[13px] text-muted">{metaLine(d)}</p>
            ) : anchor ? (
              <p className="mt-0.5 truncate text-[13px] text-muted">
                {[lifeSpan({ birth: anchor.birth?.date ?? null, death: anchor.death?.date ?? null, hasDeath: anchor.hasDeath }), anchor.occupation]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            ) : null}
            {mine && me === personId ? (
              <p className="mt-0.5 text-[13px] font-medium text-accent" data-testid="dla-ciebie">
                To Ty
              </p>
            ) : mine ? (
              <Link
                href={`/pokrewienstwo?kto=${personId}&dla=${me}`}
                title="Zobacz, jak jesteście spokrewnieni"
                className="mt-0.5 line-clamp-2 text-[13px] leading-snug font-medium text-accent underline decoration-transparent underline-offset-2 hover:decoration-accent"
                data-testid="dla-ciebie"
              >
                Dla Ciebie: {mine}
              </Link>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => onCenter(mini)}
            // Telefon: przy otwartej karcie miejsce tego przycisku zajmuje „Schowaj kartę”.
            className={`grid h-9 w-9 shrink-0 place-items-center rounded-full border border-border text-muted hover:text-fg ${mini ? "" : "max-sm:hidden"}`}
            aria-label="Pokaż na drzewie"
            title="Pokaż na drzewie"
          >
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <circle cx="12" cy="12" r="7" />
              <path d="M12 2v4M12 18v4M2 12h4M18 12h4" />
            </svg>
          </button>
          <button
            type="button"
            onClick={() => setMini(!mini)}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-border text-fg sm:hidden"
            aria-expanded={!mini}
            aria-label={mini ? "Pokaż kartę" : "Schowaj kartę"}
          >
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={mini ? "m6 15 6-6 6 6" : "m6 9 6 6 6-6"} />
            </svg>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-border text-xl leading-none text-muted hover:text-fg max-sm:h-11 max-sm:w-11"
            aria-label="Zamknij kartę"
          >
            ×
          </button>
        </div>
      </div>

      {d || anchor ? (
        // Schowana karta zostaje w pamięci — niedokończony formularz nie ginie.
        <div className={`contents ${mini ? "max-sm:hidden" : ""}`}>
          <ScrollTabs label="Zakładki karty" activeKey={tab}>
            {(
              [
                ...(editing ? ([["edycja", "Edycja", 0]] as const) : []),
                ["info", "Informacje", 0],
                ["os", "Oś czasu", 0],
                ["zdjecia", "Zdjęcia", photos.length],
                ["dokumenty", "Dokumenty", d ? d.links.length + documents.length : 0],
                ["grob", "Grób", 0],
              ] as const
            ).map(([key, label, count]) => (
              <button
                key={key}
                type="button"
                role="tab"
                data-tab={key}
                aria-selected={tab === key}
                onClick={() => setTab(key)}
                className={`-mb-px border-b-2 px-2.5 py-2 text-[13px] whitespace-nowrap ${
                  tab === key ? "border-accent font-medium text-fg" : "border-transparent text-muted hover:text-fg"
                }`}
              >
                {label}
                {count ? <small className="ml-1 rounded-full bg-bg px-1.5 text-[11px]">{count}</small> : null}
              </button>
            ))}
          </ScrollTabs>

          <div
            role="tabpanel"
            ref={panel}
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3 text-[14px]"
            // Telefon: przesunięcie palcem w górę po treści niskiej karty (gdy jest co przewijać) od razu ją powiększa,
            // przesunięcie w dół od samej góry treści — zmniejsza i chowa (nie w formularzach).
            // Tylko gest użytkownika — nie samo zdarzenie scroll (to przychodzi też przy zmianie osoby i zawartości).
            onTouchStart={(e) => {
              const t = e.touches[0]!;
              touch.current = e.touches.length === 1 ? { x: t.clientX, y: t.clientY, top: e.currentTarget.scrollTop <= 0 } : null;
            }}
            onTouchEnd={(e) => {
              const down = touch.current?.top && tab !== "edycja" && swiped(e.changedTouches[0]) > SWIPE * 2;
              touch.current = null;
              if (down) smaller();
            }}
            onTouchMove={(e) => {
              const el = e.currentTarget;
              if (!expanded && swiped(e.touches[0]) < -8 && el.scrollHeight > el.clientHeight + 8 && window.matchMedia("(max-width: 639px)").matches) setExpanded(true);
            }}
            onFocus={(e) => {
              // Telefon: pole formularza nie może zniknąć pod klawiaturą — przewijamy tylko zawartość karty
              // (scrollIntoView przesuwałby też nagłówek karty).
              const t = e.target as HTMLElement;
              const panel = e.currentTarget;
              if (!["INPUT", "SELECT", "TEXTAREA"].includes(t.tagName) || window.innerWidth >= 640) return;
              setTimeout(() => {
                const vv = window.visualViewport;
                const pr = panel.getBoundingClientRect();
                const bottom = Math.min(pr.bottom, vv ? vv.offsetTop + vv.height : pr.bottom);
                const r = t.getBoundingClientRect();
                const target = pr.top + (bottom - pr.top) / 3;
                if (r.top < pr.top || r.bottom > bottom - 64) panel.scrollBy({ top: r.top - target, behavior: "smooth" });
              }, 300);
            }}
          >
            {tab === "edycja" && editing && anchor ? (
              <PersonEditor person={anchor} tree={tree} request={editRequest} onSelect={onSelect} onDeleted={onDeleted} onFormOpen={setExpanded} />
            ) : null}
            {tab !== "edycja" && !d ? (
              state.error ? (
                <div role="alert" className="rounded-[var(--radius-card)] bg-danger-soft px-3 py-2 text-sm text-danger">
                  <p>{state.error}</p>
                  <button type="button" onClick={retry} className="mt-2 inline-flex h-10 items-center rounded-full border border-danger px-4 font-medium">
                    Spróbuj ponownie
                  </button>
                </div>
              ) : (
                <div className="space-y-2" data-testid="karta-wczytywanie">
                  <div className="h-4 w-2/3 animate-pulse rounded bg-bg" aria-hidden="true" />
                  <div className="h-4 w-1/2 animate-pulse rounded bg-bg" aria-hidden="true" />
                  <div className="h-4 w-3/5 animate-pulse rounded bg-bg" aria-hidden="true" />
                  {slow ? <p className="pt-2 text-sm text-muted">Wczytywanie trwa dłużej niż zwykle…</p> : null}
                </div>
              )
            ) : null}
            {d && tab === "info" ? <InfoTab d={d} onSelect={onSelect} openEvidence={openEvidence} fanLink={!footer} view={view && { ...view, onAncestors: () => {
              // Telefon: przodkowie pojawiają się na drzewie, nie w karcie.
              setMini(true);
              view.onAncestors();
            }, onDescendants: () => {
              setMini(true);
              view.onDescendants();
            } }} openCuriosity={toCuriosities} me={me === personId ? null : me} /> : null}
            {d && tab === "os" ? (
              <TimelineTab d={d} openEvidence={openEvidence} onOpenFiles={(slides, start, label) => setViewer({ slides, start, label })} onSelect={onSelect} />
            ) : null}
            {d && tab === "zdjecia" ? (
              <>
                <Thumbs items={photos} empty="Brak zdjęć." onOpen={(i) => openMedia(photos, i, `Zdjęcia: ${displayName(d)}`)} testId="galeria" />
                {editing ? (
                  <button type="button" className={ADD_BTN} onClick={() => onEditRequest({ k: "upload", kind: "rodzinne", title: "Dodaj zdjęcia" })}>
                    + Dodaj zdjęcia
                  </button>
                ) : null}
              </>
            ) : null}
            {d && tab === "dokumenty" ? (
              <DocsTab
                d={d}
                documents={documents}
                onOpenDocument={(i) => openMedia(documents, i, `Dokumenty: ${displayName(d)}`)}
                onOpenSource={(src) => setViewer({ slides: [sourceSlide(src, SUBJECT_LABEL(src.subject), d.media.find((m) => m.id === src.media?.id))], start: 0, label: "Dowód" })}
              />
            ) : null}
            {tab === "dokumenty" && editing ? (
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className={ADD_BTN} onClick={() => onEditRequest({ k: "upload", kind: "dokument", title: "Dodaj dokument (skan, PDF, zrzut ekranu)" })}>
                  + Dodaj dokument
                </button>
                <button type="button" className={ADD_BTN} onClick={() => onEditRequest({ k: "link" })}>
                  + Dodaj link
                </button>
              </div>
            ) : null}
            {d && tab === "grob" ? (
              <GraveTab
                d={d}
                onOpen={(items, i) => openMedia(items, i, `Grób: ${displayName(d)}`)}
                onAddPhoto={
                  editing
                    ? (burialId) => onEditRequest({ k: "upload", kind: "nagrobek", eventId: burialId, title: "Dodaj zdjęcie nagrobka" })
                    : undefined
                }
              />
            ) : null}
          </div>

          {footer ? (
            <div className={`flex shrink-0 flex-wrap gap-1.5 border-t border-border px-4 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:py-3 ${tab === "edycja" ? "hidden" : ""}`}>{footer}</div>
          ) : counts && buttons.length ? (
            <div
              role="group"
              aria-label="Pokaż na drzewie tylko"
              className={`shrink-0 border-t border-border px-4 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] max-sm:px-2.5 sm:py-3 ${tab === "edycja" ? "hidden" : ""}`}
            >
              <p className="mb-1.5 text-[12px] text-muted max-sm:hidden" aria-hidden="true">
                Pokaż na drzewie tylko:
              </p>
              {/* Telefon: cztery równe przyciski w jednym wierszu (liczba pod nazwą), komputer: zawijane. */}
              <div className="flex gap-1.5 sm:flex-wrap">
                {buttons.map(([kind, label, short]) => (
                  <button
                    key={kind}
                    type="button"
                    aria-label={kind === "rodzina" ? label : `${label} (${counts[kind]})`}
                    title={kind === "rodzina" ? "Rodzice, rodzeństwo, małżonkowie i dzieci" : undefined}
                    aria-pressed={focusKind === kind}
                    onClick={() => {
                      // Telefon: wynik widać dopiero na drzewie, więc karta chowa się do paska.
                      if (focusKind !== kind) setMini(true);
                      onFocus(focusKind === kind ? null : kind);
                    }}
                    className={`inline-flex min-h-9 items-center justify-center gap-1 rounded-[var(--radius-card)] border px-3 text-[13px] font-medium whitespace-nowrap max-sm:min-h-11 max-sm:min-w-0 max-sm:flex-1 max-sm:flex-col max-sm:gap-0 max-sm:px-1 max-sm:text-[12.5px] max-sm:leading-tight ${
                      focusKind === kind ? "border-transparent bg-accent text-on-accent" : "border-border bg-surface hover:bg-bg"
                    }`}
                  >
                    {short}
                    {kind === "rodzina" ? (
                      <span className={`sm:hidden ${focusKind === kind ? "" : "text-muted"}`}>najbliższa</span>
                    ) : (
                      <span className={focusKind === kind ? "" : "text-muted"}>
                        <span className="max-sm:hidden">(</span>
                        {counts[kind]}
                        <span className="max-sm:hidden">)</span>
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
      {viewer ? (
        <Viewer
          slides={viewer.slides}
          start={viewer.start}
          label={viewer.label}
          onClose={() => setViewer(null)}
          onSelectPerson={(id) => {
            setViewer(null);
            onSelect(id);
          }}
          onEdit={
            editing
              ? (mediaId) => {
                  setViewer(null);
                  onEditRequest({ k: "media", mediaId });
                }
              : undefined
          }
        />
      ) : null}
    </section>
  );
}

const ADD_BTN = "mt-3 inline-flex h-11 items-center rounded-full border border-border px-4 text-sm font-medium hover:bg-bg";

/** Siatka miniatur (zdjęcia, dokumenty) — kliknięcie otwiera nakładkę. */
function Thumbs({ items, empty, onOpen, testId }: { items: MediaItem[]; empty: string; onOpen: (index: number) => void; testId?: string }) {
  if (!items.length) return <p className="text-muted">{empty}</p>;
  return (
    <ul className="grid grid-cols-3 gap-2" data-testid={testId}>
      {items.map((m, i) => (
        <li key={m.id}>
          <button type="button" className="group block w-full text-left" onClick={() => onOpen(i)} aria-label={`Otwórz: ${m.caption ?? (isPdfItem(m) ? "dokument PDF" : "zdjęcie")}`}>
            {m.hasThumb ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={thumbUrl(m.id)} alt="" loading="lazy" decoding="async" className="aspect-square w-full rounded-[10px] border border-border bg-bg object-cover group-hover:opacity-90" />
            ) : (
              <span className="grid aspect-square w-full place-items-center rounded-[10px] border border-border bg-bg text-[12px] font-semibold text-muted">
                {isPdfItem(m) ? "PDF" : "plik"}
              </span>
            )}
            {m.caption ? <span className="mt-1 line-clamp-2 block text-[12px] leading-snug text-muted">{m.caption}</span> : null}
          </button>
        </li>
      ))}
    </ul>
  );
}

function metaLine(d: PersonDetails): string {
  const birth = d.events.find((e) => e.type === "urodzenie") ?? d.events.find((e) => e.type === "chrzest");
  const death = d.events.find((e) => e.type === "smierc") ?? d.events.find((e) => e.type === "pochowek");
  const hasDeath = !d.living;
  const span = lifeSpan({ birth: birth?.date ?? null, death: death?.date ?? null, hasDeath });
  const age = ageText(birth?.date ?? null, death?.date ?? null, d.living);
  return [span, age, d.occupation].filter(Boolean).join(" · ");
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[108px_1fr] items-start gap-2.5">
      <dt className="pt-0.5 text-[12.5px] text-muted">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}

function InfoTab({ d, onSelect, openEvidence, fanLink, view, me, openCuriosity }: { d: PersonDetails; /** Pierwsza ciekawostka od razu rozwinięta (wejście z żarówki). */ openCuriosity: boolean; /** „Zacznij ode mnie” — od razu wybrane na stronie pokrewieństwa. */ me: string | null; view?: PersonViewActions; onSelect: (id: string) => void; openEvidence: OpenEvidence; fanLink: boolean }) {
  const edit = useEditOptional();
  const [report, setReport] = useState(false);
  const ev = (type: string) => d.events.filter((e) => e.type === type);
  const facts: ReactNode[] = [];
  const pushEvent = (type: string, label: string) => {
    for (const e of ev(type)) {
      const text = when(e.date, e.place);
      facts.push(
        <Fact key={e.id} label={label}>
          {text || "data nieznana"}
          <Clip n={e.citations} onOpen={() => openEvidence({ eventIds: [e.id] }, label)} />
        </Fact>,
      );
    }
  };
  pushEvent("urodzenie", g(d.sex, "Urodzony", "Urodzona", "Urodzenie"));
  pushEvent("chrzest", g(d.sex, "Ochrzczony", "Ochrzczona", "Chrzest"));
  if (d.otherSurnames.length) facts.push(<Fact key="inne" label="Inne nazwiska">{d.otherSurnames.join(", ")}</Fact>);
  if (d.occupation) facts.push(<Fact key="zawod" label="Zawód">{d.occupation}</Fact>);

  for (const pu of d.parents) {
    const rel = pu.relation === "biologiczne" ? (d.parents.length > 1 ? " (biologiczni)" : "") : ` (${CHILD_RELATION_LABEL[pu.relation as keyof typeof CHILD_RELATION_LABEL]})`;
    facts.push(
      <Fact key={`r${pu.unionId}`} label={`Rodzice${rel}`}>
        {pu.persons.some((p) => p.certainty) ? (
          // Z procentem pewności każdy rodzic w osobnym wierszu — widać, do kogo należy.
          <ul className="space-y-1.5">
            {pu.persons.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <PersonLink p={p} onSelect={onSelect} suffix="" />
                {p.certainty ? <KinshipCertainty {...p.certainty} /> : null}
              </li>
            ))}
            {pu.persons.length < 2 ? <li className="text-muted">nieznany rodzic</li> : null}
          </ul>
        ) : (
          <List
            items={[
              ...pu.persons.map((p) => <PersonLink key={p.id} p={p} onSelect={onSelect} suffix="" />),
              ...(pu.persons.length < 2 ? [<span key="nn" className="text-muted">nieznany rodzic</span>] : []),
            ]}
          />
        )}
      </Fact>,
    );
  }
  if (d.siblings.length) {
    facts.push(
      <Fact key="rodzenstwo" label="Rodzeństwo">
        <List
          items={d.siblings.map((s) => (
            <PersonLink key={s.id} p={s} onSelect={onSelect} suffix={paren(s.birthYear, s.half && "przyrodnie")} />
          ))}
        />
      </Fact>,
    );
  }

  for (const u of d.unions) {
    const slub = u.events.find((e) => e.type.startsWith("slub"));
    const parts = [slub ? when(slub.date, slub.place) : null, unionEnd(u, d.sex)].filter(Boolean);
    facts.push(
      <Fact key={u.id} label={unionTitle(u)}>
        {u.partner ? <PersonLink p={u.partner} onSelect={onSelect} suffix="" /> : <span className="text-muted">osoba nieznana</span>}
        {parts.length ? <span> · {parts.join(" · ")}</span> : null}
        <Clip
          n={u.citations + (slub?.citations ?? 0)}
          onOpen={() => openEvidence({ eventIds: slub ? [slub.id] : [], unionId: u.id }, `${unionTitle(u)}${u.partner ? ` z: ${u.partner.name}` : ""}`)}
        />
        {u.children.length ? (
          <div className="mt-0.5 text-[13px]">
            <span className="text-muted">dzieci: </span>
            <List
              items={u.children.map((c) => (
                <PersonLink
                  key={c.id}
                  p={c}
                  onSelect={onSelect}
                  suffix={paren(c.birthYear, c.relation !== "biologiczne" && CHILD_RELATION_LABEL[c.relation as keyof typeof CHILD_RELATION_LABEL])}
                />
              ))}
            />
          </div>
        ) : null}
        <div className="mt-0.5 text-[13px]">
          <Link href={`/rodzina/${u.id}`} className="text-accent underline underline-offset-2">
            Karta rodziny ›
          </Link>
        </div>
      </Fact>,
    );
  }
  if (d.guardians.length) {
    facts.push(
      <Fact key="opieka" label={g(d.sex, "Wychowywany przez", "Wychowywana przez", "Wychowywane przez")}>
        <List items={d.guardians.map((p) => <PersonLink key={p.id} p={p} onSelect={onSelect} suffix="" />)} />
        {d.guardians[0]?.note ? <div className="text-[13px] text-muted">{d.guardians[0].note}</div> : null}
      </Fact>,
    );
  }
  if (d.wards.length) {
    facts.push(
      <Fact key="wychowankowie" label="Wychowywał(a)">
        <List items={d.wards.map((p) => <PersonLink key={p.id} p={p} onSelect={onSelect} />)} />
      </Fact>,
    );
  }
  pushEvent("smierc", g(d.sex, "Zmarł", "Zmarła", "Śmierć"));
  for (const e of ev("pochowek")) {
    const grave = d.grave;
    const loc = [e.place, grave?.section ? `kw. ${grave.section}` : null, grave?.row ? `rz. ${grave.row}` : null, grave?.number ? `nr ${grave.number}` : null]
      .filter(Boolean)
      .join(", ");
    facts.push(
      <Fact key={e.id} label={g(d.sex, "Pochowany", "Pochowana", "Pochówek")}>
        {[formatPl(e.date), loc].filter(Boolean).join(", ") || "miejsce nieznane"}
        <Clip n={e.citations} onOpen={() => openEvidence({ eventIds: [e.id] }, "Pochówek")} />
      </Fact>,
    );
  }

  return (
    <>
      <dl className="grid gap-2">{facts}</dl>
      {d.bio ? (
        <div className="mt-4 border-t border-border pt-3 text-[14px] leading-relaxed">
          <Markdown text={d.bio} links={d.targets} />
        </div>
      ) : null}
      {d.curiosities.length ? (
        <section aria-label="Ciekawostki" className="mt-4 border-t border-border pt-3" data-testid="ciekawostki-osoby">
          <h3 className="mb-2 text-[13px] font-semibold text-muted">Ciekawostki ({d.curiosities.length})</h3>
          <ul className="space-y-2">
            {d.curiosities.map((c, i) => (
              <li key={c.id}>
                <CuriosityDetails c={c} links={d.targets} open={d.curiosities.length === 1 || (openCuriosity && i === 0)} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {d.stories.length ? (
        <section aria-label="Opowieści i kronika" className="mt-4 border-t border-border pt-3" data-testid="opowiesci-osoby">
          <h3 className="mb-1 text-[13px] font-semibold text-muted">Opowieści i kronika ({d.stories.length})</h3>
          <ul>
            {d.stories.map((s) => (
              <li key={s.id}>
                <Link href={storyUrl(s)} className="flex min-h-10 flex-wrap items-center gap-x-2 text-[14px]">
                  <span className="font-medium text-accent underline underline-offset-2">{s.title}</span>
                  <span className="text-[13px] text-muted">{[formatPl(s.date), s.kind === "rozdzial" ? "rozdział" : ""].filter(Boolean).join(" · ")}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <section aria-labelledby="karta-zobacz" className="mt-4 border-t border-border pt-3">
        <h3 id="karta-zobacz" className="mb-2 text-[13px] font-semibold text-muted">
          Zobacz też
        </h3>
        <div className="flex flex-wrap gap-2">
          <Link href={`/pokrewienstwo?kto=${d.id}${me ? `&dla=${me}` : ""}`} className={SEE_BTN}>
            Kim jest dla…? (pokrewieństwo)
          </Link>
          {fanLink ? (
            <Link href={`/wachlarz?osoba=${d.id}`} className={SEE_BTN}>
              Wachlarz przodków
            </Link>
          ) : null}
          {d.unions.some((u) => u.children.length) ? (
            <Link href={`/potomkowie?osoba=${d.id}`} className={SEE_BTN}>
              Wykres potomków
            </Link>
          ) : null}
          {d.parents[0] ? (
            <Link href={`/rodzina/${(d.parents.find((x) => x.isPrimary) ?? d.parents[0]).unionId}`} className={SEE_BTN}>
              Karta rodziny rodziców
            </Link>
          ) : null}
          <ShareLink href={view?.share ?? `/drzewo?osoba=${d.id}`} title="Drzewo genealogiczne" label="Wyślij link do tej osoby" className={SEE_BTN} testId="link-osoby" />
        </div>
      </section>
      {view ? <TreeSettings view={view} /> : null}
      {edit?.reports && !edit.editing ? (
        <section aria-label="Zgłoszenie do prowadzącego drzewo" className="mt-4 border-t border-border pt-3">
          <button type="button" className={SEE_BTN} onClick={() => setReport(true)} data-testid="zglos">
            Zgłoś błąd lub uzupełnienie
          </button>
          <p className="mt-1.5 text-[12px] text-muted">Coś się nie zgadza albo wiesz więcej? Wiadomość dostanie osoba prowadząca drzewo.</p>
          {report ? <ReportDialog personId={d.id} personName={displayName(d)} defaultName={edit.editorName} onClose={() => setReport(false)} /> : null}
        </section>
      ) : null}
    </>
  );
}

const SEE_BTN = "inline-flex min-h-10 items-center rounded-full border border-border px-4 text-[13px] font-medium hover:bg-bg";

/** „Ustaw drzewo”: zmiany zapamiętane na tym urządzeniu, każda z jednym zdaniem, co zrobi. */
function TreeSettings({ view }: { view: PersonViewActions }) {
  const id = useId();
  const fold = (state: string, who: string, count: number) => (state === "open" ? `Zwiń ${who} (${count})` : `Rozwiń ${who} (${count})`);
  const rows: { label: string; hint: string; on?: boolean; onClick: () => void }[] = [
    { label: "Zacznij ode mnie", hint: "Drzewo będzie się otwierać na tej osobie", on: view.isStart, onClick: view.onStart },
    { label: "Tylko ta gałąź", hint: "Przodkowie, rodzeństwo i potomkowie; reszta się schowa", on: view.isBranch, onClick: view.onBranch },
    { label: "Pokolenia i kolory…", hint: "Ile pokoleń pokazać wokół tej osoby", on: view.isRange, onClick: view.onRange },
  ];
  if (view.descendants) {
    const { state, count } = view.descendants;
    rows.push({ label: fold(state, "potomków", count), hint: state === "open" ? "Schowa ich, reszta drzewa zostanie" : "Pokaże ich z powrotem", onClick: view.onDescendants });
  }
  if (view.ancestors) {
    const { state, count } = view.ancestors;
    rows.push({ label: fold(state, "przodków", count), hint: state === "open" ? "Schowa ich, reszta drzewa zostanie" : "Pokaże ich z powrotem", onClick: view.onAncestors });
  }
  return (
    <section aria-labelledby={`${id}-tytul`} className="mt-4" data-testid="ustaw-drzewo">
      <h3 id={`${id}-tytul`} className="text-[13px] font-semibold text-muted">
        Ustaw drzewo
      </h3>
      <p className="mb-2 text-[12.5px] text-muted">Tylko na tym urządzeniu.</p>
      <ul className="overflow-hidden rounded-[var(--radius-card)] border border-border">
        {rows.map((r, i) => (
          <li key={i} className="border-b border-border last:border-b-0">
            <button
              type="button"
              aria-pressed={r.on}
              aria-labelledby={`${id}-${i}`}
              aria-describedby={`${id}-${i}-opis`}
              onClick={r.onClick}
              className={`flex min-h-12 w-full flex-col justify-center px-3.5 py-1.5 text-left ${r.on ? "bg-accent text-on-accent" : "hover:bg-bg"}`}
            >
              <span className="text-[13.5px] font-medium">
                {r.on ? <span aria-hidden="true">✓&nbsp;</span> : null}
                <span id={`${id}-${i}`}>{r.label}</span>
              </span>
              <span id={`${id}-${i}-opis`} className={`text-[12.5px] leading-snug ${r.on ? "" : "text-muted"}`}>
                {r.hint}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Miniatury skanów i zdjęć przy zdarzeniu; stuknięcie otwiera plik w nakładce (PDF od razu na właściwej stronie). */
function EventThumbs({ d, eventId, label, onOpen }: { d: PersonDetails; eventId: string; label: string; onOpen: (slides: Slide[], start: number, label: string) => void }) {
  const files = eventFiles(d, eventId);
  if (!files.length) return null;
  const open = (i: number) => onOpen(files.map((f) => (f.source ? sourceSlide(f.source, label, f.media ?? undefined) : mediaSlide(f.media!))), i, label);
  return <ThumbRow files={files.map((f) => ({ id: f.mediaId, caption: f.caption, hasThumb: f.hasThumb, pdf: f.pdf }))} onOpen={open} testId="os-czasu-miniatury" />;
}

function TimelineTab({
  d,
  openEvidence,
  onOpenFiles,
  onSelect,
}: {
  d: PersonDetails;
  openEvidence: OpenEvidence;
  onOpenFiles: (slides: Slide[], start: number, label: string) => void;
  onSelect: (id: string) => void;
}) {
  const items = buildTimeline(d);
  if (!items.length) return <p className="text-muted">Brak zdarzeń.</p>;
  // Trasa życia: własne zdarzenia i zdarzenia związków ze współrzędnymi, w kolejności osi czasu.
  const route = items
    .filter((i) => i.event && i.event.lat != null && i.event.lng != null)
    .map((i) => ({ lat: i.event!.lat!, lng: i.event!.lng!, title: [i.label, formatPl(i.date), i.place].filter(Boolean).join(", ") }));
  return (
    <>
      {route.length ? (
        <div className="mb-4">
          <LifeMap points={route} />
          <p className="mt-1 text-[12px] text-muted">Numery na mapie = kolejność zdarzeń.</p>
        </div>
      ) : null}
      <ol className="relative ml-1 border-l border-border" data-testid="os-czasu-osoby">
        {items.map((i) => (
          <li key={i.key} className="relative mb-3 pl-4 last:mb-0">
            <span
              className={`absolute top-1.5 -left-[5px] h-2.5 w-2.5 rounded-full ${i.family ? "border-2 border-accent bg-surface" : "bg-accent"}`}
              aria-hidden="true"
            />
            <p className="text-[12.5px] text-muted">
              {formatPl(i.date) || "data nieznana"}
              {i.age ? <span className="ml-1.5 rounded-full bg-bg px-1.5 text-[11.5px]">wiek: {i.age}</span> : null}
            </p>
            <p className={i.family ? "" : "font-medium"}>
              {i.label}
              {i.who ? (
                <span className="font-normal">
                  {" — "}
                  {i.who.id ? (
                    <button type="button" className="text-left underline decoration-border underline-offset-2 hover:decoration-accent" onClick={() => onSelect(i.who!.id!)}>
                      {i.who.name}
                    </button>
                  ) : (
                    i.who.name
                  )}
                </span>
              ) : null}
              {i.event ? <Clip n={i.event.citations} onOpen={() => openEvidence({ eventIds: [i.event!.id] }, i.label)} /> : null}
            </p>
            {i.place ? <p className="text-[13px]">{i.place}</p> : null}
            {i.description ? <p className="text-[13px] text-muted"><LinkedText text={i.description} links={d.targets} /></p> : null}
            {i.event ? <EventThumbs d={d} eventId={i.event.id} label={i.label} onOpen={onOpenFiles} /> : null}
          </li>
        ))}
      </ol>
    </>
  );
}

const SUBJECT_LABEL = (s: string) => (s === "osoba" ? "Osoba" : s === "zwiazek" ? "Związek" : (EVENT_LABEL[s] ?? s));

function DocsTab({
  d,
  documents,
  onOpenDocument,
  onOpenSource,
}: {
  d: PersonDetails;
  documents: MediaItem[];
  onOpenDocument: (index: number) => void;
  onOpenSource: (s: DetailSource) => void;
}) {
  if (!d.links.length && !d.sources.length && !documents.length) return <p className="text-muted">Brak dokumentów i linków.</p>;
  return (
    <div className="space-y-4">
      {documents.length ? (
        <section>
          <h3 className="mb-1.5 text-[12px] font-semibold tracking-wide text-muted uppercase">Dokumenty</h3>
          <Thumbs items={documents} empty="" onOpen={onOpenDocument} testId="dokumenty" />
        </section>
      ) : null}
      {d.links.length ? (
        <section>
          <h3 className="mb-1.5 text-[12px] font-semibold tracking-wide text-muted uppercase">Linki</h3>
          <ul className="space-y-2">
            {d.links.map((l) => (
              <li key={l.id}>
                <a href={l.url} target="_blank" rel="noopener noreferrer" className="font-medium text-accent underline underline-offset-2">
                  {l.title ?? l.url}
                </a>
                <span className="ml-1.5 text-[12px] text-muted">{LINK_KIND_LABEL[l.kind as keyof typeof LINK_KIND_LABEL] ?? l.kind}</span>
                {l.note ? <p className="text-[13px] text-muted"><LinkedText text={l.note} links={d.targets} /></p> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {d.sources.length ? (
        <section>
          <h3 className="mb-1.5 text-[12px] font-semibold tracking-wide text-muted uppercase">Dowody</h3>
          <ul className="space-y-2">
            {d.sources.map((s) => (
              <li key={s.id}>
                <span className="text-[12px] text-muted">{SUBJECT_LABEL(s.subject)}: </span>
                <button type="button" className="text-left text-accent underline underline-offset-2" onClick={() => onOpenSource(s)}>
                  {s.reference ?? s.media?.caption ?? s.link?.title ?? s.link?.url ?? "dokument"}
                </button>
                {s.media ? <span className="ml-1 text-[12px] text-muted">{s.media.mimeType === "application/pdf" ? "PDF" : "skan"}</span> : null}
                {s.page ? <span className="text-muted">, s. {s.page}</span> : null}
                {s.note ? <p className="text-[13px] text-muted"><LinkedText text={s.note} links={d.targets} /></p> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function GraveTab({
  d,
  onOpen,
  onAddPhoto,
}: {
  d: PersonDetails;
  onOpen: (items: MediaItem[], index: number) => void;
  /** Tryb edycji: dodanie zdjęcia nagrobka (przypinane do zdarzenia pochówku). */
  onAddPhoto?: (burialId: string) => void;
}) {
  const ua = useUserAgent();
  const grave = d.grave;
  const burial = d.events.find((e) => e.type === "pochowek");
  const stones = d.media.filter((m) => m.kind === "nagrobek" || (burial && m.eventId === burial.id && !isDocument(m)));
  const hasGps = grave?.lat != null && grave?.lng != null;
  const nav = hasGps ? navigationLinks(grave!.lat!, grave!.lng!, ua) : null;
  const add = onAddPhoto ? (
    burial ? (
      <button type="button" className={ADD_BTN} onClick={() => onAddPhoto(burial.id)}>
        + Dodaj zdjęcie nagrobka
      </button>
    ) : (
      <p className="mt-3 text-[13px] text-muted">Żeby dodać zdjęcie nagrobka, najpierw dodaj datę pochówku (zakładka Edycja → Daty).</p>
    )
  ) : null;
  if (!grave && !stones.length) {
    return (
      <>
        <p className="text-muted">Brak informacji o grobie.</p>
        {add}
      </>
    );
  }
  return (
    <div className="space-y-3">
      {stones.length ? <Thumbs items={stones} empty="" onOpen={(i) => onOpen(stones, i)} testId="nagrobki" /> : null}
      {grave ? (
        <dl className="grid gap-2">
          {grave.cemetery ? <Fact label="Cmentarz">{grave.cemetery}</Fact> : null}
          {grave.section ? <Fact label="Kwatera">{grave.section}</Fact> : null}
          {grave.row ? <Fact label="Rząd">{grave.row}</Fact> : null}
          {grave.number ? <Fact label="Numer">{grave.number}</Fact> : null}
          {grave.date ? <Fact label="Data pochówku">{formatPl(grave.date)}</Fact> : null}
        </dl>
      ) : null}
      {hasGps && nav ? (
        <div className="space-y-2">
          <GraveMap lat={grave!.lat!} lng={grave!.lng!} />
          <div className="flex flex-wrap items-center gap-3">
            <a
              href={nav.primary.href}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="nawiguj"
              className="inline-flex h-11 items-center rounded-full bg-accent px-5 text-sm font-medium text-on-accent"
            >
              Nawiguj ({nav.primary.label})
            </a>
            <a href={nav.secondary.href} target="_blank" rel="noopener noreferrer" className="text-[13px] text-accent underline underline-offset-2">
              {nav.secondary.label}
            </a>
          </div>
          <p className="text-[12px] text-muted tabular-nums">
            GPS: {grave!.lat!.toFixed(5)}, {grave!.lng!.toFixed(5)}
          </p>
        </div>
      ) : null}
      {add}
    </div>
  );
}
