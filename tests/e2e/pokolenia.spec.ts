import { expect, test, type Page } from "@playwright/test";
import { sampleId } from "../../src/lib/seed";
import { EDITOR, login, resetWithMedia, VIEWER } from "./helpers";

/* Czytelność drzewa: liczba pokoleń, podpisy wierszy, rozwijanie krok po kroku, nazwiska z daleka, kolory czworga dziadków. */

const card = (page: Page, name: string) => page.locator(`[data-testid="karta"][aria-label^="${name}"]`);
const setRange = (page: Page, key: string, up: number | null, down: number | null) =>
  page.evaluate((r) => localStorage.setItem("drzewo:pokolenia", r), JSON.stringify({ personId: sampleId(key), up, down, open: [] }));
/** Całe drzewo na ekranie — wtedy w dokumencie są wszystkie karty widoku. */
const cardsInDrawing = async (page: Page) => {
  await page.getByRole("button", { name: "Całe drzewo" }).click();
  await page.waitForTimeout(500);
  return page.getByTestId("karta").count();
};

test("liczba pokoleń z karty osoby; plakietki odsłaniają po jednym pokoleniu; zapamiętane na urządzeniu", async ({ page }) => {
  await login(page, VIEWER);
  await page.goto(`/drzewo?osoba=${sampleId("p19")}`); // Kazimierz Łęcki
  await page.getByTestId("karta-osoby").getByRole("button", { name: "Pokolenia i kolory…" }).click();
  const part = page.getByRole("dialog", { name: "Widok drzewa" }).getByTestId("widok-pokolenia");
  await expect(part).toContainText("Kazimierz");
  await expect(part.getByLabel("W górę (przodkowie)")).toBeInViewport();
  await part.getByLabel("W górę (przodkowie)").selectOption("0");
  await part.getByLabel("W dół (potomkowie)").selectOption("0");
  await part.getByRole("button", { name: "Pokaż tylko te pokolenia" }).click();
  await expect(page.getByTestId("pasek-widoku")).toContainText("Kazimierz Łęcki");
  await expect(page.getByTestId("karta-osoby")).toHaveCount(0);
  await expect(page.getByTestId("karta")).toHaveCount(2); // Kazimierz i żona Maria

  // Przodkowie: najpierw tylko rodzice, dalej kolejna plakietka.
  const up = page.locator(`.react-flow__node[data-id="${sampleId("p19")}"]`).getByTestId("rozwin-przodkow");
  await expect(up).toHaveText(/^\+\d+ przodków$/);
  await up.click();
  await expect(card(page, "Stanisław Łęcki")).toBeVisible();
  await expect(card(page, "Wojciech Łęcki")).toHaveCount(0);
  await expect(up).toHaveCount(0);
  // Potomkowie: dzieci z małżonkami, bez wnuków.
  await page.locator(`.react-flow__node[data-id="${sampleId("p19")}"]`).getByTestId("rozwin-galaz").click();
  await cardsInDrawing(page);
  await expect(card(page, "Andrzej Łęcki")).toHaveCount(1);
  await expect(card(page, "Piotr Łęcki")).toHaveCount(0);

  await page.goto("/drzewo");
  await expect(page.getByTestId("pasek-widoku")).toBeVisible();
  const cut = await cardsInDrawing(page);
  expect(cut).toBeGreaterThan(4);
  expect(cut).toBeLessThan(20);
  await expect(card(page, "Stanisław")).toHaveCount(1);
  await page.getByTestId("pasek-widoku").getByRole("button", { name: "Pokaż wszystkich" }).click();
  await expect(page.getByTestId("rozwin-przodkow")).toHaveCount(0);
  expect(await cardsInDrawing(page)).toBe(37);
});

test("osoba spoza pokoleń (szukanie, link): te same pokolenia wokół niej; razem z gałęzią", async ({ page }) => {
  await login(page, VIEWER);
  await setRange(page, "p26", 1, 0); // Piotr Łęcki
  await page.goto("/drzewo");
  await expect(page.getByTestId("pasek-widoku")).toContainText("Piotr Łęcki");
  await page.getByRole("button", { name: "Szukaj osoby" }).click();
  await page.getByRole("combobox", { name: "Szukaj osoby" }).fill("leokadia");
  await page.keyboard.press("Enter");
  await expect(card(page, "Leokadia Żółkiewska")).toBeVisible();
  await expect(page.getByTestId("pasek-widoku")).toContainText("Leokadia");

  await page.goto(`/drzewo?osoba=${sampleId("p10")}`);
  await expect(card(page, "Stanisław Łęcki")).toBeVisible();
  await expect(page.getByTestId("pasek-widoku")).toContainText("Stanisław");
  const before = await page.evaluate(() => localStorage.getItem("drzewo:pokolenia"));
  await page.getByTestId("karta-osoby").getByRole("button", { name: "Tylko ta gałąź" }).click();
  await expect(page.getByTestId("pasek-widoku")).toContainText("Tylko gałąź: Stanisław");
  expect(await page.evaluate(() => localStorage.getItem("drzewo:pokolenia"))).toBe(before);
});

test("podpisy pokoleń: numer i lata, kliknięcie wyróżnia wiersz, Esc wyłącza; można je schować", async ({ page }) => {
  await login(page, VIEWER);
  const labels = page.getByTestId("pokolenia").getByRole("button");
  await expect(labels.first()).toBeVisible();
  await expect(labels.last()).toHaveAccessibleName(/^Pokolenie \d, urodzeni \d{4}–\d{4}: \d+ os/);
  const label = labels.nth(1);
  const number = (await label.getAttribute("aria-label"))!.match(/Pokolenie (\d+)/)![1]!;
  await label.click();
  await expect(page.getByTestId("pasek-pokolenia")).toContainText(`Pokolenie ${number}`);
  await expect(label).toHaveAttribute("aria-pressed", "true");
  const dimmed = page.locator('[data-testid="karta"].opacity-25');
  expect(await dimmed.count()).toBeGreaterThan(0);
  expect(await page.getByTestId("karta").count()).toBeGreaterThan(await dimmed.count());
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("pasek-pokolenia")).toHaveCount(0);
  await expect(dimmed).toHaveCount(0);

  await page.getByTestId("otworz-widok").click();
  await page.getByLabel("Podpisy pokoleń z boku drzewa").uncheck();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("pokolenia")).toHaveCount(0);
  await page.goto("/drzewo");
  await expect(page.getByTestId("karta").first()).toBeVisible();
  await expect(page.getByTestId("pokolenia")).toHaveCount(0);
});

/** Oddala, aż pojawią się nazwiska rodzin (małe drzewo mieści się na komputerze bez dużego oddalenia). */
async function showNames(page: Page) {
  const names = page.getByTestId("nazwisko-z-daleka");
  await page.getByRole("button", { name: "Całe drzewo" }).click();
  await page.waitForTimeout(400);
  for (let i = 0; i < 3 && !(await names.count()); i++) {
    await page.getByRole("button", { name: "Oddal" }).click();
    await page.waitForTimeout(400);
  }
  return names;
}

test("kliknięte nazwisko wyróżnia całą rodzinę; ponowne kliknięcie i Esc wyłączają; „Tylko to nazwisko”", async ({ page, isMobile }) => {
  await login(page, VIEWER);
  await expect(page.getByTestId("karta").first()).toBeVisible();
  const names = await showNames(page);
  const name = names.filter({ hasText: "Łęcki" }).first();
  // Prawdziwe kliknięcie drgnie o 1–2 px, palec stuka zdarzeniem dotyku.
  const press = async () => {
    const b = (await name.boundingBox())!;
    const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
    if (isMobile) return page.touchscreen.tap(x, y);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 2, y + 1);
    await page.mouse.up();
  };
  const bar = page.getByTestId("pasek-nazwiska");
  const dimmed = page.locator('[data-testid="karta"].opacity-25');
  await press();
  await expect(bar).toContainText("Łęcki / Łęcka");
  const box = (await bar.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await expect(page.getByTestId("karta-osoby")).toHaveCount(0);
  expect(await dimmed.count()).toBeGreaterThan(5);
  await expect(page.locator(`.react-flow__node[data-id="${sampleId("p19")}"] .karta-rodziny`)).toHaveCount(1); // Kazimierz Łęcki
  await expect(page.locator(`.react-flow__node[data-id="${sampleId("p19")}"] .opacity-25`)).toHaveCount(0);
  for (const text of await names.evaluateAll((els) => els.map((e) => e.lastChild!.textContent))) expect(text).toMatch(/^Łęck[ia]$/);
  if (!isMobile) await expect(page.getByTestId("miniatura-wyroznione")).toBeVisible();

  await press();
  await expect(bar).toHaveCount(0);
  await expect(dimmed).toHaveCount(0);
  await press();
  await expect(bar).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(bar).toHaveCount(0);

  await press();
  await bar.getByRole("button", { name: "Tylko to nazwisko" }).click();
  await expect(bar).toHaveCount(0);
  await expect(page.getByTestId("pasek-widoku")).toContainText("Łęcki / Łęcka");
  const cut = await cardsInDrawing(page);
  expect(cut).toBeGreaterThan(5);
  expect(cut).toBeLessThan(37);
  await page.getByTestId("pasek-widoku").getByRole("button", { name: "Pokaż wszystkich" }).click();
  expect(await cardsInDrawing(page)).toBe(37);
});

test("miniatura: pasy pokoleń, kliknięcie i przeciągnięcie ramki przenosi widok; na telefonie jej nie ma", async ({ page, isMobile }) => {
  await login(page, VIEWER);
  await expect(page.getByTestId("karta").first()).toBeVisible();
  const mini = page.getByRole("img", { name: "Miniatura drzewa" });
  if (isMobile) return expect(mini).toBeHidden();
  for (let i = 0; i < 2; i++) {
    await page.getByRole("button", { name: "Przybliż" }).click();
    await page.waitForTimeout(260);
  }
  const box = (await mini.boundingBox())!;
  const middle = async () => {
    const r = (await page.getByTestId("miniatura-ramka").boundingBox())!;
    return r.x + r.width / 2 - box.x;
  };
  await mini.click({ position: { x: box.width * 0.75, y: box.height / 2 } });
  await expect.poll(middle).toBeGreaterThan(box.width * 0.6);
  await expect(page.getByTestId("karta").first()).toBeVisible();
  const right = await middle();
  await page.mouse.move(box.x + right, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect.poll(middle).toBeLessThan(box.width * 0.4);
  // Kółko nad miniaturą oddala drzewo — ramka rośnie.
  const width = (await page.getByTestId("miniatura-ramka").boundingBox())!.width;
  await page.mouse.wheel(0, 400);
  await expect.poll(async () => (await page.getByTestId("miniatura-ramka").boundingBox())!.width).toBeGreaterThan(width);
});

test("nazwiska rodzin widać po oddaleniu i znikają po przybliżeniu; nie blokują kart", async ({ page }) => {
  await login(page, VIEWER);
  const names = page.getByTestId("nazwisko-z-daleka");
  await expect(page.getByTestId("karta").first()).toBeVisible();
  await expect(names).toHaveCount(0);
  await showNames(page);
  await expect(names.filter({ hasText: "Łęcki" }).first()).toBeVisible();
  const boxes = await names.evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((b) => [b.left, b.top, b.right, b.bottom]));
  boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => expect(a[0]! < b[2]! && b[0]! < a[2]! && a[1]! + 3 < b[3]! && b[1]! + 3 < a[3]!).toBe(false)));
  for (let i = 0; i < 12 && (await names.count()); i++) {
    await page.getByRole("button", { name: "Przybliż" }).click();
    await page.waitForTimeout(260);
  }
  await expect(names).toHaveCount(0);
});

test("kolory czworga dziadków: paski na kartach, legenda, wyłączenie", async ({ page, isMobile }) => {
  await login(page, VIEWER);
  await page.goto(`/drzewo?osoba=${sampleId("p23")}`); // Andrzej — zna czworo dziadków
  await page.getByTestId("karta-osoby").getByRole("button", { name: "Pokolenia i kolory…" }).click();
  await page.getByRole("button", { name: "Kolory czworga dziadków" }).click();
  // Na telefonie karta zamyka się sama (zasłaniała legendę).
  if (isMobile) await expect(page.getByTestId("karta-osoby")).toHaveCount(0);
  else await page.keyboard.press("Escape");
  const legend = page.getByTestId("legenda-galezi");
  await expect(legend.getByRole("listitem")).toHaveCount(4);
  await expect(card(page, "Andrzej Łęcki").getByTestId("kolor-galezi")).toHaveAttribute("data-galezie", "0123");
  const box = (await legend.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  // Legenda nie zasłania osoby, od której liczone są kolory.
  if (isMobile) await expect.poll(async () => (await card(page, "Andrzej Łęcki").boundingBox())!.y).toBeGreaterThan(box.y + box.height);

  await legend.getByRole("button", { name: /ojciec ojca/ }).click();
  await expect(page.getByTestId("karta-osoby")).toContainText("Stanisław");
  await page.keyboard.press("Escape");
  await legend.getByRole("button", { name: "Wyłącz kolory gałęzi" }).click();
  await expect(legend).toHaveCount(0);
  await expect(page.getByTestId("kolor-galezi")).toHaveCount(0);
});

test("zwijanie przodków z karty osoby i powrót plakietką", async ({ page, isMobile }) => {
  await login(page, VIEWER);
  await page.goto(`/drzewo?osoba=${sampleId("p22")}`); // Maria z domu Żółkiewska
  const sheet = page.getByTestId("karta-osoby");
  await sheet.getByRole("button", { name: /^Zwiń przodków \(\d+\)$/ }).click();
  if (isMobile) await sheet.getByRole("button", { name: "Pokaż kartę" }).click(); // karta schowała się, żeby było widać drzewo
  await expect(sheet.getByRole("button", { name: /^Rozwiń przodków/ })).toBeVisible();
  if (isMobile) {
    // Rozwinięci przodkowie są od razu na ekranie, nad schowaną kartą.
    await sheet.getByRole("button", { name: /^Rozwiń przodków/ }).click();
    await expect(sheet.getByRole("button", { name: "Pokaż kartę" })).toBeVisible();
    await page.waitForTimeout(500);
    const me = (await card(page, "Maria Łęcka").boundingBox())!;
    const bar = (await sheet.boundingBox())!;
    expect(me.y).toBeGreaterThan(page.viewportSize()!.height * 0.5);
    expect(me.y + me.height).toBeLessThan(bar.y);
    await sheet.getByRole("button", { name: "Pokaż kartę" }).click();
    await sheet.getByRole("button", { name: /^Zwiń przodków/ }).click();
    await sheet.getByRole("button", { name: "Pokaż kartę" }).click();
  }
  const chip = page.getByTestId("rozwin-przodkow");
  await expect(chip).toHaveCount(1);
  await expect(page.getByRole("button", { name: /Rozwiń wszystko/ })).toBeVisible();
  if (isMobile) await sheet.getByRole("button", { name: "Schowaj kartę" }).click();
  await chip.click();
  await expect(chip).toHaveCount(0);
  if (isMobile) await sheet.getByRole("button", { name: "Pokaż kartę" }).click();
  await expect(sheet.getByRole("button", { name: /^Zwiń przodków/ })).toBeVisible();
});

test("edycja przy ograniczonej liczbie pokoleń: dodany rodzic od razu jest widoczny", async ({ page }) => {
  await login(page, EDITOR);
  try {
    await setRange(page, "p36", 0, 0); // Anna, żona Piotra — bez wpisanych rodziców
    await page.goto(`/drzewo?osoba=${sampleId("p36")}`);
    await page.getByRole("button", { name: "Edytuj", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Jak podpisać Twoje zmiany?" });
    await dialog.getByLabel("Twoje imię").fill("Anna");
    await dialog.getByRole("button", { name: "Zaczynam edycję" }).click();
    await page.getByTestId("uchwyt-parent").click();
    const sheet = page.getByTestId("karta-osoby");
    await sheet.getByLabel("Imiona").fill("Zenon");
    await sheet.getByRole("button", { name: "Zapisz", exact: true }).click();
    await expect(page.locator('[data-testid="karta"][aria-label^="Zenon"]')).toHaveCount(1);
    await expect(page.getByTestId("pasek-widoku")).toBeVisible();
  } finally {
    await resetWithMedia();
  }
});
