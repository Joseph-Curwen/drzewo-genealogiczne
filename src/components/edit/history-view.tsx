"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { HistoryItem } from "@/lib/changes/history";
import { formatDateTimePl } from "@/lib/persons/format";
import { apiGet, apiPost, type SaveResult } from "./api";
import { useEdit } from "./edit-context";
import { btn, fieldClass, FormError, Label } from "./fields";
import { Modal } from "./modal";

type Page = { items: HistoryItem[]; nextBefore: number | null };

/**
 * Lista zmian po polsku z filtrem po osobie i edytującym, „Cofnij tę zmianę” przy każdym wpisie
 * oraz „Przywróć stan z dnia…”. Konflikt (obiekt zmieniony później) → pytanie zamiast cichego nadpisania.
 */
export function HistoryView({
  initial,
  editors,
  persons,
  initialPerson,
}: {
  initial: Page;
  editors: string[];
  persons: { id: string; name: string; deleted: boolean }[];
  initialPerson: string | null;
}) {
  const edit = useEdit();
  const [person, setPerson] = useState(initialPerson ?? "");
  const [editor, setEditor] = useState("");
  const [page, setPage] = useState<Page>(initial);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const first = useRef(true);
  const names = new Map(persons.map((p) => [p.id, p]));

  const load = useCallback(
    async (before: number | null) => {
      const q = new URLSearchParams();
      if (person) q.set("osoba", person);
      if (editor) q.set("edytujacy", editor);
      if (before) q.set("przed", String(before));
      setLoading(true);
      try {
        const res = await apiGet<Page>(`/api/historia?${q}`);
        setPage((cur) => (before ? { items: [...cur.items, ...res.items], nextBefore: res.nextBefore } : res));
        setError(null);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Błąd wczytywania.");
      } finally {
        setLoading(false);
      }
    },
    [person, editor],
  );

  // Zmiana filtra albo zapis (cofnięcie, przywrócenie) → lista od nowa.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    void load(null);
  }, [load, edit.version]);

  const canWrite = edit.canEdit;

  return (
    <div>
      <div className="mb-4 grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <div>
          <Label htmlFor="filtr-osoba">Osoba</Label>
          <select id="filtr-osoba" className={fieldClass} value={person} onChange={(e) => setPerson(e.target.value)}>
            <option value="">wszystkie osoby</option>
            {persons.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <Label htmlFor="filtr-edytujacy">Kto zmieniał</Label>
          <select id="filtr-edytujacy" className={fieldClass} value={editor} onChange={(e) => setEditor(e.target.value)}>
            <option value="">wszyscy</option>
            {editors.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </div>
        {canWrite ? (
          <button type="button" className={btn.secondary} onClick={() => setRestoreOpen(true)}>
            Przywróć stan z dnia…
          </button>
        ) : null}
      </div>

      {error ? <FormError>{error}</FormError> : null}
      {page.items.length === 0 && !loading ? (
        <p className="rounded-[var(--radius-card)] border border-dashed border-border px-4 py-8 text-center text-muted">Brak zmian{person || editor ? " dla wybranego filtra" : ""}.</p>
      ) : null}

      <ol className="space-y-2" data-testid="historia">
        {page.items.map((it) => {
          const firstPerson = it.personIds.map((id) => names.get(id)).find((p) => p && !p.deleted);
          return (
            <li key={it.batchId} className={`rounded-[var(--radius-card)] border border-border bg-surface px-4 py-3 ${it.undone ? "opacity-60" : ""}`}>
              <p className="text-[12.5px] text-muted">
                <time dateTime={it.at}>{formatDateTimePl(it.at)}</time>
                {it.count > 1 ? ` · ${it.count} zmian w paczce` : ""}
                {it.undone ? <span className="ml-1.5 rounded-full bg-bg px-2 py-0.5 text-[11px] font-medium">cofnięta</span> : null}
              </p>
              <p className={`mt-0.5 ${it.undone ? "line-through decoration-muted" : ""}`}>{it.text}</p>
              <div className="mt-1.5 flex flex-wrap gap-2">
                {firstPerson ? (
                  <Link href={`/drzewo?osoba=${it.personIds.find((id) => names.get(id) === firstPerson)}`} className={btn.small}>
                    Pokaż na drzewie
                  </Link>
                ) : null}
                {canWrite && !it.undone ? (
                  <button type="button" className={btn.small} onClick={() => void edit.undoBatch(it.batchId, "history")}>
                    {it.kind === "undo" ? "Anuluj to cofnięcie" : "Cofnij tę zmianę"}
                  </button>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>
      {page.nextBefore ? (
        <div className="mt-4 text-center">
          <button type="button" className={btn.secondary} disabled={loading} onClick={() => void load(page.nextBefore)}>
            {loading ? "Wczytywanie…" : "Starsze zmiany"}
          </button>
        </div>
      ) : null}
      {restoreOpen ? <RestoreDialog onClose={() => setRestoreOpen(false)} /> : null}
    </div>
  );
}

function localInputValue(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function RestoreDialog({ onClose }: { onClose: () => void }) {
  const edit = useEdit();
  const [value, setValue] = useState(() => localInputValue(new Date(Date.now() - 3600_000)));
  const [busy, setBusy] = useState(false);
  const at = value ? new Date(value) : null;
  return (
    <Modal title="Przywróć stan z dnia…" onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!at || Number.isNaN(at.getTime())) return;
          setBusy(true);
          const res = await edit.run(() => apiPost<SaveResult>("/api/zmiany/przywroc", { at: at.toISOString() }), `Przywrócono stan z dnia ${formatDateTimePl(at)}`);
          setBusy(false);
          if (res) onClose();
        }}
      >
        <p className="text-sm text-muted">Wszystkie zmiany wprowadzone po tej chwili zostaną wycofane jedną operacją. Ją też można potem cofnąć.</p>
        <div>
          <Label htmlFor="przywroc-chwila">Data i godzina</Label>
          <input id="przywroc-chwila" type="datetime-local" className={fieldClass} value={value} max={localInputValue(new Date())} onChange={(e) => setValue(e.target.value)} />
        </div>
        {at && !Number.isNaN(at.getTime()) ? <p className="text-sm">Stan z: <strong>{formatDateTimePl(at)}</strong></p> : null}
        <div className="flex gap-2">
          <button type="submit" className={btn.primary} disabled={busy || !value}>
            {busy ? "Przywracanie…" : "Przywróć"}
          </button>
          <button type="button" className={btn.secondary} onClick={onClose}>
            Anuluj
          </button>
        </div>
      </form>
    </Modal>
  );
}
