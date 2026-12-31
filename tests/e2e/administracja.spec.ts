import { expect, test } from "@playwright/test";
import { adminSession, e2eSql, EDITOR, login } from "./helpers";

/*
  E7 — panel administratora: kopia zapasowa e-mailem (atrapa Resend, tests/support/fake-resend.mjs), dziennik logowań
  (udane i nieudane próby, inne zdarzenia), tryb tylko do odczytu (edycja znika dla roli „edycja”, serwer odrzuca zapis).
*/

test.afterEach(async () => {
  const sql = e2eSql();
  await sql`delete from settings where key = 'read_only_mode'`;
  // Nieudane próby z tych testów nie mogą zablokować logowania w kolejnych (limit 5 na IP / 15 min).
  await sql`delete from login_attempts where success = false`;
  await sql.end();
});

test("kopia zapasowa na e-mail: JSON + GEDCOM w załącznikach, wpis w dzienniku", async ({ page, context, baseURL }) => {
  await adminSession(context, baseURL!);
  await page.goto("/admin");
  const form = page.getByTestId("kopia-email");
  await expect(form).toContainText("prowadzacy@example.com");
  const before = (await (await fetch(`${process.env.E2E_RESEND_URL}/__ostatnia`)).json()).count as number;
  await form.getByRole("button", { name: "Wyślij kopię na e-mail" }).click();
  await expect(form.getByText(/Wysłano kopię na prowadzacy@example\.com \(osoby: 37/)).toBeVisible();

  const mail = await (await fetch(`${process.env.E2E_RESEND_URL}/__ostatnia`)).json();
  expect(mail.count).toBe(before + 1);
  expect(mail.to).toEqual(["prowadzacy@example.com"]);
  expect(mail.subject).toContain("kopia zapasowa");
  const names = mail.attachments.map((a: { filename: string }) => a.filename);
  expect(names).toHaveLength(2);
  expect(names[0]).toMatch(/^drzewo-\d{4}-\d{2}-\d{2}\.json$/);
  expect(names[1]).toMatch(/\.ged$/);
  const json = JSON.parse(Buffer.from(mail.attachments[0].content, "base64").toString("utf8"));
  expect(json.persons).toHaveLength(37);
  expect(Buffer.from(mail.attachments[1].content, "base64").toString("utf8")).toContain("1 NAME Antoni Józef /Żółkiewski/");

  // Drugie kliknięcie od razu — bez drugiej wiadomości.
  await form.getByRole("button", { name: "Wyślij kopię na e-mail" }).click();
  await expect(form.getByText(/wysłana przed chwilą/)).toBeVisible();
  expect((await (await fetch(`${process.env.E2E_RESEND_URL}/__ostatnia`)).json()).count).toBe(before + 1);

  await page.getByRole("link", { name: "Otwórz dziennik logowań" }).click();
  await expect(page.getByRole("heading", { name: "Dziennik logowań", level: 1 })).toBeVisible();
  await expect(page.getByTestId("lista-zdarzen")).toContainText("Kopia zapasowa wysłana e-mailem (osoby: 37)");
});

test("dziennik logowań: nieudana próba i udane logowanie edycji", async ({ page, context, baseURL, browser }) => {
  const other = await browser.newContext();
  const guest = await other.newPage();
  await guest.goto(`${baseURL}/logowanie`);
  await guest.getByLabel("Hasło").fill("zupełnie złe hasło");
  await guest.getByRole("button", { name: "Wejdź" }).click();
  await expect(guest.getByText("Nieprawidłowe hasło.")).toBeVisible();
  await login(guest, EDITOR);
  await other.close();

  await adminSession(context, baseURL!);
  await page.goto("/admin");
  await expect(page.getByTestId("podsumowanie-logowan")).toContainText(/Nieudane próby w ostatnich 24 h: [1-9]/);
  await page.goto("/admin/dziennik");
  const list = page.getByTestId("lista-logowan");
  await expect(list.locator("li").first()).toContainText("Edycja");
  await page.getByRole("link", { name: "Tylko nieudane" }).click();
  await expect(page).toHaveURL(/pokaz=nieudane/);
  await expect(list.locator("li").first()).toContainText("Nieudane — złe hasło");
  await expect(list).not.toContainText("Edycja");
});

test("tryb tylko do odczytu: edycja znika dla roli „edycja”, serwer odrzuca zapis, administrator dalej może", async ({
  page,
  context,
  baseURL,
  browser,
}) => {
  await adminSession(context, baseURL!);
  await page.goto("/admin");
  const box = page.getByTestId("tryb-odczytu");
  await expect(box.getByTestId("tryb-odczytu-stan")).toContainText("wyłączony");
  await box.getByRole("button", { name: "Włącz tryb tylko do odczytu" }).click();
  await expect(box.getByTestId("tryb-odczytu-stan")).toContainText("włączony");
  await expect(page.getByText("Strona jest w trybie tylko do odczytu.")).toBeVisible();
  // Administrator nadal widzi „Edytuj”.
  await expect(page.getByRole("button", { name: "Edytuj", exact: true })).toBeVisible();

  const other = await browser.newContext();
  const editor = await other.newPage();
  await login(editor, EDITOR);
  await expect(editor.getByText("Strona jest w trybie tylko do odczytu.")).toBeVisible();
  await expect(editor.getByRole("button", { name: "Edytuj", exact: true })).toHaveCount(0);
  const csrf = await editor.locator('meta[name="csrf-token"]').getAttribute("content");
  const res = await editor.request.post("/api/zmiany", {
    headers: { origin: baseURL!, "x-csrf-token": csrf! },
    data: { changes: [{ entity: "person", op: "create", data: { givenNames: ["Próba"], surname: "Odczytu", sex: "N" } }] },
  });
  expect(res.status()).toBe(403);
  expect((await res.json()).error).toContain("tylko do odczytu");
  await other.close();

  await box.getByRole("button", { name: "Wyłącz tryb tylko do odczytu" }).click();
  await expect(box.getByTestId("tryb-odczytu-stan")).toContainText("wyłączony");
  await page.goto("/admin/dziennik");
  await expect(page.getByTestId("lista-zdarzen")).toContainText("Wyłączono tryb tylko do odczytu");
  await expect(page.getByTestId("lista-zdarzen")).toContainText("Włączono tryb tylko do odczytu");
});

for (const role of ["administrator", "edycja"] as const) {
  test(`pasek górny (${role}) mieści się w jednym wierszu, także w trybie edycji`, async ({ page, context, baseURL }, info) => {
    test.skip(info.project.name !== "komputer", "na telefonie menu jest pod przyciskiem");
    if (role === "administrator") await adminSession(context, baseURL!);
    else await login(page, EDITOR);
    await page.goto("/osoby");
    const height = () => page.locator("header").first().evaluate((el) => el.getBoundingClientRect().height);
    /** Wolne miejsce w pasku: na części komputerów litery są dopasowywane do pikseli i cały pasek jest o ok. 20–35 px szerszy. */
    const spare = () =>
      page.locator("header > div").first().evaluate((row) => {
        const css = getComputedStyle(row);
        const used = [...row.children].reduce((sum, el) => sum + el.getBoundingClientRect().width, parseFloat(css.columnGap) * (row.children.length - 1));
        return row.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight) - used;
      });
    const check = async () => {
      // Windows: pasek przewijania zabiera 17 px szerokości.
      await page.addStyleTag({ content: "html { padding-right: 17px }" });
      for (const width of [1024, 1279, 1280, 1399, 1400, 1440, 1471, 1472, 1536, 1679, 1680, 1920]) {
        await page.setViewportSize({ width, height: 500 });
        expect(await height(), `szerokość ${width}`).toBeLessThan(70);
        expect(await spare(), `zapas przy szerokości ${width}`).toBeGreaterThan(process.env.GITHUB_ACTIONS ? 35 : 55); // na GitHubie litery są już szersze o ok. 20 px
      }
    };
    await check();
    await page.screenshot({ path: info.outputPath("pasek.png") });
    await page.evaluate(() => sessionStorage.setItem("drzewo:tryb-edycji", "1"));
    await page.reload();
    await expect(page.getByRole("button", { name: "Zakończ edycję" })).toBeVisible();
    await check();
    await page.setViewportSize({ width: 1280, height: 500 });
    await page.screenshot({ path: info.outputPath("pasek-edycja.png") });
  });
}
