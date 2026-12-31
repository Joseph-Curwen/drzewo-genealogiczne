"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";

/** `also` — inne adresy tej samej pozycji (np. wachlarz to drugi widok drzewa). */
export type NavItem = { href: string; label: string; also?: string[] };

const isActive = (pathname: string, { href, also = [] }: Pick<NavItem, "href" | "also">) => [href, ...also].some((h) => pathname === h || pathname.startsWith(h + "/"));

function NavLink({ href, also, padding, children }: { href: string; also?: string[]; padding: string; children: ReactNode }) {
  const pathname = usePathname();
  const active = isActive(pathname, { href, also });
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`inline-flex h-9 items-center rounded-full font-medium whitespace-nowrap transition-colors ${padding} ${
        active ? "bg-accent text-on-accent" : "text-fg hover:bg-bg"
      }`}
    >
      {children}
    </Link>
  );
}

/**
 * Menu główne: na dużym ekranie wszystkie pozycje w pasku, na mniejszym (telefon, tablet) przycisk z nazwą bieżącej
 * strony, który rozwija listę (specyfikacja 11: „na telefonie menu w arkuszu”).
 */
export function MainNav({ items, help, footer }: { items: NavItem[]; /** Samouczek — pierwszy na rozwijanej liście (na szerokim ekranie jest osobnym przyciskiem). */ help: NavItem; footer?: ReactNode }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [seenPath, setSeenPath] = useState(pathname);
  const box = useRef<HTMLDivElement>(null);
  if (seenPath !== pathname) {
    setSeenPath(pathname);
    setOpen(false);
  }
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);
  const current = [help, ...items].find((i) => isActive(pathname, i));
  // Dużo pozycji — ciaśniej, żeby pasek został w jednym wierszu od 1280 px.
  const tight = items.length > 8;
  const padding = items.length > 10 ? "px-1.5 min-[87.5rem]:px-2" : tight ? "px-2" : "px-3";

  return (
    <nav aria-label="Główne" className="text-sm">
      <ul className={`hidden items-center xl:flex ${tight ? "gap-0.5" : "gap-1"}`}>
        {items.map((i) => (
          <li key={i.href}>
            <NavLink href={i.href} also={i.also} padding={padding}>{i.label}</NavLink>
          </li>
        ))}
      </ul>
      <div ref={box} className="relative xl:hidden">
        <button
          type="button"
          aria-expanded={open}
          aria-controls="menu-glowne"
          onClick={() => setOpen((v) => !v)}
          className="inline-flex h-10 items-center gap-2 rounded-full border border-border px-3.5 font-medium hover:bg-bg"
        >
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M4 7h16M4 12h16M4 17h16" />
          </svg>
          <span className="truncate max-[440px]:max-w-[6.5rem]">{current?.label ?? "Menu"}</span>
          <span className="sr-only"> — menu</span>
        </button>
        {open ? (
          <ul
            id="menu-glowne"
            className="anim-wejscie absolute top-12 left-0 z-40 w-64 rounded-[var(--radius-card)] border border-border bg-surface p-1.5 shadow-[var(--shadow-card)]"
          >
            {[help, ...items].map((i) => {
              const active = isActive(pathname, i);
              return (
                <li key={i.href} className={i === help ? "mb-1.5 border-b border-border pb-1.5" : undefined}>
                  <Link
                    href={i.href}
                    aria-current={active ? "page" : undefined}
                    onClick={() => setOpen(false)}
                    className={`flex min-h-11 items-center rounded-[10px] px-3 font-medium ${active ? "bg-accent text-on-accent" : i === help ? "text-accent hover:bg-bg" : "hover:bg-bg"}`}
                  >
                    {i.label}
                  </Link>
                </li>
              );
            })}
            {footer ? <li className="mt-1.5 border-t border-border pt-1.5 lg:hidden">{footer}</li> : null}
          </ul>
        ) : null}
      </div>
    </nav>
  );
}
