"use client";

import { useState } from "react";
import { newId } from "@/components/edit/api";
import { useEdit } from "@/components/edit/edit-context";
import { makeLabel } from "@/lib/changes/describe";
import type { MediaRegion, Rect } from "@/lib/media/model";

const CHIP = "inline-flex min-h-9 shrink-0 items-center rounded-full border px-3 text-[13px] whitespace-nowrap pointer-coarse:min-h-10";

/** Nazwane fragmenty skanu: stuknięcie przybliża, ponowne wraca do całości. Na telefonie jeden przewijany wiersz. */
export function RegionChips({ regions, selected, onSelect }: { regions: MediaRegion[]; selected: string | null; onSelect: (id: string | null) => void }) {
  if (!regions.length) return null;
  return (
    <div role="group" aria-label="Fragmenty skanu" data-testid="fragmenty-skanu" className="flex items-center gap-1.5 overflow-x-auto py-0.5 [scrollbar-width:none] sm:max-h-24 sm:flex-wrap sm:overflow-y-auto">
      <span className="shrink-0 text-white/60">Fragmenty:</span>
      {regions.map((r) => (
        <button
          key={r.id}
          type="button"
          aria-pressed={selected === r.id}
          onClick={() => onSelect(selected === r.id ? null : r.id)}
          className={`${CHIP} ${selected === r.id ? "border-[#ecb252] bg-[#ecb252] font-medium text-[#1c1814]" : "border-white/30 hover:bg-white/10"}`}
        >
          {r.label}
        </button>
      ))}
    </div>
  );
}

/** Tryb edycji: nowy fragment (prostokąt narysowany na skanie + nazwa) albo usunięcie wybranego. */
export function RegionEditor({
  mediaId,
  title,
  regions,
  selected,
  marking,
  drawn,
  onMarking,
  onChange,
}: {
  mediaId: string;
  title: string | null;
  regions: MediaRegion[];
  selected: MediaRegion | null;
  marking: boolean;
  drawn: Rect | null;
  onMarking: (on: boolean) => void;
  /** Lista po zapisie i fragment, który ma być wybrany. */
  onChange: (regions: MediaRegion[], select: string | null) => void;
}) {
  const edit = useEdit();
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const file = title ? `: ${title}` : "";

  const run = async (save: Promise<unknown>, done: () => void) => {
    setBusy(true);
    setError(null);
    const ok = await save;
    setBusy(false);
    if (ok) done();
    else setError("Nie udało się zapisać. Spróbuj ponownie.");
  };
  const stop = () => {
    setLabel("");
    setError(null);
    onMarking(false);
  };
  const add = () => {
    const name = label.trim();
    if (!name) return setError("Wpisz nazwę fragmentu, np. „wpis nr 12”.");
    if (regions.some((r) => r.label === name)) return setError("Ten skan ma już fragment o takiej nazwie.");
    if (!drawn) return;
    const region: MediaRegion = { id: newId(), label: name, rect: drawn, position: Math.max(-1, ...regions.map((r) => r.position)) + 1 };
    void run(
      edit.save([{ op: "create", entity: "mediaRegion", id: region.id, data: { mediaId, label: name, rect: drawn, position: region.position } }], makeLabel("dodac", `fragment skanu „${name}”${file}`)),
      () => {
        onChange([...regions, region], region.id);
        stop();
      },
    );
  };
  const remove = (r: MediaRegion) =>
    void run(edit.save([{ op: "delete", entity: "mediaRegion", id: r.id }], makeLabel("usunac", `fragment skanu „${r.label}”${file}`)), () => {
      setAsking(null);
      onChange(regions.filter((x) => x.id !== r.id), null);
    });

  return (
    <div className="space-y-1.5 py-0.5" data-testid="edycja-fragmentow">
      {marking ? (
        drawn ? (
          <form
            className="flex flex-wrap items-center gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              add();
            }}
          >
            <label htmlFor="nazwa-fragmentu" className="text-white/80">
              Nazwa fragmentu
            </label>
            <input
              id="nazwa-fragmentu"
              autoFocus
              value={label}
              maxLength={200}
              autoComplete="off"
              onChange={(e) => {
                setLabel(e.target.value);
                setError(null);
              }}
              className="h-11 min-w-0 flex-1 basis-40 rounded-[10px] border border-white/40 bg-white/10 px-3 text-base text-white outline-none focus-visible:ring-2 focus-visible:ring-white/60 sm:max-w-xs"
            />
            <button type="submit" disabled={busy} className={`${CHIP} border-white bg-white font-medium text-[#1a1c21] disabled:opacity-60`}>
              {busy ? "Zapisywanie…" : "Zapisz fragment"}
            </button>
            <button type="button" className={`${CHIP} border-white/30`} onClick={stop}>
              Anuluj
            </button>
          </form>
        ) : (
          <p className="flex flex-wrap items-center gap-2">
            <span role="status">Przeciągnij po skanie prostokąt wokół fragmentu. Dwoma palcami albo kółkiem myszy możesz powiększyć.</span>
            <button type="button" className={`${CHIP} border-white/30`} onClick={stop}>
              Anuluj
            </button>
          </p>
        )
      ) : (
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" className={`${CHIP} border-dashed border-white/50 hover:bg-white/10`} onClick={() => onMarking(true)}>
            + Zaznacz fragment
          </button>
          {selected && asking !== selected.id ? (
            <button type="button" className={`${CHIP} border-white/30 hover:bg-white/10`} onClick={() => setAsking(selected.id)}>
              Usuń „{selected.label}”
            </button>
          ) : null}
          {selected && asking === selected.id ? (
            <>
              <span>Na pewno usunąć „{selected.label}”?</span>
              <button type="button" disabled={busy} className={`${CHIP} border-white bg-white font-medium text-[#1a1c21] disabled:opacity-60`} onClick={() => remove(selected)}>
                Usuń fragment
              </button>
              <button type="button" className={`${CHIP} border-white/30`} onClick={() => setAsking(null)}>
                Nie
              </button>
            </>
          ) : null}
        </div>
      )}
      {error ? (
        <p role="alert" className="text-[#ffb4a6]">
          {error}
        </p>
      ) : null}
    </div>
  );
}
