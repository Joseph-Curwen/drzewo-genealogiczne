"use client";

import { useId, useState } from "react";
import type { ChangeInput } from "@/lib/changes";
import { makeLabel } from "@/lib/changes/describe";
import { EMPTY_DATE, formToDate, type DateColumns, type DateFormValue } from "@/lib/dates/form";
import type { PersonEditData } from "@/lib/persons/edit-data";
import { displayName } from "@/lib/persons/format";
import { newId } from "./api";
import { useEdit } from "./edit-context";
import { FormActions, FuzzyDateInput, SelectField, TextArea, TextField } from "./fields";
import { NO_PLACE, PlaceInput, placeChanges, type PlaceValue } from "./place-input";

export type PersonFields = {
  givenNames: string;
  surname: string;
  birthSurname: string;
  otherSurnames: string;
  nickname: string;
  sex: "M" | "K" | "N";
  living: "auto" | "tak" | "nie";
  occupation: string;
  bio: string;
};

export const EMPTY_PERSON: PersonFields = {
  givenNames: "",
  surname: "",
  birthSurname: "",
  otherSurnames: "",
  nickname: "",
  sex: "N",
  living: "auto",
  occupation: "",
  bio: "",
};

export function personFieldsFrom(p: PersonEditData["person"]): PersonFields {
  return {
    givenNames: p.givenNames.join(" "),
    surname: p.surname ?? "",
    birthSurname: p.birthSurname ?? "",
    otherSurnames: p.otherSurnames.join(", "),
    nickname: p.nickname ?? "",
    sex: p.sex,
    living: p.livingOverride === null ? "auto" : p.livingOverride ? "tak" : "nie",
    occupation: p.occupation ?? "",
    bio: p.bio ?? "",
  };
}

export function personData(f: PersonFields) {
  return {
    givenNames: f.givenNames.split(/\s+/).filter(Boolean),
    surname: f.surname,
    birthSurname: f.birthSurname,
    otherSurnames: f.otherSurnames
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    nickname: f.nickname,
    sex: f.sex,
    livingOverride: f.living === "auto" ? null : f.living === "tak",
    occupation: f.occupation,
    bio: f.bio,
  };
}

export function personName(f: PersonFields): string {
  const d = personData(f);
  return displayName({ givenNames: d.givenNames, surname: d.surname || null, birthSurname: d.birthSurname || null });
}

export function personError(f: PersonFields): string | null {
  if (!f.givenNames.trim() && !f.surname.trim() && !f.birthSurname.trim() && !f.nickname.trim()) return "Podaj przynajmniej imię albo nazwisko.";
  return null;
}

/** Pola osoby (wspólne dla „dodaj” i „edytuj”). */
export function PersonFieldsInput({
  value,
  onChange,
  compact,
  nameError,
}: {
  value: PersonFields;
  onChange: (v: PersonFields) => void;
  compact?: boolean;
  /** Błąd „brak imienia i nazwiska” — pokazany przy polu „Imiona”, które dostaje fokus. */
  nameError?: string | null;
}) {
  const set = <K extends keyof PersonFields>(k: K, v: PersonFields[K]) => onChange({ ...value, [k]: v });
  const sexId = useId();
  return (
    <div className="space-y-3">
      <TextField label="Imiona" value={value.givenNames} onChange={(v) => set("givenNames", v)} placeholder="np. Jan Józef" autoFocus autoCapitalize="words" error={nameError} />
      <div className="grid grid-cols-2 gap-2">
        <TextField label="Nazwisko" value={value.surname} onChange={(v) => set("surname", v)} autoCapitalize="words" />
        <TextField label="Nazwisko rodowe" value={value.birthSurname} onChange={(v) => set("birthSurname", v)} autoCapitalize="words" />
      </div>
      <fieldset>
        <legend id={sexId} className="mb-1 text-[13px] font-medium text-muted">
          Płeć
        </legend>
        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-labelledby={sexId}>
          {(
            [
              ["M", "mężczyzna", "border-male"],
              ["K", "kobieta", "border-female"],
              ["N", "nieznana", "border-unknown"],
            ] as const
          ).map(([v, l, border]) => (
            <label
              key={v}
              className={`flex h-11 cursor-pointer items-center justify-center rounded-[10px] border-[1.5px] text-sm ${
                value.sex === v ? `${border} bg-accent-soft font-medium` : "border-border"
              }`}
            >
              <input type="radio" name={`plec-${sexId}`} className="sr-only" checked={value.sex === v} onChange={() => set("sex", v)} />
              {l}
            </label>
          ))}
        </div>
      </fieldset>
      {compact ? null : (
        <>
          <div className="grid grid-cols-2 gap-2">
            <TextField label="Przydomek" value={value.nickname} onChange={(v) => set("nickname", v)} />
            <TextField label="Inne nazwiska" value={value.otherSurnames} onChange={(v) => set("otherSurnames", v)} hint="oddziel przecinkami" autoCapitalize="words" />
          </div>
          <TextField label="Zawód" value={value.occupation} onChange={(v) => set("occupation", v)} />
          <SelectField
            label="Czy żyje?"
            value={value.living}
            onChange={(v) => set("living", v)}
            options={[
              ["auto", "automatycznie (wg dat)"],
              ["tak", "żyje"],
              ["nie", "nie żyje"],
            ]}
          />
          <TextArea label="Historia życia, wspomnienia" value={value.bio} onChange={(v) => set("bio", v)} hint="Akapity oddziel pustą linią. **pogrubienie**, *kursywa*." />
        </>
      )}
    </div>
  );
}

/** Edycja danych osoby. */
export function PersonEditForm({ data, onDone, onCancel }: { data: PersonEditData; onDone: () => void; onCancel: () => void }) {
  const edit = useEdit();
  const [f, setF] = useState(() => personFieldsFrom(data.person));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        const problem = personError(f);
        if (problem) return setError(problem);
        setError(null);
        setSaving(true);
        const res = await edit.save([{ op: "update", entity: "person", id: data.person.id, data: personData(f) }], makeLabel("zmienic", `dane osoby: ${personName(f)}`));
        setSaving(false);
        if (res) onDone();
      }}
    >
      <h3 className="mb-3 font-semibold">Dane osobowe</h3>
      <PersonFieldsInput
        value={f}
        onChange={(v) => {
          setF(v);
          setError(null);
        }}
        nameError={error}
      />
      <FormActions saving={saving} onCancel={onCancel} />
    </form>
  );
}

/** Szybkie daty przy dodawaniu osoby: urodzenie (+ miejsce) i opcjonalnie śmierć. */
export type QuickDates = { birth: DateFormValue; birthPlace: PlaceValue; death: DateFormValue; showDeath: boolean };
export const EMPTY_QUICK: QuickDates = { birth: { ...EMPTY_DATE }, birthPlace: { ...NO_PLACE }, death: { ...EMPTY_DATE }, showDeath: false };

/** `part`: sama data urodzenia („birth”), reszta („rest”: miejsce urodzenia, data śmierci) albo wszystko. */
export function QuickDatesInput({ value, onChange, part = "all" }: { value: QuickDates; onChange: (v: QuickDates) => void; part?: "all" | "birth" | "rest" }) {
  const birth = <FuzzyDateInput label="Data urodzenia" value={value.birth} onChange={(v) => onChange({ ...value, birth: v })} />;
  if (part === "birth") return birth;
  return (
    <div className="space-y-3">
      {part === "all" ? birth : null}
      <PlaceInput label="Miejsce urodzenia" value={value.birthPlace} onChange={(birthPlace) => onChange({ ...value, birthPlace })} />
      {value.showDeath ? (
        <FuzzyDateInput label="Data śmierci" value={value.death} onChange={(death) => onChange({ ...value, death })} />
      ) : (
        <button type="button" className="text-sm font-medium text-accent underline underline-offset-2" onClick={() => onChange({ ...value, showDeath: true })}>
          + Data śmierci
        </button>
      )}
    </div>
  );
}

/** Zmiany dla szybkich dat nowej osoby (zdarzenia urodzenia/śmierci + nowe miejsce). */
export function quickDateChanges(personId: string, q: QuickDates): { changes: ChangeInput[]; error: string | null } {
  const changes: ChangeInput[] = [];
  const birth = formToDate(q.birth);
  if (!birth.ok) return { changes, error: `Data urodzenia: ${birth.error}` };
  const death = q.showDeath ? formToDate(q.death) : ({ ok: true, value: null } as const);
  if (!death.ok) return { changes, error: `Data śmierci: ${death.error}` };
  const place = placeChanges(q.birthPlace);
  changes.push(...place.changes);
  if (birth.value.dateYear || place.placeId) {
    changes.push({ op: "create", entity: "event", id: newId(), data: { personId, type: "urodzenie", ...birth.value, placeId: place.placeId } });
  }
  if (death.value && (death.value as DateColumns).dateYear) {
    changes.push({ op: "create", entity: "event", id: newId(), data: { personId, type: "smierc", ...death.value } });
  }
  return { changes, error: null };
}
