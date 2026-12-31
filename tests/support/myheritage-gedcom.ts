import { createHash } from "node:crypto";
import { writeLines, type OutNode } from "../../src/lib/gedcom/lines";
import { formatGedcomDate } from "../../src/lib/gedcom/dates";
import { parseImportDate } from "../../src/lib/import/dates";
import { sampleFixture } from "../../src/lib/seed";

/*
  Plik GEDCOM „w stylu eksportu MyHeritage” wygenerowany z danych przykładowych (fikcyjna rodzina) — do testów importu
  i do ręcznego wypróbowania importu w panelu administratora (`tests/fixtures/przyklad-myheritage.ged`).
  Naśladuje to, co robi MyHeritage: nagłówek MYHERITAGE, _UID, RIN, _UPD, _MARNM, NAME/TYPE aka, FAMS w kolejności
  małżeństw, CHIL z _FREL/_MREL (adopcja), MARR/TYPE „Civil marriage”, EVEN/TYPE, rekordy SOUR z PAGE/QUAY,
  zdjęcia jako OBJE z adresem myheritageimages.com, długie notatki dzielone CONC w środku słowa, daty ABT/AFT/BEF/BET.
  Celowo NIE ma tu rozszerzeń Drzewa (_EVTYPE, _GRAV…) — import musi poradzić sobie bez nich.
  Regeneracja: `pnpm gen:gedcom` (test pilnuje, by plik był aktualny).
*/

type Fx = typeof sampleFixture;
type FxEvent = { key?: string; type: string; customLabel?: string; date?: string; place?: string; description?: string; cemeterySection?: string; graveRow?: string; graveNumber?: string };

const uid = (key: string) => createHash("sha1").update(`myheritage:${key}`).digest("hex").slice(0, 32).toUpperCase();
const PERSON_TAG: Record<string, string> = {
  urodzenie: "BIRT",
  chrzest: "BAPM",
  smierc: "DEAT",
  pochowek: "BURI",
  edukacja: "EDUC",
  emigracja: "EMIG",
};
const EVEN_TYPE: Record<string, string> = { przeprowadzka: "Moved", sluzba_wojskowa: "Military service" };

export function sampleMyHeritageGedcom(f: Fx = sampleFixture): string {
  const places = new Map((f.places as { key: string; name: string; details?: string; lat: number; lng: number }[]).map((p) => [p.key, p]));
  const persons = f.persons as (Record<string, unknown> & { key: string; events: FxEvent[] })[];
  const unions = f.unions as (Record<string, unknown> & {
    key: string;
    a: string | null;
    b: string | null;
    type?: string;
    notes?: string;
    events: FxEvent[];
    children: { child: string; relation?: string; primary?: boolean }[];
  })[];
  const ix = new Map(persons.map((p, i) => [p.key, `@I${i + 1}@`]));
  const fx = new Map(unions.map((u, i) => [u.key, `@F${i + 1}@`]));
  const links = f.links as { key: string; url: string; title: string; kind: string; note?: string; persons: string[] }[];
  const sx = new Map(links.map((l, i) => [l.key, `@S${i + 1}@`]));
  const cites = f.citations as { event?: string; person?: string; union?: string; link: string; page?: number; reference?: string; note?: string }[];

  const plac = (key?: string): OutNode | null => {
    const p = key ? places.get(key) : undefined;
    if (!p) return null;
    return {
      tag: "PLAC",
      value: [p.name, p.details].filter(Boolean).join(", "),
      children: [
        {
          tag: "MAP",
          children: [
            { tag: "LATI", value: `N${p.lat}` },
            { tag: "LONG", value: `E${p.lng}`.replace("E-", "W") },
          ],
        },
      ],
    };
  };
  const sourOf = (match: (c: (typeof cites)[number]) => boolean): OutNode[] =>
    cites.filter(match).map((c) => ({
      tag: "SOUR",
      value: sx.get(c.link)!,
      children: [
        c.reference || c.page ? { tag: "PAGE", value: [c.reference, c.page ? `s. ${c.page}` : null].filter(Boolean).join(", ") } : null,
        { tag: "QUAY", value: "3" },
        c.note ? { tag: "NOTE", value: c.note } : null,
      ],
    }));
  const event = (e: FxEvent, wedding = false): OutNode => {
    const tag = wedding ? (e.type === "rozwod" ? "DIV" : "MARR") : (PERSON_TAG[e.type] ?? "EVEN");
    const date = formatGedcomDate(parseImportDate(e.date));
    const grave = [e.cemeterySection && `kwatera ${e.cemeterySection}`, e.graveRow && `rząd ${e.graveRow}`, e.graveNumber && `grób ${e.graveNumber}`]
      .filter(Boolean)
      .join(", ");
    const children: (OutNode | null)[] = [
      tag === "EVEN" ? { tag: "TYPE", value: e.customLabel ?? EVEN_TYPE[e.type] ?? e.type } : null,
      e.type === "slub_cywilny" ? { tag: "TYPE", value: "Civil marriage" } : null,
      date ? { tag: "DATE", value: date } : null,
      plac(e.place),
      e.description || grave ? { tag: "NOTE", value: [e.description, grave].filter(Boolean).join(". ") } : null,
      ...(e.key ? sourOf((c) => c.event === e.key) : []),
    ];
    return { tag, value: children.some(Boolean) ? null : "Y", children };
  };

  const famsOf = new Map<string, { x: string; order: number }[]>();
  for (const u of unions) {
    for (const [p, o] of [
      [u.a, (u.orderA as number) ?? 1],
      [u.b, (u.orderB as number) ?? 1],
    ] as const) {
      if (p) famsOf.set(p, [...(famsOf.get(p) ?? []), { x: fx.get(u.key)!, order: o }]);
    }
  }
  const famcOf = new Map<string, { x: string; primary: boolean }[]>();
  for (const u of unions) for (const c of u.children) famcOf.set(c.child, [...(famcOf.get(c.child) ?? []), { x: fx.get(u.key)!, primary: c.primary !== false }]);

  const photos = (f.media as { key: string; caption: string; tags?: { person: string }[] }[]).flatMap((m, i) =>
    (m.tags ?? []).map((t) => ({ person: t.person, file: `https://www.myheritageimages.com/G/storage/site999/files/50/12/${1000 + i}_${m.key}.jpg`, title: m.caption, rin: `MH:P${i + 1}` })),
  );

  const records: OutNode[] = [
    {
      tag: "HEAD",
      children: [
        {
          tag: "SOUR",
          value: "MYHERITAGE",
          children: [
            { tag: "NAME", value: "MyHeritage Family Tree Builder" },
            { tag: "VERS", value: "5.5.1" },
            { tag: "_RTLSAVE", value: "RTL" },
            { tag: "CORP", value: "MyHeritage.com" },
          ],
        },
        { tag: "DEST", value: "MYHERITAGE" },
        { tag: "DATE", value: "8 NOV 2026" },
        {
          tag: "GEDC",
          children: [
            { tag: "VERS", value: "5.5.1" },
            { tag: "FORM", value: "LINEAGE-LINKED" },
          ],
        },
        { tag: "CHAR", value: "UTF-8" },
        { tag: "LANG", value: "Polish" },
        { tag: "SUBM", value: "@SUB1@" },
        { tag: "FILE", value: "Drzewo rodziny Żółkiewskich (przykład).ged" },
        { tag: "_PROJECT_GUID", value: uid("projekt") },
        { tag: "_EXPORTED_FROM_SITE_ID", value: "999999999" },
      ],
    },
    { xref: "@SUB1@", tag: "SUBM", children: [{ tag: "NAME", value: "Administrator przykładu" }, { tag: "_UPD", value: "8 NOV 2026 10:00:00 GMT -0500" }] },
  ];

  persons.forEach((p, i) => {
    const given = ((p.givenNames as string[]) ?? []).join(" ");
    const birth = (p.birthSurname as string) ?? null;
    const surname = (p.surname as string) ?? null;
    const main = birth ?? surname ?? "";
    const others = (p.otherSurnames as string[]) ?? [];
    records.push({
      xref: ix.get(p.key),
      tag: "INDI",
      children: [
        { tag: "_UPD", value: "8 NOV 2026 10:00:00 GMT -0500" },
        {
          tag: "NAME",
          value: `${given} /${main}/`,
          children: [
            { tag: "GIVN", value: given },
            main ? { tag: "SURN", value: main } : null,
            p.nickname ? { tag: "NICK", value: p.nickname as string } : null,
            birth && surname && birth !== surname ? { tag: "_MARNM", value: surname } : null,
          ],
        },
        ...others.map((s) => ({ tag: "NAME", value: `${given} /${s}/`, children: [{ tag: "TYPE", value: "AKA" }] })),
        { tag: "SEX", value: p.sex === "K" ? "F" : p.sex === "M" ? "M" : "U" },
        p.occupation ? { tag: "OCCU", value: p.occupation as string } : null,
        ...p.events.map((e) => event(e)),
        ...sourOf((c) => c.person === p.key),
        { tag: "_UID", value: uid(p.key) },
        { tag: "RIN", value: `MH:I${i + 1}` },
        ...(famsOf.get(p.key) ?? []).sort((a, b) => a.order - b.order).map((x) => ({ tag: "FAMS", value: x.x })),
        // MyHeritage: rodzina główna (adopcyjna) pierwsza.
        ...(famcOf.get(p.key) ?? []).sort((a, b) => Number(b.primary) - Number(a.primary)).map((x) => ({ tag: "FAMC", value: x.x })),
        // Notatka dzielona CONC w środku słowa (tak robi MyHeritage przy długim tekście).
        p.bio ? { tag: "NOTE", value: p.bio as string } : null,
        ...photos
          .filter((ph) => ph.person === p.key)
          .map((ph) => ({
            tag: "OBJE",
            children: [
              { tag: "FORM", value: "jpg" },
              { tag: "FILE", value: ph.file },
              { tag: "TITL", value: ph.title },
              { tag: "_FILESIZE", value: "123456" },
              { tag: "_PHOTO_RIN", value: ph.rin },
              { tag: "_PRIM", value: "Y" },
            ],
          })),
        ...links
          .filter((l) => l.persons.includes(p.key) && !cites.some((c) => c.link === l.key))
          .map((l) => ({ tag: "OBJE", children: [{ tag: "FORM", value: "url" }, { tag: "FILE", value: l.url }, { tag: "TITL", value: l.title }] })),
      ],
    });
  });

  unions.forEach((u, i) => {
    const sex = (k: string | null) => (k ? (persons.find((p) => p.key === k)?.sex as string) : null);
    const [h, w] = sex(u.a) === "K" || sex(u.b) === "M" ? [u.b, u.a] : [u.a, u.b];
    records.push({
      xref: fx.get(u.key),
      tag: "FAM",
      children: [
        { tag: "_UPD", value: "8 NOV 2026 10:00:00 GMT -0500" },
        h ? { tag: "HUSB", value: ix.get(h) } : null,
        w ? { tag: "WIFE", value: ix.get(w) } : null,
        ...u.children.map((c) => ({
          tag: "CHIL",
          value: ix.get(c.child),
          children: c.relation === "adoptowane" ? [{ tag: "_FREL", value: "Adopted" }, { tag: "_MREL", value: "Adopted" }] : [],
        })),
        ...u.events.map((e) => event(e, true)),
        ...sourOf((c) => c.union === u.key),
        u.notes ? { tag: "NOTE", value: u.notes } : null,
        { tag: "_UID", value: uid(u.key) },
        { tag: "RIN", value: `MH:F${i + 1}` },
      ],
    });
  });

  links
    .filter((l) => cites.some((c) => c.link === l.key))
    .forEach((l) => {
      records.push({
        xref: sx.get(l.key),
        tag: "SOUR",
        children: [
          { tag: "_UPD", value: "8 NOV 2026 10:00:00 GMT -0500" },
          { tag: "TITL", value: l.title },
          { tag: "PUBL", value: l.url },
          { tag: "RIN", value: `MH:S${sx.get(l.key)!.replace(/\D/g, "")}` },
        ],
      });
    });
  records.push({ tag: "TRLR" });
  // MyHeritage tnie długie wartości w środku słowa — naśladujemy to (limit 60 znaków na linię notatki).
  const lines = writeLines(records).flatMap((line) => {
    const m = /^(\d+) NOTE (.+)$/.exec(line);
    if (!m || m[2]!.length <= 60) return [line];
    const lvl = Number(m[1]);
    const text = m[2]!;
    const out = [`${lvl} NOTE ${text.slice(0, 60)}`];
    for (let k = 60; k < text.length; k += 60) out.push(`${lvl + 1} CONC ${text.slice(k, k + 60)}`);
    return out;
  });
  return "﻿" + lines.join("\r\n") + "\r\n";
}
