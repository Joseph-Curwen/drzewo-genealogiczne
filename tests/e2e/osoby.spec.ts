import { expect, test } from "@playwright/test";
import { login, VIEWER } from "./helpers";

test("lista osób z danymi przykładowymi i wyszukiwanie bez polskich znaków", async ({ page }) => {
  await login(page, VIEWER);
  await page.goto("/osoby");
  await expect(page.getByRole("heading", { name: /Osoby/ })).toBeVisible();
  await expect(page.getByText(/Dane przykładowe — fikcyjna rodzina/)).toBeVisible();
  await expect(page.getByTestId("osoba")).toHaveCount(37);

  const antoni = page.getByTestId("osoba").filter({ hasText: "Antoni Józef Żółkiewski" });
  await expect(antoni).toContainText("1852–1921");
  await expect(antoni).toContainText("rolnik, sołtys Brzeźna");
  await expect(page.getByTestId("osoba").filter({ hasText: "Tomasz Łęcki" }).first()).toContainText("ok. 1832 – 1895");
  // Nikt nie jest wyróżniony jako „Ja” — ze strony korzysta cała rodzina (decyzja właściciela).
  await expect(page.getByTestId("osoba").filter({ hasText: "Piotr Łęcki" })).not.toContainText("Ja");

  // „lecka” bez polskich znaków znajduje „Łęcka”, także jako nazwisko rodowe.
  // Lista zawęża się przy samym pisaniu, bez przycisku i bez Enter.
  const search = page.getByLabel("Szukaj osoby");
  await search.pressSequentially("lecka");
  await expect(page).toHaveURL(/q=lecka/);
  const found = page.getByTestId("osoba");
  await expect(found.filter({ hasText: "Bronisława Łęcka z d. Kamińska" })).toBeVisible();
  await expect(found.filter({ hasText: "Teofila Brzeska z d. Łęcka" })).toBeVisible();
  await expect(found.filter({ hasText: "Antoni" })).toHaveCount(0);

  await expect(page.getByRole("status").filter({ hasText: "z 37" })).toBeVisible();

  await search.fill("zzz brak");
  await expect(page.getByText("Nikogo nie znaleziono dla „zzz brak”.")).toBeVisible();
  await page.getByRole("button", { name: "Pokaż wszystkich" }).click();
  await expect(found).toHaveCount(37);
  await expect(page).toHaveURL(/\/osoby$/);
});

test("lista osób: kliknięcie otwiera kartę osoby na drzewie", async ({ page }) => {
  await login(page, VIEWER);
  await page.goto("/osoby");
  await page.getByTestId("osoba").filter({ hasText: "Antoni Józef Żółkiewski" }).getByRole("link").click();
  await expect(page).toHaveURL(/\/drzewo\?osoba=/);
  const sheet = page.getByTestId("karta-osoby");
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText("Antoni");
});

test("lista osób: „wstecz” z karty osoby wraca do wyników, link z ?q= od razu zawęża", async ({ page }) => {
  await login(page, VIEWER);
  await page.goto("/osoby");
  const search = page.getByLabel("Szukaj osoby");
  await search.pressSequentially("zolkiewski antoni");
  await expect(page.getByTestId("osoba")).toHaveCount(1);
  // Od razu po wpisaniu, zanim adres zdąży się zapisać sam.
  await page.getByTestId("osoba").getByRole("link").click();
  await expect(page).toHaveURL(/\/drzewo\?osoba=/);
  await expect(page.getByTestId("karta-osoby")).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/osoby\?q=zolkiewski%20antoni$/);
  await expect(search).toHaveValue("zolkiewski antoni");
  await expect(page.getByTestId("osoba")).toHaveCount(1);

  await page.goto("/osoby?q=lecka");
  await expect(search).toHaveValue("lecka");
  await expect(page.getByTestId("osoba").filter({ hasText: "Antoni" })).toHaveCount(0);
});
