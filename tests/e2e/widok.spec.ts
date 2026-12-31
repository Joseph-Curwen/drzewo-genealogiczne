import { expect, test, type Page } from "@playwright/test";
import { sampleId } from "../../src/lib/seed";
import { adminSession, e2eSql, login, VIEWER } from "./helpers";

/* Widok drzewa: „Zacznij ode mnie”, „Tylko ta gałąź”, jedno nazwisko, osoba na środku wybrana przez administratora. */

const card = (page: Page, name: string) => page.locator(`[data-testid="karta"][aria-label^="${name}"]`);
const cardsInDrawing = async (page: Page) => {
  await page.getByRole("button", { name: "Całe drzewo" }).click();
  await page.waitForTimeout(500);
  return page.getByTestId("karta").count();
};
/** Karta stoi blisko środka płótna w poziomie (para: środek między kartami). */
async function centered(page: Page, ...names: string[]) {
  const boxes = await Promise.all(names.map(async (n) => (await card(page, n).boundingBox())!));
  const left = Math.min(...boxes.map((b) => b.x));
  const right = Math.max(...boxes.map((b) => b.x + b.width));
  const w = page.viewportSize()!.width;
  expect(Math.abs((left + right) / 2 - w / 2)).toBeLessThan(12);
  expect(left).toBeGreaterThanOrEqual(0);
  expect(right).toBeLessThanOrEqual(w);
}

test.afterEach(async () => {
  const sql = e2eSql();
  await sql`delete from settings where key = 'start_person_id'`;
  await sql.end();
});

test("„Zacznij ode mnie”: wybór w oknie Widok, drzewo i wachlarz zaczynają się od tej osoby także po odświeżeniu", async ({ page }) => {
  await login(page, VIEWER);
  await page.getByTestId("otworz-widok").click();
  const dialog = page.getByRole("dialog", { name: "Widok drzewa" });
  await dialog.getByLabel("Znajdź siebie").fill("stanislaw lecki");
  await dialog.getByRole("option").first().click();
  await expect(dialog.getByTestId("widok-start")).toContainText("Stanisław");
  await dialog.getByRole("button", { name: "Pokaż mnie na drzewie" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(card(page, "Stanisław Łęcki")).toBeVisible();

  await page.goto("/drzewo");
  await expect(card(page, "Stanisław Łęcki")).toBeVisible();
  await expect(card(page, "Bronisława Łęcka")).toBeVisible();
  await centered(page, "Stanisław Łęcki", "Bronisława Łęcka");
  await expect(page).toHaveURL(/\/drzewo$/); // karta osoby się nie otwiera

  await page.getByTestId("przelacznik-widoku").getByRole("link", { name: "Wachlarz" }).click();
  await expect(page.locator("main")).toContainText("Stanisław");

  // Tylko moja gałąź, a potem znów wszyscy.
  await page.goto("/drzewo");
  await page.getByTestId("otworz-widok").click();
  await page.getByRole("button", { name: "Tylko moja gałąź" }).click();
  await expect(page.getByTestId("pasek-widoku")).toContainText("Tylko gałąź: Stanisław");
  expect(await cardsInDrawing(page)).toBeLessThan(37);
  await expect(card(page, "Leokadia Żółkiewska")).toHaveCount(0);
  await page.getByTestId("pasek-widoku").click();
  await expect(page.getByTestId("pasek-widoku")).toHaveCount(0);
  expect(await cardsInDrawing(page)).toBe(37);
});

test("„Tylko ta gałąź” w karcie osoby; szukanie i link do osoby spoza gałęzi przywracają całe drzewo", async ({ page }) => {
  await login(page, VIEWER);
  await page.goto(`/drzewo?osoba=${sampleId("p10")}`);
  const sheet = page.getByTestId("karta-osoby");
  await sheet.getByRole("button", { name: "Tylko ta gałąź" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByTestId("pasek-widoku")).toBeVisible();
  await expect(card(page, "Stanisław Łęcki")).toBeVisible();

  // Zapamiętane na urządzeniu.
  await page.goto("/drzewo");
  await expect(page.getByTestId("pasek-widoku")).toContainText("Stanisław");
  await expect(card(page, "Stanisław Łęcki")).toBeVisible();

  await page.getByRole("button", { name: "Szukaj osoby" }).click();
  await page.getByRole("combobox", { name: "Szukaj osoby" }).fill("leokadia");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("pasek-widoku")).toHaveCount(0);
  await expect(card(page, "Leokadia Żółkiewska")).toBeVisible();

  await page.evaluate((id) => localStorage.setItem("drzewo:pokaz-tylko", JSON.stringify({ kind: "galaz", personId: id })), sampleId("p10"));
  await page.goto(`/drzewo?osoba=${sampleId("p17")}`);
  await expect(card(page, "Leokadia Żółkiewska")).toBeVisible();
  await expect(page.getByTestId("pasek-widoku")).toHaveCount(0);
});

test("jedno nazwisko: forma męska i żeńska razem, reszta znika z drzewa", async ({ page }) => {
  await login(page, VIEWER);
  await page.getByTestId("otworz-widok").click();
  const dialog = page.getByRole("dialog", { name: "Widok drzewa" });
  await dialog.evaluate((node) => Promise.all(node.getAnimations().map((a) => a.finished)));
  const box = (await dialog.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize()!.height + 1);
  await dialog.getByLabel("Szukaj nazwiska").fill("zolk");
  await dialog.getByRole("button", { name: /Żółkiewski \/ Żółkiewska/ }).click();
  await expect(page.getByTestId("pasek-widoku")).toContainText("Tylko nazwisko: Żółkiewski / Żółkiewska");
  expect(await cardsInDrawing(page)).toBeLessThan(25);
  await expect(card(page, "Antoni Józef Żółkiewski").or(card(page, "Antoni Żółkiewski"))).toHaveCount(1);
  await expect(card(page, "Tadeusz Wróbel")).toHaveCount(0);
});

test("administrator wybiera osobę na środku drzewa; „Zacznij ode mnie” ma pierwszeństwo", async ({ page, context, baseURL }) => {
  await adminSession(context, baseURL!);
  await page.goto("/admin");
  const form = page.getByTestId("srodek-drzewa");
  await form.getByLabel("Osoba na środku").fill("stanislaw lecki");
  await form.getByRole("option").first().click();
  await form.getByRole("button", { name: "Zapisz" }).click();
  await expect(form.getByText("Zapisane. Drzewo zaczyna się teraz od tej osoby.")).toBeVisible();

  await context.clearCookies();
  await login(page, VIEWER);
  await expect(card(page, "Stanisław Łęcki")).toBeVisible();
  await centered(page, "Stanisław Łęcki", "Bronisława Łęcka");

  await page.evaluate((id) => localStorage.setItem("drzewo:zacznij-ode-mnie", id), sampleId("p26"));
  await page.goto("/drzewo");
  await expect(card(page, "Piotr Łęcki")).toBeVisible();
  await centered(page, "Piotr Łęcki", "Anna Łęcka");
});
