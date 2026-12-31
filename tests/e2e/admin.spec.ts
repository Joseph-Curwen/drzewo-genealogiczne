import { expect, test } from "@playwright/test";
import { hashPassword } from "../../src/lib/auth/password";
import { currentTotp } from "../../src/lib/auth/totp";
import { ADMIN_SETUP_CODE, EDITOR, e2eSql, login } from "./helpers";

const ADMIN_PW = "zielony parasol nad starym młynem";
const EDITOR_SHORT = "abc";

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  const sql = e2eSql();
  await sql`delete from credentials where role = 'admin'`;
  await sql`delete from login_attempts`;
  await sql.end();
});

test.afterAll(async () => {
  // Przywrócenie hasła edycji używanego przez inne testy.
  const sql = e2eSql();
  const hash = await hashPassword(EDITOR);
  await sql`update credentials set password_hash = ${hash} where role = 'editor'`;
  await sql.end();
});

test("pierwsza konfiguracja administratora, zmiana haseł i logowanie z 2FA", async ({ page }) => {
  // 1. Konfiguracja: kod z Vercel + hasło → kod QR → 6 cyfr z aplikacji.
  await page.goto("/logowanie/admin");
  await expect(page.getByRole("heading", { name: "Konfiguracja administratora" })).toBeVisible();
  await page.getByLabel("Kod konfiguracji").fill("zły kod konfiguracji");
  await page.getByLabel("Nowe hasło administratora").fill(ADMIN_PW);
  await page.getByLabel("Powtórz hasło").fill(ADMIN_PW);
  await page.getByRole("button", { name: "Dalej" }).click();
  await expect(page.locator("form").getByRole("alert")).toHaveText("Nieprawidłowy kod konfiguracji.");

  await page.getByLabel("Kod konfiguracji").fill(ADMIN_SETUP_CODE);
  await page.getByLabel("Nowe hasło administratora").fill(ADMIN_PW);
  await page.getByLabel("Powtórz hasło").fill(ADMIN_PW);
  await page.getByRole("button", { name: "Dalej" }).click();
  await expect(page.getByAltText("Kod QR do aplikacji uwierzytelniającej")).toBeVisible();
  const secret = (await page.getByTestId("totp-secret").textContent())!.replace(/\s+/g, "");
  expect(secret).toMatch(/^[A-Z2-7]{32}$/);

  await page.getByLabel("Kod z aplikacji (6 cyfr)").fill("000000");
  await page.getByRole("button", { name: "Potwierdź i zaloguj" }).click();
  await expect(page.locator("form").getByRole("alert")).toContainText("Kod z aplikacji się nie zgadza");
  await page.getByLabel("Kod z aplikacji (6 cyfr)").fill(currentTotp(secret));
  await page.getByRole("button", { name: "Potwierdź i zaloguj" }).click();
  await expect(page).toHaveURL(/\/admin\?skonfigurowano=1$/);
  await expect(page.getByText("Weryfikacja dwuetapowa włączona")).toBeVisible();
  await expect(page.getByText("administrator", { exact: true })).toBeVisible();

  // Przykładowe zdjęcia i dokumenty (E4) — przez atrapę Supabase Storage, tą samą drogą co na produkcji.
  await page.getByRole("button", { name: "Wczytaj przykładowe zdjęcia i dokumenty" }).click();
  await expect(page.getByText("Wczytano przykładowe pliki: 6")).toBeVisible({ timeout: 30_000 });

  // 2. Hasło podglądu: krótsze niż 8 znaków odrzucone (bez zapisu).
  const viewer = page.locator("form", { has: page.getByRole("heading", { name: "Podgląd" }) });
  await viewer.getByLabel("Nowe hasło", { exact: true }).fill("krótkie");
  await viewer.getByLabel("Powtórz nowe hasło").fill("krótkie");
  await viewer.getByRole("button", { name: "Zmień hasło" }).click();
  await expect(viewer.getByRole("alert")).toHaveText("Hasło musi mieć co najmniej 8 znaków.");

  // Hasło edycji: bez wymagań — krótkie przyjęte; stare hasło edycji przestaje działać.
  const editor = page.locator("form", { has: page.getByRole("heading", { name: "Edycja" }) });
  await editor.getByLabel("Nowe hasło", { exact: true }).fill(EDITOR_SHORT);
  await editor.getByLabel("Powtórz nowe hasło").fill(EDITOR_SHORT);
  await editor.getByRole("button", { name: "Zmień hasło" }).click();
  await expect(editor.getByRole("status")).toContainText("Hasło „edycja” zmienione");

  const other = await page.context().browser()!.newContext();
  const p2 = await other.newPage();
  await p2.goto(page.url().replace(/\/admin.*$/, "/logowanie"));
  await p2.getByLabel("Hasło").fill(EDITOR);
  await p2.getByRole("button", { name: "Wejdź" }).click();
  await expect(p2.locator("#password-error")).toHaveText("Nieprawidłowe hasło.");
  await login(p2, EDITOR_SHORT);
  await other.close();

  // 3. Wylogowanie i ponowne logowanie: hasło + kod (ten sam kod drugi raz nie zadziała → bierzemy kod z następnego okna).
  await page.getByRole("button", { name: "Wyloguj" }).click();
  await expect(page).toHaveURL(/\/logowanie$/); // wylogowanie zakończone, zanim przejdziemy dalej
  await page.goto("/logowanie/admin");
  await expect(page.getByRole("heading", { name: "Administrator" })).toBeVisible();
  await page.getByLabel("Hasło administratora").fill(ADMIN_PW);
  await page.getByLabel("Kod z aplikacji (6 cyfr)").fill(currentTotp(secret, Date.now() + 30_000));
  await page.getByRole("button", { name: "Zaloguj" }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole("heading", { name: "Administracja" })).toBeVisible();
});
