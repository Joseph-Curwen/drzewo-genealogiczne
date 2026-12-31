import type { Metadata } from "next";
import { CalendarView } from "@/components/calendar/calendar-view";
import { StoriesTimeline } from "@/components/stories/stories-timeline";
import { FamilyTimeline } from "@/components/timeline/family-timeline";
import { PageTabs } from "@/components/ui/page-tabs";
import { requirePage } from "@/lib/auth/session";
import { anniversaries } from "@/lib/calendar";
import { db } from "@/lib/db";
import { loadLinks } from "@/lib/links/queries";
import { countStories, loadStories } from "@/lib/stories/queries";
import { loadTree } from "@/lib/tree/queries";

export const metadata: Metadata = { title: "Oś czasu" };

/** Dzień według czasu polskiego — „dziś” w kalendarzu rocznic jest dla wszystkich ten sam. */
function warsawToday() {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Warsaw", year: "numeric", month: "numeric", day: "numeric" }).formatToParts(new Date()).map((p) => [p.type, p.value]));
  return { year: Number(parts.year), month: Number(parts.month), day: Number(parts.day) };
}

/**
 * „Oś czasu rodziny”: opowieści z badań (gdy jakieś są), paski życia osób wg pokoleń (specyfikacja 9.2)
 * i kalendarz rocznic (`?widok=rocznice`).
 */
export default async function TimelinePage({ searchParams }: { searchParams: Promise<{ widok?: string | string[] }> }) {
  await requirePage("viewer");
  const count = await countStories(db(), "opowiesc");
  const view = (await searchParams).widok;
  const calendar = view === "rocznice";
  const bars = !calendar && (count === 0 || view === "paski");
  const tabs = (
    <PageTabs
      label="Widok osi czasu"
      tabs={[
        ...(count ? [{ href: "/os-czasu", label: "Opowieści", current: !bars && !calendar }] : []),
        { href: count ? "/os-czasu?widok=paski" : "/os-czasu", label: "Paski życia", current: bars },
        { href: "/os-czasu?widok=rocznice", label: "Rocznice", current: calendar },
      ]}
    />
  );

  if (calendar) {
    return (
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-4 sm:py-6">
        <CalendarView items={anniversaries(await loadTree(db()))} today={warsawToday()} tabs={tabs} />
      </main>
    );
  }

  const stories = bars ? [] : await loadStories(db(), "opowiesc");
  const links = await loadLinks(db(), stories.flatMap((s) => [s.body, s.source]));

  return bars ? (
    <main className="relative min-h-[480px] flex-1" aria-label="Oś czasu rodziny">
      <FamilyTimeline tree={await loadTree(db())} tabs={tabs} />
    </main>
  ) : (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-4 sm:py-6">
      <StoriesTimeline items={stories} links={links} tabs={tabs} />
    </main>
  );
}
