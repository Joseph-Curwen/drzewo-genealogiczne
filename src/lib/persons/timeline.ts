import { sortKey, type FuzzyDate } from "@/lib/dates";
import { EVENT_LABEL } from "@/lib/labels";
import type { MediaItem } from "@/lib/media/model";
import type { DetailEvent, DetailSource, PersonDetails } from "./details";
import { plural } from "./format";

/*
  Oś czasu na karcie osoby (specyfikacja 9.2): własne zdarzenia + zdarzenia związków (śluby, rozwody) + narodziny dzieci,
  śmierć rodziców i partnerów — chronologicznie, z wiekiem osoby przy każdym zdarzeniu.
  Zdarzenia rodziny tylko w czasie życia osoby (od urodzenia do śmierci, gdy daty są znane).
*/

export type TimelineItem = {
  key: string;
  label: string;
  /** Kogo dotyczy (partner przy ślubie, dziecko, rodzic). */
  who: { id: string | null; name: string } | null;
  date: FuzzyDate | null;
  place: string | null;
  description: string | null;
  /** Wiek osoby w chwili zdarzenia: „23 lata”, „ok. 40 lat”; pusty przy urodzeniu i bez dat. */
  age: string;
  /** Własne zdarzenie / związku: id do dowodów (spinacz). */
  event: DetailEvent | null;
  family: boolean;
};

const eventLabel = (e: DetailEvent) => (e.type === "inne" ? (e.customLabel ?? "Inne") : (EVENT_LABEL[e.type] ?? e.type));

/** Plik przy zdarzeniu: dowód (skan aktu, ze stroną i sygnaturą) albo zdjęcie przypięte do zdarzenia (np. nagrobek → pochówek). */
export type EventFile = { mediaId: string; hasThumb: boolean; pdf: boolean; caption: string | null; source: DetailSource | null; media: MediaItem | null };

/** Miniatury przy zdarzeniu na osi czasu: najpierw dowody, potem zdjęcia przypięte do zdarzenia; każdy plik raz. */
export function eventFiles(d: Pick<PersonDetails, "sources" | "media">, eventId: string): EventFile[] {
  const out = new Map<string, EventFile>();
  for (const s of d.sources) {
    if (s.eventId !== eventId || !s.media || out.has(s.media.id)) continue;
    out.set(s.media.id, {
      mediaId: s.media.id,
      hasThumb: s.media.hasThumb,
      pdf: s.media.mimeType === "application/pdf",
      caption: s.media.caption ?? s.reference,
      source: s,
      media: d.media.find((m) => m.id === s.media!.id) ?? null,
    });
  }
  for (const m of d.media) {
    if (m.eventId !== eventId || out.has(m.id)) continue;
    out.set(m.id, { mediaId: m.id, hasThumb: m.hasThumb, pdf: m.mimeType === "application/pdf", caption: m.caption, source: null, media: m });
  }
  return [...out.values()];
}

type TimelineInput = Pick<PersonDetails, "events" | "unions" | "family">;

export function personLife(d: Pick<PersonDetails, "events">): { birth: FuzzyDate | null; end: FuzzyDate | null } {
  const first = (types: string[]) => types.map((t) => d.events.find((e) => e.type === t && e.date)?.date).find(Boolean) ?? null;
  return { birth: first(["urodzenie", "chrzest"]), end: first(["smierc", "pochowek"]) };
}

/**
 * Wiek w chwili zdarzenia: „23 lata”; „ok. 39 lat”, gdy któraś data jest niepewna albo bez miesiąca/dnia
 * (wtedy wynik może się różnić o rok). Pusty, gdy zdarzenie jest przed urodzeniem.
 */
export function ageAt(birth: FuzzyDate, date: FuzzyDate): string {
  let years = date.year - birth.year;
  let sure = birth.qualifier === "dokladna" && date.qualifier === "dokladna";
  if (birth.month && date.month) {
    if (date.month < birth.month) years--;
    else if (date.month === birth.month) {
      if (birth.day && date.day) {
        if (date.day < birth.day) years--;
      } else sure = false;
    }
  } else sure = false;
  if (years < 0 || years > 130) return "";
  if (years === 0) return "poniżej roku";
  return `${sure ? "" : "ok. "}${years} ${plural(years, "rok", "lata", "lat")}`;
}

export function buildTimeline(d: TimelineInput): TimelineItem[] {
  const { birth, end } = personLife(d);
  const birthKey = sortKey(birth);
  const endKey = sortKey(end);
  const age = (date: FuzzyDate | null, isBirth: boolean) => (isBirth || !date || !birth ? "" : ageAt(birth, date));

  const own: TimelineItem[] = d.events.map((e) => ({
    key: e.id,
    label: eventLabel(e),
    who: null,
    date: e.date,
    place: e.place,
    description: e.description,
    age: age(e.date, e.type === "urodzenie" || e.type === "chrzest"),
    event: e,
    family: false,
  }));
  const unions: TimelineItem[] = d.unions.flatMap((u) =>
    u.events.map((e) => ({
      key: e.id,
      label: eventLabel(e),
      who: u.partner ? { id: u.partner.id, name: u.partner.name } : null,
      date: e.date,
      place: e.place,
      description: e.description,
      age: age(e.date, false),
      event: e,
      family: false,
    })),
  );
  const partnerUnion = new Map(d.unions.filter((u) => u.partner).map((u) => [u.partner!.id, u]));
  const family: TimelineItem[] = d.family
    .filter((f) => {
      const k = sortKey(f.date);
      if (k == null) return false;
      return (birthKey == null || k >= birthKey) && (endKey == null || k <= endKey);
    })
    .map((f) => {
      const sex = f.person.sex;
      let label: string;
      if (f.kind === "narodziny-dziecka") label = `Narodziny ${sex === "M" ? "syna" : sex === "K" ? "córki" : "dziecka"}`;
      else if (f.kind === "smierc-rodzica") label = `Śmierć ${sex === "M" ? "ojca" : sex === "K" ? "matki" : "rodzica"}`;
      else {
        const formal = partnerUnion.get(f.person.id)?.type === "malzenstwo";
        label = `Śmierć ${formal ? (sex === "M" ? "męża" : sex === "K" ? "żony" : "małżonka") : sex === "K" ? "partnerki" : "partnera"}`;
      }
      return {
        key: `${f.kind}:${f.person.id}`,
        label,
        who: { id: f.person.id, name: f.person.name },
        date: f.date,
        place: f.place,
        description: null,
        age: age(f.date, false),
        event: null,
        family: true,
      };
    });
  // Kolejność: data (bez daty na końcu), przy tej samej dacie najpierw własne zdarzenia.
  return [...own, ...unions, ...family].sort(
    (a, b) => (sortKey(a.date) ?? Infinity) - (sortKey(b.date) ?? Infinity) || Number(a.family) - Number(b.family) || (a.key < b.key ? -1 : 1),
  );
}
