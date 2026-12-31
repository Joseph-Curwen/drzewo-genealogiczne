import type { CSSProperties, ReactNode } from "react";
import { cellPath } from "@/lib/fan";
import type { TourKey } from "@/lib/tour/tour";

/*
  Rysunki na kaflach samouczka: jedna możliwość narysowana w paru krokach (klasa `.krok`, kolejność w `--i`, `globals.css`).
  Same kształty w kolorach strony — żadnych prawdziwych danych.
*/

const step = (i: number, cls = "krok") => ({ className: cls, style: { "--i": i } as CSSProperties });

function Card({ x, y, w = 38, h = 20, fill = "var(--surface)", stroke = "var(--male)", line = "var(--muted)" }: { x: number; y: number; w?: number; h?: number; fill?: string; stroke?: string; line?: string }) {
  return (
    <>
      <rect x={x} y={y} width={w} height={h} rx="5" fill={fill} stroke={stroke} strokeWidth="1.5" />
      <path d={`M${x + 7} ${y + h / 2 - 2.5}h${w - 14}M${x + 7} ${y + h / 2 + 3}h${(w - 14) * 0.6}`} stroke={line} strokeWidth="2" strokeLinecap="round" opacity="0.75" />
    </>
  );
}

function BulbShape({ x, y, r }: { x: number; y: number; r: number }) {
  const k = (r * 1.25) / 24;
  return (
    <>
      <circle cx={x} cy={y} r={r} fill="var(--gal-0)" />
      <g transform={`translate(${x - 12 * k} ${y - 12 * k}) scale(${k})`} fill="none" stroke="#2a1c05" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M9 18h6M10 21h4" />
        <path d="M8.5 14.5A6 6 0 1 1 15.5 14.5c-.6.5-1 1.2-1 2v.5h-5v-.5c0-.8-.4-1.5-1-2Z" fill="#2a1c05" />
      </g>
    </>
  );
}

const PICTURES: Record<TourKey, () => ReactNode> = {
  czlowiek: () => (
    <>
      <rect x="56" y="6" width="128" height="128" rx="12" fill="var(--surface)" stroke="var(--border)" strokeWidth="1.5" />
      <g {...step(0)}>
        <circle cx="83" cy="33" r="16" fill="var(--avatar-bg)" stroke="var(--female)" strokeWidth="1.5" />
        <circle cx="83" cy="29" r="5.5" fill="var(--female)" />
        <path d="M73 43c1.5-6 5-8 10-8s8.5 2 10 8" fill="var(--female)" />
      </g>
      <path {...step(1)} d="M109 28h56" stroke="var(--fg)" strokeWidth="5" strokeLinecap="round" />
      <path {...step(2)} d="M109 40h36" stroke="var(--muted)" strokeWidth="3.5" strokeLinecap="round" opacity="0.6" />
      {[0, 1, 2].map((i) => (
        <g key={i} {...step(3 + i)}>
          <rect x={68 + i * 36} y="60" width="31" height="25" rx="4" fill={`var(--fan-${[0, 2, 1][i]})`} />
          <path d={`M${71 + i * 36} 82l8-10 6 6 4-4 7 8Z`} fill={`var(--gal-${[0, 2, 1][i]})`} opacity="0.75" />
        </g>
      ))}
      <g {...step(7, "krok krok-wyskok")}>
        <BulbShape x={79} y={109} r={11} />
      </g>
      <path {...step(8)} d="M98 104h70M98 114h48" stroke="var(--muted)" strokeWidth="3.5" strokeLinecap="round" opacity="0.6" />
    </>
  ),
  przodkowie: () => (
    <g transform="translate(120 112)">
      {[1, 2, 3].map((gen) =>
        Array.from({ length: 2 ** gen }, (_, i) => {
          const w = 200 / 2 ** gen;
          const a0 = -100 + i * w;
          const branch = Math.floor((i * 4) / 2 ** gen);
          return (
            <path
              key={`${gen}-${i}`}
              {...step(gen * 2 + i / 2 ** gen)}
              d={cellPath({ a0, a1: a0 + w, r0: -8 + gen * 28, r1: -8 + (gen + 1) * 28 })}
              fill={`var(--fan-${branch})`}
              stroke="var(--surface)"
              strokeWidth="2.5"
            />
          );
        }),
      )}
      <g {...step(0)}>
        <circle r="17" fill="var(--surface)" stroke="var(--accent)" strokeWidth="2.5" />
        <circle cy="-4" r="5" fill="var(--accent)" />
        <path d="M-9 9c1.5-6 4.5-7.5 9-7.5s7.5 1.5 9 7.5" fill="var(--accent)" />
      </g>
    </g>
  ),
  potomkowie: () => (
    <>
      <g {...step(0)}>
        <Card x={98} y={8} w={44} h={24} fill="var(--accent)" stroke="var(--accent)" line="var(--on-accent)" />
      </g>
      <path {...step(1.5)} d="M120 32v12M50 58v-8a6 6 0 0 1 6-6h128a6 6 0 0 1 6 6v8M120 44v14" fill="none" stroke="var(--line)" strokeWidth="1.8" />
      {[50, 120, 190].map((x, i) => (
        <g key={x} {...step(2 + i * 0.5)}>
          <Card x={x - 19} y={58} stroke={i === 1 ? "var(--female)" : "var(--male)"} />
        </g>
      ))}
      {[50, 120, 190].map((x) => (
        <path key={x} {...step(4.5)} d={`M${x} 78v11M${x - 17} 102v-8a5 5 0 0 1 5-5h24a5 5 0 0 1 5 5v8`} fill="none" stroke="var(--line)" strokeWidth="1.8" />
      ))}
      {[33, 67, 103, 137, 173, 207].map((x, i) => (
        <g key={x} {...step(5 + i * 0.4)}>
          <Card x={x - 14.5} y={102} w={29} stroke={i % 2 ? "var(--female)" : "var(--male)"} />
        </g>
      ))}
    </>
  ),
  rodzina: () => (
    <>
      <path d="M90 32v11M60 58v-9a6 6 0 0 1 6-6h48a6 6 0 0 1 6 6v9M120 78v11M90 104v-9a6 6 0 0 1 6-6h48a6 6 0 0 1 6 6v9" fill="none" stroke="var(--gal-0)" strokeWidth="2.2" />
      {(
        [
          [90, 12, 1], [30, 12, 0], [150, 12, 0], [210, 12, 0],
          [60, 58, 1], [120, 58, 1], [180, 58, 0],
          [30, 104, 0], [90, 104, 1], [150, 104, 1], [210, 104, 0],
        ] as const
      ).map(([x, y, member], i) =>
        member ? (
          <g key={i}>
            <Card x={x - 21} y={y} w={42} stroke="var(--line)" />
            <g {...step(2)}>
              <Card x={x - 21} y={y} w={42} fill="var(--gal-0)" stroke="var(--gal-0)" line="#2a1c05" />
            </g>
          </g>
        ) : (
          <g key={i} {...step(4, "krok-znika")}>
            <Card x={x - 21} y={y} w={42} stroke="var(--line)" />
          </g>
        ),
      )}
    </>
  ),
  ciekawostki: () => (
    <>
      <g {...step(0, "krok krok-wyskok")}>
        <BulbShape x={66} y={70} r={34} />
      </g>
      {[18, 56, 94].map((y, i) => (
        <g key={y} {...step(2 + i * 1.5)}>
          <rect x="116" y={y} width="98" height="28" rx="8" fill="var(--surface)" stroke="var(--border)" strokeWidth="1.5" />
          <path d={`M126 ${y + 10}h${[70, 54, 64][i]}`} stroke="var(--fg)" strokeWidth="3.5" strokeLinecap="round" />
          <path d={`M126 ${y + 19}h${[46, 72, 38][i]}`} stroke="var(--muted)" strokeWidth="3" strokeLinecap="round" opacity="0.6" />
        </g>
      ))}
    </>
  ),
};

export function TourPicture({ name, delay }: { name: TourKey; delay: number }) {
  return (
    <svg viewBox="0 0 240 140" className="h-auto w-full max-w-full p-1.5 sm:h-full sm:w-auto sm:p-0" aria-hidden="true" style={{ "--od": `${delay}ms` } as CSSProperties}>
      {PICTURES[name]()}
    </svg>
  );
}
