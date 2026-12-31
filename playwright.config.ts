import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.E2E_PORT ?? 3100);
const baseURL = `http://127.0.0.1:${port}`;
// W środowisku z gotową przeglądarką można wskazać binarkę (np. /opt/pw-browsers/chromium).
const executablePath = process.env.PW_CHROMIUM_PATH;
// Magazyn plików w testach: atrapa Supabase Storage (tests/support/fake-supabase-storage.mjs) — serwer idzie tą samą
// drogą co na produkcji (supabase-js, podpisane adresy, Range). Pliki atrapy leżą w katalogu, który wypełnia global-setup.
// Druga równoległa paczka testów: inny E2E_PORT (i E2E_DATABASE_URL) → własne porty atrap i katalog plików.
const slot = port - 3100;
const storagePort = 54400 + slot * 10;
const resendPort = 54401 + slot * 10;
process.env.E2E_RESEND_URL = `http://127.0.0.1:${resendPort}`;
export const E2E_STORAGE_DIR = path.resolve(slot ? `.data/pliki-e2e-${slot}` : ".data/pliki-e2e");
process.env.E2E_STORAGE_DIR = E2E_STORAGE_DIR;

export default defineConfig({
  testDir: "./tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL,
    locale: "pl-PL",
    timezoneId: "Europe/Warsaw",
    trace: "off",
    // Wskazana binarka działa jako root w kontenerze testowym, stąd --no-sandbox tylko w tym trybie.
    ...(executablePath ? { launchOptions: { executablePath, args: ["--no-sandbox"] } } : {}),
  },
  projects: [
    { name: "telefon", use: { ...devices["Pixel 7"], browserName: "chromium", viewport: { width: 390, height: 844 } } },
    { name: "komputer", use: { ...devices["Desktop Chrome"], browserName: "chromium", viewport: { width: 1440, height: 900 } } },
  ],
  webServer: [
    {
      command: "node tests/support/fake-supabase-storage.mjs",
      url: `http://127.0.0.1:${storagePort}/health`,
      reuseExistingServer: !process.env.CI,
      env: { FAKE_STORAGE_PORT: String(storagePort), FAKE_STORAGE_DIR: E2E_STORAGE_DIR },
    },
    {
      // Atrapa API Resend (kopia zapasowa e-mailem, E7).
      command: "node tests/support/fake-resend.mjs",
      url: `http://127.0.0.1:${resendPort}/health`,
      reuseExistingServer: !process.env.CI,
      env: { FAKE_RESEND_PORT: String(resendPort) },
    },
    {
      command: `pnpm exec next start -p ${port}`,
      url: baseURL + "/logowanie",
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env: {
        DATABASE_URL: process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL ?? "",
        NODE_ENV: "production",
        E2E_INSECURE_COOKIE: "1",
        // Konfiguracja administratora w testach (wartości testowe, nie produkcyjne).
        ADMIN_SETUP_CODE: "kod-konfiguracji-e2e-0123456789",
        APP_ENCRYPTION_KEY: "klucz-szyfrowania-e2e-0123456789abcdef",
        SUPABASE_URL: `http://127.0.0.1:${storagePort}`,
        SUPABASE_SERVICE_ROLE_KEY: "klucz-testowy-atrapy",
        ADMIN_EMAIL: "prowadzacy@example.com",
        RESEND_API_KEY: "re_klucz_testowy_atrapy",
        RESEND_API_URL: `http://127.0.0.1:${resendPort}`,
      },
    },
  ],
});
