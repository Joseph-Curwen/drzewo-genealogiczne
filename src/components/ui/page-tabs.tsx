import Link from "next/link";

export type PageTab = { href: string; label: string; current: boolean };

/** Zakładki między stronami tego samego działu (np. Ciekawostki ↔ Rodzina w liczbach). */
export function PageTabs({ label, tabs, className = "" }: { label: string; tabs: PageTab[]; className?: string }) {
  return (
    <nav aria-label={label} className={`flex w-fit max-w-full gap-1 overflow-x-auto rounded-full border border-border bg-surface p-1 text-[13px] font-medium ${className}`}>
      {tabs.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          aria-current={t.current ? "page" : undefined}
          className={`inline-flex min-h-8 shrink-0 items-center rounded-full px-3 whitespace-nowrap pointer-coarse:min-h-10 ${t.current ? "bg-accent text-on-accent" : "hover:bg-bg"}`}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
