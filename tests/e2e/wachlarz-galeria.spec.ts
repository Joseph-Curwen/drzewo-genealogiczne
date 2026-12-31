import { expect, test, type Locator, type Page } from "@playwright/test";
import { createDb } from "../../src/lib/db";
import { resetStatement, sampleId, seedStatements } from "../../src/lib/seed";
import { loadSampleMedia, sampleMediaId } from "../../src/lib/seed/media";
import { localStorageDriver } from "../../src/lib/storage";
import { e2eSql, login, openMainMenu, VIEWER } from "./helpers";

/* Wachlarz przodków (drugi widok drzewa) i galeria rodzinna, miniatury skanów na osi czasu osoby — tylko odczyt, rola podglądu. */

test.beforeAll(async () => {
  // Inne pliki testów wczytują dane od nowa bez plików.
  const { db, sql } = createDb(process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL!);
  await sql.begin(async (tx) => {
    await tx.unsafe(resetStatement());
    for (const s of seedStatements()) await tx.unsafe(s);
  });
  await loadSampleMedia(db, localStorageDriver(process.env.E2E_STORAGE_DIR!));
  await sql.end();
});

const cell = (page: Page, name: RegExp) => page.getByTestId("wachlarz").getByRole("button", { name }).first();

/** Środek podpisu — środek prostokąta opisanego na łuku może leżeć poza samym polem. */
async function labelPoint(cell: Locator) {
  const text = cell.locator("text");
  await expect(text).toBeVisible();
  const b = (await text.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

test("wachlarz: przełącznik z drzewa, karta przodka, zmiana osoby w środku, pokolenia, powrót", async ({ page, isMobile }) => {
  await login(page, VIEWER);
  await page.getByTestId("przelacznik-widoku").getByRole("link", { name: "Wachlarz" }).click();
  await expect(page).toHaveURL(/\/wachlarz$/);
  await expect(page.getByTestId("pole-wachlarza").first()).toBeVisible();

  await page.goto(`/wachlarz?osoba=${sampleId("p26")}`);
  await expect(page.getByTestId("wachlarz-osoba")).toHaveText("Piotr Łęcki");
  const father = cell(page, /^Andrzej.* Łęcki, ojciec/);
  await expect(father).toBeVisible();
  // Wspólny przodek (małżeństwo kuzynów) — dwa pola.
  await expect(page.getByTestId("wachlarz").getByRole("button", { name: /^Tomasz Łęcki, / })).toHaveCount(2);

  const p = await labelPoint(father);
  if (isMobile) await page.touchscreen.tap(p.x, p.y);
  else await page.mouse.click(p.x, p.y);
  const sheet = page.getByTestId("karta-osoby");
  await expect(sheet.getByRole("heading", { name: /Andrzej/ })).toBeVisible();
  await sheet.getByRole("button", { name: "Wachlarz tej osoby" }).click();
  await expect(sheet).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`osoba=${sampleId("p23")}`));
  await expect(page.getByTestId("wachlarz-osoba")).toHaveText("Andrzej Łęcki");
  await expect(cell(page, /Kazimierz Łęcki, ojciec/)).toBeVisible();
  await page.goBack();
  await expect(page.getByTestId("wachlarz-osoba")).toHaveText("Piotr Łęcki");

  await page.getByLabel("Liczba pokoleń").selectOption("1");
  await expect(page.getByTestId("pole-wachlarza")).toHaveCount(2);

  // Ojciec nieznany → puste pole; wybór osoby wyszukiwarką.
  await page.getByRole("button", { name: /Zmień osobę w środku/ }).click();
  await page.getByRole("combobox", { name: "Szukaj osoby" }).fill("jerzy lecki");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("wachlarz-osoba")).toHaveText("Jerzy Łęcki");
  await expect(page.getByTestId("pole-nieznane").first()).toBeVisible();

  await page.getByTestId("przelacznik-widoku").getByRole("link", { name: "Drzewo" }).click();
  await expect(page).toHaveURL(new RegExp(`/drzewo\\?osoba=${sampleId("p32")}`));
  await expect(sheet.getByRole("heading", { name: /Jerzy/ })).toBeVisible();
});

test("wachlarz: osoba bez wpisanych rodziców — zaznaczona w wachlarzu potomka zamiast pustego ekranu", async ({ page }) => {
  await login(page, VIEWER);
  await page.goto(`/wachlarz?osoba=${sampleId("p18")}`);
  await expect(page.getByTestId("wachlarz-zastepczy")).toContainText("Bronisława Łęcka");
  await expect(cell(page, /^Bronisława Łęcka z d\. Kamińska/)).toBeVisible();
  await expect(page.locator(".wachlarz path.wybrane").first()).toBeVisible();
  await page.getByTestId("przelacznik-widoku").getByRole("link", { name: "Drzewo" }).click();
  await expect(page).toHaveURL(new RegExp(`osoba=${sampleId("p18")}`));
});

test("wachlarz: przesunięcie płótna nie otwiera karty, kliknięcie z drgnięciem otwiera", async ({ page, isMobile }) => {
  test.skip(isMobile, "gesty myszy");
  await login(page, VIEWER);
  await page.goto(`/wachlarz?osoba=${sampleId("p26")}`);
  const father = cell(page, /ojciec/);
  const at = () => labelPoint(father);
  const a = await at();
  await page.mouse.move(a.x, a.y);
  await expect(page.getByRole("tooltip")).toContainText("ojciec");
  await page.mouse.down();
  await page.mouse.move(a.x + 60, a.y + 30, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => Math.round((await at()).x - a.x)).toBeGreaterThan(40);
  await expect(page.getByTestId("karta-osoby")).toHaveCount(0);
  const b = await at();
  await page.mouse.move(b.x, b.y);
  await page.mouse.down();
  await page.mouse.move(b.x + 3, b.y + 2);
  await page.mouse.up();
  await expect(page.getByTestId("karta-osoby")).toBeVisible();
});

test("galeria: menu, filtry, nakładka, przejście do osoby", async ({ page }) => {
  await login(page, VIEWER);
  await openMainMenu(page);
  await page.getByRole("navigation", { name: "Główne" }).getByRole("link", { name: "Galeria" }).click();
  await expect(page.getByRole("heading", { name: "Galeria" })).toBeVisible();
  const tiles = page.getByTestId("galeria-rodzinna").getByRole("listitem");
  await expect(tiles).toHaveCount(6);
  const img = tiles.first().locator("img");
  await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);

  await page.getByRole("button", { name: /^Dokumenty/ }).click();
  await expect(tiles).toHaveCount(3);
  await page.getByRole("button", { name: "Wyczyść filtry" }).click();
  await page.getByLabel("Osoba", { exact: true }).selectOption({ value: sampleId("p02") });
  await expect(tiles).toHaveCount(1);
  await page.getByRole("button", { name: "Wyczyść filtry" }).click();
  await page.getByLabel("Od roku").fill("2000");
  await expect(tiles).toHaveCount(1);
  await page.getByRole("button", { name: "Wyczyść filtry" }).click();
  await page.getByLabel("Szukaj w galerii").fill("metryka");
  await expect(tiles).toHaveCount(1);
  await tiles.first().getByRole("button").click();
  const overlay = page.getByTestId("nakladka");
  await expect(overlay).toContainText("Dotyczy: Antoni Józef Żółkiewski");
  await page.keyboard.press("Escape");
  await expect(overlay).toBeHidden();

  await page.getByLabel("Szukaj w galerii").fill("rozalia");
  await page.getByRole("button", { name: /Otwórz: Antoni i Rozalia/ }).click();
  await overlay.getByRole("button", { name: /Zofia Żółkiewska/ }).first().click();
  await expect(page).toHaveURL(new RegExp(`/drzewo\\?osoba=${sampleId("p08")}`));
  await expect(page.getByTestId("karta-osoby").getByRole("heading", { name: /Zofia/ })).toBeVisible();

  // Bez logowania — tylko ekran hasła.
  const anon = await page.context().browser()!.newContext();
  const r = await anon.request.get(new URL("/galeria", page.url()).toString(), { maxRedirects: 0 });
  expect([302, 307]).toContain(r.status());
  await anon.close();
});

test("dokumenty: osobna pozycja w menu, same skany i PDF, także bez wskazanej osoby", async ({ page }, info) => {
  await login(page, VIEWER);
  await openMainMenu(page);
  await page.getByRole("navigation", { name: "Główne" }).getByRole("link", { name: "Dokumenty" }).click();
  await expect(page).toHaveURL(/\/dokumenty$/);
  await expect(page.getByRole("heading", { name: "Dokumenty" })).toBeVisible();
  await expect(page.getByTestId("galeria-licznik")).toHaveText("Skany i pliki PDF: 3");
  const tiles = page.getByTestId("galeria-rodzinna").getByRole("listitem");
  await expect(tiles).toHaveCount(3);
  // Bez zdjęć i bez wyboru rodzaju — tu są same dokumenty.
  await expect(page.getByRole("button", { name: /Antoni i Rozalia/ })).toHaveCount(0);
  await expect(page.getByRole("group", { name: "Rodzaj" })).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("dokumenty.png") });
  await page.getByLabel("Szukaj w dokumentach").fill("dziecie plci");
  await expect(tiles).toHaveCount(1);
  await tiles.first().getByRole("button").click();
  await expect(page.getByTestId("tresc-dokumentu").locator("mark").first()).toHaveText("dziecię");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Wyczyść filtry" }).click();
  await expect(tiles).toHaveCount(3);

  // Dokument bez wskazanej osoby (np. przejrzana księga) widać od razu, bez przełączania zakładki.
  const sql = e2eSql();
  const id = "00000000-0000-4000-8000-00000000d0c1";
  await sql`insert into media (id, kind, mime_type, storage_path, caption) values (${id}, 'dokument', 'application/pdf', ${`m/${id}/plik.pdf`}, 'Księga bez osoby')`;
  try {
    await page.reload();
    await expect(tiles).toHaveCount(4);
    await expect(page.getByRole("button", { name: "Otwórz: Księga bez osoby" })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Razem/ })).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: /^Rodzina/ }).click();
    await expect(tiles).toHaveCount(3);
    await page.getByRole("button", { name: /^Archiwum/ }).click();
    await expect(tiles).toHaveCount(1);
  } finally {
    await sql`delete from media where id = ${id}`;
    await sql.end();
  }
});

test("przepisana treść: szukanie w galerii, wyróżnienie, oryginał, telefon i komputer", async ({ page, isMobile }, info) => {
  await login(page, VIEWER);
  await page.goto("/galeria");
  const tiles = page.getByTestId("galeria-rodzinna").getByRole("listitem");
  await expect(tiles).toHaveCount(6);
  await page.getByLabel("Szukaj w galerii").fill("dzieciecia");
  await expect(page.getByText("Nic nie pasuje do wybranych filtrów.")).toBeVisible();
  await page.getByLabel("Szukaj w galerii").fill("dziecie plci");
  await expect(tiles).toHaveCount(1);
  await expect(tiles.first().getByTestId("urywek")).toContainText("okazał nam dziecię płci");
  await page.screenshot({ path: info.outputPath("tresc-szukanie.png") });

  // Trafienie w treści → tekst od razu otwarty, słowa wyróżnione.
  await tiles.first().getByRole("button").click();
  const overlay = page.getByTestId("nakladka");
  const panel = overlay.getByTestId("tresc-dokumentu");
  await expect(panel.locator("mark").first()).toHaveText("dziecię");
  await expect(overlay.locator("img").first()).toBeVisible();
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath("tresc-panel.png") });
  await panel.getByRole("button", { name: "Oryginał" }).click();
  await expect(panel).toContainText("Anno Domini 1852");
  for (const el of [panel, overlay.locator("img").first()]) {
    const b = (await el.boundingBox())!;
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    expect(b.height).toBeGreaterThan(120);
  }
  await overlay.getByRole("button", { name: "Treść", exact: true }).click();
  await expect(panel).toBeHidden();
  await page.keyboard.press("Escape");

  // Bez szukania: na komputerze treść od razu obok, na telefonie pod przyciskiem. Plik bez treści nie ma przycisku.
  await page.getByLabel("Szukaj w galerii").fill("");
  await page.getByRole("button", { name: /Otwórz: Metryka chrztu/ }).click();
  await expect(panel).toBeVisible({ visible: !isMobile });
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /Otwórz: Antoni i Rozalia/ }).click();
  await expect(overlay.getByRole("button", { name: "Treść", exact: true })).toHaveCount(0);

  // Bez logowania treści nie widać.
  const anon = await page.context().browser()!.newContext();
  for (const path of [`/api/pliki/${sampleMediaId("m_metryka")}/tresc`, "/api/pliki/szukaj?q=marca"]) {
    const r = await anon.request.get(new URL(path, page.url()).toString(), { maxRedirects: 0 });
    expect(r.status()).toBe(401);
  }
  await anon.close();
});

test("oś czasu osoby: miniatury skanów przy zdarzeniach otwierają się w nakładce", async ({ page }) => {
  await login(page, VIEWER);
  await page.goto(`/drzewo?osoba=${sampleId("p01")}`);
  const sheet = page.getByTestId("karta-osoby");
  await sheet.getByRole("tab", { name: "Oś czasu" }).click();
  const thumbs = sheet.getByTestId("os-czasu-miniatury");
  // Chrzest (skan metryki), ślub (PDF), pochówek (zdjęcie nagrobka).
  await expect(thumbs).toHaveCount(3);
  const img = thumbs.first().locator("img");
  await img.scrollIntoViewIfNeeded();
  await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await thumbs.first().getByRole("button", { name: /Metryka chrztu/ }).click();
  const overlay = page.getByTestId("nakladka");
  await expect(overlay).toContainText("Metryka chrztu Antoniego");
  await page.keyboard.press("Escape");
  await expect(overlay).toBeHidden();
  await thumbs.nth(1).getByRole("button", { name: /Księga małżeństw/ }).click();
  await expect(overlay.getByRole("link", { name: /stronie 2/ })).toBeVisible();
});
