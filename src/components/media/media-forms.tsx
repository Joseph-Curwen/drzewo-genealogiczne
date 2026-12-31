"use client";

import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import type { ChangeInput } from "@/lib/changes";
import { makeLabel } from "@/lib/changes/describe";
import { EMPTY_DATE, dateToForm, formToDate } from "@/lib/dates/form";
import { MEDIA_KIND_LABEL } from "@/lib/labels";
import { ACCEPT_INPUT, LIMITS } from "@/lib/media/files";
import { fileUrl, isPdfItem, thumbUrl, type MediaItem, type MediaKind, type MediaText, type Rect } from "@/lib/media/model";
import { displayName } from "@/lib/persons/format";
import type { TreeData } from "@/lib/tree/model";
import { apiGet, newId } from "@/components/edit/api";
import { useEdit } from "@/components/edit/edit-context";
import { useConfirm } from "@/components/edit/modal";
import { btn, FormActions, FuzzyDateInput, SelectField, TextArea } from "@/components/edit/fields";
import { PersonPicker } from "@/components/edit/person-picker";
import { PlaceInput, placeChanges, placeFrom } from "@/components/edit/place-input";
import { checkInput, isPdfFile, prepareImage, preparePdf, type PreparedFile } from "./process";
import { uploadAndSave } from "./upload";

/*
  Formularze plików w karcie osoby (tryb edycji):
  - MediaUploadForm — wgrywanie (przeciągnij-upuść, aparat/galeria na telefonie, wiele plików naraz) z opisem,
  - MediaEditForm — opis, osoby na zdjęciu z zaznaczeniem twarzy, zdarzenie (np. nagrobek → pochówek), usunięcie,
  - ProfilePhotoForm — wybór zdjęcia profilowego i przycięcie do kwadratu/koła.
*/

const KIND_OPTIONS = Object.entries(MEDIA_KIND_LABEL) as [MediaKind, string][];

type TagDraft = { tagId: string | null; personId: string; name: string; face: Rect | null };

/** Kontekst formularza: osoba z karty, jej zdarzenia (do „dotyczy zdarzenia”). */
export type MediaPerson = { id: string; name: string; events: { id: string; label: string; type: string }[] };

function TagsEditor({
  tags,
  setTags,
  tree,
  imageId,
  localPreview,
}: {
  tags: TagDraft[];
  setTags: (t: TagDraft[]) => void;
  tree: TreeData;
  /** Zdjęcie do zaznaczania twarzy (tylko zapisane zdjęcia, nie PDF). */
  imageId?: string | null;
  localPreview?: string | null;
}) {
  const [adding, setAdding] = useState(false);
  const [marking, setMarking] = useState<string | null>(null);
  const src = imageId ? thumbUrl(imageId) : (localPreview ?? null);
  return (
    <fieldset className="rounded-[12px] border border-border p-3">
      <legend className="px-1 text-[13px] font-medium">Osoby na zdjęciu / w dokumencie</legend>
      {src && tags.length ? (
        <FaceCanvas
          src={src}
          tags={tags}
          marking={marking}
          onMark={(face) => {
            setTags(tags.map((t) => (t.personId === marking ? { ...t, face } : t)));
            setMarking(null);
          }}
        />
      ) : null}
      {marking ? <p className="mt-1 text-[13px] text-accent">Zaznacz twarz: przeciągnij prostokąt na zdjęciu.</p> : null}
      <ul className="mt-2 space-y-1">
        {tags.map((t) => (
          <li key={t.personId} className="flex min-h-11 flex-wrap items-center gap-2">
            <span className="min-w-0 flex-1 truncate">{t.name}</span>
            {src ? (
              <button type="button" className={btn.small} aria-pressed={marking === t.personId} onClick={() => setMarking(marking === t.personId ? null : t.personId)}>
                {t.face ? "Zmień twarz" : "Zaznacz twarz"}
              </button>
            ) : null}
            {t.face ? (
              <button type="button" className={btn.small} onClick={() => setTags(tags.map((x) => (x.personId === t.personId ? { ...x, face: null } : x)))}>
                Bez zaznaczenia
              </button>
            ) : null}
            <button type="button" className={btn.small} aria-label={`Usuń z oznaczonych: ${t.name}`} onClick={() => setTags(tags.filter((x) => x.personId !== t.personId))}>
              Usuń
            </button>
          </li>
        ))}
      </ul>
      {tags.length === 0 ? <p className="text-[13px] text-muted">Nikt nie jest oznaczony.</p> : null}
      {adding ? (
        <div className="mt-2">
          <PersonPicker
            tree={tree}
            exclude={tags.map((t) => t.personId)}
            value={null}
            label="Dodaj osobę"
            onChange={(pid) => {
              if (!pid) return;
              const p = tree.persons.find((x) => x.id === pid);
              if (p) setTags([...tags, { tagId: null, personId: pid, name: displayName(p), face: null }]);
              setAdding(false);
            }}
          />
          <button type="button" className={`${btn.link} mt-1`} onClick={() => setAdding(false)}>
            Anuluj
          </button>
        </div>
      ) : (
        <button type="button" className={`${btn.link} mt-1`} onClick={() => setAdding(true)}>
          + Oznacz osobę
        </button>
      )}
    </fieldset>
  );
}

/** Zdjęcie z zaznaczeniami twarzy; w trybie zaznaczania przeciągnięcie rysuje prostokąt (ułamki 0–1). */
function FaceCanvas({ src, tags, marking, onMark }: { src: string; tags: TagDraft[]; marking: string | null; onMark: (r: Rect) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<{ a: { x: number; y: number }; b: { x: number; y: number } } | null>(null);
  const at = (e: RPointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };
  const rect = (d: NonNullable<typeof draft>): Rect => ({
    x: Math.min(d.a.x, d.b.x),
    y: Math.min(d.a.y, d.b.y),
    w: Math.abs(d.a.x - d.b.x),
    h: Math.abs(d.a.y - d.b.y),
  });
  return (
    <div
      ref={ref}
      data-testid="zaznaczanie-twarzy"
      className={`relative mx-auto w-fit select-none ${marking ? "cursor-crosshair touch-none" : ""}`}
      onPointerDown={(e) => {
        if (!marking) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const p = at(e);
        setDraft({ a: p, b: p });
      }}
      onPointerMove={(e) => draft && setDraft({ ...draft, b: at(e) })}
      onPointerUp={() => {
        if (!draft) return;
        const r = rect(draft);
        setDraft(null);
        if (r.w > 0.02 && r.h > 0.02) onMark(r);
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="" draggable={false} className="block max-h-72 max-w-full rounded-[8px]" />
      {tags
        .filter((t) => t.face && t.personId !== marking)
        .map((t) => (
          <div
            key={t.personId}
            className="pointer-events-none absolute rounded-[4px] border-2 border-accent"
            style={{ left: `${t.face!.x * 100}%`, top: `${t.face!.y * 100}%`, width: `${t.face!.w * 100}%`, height: `${t.face!.h * 100}%` }}
          >
            <span className="absolute top-full left-0 mt-0.5 rounded bg-accent px-1 text-[11px] whitespace-nowrap text-on-accent">{t.name}</span>
          </div>
        ))}
      {draft ? (
        <div
          className="pointer-events-none absolute border-2 border-dashed border-accent bg-accent/10"
          style={(() => {
            const r = rect(draft);
            return { left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` };
          })()}
        />
      ) : null}
    </div>
  );
}

type Picked = { file: File; pdf: boolean; preview: string | null };

/** Wgrywanie plików z opisem wspólnym dla całej paczki. */
export function MediaUploadForm({
  person,
  tree,
  defaultKind,
  eventId = null,
  title = "Dodaj zdjęcia lub dokumenty",
  onDone,
  onCancel,
}: {
  person: MediaPerson;
  tree: TreeData;
  defaultKind: MediaKind;
  eventId?: string | null;
  title?: string;
  onDone: () => void;
  onCancel: () => void;
}) {
  const edit = useEdit();
  const [picked, setPicked] = useState<Picked[]>([]);
  const [kind, setKind] = useState<MediaKind>(defaultKind);
  const [caption, setCaption] = useState("");
  const [date, setDate] = useState(EMPTY_DATE);
  const [place, setPlace] = useState(placeFrom(null, null));
  const [tags, setTags] = useState<TagDraft[]>([{ tagId: null, personId: person.id, name: person.name, face: null }]);
  const [asProfile, setAsProfile] = useState(defaultKind === "portret");
  const [progress, setProgress] = useState<{ phase: string; fraction: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => () => picked.forEach((p) => p.preview && URL.revokeObjectURL(p.preview)), [picked]);

  const add = async (list: FileList | File[]) => {
    const files = [...list];
    const problems: string[] = [];
    const ok: Picked[] = [];
    for (const f of files) {
      const problem = await checkInput(f);
      if (problem) problems.push(problem);
      else {
        const pdf = await isPdfFile(f);
        ok.push({ file: f, pdf, preview: pdf ? null : URL.createObjectURL(f) });
      }
    }
    const next = [...picked, ...ok].slice(0, LIMITS.filesAtOnce);
    if (picked.length + ok.length > LIMITS.filesAtOnce) problems.push(`Naraz można dodać najwyżej ${LIMITS.filesAtOnce} plików.`);
    setPicked(next);
    if (next.some((p) => p.pdf) && kind !== "dokument") setKind("dokument");
    setError(problems.length ? problems.join(" ") : null);
  };

  const images = picked.filter((p) => !p.pdf);
  const canProfile = images.length === 1;
  const saving = progress !== null;

  const submit = async () => {
    if (!picked.length) return setError("Wybierz przynajmniej jeden plik.");
    const d = formToDate(date);
    if (!d.ok) return setError(d.error);
    setError(null);
    setProgress({ phase: "Przygotowywanie plików…", fraction: 0 });
    let prepared: PreparedFile[];
    try {
      prepared = [];
      for (const p of picked) prepared.push(p.pdf ? await preparePdf(p.file) : await prepareImage(p.file, kind === "dokument"));
    } catch (e) {
      setProgress(null);
      return setError(e instanceof Error ? e.message : "Nie udało się przygotować plików.");
    }
    const pl = placeChanges(place);
    const noun = picked.length === 1 ? (picked[0]!.pdf || kind === "dokument" ? "dokument" : "zdjęcie") : `pliki (${picked.length})`;
    const res = await edit.run(
      () =>
        uploadAndSave({
          files: prepared,
          label: makeLabel("dodac", `${noun}: ${caption.trim() || person.name}`),
          onProgress: (fraction) => setProgress({ phase: "Wysyłanie…", fraction }),
          changes: (ids) => {
            const out: ChangeInput[] = [...pl.changes];
            ids.forEach((mediaId) => {
              out.push({
                op: "create",
                entity: "media",
                id: mediaId,
                data: { kind, caption, ...d.value, placeId: pl.placeId, eventId },
              });
              for (const t of tags) {
                out.push({ op: "create", entity: "mediaTag", id: newId(), data: { mediaId, personId: t.personId, face: picked.length === 1 ? t.face : null } });
              }
            });
            if (asProfile && canProfile) {
              const idx = picked.findIndex((p) => !p.pdf);
              const face = tags.find((t) => t.personId === person.id)?.face ?? null;
              out.push({ op: "update", entity: "person", id: person.id, data: { profileMediaId: ids[idx], profileCrop: face ? squareAround(face, prepared[idx]!) : null } });
            }
            return out;
          },
        }),
      picked.length === 1 ? "Zapisano plik" : `Zapisano pliki (${picked.length})`,
    );
    setProgress(null);
    if (res) onDone();
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      data-testid="formularz-wgrywania"
    >
      <h3 className="mb-1 font-semibold">{title}</h3>
      <p className="mb-3 text-[13px] text-muted">{person.name}</p>
      <div
        className={`rounded-[12px] border-2 border-dashed p-4 text-center transition-colors ${over ? "border-accent bg-accent-soft" : "border-border"}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          if (e.dataTransfer.files.length) void add(e.dataTransfer.files);
        }}
      >
        <p className="text-[13px] text-muted">
          <span className="hidden sm:inline">Przeciągnij pliki tutaj albo </span>
          wybierz zdjęcia (JPG, PNG, WebP) lub PDF.
        </p>
        <button type="button" className={`${btn.secondary} mt-2`} onClick={() => input.current?.click()} disabled={saving}>
          Wybierz pliki…
        </button>
        <input
          ref={input}
          type="file"
          multiple
          accept={ACCEPT_INPUT}
          className="sr-only"
          data-testid="wybierz-pliki"
          aria-label="Wybierz pliki"
          onChange={(e) => {
            if (e.target.files?.length) void add(e.target.files);
            e.target.value = "";
          }}
        />
      </div>

      {picked.length ? (
        <ul className="mt-3 grid grid-cols-4 gap-2" aria-label="Wybrane pliki">
          {picked.map((p, i) => (
            <li key={`${p.file.name}-${i}`} className="relative">
              {p.preview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={p.preview} alt={p.file.name} className="aspect-square w-full rounded-[8px] object-cover" />
              ) : (
                <div className="grid aspect-square w-full place-items-center rounded-[8px] bg-bg text-[12px] font-semibold text-muted">PDF</div>
              )}
              {!saving ? (
                <button
                  type="button"
                  aria-label={`Usuń z listy: ${p.file.name}`}
                  className="absolute -top-2 -right-2 grid h-7 w-7 place-items-center rounded-full border border-border bg-surface text-sm"
                  onClick={() => setPicked(picked.filter((_, j) => j !== i))}
                >
                  ×
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="mt-3 space-y-3">
        <SelectField label="Rodzaj" value={kind} onChange={setKind} options={KIND_OPTIONS} />
        <TextArea label="Podpis (opcjonalnie)" value={caption} onChange={setCaption} rows={2} />
        <FuzzyDateInput label="Data zdjęcia / dokumentu (opcjonalnie)" value={date} onChange={setDate} />
        <PlaceInput label="Miejsce (opcjonalnie)" value={place} onChange={setPlace} />
        <TagsEditor tags={tags} setTags={setTags} tree={tree} localPreview={picked.length === 1 ? (picked[0]!.preview ?? null) : null} />
        {canProfile && tags.some((t) => t.personId === person.id) ? (
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" className="h-5 w-5 accent-[var(--accent)]" checked={asProfile} onChange={(e) => setAsProfile(e.target.checked)} />
            Ustaw jako zdjęcie profilowe: {person.name}
          </label>
        ) : null}
      </div>
      {progress ? (
        <div className="mt-3" role="status" aria-live="polite">
          <p className="text-[13px] text-muted">{progress.phase}</p>
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-bg">
            <div className="h-full bg-accent transition-[width]" style={{ width: `${Math.round(progress.fraction * 100)}%` }} />
          </div>
        </div>
      ) : null}
      <FormActions error={error} saving={saving} onCancel={onCancel} label={picked.length > 1 ? `Zapisz pliki (${picked.length})` : "Zapisz"} />
    </form>
  );
}

/** Kwadrat (w pikselach) wokół zaznaczonej twarzy, z marginesem — domyślne przycięcie zdjęcia profilowego. */
function squareAround(face: Rect, size: { width: number | null; height: number | null }): Rect | null {
  if (!size.width || !size.height) return null;
  const W = size.width;
  const H = size.height;
  const side = Math.min(Math.max(face.w * W, face.h * H) * 1.6, W, H);
  const cx = (face.x + face.w / 2) * W;
  const cy = (face.y + face.h / 2) * H;
  const x = Math.min(Math.max(0, cx - side / 2), W - side);
  const y = Math.min(Math.max(0, cy - side / 2), H - side);
  return { x: x / W, y: y / H, w: side / W, h: side / H };
}

/** Edycja zapisanego pliku: opis, osoby, twarze, zdarzenie; usunięcie (do kosza na 30 dni). */
export function MediaEditForm({
  item,
  person,
  tree,
  onDone,
  onCancel,
}: {
  item: MediaItem;
  person: MediaPerson;
  tree: TreeData;
  onDone: () => void;
  onCancel: () => void;
}) {
  const edit = useEdit();
  const [ask, confirmDialog] = useConfirm();
  const pdf = isPdfItem(item);
  const [kind, setKind] = useState<MediaKind>(item.kind);
  const [caption, setCaption] = useState(item.caption ?? "");
  const [date, setDate] = useState(() => dateToForm(item.dateRow));
  const [place, setPlace] = useState(placeFrom(item.placeId, item.place));
  const [eventId, setEventId] = useState(item.eventId ?? "");
  const [tags, setTags] = useState<TagDraft[]>(item.tags.map((t) => ({ tagId: t.id, personId: t.personId, name: t.name, face: t.face })));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Treść pobieramy osobno; zapisujemy tylko to, co ktoś w niej zmienił (nieudane wczytanie niczego nie skasuje).
  const [loadedText, setLoadedText] = useState<MediaText | null>(item.hasText ? null : { transcription: null, translation: null });
  const [text, setText] = useState({ transcription: "", translation: "" });
  const [textError, setTextError] = useState<string | null>(null);
  useEffect(() => {
    if (!item.hasText) return;
    const ctrl = new AbortController();
    apiGet<MediaText>(`/api/pliki/${item.id}/tresc`, ctrl.signal)
      .then((t) => {
        setLoadedText(t);
        setText({ transcription: t.transcription ?? "", translation: t.translation ?? "" });
      })
      .catch((e: Error) => {
        if (!ctrl.signal.aborted) setTextError(e.message);
      });
    return () => ctrl.abort();
  }, [item.id, item.hasText]);
  const withText = pdf || kind === "dokument" || item.hasText;
  const name = item.caption ?? (pdf ? "dokument PDF" : "zdjęcie");

  const submit = async () => {
    const d = formToDate(date);
    if (!d.ok) return setError(d.error);
    const pl = placeChanges(place);
    const newText = loadedText && withText ? Object.fromEntries((["transcription", "translation"] as const).filter((k) => text[k].trim() !== (loadedText[k] ?? "")).map((k) => [k, text[k]])) : {};
    const changes: ChangeInput[] = [
      ...pl.changes,
      { op: "update", entity: "media", id: item.id, data: { kind, caption, ...d.value, placeId: pl.placeId, eventId: eventId || null, ...newText } },
    ];
    const before = new Map(item.tags.map((t) => [t.personId, t]));
    for (const t of tags) {
      const old = before.get(t.personId);
      if (!old) changes.push({ op: "create", entity: "mediaTag", id: newId(), data: { mediaId: item.id, personId: t.personId, face: t.face } });
      else if (JSON.stringify(old.face) !== JSON.stringify(t.face)) changes.push({ op: "update", entity: "mediaTag", id: old.id, data: { face: t.face } });
      before.delete(t.personId);
    }
    for (const old of before.values()) changes.push({ op: "delete", entity: "mediaTag", id: old.id });
    setSaving(true);
    setError(null);
    const res = await edit.save(changes, makeLabel("zmienic", `${pdf || kind === "dokument" ? "dokument" : "zdjęcie"}: ${caption.trim() || person.name}`));
    setSaving(false);
    if (res) onDone();
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      data-testid="edycja-pliku"
    >
      {confirmDialog}
      <h3 className="mb-3 font-semibold">{pdf ? "Dokument PDF" : "Zdjęcie"}</h3>
      {pdf ? (
        <a href={fileUrl(item.id)} target="_blank" rel="noopener noreferrer" className={btn.link}>
          Otwórz PDF{item.pageCount ? ` (${item.pageCount} str.)` : ""}
        </a>
      ) : null}
      <div className="mt-2 space-y-3">
        <SelectField label="Rodzaj" value={kind} onChange={setKind} options={KIND_OPTIONS} />
        <TextArea label="Podpis" value={caption} onChange={setCaption} rows={2} />
        <FuzzyDateInput label="Data zdjęcia / dokumentu" value={date} onChange={setDate} />
        <PlaceInput label="Miejsce" value={place} onChange={setPlace} />
        {person.events.length ? (
          <SelectField
            label="Dotyczy zdarzenia (np. nagrobek → pochówek)"
            value={eventId}
            onChange={setEventId}
            options={[["", "—"] as const, ...person.events.map((e) => [e.id, e.label] as const)]}
          />
        ) : null}
        {withText ? (
          loadedText ? (
            <>
              <TextArea label="Treść dokumentu (w języku oryginału)" value={text.transcription} onChange={(v) => setText((t) => ({ ...t, transcription: v }))} rows={6} />
              <TextArea label="Tłumaczenie na polski" value={text.translation} onChange={(v) => setText((t) => ({ ...t, translation: v }))} rows={6} />
            </>
          ) : (
            <p className="text-[13px] text-muted">{textError ? `Nie udało się wczytać treści dokumentu (${textError}) — pozostałe pola możesz zapisać.` : "Wczytywanie treści dokumentu…"}</p>
          )
        ) : null}
        <TagsEditor tags={tags} setTags={setTags} tree={tree} imageId={!pdf && item.hasThumb ? item.id : null} />
      </div>
      <FormActions error={error} saving={saving} onCancel={onCancel} />
      <button
        type="button"
        className={`${btn.danger} mt-1`}
        onClick={async () => {
          if (!(await ask({ title: "Usunąć ten plik?", text: "Będzie można go przywrócić z historii zmian przez 30 dni.", confirmLabel: "Usuń plik", danger: true }))) return;
          const res = await edit.save([{ op: "delete", entity: "media", id: item.id }], makeLabel("usunac", `${pdf ? "dokument" : "zdjęcie"}: ${name}`));
          if (res) onDone();
        }}
      >
        Usuń plik
      </button>
    </form>
  );
}

/** Zdjęcie profilowe: wybór spośród zdjęć osoby i przycięcie (kwadrat; na kartach wyświetlany jako koło). */
export function ProfilePhotoForm({
  personId,
  personName,
  media,
  current,
  onDone,
  onCancel,
}: {
  personId: string;
  personName: string;
  media: MediaItem[];
  current: { mediaId: string; crop: Rect | null } | null;
  onDone: () => void;
  onCancel: () => void;
}) {
  const edit = useEdit();
  const photos = useMemo(() => media.filter((m) => !isPdfItem(m) && m.hasThumb && m.width && m.height), [media]);
  const [chosen, setChosen] = useState<string | null>(current?.mediaId ?? photos[0]?.id ?? null);
  const item = photos.find((p) => p.id === chosen) ?? null;
  const initial = (m: MediaItem | null, crop: Rect | null): Rect | null => {
    if (!m?.width || !m.height) return null;
    if (crop) return crop;
    const side = Math.min(m.width, m.height);
    return { x: (m.width - side) / 2 / m.width, y: (m.height - side) / 2 / m.height, w: side / m.width, h: side / m.height };
  };
  const [crop, setCrop] = useState<Rect | null>(() => initial(item, current?.mediaId === chosen ? (current?.crop ?? null) : null));
  const [saving, setSaving] = useState(false);

  if (!photos.length) {
    return (
      <div>
        <p className="text-muted">Ta osoba nie ma jeszcze zdjęć. Dodaj zdjęcie w zakładce „Zdjęcia”.</p>
        <button type="button" className={`${btn.secondary} mt-3`} onClick={onCancel}>
          Wróć
        </button>
      </div>
    );
  }

  const save = async (changes: ChangeInput[], verb: "ustawic" | "usunac") => {
    setSaving(true);
    const res = await edit.save(changes, makeLabel(verb, `zdjęcie profilowe: ${personName}`));
    setSaving(false);
    if (res) onDone();
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (chosen) void save([{ op: "update", entity: "person", id: personId, data: { profileMediaId: chosen, profileCrop: crop } }], "ustawic");
      }}
      data-testid="zdjecie-profilowe"
    >
      <h3 className="mb-2 font-semibold">Zdjęcie profilowe</h3>
      <ul className="mb-3 flex gap-2 overflow-x-auto pb-1" aria-label="Zdjęcia osoby">
        {photos.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              aria-pressed={p.id === chosen}
              aria-label={p.caption ?? "zdjęcie"}
              onClick={() => {
                setChosen(p.id);
                setCrop(initial(p, null));
              }}
              className={`block h-16 w-16 overflow-hidden rounded-[8px] border-2 ${p.id === chosen ? "border-accent" : "border-transparent"}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={thumbUrl(p.id)} alt="" className="h-full w-full object-cover" />
            </button>
          </li>
        ))}
      </ul>
      {item && crop ? <CropBox item={item} crop={crop} onChange={setCrop} /> : null}
      <p className="mt-2 text-[12px] text-muted">Przesuń ramkę i dobierz jej wielkość — na drzewie zdjęcie będzie w kółku.</p>
      <FormActions saving={saving} onCancel={onCancel} label="Ustaw zdjęcie" />
      {current ? (
        <button type="button" className={`${btn.danger} mt-1`} onClick={() => void save([{ op: "update", entity: "person", id: personId, data: { profileMediaId: null, profileCrop: null } }], "usunac")}>
          Usuń zdjęcie profilowe
        </button>
      ) : null}
    </form>
  );
}

/** Ramka przycięcia (kwadrat w pikselach) na miniaturze: przeciąganie + suwak wielkości. */
function CropBox({ item, crop, onChange }: { item: MediaItem; crop: Rect; onChange: (r: Rect) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; crop: Rect } | null>(null);
  const W = item.width!;
  const H = item.height!;
  const sidePx = crop.w * W;
  const maxSide = Math.min(W, H);
  const setSide = (side: number) => {
    const cx = (crop.x + crop.w / 2) * W;
    const cy = (crop.y + crop.h / 2) * H;
    const x = Math.min(Math.max(0, cx - side / 2), W - side);
    const y = Math.min(Math.max(0, cy - side / 2), H - side);
    onChange({ x: x / W, y: y / H, w: side / W, h: side / H });
  };
  return (
    <div>
      <div
        ref={ref}
        className="relative mx-auto w-fit touch-none select-none"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, y: e.clientY, crop };
        }}
        onPointerMove={(e) => {
          if (!drag.current || !ref.current) return;
          const r = ref.current.getBoundingClientRect();
          const d = drag.current;
          const x = Math.min(Math.max(0, d.crop.x + (e.clientX - d.x) / r.width), 1 - d.crop.w);
          const y = Math.min(Math.max(0, d.crop.y + (e.clientY - d.y) / r.height), 1 - d.crop.h);
          onChange({ ...d.crop, x, y });
        }}
        onPointerUp={() => (drag.current = null)}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={thumbUrl(item.id)} alt="" draggable={false} className="block max-h-72 max-w-full rounded-[8px]" />
        <div
          className="absolute cursor-move rounded-full border-2 border-white shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]"
          style={{ left: `${crop.x * 100}%`, top: `${crop.y * 100}%`, width: `${crop.w * 100}%`, height: `${crop.h * 100}%` }}
          data-testid="ramka-przyciecia"
        />
      </div>
      <label className="mt-2 block text-[13px] text-muted">
        Wielkość ramki
        <input
          type="range"
          className="mt-1 block w-full accent-[var(--accent)]"
          min={Math.round(maxSide * 0.1)}
          max={maxSide}
          value={Math.round(sidePx)}
          onChange={(e) => setSide(Number(e.target.value))}
        />
      </label>
    </div>
  );
}
