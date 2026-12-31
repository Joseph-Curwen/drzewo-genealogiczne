import type { InputHTMLAttributes, ReactNode } from "react";

export const inputClass =
  "h-12 w-full rounded-[var(--radius-card)] border border-border bg-surface px-3 text-base outline-none transition-colors focus:border-accent disabled:opacity-60";

export const primaryButtonClass =
  "h-12 w-full rounded-[var(--radius-card)] bg-accent px-4 text-base font-medium text-on-accent shadow-[var(--shadow-soft)] transition-[opacity,scale,filter] duration-150 hover:brightness-105 active:scale-[0.98] disabled:opacity-60";

export const secondaryButtonClass =
  "inline-flex h-11 items-center justify-center rounded-full border border-border px-4 text-sm font-medium transition-colors hover:bg-bg";

type FieldProps = InputHTMLAttributes<HTMLInputElement> & { id: string; label: string; hint?: ReactNode };

export function Field({ id, label, hint, className, ...input }: FieldProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <input id={id} name={input.name ?? id} className={`${inputClass} ${className ?? ""}`} {...input} />
      {hint ? <p className="text-xs text-muted">{hint}</p> : null}
    </div>
  );
}

export function ErrorMessage({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p id={id} role="alert" className="rounded-[var(--radius-card)] bg-danger-soft px-3 py-2 text-sm text-danger">
      {children}
    </p>
  );
}

export function SuccessMessage({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="rounded-[var(--radius-card)] bg-accent-soft px-3 py-2 text-sm text-fg">
      {children}
    </p>
  );
}

/** Karta ekranów logowania (wyśrodkowana, jak w E0). */
export function AuthCard({ children }: { children: ReactNode }) {
  return (
    <main className="tlo-logowania flex flex-1 items-center justify-center px-4 py-10">
      <div className="anim-wejscie w-full max-w-sm rounded-[var(--radius-sheet)] border border-border bg-surface p-6 shadow-[var(--shadow-card)] sm:p-8">
        {children}
      </div>
    </main>
  );
}
