import type { Db } from "@/lib/db";
import type { EntityType } from "@/lib/changes/entities";
import { exportJsonText, exportPackage } from "@/lib/export/package";
import { writeGedcom } from "@/lib/gedcom/from-package";
import { EXT, type StoredMime } from "@/lib/media/files";
import { currentBase, loadSite } from "./index";
import { describer, fieldGroups, fieldLabel, pick, QUIET } from "./plan";

/*
  „Ze strony”: pełna kopia drzewa + to, co rodzina dodała, zmieniła albo usunęła względem folderu badań.
  Program zapisuje to w podfolderze `ze-strony`, żeby właściciel miał wszystko u siebie.
*/

export type FamilyChange = { rodzaj: "dodane" | "zmienione" | "usunięte"; co: string; uid: string; pole?: string; wFolderze?: string; naStronie?: string };
export type SiteCopy = {
  json: string;
  gedcom: string;
  zmianyRodziny: FamilyChange[];
  pliki: { id: string; nazwa: string; opis: string | null; osoby: string[]; tresc: string | null; tlumaczenie: string | null }[];
};

const LISTED: EntityType[] = ["person", "union", "event", "unionChild", "guardianship", "link", "media", "mediaTag", "citation", "curiosity", "mediaRegion", "story"];

export async function siteCopy(database: Db, now = new Date()): Promise<SiteCopy> {
  const [pkg, base, site] = await Promise.all([exportPackage(database, now), currentBase(database), loadSite(database)]);
  const { nameOf, show, personName } = describer(site);
  const changes: FamilyChange[] = [];
  const mine = new Set<string>();
  for (const entity of LISTED) {
    for (const [key, b] of Object.entries(base[entity] ?? {})) {
      mine.add(b.id);
      const cur = site[entity].get(b.id);
      if (!cur || cur.deleted) {
        changes.push({ rodzaj: "usunięte", co: nameOf(entity, key, b.d), uid: b.id });
        continue;
      }
      for (const g of fieldGroups(Object.fromEntries(Object.entries(b.d).filter(([k]) => k !== "sha")))) {
        if (QUIET.has(g.name) || pick(cur.d, g.keys) === pick(b.d, g.keys)) continue;
        changes.push({ rodzaj: "zmienione", co: nameOf(entity, key, cur.d), uid: b.id, pole: fieldLabel(g.name), wFolderze: show(g.name, b.d, Infinity), naStronie: show(g.name, cur.d, Infinity) });
      }
    }
  }
  const files: SiteCopy["pliki"] = [];
  const pathOf = new Map(Object.entries(base.media ?? {}).map(([path, b]) => [b.id, path]));
  for (const entity of LISTED) {
    for (const row of site[entity].values()) {
      if (row.deleted || mine.has(row.id)) continue;
      const co = entity === "media" ? `Plik „${(row.d.caption as string) ?? "bez opisu"}”` : nameOf(entity, entity === "mediaRegion" ? `${pathOf.get(row.d.mediaId as string) ?? ""}|` : "|", row.d);
      // Fragment zaznaczony na stronie: położenie w tych samych procentach co w fragmenty.csv, do przepisania do folderu.
      const extra =
        entity === "event"
          ? { naStronie: [show("data", row.d), show("placeId", row.d)].filter((x) => x !== "(puste)").join(", ") }
          : entity === "mediaRegion"
            ? { naStronie: show("rect", row.d) }
            : {};
      changes.push({ rodzaj: "dodane", co, uid: row.id, ...extra });
      if (entity !== "media") continue;
      files.push({
        id: row.id,
        nazwa: `${row.id}.${EXT[row.d.mimeType as StoredMime] ?? "bin"}`,
        opis: (row.d.caption as string) ?? null,
        osoby: [...site.mediaTag.values()].filter((t) => t.d.mediaId === row.id).map((t) => personName(t.d.personId as string)),
        tresc: (row.d.transcription as string) ?? null,
        tlumaczenie: (row.d.translation as string) ?? null,
      });
    }
  }
  return { json: exportJsonText(pkg), gedcom: "\uFEFF" + writeGedcom(pkg, { now, familyName: pkg.rodzina }), zmianyRodziny: changes, pliki: files };
}
