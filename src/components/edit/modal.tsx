"use client";

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * Okno dialogowe: na telefonie od dołu, na komputerze na środku. Esc i kliknięcie tła zamykają.
 * Renderowane w <body> (portal): wewnątrz górnego paska (backdrop-blur) albo płótna (transform) `position: fixed`
 * liczyłoby się względem przodka — okno było ucięte do wysokości paska, bez widocznego przycisku zapisu.
 */
export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const first = box.current?.querySelector<HTMLElement>("[autofocus], input, select, textarea, button");
    first?.focus();
    return () => prev?.focus?.();
  }, []);
  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="anim-pojaw fixed inset-0 z-50 flex items-end justify-center bg-black/30 sm:items-center sm:p-4" onClick={onClose}>
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        className={`anim-okno max-h-[92dvh] w-full overflow-y-auto rounded-t-[22px] bg-surface p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-[var(--shadow-card)] sm:rounded-[var(--radius-sheet)] ${
          wide ? "sm:max-w-lg" : "sm:max-w-sm"
        }`}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            onClose();
          }
        }}
      >
        <div className="mb-3 flex items-start gap-3">
          <h2 id={id} className="min-w-0 flex-1 text-base font-semibold">
            {title}
          </h2>
          <button type="button" onClick={onClose} aria-label="Zamknij" className="-mt-2 -mr-2 grid h-11 w-11 shrink-0 place-items-center text-xl text-muted">
            ×
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

type ConfirmOptions = { title: string; text?: string; confirmLabel: string; danger?: boolean };

/**
 * Pytanie „na pewno?” w oknie w stylu strony (zamiast systemowego `confirm()` przeglądarki).
 * `const [ask, dialog] = useConfirm()` → `if (!(await ask({...}))) return;`, a `{dialog}` wstawić do JSX.
 */
export function useConfirm(): [(o: ConfirmOptions) => Promise<boolean>, ReactNode] {
  const [state, setState] = useState<(ConfirmOptions & { resolve: (v: boolean) => void }) | null>(null);
  const ask = useCallback((o: ConfirmOptions) => new Promise<boolean>((resolve) => setState({ ...o, resolve })), []);
  const close = (v: boolean) => {
    state?.resolve(v);
    setState(null);
  };
  const dialog = state ? (
    <Modal title={state.title} onClose={() => close(false)}>
      {state.text ? <p className="text-sm text-muted">{state.text}</p> : null}
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => close(true)}
          className={`inline-flex h-11 items-center justify-center rounded-full px-5 text-sm font-medium ${state.danger ? "bg-danger text-surface" : "bg-accent text-on-accent"}`}
        >
          {state.confirmLabel}
        </button>
        <button type="button" onClick={() => close(false)} className="inline-flex h-11 items-center justify-center rounded-full border border-border px-4 text-sm font-medium hover:bg-bg">
          Anuluj
        </button>
      </div>
    </Modal>
  ) : null;
  return [ask, dialog];
}
