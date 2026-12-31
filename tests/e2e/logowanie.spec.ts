import { expect, test } from "@playwright/test";
import { EDITOR, login, openMainMenu, VIEWER } from "./helpers";

test("bez sesji strona główna przekierowuje na ekran hasła", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/logowanie$/);
  await expect(page.getByRole("heading", { name: "Skarbiec rodzinny" })).toBeVisible();
  await expect(page.getByLabel("Hasło")).toBeVisible();
  // Kontakt dla osób bez hasła: adres z env ADMIN_EMAIL (w e2e testowy).
  await expect(page.getByRole("link", { name: "prowadzacy@example.com" })).toHaveAttribute("href", "mailto:prowadzacy@example.com");
  // …ale w kodzie strony wysłanym przez serwer adresu nie ma (boty zbierające adresy).
  const html = await (await page.request.get("/logowanie")).text();
  expect(html).not.toContain("prowadzacy@");
  expect(html).not.toContain("mailto:");
  await expect(page).toHaveTitle("Skarbiec rodzinny");
});

test("nagłówki bezpieczeństwa i noindex", async ({ request }) => {
  const res = await request.get("/logowanie");
  const h = res.headers();
  expect(h["content-security-policy"]).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/);
  expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(h["x-frame-options"]).toBe("DENY");
  expect(h["x-content-type-options"]).toBe("nosniff");
  expect(h["referrer-policy"]).toBe("no-referrer");
  expect(h["x-robots-tag"]).toContain("noindex");
  expect(h["strict-transport-security"]).toContain("max-age=");
  const robots = await request.get("/robots.txt");
  expect(await robots.text()).toMatch(/Disallow: \//);
  // Ikony dostępne bez logowania (karta przeglądarki, ekran główny telefonu).
  expect((await request.get("/ikona.svg")).status()).toBe(200);
  expect((await request.get("/ikona-180.png")).status()).toBe(200);
});

test("złe hasło pokazuje komunikat po polsku", async ({ page }) => {
  await page.goto("/logowanie");
  await page.getByLabel("Hasło").fill("na pewno nie to hasło");
  await page.getByRole("button", { name: "Wejdź" }).click();
  await expect(page.locator("#password-error")).toHaveText("Nieprawidłowe hasło.");
  await expect(page).toHaveURL(/\/logowanie/);
});

test("hasło podglądu wpuszcza na listę osób i wylogowanie działa", async ({ page }) => {
  await login(page, VIEWER);
  await expect(page.getByText("podgląd", { exact: true })).toBeVisible();
  await openMainMenu(page);
  await expect(page.getByRole("link", { name: "Kim dla mnie jest?" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Administracja" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Wyloguj" }).click();
  await expect(page).toHaveURL(/\/logowanie$/);
  await page.goto("/osoby");
  await expect(page).toHaveURL(/\/logowanie\?dalej=%2Fosoby$/);
});

test("hasło edycji daje rolę „edycja”; panel administratora wymaga osobnego logowania", async ({ page }) => {
  await login(page, EDITOR);
  await expect(page.getByText("edycja", { exact: true })).toBeVisible();
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/logowanie\/admin$/);
});
