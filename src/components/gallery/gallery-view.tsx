"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useOnDevice } from "@/components/tree/device-store";
import { cardName, personSubtitle } from "@/components/tree/person-node";
import { apiGet } from "@/components/edit/api";
import { Marked } from "@/components/media/text-panel";
import { mediaSlide, type Slide } from "@/components/media/slides";
import { Viewer } from "@/components/media/viewer";
import { formatPl } from "@/lib/dates";
import { filterGallery, GALLERY_KIND_LABEL, GALLERY_KINDS, galleryKind, tileRatio, type GalleryItem, type GalleryScope } from "@/lib/gallery/model";
import { isPdfItem, thumbUrl, type MediaKind, type TextSearch } from "@/lib/media/model";
import { searchTerms } from "@/lib/search/normalize";
import type { TreePerson } from "@/lib/tree/model";

const CHIP = "inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium whitespace-nowrap pointer-coarse:min-h-10";
const FIELD = "h-11 rounded-[10px] border border-border bg-surface px-3 text-base";
const parseYear = (v: string) => (/^\d{3,4}$/.test(v.trim()) ? Number(v.trim()) : null);

type Props = {
  items: GalleryItem[];
  persons: TreePerson[];
  /** Plik otwarty od razu i szukane słowa — z odnośnika w źródle. */
  file?: string | null;
  search?: string;
  /** Strona „Dokumenty”: same dokumenty (`items` już przefiltrowane), od razu razem z archiwum i bez wyboru rodzaju. */
  documents?: boolean;
};

/** Wszystkie pliki rodziny: filtry (rodzaj, osoba, lata, tekst) i siatka; kliknięcie otwiera tę samą nakładkę co karta osoby. */
export function GalleryView({ items: all, persons, file = null, search = "", documents = false }: Props) {
  const title = documents ? "Dokumenty" : "Galeria";
  const router = useRouter();
  // Materiały bez wskazanej osoby (np. przejrzane księgi) mają osobną zakładkę, żeby nie ginęły wśród nich zdjęcia rodziny.
  const loose = useMemo(() => all.filter((m) => !m.personIds.length).length, [all]);
  const split = loose > 0 && loose < all.length;
  const [scope, setScope] = useState<GalleryScope>(file || search || documents ? null : "rodzina");
  const items = useMemo(() => (split ? filterGallery(all, { scope, kind: null, personId: null, from: null, to: null, query: "" }, () => "") : all), [all, split, scope]);
  const [kind, setKind] = useState<MediaKind | null>(null);
  const [personId, setPersonId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [query, setQuery] = useState(search);
  const [open, setOpen] = useState<{ slides: Slide[]; start: number; openText: boolean } | null>(() => {
    const m = file ? all.find((x) => x.id === file) : undefined;
    return m ? { slides: [mediaSlide(m)], start: 0, openText: false } : null;
  });

  // Serwer nie rysuje nakładki — z adresu (`?plik=`) otwiera się dopiero po wczytaniu strony w przeglądarce.
  const onDevice = useOnDevice();

  // Przepisana treść dokumentów: szuka serwer (teksty są za duże, żeby wysyłać je wszystkie z galerią).
  const terms = useMemo(() => searchTerms(query), [query]);
  const termsKey = terms.join(" ");
  const anyText = useMemo(() => all.some((m) => m.hasText), [all]);
  const [found, setFound] = useState<{ key: string; result: TextSearch | null } | null>(null);
  useEffect(() => {
    if (!anyText || !termsKey) return;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      apiGet<TextSearch>(`/api/pliki/szukaj?q=${encodeURIComponent(termsKey)}`, ctrl.signal)
        .then((result) => setFound({ key: termsKey, result }))
        .catch(() => {
          if (!ctrl.signal.aborted) setFound({ key: termsKey, result: null });
        });
    }, 250);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [anyText, termsKey]);
  const textState = !anyText || !termsKey ? "brak" : found?.key !== termsKey ? "szukam" : found.result ? "gotowe" : "błąd";
  const inText = useMemo(() => {
    const sets = new Map(Object.entries(found?.result?.hits ?? {}).map(([t, ids]) => [t, new Set(ids)]));
    return (term: string, id: string) => !!sets.get(term)?.has(id);
  }, [found]);
  const textHit = (id: string) => textState === "gotowe" && terms.some((t) => inText(t, id));

  const names = useMemo(() => new Map(persons.map((p) => [p.id, cardName(p, true)])), [persons]);
  // Do wyboru tylko osoby, które mają jakiś plik.
  const options = useMemo(() => {
    const used = new Set(items.flatMap((m) => m.personIds));
    const collator = new Intl.Collator("pl");
    return persons
      .filter((p) => used.has(p.id))
      .map((p) => ({ id: p.id, sort: `${p.surname ?? p.birthSurname ?? ""} ${p.givenNames.join(" ")}`, label: [cardName(p, true), personSubtitle(p)].filter(Boolean).join(", ") }))
      .sort((a, b) => collator.compare(a.sort, b.sort));
  }, [items, persons]);

  // Liczby przy rodzajach uwzględniają pozostałe filtry — od razu widać, gdzie coś jest.
  const matching = useMemo(
    () => filterGallery(items, { kind: null, personId: personId || null, from: parseYear(from), to: parseYear(to), query }, (id) => names.get(id) ?? "", inText),
    [items, personId, from, to, query, names, inText],
  );
  // Trafienia w drugiej zakładce (np. przejrzana księga bez wskazanej osoby) — inaczej wyglądałoby, że niczego nie ma.
  const elsewhere = useMemo(
    () => (split && scope && terms.length ? filterGallery(all, { scope: scope === "rodzina" ? "archiwum" : "rodzina", kind: null, personId: null, from: parseYear(from), to: parseYear(to), query }, (id) => names.get(id) ?? "", inText).length : 0),
    [all, split, scope, terms, from, to, query, names, inText],
  );
  const shown = useMemo(() => (kind ? matching.filter((m) => galleryKind(m) === kind) : matching), [matching, kind]);
  const filtered = !!(kind || personId || from || to || query);
  const clear = () => {
    setKind(null);
    setPersonId("");
    setFrom("");
    setTo("");
    setQuery("");
  };

  const openAt = (start: number) =>
    setOpen({
      start,
      openText: textHit(shown[start]!.id),
      slides: shown.map((m) => {
        const slide = mediaSlide(m);
        // Osoby powiązane, ale nieoznaczone na pliku (np. przy metryce, która jest dowodem chrztu).
        const tagged = new Set(m.tags.map((t) => t.personId));
        const others = m.personIds.filter((id) => !tagged.has(id)).map((id) => names.get(id)).filter(Boolean);
        return others.length ? { ...slide, lines: [...slide.lines, `Dotyczy: ${others.join(", ")}`] } : slide;
      }),
    });

  return (
    <>
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="text-sm text-muted" data-testid="galeria-licznik" role="status">
          {filtered ? `Pokazano ${shown.length} z ${items.length}` : `${documents ? "Skany i pliki PDF" : "Zdjęcia i dokumenty"}: ${items.length}`}
        </p>
      </div>

      {split ? (
        <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Zakres">
          {(
            [
              ["rodzina", "Rodzina", all.length - loose],
              ["archiwum", "Archiwum (bez osoby)", loose],
              [null, "Razem", all.length],
            ] as const
          ).map(([value, label, n]) => (
            <button
              key={label}
              type="button"
              aria-pressed={scope === value}
              onClick={() => {
                setScope(value);
                clear();
              }}
              className={`${CHIP} ${scope === value ? "border-accent text-accent" : "border-border bg-surface hover:bg-bg"}`}
            >
              {label}
              <span className="text-[12px] tabular-nums opacity-75">{n}</span>
            </button>
          ))}
        </div>
      ) : null}

      {items.length ? (
        <section aria-label="Filtry" className="mt-3 space-y-2.5">
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
            <input
              type="search"
              aria-label={documents ? "Szukaj w dokumentach" : "Szukaj w galerii"}
              placeholder={anyText ? "Podpis, osoba, treść…" : "Podpis, miejsce, osoba…"}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className={`${FIELD} col-span-2 min-w-0 sm:w-72`}
            />
            <select aria-label="Osoba" value={personId} onChange={(e) => setPersonId(e.target.value)} className={`${FIELD} min-w-0 sm:w-64`}>
              <option value="">Wszystkie osoby</option>
              {options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
            <div className="flex min-w-0 items-center gap-1.5" role="group" aria-label="Lata">
              <input aria-label="Od roku" inputMode="numeric" maxLength={4} placeholder="od roku" value={from} onChange={(e) => setFrom(e.target.value)} className={`${FIELD} w-full min-w-0 max-sm:px-2 sm:w-24`} />
              <span aria-hidden="true">–</span>
              <input aria-label="Do roku" inputMode="numeric" maxLength={4} placeholder="do roku" value={to} onChange={(e) => setTo(e.target.value)} className={`${FIELD} w-full min-w-0 max-sm:px-2 sm:w-24`} />
            </div>
          </div>
          {documents && !filtered ? null : (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={documents ? "Wybrane filtry" : "Rodzaj"}>
              {(documents ? [] : [null, ...GALLERY_KINDS]).map((k) => {
                const n = k ? matching.filter((m) => galleryKind(m) === k).length : matching.length;
                if (k && !items.some((m) => galleryKind(m) === k)) return null;
                return (
                  <button
                    key={k ?? "wszystko"}
                    type="button"
                    aria-pressed={kind === k}
                    onClick={() => setKind(k)}
                    className={`${CHIP} ${kind === k ? "border-transparent bg-accent text-on-accent" : "border-border bg-surface hover:bg-bg"}`}
                  >
                    {k ? GALLERY_KIND_LABEL[k] : "Wszystko"}
                    <span className="text-[12px] tabular-nums opacity-75">{n}</span>
                  </button>
                );
              })}
              {filtered ? (
                <button type="button" onClick={clear} className="min-h-9 px-2 text-[13px] text-accent underline underline-offset-2">
                  Wyczyść filtry
                </button>
              ) : null}
            </div>
          )}
          {textState === "szukam" || textState === "błąd" || elsewhere ? (
            <p className="text-[13px] text-muted">
              {textState === "szukam" ? "Szukam też w treści dokumentów… " : textState === "błąd" ? "Nie udało się przeszukać treści dokumentów. " : null}
              {elsewhere ? (
                <button type="button" className="min-h-9 text-accent underline underline-offset-2" onClick={() => { setScope(null); setKind(null); setPersonId(""); }}>
                  {scope === "rodzina" ? `Pokaż też pasujące z archiwum (${elsewhere})` : `Pokaż też pasujące z zakładki „Rodzina” (${elsewhere})`}
                </button>
              ) : null}
            </p>
          ) : null}
        </section>
      ) : null}

      {shown.length ? (
        <ul className="galeria-siatka mt-4" data-testid="galeria-rodzinna">
          {shown.map((m, i) => {
            const ratio = tileRatio(m);
            const caption = m.caption ?? (isPdfItem(m) ? "dokument PDF" : galleryKind(m) === "dokument" ? "dokument" : "zdjęcie");
            const date = formatPl(m.date);
            return (
              <li key={m.id} style={{ "--proporcja": ratio } as React.CSSProperties}>
                <button type="button" onClick={() => openAt(i)} aria-label={`Otwórz: ${caption}`} className="group block w-full text-left">
                  <span className="relative block overflow-hidden rounded-[12px] border border-border bg-avatar shadow-[var(--shadow-soft)]" style={{ aspectRatio: ratio }}>
                    {m.hasThumb ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={thumbUrl(m.id)} alt="" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover transition-opacity group-hover:opacity-90" />
                    ) : (
                      <span className="absolute inset-0 grid place-items-center text-sm font-semibold text-muted">{isPdfItem(m) ? "PDF" : "plik"}</span>
                    )}
                    {isPdfItem(m) ? <span className="absolute top-2 right-2 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] font-semibold text-white">PDF</span> : null}
                    {m.hasText ? <span className="absolute right-2 bottom-2 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] font-semibold text-white">Treść</span> : null}
                  </span>
                  <span className="mt-1.5 line-clamp-2 text-[13px] leading-snug font-medium">{caption}</span>
                  {date || m.place ? <span className="block truncate text-[12px] text-muted">{[date, m.place].filter(Boolean).join(", ")}</span> : null}
                  {textHit(m.id) && found?.result?.fragments[m.id] ? (
                    <span className="mt-0.5 line-clamp-3 text-[12px] leading-snug text-muted" data-testid="urywek">
                      <Marked text={found.result.fragments[m.id]!} terms={terms} />
                    </span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-6 rounded-[var(--radius-card)] border border-dashed border-border px-4 py-10 text-center text-muted">
          {items.length
            ? "Nic nie pasuje do wybranych filtrów."
            : documents
              ? "Nie ma jeszcze żadnych dokumentów. Dodasz je w trybie edycji, w karcie osoby (zakładka „Dokumenty”)."
              : "Nie ma jeszcze żadnych zdjęć ani dokumentów. Dodasz je w trybie edycji, w karcie osoby (zakładki „Zdjęcia” i „Dokumenty”)."}
        </p>
      )}

      {open && onDevice ? (
        <Viewer slides={open.slides} start={open.start} label={title} terms={terms} openText={open.openText} onClose={() => setOpen(null)} onSelectPerson={(id) => router.push(`/drzewo?osoba=${id}`)} />
      ) : null}
    </>
  );
}
