"use client";

import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { ChangeInput } from "@/lib/changes";
import type { Role } from "@/lib/db/schema";
import { ApiError, apiGet, apiPost, postChanges, type SaveResult } from "./api";

/*
  Stan trybu edycji wspólny dla paska górnego (przełącznik „Edytuj”) i płótna drzewa.
  - tryb edycji pamiętany w sessionStorage (ta karta przeglądarki),
  - zapis → toast „Zapisano · Cofnij” + ostrzeżenia nieblokujące, odświeżenie danych drzewa (router.refresh),
  - Cofnij / Ponów (przyciski, Ctrl+Z / Ctrl+Shift+Z) — stos z serwera, więc działa po odświeżeniu strony.
*/

const KEY = "drzewo:tryb-edycji";
const listeners = new Set<() => void>();
function readEditing(): boolean {
  try {
    return sessionStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}
function writeEditing(v: boolean) {
  try {
    if (v) sessionStorage.setItem(KEY, "1");
    else sessionStorage.removeItem(KEY);
  } catch {
    /* tryb prywatny — stan tylko w pamięci */
  }
  memo = v;
  listeners.forEach((l) => l());
}
let memo: boolean | null = null;
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const snapshot = () => (memo ??= readEditing());

export type Toast = {
  id: number;
  text: string;
  warnings: string[];
  undoBatch: string | null;
  error?: boolean;
};

export type Conflict = { batchId: string; mode: "undo" | "redo" | "history"; resolve: (force: boolean) => void };

type EditApi = {
  role: Role;
  canEdit: boolean;
  readOnly: boolean;
  editing: boolean;
  editorName: string | null;
  /** Czy działa „Zgłoś błąd lub uzupełnienie” (skonfigurowana wysyłka e-maili do administratora). */
  reports: boolean;
  /** Licznik zapisów — karty osób pobierają dane od nowa, gdy się zmieni. */
  version: number;
  stack: { undo: string | null; redo: string | null };
  setEditing: (v: boolean) => void;
  save: (changes: ChangeInput[], label: string, opts?: { silent?: boolean }) => Promise<SaveResult | null>;
  /** Zapis przez inny endpoint (np. usunięcie osoby) z tym samym toastem i odświeżeniem. */
  run: (fn: () => Promise<SaveResult>, text: string) => Promise<SaveResult | null>;
  undo: (batchId?: string) => Promise<void>;
  redo: () => Promise<void>;
  undoBatch: (batchId: string, mode: Conflict["mode"]) => Promise<boolean>;
  refreshAfterChange: () => void;
};

const Ctx = createContext<EditApi | null>(null);

export function useEdit(): EditApi {
  const c = useContext(Ctx);
  if (!c) throw new Error("useEdit poza EditProvider");
  return c;
}

/** Bezpieczna wersja dla komponentów, które mogą działać bez dostawcy (np. testy). */
export function useEditOptional(): EditApi | null {
  return useContext(Ctx);
}

export function EditProvider({
  role,
  editorName,
  readOnly,
  reports = false,
  children,
}: {
  role: Role;
  editorName: string | null;
  readOnly: boolean;
  reports?: boolean;
  children: ReactNode;
}) {
  const router = useRouter();
  const canEdit = role !== "viewer" && (!readOnly || role === "admin");
  const stored = useSyncExternalStore(subscribe, snapshot, () => false);
  const editing = stored && canEdit;
  const [version, setVersion] = useState(0);
  const [toast, setToast] = useState<Toast | null>(null);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [stack, setStack] = useState<{ undo: string | null; redo: string | null }>({ undo: null, redo: null });
  const busy = useRef(false);
  // Najnowszy stos i trwające odświeżenie: „Cofnij” kliknięte tuż po zmianie czeka na nie, zamiast użyć starego stosu.
  const latestStack = useRef(stack);
  const stackReady = useRef<Promise<void>>(Promise.resolve());
  const stackRequest = useRef(0);
  const toastId = useRef(0);

  const loadStack = useCallback(() => {
    if (role === "viewer") return;
    const request = ++stackRequest.current;
    stackReady.current = apiGet<{ undo: string | null; redo: string | null }>("/api/zmiany/stos")
      .then((next) => {
        if (request !== stackRequest.current) return; // spóźniona odpowiedź na wcześniejsze pytanie
        latestStack.current = next;
        setStack(next);
      })
      .catch(() => {});
  }, [role]);

  useEffect(() => {
    if (editing) loadStack();
  }, [editing, loadStack]);

  const refreshAfterChange = useCallback(() => {
    setVersion((v) => v + 1);
    router.refresh();
    loadStack();
  }, [router, loadStack]);

  const show = useCallback((t: Omit<Toast, "id">) => setToast({ ...t, id: ++toastId.current }), []);

  const run = useCallback(
    async (fn: () => Promise<SaveResult>, text: string) => {
      try {
        const res = await fn();
        refreshAfterChange();
        show({ text, warnings: res.warnings ?? [], undoBatch: res.batchId });
        return res;
      } catch (e) {
        show({ text: e instanceof Error ? e.message : "Nie udało się zapisać.", warnings: [], undoBatch: null, error: true });
        return null;
      }
    },
    [refreshAfterChange, show],
  );

  const save = useCallback(
    (changes: ChangeInput[], label: string, opts: { silent?: boolean } = {}) =>
      opts.silent
        ? postChanges(changes, label).then((r) => {
            refreshAfterChange();
            return r;
          })
        : run(() => postChanges(changes, label), "Zapisano"),
    [run, refreshAfterChange],
  );

  /** Cofnięcie paczki; przy konflikcie (ktoś zmienił dane później) pytamy, czy nadpisać. */
  const undoBatch = useCallback(
    async (batchId: string, mode: Conflict["mode"]): Promise<boolean> => {
      const attempt = (force: boolean) => apiPost<{ batchId: string }>("/api/zmiany/cofnij", { batchId, force });
      try {
        await attempt(false);
      } catch (e) {
        if (!(e instanceof ApiError) || e.status !== 409 || !e.body.conflicts) {
          show({ text: e instanceof Error ? e.message : "Nie udało się cofnąć.", warnings: [], undoBatch: null, error: true });
          return false;
        }
        const force = await new Promise<boolean>((resolve) => setConflict({ batchId, mode, resolve }));
        setConflict(null);
        if (!force) return false;
        try {
          await attempt(true);
        } catch (e2) {
          show({ text: e2 instanceof Error ? e2.message : "Nie udało się cofnąć.", warnings: [], undoBatch: null, error: true });
          return false;
        }
      }
      refreshAfterChange();
      show({ text: mode === "redo" ? "Ponowiono zmianę" : "Cofnięto zmianę", warnings: [], undoBatch: null });
      return true;
    },
    [refreshAfterChange, show],
  );

  const step = useCallback(
    async (mode: "undo" | "redo", batchId?: string) => {
      if (busy.current) return;
      busy.current = true;
      try {
        if (!batchId) await stackReady.current;
        const id = batchId ?? latestStack.current[mode];
        if (id) await undoBatch(id, mode);
      } finally {
        busy.current = false;
      }
    },
    [undoBatch],
  );
  const undo = useCallback((batchId?: string) => step("undo", batchId), [step]);
  const redo = useCallback(() => step("redo"), [step]);

  // Skróty klawiszowe w trybie edycji (poza polami formularzy — tam Ctrl+Z cofa tekst).
  useEffect(() => {
    if (!editing) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || (e.key !== "z" && e.key !== "Z" && e.key !== "y")) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))) return;
      e.preventDefault();
      if (e.key === "y" || e.shiftKey) void redo();
      else void undo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editing, undo, redo]);

  // Toast znika sam (dłużej, gdy są ostrzeżenia — wtedy czeka na zamknięcie).
  useEffect(() => {
    if (!toast || toast.warnings.length) return;
    const t = setTimeout(() => setToast((cur) => (cur?.id === toast.id ? null : cur)), toast.error ? 8000 : 6000);
    return () => clearTimeout(t);
  }, [toast]);

  const api = useMemo<EditApi>(
    () => ({
      role,
      canEdit,
      readOnly,
      editing,
      editorName,
      reports,
      version,
      stack,
      setEditing: writeEditing,
      save,
      run,
      undo,
      redo,
      undoBatch,
      refreshAfterChange,
    }),
    [role, canEdit, readOnly, editing, editorName, reports, version, stack, save, run, undo, redo, undoBatch, refreshAfterChange],
  );

  return (
    <Ctx.Provider value={api}>
      {children}
      {toast ? <ToastView toast={toast} onClose={() => setToast(null)} onUndo={(id) => void undo(id).then(() => setToast(null))} /> : null}
      {conflict ? <ConflictDialog conflict={conflict} /> : null}
    </Ctx.Provider>
  );
}

function ToastView({ toast, onClose, onUndo }: { toast: Toast; onClose: () => void; onUndo: (batchId: string) => void }) {
  return (
    <div
      role={toast.error ? "alert" : "status"}
      data-testid="toast"
      // Telefon: na samej górze, na pasku z nazwą strony (nie zasłania Cofnij/Ponów pod spodem — cofa się też dwa razy
      // z rzędu); na dole zasłaniał przyciski „Zapisz / Anuluj” następnego formularza.
      className="anim-wejscie fixed inset-x-3 top-[calc(env(safe-area-inset-top)+0.5rem)] z-50 mx-auto max-w-md sm:top-auto rounded-[var(--radius-sheet)] bg-fg px-4 py-3 text-[14px] text-bg shadow-[var(--shadow-card)] sm:bottom-6"
    >
      <div className="flex items-center gap-3">
        <span className={`min-w-0 flex-1 ${toast.error ? "font-medium" : ""}`}>{toast.text}</span>
        {toast.undoBatch ? (
          <button
            type="button"
            onClick={() => onUndo(toast.undoBatch!)}
            className="h-11 shrink-0 rounded-full px-3 font-semibold text-accent-soft underline underline-offset-2"
          >
            Cofnij
          </button>
        ) : null}
        <button type="button" onClick={onClose} aria-label="Zamknij powiadomienie" className="grid h-11 w-9 shrink-0 place-items-center text-xl opacity-70">
          ×
        </button>
      </div>
      {toast.warnings.length ? (
        <div className="mt-2 border-t border-bg/20 pt-2">
          <p className="text-[12px] font-semibold tracking-wide uppercase opacity-80">Do sprawdzenia</p>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-[13px]" data-testid="ostrzezenia">
            {toast.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function ConflictDialog({ conflict }: { conflict: Conflict }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/30 p-3 sm:items-center">
      <div role="alertdialog" aria-modal="true" aria-labelledby="konflikt-tytul" className="w-full max-w-sm rounded-[var(--radius-sheet)] bg-surface p-5 shadow-[var(--shadow-card)]">
        <h2 id="konflikt-tytul" className="text-base font-semibold">
          Te dane zmieniły się później
        </h2>
        <p className="mt-2 text-sm text-muted">
          Ktoś (albo Ty) zmienił te dane po tej zmianie. {conflict.mode === "redo" ? "Ponowienie" : "Cofnięcie"} nadpisze nowsze zmiany. Kontynuować?
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" autoFocus className="h-11 rounded-full border border-border px-4 text-sm font-medium" onClick={() => conflict.resolve(false)}>
            Anuluj
          </button>
          <button type="button" className="h-11 rounded-full bg-danger px-4 text-sm font-medium text-white" onClick={() => conflict.resolve(true)}>
            Nadpisz
          </button>
        </div>
      </div>
    </div>
  );
}
