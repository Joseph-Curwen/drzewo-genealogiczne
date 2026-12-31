"use client";

import { useState } from "react";
import { makeLabel } from "@/lib/changes/describe";
import { newId } from "./api";
import { useEdit } from "./edit-context";
import { btn, FormActions } from "./fields";
import { Modal } from "./modal";
import { EMPTY_PERSON, EMPTY_QUICK, personData, personError, PersonFieldsInput, personName, QuickDatesInput, quickDateChanges } from "./person-form";

/** Puste drzewo w trybie edycji: dodanie pierwszej osoby. */
export function FirstPersonButton({ onCreated }: { onCreated: (id: string) => void }) {
  const edit = useEdit();
  const [open, setOpen] = useState(false);
  const [fields, setFields] = useState(EMPTY_PERSON);
  const [quick, setQuick] = useState(EMPTY_QUICK);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <button type="button" className={`${btn.primary} mt-4`} onClick={() => setOpen(true)}>
        + Dodaj pierwszą osobę
      </button>
      {open ? (
        <Modal title="Pierwsza osoba w drzewie" onClose={() => setOpen(false)} wide>
          <form
            className="text-left"
            onSubmit={async (e) => {
              e.preventDefault();
              const problem = personError(fields);
              if (problem) return setError(problem);
              const id = newId();
              const q = quickDateChanges(id, quick);
              if (q.error) return setError(q.error);
              setSaving(true);
              const res = await edit.save([{ op: "create", entity: "person", id, data: personData(fields) }, ...q.changes], makeLabel("dodac", `osobę: ${personName(fields)}`));
              setSaving(false);
              if (res) {
                setOpen(false);
                onCreated(id);
              }
            }}
          >
            <PersonFieldsInput value={fields} onChange={setFields} compact />
            <div className="mt-3">
              <QuickDatesInput value={quick} onChange={setQuick} />
            </div>
            <FormActions error={error} saving={saving} onCancel={() => setOpen(false)} />
          </form>
        </Modal>
      ) : null}
    </>
  );
}
