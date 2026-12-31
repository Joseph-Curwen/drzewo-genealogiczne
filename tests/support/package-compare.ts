import type { ImportPackage } from "../../src/lib/import/format";

/** Porównanie paczek bez identyfikatorów zdarzeń i z miejscami po nazwie. */
export function semantic(pkg: ImportPackage) {
  const placeName = new Map(pkg.places.map((p) => [(p.key ?? p.id)!, `${p.name}|${p.details ?? ""}|${p.kind ?? "miejscowosc"}|${p.lat ?? ""}|${p.lng ?? ""}`]));
  const personRef = new Map(pkg.persons.map((p) => [(p.key ?? p.id)!, `${(p.givenNames ?? []).join(" ")} ${p.surname ?? ""}/${p.birthSurname ?? ""}`]));
  const ev = (e: NonNullable<ImportPackage["persons"][number]["events"]>[number]) => ({
    type: e.type,
    customLabel: e.customLabel ?? null,
    date: e.date ?? null,
    place: e.place ? placeName.get(e.place) : null,
    description: e.description ?? null,
    grave: [e.cemeterySection, e.graveRow, e.graveNumber, e.graveLat, e.graveLng].map((x) => x ?? null),
  });
  return {
    persons: pkg.persons
      .map((p) => ({
        name: personRef.get((p.key ?? p.id)!),
        nickname: p.nickname ?? null,
        other: p.otherSurnames ?? [],
        sex: p.sex,
        occupation: p.occupation ?? null,
        bio: p.bio ?? null,
        events: (p.events ?? []).map(ev),
      }))
      .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
    unions: pkg.unions
      .map((u) => ({
        partners: [u.a ? personRef.get(u.a) : null, u.b ? personRef.get(u.b) : null].sort(),
        type: u.type ?? "malzenstwo",
        end: u.end ?? null,
        notes: u.notes ?? null,
        events: (u.events ?? []).map(ev),
        children: (u.children ?? [])
          .map((c) => ({ child: personRef.get(c.child), relation: c.relation ?? "biologiczne", primary: c.primary ?? true, birthOrder: c.birthOrder ?? null }))
          .sort((a, b) => String(a.child).localeCompare(String(b.child))),
      }))
      .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
    guardianships: pkg.guardianships.map((g) => [personRef.get(g.child), personRef.get(g.guardian), g.note ?? null]).sort(),
    links: pkg.links
      .map((l) => ({ url: l.url, title: l.title ?? null, kind: l.kind ?? "inne", note: l.note ?? null, persons: (l.persons ?? []).map((p) => personRef.get(p)).sort() }))
      .sort((a, b) => a.url.localeCompare(b.url)),
    citations: pkg.citations.length,
  };
}

