import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { resetStatement, seedStatements } from "../../src/lib/seed";
import { adminSession, e2eSql, openMainMenu } from "./helpers";

/*
  E9 — wysyłanie z folderu badań całą drogą: klucz z panelu administratora → prawdziwy program `drzewo-wyslij.py`
  (Python) → `/api/wysylanie/*` → magazyn → strona. Folder i rodzina są fikcyjne.
*/

let root: string;
test.beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "folder-badan-"));
  const sql = e2eSql();
  await sql.unsafe(resetStatement());
  await sql.end();
});
test.afterEach(async () => {
  await rm(root, { recursive: true, force: true });
  const sql = e2eSql();
  await sql.begin(async (tx) => {
    await tx.unsafe(resetStatement());
    for (const s of seedStatements()) await tx.unsafe(s);
  });
  await sql.end();
});

const uid = (n: number) => `${String(n).padStart(8, "0")}000040008000000000000000`;
async function writeFolder(o: { nick?: string } = {}) {
  const f = path.join(root, "badania");
  await mkdir(path.join(f, "zrodla/skany"), { recursive: true });
  const ged = [
    "0 HEAD", "1 CHAR UTF-8", "1 GEDC", "2 VERS 5.5.1",
    "0 @I1@ INDI", `1 _UID ${uid(1)}`, "1 NAME Jan /Testowy/", ...(o.nick ? [`2 NICK ${o.nick}`] : []), "1 SEX M", "1 BIRT", "2 DATE 12 MAR 1885", "2 PLAC Brzeźno",
    "0 @I2@ INDI", `1 _UID ${uid(2)}`, "1 NAME Ewa /Próbna/", "1 SEX F",
    "0 @F1@ FAM", `1 _UID ${uid(9)}`, "1 HUSB @I1@", "1 WIFE @I2@", "0 TRLR",
  ];
  await writeFile(path.join(f, "rodzina.ged"), "\uFEFF" + ged.join("\r\n"));
  // „ż” zapisane rozłożone, jak na Macu — program ma to ujednolicić.
  await sharp({ create: { width: 800, height: 1100, channels: 3, background: "#d8c39a" } }).jpeg().toFile(path.join(f, "zrodla/skany", "księga ż.jpg".normalize("NFD")));
  await sharp({ create: { width: 900, height: 600, channels: 3, background: "#9ab0d8" } }).png().toFile(path.join(f, "zrodla/skany/akt.png"));
  await writeFile(path.join(f, "zrodla/kronika.pdf"), Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(5_000_000, 32)]));
  await writeFile(
    path.join(f, "pliki.csv"),
    `nazwa pliku;_UID osób;rodzaj;data;opis;źródło;adres www\nzrodla/skany/akt.png;${uid(1)}|${uid(2)};dokument;1885;"Akt Jana; odpis";USC Brzeźno;https://example.org/akt\nzrodla/skany/księga ż.jpg;;dokument;;Przejrzana księga;;\nzrodla/kronika.pdf;${uid(1)};dokument;;Kronika;;\n`,
  );
  await writeFile(path.join(f, "ciekawostki.csv"), `stały numer;_UID osoby;treść;źródło;pewność;ciekawość\nC01;${uid(1)};Kowal z Brzeźna. Prowadził kuźnię, zob. C02.;Kronika;pewne;4\nC02;;Spis z 1900 roku. Wymienia kuźnię.;;do sprawdzenia;5\n`);
  await writeFile(path.join(f, "tresci.csv"), `nazwa pliku;treść;tłumaczenie\r\nzrodla/skany/księga ż.jpg;"Anno 1885\r\nnatus est";"Roku 1885\r\nurodził się"\r\n`);
  await writeFile(path.join(f, "fragmenty.csv"), `nazwa pliku;nazwa fragmentu;x;y;szerokość;wysokość\nzrodla/skany/akt.png;podpis księdza;60,5;80;30;10\n`);
  await writeFile(path.join(f, "opowiesci.csv"), `stały numer;rodzaj;data;tytuł;treść;_UID osób;pliki;źródło;pewność\nO1;opowieść;1885;Kuźnia;"Jan miał kuźnię.\r\n\r\n[plik 1]";${uid(1)};zrodla/skany/akt.png;zrodla/skany/akt.png, zob. C01;pewne\n`);
  await writeFile(path.join(f, "wycofane.csv"), "stary _UID;nowy _UID;data\n");
  return f;
}

test("klucz, sprawdzenie, wysłanie, poprawka rodziny, konflikt i pobranie", async ({ page, context, baseURL }, info) => {
  test.setTimeout(90_000);
  const folder = await writeFolder();
  const keyFile = path.join(root, "drzewo-klucz.txt");
  const run = (...args: string[]) =>
    new Promise<{ code: number; out: string }>((resolve) =>
      execFile("python3", ["public/drzewo-wyslij.py", args[0]!, "--folder", folder, ...args.slice(1)], { env: { ...process.env, DRZEWO_STRONA: baseURL!, DRZEWO_KLUCZ_PLIK: keyFile, PYTHONDONTWRITEBYTECODE: "1" } }, (e, stdout, stderr) =>
        resolve({ code: e ? 1 : 0, out: stdout + stderr }),
      ),
    );

  await adminSession(context, baseURL!);
  await page.goto("/admin");
  const panel = page.getByTestId("wysylanie");
  await panel.getByRole("button", { name: "Utwórz klucz" }).click();
  const [download] = await Promise.all([page.waitForEvent("download"), panel.getByRole("button", { name: "Pobierz drzewo-klucz.txt" }).click()]);
  await download.saveAs(keyFile);
  const key = (await readFile(keyFile, "utf8")).trim();

  const check = await run("sprawdz");
  expect(check.out).toContain("osoby: nowe 2");
  expect(check.out).toContain("do wgrania plików: 3");
  expect(check.out).not.toContain(key);
  const code = /--kod ([0-9a-f]{16})/.exec(check.out)![1]!;
  expect((await run("wyslij")).out).toContain("Najpierw „sprawdz”");
  const sent = await run("wyslij", "--kod", code);
  expect(check.out).not.toContain("Źródła bez odnośnika");
  expect(sent.out).toContain("Na stronie jest teraz: osoby 2, rodziny 1, pliki 3, ciekawostki 2, przepisane dokumenty 1, fragmenty skanów 1, opowieści i rozdziały 1");
  expect((await run("sprawdz")).out).toContain("strona jest zgodna z folderem");

  // Strona: ciekawostki, galeria z archiwum, karta osoby.
  await page.goto("/drzewo");
  await openMainMenu(page);
  await page.getByRole("link", { name: "Ciekawostki" }).click();
  await expect(page.getByTestId("ciekawostki-licznik")).toHaveText("Razem: 2");
  await expect(page.getByTestId("lista-ciekawostek").locator(":scope > li").first()).toHaveAttribute("id", "C02"); // ocena 5 przed 4
  await page.getByLabel("Szukaj w ciekawostkach").fill("kronika");
  await expect(page.getByTestId("lista-ciekawostek").getByRole("listitem")).toHaveCount(1);
  await page.getByRole("link", { name: "C02" }).click();
  await expect(page.locator("#C02")).toBeInViewport();
  await page.screenshot({ path: info.outputPath("ciekawostki.png") });
  // Źródło „Kronika” to podpis pliku z folderu — prowadzi do niego.
  await page.locator("#C01").getByRole("link", { name: "Kronika", exact: true }).click();
  await expect(page.getByTestId("nakladka-tytul")).toHaveText("Kronika");
  await page.keyboard.press("Escape");
  // Opowieść ze skanem, źródło ze ścieżki pliku pokazane jako podpis dokumentu.
  await page.goto("/os-czasu#O1");
  await expect(page.getByTestId("opowiesc")).toContainText("Źródło: Akt Jana; odpis, zob. C01");
  await page.goto("/galeria");
  await expect(page.getByTestId("galeria-licznik")).toHaveText("Zdjęcia i dokumenty: 2");
  await page.screenshot({ path: info.outputPath("galeria.png") });
  await page.getByRole("button", { name: /^Otwórz: Akt Jana/ }).click();
  await expect(page.getByRole("link", { name: /Otwórz źródło w internecie/ })).toHaveAttribute("href", "https://example.org/akt");
  await page.getByTestId("fragmenty-skanu").getByRole("button", { name: "podpis księdza" }).click();
  await expect(page.getByTestId("zaznaczony-fragment")).toBeVisible();
  await page.keyboard.press("Escape");
  // Trafienie w treści dokumentu z archiwum — z zakładki „Rodzina” prowadzi do niego link.
  await page.getByLabel("Szukaj w galerii").fill("urodzil sie");
  await page.getByRole("button", { name: "Pokaż też pasujące z archiwum (1)" }).click();
  await expect(page.getByTestId("urywek")).toContainText("Roku 1885 urodził się");
  await page.getByRole("button", { name: /Archiwum/ }).click();
  await expect(page.getByRole("button", { name: "Otwórz: Przejrzana księga" })).toBeVisible();
  await page.goto(`/drzewo?osoba=00000001-0000-4000-8000-000000000000`);
  await expect(page.getByTestId("ciekawostki-osoby")).toContainText("Kowal z Brzeźna.");
  await expect(page.getByTestId("ciekawostki-osoby")).toContainText("pewne");
  await page.screenshot({ path: info.outputPath("karta.png") });
  await page.goto("/admin");
  await panel.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("panel.png") });

  // Rodzina poprawia przydomek, folder ma inny → konflikt; decyzja „strona”.
  const sql = e2eSql();
  await sql`update persons set nickname = 'Janek' where surname = 'Testowy'`;
  await sql.end();
  await writeFolder({ nick: "Jasiek" });
  const conflict = await run("sprawdz");
  const id = /\[([0-9a-f]{8})\] Jan Testowy, przydomek: na stronie „Janek”, w folderze „Jasiek”/.exec(conflict.out)![1]!;
  const decided = ["--konflikt", `${id}=strona`];
  const settled = (await run("sprawdz", ...decided)).out;
  expect(settled).toContain("nic — strona jest zgodna z folderem");
  expect((await run("wyslij", ...decided, "--kod", /--kod ([0-9a-f]{16})/.exec(settled)![1]!)).out).toContain("Gotowe");
  expect((await run("sprawdz")).out).not.toContain("KONFLIKTY");

  const fetched = await run("pobierz");
  expect(fetched.code).toBe(0);
  expect((await readdir(path.join(folder, "ze-strony"))).sort()).toEqual(["drzewo.ged", "drzewo.json", "ostatnie-sprawdzenie.json", "pliki", "pliki-rodziny.csv", "zmiany-rodziny.csv"]);
  expect(await readFile(path.join(folder, "ze-strony/zmiany-rodziny.csv"), "utf8")).toContain('"zmienione";"Jan Testowy";"przydomek";"Jasiek";"Janek"');

  await page.goto("/admin");
  await panel.getByRole("button", { name: "Wyłącz klucz" }).click();
  await expect(page.getByTestId("wysylanie-stan")).toContainText("brak");
  expect((await run("sprawdz")).out).toContain("Klucz jest nieprawidłowy albo wyłączony");
});

test("bez klucza nie ma dostępu", async ({ request }) => {
  for (const [method, url] of [["post", "sprawdz"], ["post", "zapisz"], ["post", "adres"], ["put", "plik"], ["get", "ze-strony"], ["get", "pobierz/x"]] as const) {
    expect((await request[method](`/api/wysylanie/${url}`)).status()).toBe(401);
  }
});
