import { expect, test, type Page } from "@playwright/test";
import { sampleId } from "../../src/lib/seed";
import { sampleMediaId } from "../../src/lib/seed/media";
import { e2eSql, EDITOR, login, openMainMenu, resetWithMedia, VIEWER } from "./helpers";

/*
  Czytelność (23.12.2026): kim ta osoba jest dla mnie, podświetlone linie wybranej osoby, panel miejsca na mapie, fragmenty
  skanów, porównanie dokumentów, opowieści na osi czasu i kronika. Dane fikcyjne.
*/

const METRYKA = sampleMediaId("m_metryka");
const id = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;

async function addStories() {
  const sql = e2eSql();
  const story = async (n: number, number: string, kind: string, title: string, year: number | null, body: string, x: { persons?: string[]; files?: string[]; source?: string } = {}) => {
    await sql`insert into stories (id, number, kind, title, date_qualifier, date_year, body, source, certainty)
      values (${id(n)}, ${number}, ${kind}, ${title}, ${year ? "dokladna" : null}, ${year}, ${body}, ${x.source ?? null}, 'prawdopodobne')`;
    for (const p of x.persons ?? []) await sql`insert into story_persons (story_id, person_id) values (${id(n)}, ${sampleId(p)})`;
    for (const [i, f] of (x.files ?? []).entries()) await sql`insert into story_media (story_id, media_id, position) values (${id(n)}, ${sampleMediaId(f)}, ${i})`;
  };
  const long = "Kuźnia stała przy drodze do kościoła i pracowała od świtu do zmierzchu. ".repeat(6);
  await story(1, "O1", "opowiesc", "Kuźnia w Brzeźnie", 1880, `${long}[[Zapis zmyślony na potrzeby testu.]]\n\n[plik 1]\n\nZostał po niej tylko **komin**.`, { persons: ["p01"], files: ["m_metryka", "m_rodzinne"], source: "Dane przykładowe" });
  await story(2, "O2", "opowiesc", "List z Chicago", 1913, "Krótki list bez skanu.");
  const chapter = `## Wieś\n${long}\n\n[plik 1]\n\n## Dwór\nAkt (zob. [plik 2]) jest w parafii.[[Księga małżeństw, akt 14.]]\n\n## Miasto\n<b>nie HTML</b> i *kursywa*[[Drugi przypis: https://example.org/akt.]]`;
  await story(3, "R1", "rozdzial", "Początki rodziny", 1852, chapter, { persons: ["p01", "p03"], files: ["m_rodzinne", "m_akt_slubu"] });
  await story(4, "R2", "rozdzial", "Wyjazdy", null, "Drugi rozdział.");
  await sql.end();
}
async function addRegions() {
  const sql = e2eSql();
  await sql`insert into media_regions (media_id, label, rect, position) values
    (${METRYKA}, 'nagłówek', '{"x":0.1,"y":0.05,"w":0.8,"h":0.06}', 0), (${METRYKA}, 'podpis księdza', '{"x":0.6,"y":0.85,"w":0.3,"h":0.06}', 1)`;
  await sql.end();
}
/** Element leży w całości na ekranie. */
async function onScreen(page: Page, testId: string) {
  const b = (await page.getByTestId(testId).boundingBox())!;
  const v = page.viewportSize()!;
  expect(b.x).toBeGreaterThanOrEqual(-1);
  expect(b.y).toBeGreaterThanOrEqual(-1);
  expect(b.x + b.width).toBeLessThanOrEqual(v.width + 1);
  expect(b.y + b.height).toBeLessThanOrEqual(v.height + 1);
  return b;
}
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

test.beforeEach(resetWithMedia);
test.afterAll(resetWithMedia);

test("karta osoby: „Dla Ciebie” tylko po wybraniu siebie na tym urządzeniu; linie wybranej osoby", async ({ page }, info) => {
  await login(page, VIEWER);
  await page.goto("/drzewo");
  await expect(page.getByTestId("karta").first()).toBeVisible();
  await expect(page.getByTestId("linia-wybranej")).toHaveCount(0);
  await page.goto(`/drzewo?osoba=${sampleId("p19")}`);
  const sheet = page.getByTestId("karta-osoby");
  await expect(sheet.getByRole("heading", { name: /Kazimierz Łęcki/ })).toBeVisible();
  await expect(sheet.getByTestId("dla-ciebie")).toHaveCount(0);
  // Rodzice, żona, dzieci — linie w kolorze wyróżnienia.
  await expect.poll(() => page.getByTestId("linia-wybranej").count()).toBeGreaterThan(2);
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath("linie.png") });

  await page.evaluate((me) => localStorage.setItem("drzewo:zacznij-ode-mnie", me), sampleId("p26"));
  await page.goto(`/drzewo?osoba=${sampleId("p19")}`);
  await expect(sheet.getByTestId("dla-ciebie")).toContainText("dziadek, ze strony ojca");
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath("dla-ciebie.png") });
  await sheet.getByRole("link", { name: /^Dla Ciebie: dziadek/ }).click();
  await expect(page).toHaveURL(new RegExp(`kto=${sampleId("p19")}&dla=${sampleId("p26")}`));
  await page.goto(`/drzewo?osoba=${sampleId("p26")}`);
  await expect(sheet.getByTestId("dla-ciebie")).toHaveText("To Ty");
});

test("karta osoby: pewność pokrewieństwa przy rodzicach, bez zapisu badacza", async ({ page }, info) => {
  const reasons = "(indeks, aktu nie widziałem (G:przykładowe,_Brzeźno,_zgony_1864/3); wiek rodzica przy urodzeniu ok. 33 lat; znany ślub rodziców)";
  const sql = e2eSql();
  await sql`update persons set bio = ${`Pewność pokrewieństwa: ojciec 75% ${reasons}; matka 60% ${reasons}\n\nKolejarz z Brzeźna (G:przykładowe,_Brzeźno,_zgony_1864/3).`} where id = ${sampleId("p19")}`;
  await sql.end();
  await login(page, VIEWER);
  await page.goto(`/drzewo?osoba=${sampleId("p19")}`);
  const sheet = page.getByTestId("karta-osoby");
  const badges = sheet.getByTestId("pewnosc");
  await expect(badges).toHaveCount(2);
  await expect(sheet.getByText("Kolejarz z Brzeźna.", { exact: true })).toBeVisible();
  await expect(sheet).not.toContainText("aktu nie widziałem");
  await expect(sheet).not.toContainText("G:");
  // Myszka: po najechaniu; telefon: po stuknięciu, drugie stuknięcie chowa.
  const father = sheet.getByRole("listitem").filter({ hasText: "75%" }).getByTestId("pewnosc");
  const phone = info.project.name === "telefon";
  await page.waitForTimeout(400);
  if (phone) await father.tap();
  else await father.hover();
  const tip = page.getByTestId("pewnosc-opis");
  await expect(tip).toContainText("Pewność pokrewieństwa: 75%");
  await expect(tip).toContainText("to ojciec tej osoby");
  await onScreen(page, "pewnosc-opis");
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath("pewnosc.png") });
  if (phone) await father.tap();
  else await page.mouse.move(5, 400);
  await expect(tip).toHaveCount(0);
  // Klawiatura: Escape chowa sam dymek, karta zostaje.
  if (!phone) {
    await sheet.getByRole("tab", { name: "Informacje" }).focus();
    for (let i = 0; i < 20 && !(await tip.isVisible()); i++) await page.keyboard.press("Tab");
    await expect(tip).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(tip).toHaveCount(0);
    await expect(sheet).toBeVisible();
  }
});

test("mapa: w miejscu osoby z ich zdarzeniami, skany z tego miejsca i szukanie", async ({ page }, info) => {
  await login(page, VIEWER);
  await page.goto("/mapa");
  await page.getByLabel("Szukaj miejsca").fill("parafia");
  await page.getByTestId("mapa-wyniki").getByRole("button").first().click();
  const place = page.getByTestId("mapa-miejsce");
  await expect(place.getByTestId("miejsce-podsumowanie").first()).toContainText(/osob|osób/);
  await expect(place.getByTestId("miejsce-pliki").getByRole("button", { name: /Metryka chrztu/ })).toBeVisible();
  const people = place.getByTestId("miejsce-osoby").first().locator(":scope > li");
  const all = await people.count();
  expect(all).toBeGreaterThan(5);
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath("miejsce.png") });
  await place.getByLabel("Szukaj w tym miejscu").fill("antoni jozef");
  await expect(people).toHaveCount(1);
  await expect(people.first()).toContainText("Antoni Józef Żółkiewski");
  await place.getByLabel("Szukaj w tym miejscu").fill("");
  await place.getByTestId("miejsce-pliki").getByRole("button", { name: /Metryka chrztu/ }).click();
  await expect(page.getByTestId("nakladka-tytul")).toContainText("Metryka chrztu");
  await page.keyboard.press("Escape");
  await noSideScroll(page);
});

test("fragmenty skanu: stuknięcie przybliża i zaznacza, drugie wraca; porównanie dwóch dokumentów", async ({ page }, info) => {
  await addRegions();
  await login(page, VIEWER);
  await page.goto("/galeria");
  await page.getByRole("button", { name: /Otwórz: Metryka chrztu/ }).click();
  const overlay = page.getByTestId("nakladka");
  const text = overlay.getByRole("button", { name: "Treść", exact: true });
  if ((await text.getAttribute("aria-pressed")) === "true") await text.click();
  const chips = overlay.getByTestId("fragmenty-skanu");
  await chips.getByRole("button", { name: "podpis księdza" }).click();
  const mark = overlay.getByTestId("zaznaczony-fragment");
  await expect(mark).toBeVisible();
  await page.waitForTimeout(500);
  const zoomed = await onScreen(page, "zaznaczony-fragment");
  expect(zoomed.width).toBeGreaterThan(page.viewportSize()!.width * 0.35); // przed przybliżeniem: 30% szerokości skanu
  await page.screenshot({ path: info.outputPath("fragment.png") });
  await chips.getByRole("button", { name: "nagłówek" }).click();
  await page.waitForTimeout(500);
  await onScreen(page, "zaznaczony-fragment");
  await chips.getByRole("button", { name: "nagłówek" }).click();
  await expect(mark).toHaveCount(0);
  // Podgląd niczego nie zmienia.
  await expect(overlay.getByRole("button", { name: "+ Zaznacz fragment" })).toHaveCount(0);

  await overlay.getByRole("button", { name: "Porównaj" }).click();
  const compare = overlay.getByTestId("porownanie");
  await page.screenshot({ path: info.outputPath("porownanie-wybor.png") });
  await compare.getByRole("button", { name: /Porównaj z: Zrzut ekranu/ }).click();
  const panes = compare.getByTestId("powiekszenie");
  await expect(panes).toHaveCount(2);
  for (const i of [0, 1]) {
    await expect.poll(() => panes.nth(i).locator("img").evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    const b = (await panes.nth(i).boundingBox())!;
    expect(b.width * b.height).toBeGreaterThan(page.viewportSize()!.width * page.viewportSize()!.height * 0.3);
  }
  // Każda strona powiększa się osobno.
  const shift = (i: number) => panes.nth(i).locator("div").first().evaluate((el) => (el as HTMLElement).style.transform);
  const right = await shift(1);
  await compare.getByRole("button", { name: "podpis księdza" }).click();
  await page.waitForTimeout(500);
  expect(await shift(1)).toBe(right);
  expect(await shift(0)).not.toContain("scale(1)");
  await page.screenshot({ path: info.outputPath("porownanie.png") });
  await compare.getByRole("button", { name: /Wybierz inny dokument zamiast: Zrzut/ }).click();
  await compare.getByRole("button", { name: /Porównaj z: Antoni i Rozalia/ }).click();
  await expect(compare.getByText(/Antoni i Rozalia z dziećmi/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(compare).toHaveCount(0);
  await expect(overlay.getByTestId("nakladka-tytul")).toContainText("Metryka chrztu");
  await page.keyboard.press("Escape");
  await expect(overlay).toHaveCount(0);
});

test("edycja: zaznaczenie fragmentu na skanie, zapis, cofnięcie i usunięcie", async ({ page }, info) => {
  await login(page, EDITOR);
  await page.getByRole("button", { name: "Edytuj", exact: true }).click();
  const who = page.getByRole("dialog", { name: "Jak podpisać Twoje zmiany?" });
  await who.getByLabel("Twoje imię").fill("Anna");
  await who.getByRole("button", { name: "Zaczynam edycję" }).click();
  await expect(page.getByRole("button", { name: "Zakończ edycję" })).toBeVisible();
  await page.goto(`/drzewo?osoba=${sampleId("p01")}`);
  const sheet = page.getByTestId("karta-osoby");
  await sheet.getByRole("tab", { name: /^Dokumenty/ }).click();
  await sheet.getByRole("button", { name: /Otwórz: Metryka chrztu/ }).click();
  const overlay = page.getByTestId("nakladka");
  const text = overlay.getByRole("button", { name: "Treść", exact: true });
  if ((await text.getAttribute("aria-pressed")) === "true") await text.click();
  await overlay.getByRole("button", { name: "+ Zaznacz fragment" }).click();
  await page.waitForTimeout(300);
  const img = overlay.getByTestId("powiekszenie").locator("img");
  const drag = async () => {
    const b = (await img.boundingBox())!;
    await page.mouse.move(b.x + b.width * 0.2, b.y + b.height * 0.3);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width * 0.5, b.y + b.height * 0.35, { steps: 4 });
    await page.mouse.move(b.x + b.width * 0.7, b.y + b.height * 0.4, { steps: 4 });
    await page.mouse.up();
  };
  await drag();
  await expect(overlay.getByTestId("rysowany-fragment")).toBeVisible();
  await overlay.getByRole("button", { name: "Zapisz fragment" }).click();
  await expect(overlay.getByRole("alert")).toContainText("Wpisz nazwę fragmentu");
  await overlay.getByLabel("Nazwa fragmentu").fill("imię ojca");
  await page.keyboard.press("ArrowLeft"); // strzałka w polu nie zmienia slajdu
  await page.screenshot({ path: info.outputPath("zaznaczanie.png") });
  await overlay.getByRole("button", { name: "Zapisz fragment" }).click();
  const chip = overlay.getByTestId("fragmenty-skanu").getByRole("button", { name: "imię ojca" });
  await expect(chip).toHaveAttribute("aria-pressed", "true");
  await page.waitForTimeout(500);
  await onScreen(page, "zaznaczony-fragment");

  const sql = e2eSql();
  const [saved] = await sql<{ rect: { x: number; y: number; w: number; h: number }; label: string }[]>`select rect, label from media_regions where media_id = ${METRYKA}`;
  expect(saved!.label).toBe("imię ojca");
  for (const [k, v] of Object.entries({ x: 0.2, y: 0.3, w: 0.5, h: 0.1 })) expect(Math.abs(saved!.rect[k as "x"] - v)).toBeLessThan(0.02);

  await overlay.getByRole("button", { name: "Usuń „imię ojca”" }).click();
  await overlay.getByRole("button", { name: "Usuń fragment" }).click();
  await expect(overlay.getByTestId("fragmenty-skanu")).toHaveCount(0);
  expect(await sql`select 1 from media_regions`).toHaveLength(0);
  // Esc przerywa zaznaczanie, dopiero drugi zamyka nakładkę.
  await overlay.getByRole("button", { name: "+ Zaznacz fragment" }).click();
  await page.keyboard.press("Escape");
  await expect(overlay.getByRole("button", { name: "+ Zaznacz fragment" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(overlay).toHaveCount(0);
  // Cofnięcie usunięcia: fragment wraca, karta pobiera go na nowo.
  // Sama baza to za mało: nakładka bierze fragmenty z karty, więc czekamy, aż karta pobierze dane po cofnięciu.
  const refreshed = page.waitForResponse((r) => r.url().endsWith(`/api/osoby/${sampleId("p01")}`));
  await page.getByRole("button", { name: /^Cofnij/ }).first().click();
  await expect.poll(async () => (await sql`select 1 from media_regions`).length).toBe(1);
  await (await refreshed).finished();
  await page.waitForTimeout(200);
  await sheet.getByRole("button", { name: /Otwórz: Metryka chrztu/ }).click();
  await expect(overlay.getByTestId("fragmenty-skanu")).toContainText("imię ojca");
  await sql.end();
});

test("opowieści na osi czasu: rozwinięcie, skan, przypis, paski życia, link z karty osoby", async ({ page }, info) => {
  await addStories();
  await login(page, VIEWER);
  await page.goto("/os-czasu");
  const cards = page.getByTestId("opowiesc");
  await expect(cards).toHaveCount(2);
  await expect(cards.first()).toContainText("1880");
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath("opowiesci.png") });
  await noSideScroll(page);
  await cards.first().getByRole("button", { name: "Czytaj całość: Kuźnia w Brzeźnie" }).click();
  await expect(cards.first().getByTestId("przypisy")).toContainText("Zapis zmyślony");
  await expect(cards.first().getByTestId("pliki-opowiesci").getByRole("button")).toHaveCount(1); // drugi plik nie jest w tekście
  await cards.first().getByRole("button", { name: /Otwórz: Metryka/ }).click();
  await expect(page.getByTestId("nakladka-tytul")).toContainText("Metryka chrztu");
  await page.keyboard.press("Escape");
  await page.screenshot({ path: info.outputPath("opowiesc-cala.png"), fullPage: true });
  await noSideScroll(page);

  await page.getByRole("navigation", { name: "Widok osi czasu" }).getByRole("link", { name: "Paski życia" }).click();
  await expect(page.getByTestId("pasek-zycia").first()).toBeVisible();
  await page.screenshot({ path: info.outputPath("paski.png") });

  await page.goto(`/drzewo?osoba=${sampleId("p01")}`);
  const section = page.getByTestId("opowiesci-osoby");
  await expect(section.getByRole("link")).toHaveCount(2);
  await section.getByRole("link", { name: /Kuźnia w Brzeźnie/ }).click();
  await expect(page).toHaveURL(/\/os-czasu#O1$/);
  await expect(cards.first().getByRole("button", { name: "Zwiń: Kuźnia w Brzeźnie" })).toBeVisible();
  // Przypis nie zwija opowieści.
  await cards.first().getByRole("link", { name: "Przypis 1", exact: true }).click();
  await expect(cards.first().getByTestId("przypisy")).toBeInViewport();
});

test("kronika: spis, rozdział ze skanami i przypisami, następny rozdział, zły adres", async ({ page }, info) => {
  await addStories();
  await login(page, VIEWER);
  await openMainMenu(page);
  await page.getByRole("navigation", { name: "Główne" }).getByRole("link", { name: "Kronika" }).click();
  const list = page.getByTestId("spis-rozdzialow").getByRole("link");
  await expect(list).toHaveCount(2);
  await page.screenshot({ path: info.outputPath("kronika.png") });
  await list.first().click();
  await expect(page).toHaveURL(/\/kronika\/R1$/);
  const chapter = page.getByTestId("rozdzial");
  await expect(chapter.getByRole("heading", { level: 1 })).toHaveText("Początki rodziny");
  await expect(chapter.getByRole("navigation", { name: "W tym rozdziale" }).getByRole("link")).toHaveCount(3);
  await expect(chapter).toContainText("<b>nie HTML</b>");
  await expect(chapter.getByTestId("przypisy").getByRole("listitem")).toHaveCount(2);
  await expect(chapter.getByTestId("przypisy").getByRole("link", { name: "example.org/akt" })).toHaveAttribute("href", "https://example.org/akt");
  const scan = chapter.locator("figure img").first();
  await scan.scrollIntoViewIfNeeded();
  await expect.poll(() => scan.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(1000);
  await page.screenshot({ path: info.outputPath("rozdzial.png"), fullPage: true });
  await noSideScroll(page);
  await chapter.getByRole("link", { name: /^Księga małżeństw parafii/ }).click();
  await expect(page.getByTestId("otworz-pdf")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("navigation", { name: "Sąsiednie rozdziały" }).getByRole("link", { name: /Wyjazdy/ }).click();
  await expect(page).toHaveURL(/\/kronika\/R2$/);
  await expect(page.getByRole("navigation", { name: "Sąsiednie rozdziały" }).getByRole("link")).toHaveCount(1);

  await page.goto("/kronika/R99");
  await expect(page.getByRole("heading", { name: "Nie ma takiej strony" })).toBeVisible();
});

test("klikalne źródła: dokument na miejscu, ciekawostka, strona www, kilka dokumentów z jednego źródła, notatka osoby", async ({ page }, info) => {
  await addStories();
  const sql = e2eSql();
  await sql`update media set source = 'Archiwum Przykładowe, sygn. 7' where id in (${sampleMediaId("m_zrzut")}, ${sampleMediaId("m_akt_slubu")})`;
  await sql`update media set source = 'Księga chrztów Brzeźno 1852', source_url = 'https://example.org/ksiega' where id = ${METRYKA}`;
  await sql`update persons set bio = 'Kowal, zob. C02 i **Księga chrztów Brzeźno 1852**.' where id = ${sampleId("p01")}`;
  const fact = async (n: number, number: string, body: string, source: string | null) => {
    await sql`insert into curiosities (id, number, body, source, certainty) values (${id(n)}, ${number}, ${body}, ${source}, 'pewne')`;
    await sql`insert into curiosity_persons (curiosity_id, person_id) values (${id(n)}, ${sampleId("p01")})`;
  };
  await fact(11, "C01", "Chrzest Antoniego. Zapis opisuje [akt 23](Księga chrztów Brzeźno 1852), zob. też O1 i C99.", "Księga chrztów Brzeźno 1852, akt 23; www.example.org/baza; relacja ustna");
  await fact(12, "C02", "Spis parafian. Wymienia rodzinę.", "Archiwum Przykładowe, sygn. 7");
  await sql.end();
  await login(page, VIEWER);
  await page.goto("/ciekawostki");
  const first = page.locator("#C01");
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath("zrodla.png") });
  await expect(first).toContainText("C99");
  await expect(first.getByRole("link", { name: "C99" })).toHaveCount(0);
  await expect(first.getByRole("link", { name: "www.example.org/baza" })).toHaveAttribute("href", "https://www.example.org/baza");
  await expect(first.getByRole("link", { name: "O1" })).toHaveAttribute("href", "/os-czasu#O1");
  // Nasz dokument otwiera się na miejscu; jego źródło prowadzi dalej, do strony www.
  await first.getByRole("link", { name: "Księga chrztów Brzeźno 1852" }).click();
  const overlay = page.getByTestId("nakladka");
  await expect(overlay.getByTestId("nakladka-tytul")).toContainText("Metryka chrztu");
  await expect(overlay.getByRole("link", { name: /Księga chrztów Brzeźno 1852/ })).toHaveAttribute("href", "https://example.org/ksiega");
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath("zrodlo-dokument.png") });
  await page.keyboard.press("Escape");
  await expect(overlay).toHaveCount(0);
  await expect(page).toHaveURL(/\/ciekawostki$/);
  await first.getByRole("link", { name: "akt 23" }).click();
  await expect(overlay.getByTestId("nakladka-tytul")).toContainText("Metryka chrztu");
  await page.keyboard.press("Escape");
  await noSideScroll(page);

  await page.locator("#C02").getByRole("link", { name: "Archiwum Przykładowe, sygn. 7" }).click();
  await expect(page).toHaveURL(/\/galeria\?szukaj=/);
  await expect(page.getByRole("button", { name: /^Otwórz:/ })).toHaveCount(2);
  // Ten sam odnośnik w nowej karcie: galeria od razu z otwartym plikiem, bez błędów w przeglądarce.
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(`/galeria?plik=${METRYKA}`);
  await expect(overlay.getByTestId("nakladka-tytul")).toContainText("Metryka chrztu");
  await page.waitForTimeout(300);
  expect(errors).toEqual([]);
  await page.goto("/galeria?plik=nie-ma&szukaj=a&szukaj=b");
  await expect(page.getByTestId("galeria-licznik")).toBeVisible();
  await expect(overlay).toHaveCount(0);

  await page.goto(`/drzewo?osoba=${sampleId("p01")}`);
  const sheet = page.getByTestId("karta-osoby");
  await sheet.getByText("Kowal, zob.").getByRole("link", { name: "Księga chrztów Brzeźno 1852" }).click();
  await expect(overlay.getByTestId("nakladka-tytul")).toContainText("Metryka chrztu");
  await page.keyboard.press("Escape");
  await expect(overlay).toHaveCount(0);
  await expect(sheet).toBeVisible(); // Esc zamyka tylko dokument
  await page.screenshot({ path: info.outputPath("zrodla-karta.png") });
  await sheet.getByText("Kowal, zob.").getByRole("link", { name: "C02" }).click();
  await expect(page).toHaveURL(/\/ciekawostki#C02$/);
  await expect(page.locator("#C02")).toBeInViewport();
});

test("ciekawostki: rodzina razem z pewnością, od najciekawszych, powrót do tej samej listy", async ({ page, isMobile }, info) => {
  const sql = e2eSql();
  const add = async (n: number, number: string, body: string, interest: number | null, certainty: string, ...who: string[]) => {
    await sql`insert into curiosities (id, number, body, certainty, interest) values (${id(n)}, ${number}, ${body}, ${certainty}, ${interest})`;
    for (const p of who) await sql`insert into curiosity_persons (curiosity_id, person_id) values (${id(n)}, ${sampleId(p)})`;
  };
  // p01 Żółkiewski, p19 Łęcki (żona z domu Żółkiewska — należy do obu rodzin).
  await add(1, "C01", "Drobiazg o Antonim.", 1, "pewne", "p01");
  await add(2, "C02", "Najlepsza historia Kazimierza.", 5, "pewne", "p19");
  await add(3, "C03", "Jeszcze nieoceniona.", null, "pewne", "p01");
  await add(4, "C04", "Domysł o Antonim, zob. C06.", 4, "prawdopodobne", "p01");
  await add(5, "C05", "Spis wsi.", 3, "pewne");
  for (let i = 6; i < 16; i++) await add(i, `C${String(i).padStart(2, "0")}`, `Wpis numer ${i}.`, 2, "do_sprawdzenia");
  await sql.end();
  await login(page, VIEWER);
  await page.goto("/ciekawostki");
  const numbers = () => page.getByTestId("lista-ciekawostek").locator(":scope > li").evaluateAll((els) => els.map((e) => e.id));
  expect((await numbers()).slice(0, 3)).toEqual(["C02", "C04", "C05"]);
  expect((await numbers()).at(-1)).toBe("C03");
  await expect(page.locator("#C02").getByRole("img", { name: "Ciekawość: 5 z 5" })).toBeVisible();
  const families = page.getByLabel("Rodzina");
  // Telefon: filtry pod przyciskiem, pierwsza ciekawostka od razu na ekranie.
  const filters = page.getByRole("button", { name: /^Filtry/ });
  if (isMobile) {
    await expect(families).toBeHidden();
    await expect(page.locator("#C02")).toBeInViewport({ ratio: 1 });
    await filters.click();
  } else await expect(filters).toBeHidden();
  await families.selectOption({ label: "Żółkiewski / Żółkiewska (4)" });
  await expect.poll(numbers).toEqual(["C02", "C04", "C01", "C03"]);
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath("ciekawostki-rodzina.png") });
  await noSideScroll(page);
  await page.getByRole("button", { name: /^pewne/ }).click();
  await expect.poll(numbers).toEqual(["C02", "C01", "C03"]);
  await page.getByLabel("Kolejność").selectOption({ label: "Kolejność: od najnowszych" });
  await expect.poll(numbers).toEqual(["C03", "C02", "C01"]);
  // Do karty osoby i z powrotem: ta sama rodzina, pewność i kolejność.
  await page.locator("#C01").getByRole("link", { name: /Antoni/ }).click();
  await expect(page.getByTestId("karta-osoby")).toBeVisible();
  await page.goBack();
  await expect.poll(numbers).toEqual(["C03", "C02", "C01"]);
  await expect(families).toHaveValue(/lkiewski/);
  if (isMobile) {
    await expect(page.getByText("Wybrane: Żółkiewski / Żółkiewska, pewne")).toBeVisible();
    await page.getByRole("button", { name: "Filtry (2)" }).click();
  }
  await page.getByRole("button", { name: /^wszystkie/ }).click();
  // Odwołanie do ciekawostki spoza rodziny: pełna lista przewinięta do niej, „wstecz” wraca do rodziny.
  await page.locator("#C04").getByRole("link", { name: "C06" }).click();
  await expect(page).toHaveURL(/\/ciekawostki#C06$/);
  await expect(page.locator("#C06")).toBeInViewport();
  await page.goBack();
  await expect.poll(numbers).toEqual(["C04", "C03", "C02", "C01"]);
  await families.selectOption({ label: "Łęcki / Łęcka (1)" });
  await expect.poll(numbers).toEqual(["C02"]);
  await page.goto("/ciekawostki?rodzina=niema&kolejnosc=zle&pewnosc=x");
  await expect(page.getByTestId("ciekawostki-licznik")).toHaveText("Razem: 15");
  if (isMobile) {
    await page.goto("/ciekawostki?pewnosc=pewne");
    await page.getByRole("button", { name: "Wyczyść" }).click();
    await expect(page.getByTestId("ciekawostki-licznik")).toHaveText("Razem: 15");
  }
});

test("bez opowieści: oś czasu od razu pokazuje paski życia, kronika mówi, że nic tu jeszcze nie ma", async ({ page }) => {
  await login(page, VIEWER);
  await page.goto("/os-czasu");
  await expect(page.getByTestId("pasek-zycia").first()).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Widok osi czasu" }).getByRole("link", { name: "Opowieści" })).toHaveCount(0);
  await page.goto("/kronika");
  await expect(page.getByText("Nie ma jeszcze żadnych rozdziałów.")).toBeVisible();
});
