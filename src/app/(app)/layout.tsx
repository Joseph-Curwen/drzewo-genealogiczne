import Link from "next/link";
import { cookies } from "next/headers";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { BrandMark, BrandName } from "@/components/brand";
import { EditProvider } from "@/components/edit/edit-context";
import { EditToggle } from "@/components/edit/edit-toggle";
import { OfflineBar, OfflineToggle } from "@/components/offline/offline";
import { TourBar } from "@/components/tour/tour-bar";
import { TextSizeToggle } from "@/components/text-size-toggle";
import { ThemeToggle, type ThemeChoice } from "@/components/theme-toggle";
import { EDITOR_COOKIE, TOUR_URL } from "@/lib/app";
import { csrfToken, getSession, hasRole, ROLE_LABEL } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { adminEmail } from "@/lib/env";
import { reportsEnabled } from "@/lib/reports";
import { getSettings } from "@/lib/settings";
import { logoutAction } from "./actions";
import { MainNav } from "./nav-link";

export const dynamic = "force-dynamic";

/** „Wyloguj” jako sama ikona, gdy w pasku brakuje miejsca: telefon, a przy pełnym menu — edycja (1280–1679 px) i administrator (od 1280 px). */
const LOGOUT = {
  viewer: { button: "", icon: "sm:hidden", text: "max-sm:hidden" },
  editor: { button: "xl:max-[105rem]:px-0", icon: "sm:max-xl:hidden min-[105rem]:hidden", text: "max-sm:hidden xl:max-[105rem]:hidden" },
  admin: { button: "xl:px-0", icon: "sm:max-xl:hidden", text: "max-sm:hidden xl:hidden" },
} as const;

/** Wszystko poniżej wymaga ważnej sesji (sprawdzanej w bazie, nie tylko po ciasteczku). */
export default async function AppLayout({ children }: LayoutProps<"/">) {
  const session = await getSession();
  if (!session) redirect("/logowanie");
  const { sample_data: sample, read_only_mode: readOnly } = await getSettings(db(), ["sample_data", "read_only_mode"]);
  const store = await cookies();
  const themeCookie = store.get("motyw")?.value;
  let nameHint: string | null = null;
  try {
    nameHint = decodeURIComponent(store.get(EDITOR_COOKIE)?.value ?? "").slice(0, 40) || null;
  } catch {
    nameHint = null;
  }
  const largeText = store.get("litery")?.value === "duze";
  const theme: ThemeChoice = themeCookie === "jasny" || themeCookie === "ciemny" ? themeCookie : "system";

  return (
    <EditProvider role={session.role} editorName={session.editorName} readOnly={readOnly === true} reports={reportsEnabled()}>
      <meta name="csrf-token" content={csrfToken(session)} />
      <header className="bez-skali sticky top-0 z-40 border-b border-border bg-surface/95 backdrop-blur pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-2 gap-y-2 px-4 py-2.5 sm:gap-x-4 min-[87.5rem]:max-w-[92rem] min-[105rem]:max-w-[104rem]">
          <Link href="/" className="flex items-center gap-2.5 font-semibold tracking-tight">
            <BrandMark size={32} />
            <BrandName className="hidden sm:max-xl:inline min-[105rem]:inline" />
          </Link>
          <MainNav
            help={{ href: TOUR_URL, label: "Co tu można?" }}
            items={[
              { href: "/drzewo", label: "Drzewo", also: ["/wachlarz", "/potomkowie"] },
              { href: "/osoby", label: "Osoby", also: ["/rodzina"] },
              { href: "/galeria", label: "Galeria" },
              { href: "/dokumenty", label: "Dokumenty" },
              { href: "/ciekawostki", label: "Ciekawostki" },
              { href: "/kronika", label: "Kronika" },
              { href: "/mapa", label: "Mapa" },
              { href: "/os-czasu", label: "Oś czasu" },
              { href: "/pokrewienstwo", label: "Kim dla mnie jest?" },
              ...(hasRole(session, "editor") ? [{ href: "/historia", label: "Historia" }] : []),
              ...(session.role === "admin" ? [{ href: "/admin", label: "Administracja" }] : []),
            ]}
            // Telefon: przełącznik motywu jest w menu — w pasku zostaje miejsce na podpisany przycisk „Edytuj”.
            footer={
              <>
                <div className="sm:hidden">
                  <ThemeToggle initial={theme} variant="row" />
                </div>
                <TextSizeToggle initial={largeText} variant="row" />
                <OfflineToggle />
              </>
            }
          />
          <div className="ml-auto flex items-center gap-1.5 sm:gap-2 xl:max-[87.5rem]:gap-1.5">
            <Link
              href={TOUR_URL}
              aria-label="Co tu można?"
              title="Co tu można zobaczyć?"
              className="inline-flex h-10 min-w-10 items-center justify-center rounded-full border border-border text-sm font-semibold whitespace-nowrap text-accent transition-colors hover:bg-bg max-lg:hidden"
            >
              {/* Pełny napis tam, gdzie się mieści (administrator ma za długie menu), inaczej sam znak zapytania. */}
              <span className={session.role === "admin" ? "hidden px-4 max-xl:inline" : "hidden px-4 max-xl:inline min-[90rem]:inline"}>Co tu można?</span>
              <span aria-hidden="true" className={session.role === "admin" ? "text-base max-xl:hidden" : "text-base max-xl:hidden min-[90rem]:hidden"}>
                ?
              </span>
            </Link>
            <EditToggle nameHint={nameHint} contactEmail={adminEmail()} />
            <span className="max-sm:hidden">
              <ThemeToggle initial={theme} />
            </span>
            {/* Węziej niż 1024 px przełącznik liter jest w menu (jak motyw na telefonie). Administrator ma najdłuższe menu:
                przy 1280–1399 px „Aa” już się nie mieści (zostaje powiększenie przeglądarki). */}
            <span className={session.role === "admin" ? "max-lg:hidden xl:max-[87.5rem]:hidden" : "max-lg:hidden"}>
              <TextSizeToggle initial={largeText} />
            </span>
            {/* Na telefonie brak miejsca — poziom dostępu tylko dla czytników ekranu. Administrator ma najdłuższe menu, więc
                także przy 1280–1679 px (rolę i tak widać po pozycji „Administracja”), edycja przy 1280–1399 px („Historia” w menu). */}
            <span className={session.role === "admin" ? "sr-only sm:max-xl:not-sr-only min-[105rem]:not-sr-only" : session.role === "editor" ? "sr-only sm:max-xl:not-sr-only min-[87.5rem]:not-sr-only" : "sr-only sm:not-sr-only"}>
              <span className="inline-flex h-8 items-center rounded-full bg-accent-soft px-3 text-xs font-medium" title="Twój poziom dostępu">
                {ROLE_LABEL[session.role]}
              </span>
            </span>
            <form action={logoutAction}>
              <button
                type="submit"
                aria-label="Wyloguj"
                title="Wyloguj"
                className={`inline-flex h-10 min-w-10 items-center justify-center rounded-full border border-border px-4 text-sm font-medium transition-colors hover:bg-bg max-sm:px-0 ${LOGOUT[session.role].button}`}
              >
                {/* Telefon: sama ikona — pasek górny w jednym wierszu zostawia więcej miejsca na drzewo i kartę osoby.
                    To samo tam, gdzie w pasku jest całe menu i przycisk „Aa” (`LOGOUT`). */}
                <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true" className={LOGOUT[session.role].icon}>
                  <path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 16l-4-4 4-4M6 12h10" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <span className={LOGOUT[session.role].text}>Wyloguj</span>
              </button>
            </form>
          </div>
        </div>
      </header>
      {sample || readOnly ? (
        <div className="border-b border-border bg-accent-soft text-sm">
          <p className="mx-auto max-w-5xl px-4 py-1.5 text-[13px] sm:py-2 sm:text-sm">
            {typeof sample === "string"
              ? sample
              : sample
                ? (
                  <>
                    Dane przykładowe — fikcyjna rodzina
                    <span className="hidden sm:inline"> Żółkiewskich i Łęckich (do czasu wczytania prawdziwych danych)</span>.
                  </>
                )
                : null}
            {sample && readOnly ? " " : null}
            {readOnly ? "Strona jest w trybie tylko do odczytu." : null}
          </p>
        </div>
      ) : null}
      <OfflineBar />
      <Suspense>
        <TourBar />
      </Suspense>
      {children}
    </EditProvider>
  );
}
