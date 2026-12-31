"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { formatPl } from "@/lib/dates";
import { formToDate, type DateFormValue } from "@/lib/dates/form";

/*
  Pola formularzy edycji (duże cele dotyku ≥ 44 px, font 16 px — iPhone nie powiększa strony przy fokusie).
*/

export const fieldClass =
  "h-11 w-full min-w-0 rounded-[10px] border border-border bg-surface px-3 text-base outline-none transition-colors focus:border-accent disabled:opacity-60";

export const btn = {
  primary: "inline-flex h-11 items-center justify-center rounded-full bg-accent px-5 text-sm font-medium text-on-accent disabled:opacity-60",
  secondary: "inline-flex h-11 items-center justify-center rounded-full border border-border px-4 text-sm font-medium hover:bg-bg disabled:opacity-60",
  danger: "inline-flex h-11 items-center justify-center rounded-full border border-danger/40 px-4 text-sm font-medium text-danger hover:bg-danger-soft",
  link: "inline-flex min-h-11 items-center text-sm font-medium text-accent underline underline-offset-2",
  small: "inline-flex min-h-9 items-center rounded-full border border-border px-3 text-[13px] font-medium hover:bg-bg",
};

export function Label({ htmlFor, children }: { htmlFor: string; children: ReactNode }) {
  return (
    <label htmlFor={htmlFor} className="mb-1 block text-[13px] font-medium text-muted">
      {children}
    </label>
  );
}

export function TextField({
  label,
  value,
  onChange,
  placeholder,
  type = "text",
  hint,
  autoFocus,
  inputMode,
  autoCapitalize,
  error,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  type?: string;
  hint?: string;
  autoFocus?: boolean;
  inputMode?: "text" | "decimal" | "numeric" | "url";
  /** Imiona i nazwiska: klawiatura telefonu sama zaczyna każde słowo wielką literą. */
  autoCapitalize?: "words" | "sentences";
  /** Błąd tego pola — pokazany pod nim; pole dostaje fokus (przeglądarka przewija do niego formularz). */
  error?: string | null;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (error) input.current?.focus();
  }, [error]);
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <input
        ref={input}
        id={id}
        type={type}
        autoCapitalize={autoCapitalize}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-blad` : undefined}
        className={`${fieldClass} ${error ? "border-danger" : ""}`}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        autoFocus={autoFocus}
        inputMode={inputMode}
      />
      {error ? (
        <p id={`${id}-blad`} role="alert" className="mt-1 text-[13px] font-medium text-danger">
          {error}
        </p>
      ) : null}
      {hint ? <p className="mt-1 text-[12px] text-muted">{hint}</p> : null}
    </div>
  );
}

export function SelectField<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: readonly (readonly [T, string])[];
}) {
  const id = useId();
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <select id={id} className={fieldClass} value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </div>
  );
}

export function TextArea({ label, value, onChange, rows = 5, hint }: { label: string; value: string; onChange: (v: string) => void; rows?: number; hint?: string }) {
  const id = useId();
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <textarea
        id={id}
        rows={rows}
        className="w-full rounded-[10px] border border-border bg-surface px-3 py-2 text-base outline-none focus:border-accent"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {hint ? <p className="mt-1 text-[12px] text-muted">{hint}</p> : null}
    </div>
  );
}

const QUALIFIERS = [
  ["dokladna", "dokładna"],
  ["ok", "ok. (około)"],
  ["przed", "przed"],
  ["po", "po"],
  ["miedzy", "między"],
] as const;

const MONTHS = ["", "styczeń", "luty", "marzec", "kwiecień", "maj", "czerwiec", "lipiec", "sierpień", "wrzesień", "październik", "listopad", "grudzień"];

function DateParts({ value, onChange, which, legend }: { value: DateFormValue; onChange: (v: DateFormValue) => void; which: 1 | 2; legend: string }) {
  const id = useId();
  const k = which === 1 ? { d: "day", m: "month", y: "year" } : { d: "day2", m: "month2", y: "year2" };
  const set = (key: string, v: string) => onChange({ ...value, [key]: v });
  return (
    <fieldset className="grid grid-cols-[4.5rem_1fr_5.5rem] gap-2">
      <legend className="sr-only">{legend}</legend>
      <div>
        <Label htmlFor={`${id}-d`}>Dzień</Label>
        <input
          id={`${id}-d`}
          inputMode="numeric"
          maxLength={2}
          className={fieldClass}
          value={value[k.d as keyof DateFormValue]}
          onChange={(e) => set(k.d, e.target.value.replace(/\D/g, ""))}
        />
      </div>
      <div>
        <Label htmlFor={`${id}-m`}>Miesiąc</Label>
        <select id={`${id}-m`} className={fieldClass} value={value[k.m as keyof DateFormValue]} onChange={(e) => set(k.m, e.target.value)}>
          {MONTHS.map((m, i) => (
            <option key={i} value={i ? String(i) : ""}>
              {m || "—"}
            </option>
          ))}
        </select>
      </div>
      <div>
        <Label htmlFor={`${id}-y`}>Rok</Label>
        <input
          id={`${id}-y`}
          inputMode="numeric"
          maxLength={4}
          className={fieldClass}
          value={value[k.y as keyof DateFormValue]}
          onChange={(e) => set(k.y, e.target.value.replace(/\D/g, ""))}
        />
      </div>
    </fieldset>
  );
}

/** Data niepewna: dokładna / ok. / przed / po / między; dzień i miesiąc opcjonalne. */
export function FuzzyDateInput({ label, value, onChange }: { label: string; value: DateFormValue; onChange: (v: DateFormValue) => void }) {
  const id = useId();
  const parsed = formToDate(value);
  const preview = parsed.ok && parsed.value.dateYear ? formatPl({ qualifier: parsed.value.dateQualifier!, year: parsed.value.dateYear, month: parsed.value.dateMonth, day: parsed.value.dateDay, year2: parsed.value.date2Year, month2: parsed.value.date2Month, day2: parsed.value.date2Day }) : null;
  return (
    <fieldset className="rounded-[12px] border border-border p-3" data-testid="pole-daty">
      <legend className="px-1 text-[13px] font-medium">{label}</legend>
      {/* Najpierw sama data (najczęstszy przypadek: dokładna albo sam rok); „dokładność” to mały wybór pod spodem. */}
      <DateParts value={value} onChange={onChange} which={1} legend={value.qualifier === "miedzy" ? "Od" : "Data"} />
      {value.qualifier === "miedzy" ? (
        <>
          <p className="mt-2 mb-1 text-[13px] text-muted">a</p>
          <DateParts value={value} onChange={onChange} which={2} legend="Do" />
        </>
      ) : null}
      <div className="mt-2 flex items-center gap-2">
        <label htmlFor={id} className="text-[13px] font-medium text-muted">
          Dokładność
        </label>
        <select
          id={id}
          className="h-10 min-w-0 rounded-[10px] border border-border bg-surface px-2 text-base outline-none focus:border-accent"
          value={value.qualifier}
          onChange={(e) => onChange({ ...value, qualifier: e.target.value as DateFormValue["qualifier"] })}
        >
          {QUALIFIERS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </div>
      <p className={`mt-2 text-[13px] ${parsed.ok ? "text-muted" : "text-danger"}`} aria-live="polite">
        {parsed.ok ? (preview ? `Zapiszemy: ${preview}` : "Bez daty") : parsed.error}
      </p>
    </fieldset>
  );
}

export function FormError({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="rounded-[10px] bg-danger-soft px-3 py-2 text-sm text-danger">
      {children}
    </p>
  );
}

/**
 * Pasek akcji formularza: Zapisz / Anuluj (przyklejony do dołu karty). Błąd formularza jest w tym samym pasku —
 * zawsze widać go obok przycisku, także w długim formularzu na telefonie.
 */
export function FormActions({
  saving,
  onCancel,
  label = "Zapisz",
  disabled,
  error,
  extra,
}: {
  saving: boolean;
  onCancel: () => void;
  label?: string;
  disabled?: boolean;
  error?: ReactNode;
  /** Dodatkowy przycisk między „Zapisz” a „Anuluj” (np. „Zapisz i dodaj kolejne”). */
  extra?: ReactNode;
}) {
  return (
    <div className="sticky -bottom-3 z-[1] -mx-4 mt-4 border-t border-border bg-surface px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      {error ? (
        <div className="mb-2">
          <FormError>{error}</FormError>
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={btn.primary} disabled={saving || disabled}>
          {saving ? "Zapisywanie…" : label}
        </button>
        {extra}
        <button type="button" className={btn.secondary} onClick={onCancel}>
          Anuluj
        </button>
      </div>
    </div>
  );
}
