import { LinkedText } from "@/components/links/linked-text";
import { CERTAINTY_LABEL, splitTitle, type Certainty, type Curiosity } from "@/lib/curiosities/model";
import { withoutTargets, type Links } from "@/lib/links/links";

const TONE: Record<Certainty, string> = {
  pewne: "border-accent text-accent",
  prawdopodobne: "border-border text-fg",
  do_sprawdzenia: "border-dashed border-muted text-muted",
};

/** Pewność informacji — widoczna przy każdej ciekawostce. */
export function CertaintyBadge({ certainty }: { certainty: Certainty }) {
  return <span className={`inline-block rounded-full border px-2 py-0.5 text-[11px] leading-tight font-medium whitespace-nowrap ${TONE[certainty]}`}>{CERTAINTY_LABEL[certainty]}</span>;
}

/** Ocena ciekawości z badań (1–5). */
export function Stars({ n }: { n: number | null }) {
  if (!n) return null;
  return (
    <span role="img" aria-label={`Ciekawość: ${n} z 5`} title={`Ciekawość: ${n} z 5`} className="text-[12px] leading-none tracking-[0.08em] text-accent">
      {"★".repeat(n)}
      <span className="opacity-25">{"★".repeat(5 - n)}</span>
    </span>
  );
}

/** Ciekawostka w karcie osoby: tytuł i pewność, treść po rozwinięciu. */
export function CuriosityDetails({ c, open, links }: { c: Curiosity; open: boolean; links: Links }) {
  const { title, rest } = splitTitle(c.body);
  return (
    <details open={open} className="rounded-[10px] border border-border px-3 py-2 text-[14px] leading-relaxed">
      <summary className="cursor-pointer">
        <span className="font-medium">{withoutTargets(title) || `Ciekawostka ${c.number}`}</span> <CertaintyBadge certainty={c.certainty} />
      </summary>
      {rest ? (
        <p className="mt-1.5 whitespace-pre-line">
          <LinkedText text={rest} links={links} />
        </p>
      ) : null}
      {c.source ? <p className="mt-1.5 text-[12px] break-words text-muted">Źródło: <LinkedText text={c.source} links={links} /></p> : null}
    </details>
  );
}
