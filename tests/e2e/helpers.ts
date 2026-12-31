import { createHash, randomBytes } from "node:crypto";
import { expect, type BrowserContext, type Page } from "@playwright/test";
import postgres from "postgres";
import { hashPassword } from "../../src/lib/auth/password";
import { createDb } from "../../src/lib/db";
import { resetStatement, seedStatements } from "../../src/lib/seed";
import { loadSampleMedia } from "../../src/lib/seed/media";
import { localStorageDriver } from "../../src/lib/storage";

// Hasła ustawiane przed testami skryptem set-password (patrz .github/workflows/ci.yml i README).
export const VIEWER = process.env.E2E_VIEWER_PASSWORD ?? "haslo testowe podglad 2026";
export const EDITOR = process.env.E2E_EDITOR_PASSWORD ?? "haslo testowe edycja 2026";
export const ADMIN_SETUP_CODE = "kod-konfiguracji-e2e-0123456789";
export const APP_ENCRYPTION_KEY = "klucz-szyfrowania-e2e-0123456789abcdef";

/**
 * Logowanie. Samouczek edycji (otwiera się sam przy pierwszym wejściu w edycję) jest domyślnie oznaczany jako widziany,
 * żeby nie zasłaniał płótna w testach — sprawdza go osobny test (`{ tutorial: true }`).
 */
export async function login(page: Page, password: string, opts: { tutorial?: boolean; hint?: boolean; trivia?: boolean; tour?: boolean } = {}) {
  // Samouczek „Co tu można zobaczyć?” (pierwsza wizyta) — domyślnie widziany; sprawdza go samouczek.spec (`{ tour: true }`).
  if (!opts.tour) await skipTour(page.context());
  // Okienko z ciekawostką — domyślnie wyłączone, żeby nie zasłaniało kart na płótnie.
  if (!opts.trivia) {
    await page.addInitScript(() => {
      try {
        localStorage.setItem("drzewo:ciekawostki", "wyl");
      } catch {
        /* about:blank */
      }
    });
  }
  // Podpowiedź „jak poruszać się po drzewie” (pierwsza wizyta na urządzeniu) — domyślnie oznaczona jako widziana.
  if (!opts.hint) {
    await page.addInitScript(() => {
      try {
        localStorage.setItem("drzewo:podpowiedz-drzewa", "1");
      } catch {
        /* about:blank */
      }
    });
  }
  if (!opts.tutorial) {
    await page.addInitScript(() => {
      try {
        localStorage.setItem("drzewo:samouczek-edycji", "1");
      } catch {
        /* about:blank */
      }
    });
  }
  await page.goto("/logowanie");
  await page.getByLabel("Hasło").fill(password);
  await page.getByRole("button", { name: "Wejdź" }).click();
  await expect(page).toHaveURL(opts.tour ? /\/co-tu-mozna$/ : /\/drzewo$/);
}

const skipTour = (context: BrowserContext) => context.addCookies([{ name: "samouczek", value: "1", domain: "127.0.0.1", path: "/" }]);

export function e2eSql() {
  const url = process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!url) throw new Error("Brak E2E_DATABASE_URL");
  return postgres(url, { prepare: false, max: 1, onnotice: () => {} });
}

/** Menu główne: na telefonie (i do 1280 px) pozycje są w rozwijanej liście — otwiera ją, jeśli trzeba. */
export async function openMainMenu(page: Page) {
  const button = page.getByRole("navigation", { name: "Główne" }).getByRole("button", { name: /menu$/ });
  if (await button.isVisible()) {
    if ((await button.getAttribute("aria-expanded")) !== "true") await button.click();
    await expect(page.locator("#menu-glowne")).toBeVisible();
  }
}

/** Sesja administratora wstawiona wprost do bazy (logowanie hasłem + 2FA sprawdza admin.spec). */
export async function adminSession(context: BrowserContext, baseURL: string) {
  const sql = e2eSql();
  const hash = await hashPassword(`admin e2e ${randomBytes(6).toString("hex")}`);
  await sql`insert into credentials (role, password_hash) values ('admin', ${hash}) on conflict (role) do nothing`;
  const [cred] = await sql<{ v: number }[]>`select session_version as v from credentials where role = 'admin'`;
  const token = randomBytes(32).toString("base64url");
  const id = createHash("sha256").update(token).digest("hex");
  await sql`insert into sessions (id, role, session_version, expires_at) values (${id}, 'admin', ${cred!.v}, now() + interval '1 hour')`;
  await sql.end();
  await skipTour(context);
  await context.addCookies([{ name: "drzewo_sesja", value: token, url: baseURL, httpOnly: true, sameSite: "Lax" }]);
}

/** Dane przykładowe i pliki od nowa (także bez opowieści, fragmentów i historii zmian). */
export async function resetWithMedia() {
  const url = process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL!;
  const { db, sql } = createDb(url);
  await sql.begin(async (tx) => {
    await tx.unsafe(resetStatement());
    for (const s of seedStatements()) await tx.unsafe(s);
  });
  await loadSampleMedia(db, localStorageDriver(process.env.E2E_STORAGE_DIR!));
  await sql.end();
}
