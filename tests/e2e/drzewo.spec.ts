import { expect, test, type Page } from "@playwright/test";
import { sampleId } from "../../src/lib/seed";
import { login, openMainMenu, VIEWER } from "./helpers";

/** Karta osoby na płótnie (renderowane są tylko karty w polu widzenia). */
const card = (page: Page, name: string) => page.locator(`[data-testid="karta"][aria-label^="${name}"]`);

async function openSearch(page: Page, query: string) {
  await page.getByRole("button", { name: "Szukaj osoby" }).click();
  await expect(page.getByRole("dialog", { name: "Szukaj osoby" })).toBeVisible();
  await page.getByRole("combobox", { name: "Szukaj osoby" }).fill(query);
}

test("płótno: start na najmłodszym pokoleniu, bez „Ja”, linie i punkty związków, bez etykiet pokoleń", async ({ page }) => {
  await login(page, VIEWER);
  await expect(page.getByTestId("plotno")).toBeVisible();
  // Start: środek najmłodszego pokolenia (Magdalena Wróbel), nikt nie jest wyróżniony jako „Ja” (decyzja właściciela).
  await expect(card(page, "Magdalena Wróbel")).toBeVisible();
  await expect(page.getByTestId("plotno").getByText("Ja", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Ja\)?$/ })).toHaveCount(0);
  // Etykiet wierszy („rodzice”, „dziadkowie”…) nie ma — stroną korzystają różne osoby (decyzja właściciela).
  await expect(page.getByText("ja i rodzeństwo", { exact: true })).toHaveCount(0);
  // Linie są narysowane (rodzina główna i przerywana druga rodzina Magdaleny).
  expect(await page.locator(".tree-lines path.ln").count()).toBeGreaterThan(40);
  await expect(page.locator(".tree-lines path.ln.sec")).toHaveCount(1);
  // Węzeł „nieznany” dla nieznanego ojca Jerzego (na płótnie są tylko węzły w polu widzenia — najpierw do Jerzego).
  await openSearch(page, "jerzy");
  await page.keyboard.press("Enter");
  await expect(page.locator(".react-flow__node-unknown")).toHaveCount(1);
  await expect(page.locator(".react-flow__node-unknown")).toHaveText("nieznany");
});

test("wyszukiwarka bez polskich znaków → karta osoby z zakładkami, adres z ?osoba=", async ({ page }) => {
  await login(page, VIEWER);
  await openSearch(page, "zolkiewski antoni");
  const option = page.getByRole("option");
  await expect(option).toHaveCount(1);
  await expect(option).toContainText("Antoni Józef Żółkiewski");
  await page.keyboard.press("Enter");

  const sheet = page.getByTestId("karta-osoby");
  await expect(sheet.getByRole("heading", { name: /Antoni Józef Żółkiewski/ })).toBeVisible();
  await expect(sheet).toContainText("1852–1921 · 68 lat · rolnik, sołtys Brzeźna");
  await expect(sheet).toContainText("12 marca 1852, Brzeźno");
  await expect(sheet).toContainText("1. małżeństwo");
  await expect(sheet).toContainText("3. małżeństwo");
  await expect(sheet).toContainText("Agnieszka Żółkiewska z d. Nowicka");
  await expect(page).toHaveURL(new RegExp(`osoba=${sampleId("p01")}`));

  const tabs = sheet.getByRole("tablist", { name: "Zakładki karty" });
  const scrollLeft = () => tabs.evaluate((el) => el.scrollLeft);
  if (page.viewportSize()!.width < 640) {
    // Telefon: pasek zakładek jest szerszy niż karta — strzałka „›” i kółko myszy przewijają go w bok.
    await expect(sheet.getByTestId("zakladki-dalej")).toBeVisible();
    await sheet.getByTestId("zakladki-dalej").click();
    await expect.poll(scrollLeft).toBeGreaterThan(0);
    await tabs.evaluate((el) => (el.scrollLeft = 0));
    await tabs.hover();
    await page.mouse.wheel(0, 200);
    await expect.poll(scrollLeft).toBeGreaterThan(0);
    await tabs.evaluate((el) => (el.scrollLeft = 0));
  } else {
    // Komputer: karta jest szersza — wszystkie zakładki mieszczą się bez przewijania.
    await expect(sheet.getByRole("tab", { name: "Grób" })).toBeInViewport();
    await expect(sheet.getByTestId("zakladki-dalej")).toHaveCount(0);
  }

  await sheet.getByRole("tab", { name: "Grób" }).click();
  await expect(sheet).toContainText("Cmentarz parafialny w Brzeźnie");
  // Nawigacja do grobu (Android / Windows → Google Maps) i mała mapa z pinezką.
  await expect(sheet.getByTestId("nawiguj")).toHaveAttribute("href", /google\.com\/maps\/dir\/\?api=1&destination=52\.21622,22\.04271/);
  await expect(sheet.getByRole("img", { name: "Mapa: położenie grobu" })).toBeVisible();
  await sheet.getByRole("tab", { name: "Oś czasu" }).click();
  await expect(sheet).toContainText("Pochówek");
  await sheet.getByRole("tab", { name: /Dokumenty/ }).click();
  await expect(sheet.getByRole("link").first()).toHaveAttribute("rel", /noopener/);

  // Przejście do dziecka z karty.
  await sheet.getByRole("tab", { name: "Informacje" }).click();
  await sheet.getByRole("button", { name: /Helena Żółkiewska/ }).click();
  await expect(sheet.getByRole("heading", { name: /Helena Żółkiewska/ })).toBeVisible();
  await expect(sheet).toContainText("przyrodnie");

  await sheet.getByRole("button", { name: "Zamknij kartę" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page).not.toHaveURL(/osoba=/);
});

test("link z ?osoba= otwiera kartę; „Przodkowie” zostawia na drzewie tylko przodków", async ({ page, isMobile }) => {
  await login(page, VIEWER);
  await page.goto(`/drzewo?osoba=${sampleId("p26")}`);
  const sheet = page.getByTestId("karta-osoby");
  await expect(sheet.getByRole("heading", { name: /Piotr Łęcki/ })).toBeVisible();

  await sheet.getByRole("button", { name: "Pokaż przodków" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Przodkowie: Piotr Łęcki" })).toBeVisible();
  if (isMobile) await sheet.getByRole("button", { name: "Pokaż kartę" }).click(); // karta sama schowała się do paska
  await expect(sheet.getByRole("button", { name: "Pokaż przodków" })).toHaveAttribute("aria-pressed", "true");
  if (isMobile) {
    // Rodzice i sama osoba widoczni razem nad paskiem — tu jeszcze przed zmianą widoku przyciskiem „Pokaż wszystkich”.
    await sheet.getByRole("button", { name: "Schowaj kartę" }).click();
    await expect(card(page, "Andrzej Łęcki")).toBeInViewport();
  }
  await expect(card(page, "Piotr Łęcki")).toBeVisible();
  await expect(card(page, "Anna Łęcka")).toHaveCount(0); // żona to nie przodek
  await page.getByRole("button", { name: "Pokaż wszystkich" }).click();
  await expect(card(page, "Piotr Łęcki")).toBeInViewport();
  await expect(card(page, "Anna Łęcka")).toBeVisible();
});

test("telefon: kartę osoby da się schować do paska — przyciskiem, palcem i po „Potomkowie”", async ({ page, context, isMobile }) => {
  test.skip(!isMobile, "Na komputerze karta stoi obok drzewa.");
  await login(page, VIEWER);
  await page.goto(`/drzewo?osoba=${sampleId("p01")}`);
  const sheet = page.getByTestId("karta-osoby");
  const tab = sheet.getByRole("tab", { name: "Informacje" });
  const height = async () => (await sheet.boundingBox())!.height;
  await expect(tab).toBeVisible();

  await sheet.getByRole("button", { name: "Schowaj kartę" }).click();
  await expect(tab).toBeHidden();
  await expect(sheet.getByRole("heading", { name: /Antoni/ })).toBeVisible();
  expect(await height()).toBeLessThan(130);
  await sheet.getByRole("button", { name: "Pokaż kartę" }).click();
  await expect(tab).toBeVisible();

  // Palcem: w dół chowa, w górę pokazuje; w dół po samej treści też chowa.
  const cdp = await context.newCDPSession(page);
  const swipe = async (from: "naglowek" | "tresc", dy: number) => {
    const b = (await (from === "naglowek" ? sheet.getByTestId("naglowek-karty") : sheet.getByRole("tabpanel")).boundingBox())!;
    const [x, y] = [b.x + b.width / 2, b.y + 24];
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (let i = 1; i <= 5; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y + (dy * i) / 5 }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  await swipe("naglowek", 120);
  await expect(tab).toBeHidden();
  await swipe("naglowek", -120);
  await expect(tab).toBeVisible();
  await swipe("tresc", 120);
  await expect(tab).toBeHidden();

  // Ponowne stuknięcie tej samej osoby otwiera kartę.
  await card(page, "Antoni").first().tap();
  await expect(tab).toBeVisible();

  // „Potomkowie”: karta chowa się sama, a dziecko widać nad paskiem.
  await sheet.getByRole("button", { name: "Pokaż potomków" }).click();
  await expect(tab).toBeHidden();
  await expect(page.getByRole("status").filter({ hasText: "Potomkowie:" })).toBeVisible();
  await page.waitForTimeout(500);
  const barTop = (await sheet.boundingBox())!.y;
  const lit = page.locator('[data-testid="karta"]:not([class*="opacity-25"])');
  const boxes = await Promise.all((await lit.all()).map((l) => l.boundingBox()));
  const me = (await card(page, "Antoni").first().boundingBox())!;
  expect(boxes.filter((b) => b && b.y > me.y + 20 && b.y + b.height < barTop && b.x + b.width > 0 && b.x < 390).length).toBeGreaterThan(0);
});

test("zwijanie gałęzi: ukrycie potomków, „+N”, pamięć po odświeżeniu, rozwinięcie i wyszukanie ukrytej osoby", async ({ page, isMobile }) => {
  await login(page, VIEWER);
  await openSearch(page, "andrzej lecki");
  await page.keyboard.press("Enter");
  const sheet = page.getByTestId("karta-osoby");
  await expect(card(page, "Piotr Łęcki")).toBeVisible();

  // Andrzej: syn Piotr, z nim znika synowa Anna (Magdalena ma rodzinę główną u ojczyma — zostaje). Liczba = sami potomkowie.
  await sheet.getByRole("button", { name: "Zwiń potomków (1)" }).click();
  await expect(card(page, "Piotr Łęcki")).toHaveCount(0);
  await expect(card(page, "Magdalena Wróbel")).toBeVisible();
  await expect(page.getByTestId("rozwin-galaz")).toHaveText("+1 potomek");
  if (isMobile) await sheet.getByRole("button", { name: "Pokaż kartę" }).click();
  await expect(sheet.getByRole("button", { name: "Rozwiń potomków (1)" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Rozwiń wszystko/ })).toBeVisible();

  // Zapamiętane na tym urządzeniu.
  await page.reload();
  await expect(page.getByTestId("rozwin-galaz")).toHaveText("+1 potomek");
  await expect(card(page, "Piotr Łęcki")).toHaveCount(0);

  // Plakietka rozwija gałąź.
  await page.getByTestId("rozwin-galaz").click();
  await expect(card(page, "Piotr Łęcki")).toBeVisible();
  await expect(page.getByRole("button", { name: /Rozwiń wszystko/ })).toHaveCount(0);

  // Wyszukanie osoby z zwiniętej gałęzi rozwija ją automatycznie.
  await page.getByTestId("karta-osoby").getByRole("button", { name: "Zwiń potomków (1)" }).click();
  await expect(card(page, "Piotr Łęcki")).toHaveCount(0);
  await openSearch(page, "piotr");
  await page.keyboard.press("Enter");
  await expect(sheet.getByRole("heading", { name: /Piotr Łęcki/ })).toBeVisible();
  await expect(card(page, "Piotr Łęcki")).toBeVisible();
  await expect(page.getByTestId("rozwin-galaz")).toHaveCount(0);
});

test("motyw nocny zapamiętany po odświeżeniu", async ({ page }) => {
  await login(page, VIEWER);
  // Prosty przełącznik dzienny ↔ nocny: pierwsze kliknięcie od razu zmienia wygląd (system testowy jest jasny).
  // Na telefonie przełącznik jest w menu, na komputerze w pasku górnym.
  const toggle = async () => {
    await openMainMenu(page);
    await page.getByRole("button", { name: /Zmień motyw/ }).filter({ visible: true }).click();
  };
  await toggle();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await toggle();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});

test("pierwsza wizyta: podpowiedź, jak poruszać się po drzewie — znika po „Rozumiem” i nie wraca", async ({ page }) => {
  await login(page, VIEWER, { hint: true });
  const hint = page.getByTestId("podpowiedz-drzewa");
  await expect(hint).toContainText("aby zobaczyć szczegóły");
  await hint.getByRole("button", { name: "Rozumiem" }).click();
  await expect(hint).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("plotno")).toBeVisible();
  await expect(hint).toHaveCount(0);
});

test("menu główne otwiera się nad paskiem skupienia (telefon: pasek zasłaniał pozycje menu)", async ({ page }) => {
  await login(page, VIEWER);
  await openSearch(page, "zolkiewski antoni");
  await page.keyboard.press("Enter");
  await page.getByTestId("karta-osoby").getByRole("button", { name: "Pokaż potomków" }).click();
  await openMainMenu(page);
  const link = page.getByRole("navigation", { name: "Główne" }).getByRole("link", { name: "Osoby" }).filter({ visible: true });
  const box = (await link.boundingBox())!;
  // Element na wierzchu w środku pozycji „Osoby” to ona sama, a nie pasek „Potomkowie: …”.
  const top = await page.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.closest("a")?.textContent ?? null, [box.x + box.width / 2, box.y + box.height / 2]);
  expect(top).toBe("Osoby");
});

test("adres, którego nie ma → polska strona 404", async ({ page }) => {
  await login(page, VIEWER);
  await page.goto("/nie-ma-takiej-strony");
  await expect(page.getByRole("heading", { name: "Nie ma takiej strony" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Wróć do drzewa" })).toBeVisible();
});

test("podpowiedź przy punkcie związku", async ({ page }) => {
  await login(page, VIEWER);
  await openSearch(page, "antoni");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Zamknij kartę" }).click();
  // 1. małżeństwo Antoniego (z Marianną) — punkt tuż po lewej stronie jego karty.
  await page.locator(`[data-zwiazek="${sampleId("u01")}"]`).click();
  await expect(page.getByTestId("podpowiedz-zwiazku")).toHaveText("Antoni i Marianna · 1. małżeństwo · 1875–1884 (zm. żony)");
});

test("API karty osoby wymaga sesji i sprawdza identyfikator", async ({ page, request }) => {
  expect((await request.get(`/api/osoby/${sampleId("p01")}`)).status()).toBe(401);
  await login(page, VIEWER);
  const ok = await page.request.get(`/api/osoby/${sampleId("p01")}`);
  expect(ok.status()).toBe(200);
  const { person } = await ok.json();
  expect(person.unions).toHaveLength(3);
  expect((await page.request.get("/api/osoby/nie-uuid")).status()).toBe(404);
  expect((await page.request.get("/api/osoby/00000000-0000-4000-8000-000000000000")).status()).toBe(404);
});

test("kliknięcie karty na płótnie (z drgnięciem myszy / stuknięcie palcem) otwiera kartę osoby", async ({ page, context }, info) => {
  await login(page, VIEWER);
  const target = card(page, "Magdalena Wróbel");
  await expect(target).toBeVisible();
  const b = (await target.boundingBox())!;
  const x = b.x + b.width / 2;
  const y = b.y + b.height / 2;
  if (info.project.name === "telefon") {
    // Prawdziwy palec zawsze drgnie o 1–3 px — wcześniej przesuwanie płótna „połykało” takie stuknięcie.
    const cdp = await context.newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + 3, y: y + 2 }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 3, y + 2);
    await page.mouse.up();
  }
  const sheet = page.getByTestId("karta-osoby");
  await expect(sheet.getByRole("heading", { name: /Magdalena Wróbel/ })).toBeVisible();
  await expect(page).toHaveURL(/osoba=/);
});

test("Ctrl+F otwiera wyszukiwarkę osób (zamiast wyszukiwania przeglądarki)", async ({ page }, info) => {
  test.skip(info.project.name === "telefon", "Skrót klawiaturowy — komputer.");
  await login(page, VIEWER);
  await expect(page.getByTestId("plotno")).toBeVisible();
  await expect(page.getByRole("button", { name: "Szukaj osoby" })).toContainText("Ctrl F");
  await page.keyboard.press("Control+f");
  await expect(page.getByRole("dialog", { name: "Szukaj osoby" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Szukaj osoby" })).toBeFocused();
});

test("ciekawostka: następna, link do osoby, wyłączenie zapamiętane i ponowne włączenie", async ({ page }, info) => {
  // Zegar ustawiony na urodziny Piotra — dzisiejsza rocznica ma pierwszeństwo.
  await page.clock.setFixedTime(new Date("2026-07-22T12:00:00+02:00"));
  await login(page, VIEWER, { trivia: true });
  const box = page.getByTestId("ciekawostka");
  await expect(box.getByRole("heading", { name: "Ciekawostka na dziś" })).toBeVisible();
  await expect(box.getByTestId("ciekawostka-tekst")).toHaveText("Dziś urodziny: Piotr Łęcki — 52 lata.");
  await box.getByRole("button", { name: "Następna" }).click();
  await expect(box.getByRole("heading", { name: "Czy wiesz, że…" })).toBeVisible();
  await expect(box.getByTestId("ciekawostka-tekst")).not.toContainText("Dziś urodziny");

  await page.reload();
  await box.getByRole("button", { name: "Pokaż osobę" }).click();
  await expect(page.getByTestId("karta-osoby").getByRole("heading", { name: /Piotr Łęcki/ })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`osoba=${sampleId("p26")}`));
  // Telefon: karta osoby zajmuje dół ekranu, okienko ustępuje jej miejsca.
  if (info.project.name === "telefon") await expect(box).toBeHidden();
  await page.getByRole("button", { name: "Zamknij kartę" }).click();

  await box.getByRole("button", { name: "Wyłącz ciekawostki" }).click();
  await expect(box).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("ciekawostka-wlacz")).toBeVisible();
  await expect(box).toHaveCount(0);
  await page.getByTestId("ciekawostka-wlacz").click();
  await expect(box).toBeVisible();
});
