"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { useConfirm } from "@/components/edit/modal";
import { ErrorMessage, primaryButtonClass, secondaryButtonClass, SuccessMessage } from "@/components/ui/form";
import type { ImportPreview } from "@/lib/import";
import { plural } from "@/lib/persons/format";
import type { PlanSummary, PreviewPerson } from "@/lib/import/plan";

/*
  Import pliku: wybór pliku → podgląd (próbny zapis po stronie serwera) → decyzje o dopasowaniu → „Importuj”.
  Każda zmiana decyzji przelicza podgląd od nowa (liczby i ostrzeżenia zawsze odpowiadają temu, co zrobi import).
*/

type Overrides = Record<string, string | null>;
type Result = { batchId: string; summary: PlanSummary; warnings: string[] };

function csrf(): string {
  return document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.content ?? "";
}

async function postFile<T>(url: string, file: File, overrides: Overrides): Promise<T> {
  const form = new FormData();
  form.set("plik", file);
  form.set("dopasowania", JSON.stringify(overrides));
  let res: Response;
  try {
    res = await fetch(url, { method: "POST", body: form, headers: { "x-csrf-token": csrf(), accept: "application/json" } });
  } catch {
    throw new Error("Brak połączenia z serwerem. Sprawdź internet i spróbuj ponownie.");
  }
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const err = new Error((body.error as string) ?? "Nie udało się przetworzyć pliku.") as Error & { preview?: ImportPreview };
    err.preview = body.preview as ImportPreview | undefined;
    throw err;
  }
  return body as T;
}

const STATUS: Record<PreviewPerson["status"], string> = {
  id: "pewne",
  uid: "pewne",
  recznie: "wybrane",
  auto: "prawdopodobne",
  niepewne: "do decyzji",
  nowa: "nowa",
};

function List({ items, limit = 8, testId }: { items: string[]; limit?: number; testId?: string }) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, limit);
  return (
    <>
      <ul className="list-disc space-y-1 pl-5 text-sm" data-testid={testId}>
        {shown.map((t, i) => (
          <li key={i}>{t}</li>
        ))}
      </ul>
      {items.length > limit ? (
        <button type="button" className="mt-1 text-sm font-medium text-accent underline" onClick={() => setAll(!all)}>
          {all ? "Pokaż mniej" : `Pokaż wszystkie (${items.length})`}
        </button>
      ) : null}
    </>
  );
}

function SummaryGrid({ s }: { s: PlanSummary }) {
  const cells: [string, number, string?][] = [
    ["Nowe osoby", s.personsNew],
    ["Osoby już w drzewie", s.personsMatched, s.personsUpdated ? `uzupełnione: ${s.personsUpdated}` : undefined],
    ["Nowe związki", s.unionsNew, s.unionsMatched ? `już w drzewie: ${s.unionsMatched}` : undefined],
    ["Powiązania rodzic–dziecko", s.children],
    ["Nowe daty i zdarzenia", s.eventsNew, s.eventsUpdated ? `uzupełnione: ${s.eventsUpdated}` : undefined],
    ["Nowe miejsca", s.places],
    ["Linki", s.links],
    ["Dowody", s.citations],
  ];
  return (
    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="podsumowanie">
      {cells.map(([label, n, sub]) => (
        <div key={label} className="rounded-[var(--radius-card)] border border-border bg-bg/60 px-3 py-2">
          <dt className="text-xs text-muted">{label}</dt>
          <dd className="text-xl font-semibold tabular-nums">{n}</dd>
          {sub ? <dd className="text-xs text-muted">{sub}</dd> : null}
        </div>
      ))}
    </dl>
  );
}

function MatchRow({ p, value, onChange, disabled }: { p: PreviewPerson; value: string; onChange: (v: string) => void; disabled: boolean }) {
  const options = [...p.candidates];
  return (
    <li className="flex flex-col gap-2 border-b border-border py-3 last:border-0 sm:flex-row sm:items-start sm:gap-4" data-testid="dopasowanie">
      <div className="min-w-0 sm:w-2/5">
        <p className="font-medium">
          {p.name} {p.life ? <span className="font-normal text-muted">({p.life})</span> : null}
        </p>
        <p className="text-xs text-muted">
          <span
            className={`mr-1 inline-block rounded-full px-2 py-0.5 font-medium ${p.status === "niepewne" ? "bg-danger-soft text-danger" : "bg-accent-soft text-fg"}`}
          >
            {STATUS[p.status]}
          </span>
          {p.reason}
        </p>
      </div>
      <div className="min-w-0 flex-1">
        <label className="sr-only" htmlFor={`dop-${p.key}`}>
          Dopasowanie: {p.name}
        </label>
        <select
          id={`dop-${p.key}`}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          className="h-11 w-full rounded-[var(--radius-card)] border border-border bg-surface px-2 text-sm"
        >
          <option value="">Nowa osoba (dodaj do drzewa)</option>
          {p.matchId && !options.some((c) => c.id === p.matchId) ? <option value={p.matchId}>Ta sama osoba co w drzewie (dopasowana)</option> : null}
          {options.map((c) => (
            <option key={c.id} value={c.id}>
              To: {c.name}
              {c.life ? ` (${c.life})` : ""} — {c.reason}
            </option>
          ))}
        </select>
        {p.differences.length ? (
          <div className="mt-1 text-xs text-muted">
            <p className="font-medium">Różnice (dane z drzewa zostają bez zmian):</p>
            <ul className="list-disc pl-4">
              {p.differences.map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </li>
  );
}

export function ImportView() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [overrides, setOverrides] = useState<Overrides>({});
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [busy, setBusy] = useState<"podglad" | "import" | "cofanie" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [undone, setUndone] = useState(false);
  const [ask, confirmDialog] = useConfirm();
  const run = useRef(0);

  async function check(f: File, o: Overrides) {
    const id = ++run.current;
    setBusy("podglad");
    setError(null);
    try {
      const p = await postFile<ImportPreview>("/api/import/podglad", f, o);
      if (id === run.current) setPreview(p);
    } catch (e) {
      if (id === run.current) setError((e as Error).message);
    } finally {
      if (id === run.current) setBusy(null);
    }
  }

  function choose(f: File | null) {
    setFile(f);
    setOverrides({});
    setPreview(null);
    setResult(null);
    setUndone(false);
    if (f) void check(f, {});
  }

  function decide(p: PreviewPerson, value: string) {
    const next = { ...overrides, [p.key]: value || null };
    setOverrides(next);
    if (file) void check(file, next);
  }

  async function doImport() {
    if (!file) return;
    setBusy("import");
    setError(null);
    try {
      const r = await postFile<Result>("/api/import", file, overrides);
      setResult(r);
      setPreview(null);
    } catch (e) {
      const err = e as Error & { preview?: ImportPreview };
      if (err.preview) setPreview(err.preview);
      setError(err.message);
    } finally {
      setBusy(null);
    }
  }

  async function undo(force = false) {
    if (!result) return;
    setBusy("cofanie");
    setError(null);
    try {
      const res = await fetch("/api/zmiany/cofnij", {
        method: "POST",
        headers: { "content-type": "application/json", "x-csrf-token": csrf() },
        body: JSON.stringify({ batchId: result.batchId, force }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (res.status === 409 && !force) {
        if (await ask({ title: "Cofnąć mimo to?", text: body.error ?? "Te dane zmieniły się później.", confirmLabel: "Cofnij import", danger: true })) return void (await undo(true));
        return;
      }
      if (!res.ok) throw new Error(body.error ?? "Nie udało się cofnąć importu.");
      setUndone(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const decisions = preview?.persons.filter((p) => p.status !== "nowa" || p.candidates.length > 0) ?? [];
  // Najpierw to, co wymaga decyzji (niepewne i zmienione ręcznie), rozpoznane pewnie — zwinięte.
  const open = decisions.filter((p) => p.status === "niepewne" || p.status === "recznie" || p.status === "nowa");
  const recognized = decisions.filter((p) => !open.includes(p));
  const newOnes = preview?.persons.filter((p) => !p.matchId) ?? [];
  const blocked = !preview || preview.errors.length > 0 || preview.changes === 0;

  return (
    <div className="flex flex-col gap-5">
      {confirmDialog}
      <section className="rounded-[var(--radius-sheet)] border border-border bg-surface p-4 shadow-[var(--shadow-soft)]">
        <label htmlFor="plik-importu" className="mb-2 block text-sm font-medium">
          Plik GEDCOM (.ged, np. z MyHeritage) albo JSON
        </label>
        <input
          ref={inputRef}
          id="plik-importu"
          type="file"
          accept=".ged,.gedcom,.json,application/json,text/plain"
          disabled={busy !== null}
          onChange={(e) => choose(e.target.files?.[0] ?? null)}
          className="block w-full text-sm file:mr-3 file:h-11 file:rounded-full file:border file:border-border file:bg-bg file:px-4 file:text-sm file:font-medium"
        />
        <p className="mt-2 text-xs text-muted">
          Najpierw zobaczysz podgląd — nic nie zostanie zapisane, dopóki nie klikniesz „Importuj”. Cały import to jedna zmiana w historii:
          można go cofnąć jednym kliknięciem.
        </p>
      </section>

      {busy === "podglad" ? (
        <p role="status" className="text-sm text-muted">
          Sprawdzanie pliku… (duży plik może potrwać kilkanaście sekund)
        </p>
      ) : null}
      {busy === "import" ? (
        <p role="status" className="text-sm text-muted">
          Importowanie… nie zamykaj tej strony.
        </p>
      ) : null}
      {error ? <ErrorMessage>{error}</ErrorMessage> : null}

      {result ? (
        <section className="flex flex-col gap-3 rounded-[var(--radius-sheet)] border border-border bg-surface p-4 shadow-[var(--shadow-soft)]" data-testid="wynik-importu">
          {undone ? (
            <SuccessMessage>Import cofnięty — drzewo jest takie jak przed importem.</SuccessMessage>
          ) : (
            <SuccessMessage>
              Zaimportowano: {result.summary.personsNew} {plural(result.summary.personsNew, "nową osobę", "nowe osoby", "nowych osób")},{" "}
              {result.summary.unionsNew} {plural(result.summary.unionsNew, "związek", "związki", "związków")}
              {result.summary.personsUpdated
                ? `, uzupełniono dane ${result.summary.personsUpdated} ${plural(result.summary.personsUpdated, "osoby", "osób", "osób")}`
                : ""}
              . Cały import to jedna zmiana w historii.
            </SuccessMessage>
          )}
          {!undone && result.warnings.length ? (
            <div>
              <h3 className="mb-1 text-sm font-semibold">Do sprawdzenia</h3>
              <List items={result.warnings} />
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Link href="/drzewo" className={secondaryButtonClass}>
              Zobacz drzewo
            </Link>
            <Link href="/historia" className={secondaryButtonClass}>
              Historia zmian
            </Link>
            {!undone ? (
              <button type="button" className={secondaryButtonClass} disabled={busy !== null} onClick={() => void undo()}>
                {busy === "cofanie" ? "Cofanie…" : "Cofnij import"}
              </button>
            ) : null}
          </div>
        </section>
      ) : null}

      {preview && !result ? (
        <section className="flex flex-col gap-4 rounded-[var(--radius-sheet)] border border-border bg-surface p-4 shadow-[var(--shadow-soft)]" aria-labelledby="podglad">
          <div>
            <h2 id="podglad" className="text-lg font-semibold">
              Podgląd importu
            </h2>
            <p className="text-sm text-muted">
              {preview.fileName} ·{" "}
              {preview.kind === "gedcom"
                ? `GEDCOM ${preview.gedcom?.version ?? ""} · kodowanie ${preview.gedcom?.encoding ?? "?"}${preview.gedcom?.source ? ` · ${preview.gedcom.source}` : ""}`
                : "JSON"}
            </p>
          </div>
          {preview.summary ? <SummaryGrid s={preview.summary} /> : null}
          {preview.errors.length ? (
            <div className="rounded-[var(--radius-card)] bg-danger-soft px-3 py-2 text-danger" role="alert">
              <h3 className="mb-1 text-sm font-semibold">Błędy — popraw plik, import jest zablokowany</h3>
              <List items={preview.errors} testId="bledy-importu" />
            </div>
          ) : null}
          {preview.warnings.length ? (
            <div>
              <h3 className="mb-1 text-sm font-semibold">Do sprawdzenia po imporcie ({preview.warnings.length})</h3>
              <List items={preview.warnings} testId="ostrzezenia-importu" />
            </div>
          ) : null}
          {preview.notes.length ? (
            <div className="text-muted">
              <h3 className="mb-1 text-sm font-semibold">Uwagi</h3>
              <List items={preview.notes} />
            </div>
          ) : null}
          {open.length ? (
            <div>
              <h3 className="text-sm font-semibold">Do decyzji: czy to ta sama osoba? ({open.length})</h3>
              <p className="text-xs text-muted">W drzewie są podobne osoby. Wybierz właściwą albo zostaw „Nowa osoba”.</p>
              <ul>
                {open.map((p) => (
                  <MatchRow key={p.key} p={p} value={p.matchId ?? ""} disabled={busy !== null} onChange={(v) => decide(p, v)} />
                ))}
              </ul>
            </div>
          ) : null}
          {recognized.length ? (
            <details open={recognized.length <= 10}>
              <summary className="cursor-pointer text-sm font-semibold">Rozpoznane — już są w drzewie ({recognized.length})</summary>
              <p className="mt-1 text-xs text-muted">
                Dopasowana osoba nie jest dodawana drugi raz — import uzupełnia tylko jej puste pola. Zmień wybór, jeśli to ktoś inny.
              </p>
              <ul>
                {recognized.map((p) => (
                  <MatchRow key={p.key} p={p} value={p.matchId ?? ""} disabled={busy !== null} onChange={(v) => decide(p, v)} />
                ))}
              </ul>
            </details>
          ) : null}
          {newOnes.length ? (
            <details>
              <summary className="cursor-pointer text-sm font-semibold">Nowe osoby ({newOnes.length})</summary>
              <ul className="mt-2 columns-1 text-sm sm:columns-2">
                {newOnes.map((p) => (
                  <li key={p.key}>
                    {p.name} {p.life ? <span className="text-muted">({p.life})</span> : null}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
          <div className="flex flex-col gap-2 sm:flex-row">
            <button type="button" className={`${primaryButtonClass} sm:w-auto`} disabled={blocked || busy !== null} onClick={() => void doImport()}>
              {busy === "import" ? "Importowanie…" : preview.changes === 0 && !preview.errors.length ? "Nie ma czego importować" : "Importuj"}
            </button>
            <button
              type="button"
              className={secondaryButtonClass}
              disabled={busy !== null}
              onClick={() => {
                if (inputRef.current) inputRef.current.value = "";
                choose(null);
              }}
            >
              Anuluj
            </button>
          </div>
        </section>
      ) : null}
    </div>
  );
}
