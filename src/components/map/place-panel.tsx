"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { apiGet } from "@/components/edit/api";
import { ThumbRow } from "@/components/media/thumb-row";
import { mediaSlide } from "@/components/media/slides";
import { Viewer } from "@/components/media/viewer";
import { formatPl } from "@/lib/dates";
import { EVENT_LABEL } from "@/lib/labels";
import { categoryOf, type MapEvent, type MapSpot } from "@/lib/map/model";
import { filterPeople, MAX_PLACES, placePeople, placeSections, placeYears, sectionFiles, type PlaceFile, type PlacePerson, type PlaceSection } from "@/lib/map/place";
import { isPdfItem } from "@/lib/media/model";
import { plural } from "@/lib/persons/format";

const eventTitle = (e: MapEvent) => (e.type === "inne" ? (e.customLabel ?? "Inne") : (EVENT_LABEL[e.type] ?? e.type));
/** Ile osób i plików widać od razu — reszta pod przyciskiem (w rodzinnej wsi bywa ich kilkaset). */
const FIRST_PEOPLE = 25;
const FIRST_FILES = 8;
/** Pole szukania dopiero przy dłuższej liście. */
const SEARCH_FROM = 6;

type PersonInfo = { name: (id: string) => string; life: (id: string) => string; kin: (id: string) => string | null };

/** Panel wybranego miejsca: osoby z ich zdarzeniami, zdjęcia i skany stamtąd, szukanie w długiej liście. */
export function PlacePanel({ spots, ...info }: { spots: MapSpot[] } & PersonInfo) {
  const { name } = info;
  const sections = useMemo(() => placeSections(spots), [spots]);
  const [query, setQuery] = useState("");
  const people = useMemo(() => sections.map((s) => ({ section: s, people: placePeople(s.events, name) })), [sections, name]);
  const total = people.reduce((n, p) => n + p.people.length, 0);
  const shown = people.map((p) => ({ ...p, people: filterPeople(p.people, query, name, eventTitle) }));
  const files = usePlaceFiles(sections);
  const searching = query.trim() !== "";

  return (
    <>
      {total >= SEARCH_FROM ? (
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Szukaj w tym miejscu"
          placeholder="Osoba, zdarzenie, rok…"
          autoComplete="off"
          className="mb-3 h-10 w-full rounded-[10px] border border-border bg-surface px-3 text-base"
        />
      ) : null}
      {shown.map((s) =>
        searching && !s.people.length ? null : (
          <PlaceBlock key={s.section.key} section={s.section} people={s.people} all={people.find((p) => p.section === s.section)!.people.length} files={files.list ? sectionFiles(s.section, files.list) : null} searching={searching} {...info} />
        ),
      )}
      {searching && shown.every((s) => !s.people.length) ? <p className="text-sm text-muted">Nic tu nie pasuje do szukanych słów.</p> : null}
      {files.error ? <p className="mt-2 text-[12.5px] text-muted">Nie udało się wczytać zdjęć z tego miejsca.</p> : null}
    </>
  );
}

/** Zdjęcia i dokumenty wybranych miejsc — pobierane dopiero po wybraniu pinezki. */
function usePlaceFiles(sections: PlaceSection[]): { list: PlaceFile[] | null; error: boolean } {
  const key = sections.flatMap((s) => s.placeId ?? []).slice(0, MAX_PLACES).sort().join(",");
  const [state, setState] = useState<{ key: string; list: PlaceFile[] | null; error: boolean }>({ key: "", list: null, error: false });
  useEffect(() => {
    if (!key) return;
    const ctrl = new AbortController();
    apiGet<{ files: PlaceFile[] }>(`/api/miejsca/pliki?id=${key}`, ctrl.signal)
      .then((r) => setState({ key, list: r.files, error: false }))
      .catch(() => {
        if (!ctrl.signal.aborted) setState({ key, list: null, error: true });
      });
    return () => ctrl.abort();
  }, [key]);
  return state.key === key ? state : { list: null, error: false };
}

function PlaceBlock({
  section,
  people,
  all,
  files,
  searching,
  name,
  life,
  kin,
}: { section: PlaceSection; people: PlacePerson[]; all: number; files: PlaceFile[] | null; searching: boolean } & PersonInfo) {
  const router = useRouter();
  const [everyone, setEveryone] = useState(false);
  const [everyFile, setEveryFile] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const slides = useMemo(() => (files ?? []).map(mediaSlide), [files]);
  const n = section.events.length;
  const summary = [
    `${all} ${plural(all, "osoba", "osoby", "osób")}`,
    `${n} ${plural(n, "zdarzenie", "zdarzenia", "zdarzeń")}`,
    placeYears(section.events),
    files?.length ? `${files.length} ${plural(files.length, "plik", "pliki", "plików")}` : null,
  ];
  const visible = everyone ? people : people.slice(0, FIRST_PEOPLE);
  const shownFiles = everyFile ? (files ?? []) : (files ?? []).slice(0, FIRST_FILES);

  return (
    <div className="mb-5 last:mb-0">
      <h2 className="text-base font-semibold">{section.name}</h2>
      {section.details ? <p className="text-[12.5px] text-muted">{section.details}</p> : null}
      <p className="text-[12.5px] text-muted" data-testid="miejsce-podsumowanie">
        {summary.filter(Boolean).join(" · ")}
      </p>

      {!searching && files?.length ? (
        <section aria-label="Zdjęcia i dokumenty z tego miejsca" className="mt-2">
          <ThumbRow files={shownFiles.map((f) => ({ id: f.id, caption: f.caption, hasThumb: f.hasThumb, pdf: isPdfItem(f) }))} onOpen={setOpen} testId="miejsce-pliki" />
          {files.length > shownFiles.length ? (
            <button type="button" className={MORE} onClick={() => setEveryFile(true)}>
              Pokaż wszystkie pliki ({files.length})
            </button>
          ) : null}
        </section>
      ) : null}

      <ul className="mt-2 space-y-2" data-testid="miejsce-osoby">
        {visible.map((p) => {
          const relation = kin(p.personId);
          return (
            <li key={p.personId} className="rounded-[10px] border border-border px-3 py-2">
              <Link href={`/drzewo?osoba=${p.personId}`} className="text-sm font-medium underline decoration-border underline-offset-2 hover:decoration-accent">
                {name(p.personId)}
              </Link>
              {life(p.personId) ? <span className="text-[12.5px] text-muted"> · {life(p.personId)}</span> : null}
              {relation ? <p className="text-[12.5px] text-accent">{relation === "to Ty" ? "To Ty" : `Dla Ciebie: ${relation}`}</p> : null}
              {p.events.map(({ event: e, partners }) => (
                <p key={e.id} className="mt-0.5 text-[13px] text-muted">
                  <span className={`mr-1.5 inline-block h-2 w-2 rounded-full align-middle kat-${categoryOf(e.type)}`} aria-hidden="true" />
                  {[eventTitle(e), formatPl(e.date)].filter(Boolean).join(" · ")}
                  {partners.length ? ` · ${partners.map(name).join(", ")}` : ""}
                </p>
              ))}
            </li>
          );
        })}
      </ul>
      {people.length > visible.length ? (
        <button type="button" className={MORE} onClick={() => setEveryone(true)}>
          Pokaż wszystkie osoby ({people.length})
        </button>
      ) : null}

      {open !== null && slides.length ? (
        <Viewer slides={slides} start={open} label={section.name} onClose={() => setOpen(null)} onSelectPerson={(id) => router.push(`/drzewo?osoba=${id}`)} />
      ) : null}
    </div>
  );
}

const MORE = "mt-2 inline-flex min-h-10 items-center rounded-full border border-border px-4 text-[13px] font-medium hover:bg-bg";
