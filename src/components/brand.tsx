import { APP_NAME } from "@/lib/app";

/** Znak aplikacji: drzewo z pięcioma węzłami na bursztynowym tle (ten sam rysunek co public/ikona.svg). */
export function BrandMark({ size = 40 }: { size?: number }) {
  return (
    <span
      aria-hidden="true"
      className="grid shrink-0 place-items-center rounded-[24%] bg-[linear-gradient(135deg,var(--logo-a),var(--logo-b))] text-white shadow-[var(--shadow-soft)]"
      style={{ width: size, height: size }}
    >
      <svg viewBox="0 0 64 64" width={size} height={size}>
        <g fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M32 54V20" />
          <path d="M32 41C32 33 22 33 18.5 26" />
          <path d="M32 41C32 33 42 33 45.5 26" />
          <path d="M32 49C27 45 20 46 15.5 42.5" />
          <path d="M32 49C37 45 44 46 48.5 42.5" />
          <path d="M24 54.5H40" strokeWidth="2.6" opacity=".75" />
        </g>
        <g fill="currentColor">
          <circle cx="32" cy="14.5" r="6" />
          <circle cx="16.5" cy="22" r="5.2" />
          <circle cx="47.5" cy="22" r="5.2" />
          <circle cx="12.5" cy="40.5" r="3.9" />
          <circle cx="51.5" cy="40.5" r="3.9" />
        </g>
      </svg>
    </span>
  );
}

export function BrandName({ className }: { className?: string }) {
  return <span className={className}>{APP_NAME}</span>;
}
