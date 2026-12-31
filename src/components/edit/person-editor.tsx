"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { ChangeInput } from "@/lib/changes";
import { makeLabel } from "@/lib/changes/describe";
import { CHILD_RELATION_LABEL, LINK_KIND_LABEL, UNION_END_LABEL, UNION_TYPE_LABEL } from "@/lib/labels";
import type { EditUnion, PersonEditData } from "@/lib/persons/edit-data";
import { displayName } from "@/lib/persons/format";
import type { TreeData, TreePerson } from "@/lib/tree/model";
import { apiGet, apiPost, newId, type SaveResult } from "./api";
import { AddRelative, RELATIVE_TITLE, type RelativeKind } from "./add-relative";
import { useEdit } from "./edit-context";
import { useConfirm } from "./modal";
import { EventForm, eventSummary, eventTitle } from "./event-form";
import { btn, FormActions, FormError, SelectField, TextArea, TextField } from "./fields";
import { PersonEditForm } from "./person-form";
import { PersonPicker } from "./person-picker";
import { MediaEditForm, MediaUploadForm, ProfilePhotoForm, type MediaPerson } from "@/components/media/media-forms";
import { cropStyle, isDocument, isPdfItem, thumbUrl, type MediaKind } from "@/lib/media/model";

/*
  Zakładka „Edycja” w karcie osoby (pływająca karta na komputerze, arkusz od dołu na telefonie).
  Każdy formularz zapisuje się jawnie (przycisk „Zapisz”) jedną paczką zmian — toast „Zapisano · Cofnij”.
*/

export type EditView =
  | { k: "main" }
  | { k: "person" }
  | { k: "event"; owner: { personId: string } | { unionId: string }; subject: string; eventId?: string }
  | { k: "add"; kind: RelativeKind; preselected?: string | null }
  | { k: "union"; unionId: string }
  | { k: "guardian" }
  | { k: "link"; linkId?: string }
  | { k: "upload"; kind: MediaKind; eventId?: string | null; title?: string }
  | { k: "media"; mediaId: string }
  | { k: "profile" }
  | { k: "delete" };

export type EditRequest = { view: EditView; nonce: number };

type Union = EditUnion;
type Relation = keyof typeof CHILD_RELATION_LABEL;

export function PersonEditor({
  person,
  tree,
  request,
  onSelect,
  onDeleted,
  onFormOpen,
}: {
  person: TreePerson;
  tree: TreeData;
  request: EditRequest | null;
  onSelect: (id: string) => void;
  onDeleted: () => void;
  /** Otwarty formularz (true) / lista (false) — na telefonie arkusz rozwija się do pełnej wysokości. */
  onFormOpen?: (open: boolean) => void;
}) {
  const edit = useEdit();
  const [view, setView] = useState<EditView>(request?.view ?? { k: "main" });
  const [data, setData] = useState<{ id: string; v: number; d: PersonEditData } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastNonce, setLastNonce] = useState(request?.nonce ?? 0);
  const [attempt, setAttempt] = useState(0);

  // Prośba z płótna (przycisk „+” przy karcie, przeciągnięcie) → otwarcie formularza.
  if (request && request.nonce !== lastNonce) {
    setLastNonce(request.nonce);
    setView(request.view);
  }
  // Inna osoba → widok główny.
  const [shownFor, setShownFor] = useState(person.id);
  if (shownFor !== person.id) {
    setShownFor(person.id);
    if (!request || request.nonce === lastNonce) setView({ k: "main" });
  }

  useEffect(() => {
    const ctrl = new AbortController();
    apiGet<PersonEditData>(`/api/osoby/${person.id}/edycja`, ctrl.signal)
      .then((d) => {
        setData({ id: person.id, v: edit.version, d });
        setError(null);
      })
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setError(e instanceof Error ? e.message : "Błąd wczytywania.");
      });
    return () => ctrl.abort();
  }, [person.id, edit.version, attempt]);

  const formOpen = view.k !== "main";
  useEffect(() => {
    onFormOpen?.(formOpen);
  }, [formOpen, onFormOpen]);

  const d = data?.id === person.id ? data.d : null;
  const back = () => setView({ k: "main" });
  const name = displayName(person);

  if (view.k === "add") {
    return <AddRelative kind={view.kind} anchor={person} tree={tree} preselected={view.preselected} onDone={back} onCancel={back} />;
  }
  if (error)
    return (
      <div>
        <FormError>{error}</FormError>
        <button
          type="button"
          className="mt-2 inline-flex h-10 items-center rounded-full border border-border px-4 text-sm font-medium"
          onClick={() => {
            setError(null);
            setAttempt((a) => a + 1);
          }}
        >
          Spróbuj ponownie
        </button>
      </div>
    );
  if (!d) return <p className="text-muted">Wczytywanie…</p>;

  switch (view.k) {
    case "person":
      return <PersonEditForm data={d} onDone={back} onCancel={back} />;
    case "event": {
      const all = [...d.events, ...d.unions.flatMap((u) => u.events)];
      const ev = view.eventId ? all.find((e) => e.id === view.eventId) : undefined;
      return <EventForm owner={view.owner} subjectName={view.subject} event={ev} documents={d.media.filter(isDocument)} onDone={back} onCancel={back} />;
    }
    case "union": {
      const u = d.unions.find((x) => x.id === view.unionId);
      if (!u) return <Back onBack={back}>Ten związek już nie istnieje.</Back>;
      return <UnionEditor union={u} data={d} tree={tree} personName={name} onBack={back} setView={setView} onSelect={onSelect} />;
    }
    case "guardian":
      return <GuardianForm data={d} tree={tree} onDone={back} />;
    case "link":
      return <LinkForm data={d} linkId={view.linkId} onDone={back} />;
    case "delete":
      return <DeletePerson personId={person.id} onCancel={back} onDeleted={onDeleted} />;
    case "upload":
      return <MediaUploadForm person={mediaPerson(d, name)} tree={tree} defaultKind={view.kind} eventId={view.eventId ?? null} title={view.title} onDone={back} onCancel={back} />;
    case "media": {
      const item = d.media.find((m) => m.id === view.mediaId);
      if (!item) return <Back onBack={back}>Ten plik już nie istnieje.</Back>;
      return <MediaEditForm item={item} person={mediaPerson(d, name)} tree={tree} onDone={back} onCancel={back} />;
    }
    case "profile":
      return <ProfilePhotoForm personId={person.id} personName={name} media={d.media} current={d.profile} onDone={back} onCancel={back} />;
  }

  return <MainView d={d} name={name} setView={setView} onSelect={onSelect} />;
}

/** Osoba z karty + jej zdarzenia (do pola „dotyczy zdarzenia” przy pliku). */
function mediaPerson(d: PersonEditData, name: string): MediaPerson {
  const events = [
    ...d.events.map((e) => ({ id: e.id, type: e.type, label: [eventTitle(e), eventSummary(e)].join(": ") })),
    ...d.unions.flatMap((u) => u.events.map((e) => ({ id: e.id, type: e.type, label: `${eventTitle(e)} (z: ${u.partner?.name ?? "nieznany"}): ${eventSummary(e)}` }))),
  ];
  return { id: d.person.id, name, events };
}

function Back({ onBack, children }: { onBack: () => void; children: ReactNode }) {
  return (
    <div>
      <p className="text-muted">{children}</p>
      <button type="button" className={`${btn.secondary} mt-3`} onClick={onBack}>
        Wróć
      </button>
    </div>
  );
}

function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="border-t border-border pt-3 first:border-t-0 first:pt-0">
      <div className="mb-1.5 flex items-center gap-2">
        <h3 className="flex-1 text-[12px] font-semibold tracking-wide text-muted uppercase">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function Row({ children, onEdit, editLabel }: { children: ReactNode; onEdit?: () => void; editLabel?: string }) {
  return (
    <div className="flex min-h-11 items-center gap-2 py-0.5">
      <div className="min-w-0 flex-1">{children}</div>
      {onEdit ? (
        <button type="button" className={btn.small} onClick={onEdit} aria-label={editLabel}>
          Zmień
        </button>
      ) : null}
    </div>
  );
}

function MainView({ d, name, setView, onSelect }: { d: PersonEditData; name: string; setView: (v: EditView) => void; onSelect: (id: string) => void }) {
  const edit = useEdit();
  const p = d.person;
  const own = { personId: p.id };
  const saveQuick = (changes: ChangeInput[], label: string) => void edit.save(changes, label);
  const [ask, confirmDialog] = useConfirm();

  return (
    <div className="space-y-4" data-testid="edycja-osoby">
      {confirmDialog}
      <div className="grid grid-cols-2 gap-2">
        {(["parent", "partner", "child", "sibling"] as const).map((k) => (
          <button key={k} type="button" className={btn.secondary} onClick={() => setView({ k: "add", kind: k })}>
            + {RELATIVE_TITLE[k].replace("Dodaj ", "")}
          </button>
        ))}
      </div>

      <Section title="Dane osobowe" action={<button type="button" className={btn.small} onClick={() => setView({ k: "person" })}>Zmień dane</button>}>
        <p className="font-medium">{name}</p>
        <p className="text-[13px] text-muted">{[p.nickname ? `„${p.nickname}”` : null, p.occupation, p.livingOverride === null ? null : p.livingOverride ? "żyje (ręcznie)" : "nie żyje (ręcznie)"].filter(Boolean).join(" · ") || "zawód: nie podano"}</p>
      </Section>

      <Section title="Daty" action={<button type="button" className={btn.small} onClick={() => setView({ k: "event", owner: own, subject: name })}>+ Dodaj datę</button>}>
        {d.events.length === 0 ? <p className="text-[13px] text-muted">Brak dat.</p> : null}
        {d.events.map((e) => (
          <Row key={e.id} onEdit={() => setView({ k: "event", owner: own, subject: name, eventId: e.id })} editLabel={`Zmień: ${eventTitle(e)}`}>
            <span className="text-[13px] text-muted">{eventTitle(e)}</span>
            <span className="block truncate">
              {eventSummary(e)}
              {e.citations.length ? <span className="ml-1 text-[12px] text-accent">📎 {e.citations.length}</span> : null}
            </span>
          </Row>
        ))}
      </Section>

      <Section title="Rodzice">
        {d.parents.length === 0 ? <p className="text-[13px] text-muted">Rodzice nieznani — dodaj przyciskiem „+ Rodzica”.</p> : null}
        {d.parents.map((f) => (
          <div key={f.ucId} className="mb-2 rounded-[10px] border border-border p-2.5">
            <p className="font-medium">
              {f.parents.length ? f.parents.map((x, i) => (
                <span key={x.id}>
                  {i ? " i " : ""}
                  <button type="button" className="underline decoration-border underline-offset-2" onClick={() => onSelect(x.id)}>
                    {x.name}
                  </button>
                </span>
              )) : "nieznani"}
              {f.parents.length === 1 ? <span className="text-muted"> i nieznany</span> : null}
            </p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <SelectField<Relation>
                label="Pokrewieństwo"
                value={f.relation}
                onChange={(relation) => saveQuick([{ op: "update", entity: "unionChild", id: f.ucId, data: { relation } }], makeLabel("zmienic", `pokrewieństwo: ${name} (${CHILD_RELATION_LABEL[relation]})`))}
                options={Object.entries(CHILD_RELATION_LABEL) as [Relation, string][]}
              />
              {f.candidateUnions.length > 1 ? (
                <SelectField
                  label="Z którego związku?"
                  value={f.unionId}
                  onChange={(unionId) => saveQuick([{ op: "update", entity: "unionChild", id: f.ucId, data: { unionId } }], makeLabel("zmienic", `rodziców: ${name}`))}
                  options={f.candidateUnions.map((u) => [u.id, u.label] as const)}
                />
              ) : null}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {d.parents.length > 1 ? (
                f.isPrimary ? (
                  <span className="inline-flex min-h-9 items-center rounded-full bg-accent-soft px-3 text-[13px] font-medium">rodzina główna</span>
                ) : (
                  <button
                    type="button"
                    className={btn.small}
                    onClick={() =>
                      saveQuick(
                        [
                          ...d.parents.filter((o) => o.isPrimary).map((o) => ({ op: "update" as const, entity: "unionChild" as const, id: o.ucId, data: { isPrimary: false } })),
                          { op: "update", entity: "unionChild", id: f.ucId, data: { isPrimary: true } },
                        ],
                        makeLabel("zmienic", `rodzinę główną: ${name}`),
                      )
                    }
                  >
                    Ustaw jako rodzinę główną
                  </button>
                )
              ) : null}
              <button
                type="button"
                className={btn.small}
                onClick={async () => {
                  if (!(await ask({ title: "Odłączyć od tych rodziców?", text: "Osoby zostaną w drzewie — zniknie tylko połączenie. Zmianę można cofnąć.", confirmLabel: "Odłącz" }))) return;
                  saveQuick([{ op: "delete", entity: "unionChild", id: f.ucId }], makeLabel("odlaczyc", `${name} od rodziców: ${f.parents.map((x) => x.name).join(" i ") || "nieznani"}`));
                }}
              >
                Odłącz
              </button>
            </div>
          </div>
        ))}
      </Section>

      <Section title="Związki">
        {d.unions.length === 0 ? <p className="text-[13px] text-muted">Brak związków — dodaj przyciskiem „+ Partnera”.</p> : null}
        {d.unions.map((u, i) => (
          <Row key={u.id} onEdit={() => setView({ k: "union", unionId: u.id })} editLabel={`Zmień związek z: ${u.partner?.name ?? "nieznany"}`}>
            <span className="text-[13px] text-muted">
              {d.unions.length > 1 ? `${i + 1}. ` : ""}
              {UNION_TYPE_LABEL[u.type]}
              {u.endReason && u.endReason !== "brak" ? ` · ${UNION_END_LABEL[u.endReason]}` : ""}
            </span>
            <span className="block truncate">
              {u.partner?.name ?? "nieznany partner"}
              {u.children.length ? <span className="text-muted"> · dzieci: {u.children.length}</span> : null}
            </span>
          </Row>
        ))}
      </Section>

      <Section title="Wychowywane przez" action={<button type="button" className={btn.small} onClick={() => setView({ k: "guardian" })}>+ Dodaj</button>}>
        {d.guardians.length === 0 ? <p className="text-[13px] text-muted">Bez adopcji — np. ojczym, który wychował dziecko.</p> : null}
        {d.guardians.map((g) => (
          <div key={g.id} className="flex min-h-11 items-center gap-2">
            <span className="min-w-0 flex-1 truncate">
              {g.guardian.name}
              {g.note ? <span className="text-[13px] text-muted"> · {g.note}</span> : null}
            </span>
            <button
              type="button"
              className={btn.small}
              onClick={() => saveQuick([{ op: "delete", entity: "guardianship", id: g.id }], makeLabel("usunac", `opiekę: ${g.guardian.name} nad ${name}`))}
            >
              Usuń
            </button>
          </div>
        ))}
      </Section>

      <Section
        title="Zdjęcia i dokumenty"
        action={
          <button type="button" className={btn.small} onClick={() => setView({ k: "upload", kind: "rodzinne" })}>
            + Dodaj
          </button>
        }
      >
        <div className="flex min-h-11 items-center gap-3">
          {d.profile ? (
            <span aria-hidden="true" className="h-11 w-11 shrink-0 rounded-full border border-border bg-avatar" style={cropStyle(d.profile.mediaId, d.profile.crop)} />
          ) : (
            <span aria-hidden="true" className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-dashed border-border text-[11px] text-muted">
              brak
            </span>
          )}
          <span className="min-w-0 flex-1 text-[13px] text-muted">Zdjęcie profilowe</span>
          <button type="button" className={btn.small} onClick={() => setView({ k: "profile" })}>
            {d.profile ? "Zmień" : "Ustaw"}
          </button>
        </div>
        {d.media.length === 0 ? <p className="text-[13px] text-muted">Brak zdjęć i dokumentów.</p> : null}
        <ul className="mt-1 grid grid-cols-4 gap-2" aria-label="Pliki osoby">
          {d.media.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                className="block w-full"
                aria-label={`Zmień: ${m.caption ?? (isDocument(m) ? "dokument" : "zdjęcie")}`}
                onClick={() => setView({ k: "media", mediaId: m.id })}
              >
                {m.hasThumb ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={thumbUrl(m.id)} alt="" loading="lazy" className="aspect-square w-full rounded-[8px] border border-border object-cover" />
                ) : (
                  <span className="grid aspect-square w-full place-items-center rounded-[8px] border border-border bg-bg text-[12px] font-semibold text-muted">
                    {isPdfItem(m) ? "PDF" : "plik"}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Linki" action={<button type="button" className={btn.small} onClick={() => setView({ k: "link" })}>+ Dodaj link</button>}>
        {d.links.length === 0 ? <p className="text-[13px] text-muted">Brak linków.</p> : null}
        {d.links.map((l) => (
          <Row key={l.linkPersonId} onEdit={() => setView({ k: "link", linkId: l.id })} editLabel={`Zmień link: ${l.title ?? l.url}`}>
            <span className="block truncate">{l.title ?? l.url}</span>
            <span className="text-[12px] text-muted">{LINK_KIND_LABEL[l.kind as keyof typeof LINK_KIND_LABEL] ?? l.kind}</span>
          </Row>
        ))}
      </Section>

      <Section title="Usuwanie">
        <button type="button" className={btn.danger} onClick={() => setView({ k: "delete" })}>
          Usuń osobę…
        </button>
        <p className="mt-1 text-[12px] text-muted">Osobę można przywrócić z historii zmian.</p>
      </Section>
    </div>
  );
}

function UnionEditor({
  union: u,
  data,
  tree,
  personName,
  onBack,
  setView,
  onSelect,
}: {
  union: Union;
  data: PersonEditData;
  tree: TreeData;
  personName: string;
  onBack: () => void;
  setView: (v: EditView) => void;
  onSelect: (id: string) => void;
}) {
  const edit = useEdit();
  const [ask, confirmDialog] = useConfirm();
  const me = data.person.id;
  const iAmA = u.partnerAId === me;
  const [type, setType] = useState(u.type);
  const [myOrder, setMyOrder] = useState(String(iAmA ? u.orderA : u.orderB));
  const [partnerOrder, setPartnerOrder] = useState(String(iAmA ? u.orderB : u.orderA));
  const [endReason, setEndReason] = useState<NonNullable<Union["endReason"]>>(u.endReason ?? "brak");
  const [notes, setNotes] = useState(u.notes ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pairName = `${personName} i ${u.partner?.name ?? "nieznany"}`;
  const partnerUnionCount = useMemo(() => (u.partner ? tree.unions.filter((x) => x.partnerA === u.partner!.id || x.partnerB === u.partner!.id).length : 1), [tree, u.partner]);
  const orders = (n: number) => Array.from({ length: Math.max(n, 1) + 1 }, (_, i) => [String(i + 1), `${i + 1}.`] as const);

  const submit = async () => {
    setSaving(true);
    setError(null);
    const mo = Number(myOrder);
    const po = Number(partnerOrder);
    const res = await edit.save(
      [
        {
          op: "update",
          entity: "union",
          id: u.id,
          data: { type, endReason: endReason === "brak" ? null : endReason, notes, ...(iAmA ? { orderA: mo, orderB: po } : { orderA: po, orderB: mo }) },
        },
      ],
      makeLabel("zmienic", `związek: ${pairName}`),
    );
    setSaving(false);
    if (res) onBack();
  };

  const moveChild = (ucId: string, unionId: string, childName: string) =>
    void edit.save([{ op: "update", entity: "unionChild", id: ucId, data: { unionId } }], makeLabel("zmienic", `rodziców: ${childName}`));

  return (
    <div className="space-y-4">
      {confirmDialog}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <h3 className="mb-1 font-semibold">Związek</h3>
        <p className="mb-3 text-[13px] text-muted">{pairName}</p>
        <div className="space-y-3">
          <SelectField label="Rodzaj" value={type} onChange={setType} options={Object.entries(UNION_TYPE_LABEL) as [Union["type"], string][]} />
          <div className="grid grid-cols-2 gap-2">
            <SelectField label={`Który związek: ${personName.split(" ")[0]}`} value={myOrder} onChange={setMyOrder} options={orders(data.unions.length)} />
            {u.partner ? <SelectField label={`Który związek: ${u.partner.name.split(" ")[0]}`} value={partnerOrder} onChange={setPartnerOrder} options={orders(partnerUnionCount)} /> : null}
          </div>
          <p className="text-[12px] text-muted">Wcześniejszy związek jest pierwszy — numer liczymy z dat (ślub, dzieci, śmierć). Ten wybór działa tylko wtedy, gdy dat brakuje.</p>
          <SelectField
            label="Zakończenie"
            value={endReason}
            onChange={setEndReason}
            options={(Object.entries(UNION_END_LABEL) as [NonNullable<Union["endReason"]>, string][]).map(([v, l]) => [v, v === "brak" ? "trwa / nie dotyczy" : l] as const)}
          />
          <TextArea label="Notatka" value={notes} onChange={setNotes} rows={2} />
        </div>
        <FormActions error={error} saving={saving} onCancel={onBack} />
      </form>

      <Section title="Daty związku" action={<button type="button" className={btn.small} onClick={() => setView({ k: "event", owner: { unionId: u.id }, subject: pairName })}>+ Dodaj datę</button>}>
        {u.events.length === 0 ? <p className="text-[13px] text-muted">Brak dat (ślub, rozwód…).</p> : null}
        {u.events.map((e) => (
          <Row key={e.id} onEdit={() => setView({ k: "event", owner: { unionId: u.id }, subject: pairName, eventId: e.id })} editLabel={`Zmień: ${eventTitle(e)}`}>
            <span className="text-[13px] text-muted">{eventTitle(e)}</span>
            <span className="block truncate">{eventSummary(e)}</span>
          </Row>
        ))}
      </Section>

      <Section title="Dzieci z tego związku" action={<button type="button" className={btn.small} onClick={() => setView({ k: "add", kind: "child" })}>+ Dziecko</button>}>
        {u.children.length === 0 ? <p className="text-[13px] text-muted">Brak dzieci.</p> : null}
        {u.children.map((c) => (
          <div key={c.ucId} className="mb-2 rounded-[10px] border border-border p-2.5">
            <button type="button" className="font-medium underline decoration-border underline-offset-2" onClick={() => onSelect(c.child.id)}>
              {c.child.name}
            </button>
            <span className="text-[13px] text-muted"> · {CHILD_RELATION_LABEL[c.relation as Relation] ?? c.relation}</span>
            {data.unions.length > 1 ? (
              <div className="mt-2">
                <SelectField
                  label="Z którego związku?"
                  value={u.id}
                  onChange={(unionId) => moveChild(c.ucId, unionId, c.child.name)}
                  options={data.unions.map((x, i) => [x.id, `${i + 1}. z: ${x.partner?.name ?? "nieznanym partnerem"}`] as const)}
                />
              </div>
            ) : null}
          </div>
        ))}
      </Section>

      <Section title="Usuwanie związku">
        <button
          type="button"
          className={btn.danger}
          onClick={async () => {
            const text = u.children.length ? `Związek ma dzieci (${u.children.length}) — zostaną od niego odłączone. Osoby zostaną w drzewie. Zmianę można cofnąć.` : "Osoby zostaną w drzewie. Zmianę można cofnąć.";
            if (!(await ask({ title: "Usunąć ten związek?", text, confirmLabel: "Usuń związek", danger: true }))) return;
            void edit
              .save(
                [
                  ...u.children.map((c) => ({ op: "delete" as const, entity: "unionChild" as const, id: c.ucId })),
                  ...u.events.map((e) => ({ op: "delete" as const, entity: "event" as const, id: e.id })),
                  { op: "delete", entity: "union", id: u.id },
                ],
                makeLabel("usunac", `związek: ${pairName}`),
              )
              .then((r) => r && onBack());
          }}
        >
          Usuń związek
        </button>
      </Section>
      <button type="button" className={btn.secondary} onClick={onBack}>
        ← Wróć
      </button>
    </div>
  );
}

function GuardianForm({ data, tree, onDone }: { data: PersonEditData; tree: TreeData; onDone: () => void }) {
  const edit = useEdit();
  const [guardian, setGuardian] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const childName = displayName(data.person);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (!guardian) return setError("Wybierz osobę.");
        const g = tree.persons.find((p) => p.id === guardian)!;
        setSaving(true);
        const res = await edit.save(
          [{ op: "create", entity: "guardianship", id: newId(), data: { childId: data.person.id, guardianId: guardian, note } }],
          makeLabel("dodac", `opiekę: ${displayName(g)} wychowywał(a) ${childName}`),
        );
        setSaving(false);
        if (res) onDone();
      }}
    >
      <h3 className="mb-1 font-semibold">Wychowywane przez</h3>
      <p className="mb-3 text-[13px] text-muted">Bez adopcji (np. ojczym, babcia). Na drzewie: cienka przerywana linia, widoczna po wybraniu osoby.</p>
      <div className="space-y-3">
        <PersonPicker tree={tree} exclude={[data.person.id, ...data.guardians.map((g) => g.guardian.id)]} value={guardian} onChange={setGuardian} label="Kto wychowywał?" />
        <TextField label="Notatka (opcjonalnie)" value={note} onChange={setNote} placeholder="np. po śmierci ojca, od 1946" />
      </div>
      <FormActions error={error} saving={saving} onCancel={onDone} />
    </form>
  );
}

function LinkForm({ data, linkId, onDone }: { data: PersonEditData; linkId?: string; onDone: () => void }) {
  const edit = useEdit();
  const link = linkId ? data.links.find((l) => l.id === linkId) : undefined;
  const [url, setUrl] = useState(link?.url ?? "");
  const [title, setTitle] = useState(link?.title ?? "");
  const [kind, setKind] = useState<keyof typeof LINK_KIND_LABEL>((link?.kind as keyof typeof LINK_KIND_LABEL) ?? "inne");
  const [note, setNote] = useState(link?.note ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const who = displayName(data.person);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (!/^https?:\/\/\S+$/i.test(url.trim())) return setError("Adres musi zaczynać się od http:// lub https://.");
        setSaving(true);
        const values = { url: url.trim(), title, kind, note };
        const changes: ChangeInput[] = link
          ? [{ op: "update", entity: "link", id: link.id, data: values }]
          : (() => {
              const id = newId();
              return [
                { op: "create" as const, entity: "link" as const, id, data: values },
                { op: "create" as const, entity: "linkPerson" as const, id: newId(), data: { linkId: id, personId: data.person.id } },
              ];
            })();
        const res = await edit.save(changes, makeLabel(link ? "zmienic" : "dodac", `link: ${title || url.trim()} (${who})`));
        setSaving(false);
        if (res) onDone();
      }}
    >
      <h3 className="mb-3 font-semibold">{link ? "Zmień link" : "Dodaj link"}</h3>
      <div className="space-y-3">
        <TextField label="Adres strony (URL)" type="url" inputMode="url" value={url} onChange={setUrl} placeholder="https://…" autoFocus />
        <TextField label="Tytuł" value={title} onChange={setTitle} />
        <SelectField label="Rodzaj" value={kind} onChange={setKind} options={Object.entries(LINK_KIND_LABEL) as [keyof typeof LINK_KIND_LABEL, string][]} />
        <TextArea label="Notatka" value={note} onChange={setNote} rows={2} />
      </div>
      <FormActions error={error} saving={saving} onCancel={onDone} />
      {link ? (
        <button
          type="button"
          className={`${btn.danger} mt-1`}
          onClick={async () => {
            const changes: ChangeInput[] = [{ op: "delete", entity: "linkPerson", id: link.linkPersonId }];
            if (link.personCount <= 1) changes.push({ op: "delete", entity: "link", id: link.id });
            const res = await edit.save(changes, makeLabel("usunac", `link: ${link.title ?? link.url} (${who})`));
            if (res) onDone();
          }}
        >
          Usuń link
        </button>
      ) : null}
    </form>
  );
}

type DeleteSummary = { name: string; summary: { parentLinks: number; childLinks: number; unionsRemoved: number; unionsKept: number; guardianships: number; links: number } };

function DeletePerson({ personId, onCancel, onDeleted }: { personId: string; onCancel: () => void; onDeleted: () => void }) {
  const edit = useEdit();
  const [plan, setPlan] = useState<DeleteSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    apiGet<DeleteSummary>(`/api/osoby/${personId}/usuwanie`)
      .then(setPlan)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "Błąd."));
  }, [personId]);
  if (error) return <FormError>{error}</FormError>;
  if (!plan) return <p className="text-muted">Sprawdzanie powiązań…</p>;
  const s = plan.summary;
  const items = [
    s.parentLinks ? `powiązanie z rodzicami (${s.parentLinks})` : null,
    s.unionsRemoved ? `związki bez dzieci (${s.unionsRemoved})` : null,
    s.unionsKept ? `w związkach z dziećmi (${s.unionsKept}) w miejscu tej osoby pojawi się „nieznany” — dzieci zostają` : null,
    s.guardianships ? `opieka „wychowywane przez” (${s.guardianships})` : null,
    s.links ? `linki przypięte do osoby (${s.links})` : null,
  ].filter(Boolean);
  return (
    <div>
      <h3 className="mb-2 font-semibold">Usunąć osobę: {plan.name}?</h3>
      {items.length ? (
        <>
          <p className="text-sm">Razem z osobą znikną:</p>
          <ul className="mt-1 mb-3 list-disc pl-5 text-sm" data-testid="usuwanie-powiazania">
            {items.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </>
      ) : (
        <p className="mb-3 text-sm">Osoba nie ma żadnych powiązań.</p>
      )}
      <p className="mb-4 text-[13px] text-muted">Usunięcie można cofnąć (przycisk „Cofnij” albo Historia zmian).</p>
      <div className="flex gap-2">
        <button
          type="button"
          className="inline-flex h-11 items-center rounded-full bg-danger px-5 text-sm font-medium text-white disabled:opacity-60"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            const res = await edit.run(() => apiPost<SaveResult>(`/api/osoby/${personId}/usuwanie`, {}), `Usunięto: ${plan.name}`);
            setBusy(false);
            if (res) onDeleted();
          }}
        >
          {busy ? "Usuwanie…" : "Usuń osobę"}
        </button>
        <button type="button" className={btn.secondary} onClick={onCancel}>
          Anuluj
        </button>
      </div>
    </div>
  );
}
