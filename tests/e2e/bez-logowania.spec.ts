import { expect, test } from "@playwright/test";
import { sampleId } from "../../src/lib/seed";
import { adminSession, e2eSql, login, VIEWER } from "./helpers";

/*
  Audyt E8 (W1): dane nie mogą być w odpowiedzi — także w treści przekierowania i w odpowiedziach dla nawigacji Next.js (RSC),
  w których klient twierdzi, że layout już ma. Sprawdzamy TREŚĆ, nie kod odpowiedzi.
*/
const PAGES = ["/drzewo", "/osoby", "/galeria", "/dokumenty", "/ciekawostki", "/ciekawostki/liczby", "/ciekawostki/nowosci", "/kronika", "/kronika/R1", "/mapa", "/os-czasu", "/os-czasu?widok=rocznice", `/rodzina/${sampleId("u01")}`, "/wachlarz", "/potomkowie", "/pokrewienstwo", "/historia", "/co-tu-mozna", "/co-tu-mozna/potomkowie"];
const ADMIN = ["/admin", "/admin/dziennik", "/admin/import"];
const SECRET = /kiewsk|Łęck|givenNames|prowadzacy@example\.com|203\.0\.113\.77|Dla osób, które uzupełniają/;
/** Treść panelu administratora (sam tytuł karty przeglądarki, np. „Dziennik logowań”, jest jawny). */
const ADMIN_ONLY = /203\.0\.113\.77|Dla osób, które uzupełniają/;

function variants(path: string, cookie: string | null): Record<string, string>[] {
  const segments = path.slice(1).split("/");
  const leaf = ["zz", { children: ["__PAGE__", {}] }];
  const inner = segments[0] === "admin" ? ["admin", { children: segments.length > 1 ? leaf : ['__PAGE__?{"a":"b"}', {}, null, "refetch"] }] : leaf;
  const tree = encodeURIComponent(JSON.stringify(["", { children: ["(app)", { children: inner }] }]));
  const base: Record<string, string> = cookie ? { cookie: `drzewo_sesja=${cookie}` } : {};
  return [
    base,
    { ...base, purpose: "prefetch" },
    { ...base, "next-router-prefetch": "1", rsc: "1" },
    { ...base, rsc: "1" },
    { ...base, rsc: "1", "next-router-state-tree": tree },
    { ...base, rsc: "1", "next-router-state-tree": tree, purpose: "prefetch" },
  ];
}

async function body(url: string, headers: Record<string, string>): Promise<string> {
  let res = await fetch(url, { headers, redirect: "manual" });
  const to = res.headers.get("location");
  if (to?.includes("_rsc=")) res = await fetch(new URL(to, url), { headers, redirect: "manual" });
  return res.text();
}

test("bez ważnej sesji żadna strona nie wysyła danych", async ({ page, baseURL, context }) => {
  const sql = e2eSql();
  await sql`insert into login_attempts (ip, success, reason) values ('203.0.113.77', true, 'test')`;
  await sql`insert into stories (id, number, kind, title, body) values ('00000000-0000-4000-8000-0000000000e8', 'R1', 'rozdzial', 'Kronika Żółkiewskich', 'Tekst.') on conflict do nothing`;
  await login(page, VIEWER);
  const viewer = (await context.cookies()).find((c) => c.name === "drzewo_sesja")!.value;
  // Kontrola testu: z ważną sesją dane są.
  for (const path of ["/drzewo", "/kronika", "/kronika/R1"]) expect(await body(baseURL + path, { cookie: `drzewo_sesja=${viewer}` }), path).toMatch(SECRET);
  for (const path of ADMIN) for (const h of variants(path, viewer)) expect(await body(baseURL + path, h), `podgląd → ${path} ${Object.keys(h)}`).not.toMatch(ADMIN_ONLY);

  await sql`update sessions set revoked_at = now() where role = 'viewer'`;
  for (const cookie of [null, "x", "x".repeat(43), viewer]) {
    for (const path of [...PAGES, ...ADMIN]) for (const h of variants(path, cookie)) expect(await body(baseURL + path, h), `${cookie} → ${path} ${Object.keys(h)}`).not.toMatch(SECRET);
  }
  await sql`delete from stories where id = '00000000-0000-4000-8000-0000000000e8'`;
  await sql.end();
});

test("administrator nadal widzi panel", async ({ page, context, baseURL }) => {
  await adminSession(context, baseURL!);
  await page.goto("/admin/dziennik");
  await expect(page.getByRole("heading", { name: "Dziennik logowań" })).toBeVisible();
  await expect(page.getByText("203.0.113.77").first()).toBeVisible();
});
