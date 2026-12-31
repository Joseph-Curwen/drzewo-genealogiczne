import { EVENT_LABEL } from "@/lib/labels";
import type { ImportCitation, ImportEvent, ImportLink, ImportPackage, ImportPerson, ImportPlace, ImportUnion } from "@/lib/import/format";
import { parseImportDate } from "@/lib/import/dates";
import { formatGedcomDate } from "./dates";
import { writeLines, type OutNode } from "./lines";
import { EXPORT_TAG } from "./tags";
import { uuidToUid } from "./to-package";

/*
  Paczka (eksport bazy) → GEDCOM 5.5.1, UTF-8. Tagi standardowe tam, gdzie się da (BIRT, CHR, DEAT, BURI, MARR, DIV,
  FAMC/PEDI, _MARNM, _UID — czytane przez MyHeritage i inne programy). Czego GEDCOM nie ma, zapisujemy
  rozszerzeniami z „_” (ignorowanymi przez inne programy), żeby ponowny import do Drzewa był bezstratny:
    _EVTYPE (typ zdarzenia), _LABEL (własna nazwa), _GRAV/_SECT/_ROW/_NUMB (grób), _TYPE (rodzaj miejsca, linku, związku),
    _END (koniec związku), _ORD (kolejność dziecka), _REL (relacja dziecka), _PRIMARY N (rodzina dodatkowa),
    _LIVING (żyje — ręcznie), _PAGE (numer strony dowodu).
  Pliki (zdjęcia, skany) nie są częścią GEDCOM — pełna kopia opisów jest w eksporcie JSON.
*/

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

function coord(v: number, pos: string, neg: string): string {
  return `${v < 0 ? neg : pos}${Math.abs(v)}`;
}

const refOf = (o: { key?: string; id?: string }) => (o.key ?? o.id)!;

export function writeGedcom(pkg: ImportPackage, options: { now?: Date; familyName?: string | null } = {}): string {
  const now = options.now ?? new Date();
  const personXref = new Map<string, string>();
  pkg.persons.forEach((p, i) => {
    const x = `@I${i + 1}@`;
    if (p.key) personXref.set(p.key, x);
    if (p.id) personXref.set(p.id, x);
  });
  const unionXref = new Map<string, string>();
  pkg.unions.forEach((u, i) => {
    const x = `@F${i + 1}@`;
    if (u.key) unionXref.set(u.key, x);
    if (u.id) unionXref.set(u.id, x);
  });
  const placeByRef = new Map<string, ImportPlace>();
  for (const p of pkg.places) {
    if (p.key) placeByRef.set(p.key, p);
    if (p.id) placeByRef.set(p.id, p);
  }
  const personByRef = new Map<string, ImportPerson>();
  for (const p of pkg.persons) {
    if (p.key) personByRef.set(p.key, p);
    if (p.id) personByRef.set(p.id, p);
  }
  // Linki: przy osobach → rekordy OBJE; jako dowody → rekordy SOUR.
  const objeXref = new Map<string, string>();
  const sourXref = new Map<string, string>();
  const linkByRef = new Map<string, ImportLink>();
  let o = 0;
  let sc = 0;
  for (const l of pkg.links) {
    if (l.key) linkByRef.set(l.key, l);
    if (l.id) linkByRef.set(l.id, l);
    if (l.persons?.length) objeXref.set(refOf(l), `@O${++o}@`);
  }
  for (const c of pkg.citations) {
    const l = c.link ? linkByRef.get(c.link) : undefined;
    if (l && !sourXref.has(refOf(l))) sourXref.set(refOf(l), `@S${++sc}@`);
  }
  const citesOf = new Map<string, ImportCitation[]>();
  for (const c of pkg.citations) {
    if (!c.link || !linkByRef.has(c.link)) continue;
    const subject = c.event ? `e:${c.event}` : c.person ? `p:${c.person}` : `u:${c.union}`;
    citesOf.set(subject, [...(citesOf.get(subject) ?? []), c]);
  }
  const sourCites = (subject: string): OutNode[] =>
    (citesOf.get(subject) ?? []).map((c) => {
      const l = linkByRef.get(c.link!)!;
      return {
        tag: "SOUR",
        value: sourXref.get(refOf(l))!,
        children: [
          c.reference || c.page ? { tag: "PAGE", value: c.reference ?? String(c.page) } : null,
          c.reference && c.page ? { tag: "_PAGE", value: String(c.page) } : null,
          c.note ? { tag: "NOTE", value: c.note } : null,
        ],
      };
    });

  const placeNode = (ref: string | null | undefined): OutNode | null => {
    const p = ref ? placeByRef.get(ref) : undefined;
    if (!p) return null;
    return {
      tag: "PLAC",
      value: [p.name, p.details].filter(Boolean).join(", "),
      children: [
        p.kind && p.kind !== "miejscowosc" ? { tag: "_TYPE", value: p.kind } : null,
        p.lat != null && p.lng != null
          ? {
              tag: "MAP",
              children: [
                { tag: "LATI", value: coord(p.lat, "N", "S") },
                { tag: "LONG", value: coord(p.lng, "E", "W") },
              ],
            }
          : null,
      ],
    };
  };

  const eventNode = (e: ImportEvent): OutNode => {
    const std = EXPORT_TAG[e.type];
    const tag = std ?? "EVEN";
    const date = formatGedcomDate(parseImportDate(e.date));
    const grave =
      e.cemeterySection || e.graveRow || e.graveNumber || e.graveLat != null
        ? {
            tag: "_GRAV",
            children: [
              e.cemeterySection ? { tag: "_SECT", value: e.cemeterySection } : null,
              e.graveRow ? { tag: "_ROW", value: e.graveRow } : null,
              e.graveNumber ? { tag: "_NUMB", value: e.graveNumber } : null,
              e.graveLat != null && e.graveLng != null
                ? {
                    tag: "MAP",
                    children: [
                      { tag: "LATI", value: coord(e.graveLat, "N", "S") },
                      { tag: "LONG", value: coord(e.graveLng, "E", "W") },
                    ],
                  }
                : null,
            ],
          }
        : null;
    const kids: (OutNode | null)[] = [
      tag === "EVEN" ? { tag: "TYPE", value: e.type === "inne" ? (e.customLabel ?? "Zdarzenie") : (EVENT_LABEL[e.type] ?? e.type) } : null,
      tag === "EVEN" ? { tag: "_EVTYPE", value: e.type } : null,
      e.type === "slub_cywilny" ? { tag: "TYPE", value: "Civil" } : null,
      e.type === "slub_koscielny" ? { tag: "TYPE", value: "Religious" } : null,
      e.customLabel && e.type !== "inne" ? { tag: "_LABEL", value: e.customLabel } : null,
      date ? { tag: "DATE", value: date } : null,
      placeNode(e.place),
      e.description ? { tag: "NOTE", value: e.description } : null,
      grave,
      ...sourCites(`e:${e.key ?? e.id}`),
      ...(e.key && e.id ? sourCites(`e:${e.id}`) : []),
    ];
    const has = kids.some(Boolean);
    return { tag, value: has ? null : "Y", children: kids };
  };

  // Rodziny osoby (FAMS) w kolejności 1., 2., … i rodziny, w których jest dzieckiem (FAMC).
  const famsOf = new Map<string, { x: string; order: number }[]>();
  const famcOf = new Map<string, { x: string; relation?: string; primary?: boolean }[]>();
  pkg.unions.forEach((u) => {
    const x = unionXref.get(refOf(u))!;
    for (const [pid, order] of [
      [u.a, u.orderA],
      [u.b, u.orderB],
    ] as const) {
      if (!pid) continue;
      const k = personXref.get(pid);
      if (k) famsOf.set(k, [...(famsOf.get(k) ?? []), { x, order: order ?? 1 }]);
    }
    for (const c of u.children ?? []) {
      const k = personXref.get(c.child);
      if (k) famcOf.set(k, [...(famcOf.get(k) ?? []), { x, relation: c.relation, primary: c.primary }]);
    }
  });
  const guardOf = new Map<string, { guardian: string; note?: string | null }[]>();
  for (const g of pkg.guardianships) {
    const k = personXref.get(g.child);
    const gx = personXref.get(g.guardian);
    if (k && gx) guardOf.set(k, [...(guardOf.get(k) ?? []), { guardian: gx, note: g.note }]);
  }
  const objeOf = new Map<string, string[]>();
  for (const l of pkg.links) {
    for (const p of l.persons ?? []) {
      const k = personXref.get(p);
      if (k) objeOf.set(k, [...(objeOf.get(k) ?? []), objeXref.get(refOf(l))!]);
    }
  }

  const PEDI: Record<string, string> = { biologiczne: "birth", adoptowane: "adopted", przysposobione: "adopted", wychowanek: "foster" };

  const indi = (p: ImportPerson): OutNode => {
    const x = personXref.get(refOf(p))!;
    const maiden = p.birthSurname && p.surname && p.birthSurname !== p.surname ? p.birthSurname : null;
    const main = maiden ?? p.surname ?? p.birthSurname ?? "";
    const given = (p.givenNames ?? []).join(" ");
    return {
      xref: x,
      tag: "INDI",
      children: [
        {
          tag: "NAME",
          value: `${given}${given ? " " : ""}/${main}/`,
          children: [
            given ? { tag: "GIVN", value: given } : null,
            main ? { tag: "SURN", value: main } : null,
            p.nickname ? { tag: "NICK", value: p.nickname } : null,
            maiden ? { tag: "_MARNM", value: p.surname } : null,
          ],
        },
        ...(p.otherSurnames ?? []).map((s) => ({ tag: "NAME", value: `${given}${given ? " " : ""}/${s}/`, children: [{ tag: "TYPE", value: "aka" }] })),
        { tag: "SEX", value: p.sex === "K" ? "F" : p.sex === "M" ? "M" : "U" },
        { tag: "_UID", value: p.gedcomXref ?? (p.id ? uuidToUid(p.id) : null) },
        p.living != null ? { tag: "_LIVING", value: p.living ? "Y" : "N" } : null,
        p.occupation ? { tag: "OCCU", value: p.occupation } : null,
        ...(p.events ?? []).map(eventNode),
        p.bio ? { tag: "NOTE", value: p.bio } : null,
        ...sourCites(`p:${p.key ?? p.id}`),
        ...(famsOf.get(x) ?? []).sort((a, b) => a.order - b.order).map((f) => ({ tag: "FAMS", value: f.x })),
        ...(famcOf.get(x) ?? []).map((f) => ({
          tag: "FAMC",
          value: f.x,
          children: [
            { tag: "PEDI", value: PEDI[f.relation ?? "biologiczne"] ?? "birth" },
            f.relation === "przysposobione" ? { tag: "_REL", value: "przysposobione" } : null,
            f.primary === false ? { tag: "_PRIMARY", value: "N" } : null,
          ],
        })),
        ...(guardOf.get(x) ?? []).map((g) => ({
          tag: "ASSO",
          value: g.guardian,
          children: [{ tag: "RELA", value: "Opiekun (wychowywany przez)" }, g.note ? { tag: "NOTE", value: g.note } : null],
        })),
        ...(objeOf.get(x) ?? []).map((ox) => ({ tag: "OBJE", value: ox })),
      ].filter((n) => n && (n.value !== null || n.children)) as OutNode[],
    };
  };

  const sexOf = (ref: string | null | undefined) => (ref ? personByRef.get(ref)?.sex : undefined);
  const fam = (u: ImportUnion): OutNode => {
    const x = unionXref.get(refOf(u))!;
    // GEDCOM 5.5.1 zna tylko męża (HUSB) i żonę (WIFE).
    const swap = sexOf(u.a) === "K" || sexOf(u.b) === "M";
    const [h, w] = swap ? [u.b, u.a] : [u.a, u.b];
    return {
      xref: x,
      tag: "FAM",
      children: [
        h && personXref.get(h) ? { tag: "HUSB", value: personXref.get(h) } : null,
        w && personXref.get(w) ? { tag: "WIFE", value: personXref.get(w) } : null,
        u.id ? { tag: "_UID", value: u.gedcomXref ?? uuidToUid(u.id) } : u.gedcomXref ? { tag: "_UID", value: u.gedcomXref } : null,
        u.type && u.type !== "malzenstwo" ? { tag: "_TYPE", value: u.type } : null,
        u.end ? { tag: "_END", value: u.end } : null,
        ...(u.events ?? []).map(eventNode),
        ...(u.children ?? [])
          .filter((c) => personXref.has(c.child))
          .map((c) => ({ tag: "CHIL", value: personXref.get(c.child), children: [c.birthOrder ? { tag: "_ORD", value: String(c.birthOrder) } : null] })),
        u.notes ? { tag: "NOTE", value: u.notes } : null,
        ...sourCites(`u:${u.key ?? u.id}`),
      ],
    };
  };

  const linkNodes: OutNode[] = [];
  for (const l of pkg.links) {
    const ox = objeXref.get(refOf(l));
    const uid = l.id ? uuidToUid(l.id) : null;
    if (ox) {
      linkNodes.push({
        xref: ox,
        tag: "OBJE",
        children: [
          { tag: "FILE", value: l.url, children: [{ tag: "FORM", value: "url" }, l.title ? { tag: "TITL", value: l.title } : null] },
          l.kind && l.kind !== "inne" ? { tag: "_TYPE", value: l.kind } : null,
          l.note ? { tag: "NOTE", value: l.note } : null,
          uid ? { tag: "_UID", value: uid } : null,
        ],
      });
    }
    const sx = sourXref.get(refOf(l));
    if (sx) {
      linkNodes.push({
        xref: sx,
        tag: "SOUR",
        children: [
          { tag: "TITL", value: l.title ?? l.url },
          { tag: "_URL", value: l.url },
          { tag: "_TYPE", value: l.kind ?? "inne" },
          l.note ? { tag: "NOTE", value: l.note } : null,
          uid ? { tag: "_UID", value: uid } : null,
        ],
      });
    }
  }

  const head: OutNode = {
    tag: "HEAD",
    children: [
      { tag: "SOUR", value: "DRZEWO", children: [{ tag: "NAME", value: "Drzewo genealogiczne" }, { tag: "VERS", value: "1" }] },
      { tag: "DATE", value: `${now.getUTCDate()} ${MONTHS[now.getUTCMonth()]} ${now.getUTCFullYear()}` },
      { tag: "SUBM", value: "@U1@" },
      options.familyName ? { tag: "NOTE", value: `Rodzina: ${options.familyName}` } : null,
      {
        tag: "GEDC",
        children: [
          { tag: "VERS", value: "5.5.1" },
          { tag: "FORM", value: "LINEAGE-LINKED" },
        ],
      },
      { tag: "CHAR", value: "UTF-8" },
      { tag: "LANG", value: "Polish" },
    ],
  };
  const lines = writeLines([
    head,
    { xref: "@U1@", tag: "SUBM", children: [{ tag: "NAME", value: "Drzewo genealogiczne" }] },
    ...pkg.persons.map(indi),
    ...pkg.unions.map(fam),
    ...linkNodes,
    { tag: "TRLR" },
  ]);
  return lines.join("\r\n") + "\r\n";
}
