/** Żarówka — znak ciekawostki (karta na drzewie, okienko „Ciekawostka na dziś”, „Co tu można?”). */
export function Bulb({ size = 18, filled = false }: { size?: number; filled?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 18h6M10 21h4" />
      <path d="M8.5 14.5A6 6 0 1 1 15.5 14.5c-.6.5-1 1.2-1 2v.5h-5v-.5c0-.8-.4-1.5-1-2Z" fill={filled ? "currentColor" : "none"} />
    </svg>
  );
}
