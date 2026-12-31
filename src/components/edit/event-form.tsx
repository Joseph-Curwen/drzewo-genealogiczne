"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import type { ChangeInput } from "@/lib/changes";
import { makeLabel } from "@/lib/changes/describe";
import { formatPl, fromRow } from "@/lib/dates";
import { dateToForm, formToDate } from "@/lib/dates/form";
import { EVENT_GEN, EVENT_LABEL, LINK_KIND_LABEL } from "@/lib/labels";
import type { EditCitation, EditEvent } from "@/lib/persons/edit-data";
import { apiGet, newId } from "./api";
import { checkInput, isPdfFile, prepareImage, preparePdf, type PreparedFile } from "@/components/media/process";
import { uploadAndSave } from "@/components/media/upload";
import { ACCEPT_INPUT } from "@/lib/media/files";
import { isPdfItem, thumbUrl, type MediaItem } from "@/lib/media/model";
import { normalizeSearch, searchTerms } from "@/lib/search/normalize";
import { useEdit } from "./edit-context";
import { btn, fieldClass, FormActions, FuzzyDateInput, SelectField, TextArea, TextField } from "./fields";
import { PlaceInput, placeChanges, placeFrom } from "./place-input";

const MapPicker = dynamic(() => import("./map-picker").then((m) => m.MapPicker), { ssr: false });

/** Kolejność jak w specyfikacji (sekcja 4 „events”). */
export const PERSON_TYPE_OPTIONS = [
  "urodzenie",
  "chrzest",
  "bierzmowanie",
  "edukacja",
  "sluzba_wojskowa",
  "praca",
  "przeprowadzka",
  "emigracja",
  "odznaczenie",
  "smierc",
  "pochowek",
  "inne",
] as const;
export const UNION_TYPE_OPTIONS = ["slub_cywilny", "slub_koscielny", "slub", "zareczyny", "rozwod", "separacja", "inne"] as const;

const typeLabel = (t: string) => (t === "pochowek" ? "Pogrzeb / pochówek" : t === "inne" ? "Inne (własna nazwa)" : (EVENT_LABEL[t] ?? t));

/** „datę chrztu” / „datę „Wyjazd do Ameryki”” — do historii zmian. */
export function eventNoun(type: string, customLabel: string | null): string {
  return type === "inne" ? `datę „${customLabel ?? "inne"}”` : `datę ${EVENT_GEN[type] ?? type}`;
}

export function eventTitle(e: Pick<EditEvent, "type" | "customLabel">): string {
  return e.type === "inne" ? (e.customLabel ?? "Inne") : (EVENT_LABEL[e.type] ?? e.type);
}

export function eventSummary(e: EditEvent): string {
  return [formatPl(fromRow(e)), e.placeName].filter(Boolean).join(", ") || "data nieznana";
}

type NewCitation = { url: string; title: string; kind: keyof typeof LINK_KIND_LABEL; reference: string; page: string };
const EMPTY_CIT: NewCitation = { url: "", title: "", kind: "baza", reference: "", page: "" };
/** Dowód-plik: nowy (wgrywany przy zapisie) albo istniejący dokument. */
type FileCitation =
  | { source: "new"; file: File; pdf: boolean; reference: string; page: string }
  | { source: "existing"; media: MediaItem; reference: string; page: string };

const citationLabel = (c: EditCitation) =>
  c.reference ?? c.mediaCaption ?? c.title ?? c.url ?? (c.mediaMime === "application/pdf" ? "dokument PDF" : c.mediaId ? "skan" : "dokument");

/**
 * Dodawanie / edycja zdarzenia (daty) osoby albo związku: typ, data niepewna, miejsce, opis;
 * dla pochówku dane grobu z GPS; dowody w postaci linków (pliki w E4).
 */
export function EventForm({
  owner,
  subjectName,
  event,
  initialType,
  documents = [],
  onDone,
  onCancel,
}: {
  owner: { personId: string } | { unionId: string };
  subjectName: string;
  event?: EditEvent;
  initialType?: string;
  /** Dokumenty osoby (do „wybierz istniejący dokument”); pozostałe dokumenty drzewa dociągane na żądanie. */
  documents?: MediaItem[];
  onDone: () => void;
  onCancel: () => void;
}) {
  const edit = useEdit();
  const isUnion = "unionId" in owner;
  const options = isUnion ? UNION_TYPE_OPTIONS : PERSON_TYPE_OPTIONS;
  const [type, setType] = useState<string>(event?.type ?? initialType ?? options[0]);
  const [customLabel, setCustomLabel] = useState(event?.customLabel ?? "");
  const [date, setDate] = useState(() => dateToForm(event));
  const [place, setPlace] = useState(() => placeFrom(event?.placeId ?? null, event?.placeName ?? null));
  const [description, setDescription] = useState(event?.description ?? "");
  const [grave, setGrave] = useState({
    section: event?.cemeterySection ?? "",
    row: event?.graveRow ?? "",
    number: event?.graveNumber ?? "",
    lat: event?.graveLat ?? null,
    lng: event?.graveLng ?? null,
  });
  const [showGraveMap, setShowGraveMap] = useState(false);
  const [removed, setRemoved] = useState<string[]>([]);
  const [newCits, setNewCits] = useState<NewCitation[]>([]);
  const [fileCits, setFileCits] = useState<FileCitation[]>([]);
  const [picking, setPicking] = useState<MediaItem[] | null>(null);
  const [docQuery, setDocQuery] = useState("");
  const docTerms = searchTerms(docQuery);
  const pickable = (picking ?? []).filter((m) => {
    const text = normalizeSearch([m.caption, m.source, ...m.tags.map((t) => t.name)].filter(Boolean).join(" "));
    return docTerms.every((t) => text.includes(t));
  });
  const [progress, setProgress] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const burial = type === "pochowek";
  const existing = (event?.citations ?? []).filter((c) => !removed.includes(c.id));

  const submit = async () => {
    const d = formToDate(date);
    if (!d.ok) return setError(d.error);
    if (type === "inne" && !customLabel.trim()) return setError("Wpisz nazwę zdarzenia.");
    for (const c of newCits) {
      if (!/^https?:\/\/\S+$/i.test(c.url.trim())) return setError("Adres dowodu musi zaczynać się od http:// lub https://.");
      if (c.page && !/^\d+$/.test(c.page)) return setError("Numer strony wpisz cyframi.");
    }
    for (const c of fileCits) if (c.page && !/^\d+$/.test(c.page)) return setError("Numer strony wpisz cyframi.");
    const changes: ChangeInput[] = [];
    const pl = placeChanges(place);
    changes.push(...pl.changes);
    const id = event?.id ?? newId();
    const data = {
      ...owner,
      type,
      customLabel: type === "inne" ? customLabel : null,
      ...d.value,
      placeId: pl.placeId,
      description,
      cemeterySection: burial ? grave.section : null,
      graveRow: burial ? grave.row : null,
      graveNumber: burial ? grave.number : null,
      graveLat: burial ? grave.lat : null,
      graveLng: burial ? grave.lng : null,
    };
    changes.push(event ? { op: "update", entity: "event", id, data } : { op: "create", entity: "event", id, data });
    for (const cid of removed) changes.push({ op: "delete", entity: "citation", id: cid });
    for (const c of newCits) {
      const linkId = newId();
      changes.push({ op: "create", entity: "link", id: linkId, data: { url: c.url.trim(), title: c.title || null, kind: c.kind } });
      changes.push({
        op: "create",
        entity: "citation",
        id: newId(),
        data: { eventId: id, linkId, reference: c.reference || null, page: c.page ? Number(c.page) : null },
      });
    }
    for (const c of fileCits) {
      if (c.source !== "existing") continue;
      changes.push({
        op: "create",
        entity: "citation",
        id: newId(),
        data: { eventId: id, mediaId: c.media.id, reference: c.reference || null, page: c.page ? Number(c.page) : null },
      });
    }
    const when = d.value.dateYear ? `, ${formatPl(fromRow(d.value))}` : "";
    const label = makeLabel(event ? "zmienic" : "dodac", `${eventNoun(type, customLabel)}: ${subjectName}${when}`);
    setSaving(true);
    setError(null);
    const fresh = fileCits.filter((c): c is Extract<FileCitation, { source: "new" }> => c.source === "new");
    if (!fresh.length) {
      const res = await edit.save(changes, label);
      setSaving(false);
      if (res) onDone();
      return;
    }
    // Nowe pliki-dowody: wgranie + zapis razem ze zdarzeniem (jedna paczka w historii).
    let prepared: PreparedFile[];
    try {
      prepared = [];
      for (const c of fresh) prepared.push(c.pdf ? await preparePdf(c.file) : await prepareImage(c.file, true));
    } catch (e) {
      setSaving(false);
      return setError(e instanceof Error ? e.message : "Nie udało się przygotować pliku.");
    }
    setProgress(0);
    const res = await edit.run(
      () =>
        uploadAndSave({
          files: prepared,
          label,
          onProgress: setProgress,
          changes: (ids) => [
            ...changes,
            ...fresh.flatMap((c, i): ChangeInput[] => [
              { op: "create", entity: "media", id: ids[i], data: { kind: "dokument", caption: c.reference || c.file.name.replace(/\.[^.]+$/, "") } },
              {
                op: "create",
                entity: "citation",
                id: newId(),
                data: { eventId: id, mediaId: ids[i], reference: c.reference || null, page: c.page ? Number(c.page) : null },
              },
            ]),
          ],
        }),
      "Zapisano",
    );
    setProgress(null);
    setSaving(false);
    if (res) onDone();
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <h3 className="mb-3 font-semibold">{event ? `Zmień datę: ${eventTitle(event)}` : "Dodaj datę"}</h3>
      <div className="space-y-3">
        <SelectField label="Rodzaj" value={type} onChange={setType} options={options.map((t) => [t, typeLabel(t)] as const)} />
        {type === "inne" ? <TextField label="Nazwa zdarzenia" value={customLabel} onChange={setCustomLabel} placeholder="np. Wyjazd do Ameryki" /> : null}
        <FuzzyDateInput label="Data" value={date} onChange={setDate} />
        <PlaceInput label={burial ? "Cmentarz" : "Miejsce"} value={place} onChange={setPlace} defaultKind={burial ? "cmentarz" : "miejscowosc"} />
        {burial ? (
          <fieldset className="rounded-[12px] border border-border p-3">
            <legend className="px-1 text-[13px] font-medium">Grób</legend>
            <div className="grid grid-cols-3 gap-2">
              <TextField label="Kwatera" value={grave.section} onChange={(v) => setGrave({ ...grave, section: v })} />
              <TextField label="Rząd" value={grave.row} onChange={(v) => setGrave({ ...grave, row: v })} />
              <TextField label="Nr grobu" value={grave.number} onChange={(v) => setGrave({ ...grave, number: v })} />
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="text-[13px] text-muted">
                GPS grobu: {grave.lat != null && grave.lng != null ? `${grave.lat.toFixed(6)}, ${grave.lng.toFixed(6)}` : "nie ustawiono"}
              </span>
              <button type="button" className={btn.small} onClick={() => setShowGraveMap((v) => !v)} aria-expanded={showGraveMap}>
                {showGraveMap ? "Ukryj mapę" : "Ustaw na mapie"}
              </button>
              {grave.lat != null ? (
                <button type="button" className={btn.small} onClick={() => setGrave({ ...grave, lat: null, lng: null })}>
                  Wyczyść
                </button>
              ) : null}
            </div>
            {showGraveMap ? (
              <div className="mt-2">
                <MapPicker
                  label="Położenie grobu"
                  lat={grave.lat ?? place.lat}
                  lng={grave.lng ?? place.lng}
                  onChange={(lat, lng) => setGrave((g) => ({ ...g, lat, lng }))}
                />
                <p className="mt-1 text-[12px] text-muted">Przybliż mapę i kliknij dokładne miejsce grobu.</p>
              </div>
            ) : null}
          </fieldset>
        ) : null}
        <TextArea label="Opis (opcjonalnie)" value={description} onChange={setDescription} rows={2} />

        <fieldset className="rounded-[12px] border border-border p-3">
          <legend className="px-1 text-[13px] font-medium">Dowody</legend>
          {existing.length === 0 && newCits.length === 0 && fileCits.length === 0 ? (
            <p className="text-[13px] text-muted">Brak dowodów. Dodaj skan metryki, PDF, zrzut ekranu z bazy albo link.</p>
          ) : null}
          <ul className="space-y-1.5">
            {existing.map((c: EditCitation) => (
              <li key={c.id} className="flex items-center gap-2 text-[13px]">
                <span aria-hidden="true">📎</span>
                <span className="min-w-0 flex-1 truncate">
                  {citationLabel(c)}
                  {c.mediaId ? <span className="text-muted"> · {c.mediaMime === "application/pdf" ? "PDF" : "skan"}</span> : null}
                  {c.page ? <span className="text-muted">, s. {c.page}</span> : null}
                </span>
                <button type="button" className={btn.small} onClick={() => setRemoved([...removed, c.id])} aria-label={`Odepnij dowód: ${citationLabel(c)}`}>
                  Odepnij
                </button>
              </li>
            ))}
          </ul>
          {newCits.map((c, i) => {
            const set = (patch: Partial<NewCitation>) => setNewCits(newCits.map((x, j) => (j === i ? { ...x, ...patch } : x)));
            return (
              <div key={i} className="mt-2 space-y-2 rounded-[10px] bg-bg p-2">
                <TextField label="Adres strony (URL)" type="url" inputMode="url" value={c.url} onChange={(url) => set({ url })} placeholder="https://…" />
                <div className="grid grid-cols-2 gap-2">
                  <TextField label="Tytuł" value={c.title} onChange={(title) => set({ title })} />
                  <SelectField label="Rodzaj" value={c.kind} onChange={(kind) => set({ kind })} options={Object.entries(LINK_KIND_LABEL) as [NewCitation["kind"], string][]} />
                </div>
                <div className="grid grid-cols-[1fr_6rem] gap-2">
                  <TextField label="Sygnatura / opis" value={c.reference} onChange={(reference) => set({ reference })} placeholder="np. akt nr 45/1921" />
                  <TextField label="Strona" inputMode="numeric" value={c.page} onChange={(page) => set({ page: page.replace(/\D/g, "") })} />
                </div>
                <button type="button" className={btn.small} onClick={() => setNewCits(newCits.filter((_, j) => j !== i))}>
                  Usuń ten dowód
                </button>
              </div>
            );
          })}
          {fileCits.map((c, i) => {
            const set = (patch: { reference?: string; page?: string }) => setFileCits(fileCits.map((x, j) => (j === i ? { ...x, ...patch } : x)));
            const pdf = c.source === "new" ? c.pdf : isPdfItem(c.media);
            return (
              <div key={i} className="mt-2 space-y-2 rounded-[10px] bg-bg p-2" data-testid="dowod-plik">
                <p className="flex items-center gap-2 text-[13px]">
                  {c.source === "existing" && c.media.hasThumb ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={thumbUrl(c.media.id)} alt="" className="h-10 w-10 rounded object-cover" />
                  ) : (
                    <span className="grid h-10 w-10 place-items-center rounded bg-surface text-[11px] font-semibold text-muted">{pdf ? "PDF" : "plik"}</span>
                  )}
                  <span className="min-w-0 flex-1 truncate">{c.source === "new" ? `${c.file.name} (nowy plik)` : (c.media.caption ?? "dokument")}</span>
                </p>
                <div className="grid grid-cols-[1fr_6rem] gap-2">
                  <TextField label="Sygnatura / opis" value={c.reference} onChange={(reference) => set({ reference })} placeholder="np. akt nr 45/1921" />
                  {pdf ? <TextField label="Strona" inputMode="numeric" value={c.page} onChange={(page) => set({ page: page.replace(/\D/g, "") })} /> : <span />}
                </div>
                <button type="button" className={btn.small} onClick={() => setFileCits(fileCits.filter((_, j) => j !== i))}>
                  Usuń ten dowód
                </button>
              </div>
            );
          })}
          {picking ? (
            <div className="mt-2 rounded-[10px] border border-border p-2">
              <p className="mb-1 text-[13px] font-medium">Wybierz dokument</p>
              {picking.length === 0 ? <p className="text-[13px] text-muted">Nie ma jeszcze żadnych dokumentów.</p> : null}
              {picking.length > 6 ? (
                <input
                  type="search"
                  aria-label="Szukaj dokumentu"
                  placeholder="Podpis, źródło, osoba…"
                  value={docQuery}
                  onChange={(e) => setDocQuery(e.target.value)}
                  // Enter w tym polu nie może zapisać całego formularza.
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.preventDefault();
                  }}
                  className={`${fieldClass} mb-1`}
                />
              ) : null}
              {picking.length && !pickable.length ? <p className="text-[13px] text-muted">Nic nie pasuje.</p> : null}
              <ul className="max-h-60 space-y-1 overflow-y-auto">
                {pickable.map((m) => (
                  <li key={m.id}>
                    <button
                      type="button"
                      className="flex min-h-11 w-full items-center gap-2 rounded-[8px] px-1 text-left text-[13px] hover:bg-accent-soft"
                      onClick={() => {
                        setFileCits([...fileCits, { source: "existing", media: m, reference: "", page: "" }]);
                        setPicking(null);
                      }}
                    >
                      {m.hasThumb ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={thumbUrl(m.id)} alt="" loading="lazy" className="h-9 w-9 shrink-0 rounded object-cover" />
                      ) : (
                        <span className="grid h-9 w-9 shrink-0 place-items-center rounded bg-bg text-[10px] font-semibold">PDF</span>
                      )}
                      <span className="min-w-0 truncate">{m.caption ?? (isPdfItem(m) ? "dokument PDF" : "skan")}</span>
                    </button>
                  </li>
                ))}
              </ul>
              <button type="button" className={btn.link} onClick={() => setPicking(null)}>
                Anuluj
              </button>
            </div>
          ) : null}
          {progress !== null ? (
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-bg" role="progressbar" aria-label="Wysyłanie pliku" aria-valuenow={Math.round(progress * 100)}>
              <div className="h-full bg-accent" style={{ width: `${Math.round(progress * 100)}%` }} />
            </div>
          ) : null}
          <div className="mt-1 flex flex-col items-start">
            <label className={`${btn.link} cursor-pointer`}>
              + Wgraj plik (skan, zrzut ekranu, PDF)
              <input
                type="file"
                accept={ACCEPT_INPUT}
                className="sr-only"
                data-testid="dowod-wybierz-plik"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (!f) return;
                  const problem = await checkInput(f);
                  if (problem) return setError(problem);
                  setError(null);
                  setFileCits((list) => [...list, { source: "new", file: f, pdf: false, reference: "", page: "" }]);
                  const pdf = await isPdfFile(f);
                  setFileCits((list) => list.map((x) => (x.source === "new" && x.file === f ? { ...x, pdf } : x)));
                }}
              />
            </label>
            <button
              type="button"
              className={btn.link}
              onClick={async () => {
                setDocQuery("");
                setPicking(documents);
                try {
                  const all = await apiGet<{ documents: MediaItem[] }>("/api/pliki/dokumenty");
                  const known = new Set(documents.map((m) => m.id));
                  setPicking((cur) => (cur ? [...documents, ...all.documents.filter((m) => !known.has(m.id))] : cur));
                } catch {
                  /* zostają dokumenty tej osoby */
                }
              }}
            >
              + Wybierz istniejący dokument
            </button>
            <button type="button" className={btn.link} onClick={() => setNewCits([...newCits, { ...EMPTY_CIT }])}>
              + Dodaj link jako dowód
            </button>
          </div>
        </fieldset>
      </div>
      <FormActions error={error} saving={saving} onCancel={onCancel} />
    </form>
  );
}
