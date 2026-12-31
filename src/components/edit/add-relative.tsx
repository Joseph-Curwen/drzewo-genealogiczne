"use client";

import { useMemo, useState } from "react";
import type { ChangeInput } from "@/lib/changes";
import { makeLabel, type Verb } from "@/lib/changes/describe";
import { EMPTY_DATE, formToDate } from "@/lib/dates/form";
import { CHILD_RELATION_LABEL, UNION_END_LABEL, UNION_TYPE_LABEL } from "@/lib/labels";
import { displayName, lifeSpan, surnameForSex } from "@/lib/persons/format";
import { normalizeSearch } from "@/lib/search/normalize";
import type { TreeData, TreePerson, TreeUnion } from "@/lib/tree/model";
import { newId } from "./api";
import { useEdit } from "./edit-context";
import { btn, FormActions, FuzzyDateInput, SelectField } from "./fields";
import { EMPTY_PERSON, EMPTY_QUICK, personData, personError, PersonFieldsInput, personName, QuickDatesInput, quickDateChanges } from "./person-form";
import { PersonPicker } from "./person-picker";

export type RelativeKind = "parent" | "partner" | "child" | "sibling";

export const RELATIVE_TITLE: Record<RelativeKind, string> = {
  parent: "Dodaj rodzica",
  partner: "Dodaj partnera",
  child: "Dodaj dziecko",
  sibling: "Dodaj rodzeństwo",
};

type Relation = keyof typeof CHILD_RELATION_LABEL;
const RELATIONS = Object.entries(CHILD_RELATION_LABEL) as [Relation, string][];

/** Pomocnicze odczyty z danych drzewa. */
export function treeHelpers(tree: TreeData) {
  const persons = new Map(tree.persons.map((p) => [p.id, p]));
  const name = (id: string | null) => (id ? (persons.get(id) ? displayName(persons.get(id)!) : "osoba usunięta") : "nieznany");
  const ownUnions = (pid: string) => tree.unions.filter((u) => u.partnerA === pid || u.partnerB === pid);
  const parentLinks = (pid: string) => tree.children.filter((c) => c.childId === pid);
  const unionById = new Map(tree.unions.map((u) => [u.id, u]));
  const otherPartner = (u: TreeUnion, pid: string) => (u.partnerA === pid ? u.partnerB : u.partnerA);
  const unionLabel = (u: TreeUnion, pid: string) => {
    const o = otherPartner(u, pid);
    return o ? `z: ${name(o)}` : "z nieznanym partnerem";
  };
  const order = (u: TreeUnion, pid: string) => (u.partnerA === pid ? u.orderA : u.orderB);
  return { persons, name, ownUnions, parentLinks, unionById, otherPartner, unionLabel, order };
}

const relWord = (kind: RelativeKind, sex: "M" | "K" | "N") =>
  ({
    parent: sex === "M" ? "ojca" : sex === "K" ? "matkę" : "rodzica",
    partner: sex === "K" ? "partnerkę" : "partnera",
    child: sex === "M" ? "syna" : sex === "K" ? "córkę" : "dziecko",
    sibling: sex === "M" ? "brata" : sex === "K" ? "siostrę" : "rodzeństwo",
  })[kind];

/**
 * Dodanie krewnego: nowa osoba albo istniejąca (wyszukiwarka). Jedna paczka w historii
 * (np. „dodaj dziecko” = osoba + powiązanie + data urodzenia) — cofana jednym kliknięciem.
 */
export function AddRelative({
  kind,
  anchor,
  tree,
  preselected,
  onDone,
  onCancel,
}: {
  kind: RelativeKind;
  anchor: TreePerson;
  tree: TreeData;
  preselected?: string | null;
  onDone: () => void;
  onCancel: () => void;
}) {
  const edit = useEdit();
  const h = useMemo(() => treeHelpers(tree), [tree]);
  const anchorName = displayName(anchor);
  const own = h.ownUnions(anchor.id).sort((a, b) => h.order(a, anchor.id) - h.order(b, anchor.id));
  const parentLinks = h.parentLinks(anchor.id);
  const primaryParent = parentLinks.find((c) => c.isPrimary) ?? parentLinks[0];

  const [mode, setMode] = useState<"new" | "existing">(preselected ? "existing" : "new");
  const [existing, setExisting] = useState<string | null>(preselected ?? null);
  // dziecko: związek anchora (albo nowy z nieznanym partnerem)
  const [childUnion, setChildUnion] = useState<string>(own.length ? own[own.length - 1]!.id : "new");
  /**
   * Podpowiedź nazwiska: dziecko dostaje nazwisko ojca (a gdy go nie ma — osoby, do której je dodajemy), rodzeństwo —
   * nazwisko rodowe tej osoby. Tylko podpowiedź: pole można zmienić, a po wyborze płci końcówka sama się dopasowuje.
   */
  const baseSurname = (unionId: string): string => {
    if (kind === "sibling") return anchor.birthSurname ?? anchor.surname ?? "";
    if (kind !== "child") return "";
    const u = h.unionById.get(unionId);
    const other = u ? h.persons.get(h.otherPartner(u, anchor.id) ?? "") : undefined;
    const father = anchor.sex === "M" ? anchor : other?.sex === "M" ? other : anchor;
    return father.surname ?? father.birthSurname ?? "";
  };
  const initialFields = () => {
    let sex: "M" | "K" | "N" = "N";
    if (kind === "partner") sex = anchor.sex === "M" ? "K" : anchor.sex === "K" ? "M" : "N";
    return { ...EMPTY_PERSON, sex, surname: surnameForSex(baseSurname(childUnion), sex) };
  };
  const [fields, setFieldsRaw] = useState(initialFields);
  /** Podpowiedziane nazwisko, dopóki go nie zmieniono ręcznie (wtedy już nie poprawiamy). */
  const [autoSurname, setAutoSurname] = useState(() => fields.surname);
  const [nameError, setNameError] = useState<string | null>(null);
  const setFields = (next: typeof fields) => {
    setNameError(null);
    if (next.sex !== fields.sex && autoSurname && next.surname === autoSurname) {
      const surname = surnameForSex(baseSurname(childUnion), next.sex);
      setAutoSurname(surname);
      next = { ...next, surname };
    }
    setFieldsRaw(next);
  };
  const [quick, setQuick] = useState(EMPTY_QUICK);
  const [more, setMore] = useState(false);
  /** Rośnie po „Zapisz i dodaj kolejne” — formularz zaczyna się od nowa z kursorem w polu „Imiona”. */
  const [round, setRound] = useState(0);
  // rodzic: rodzina z wolnym miejscem albo nowa rodzina
  const openFamilies = parentLinks.map((c) => h.unionById.get(c.unionId)).filter((u): u is TreeUnion => !!u && (!u.partnerA || !u.partnerB));
  const [parentFamily, setParentFamily] = useState<string>(openFamilies[0]?.id ?? "new");
  // rodzeństwo: rodzina rodziców
  const [siblingFamily, setSiblingFamily] = useState<string>(primaryParent?.unionId ?? "");
  const [relation, setRelation] = useState<Relation>(kind === "parent" && parentLinks.length && parentFamily === "new" ? "adoptowane" : "biologiczne");
  const [primary, setPrimary] = useState<boolean | null>(null);
  const [unionType, setUnionType] = useState<TreeUnion["type"]>("malzenstwo");
  const [endReason, setEndReason] = useState<NonNullable<TreeUnion["endReason"]>>("brak");
  const [wedding, setWedding] = useState({ ...EMPTY_DATE });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const exclude = [anchor.id];
  const otherSexForParent = () => {
    const u = h.unionById.get(parentFamily);
    const known = u ? (u.partnerA ?? u.partnerB) : null;
    const s = known ? h.persons.get(known)?.sex : undefined;
    return s === "M" ? "K" : s === "K" ? "M" : "N";
  };

  // Czy osoba (dziecko) ma już rodzinę główną — wtedy nowa rodzina domyślnie nie jest główna (adopcja / druga rodzina).
  const childHasPrimary = (childId: string) => h.parentLinks(childId).some((c) => c.isPrimary);
  /** Nowa rodzina główna → dotychczasowa przestaje nią być (na drzewie zostaje linia przerywana). */
  const demotePrimary = (childId: string): ChangeInput[] =>
    h.parentLinks(childId)
      .filter((c) => c.isPrimary)
      .map((c) => ({ op: "update" as const, entity: "unionChild" as const, id: c.id, data: { isPrimary: false } }));

  /** Osoby z drzewa o tym samym pierwszym imieniu i nazwisku co wpisywana — żeby nie dodać kogoś drugi raz. */
  const typedGiven = normalizeSearch(fields.givenNames).split(" ")[0] ?? "";
  const typedSurnames = [fields.surname, fields.birthSurname].map(normalizeSearch).filter((x) => x.length >= 2);
  const duplicates =
    mode === "new" && typedGiven.length >= 2 && typedSurnames.length
      ? tree.persons
          .filter(
            (p) =>
              p.id !== anchor.id &&
              normalizeSearch(p.givenNames[0]) === typedGiven &&
              [p.surname, p.birthSurname].some((x) => x && typedSurnames.includes(normalizeSearch(x))),
          )
          .slice(0, 3)
      : [];

  const submit = async (again = false) => {
    setError(null);
    setNameError(null);
    const changes: ChangeInput[] = [];
    let otherId: string;
    let otherName: string;
    let otherSex: "M" | "K" | "N";
    let isNew = false;
    if (mode === "existing") {
      if (!existing) return setError("Wybierz osobę z listy.");
      const p = h.persons.get(existing)!;
      otherId = existing;
      otherName = displayName(p);
      otherSex = p.sex;
    } else {
      // Samo podpowiedziane nazwisko to jeszcze nie osoba — bez tego „Zapisz” w pustym formularzu dodawałoby „N.N.”.
      const untouched = !fields.givenNames.trim() && !fields.birthSurname.trim() && !!autoSurname && fields.surname === autoSurname && !quick.birth.year;
      const problem = untouched ? "Podaj przynajmniej imię albo nazwisko." : personError(fields);
      if (problem) return setNameError(problem);
      otherId = newId();
      otherName = personName(fields);
      otherSex = fields.sex;
      isNew = true;
      changes.push({ op: "create", entity: "person", id: otherId, data: personData(fields) });
      const q = quickDateChanges(otherId, quick);
      if (q.error) return setError(q.error);
      changes.push(...q.changes);
    }
    const countUnions = (pid: string) => h.ownUnions(pid).length;
    let verb: Verb = isNew ? "dodac" : "polaczyc";
    let rest: string;

    if (kind === "child") {
      let unionId = childUnion;
      if (unionId === "new") {
        unionId = newId();
        changes.push({ op: "create", entity: "union", id: unionId, data: { partnerAId: anchor.id, type: "nieznany", orderA: countUnions(anchor.id) + 1 } });
      } else if (tree.children.some((c) => c.unionId === unionId && c.childId === otherId)) {
        return setError("Ta osoba jest już dzieckiem tego związku.");
      }
      const isPrimary = primary ?? (isNew || !childHasPrimary(otherId));
      if (isPrimary) changes.push(...demotePrimary(otherId));
      changes.push({ op: "create", entity: "unionChild", id: newId(), data: { unionId, childId: otherId, relation, isPrimary } });
      rest = isNew ? `${relWord("child", otherSex)}: ${otherName} (rodzic: ${anchorName})` : `${otherName} jako dziecko: ${anchorName}`;
    } else if (kind === "parent") {
      if (parentFamily === "new") {
        const unionId = newId();
        changes.push({ op: "create", entity: "union", id: unionId, data: { partnerAId: otherId, type: "nieznany", orderA: countUnions(otherId) + 1 } });
        const isPrimary = primary ?? !childHasPrimary(anchor.id);
        if (isPrimary) changes.push(...demotePrimary(anchor.id));
        changes.push({ op: "create", entity: "unionChild", id: newId(), data: { unionId, childId: anchor.id, relation, isPrimary } });
      } else {
        const u = h.unionById.get(parentFamily)!;
        if (u.partnerA === otherId || u.partnerB === otherId) return setError("Ta osoba jest już rodzicem w tej rodzinie.");
        const slot = u.partnerA ? { partnerBId: otherId, orderB: countUnions(otherId) + 1 } : { partnerAId: otherId, orderA: countUnions(otherId) + 1 };
        changes.push({ op: "update", entity: "union", id: u.id, data: slot });
      }
      rest = isNew ? `${relWord("parent", otherSex)}: ${otherName} (dziecko: ${anchorName})` : `${otherName} jako rodzica: ${anchorName}`;
    } else if (kind === "partner") {
      const unionId = newId();
      changes.push({
        op: "create",
        entity: "union",
        id: unionId,
        data: {
          partnerAId: anchor.id,
          partnerBId: otherId,
          type: unionType,
          orderA: countUnions(anchor.id) + 1,
          orderB: countUnions(otherId) + 1,
          endReason: endReason === "brak" ? null : endReason,
        },
      });
      const w = formToDate(wedding);
      if (!w.ok) return setError(`Data ślubu: ${w.error}`);
      if (w.value.dateYear) changes.push({ op: "create", entity: "event", id: newId(), data: { unionId, type: "slub", ...w.value } });
      rest = isNew ? `${relWord("partner", otherSex)}: ${otherName} (dla: ${anchorName})` : `w parę: ${anchorName} i ${otherName}`;
    } else {
      if (!siblingFamily) return setError("Najpierw dodaj przynajmniej jednego rodzica — rodzeństwo łączy się przez rodziców.");
      if (tree.children.some((c) => c.unionId === siblingFamily && c.childId === otherId)) return setError("Ta osoba już należy do tej rodziny.");
      const isPrimary = isNew || !childHasPrimary(otherId);
      changes.push({ op: "create", entity: "unionChild", id: newId(), data: { unionId: siblingFamily, childId: otherId, relation: "biologiczne", isPrimary } });
      rest = isNew ? `${relWord("sibling", otherSex)}: ${otherName} (dla: ${anchorName})` : `${otherName} jako rodzeństwo: ${anchorName}`;
      verb = isNew ? "dodac" : "polaczyc";
    }

    setSaving(true);
    const res = await edit.save(changes, makeLabel(verb, rest));
    setSaving(false);
    if (!res) return;
    if (!again) return onDone();
    const fresh = initialFields();
    setFieldsRaw(fresh);
    setAutoSurname(fresh.surname);
    setQuick(EMPTY_QUICK);
    setRound((r) => r + 1);
  };

  /** Rzadziej potrzebne pola: przy nowej osobie schowane pod „Więcej szczegółów”, przy istniejącej widoczne od razu. */
  const details = mode === "existing" || more;
  const otherChosenHasPrimary = mode === "existing" && existing ? childHasPrimary(existing) : false;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <h3 className="mb-1 font-semibold">{RELATIVE_TITLE[kind]}</h3>
      <p className="mb-3 text-[13px] text-muted">dla: {anchorName}</p>

      {kind === "sibling" && !parentLinks.length ? (
        <p className="mb-3 rounded-[10px] bg-accent-soft px-3 py-2 text-sm">
          Rodzeństwo łączy się przez wspólnych rodziców. Najpierw dodaj rodzica (choćby jednego — drugi może zostać „nieznany”).
        </p>
      ) : (
        <>
          <div className="mb-3 grid grid-cols-2 gap-1 rounded-full border border-border p-1" role="radiogroup" aria-label="Nowa czy istniejąca osoba">
            {(
              [
                ["new", "Nowa osoba"],
                ["existing", "Istniejąca osoba"],
              ] as const
            ).map(([v, l]) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={mode === v}
                onClick={() => setMode(v)}
                className={`h-10 rounded-full text-sm font-medium ${mode === v ? "bg-accent text-on-accent" : ""}`}
              >
                {l}
              </button>
            ))}
          </div>

          <div className="space-y-3">
            {mode === "existing" ? (
              <PersonPicker tree={tree} exclude={exclude} value={existing} onChange={setExisting} />
            ) : (
              <>
                <PersonFieldsInput
                  key={round}
                  value={kind === "parent" && fields.sex === "N" && parentFamily !== "new" ? { ...fields, sex: otherSexForParent() } : fields}
                  onChange={setFields}
                  compact
                  nameError={nameError}
                />
                {duplicates.length ? (
                  <div className="rounded-[10px] bg-accent-soft px-3 py-2 text-sm" role="status" data-testid="podobne-osoby">
                    <p className="font-medium">{duplicates.length === 1 ? "Taka osoba już jest w drzewie:" : "Takie osoby już są w drzewie:"}</p>
                    <ul className="mt-1 space-y-1">
                      {duplicates.map((p) => {
                        const span = lifeSpan({ birth: p.birth?.date ?? null, death: p.death?.date ?? null, hasDeath: p.hasDeath });
                        return (
                          <li key={p.id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="min-w-0 flex-1">
                              {displayName(p)}
                              {span ? <span className="text-muted"> · {span}</span> : null}
                            </span>
                            <button
                              type="button"
                              className={`${btn.small} bg-surface`}
                              onClick={() => {
                                setMode("existing");
                                setExisting(p.id);
                              }}
                            >
                              Użyj tej osoby
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                    <p className="mt-1 text-[12px] text-muted">Jeśli to ktoś inny o tym samym imieniu i nazwisku — po prostu zapisz.</p>
                  </div>
                ) : null}
                <QuickDatesInput value={quick} onChange={setQuick} part="birth" />
              </>
            )}

            {kind === "child" ? (
              <>
                <SelectField
                  label="Z którego związku?"
                  value={childUnion}
                  onChange={(v) => {
                    setChildUnion(v);
                    if (mode === "new" && fields.surname === autoSurname) {
                      const surname = surnameForSex(baseSurname(v), fields.sex);
                      setAutoSurname(surname);
                      setFieldsRaw({ ...fields, surname });
                    }
                  }}
                  options={[...own.map((u, i) => [u.id, `${own.length > 1 ? `${i + 1}. ` : ""}${h.unionLabel(u, anchor.id)}`] as const), ["new", "z nieznanym partnerem (nowy związek)"] as const]}
                />
                {details ? <SelectField label="Rodzaj pokrewieństwa" value={relation} onChange={setRelation} options={RELATIONS} /> : null}
                {otherChosenHasPrimary ? <PrimaryChoice value={primary ?? false} onChange={setPrimary} /> : null}
              </>
            ) : null}

            {kind === "parent" ? (
              <>
                <SelectField
                  label="Rodzina"
                  value={parentFamily}
                  onChange={(v) => {
                    setParentFamily(v);
                    if (v === "new" && parentLinks.length) setRelation("adoptowane");
                  }}
                  options={[
                    ...openFamilies.map((u) => [u.id, `uzupełnij: ${h.name(u.partnerA ?? u.partnerB)} i nieznany`] as const),
                    ["new", parentLinks.length ? "nowa rodzina (np. adopcyjna)" : "nowa rodzina (drugi rodzic nieznany)"] as const,
                  ]}
                />
                {parentFamily === "new" ? (
                  <>
                    <SelectField label="Rodzaj pokrewieństwa" value={relation} onChange={setRelation} options={RELATIONS} />
                    {parentLinks.length ? <PrimaryChoice value={primary ?? false} onChange={setPrimary} /> : null}
                  </>
                ) : null}
              </>
            ) : null}

            {kind === "partner" && details ? (
              <>
                <SelectField label="Rodzaj związku" value={unionType} onChange={setUnionType} options={Object.entries(UNION_TYPE_LABEL) as [TreeUnion["type"], string][]} />
                <SelectField
                  label="Zakończenie"
                  value={endReason}
                  onChange={setEndReason}
                  options={(Object.entries(UNION_END_LABEL) as [NonNullable<TreeUnion["endReason"]>, string][]).map(([v, l]) => [v, v === "brak" ? "trwa / nie dotyczy" : l] as const)}
                />
                {unionType === "malzenstwo" ? <FuzzyDateInput label="Data ślubu (opcjonalnie)" value={wedding} onChange={setWedding} /> : null}
                <p className="text-[12px] text-muted">
                  To będzie {own.length + 1}. związek osoby {anchorName}. Kolejność zmienisz w edycji związku.
                </p>
              </>
            ) : null}

            {mode === "new" && more ? <QuickDatesInput value={quick} onChange={setQuick} part="rest" /> : null}
            {mode === "new" && !more ? (
              <button type="button" className={btn.link} aria-expanded={false} onClick={() => setMore(true)} data-testid="wiecej-szczegolow">
                Więcej szczegółów
                <span className="ml-1 font-normal text-muted no-underline">
                  ({["miejsce urodzenia", "data śmierci", kind === "partner" ? "rodzaj związku, data ślubu" : kind === "child" ? "adopcja" : null].filter(Boolean).join(", ")})
                </span>
              </button>
            ) : null}

            {kind === "sibling" && parentLinks.length > 1 ? (
              <SelectField
                label="Wspólni rodzice"
                value={siblingFamily}
                onChange={setSiblingFamily}
                options={parentLinks.map((c) => {
                  const u = h.unionById.get(c.unionId);
                  return [c.unionId, u ? `${h.name(u.partnerA)} i ${h.name(u.partnerB)}` : "rodzina"] as const;
                })}
              />
            ) : null}
          </div>
        </>
      )}
      <FormActions
        error={error}
        saving={saving}
        onCancel={onCancel}
        disabled={kind === "sibling" && !parentLinks.length}
        extra={
          mode === "new" && (kind === "child" || kind === "sibling") && !(kind === "sibling" && !parentLinks.length) ? (
            <button type="button" className={btn.secondary} disabled={saving} onClick={() => void submit(true)}>
              Zapisz i dodaj kolejne
            </button>
          ) : null
        }
      />
    </form>
  );
}

function PrimaryChoice({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex min-h-11 items-start gap-2 text-sm">
      <input type="checkbox" className="mt-1 h-5 w-5 accent-[var(--accent)]" checked={value} onChange={(e) => onChange(e.target.checked)} />
      <span>
        To jest <strong>rodzina główna</strong> — na drzewie osoba stoi pod nią, do drugiej rodziny prowadzi linia przerywana.
      </span>
    </label>
  );
}
