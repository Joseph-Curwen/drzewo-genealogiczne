import { expect, test } from "@playwright/test";
import { sampleId } from "../../src/lib/seed";
import { login, openMainMenu, resetWithMedia, VIEWER } from "./helpers";

/*
  Widoki i wygoda dodane 29.12.2026: mapa w czasie, wykres potomków, rodzina w liczbach, kalendarz rocznic, karta rodziny,
  tło historyczne, link do widoku, szukanie wszystkiego, strzałki, większe litery, zgłoszenia, „Co nowego”, praca bez zasięgu.
  Tylko odczyt — wystarczy rola podglądu.
*/

// Wcześniejsze pliki testów (edycja, import) zostawiają dane przykładowe bez plików, a szukanie i „Co nowego” ich potrzebują.
test.beforeAll(resetWithMedia);

test("mapa w czasie: suwak lat, kto gdzie był, rok w adresie", async ({ page }) => {
  await login(page, VIEWER);
  await page.goto("/mapa");
  await page.getByRole("tab", { name: "W czasie" }).click();
  await expect(page).toHaveURL(/warstwa=czas/);
  await expect(page.getByTestId("suwak-lat")).toBeVisible();
  await page.getByRole("slider", { name: "Rok" }).fill("1930");
  await expect(page.getByTestId("rok-mapy")).toHaveText("1930");
  await expect(page).toHaveURL(/rok=1930/);
  const panel = page.getByTestId("mapa-czas");
  await expect(panel).toContainText("Rok 1930: 16 osób w 6 miejscach");
  await panel.getByRole("button", { name: /Zalesie/ }).click();
  await expect(panel.getByTestId("osoba-w-miejscu")).toHaveCount(6);
  await expect(panel.getByTestId("osoba-w-miejscu").first()).toContainText("tu od");

  // Adres z rokiem otwiera ten sam widok; przed pierwszym znanym zdarzeniem mapa jest pusta.
  await page.goto("/mapa?warstwa=czas&rok=1960");
  await expect(page.getByTestId("rok-mapy")).toHaveText("1960");
  await expect(page.getByTestId("mapa-czas")).toContainText("Rok 1960: 15 osób w 5 miejscach");
  await expect(page.getByRole("tab", { name: "W czasie" })).toHaveAttribute("aria-selected", "true");
});

test("wykres potomków: trzeci widok drzewa, osoba w środku z adresu, osoba bez dzieci zaznaczona u przodka", async ({ page }) => {
  await login(page, VIEWER);
  await page.getByTestId("przelacznik-widoku").getByRole("link", { name: "Potomkowie" }).click();
  await expect(page).toHaveURL(/\/potomkowie/);
  const chart = page.getByTestId("potomkowie");
  await expect(chart.getByTestId("srodek-wachlarza")).toBeVisible();
  await expect(chart.getByTestId("pole-wachlarza").first()).toBeAttached();
  await expect(page.getByTestId("przelacznik-widoku").getByRole("link", { name: "Potomkowie" })).toHaveAttribute("aria-current", "page");

  // Tomasz Łęcki: 16 potomków w 5 pokoleniach (część dwa razy — małżeństwo krewnych).
  await page.goto(`/potomkowie?osoba=${sampleId("p13")}`);
  await expect(page.getByTestId("wachlarz-osoba")).toHaveText("Tomasz Łęcki");
  await expect(chart.getByTestId("pole-wachlarza")).toHaveCount(21);
  await expect(chart.getByRole("button", { name: /Wojciech Łęcki, syn/ })).toBeAttached();

  // Osoba bez dzieci: wykres jej przodka, a ona zaznaczona.
  await page.goto(`/potomkowie?osoba=${sampleId("p26")}`);
  await expect(page.getByTestId("wachlarz-zastepczy")).toContainText("nie ma w drzewie wpisanych dzieci");
  await expect(chart.locator("path.wybrane").first()).toBeAttached();
});

test("rodzina w liczbach: kafle, wykresy z opisem po najechaniu, imię prowadzi do listy osób", async ({ page }) => {
  await login(page, VIEWER);
  await page.goto("/ciekawostki");
  await page.getByRole("navigation", { name: "Ciekawostki i liczby" }).getByRole("link", { name: "Rodzina w liczbach" }).click();
  await expect(page).toHaveURL(/\/ciekawostki\/liczby$/);
  await expect(page.getByRole("heading", { name: "Rodzina w liczbach" })).toBeVisible();
  await expect(page.getByTestId("kafle-liczb")).toContainText("Osoby w drzewie");
  await expect(page.getByTestId("kafle-liczb")).toContainText("37");

  const lives = page.getByRole("region", { name: "Jak długo żyli" });
  await expect(lives).toContainText("1850–1899");
  // Nic nie wystaje poza kartę (telefon): wartość przy słupku jest w całości na ekranie.
  const box = await lives.getByTestId("slupki").getByText(/\d+(,\d)? (rok|lata|lat|roku)/).first().boundingBox();
  expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await expect(page.getByRole("region", { name: "W którym miesiącu się rodzili" }).getByTestId("kolumny").getByRole("listitem")).toHaveCount(12);
  await expect(page.getByTestId("imiona-wieki")).toContainText("XIX wiek");

  const names = page.getByRole("region", { name: "Najczęstsze imiona męskie" });
  const first = names.getByRole("link").first();
  const name = (await first.getAttribute("aria-label"))!.split(":")[0];
  await first.click();
  await expect(page).toHaveURL(/\/osoby\?q=/);
  await expect(page.getByRole("searchbox").first()).toHaveValue(name);
});

test("kalendarz rocznic: najbliższe, miesiące od bieżącego, filtry", async ({ page }) => {
  await login(page, VIEWER);
  await page.goto("/os-czasu");
  await page.getByRole("navigation", { name: "Widok osi czasu" }).getByRole("link", { name: "Rocznice" }).click();
  await expect(page).toHaveURL(/widok=rocznice/);
  const calendar = page.getByTestId("kalendarz-rocznic");
  await expect(calendar.getByRole("heading", { name: "Kalendarz rocznic" })).toBeVisible();
  await expect(calendar.getByTestId("najblizsze-rocznice").getByRole("listitem")).toHaveCount(6);
  await expect(calendar.getByRole("navigation", { name: "Miesiące" }).getByRole("link")).toHaveCount(12);
  const all = await calendar.getByTestId("rocznica").count();
  expect(all).toBeGreaterThan(20);
  // 7 lutego 1875: ślub Antoniego i Marianny Żółkiewskich.
  const february = calendar.getByRole("region", { name: "Luty" });
  await expect(february).toContainText("rocznica ślubu (1875)");
  await calendar.getByRole("button", { name: "Śluby" }).click();
  await expect(february).not.toContainText("rocznica ślubu");
  expect(await calendar.getByTestId("rocznica").count()).toBeLessThan(all);
  await february.getByRole("link").first().click();
  await expect(page).toHaveURL(/\/drzewo\?osoba=/);
});

test("karta rodziny: małżonkowie, ślub, dzieci w tabeli; wejście z karty osoby i przejście do rodziny dziecka", async ({ page }) => {
  await login(page, VIEWER);
  await page.goto(`/drzewo?osoba=${sampleId("p01")}`);
  const card = page.getByTestId("karta-osoby");
  await card.getByRole("link", { name: "Karta rodziny ›" }).first().click();
  await expect(page).toHaveURL(new RegExp(`/rodzina/${sampleId("u01")}$`));
  const sheet = page.getByTestId("karta-rodziny");
  await expect(sheet.getByRole("heading", { level: 1 })).toHaveText("Antoni Józef Żółkiewski i Marianna Żółkiewska z d. Kowalczyk");
  await expect(sheet.getByTestId("karta-rodziny-osoba")).toHaveCount(2);
  await expect(sheet.getByTestId("karta-rodziny-osoba").first()).toContainText("Mąż");
  await expect(sheet.getByRole("region", { name: "Zdarzenia rodziny" })).toContainText("7 lutego 1875");
  await expect(sheet.getByTestId("dziecko-rodziny")).toHaveCount(2);
  // Dziecko z własną rodziną: link do jej karty.
  await sheet.getByTestId("dziecko-rodziny").first().getByRole("link").nth(1).click();
  await expect(page).toHaveURL(/\/rodzina\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId("karta-rodziny").getByRole("link", { name: "karta ich rodziny ›" }).first()).toBeVisible();

  await page.goto("/rodzina/00000000-0000-4000-8000-000000000000");
  await expect(page.getByText(/Nie ma takiej strony|nie znaleziono/i).first()).toBeVisible();
});

test("oś czasu rodziny: tło historyczne pod skalą lat, wyłączane i zapamiętane", async ({ page }) => {
  await login(page, VIEWER);
  await page.goto("/os-czasu");
  const backdrop = page.getByTestId("tlo-historyczne");
  await expect(backdrop).toContainText("I wojna światowa");
  await expect(backdrop).toContainText("Zabory");
  const toggle = page.getByRole("button", { name: "Tło historyczne" });
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await toggle.click();
  await expect(backdrop).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("pasek-zycia").first()).toBeVisible();
  await expect(page.getByTestId("tlo-historyczne")).toHaveCount(0);
});

test("link do widoku drzewa: odbiorca widzi to samo nazwisko i pokolenia, a na jego urządzeniu nic się nie zapisuje", async ({ page, browser }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "share", { value: undefined, configurable: true });
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async (text: string) => void ((window as unknown as { link: string }).link = text) }, configurable: true });
  });
  await login(page, VIEWER);
  await page.goto("/drzewo");
  await page.getByTestId("otworz-widok").click();
  await page.getByRole("dialog", { name: "Widok drzewa" }).getByRole("button", { name: /Łęcki \/ Łęcka/ }).click();
  await expect(page.getByTestId("pasek-widoku")).toContainText("Łęcki");
  await page.getByTestId("otworz-widok").click();
  const copy = page.getByTestId("link-widoku");
  await copy.click();
  await expect(copy).toHaveText("Skopiowano link ✓");
  const link = await page.evaluate(() => (window as unknown as { link: string }).link);
  expect(new URL(link).pathname).toBe("/drzewo");
  expect(new URL(link).searchParams.get("nazwisko")).toBeTruthy();

  // Ktoś inny, inne urządzenie: ten sam widok, bez zapisu.
  const other = await browser.newContext({ viewport: page.viewportSize()! });
  const second = await other.newPage();
  await login(second, VIEWER);
  await second.goto(link);
  await expect(second.getByTestId("pasek-widoku")).toContainText("Łęcki");
  expect(await second.evaluate(() => window.localStorage.getItem("drzewo:pokaz-tylko"))).toBeNull();
  // Wejście z menu = zwykłe drzewo.
  await second.getByTestId("pasek-widoku").getByRole("button", { name: "Pokaż wszystkich" }).click();
  await expect(second.getByTestId("pasek-widoku")).toHaveCount(0);

  // Pokolenia i kolory w adresie; osoba otwarta.
  const who = sampleId("p26");
  await second.goto(`/drzewo?osoba=${who}&pokolenia=${who}:1:0&kolory=${who}`);
  await expect(second.getByTestId("pasek-widoku")).toContainText("Piotr Łęcki");
  await expect(second.getByTestId("karta-osoby")).toContainText("Piotr Łęcki");
  // Telefon: legenda kolorów jest schowana pod kartą osoby (jak zawsze) — wystarczy, że jest.
  await expect(second.getByTestId("legenda-galezi")).toHaveCount(1);
  expect(await second.evaluate(() => window.localStorage.getItem("drzewo:pokolenia"))).toBeNull();
  expect(await second.evaluate(() => window.localStorage.getItem("drzewo:kolory-galezi"))).toBeNull();
  await other.close();
});

test("szukanie wszystkiego na drzewie: osoby, miejsca, dokumenty; ostatnio oglądane przy pustym polu", async ({ page }) => {
  await login(page, VIEWER);
  await page.goto(`/drzewo?osoba=${sampleId("p26")}`); // Piotr Łęcki — trafia do „ostatnio oglądanych”
  await expect(page.getByTestId("karta-osoby")).toContainText("Piotr Łęcki");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Szukaj osoby" }).click();
  const dialog = page.getByRole("dialog", { name: "Szukaj osoby" });
  const results = dialog.getByTestId("wyniki-szukania");
  await expect(results).toContainText("Ostatnio oglądane");
  await expect(results.getByRole("option")).toHaveText([/Piotr Łęcki/]);

  // Miejsce z danych przykładowych: osoby od razu, reszta po chwili — bez polskich znaków w zapytaniu.
  const box = dialog.getByRole("combobox");
  await box.fill("brzezno");
  await expect(results.locator('[data-rodzaj="miejsce"]').first()).toContainText("Brzeźno");
  await box.fill("metryka chrztu");
  await expect(results.locator('[data-rodzaj="plik"]').first()).toBeVisible();
  await box.fill("zzz brak");
  await expect(results).toContainText("Nic nie znaleziono.");

  await box.fill("brzezno");
  await results.locator('[data-rodzaj="miejsce"]').first().click();
  await expect(page).toHaveURL(/\/mapa\?szukaj=Brze/);
  await expect(page.getByRole("searchbox").first()).toHaveValue("Brzeźno");
});

test("strzałki na klawiaturze: od wybranej osoby do ojca, dziecka i sąsiada w wierszu", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "telefon", "klawiatura — komputer");
  await login(page, VIEWER);
  await page.goto(`/drzewo?osoba=${sampleId("p05")}`); // Jan Żółkiewski, syn Antoniego (p01) i Marianny
  const card = page.getByTestId("karta-osoby");
  await expect(card).toContainText("Jan Żółkiewski");
  // Karta jest w kodzie strony od razu, klawisze dopiero po uruchomieniu skryptów — pierwsze naciśnięcie mogłoby przepaść.
  // Powtórka nie szkodzi: Antoni nie ma w drzewie rodziców, więc kolejne ↑ zostaje przy nim.
  await expect(async () => {
    await page.keyboard.press("ArrowUp");
    await expect(card.getByRole("heading").first()).toContainText("Antoni Józef Żółkiewski", { timeout: 500 });
  }).toPass({ timeout: 10_000 });
  await expect(page).toHaveURL(new RegExp(`osoba=${sampleId("p01")}`));
  await page.keyboard.press("ArrowUp"); // rodziców Antoniego nie ma w drzewie — zostaje
  await expect(card.getByRole("heading").first()).toContainText("Antoni Józef Żółkiewski");
  await page.keyboard.press("ArrowDown");
  const child = await card.getByRole("heading").first().textContent();
  expect(child).not.toContain("Antoni Józef");
  await page.keyboard.press("ArrowRight");
  await expect(card.getByRole("heading").first()).not.toHaveText(child!);
  await page.keyboard.press("ArrowLeft");
  await expect(card.getByRole("heading").first()).toHaveText(child!);
  // W polu szukania strzałki należą do listy wyników.
  await page.keyboard.press("/");
  await page.getByRole("combobox", { name: "Szukaj osoby" }).fill("leokadia");
  await page.keyboard.press("ArrowDown");
  await expect(card.getByRole("heading").first()).toHaveText(child!);
});

test("większe litery: przełącznik „Aa” powiększa tekst strony, pasek górny zostaje, wybór zapamiętany", async ({ page }, testInfo) => {
  const phone = testInfo.project.name === "telefon";
  await login(page, VIEWER);
  await page.goto("/osoby");
  const size = (locator: ReturnType<typeof page.locator>) => locator.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  const row = page.getByRole("link", { name: /Żółkiewski/ }).first();
  const menu = page.locator("header").getByRole("button").first();
  const [before, barBefore] = [await size(row), await size(menu)];
  if (phone) await openMainMenu(page);
  await page.getByTestId("litery").filter({ visible: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-litery", "duze");
  expect((await size(row)) / before).toBeCloseTo(1.15, 1);
  expect(await size(menu)).toBe(barBefore);
  // Nic nie wystaje w bok.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-litery", "duze");
  if (phone) await openMainMenu(page);
  const toggle = page.getByTestId("litery").filter({ visible: true });
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await toggle.click();
  await expect(page.locator("html")).not.toHaveAttribute("data-litery", "duze");
  expect(await size(row)).toBe(before);
});

test("zgłoś błąd lub uzupełnienie: podgląd pisze z karty osoby, e-mail trafia do prowadzącego, w drzewie nic się nie zmienia", async ({ page }) => {
  const resend = process.env.E2E_RESEND_URL!;
  await login(page, VIEWER);
  await page.goto(`/drzewo?osoba=${sampleId("p05")}`);
  const card = page.getByTestId("karta-osoby");
  await card.getByTestId("zglos").click();
  const dialog = page.getByRole("dialog", { name: "Zgłoś błąd lub uzupełnienie" });
  await expect(dialog).toContainText("Jan Żółkiewski");
  // Pusty tekst nie wychodzi.
  const before = (await (await fetch(`${resend}/__ostatnia`)).json()).count as number;
  await dialog.getByRole("button", { name: "Wyślij" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Napisz, co trzeba poprawić");
  await dialog.getByLabel("Co trzeba poprawić albo dopisać?").fill("Jan urodził się w 1877, mam <b>metrykę</b>.");
  await dialog.getByLabel(/Twoje imię/).fill("Ania");
  await dialog.getByRole("button", { name: "Wyślij" }).click();
  await expect(page.getByTestId("zgloszenie-wyslane")).toContainText("Dziękujemy");

  const mail = await (await fetch(`${resend}/__ostatnia`)).json();
  expect(mail.count).toBe(before + 1);
  expect(mail.to).toEqual(["prowadzacy@example.com"]);
  expect(mail.subject).toBe("Drzewo genealogiczne: uwaga do osoby — Jan Żółkiewski");
  expect(mail.text).toContain("Jan urodził się w 1877, mam <b>metrykę</b>.");
  expect(mail.text).toContain(`/drzewo?osoba=${sampleId("p05")}`);
  expect(mail.text).toContain("Zgłasza: Ania · hasło: podgląd");
  expect(mail.html).toContain("&lt;b&gt;metrykę&lt;/b&gt;");

  // Drugie zgłoszenie od razu: odmowa, bez drugiej wiadomości; imię zapamiętane.
  await page.getByRole("button", { name: "Zamknij" }).last().click();
  await card.getByTestId("zglos").click();
  await expect(dialog.getByLabel(/Twoje imię/)).toHaveValue("Ania");
  await dialog.getByLabel("Co trzeba poprawić albo dopisać?").fill("Jeszcze jedno.");
  await dialog.getByRole("button", { name: "Wyślij" }).click();
  await expect(dialog.getByRole("alert")).toContainText("przed chwilą");
  expect((await (await fetch(`${resend}/__ostatnia`)).json()).count).toBe(before + 1);
});

test("co nowego: pasek na drzewie po przerwie, strona z dniami i znaczkiem „nowe”; pierwsza wizyta bez paska", async ({ page }) => {
  await login(page, VIEWER);
  await page.goto("/drzewo");
  await expect(page.getByRole("button", { name: "Szukaj osoby" })).toBeVisible();
  const notice = page.getByTestId("powiadomienie-nowosci");
  // Pierwsza wizyta na urządzeniu: wszystko byłoby „nowe”, więc paska nie ma — ale wizyta jest zapisana.
  await expect.poll(() => page.evaluate(() => window.localStorage.getItem("drzewo:wizyty"))).toContain('"prev":null');
  await expect(notice).toHaveCount(0);

  // Poprzednie wejście 80 dni temu → dziś nowa wizyta; dane przykładowe wczytano później.
  await page.evaluate(() => window.localStorage.setItem("drzewo:wizyty", JSON.stringify({ prev: null, cur: new Date(Date.now() - 80 * 24 * 3600 * 1000).toISOString() })));
  await page.reload();
  await expect(notice).toContainText(/\d+ os(oba|oby|ób)/);
  await notice.getByRole("link", { name: "Zobacz" }).click();
  await expect(page).toHaveURL(/\/ciekawostki\/nowosci\?od=/);
  const news = page.getByTestId("co-nowego");
  await expect(news.getByRole("heading", { name: "Co nowego", level: 1 })).toBeVisible();
  await expect(news.getByTestId("nowe-od-wizyty")).toContainText("przybyło");
  await expect(news.getByTestId("dzien-nowosci").first()).toContainText("nowe");
  await expect(news.getByTestId("dzien-nowosci").first()).toContainText("Nowe osoby");
  expect(await news.getByTestId("nowosc").count()).toBeGreaterThanOrEqual(12);
  // Zakładka w „Ciekawostkach”; bez `od` nie ma znaczków.
  await news.getByRole("navigation", { name: "Ciekawostki i liczby" }).getByRole("link", { name: "Co nowego" }).click();
  await expect(page).toHaveURL(/\/ciekawostki\/nowosci$/);
  await expect(news.getByTestId("nowe-od-wizyty")).toHaveCount(0);

  await news.getByTestId("nowosc").first().getByRole("link").click();
  await expect(page).toHaveURL(/\/(drzewo\?osoba=|galeria\?plik=|kronika|os-czasu|ciekawostki#)/);
  await page.goto("/drzewo");
  await expect(page.getByRole("button", { name: "Szukaj osoby" })).toBeVisible();
  await expect(notice).toHaveCount(0);
});

test("bez zasięgu: po włączeniu otwarte strony i karty działają bez sieci; ekran logowania czyści pamięć urządzenia", async ({ page, context }, testInfo) => {
  test.skip(testInfo.project.name !== "telefon", "przełącznik jest w menu telefonu i tabletu");
  const cached = () => page.evaluate(() => caches.has("drzewo-bez-zasiegu-v1"));
  await login(page, VIEWER);
  await page.goto("/osoby");
  // Dopóki nikt nie włączy, nic nie jest zapisywane i nie ma service workera.
  expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
  expect(await cached()).toBe(false);

  await openMainMenu(page);
  await page.getByTestId("bez-zasiegu").click();
  const dialog = page.getByTestId("okno-bez-zasiegu");
  await expect(dialog).toContainText("tego urządzenia");
  await dialog.getByRole("button", { name: "Włącz na tym urządzeniu" }).click();
  await expect(dialog).toContainText(/Zapisano [1-9]\d* głównych stron/, { timeout: 30_000 });
  await dialog.getByRole("button", { name: "Gotowe" }).click();
  // Karta osoby otwarta przy połączeniu — jej szczegóły trafiają do pamięci.
  await page.goto(`/drzewo?osoba=${sampleId("p05")}`);
  await expect(page.getByTestId("karta-osoby")).toContainText("30 stycznia 1876");

  await context.setOffline(true);
  await page.goto("/osoby");
  await expect(page.getByTestId("pasek-bez-zasiegu")).toContainText("zapisane na tym urządzeniu");
  await expect(page.getByRole("link", { name: /Żółkiewski/ }).first()).toBeVisible();
  await page.goto(`/drzewo?osoba=${sampleId("p05")}`);
  await expect(page.getByTestId("karta-osoby")).toContainText("30 stycznia 1876");
  // Strona, której nie było w pamięci: wyjaśnienie zamiast błędu przeglądarki.
  await page.goto("/pokrewienstwo");
  await expect(page.getByRole("heading", { name: "Brak połączenia z internetem" })).toBeVisible();

  await context.setOffline(false);
  await page.goto("/osoby");
  await expect(page.getByTestId("pasek-bez-zasiegu")).toHaveCount(0);
  expect(await cached()).toBe(true);
  await page.locator("header").getByRole("button", { name: "Wyloguj" }).click();
  await expect(page).toHaveURL(/\/logowanie/);
  await expect.poll(cached).toBe(false);
  // …i nie wraca: ekran logowania korzysta tylko z pamięci plików wyglądu.
  await page.reload();
  await expect(page.getByLabel("Hasło")).toBeVisible();
  expect(await cached()).toBe(false);
});
