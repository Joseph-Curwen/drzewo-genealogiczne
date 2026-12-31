import { expect, test, type Page } from "@playwright/test";
import { sampleId } from "../../src/lib/seed";
import { login, VIEWER } from "./helpers";

/*
  E6: „Kim dla mnie jest?” (+ ścieżka na drzewie), mapa (pinezki, filtry, warstwa „Groby”), oś czasu na karcie osoby
  i oś czasu rodziny. Tylko odczyt — wystarczy rola podglądu.
*/

async function pick(page: Page, label: string, query: string, name: string) {
  await page.getByLabel(label, { exact: true }).fill(query);
  await page.getByRole("option").filter({ hasText: name }).first().click();
}

test("Kim dla mnie jest?: nazwa, druga strona, ścieżka i podświetlenie na drzewie", async ({ page }) => {
  await login(page, VIEWER);
  await page.goto("/pokrewienstwo");
  await expect(page.getByRole("heading", { name: "Kim dla mnie jest?" })).toBeVisible();
  await pick(page, "Kim jest…", "kazimierz lecki", "Kazimierz Łęcki");
  await pick(page, "…dla kogo?", "piotr lecki", "Piotr Łęcki");
  const result = page.getByTestId("pokrewienstwo-wynik");
  await expect(result.getByTestId("pokrewienstwo-nazwa")).toHaveText("dziadek");
  await expect(result).toContainText("ze strony ojca");
  await expect(result.getByTestId("pokrewienstwo-odwrotnie")).toHaveText("wnuk");
  // Ścieżka: Piotr → ojciec Andrzej → ojciec Kazimierz.
  await expect(result.getByTestId("pokrewienstwo-sciezka").getByRole("listitem")).toHaveCount(3);
  await expect(page).toHaveURL(new RegExp(`kto=${sampleId("p19")}&dla=${sampleId("p26")}`));

  // Małżeństwo kuzynów (pedigree collapse): obie relacje.
  await page.goto(`/pokrewienstwo?kto=${sampleId("p22")}&dla=${sampleId("p19")}`);
  await expect(result.getByTestId("pokrewienstwo-nazwa")).toHaveText("żona");
  await expect(result).toContainText("kuzynka drugiego stopnia");

  await result.getByRole("link", { name: "Pokaż ścieżkę na drzewie" }).click();
  await expect(page).toHaveURL(/\/drzewo\?sciezka=/);
  await expect(page.getByTestId("sciezka-pokrewienstwa")).toContainText("żona");
  // Osoby spoza ścieżki są przygaszone (tak jak w trybie skupienia).
  await expect(page.locator(".tree-lines .dim").first()).toBeAttached();
  await page.getByTestId("sciezka-pokrewienstwa").getByRole("button", { name: "Pokaż wszystkich" }).click();
  await expect(page.getByTestId("sciezka-pokrewienstwa")).toHaveCount(0);
  await expect(page).not.toHaveURL(/sciezka=/);
});

test("karta osoby → „Kim jest dla…?” z wybraną osobą; oś czasu z wiekiem i mini-mapą życia", async ({ page }) => {
  await login(page, VIEWER);
  await page.goto(`/drzewo?osoba=${sampleId("p19")}`);
  const sheet = page.getByTestId("karta-osoby");
  await expect(sheet.getByRole("heading", { name: /Kazimierz Łęcki/ })).toBeVisible();
  await sheet.getByRole("tab", { name: "Oś czasu" }).click();
  const list = sheet.getByTestId("os-czasu-osoby");
  // Narodziny dzieci i śmierć ojca na osi czasu, z wiekiem Kazimierza.
  await expect(list).toContainText("Narodziny syna");
  await expect(list).toContainText("Śmierć ojca");
  await expect(list).toContainText("wiek:");
  await expect(sheet.getByTestId("mapa-zycia")).toBeVisible();

  await sheet.getByRole("tab", { name: "Informacje" }).click();
  await sheet.getByRole("link", { name: /Kim jest dla…\?/ }).click();
  await expect(page).toHaveURL(new RegExp(`/pokrewienstwo\\?kto=${sampleId("p19")}`));
  await expect(page.getByText("Kazimierz Łęcki", { exact: false }).first()).toBeVisible();
});

test("mapa: pinezki, lista zdarzeń w miejscu, filtry i warstwa „Groby” z nawigacją", async ({ page }) => {
  await login(page, VIEWER);
  await page.goto("/mapa");
  await expect(page.getByTestId("mapa")).toBeVisible();
  const counter = page.getByTestId("mapa-licznik");
  await expect(counter).toContainText("Zdarzenia na mapie:");
  const markers = page.locator(".leaflet-marker-icon");
  await expect(markers.first()).toBeVisible();
  // OSM blokuje kafelki bez nagłówka Referer (strona ma Referrer-Policy: no-referrer) — kafelki wysyłają sam adres strony.
  await expect(page.locator("img.leaflet-tile").first()).toHaveAttribute("referrerpolicy", "strict-origin");

  // Kliknięcie w pinezkę (grupa → przybliżenie; pojedyncze miejsce → lista zdarzeń).
  const place = page.getByTestId("mapa-miejsce");
  for (let i = 0; i < 6 && !(await place.getByRole("listitem").count()); i++) {
    await markers.first().click();
    await page.waitForTimeout(400);
  }
  await expect(place.getByRole("listitem").first()).toBeVisible();

  // Filtr: tylko „Zamieszkanie” (2 przeprowadzki + emigracja), potem lata 1905–1920 (emigracja Zofii do Chicago).
  const filtersButton = page.getByRole("button", { name: /^Filtry/ });
  if (await filtersButton.isVisible()) await filtersButton.click();
  for (const c of ["Urodzenia i chrzty", "Śluby", "Zgony", "Pochówki", "Inne"]) await page.getByRole("button", { name: c, exact: true }).click();
  await expect(counter).toContainText("Zdarzenia na mapie: 3");
  await page.getByLabel("Od roku").fill("1905");
  await page.getByLabel("Do roku").fill("1920");
  await expect(counter).toContainText("Zdarzenia na mapie: 1 · miejsca: 1");
  await page.getByRole("button", { name: "Wyczyść filtry" }).click();

  // Groby: cmentarze, groby, nawigacja do grobu z GPS.
  await page.getByRole("tab", { name: "Groby" }).click();
  await expect(page).toHaveURL(/warstwa=groby/);
  const graves = page.getByTestId("groby");
  await expect(graves.getByTestId("grob")).toHaveCount(3);
  await expect(graves).toContainText("Cmentarz parafialny w Brzeźnie");
  const antoni = graves.getByTestId("grob").filter({ hasText: "Antoni Józef Żółkiewski" });
  await expect(antoni).toContainText("kwatera A, rząd 3, nr 12");
  await expect(antoni.getByTestId("nawiguj-grob")).toHaveAttribute("href", /destination=52\.21622,22\.04271/);
  await antoni.getByRole("button", { name: "Pokaż na mapie" }).click();
});

test("mapa: nazwy przy pinezkach, szukanie miejsca i grobu", async ({ page }) => {
  await login(page, VIEWER);
  await page.goto("/mapa");
  await expect(page.locator(".leaflet-marker-icon").first()).toBeVisible();
  // Przy przerysowaniu stary podpis wygasa jeszcze przez 0,2 s — potem ma zostać dokładnie jeden.
  await expect(page.locator(".pin-podpis").filter({ hasText: "Chicago" })).toHaveCount(1);

  const search = page.getByLabel("Szukaj miejsca");
  await search.fill("lodz");
  const hits = page.getByTestId("mapa-wyniki");
  await expect(hits.getByRole("button")).toHaveCount(1);
  await hits.getByRole("button", { name: /^Łódź/ }).click();
  const place = page.getByTestId("mapa-miejsce");
  await expect(place.getByRole("heading", { name: "Łódź" })).toBeInViewport();
  await expect(place.getByRole("listitem").first()).toBeVisible();
  await expect(page.locator(".pin-wybrana")).toBeVisible();
  await expect(page.locator(".pin-podpis").filter({ hasText: "Łódź" })).toHaveCount(1);
  await expect(page.locator(".pin-podpis").filter({ hasText: "Łódź" })).toBeInViewport();
  await expect(hits).toHaveCount(0);

  await search.fill("Krakow");
  await expect(hits).toContainText("Nie ma takiego miejsca na mapie.");

  await page.getByRole("tab", { name: "Groby" }).click();
  await page.getByLabel("Szukaj grobu").fill("antoni zolk");
  await expect(page.getByTestId("groby").getByTestId("grob")).toHaveCount(1);
});

test("oś czasu rodziny: paski życia wg pokoleń, kliknięcie → osoba na drzewie", async ({ page, isMobile }) => {
  await login(page, VIEWER);
  await page.goto("/os-czasu");
  await expect(page.getByRole("heading", { name: "Oś czasu rodziny" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Pokolenie 1" })).toBeVisible();
  expect(await page.getByTestId("pasek-zycia").count()).toBeGreaterThan(30);
  // Telefon: żadne nazwisko nie wychodzi poza ekran, także po przewinięciu osi w bok.
  if (isMobile) {
    await page.getByTestId("os-czasu-rodziny").evaluate((el) => (el.scrollLeft = 60));
    const cut = await page.getByTestId("pasek-zycia").evaluateAll((els) => els.filter((e) => { const r = e.lastElementChild!.getBoundingClientRect(); return r.left < 0 || r.right > window.innerWidth; }).length);
    expect(cut).toBe(0);
  }
  // Osoba bez dat — wymieniona pod osią.
  await expect(page.getByText("Bez dat (nie pokazano):")).toBeVisible();
  await page.getByRole("button", { name: "Powiększ skalę" }).click();
  await page.getByRole("link", { name: /^Antoni Józef Żółkiewski, 1852–1921/ }).click();
  await expect(page).toHaveURL(new RegExp(`/drzewo\\?osoba=${sampleId("p01")}`));
  await expect(page.getByTestId("karta-osoby").getByRole("heading", { name: /Antoni Józef Żółkiewski/ })).toBeVisible();
});

test("telefon: panel mapy da się schować, a wybrana pinezka go przywraca", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Na komputerze panel stoi obok mapy.");
  await login(page, VIEWER);
  await page.goto("/mapa?warstwa=groby");
  const map = page.getByTestId("mapa");
  const panel = page.getByRole("complementary", { name: "Panel mapy" });
  const pin = page.locator(".leaflet-marker-icon");
  await expect(pin.first()).toBeVisible();
  const before = (await map.boundingBox())!.height;
  await page.getByRole("button", { name: "Cała mapa" }).click();
  await expect(panel).toBeHidden();
  expect((await map.boundingBox())!.height).toBeGreaterThan(before * 1.7);
  // Pojedynczy cmentarz (bez grupy) — pinezka z podpisem „Cmentarz w Zalesiu”.
  await page.getByRole("button", { name: "Pokaż panel" }).click();
  await expect(panel).toBeVisible();
  await page.getByRole("button", { name: "Cała mapa" }).click();
  await expect(panel).toBeHidden();
  for (let i = 0; i < 4 && !(await panel.isVisible()); i++) {
    await pin.first().tap(); // grupa najpierw się przybliża, dopiero jedno miejsce się wybiera
    await page.waitForTimeout(500);
  }
  await expect(panel).toBeVisible();
  const m = (await map.boundingBox())!;
  await expect
    .poll(async () => {
      const boxes = await Promise.all((await pin.all()).map((x) => x.boundingBox()));
      return boxes.some((b) => b && b.y > m.y && b.y + b.height < m.y + m.height);
    })
    .toBe(true);
});
