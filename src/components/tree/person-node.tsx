"use client";

import type { Node, NodeProps } from "@xyflow/react";
import { memo } from "react";
import { formatPl } from "@/lib/dates";
import { Bulb } from "@/components/bulb";
import { cropStyle } from "@/lib/media/model";
import { initials, lifeSpan, plural } from "@/lib/persons/format";
import type { TreeFact, TreePerson } from "@/lib/tree/model";
import { useTreeUi, type PersonNodeData, type UnknownNodeData } from "./context";

export const SEX_BORDER = { M: "border-male", K: "border-female", N: "border-unknown" } as const;

/** Imię (pierwsze albo wszystkie) + nazwisko; brak imienia → „N.N.”. */
export function cardName(p: TreePerson, allNames = false): string {
  const given = p.givenNames.length ? (allNames ? p.givenNames.join(" ") : p.givenNames[0]!) : "N.N.";
  return `${given} ${p.surname ?? p.birthSurname ?? ""}`.trim();
}

function factLine(prefix: string, f: TreeFact | null): string | null {
  if (!f) return null;
  const parts = [formatPl(f.date), f.place].filter(Boolean);
  return parts.length ? `${prefix} ${parts.join(", ")}` : null;
}

export function personSubtitle(p: TreePerson): string {
  const maiden = p.birthSurname && p.surname && p.birthSurname !== p.surname ? `z d. ${p.birthSurname}` : null;
  const span = lifeSpan({ birth: p.birth?.date ?? null, death: p.death?.date ?? null, hasDeath: p.hasDeath });
  return [maiden, span].filter(Boolean).join(" · ");
}

function PersonNodeView({ data }: NodeProps<Node<PersonNodeData, "person">>) {
  const { lod, selectedId, focus, members, edges, openEdge, onCuriosities, colors, editing, onAdd, onConnectStart } = useTreeUi();
  const p = data.person;
  const selected = selectedId === p.id;
  const dimmed = focus ? !focus.persons.has(p.id) : false;
  const sub = personSubtitle(p);
  const edge = edges.get(p.id);
  const label = [
    cardName(p, true),
    sub,
    edge?.up ? `schowani przodkowie: ${edge.up}` : null,
    edge?.down ? `schowani potomkowie: ${edge.down}` : null,
  ]
    .filter(Boolean)
    .join(", ");
  // Ucięte drzewo: plakietki „+12 przodków” nad kartą i „+8 potomków” pod kartą — kliknięcie odsłania dalszy ciąg.
  const more = (dir: "gora" | "dol", n: number) => {
    const what = dir === "gora" ? plural(n, "przodek", "przodków", "przodków") : plural(n, "potomek", "potomków", "potomków");
    const far = lod === "far";
    // W trybie edycji przy wybranej karcie w tym miejscu stoi „+” (dodaj rodzica / dziecko) — plakietka schodzi w bok.
    const aside = editing && selected && !far;
    return (
      <button
        type="button"
        className={`nodrag nopan absolute z-10 rounded-full border-2 border-surface bg-accent font-semibold whitespace-nowrap text-on-accent shadow-[var(--shadow-soft)] before:absolute before:-inset-x-1 before:-inset-y-2 before:content-[''] ${
          aside ? "left-1" : "left-1/2 -translate-x-1/2"
        } ${dir === "gora" ? (far ? "-top-7" : "-top-3") : far ? "-bottom-7" : "-bottom-3"} ${far ? "px-3 py-1 text-[22px]" : "px-2 py-0.5 text-[11px] leading-[15px]"}`}
        aria-label={dir === "gora" ? `Pokaż dalszych przodków: ${n}` : `Rozwiń gałąź: ${n} ${what}`}
        title={dir === "gora" ? "Pokaż rodziców tej osoby" : "Pokaż dzieci tej osoby"}
        data-testid={dir === "gora" ? "rozwin-przodkow" : "rozwin-galaz"}
        onClick={(e) => {
          e.stopPropagation();
          openEdge(p.id, dir);
        }}
      >
        +{n}
        {far ? null : ` ${what}`}
      </button>
    );
  };
  const expand = edge ? (
    <>
      {edge.up ? more("gora", edge.up) : null}
      {edge.down ? more("dol", edge.down) : null}
    </>
  ) : null;
  // Ciekawostka: żarówka w lewym górnym rogu (z daleka znika). Kliknięcie otwiera profil od razu na ciekawostkach.
  const bulb = p.curiosities ? (
    <button
      type="button"
      className="nodrag nopan absolute -top-[9px] -left-[9px] z-10 grid h-[22px] w-[22px] place-items-center rounded-full border-2 border-surface bg-bulb text-on-bulb shadow-[var(--shadow-soft)] before:absolute before:-inset-1 before:rounded-full before:content-[''] pointer-coarse:before:-inset-2.5"
      aria-label={`Ciekawostki: ${cardName(p)}`}
      title={p.curiosities === 1 ? "Ciekawostka o tej osobie" : `Ciekawostki o tej osobie: ${p.curiosities}`}
      data-testid="zarowka"
      onClick={(e) => {
        e.stopPropagation();
        onCuriosities(p.id);
      }}
    >
      <Bulb size={13} filled />
    </button>
  ) : null;
  // Kolory gałęzi: z bliska pasek u dołu karty, z daleka całe tło. Kilka gałęzi = kilka kolorów obok siebie.
  const branches = colors?.of.get(p.id);
  const stripes = (token: string) =>
    `linear-gradient(to right, ${branches!.map((b, i) => `var(--${token}-${b}) ${(100 * i) / branches!.length}% ${(100 * (i + 1)) / branches!.length}%`).join(", ")})`;
  const strip = branches ? (
    <span aria-hidden="true" data-testid="kolor-galezi" data-galezie={branches.join("")} className="pointer-events-none absolute inset-0 overflow-hidden rounded-[calc(var(--radius-card)-1.5px)]">
      <span className="absolute inset-x-0 bottom-0 h-[6px]" style={{ background: stripes("gal") }} />
    </span>
  ) : null;

  // Tryb edycji: przyciski „+” wokół wybranej karty i uchwyt do przeciągnięcia na inną osobę.
  const handles =
    editing && selected && lod !== "far" ? (
      <>
        {(
          [
            ["parent", "Dodaj rodzica", "left-1/2 -top-[22px] -translate-x-1/2"],
            ["child", "Dodaj dziecko", "left-1/2 -bottom-[22px] -translate-x-1/2"],
            ["partner", "Dodaj partnera", "top-1/2 -right-[22px] -translate-y-1/2"],
            ["sibling", "Dodaj rodzeństwo", "top-1/2 -left-[22px] -translate-y-1/2"],
          ] as const
        ).map(([kind, label, pos]) => (
          <button
            key={kind}
            type="button"
            aria-label={label}
            title={label}
            data-testid={`uchwyt-${kind}`}
            // Niewidoczne pole dotyku wokół plusa (pointer-coarse: 48 px zamiast 32 px) — łatwiej trafić palcem.
            className={`nodrag nopan absolute z-20 grid h-8 w-8 place-items-center rounded-full border-2 border-surface bg-accent text-[18px] leading-none font-semibold text-on-accent shadow-[var(--shadow-soft)] before:absolute before:-inset-1 before:rounded-full before:content-[''] pointer-coarse:before:-inset-2.5 ${pos}`}
            onClick={(e) => {
              e.stopPropagation();
              onAdd(p.id, kind);
            }}
          >
            +
          </button>
        ))}
        <button
          type="button"
          aria-label="Przeciągnij na inną osobę, żeby je połączyć"
          title="Przeciągnij na inną osobę, żeby je połączyć"
          data-testid="uchwyt-polacz"
          className="nodrag nopan absolute -right-[14px] -bottom-[14px] z-20 grid h-7 w-7 touch-none place-items-center rounded-full border-2 border-accent bg-surface text-[13px] text-accent shadow-[var(--shadow-soft)] before:absolute before:-inset-1 before:rounded-full before:content-[''] pointer-coarse:before:-inset-2"
          onPointerDown={(e) => {
            e.stopPropagation();
            onConnectStart(p.id, e);
          }}
          onClick={(e) => e.stopPropagation()}
        >
          ⤳
        </button>
      </>
    ) : null;

  const base = `relative h-full w-full rounded-[var(--radius-card)] bg-surface transition-[opacity,box-shadow] duration-200 ${SEX_BORDER[p.sex]} ${
    p.hasDeath ? "" : "shadow-[var(--shadow-soft)]"
  } ${selected ? `karta-wybrana ${lod === "far" ? "karta-daleko" : ""}` : ""} ${dimmed ? "opacity-25" : ""}`;

  if (lod === "far") {
    return (
      <div
        className={`${base} grid place-items-center border-[3px] ${members?.has(p.id) ? "karta-rodziny" : ""}`}
        style={branches ? { background: stripes("fan") } : undefined}
        data-galezie={branches?.join("")}
        data-testid="karta"
        aria-label={label}
        title={label}
      >
        <span className="text-[30px] font-semibold tracking-tight">{initials(p)}</span>
        {expand}
      </div>
    );
  }

  // Płeć także znakiem (nie tylko kolorem obwódki) — dla osób, które słabo rozróżniają niebieski i różowy.
  const sexMark =
    p.sex === "N" ? null : (
      <span aria-hidden="true" className={`pointer-events-none absolute top-[3px] right-[5px] text-[9px] leading-none ${p.sex === "M" ? "text-male" : "text-female"}`}>
        {p.sex === "M" ? "♂" : "♀"}
      </span>
    );
  const dagger = p.hasDeath ? <span className="text-[0.9em] font-normal text-muted"> †</span> : null;

  if (lod === "near") {
    const born = factLine("ur.", p.birth);
    const died = factLine("zm.", p.death) ?? (p.hasDeath ? "zm. —" : null);
    return (
      <div className={`${base} flex items-start gap-2 border-[1.5px] px-2 py-1.5`} data-testid="karta" aria-label={label}>
        {p.photo ? (
          <span
            aria-hidden="true"
            data-testid="zdjecie-na-karcie"
            className={`mt-0.5 h-7 w-7 shrink-0 rounded-full border-[1.5px] bg-avatar ${SEX_BORDER[p.sex]}`}
            style={cropStyle(p.photo.mediaId, p.photo.crop)}
          />
        ) : (
          <span
            aria-hidden="true"
            className={`mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-[1.5px] bg-avatar text-[10px] font-semibold ${SEX_BORDER[p.sex]}`}
          >
            {initials(p)}
          </span>
        )}
        {strip}
        {expand}
        {bulb}
        <div className="relative min-w-0 leading-tight">
          <p className="truncate text-[11.5px] font-semibold">
            {cardName(p, true)}
            {p.nickname ? <span className="font-normal text-muted"> „{p.nickname}”</span> : null}
            {dagger}
          </p>
          {born ? <p className="truncate text-[9.5px] text-muted">{born}</p> : null}
          {died ? <p className="truncate text-[9.5px] text-muted">{died}</p> : null}
          {!born && !died && p.occupation ? <p className="truncate text-[9.5px] text-muted">{p.occupation}</p> : null}
        </div>
        {sexMark}
        {handles}
      </div>
    );
  }

  return (
    <div className={`${base} flex flex-col justify-center border-[1.5px] px-2.5 py-2`} data-testid="karta" aria-label={label}>
      {strip}
      <p className="truncate text-[14px] leading-tight font-semibold tracking-[-0.005em]">
        {cardName(p)}
        {dagger}
      </p>
      {sub ? <p className="mt-0.5 truncate text-[11.5px] text-muted">{sub}</p> : null}
      {expand}
      {bulb}
      {sexMark}
      {handles}
    </div>
  );
}

function UnknownNodeView({ data }: NodeProps<Node<UnknownNodeData, "unknown">>) {
  const { focus } = useTreeUi();
  return (
    <div
      className={`grid h-full w-full place-items-center rounded-[var(--radius-card)] border-[1.5px] border-dashed border-unknown text-[13px] text-muted italic transition-opacity ${
        focus ? "opacity-25" : ""
      }`}
      aria-label={data.label}
    >
      {data.label}
    </div>
  );
}

export const PersonNode = memo(PersonNodeView);
export const UnknownNode = memo(UnknownNodeView);
