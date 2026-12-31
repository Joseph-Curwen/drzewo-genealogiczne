// Generuje zastępcze pliki przykładowe (E4) do src/lib/seed/pliki/: rysunki z napisem „przykładowe”,
// bez zdjęć prawdziwych osób. Uruchamiane raz (wynik jest w repo): node scripts/gen-sample-media.mjs
// Wymaga Playwright z Chromium (PW_CHROMIUM_PATH, jeśli przeglądarka jest w innym miejscu).
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const OUT = "src/lib/seed/pliki";
mkdirSync(OUT, { recursive: true });

const SEPIA = "background: radial-gradient(ellipse at 50% 40%, #e9dcc3 0%, #cbb48d 60%, #8f774f 100%);";
const LABEL = (t) =>
  `<div style="position:absolute;left:0;right:0;bottom:28px;text-align:center;font:600 30px Inter,sans-serif;letter-spacing:6px;color:rgba(60,45,25,.55)">${t}</div>`;

/** Sylwetka (głowa + ramiona) — x,y = środek głowy, r = promień głowy. */
const person = (x, y, r, tone = "#5a4630") => `
  <div style="position:absolute;left:${x - r}px;top:${y - r}px;width:${2 * r}px;height:${2 * r * 1.15}px;border-radius:50%;background:${tone}"></div>
  <div style="position:absolute;left:${x - r * 2.1}px;top:${y + r * 1.2}px;width:${r * 4.2}px;height:${r * 5}px;border-radius:${r * 2}px ${r * 2}px 0 0;background:${tone}"></div>`;

const scenes = {
  "portret-antoni": {
    w: 1000,
    h: 1300,
    html: `<div style="position:relative;width:1000px;height:1300px;overflow:hidden;${SEPIA}">
      <div style="position:absolute;inset:60px;border-radius:50%;box-shadow:inset 0 0 160px 60px rgba(70,50,25,.55)"></div>
      ${person(500, 520, 150, "#4b3a26")}
      <div style="position:absolute;left:0;right:0;top:120px;text-align:center;font:600 30px Inter,sans-serif;letter-spacing:6px;color:rgba(60,45,25,.6)">PORTRET PRZYKŁADOWY</div></div>`,
  },
  rodzinne: {
    w: 1600,
    h: 1100,
    html: `<div style="position:relative;width:1600px;height:1100px;overflow:hidden;${SEPIA}">
      <div style="position:absolute;left:0;right:0;bottom:0;height:300px;background:rgba(90,70,40,.25)"></div>
      ${person(430, 330, 85)}${person(760, 360, 80, "#64503a")}${person(1060, 520, 62, "#6e5a40")}${person(1300, 560, 55, "#7a6448")}
      ${LABEL("ZDJĘCIE RODZINNE — PRZYKŁADOWE")}</div>`,
  },
  nagrobek: {
    w: 1200,
    h: 1600,
    html: `<div style="position:relative;width:1200px;height:1600px;overflow:hidden;background:linear-gradient(#b9c6cf 0%,#dfe5e8 55%,#7f9468 55%,#5f7550 100%)">
      <div style="position:absolute;left:530px;top:180px;width:140px;height:520px;background:#8d8f90;border-radius:8px"></div>
      <div style="position:absolute;left:400px;top:300px;width:400px;height:120px;background:#8d8f90;border-radius:8px"></div>
      <div style="position:absolute;left:300px;top:640px;width:600px;height:620px;background:#9a9c9d;border-radius:24px 24px 6px 6px;box-shadow:0 20px 40px rgba(0,0,0,.25)">
        <div style="margin-top:110px;text-align:center;font:600 46px 'DejaVu Serif',serif;color:#3d3f40;line-height:1.5">Ś.P.<br>ANTONI<br>ŻÓŁKIEWSKI<br><span style="font-size:38px">1852 – 1921</span></div>
      </div>
      <div style="position:absolute;left:220px;top:1240px;width:760px;height:110px;background:#86888a;border-radius:6px"></div>
      ${LABEL("NAGROBEK — ZDJĘCIE ZASTĘPCZE")}</div>`,
  },
  "metryka-chrztu": {
    w: 1800,
    h: 2400,
    html: `<div style="position:relative;width:1800px;height:2400px;overflow:hidden;background:#efe4cc;font-family:'DejaVu Serif',serif;color:#3b2f22">
      <div style="position:absolute;inset:80px;border:4px double #8a7556"></div>
      <div style="position:absolute;top:180px;left:0;right:0;text-align:center;font-size:64px">Akt chrztu nr 23</div>
      <div style="position:absolute;top:280px;left:0;right:0;text-align:center;font-size:40px">Parafia św. Wojciecha w Brzeźnie · 1852</div>
      <div style="position:absolute;top:420px;left:200px;right:200px;font-size:42px;line-height:2.1;font-style:italic">
        Działo się we wsi Brzeźno dnia czternastego marca roku tysiąc osiemset pięćdziesiątego drugiego.
        Stawił się Wojciech Żółkiewski, rolnik, i okazał nam dziecię płci męskiej, urodzone dnia dwunastego marca,
        któremu na chrzcie świętym nadano imiona Antoni Józef. Rodzicami chrzestnymi byli…
      </div>
      <div style="position:absolute;bottom:260px;left:0;right:0;text-align:center;font:600 44px Inter,sans-serif;letter-spacing:6px;color:#a2402f">
        DOKUMENT ZASTĘPCZY — FIKCYJNY
      </div></div>`,
  },
  "zrzut-bazy": {
    w: 1440,
    h: 900,
    html: `<div style="width:1440px;height:900px;background:#f4f6f8;font-family:Inter,sans-serif;color:#1d2433">
      <div style="height:80px;background:#2b4a6f;color:#fff;display:flex;align-items:center;padding:0 40px;font-size:30px;font-weight:600">Przykładowa baza genealogiczna (fikcyjna)</div>
      <div style="padding:40px;font-size:26px">Wyniki wyszukiwania: <b>Żółkiewski</b>, parafia Brzeźno</div>
      <table style="margin:0 40px;border-collapse:collapse;font-size:24px;width:1360px;background:#fff">
        <tr style="background:#dfe6ee"><th style="padding:16px;text-align:left">Imię i nazwisko</th><th style="text-align:left">Data urodzenia</th><th style="text-align:left">Miejsce</th><th style="text-align:left">Akt</th><th style="text-align:left">Ojciec</th></tr>
        <tr style="background:#fff7d6"><td style="padding:16px">Jan Żółkiewski</td><td>30.01.1876</td><td>Brzeźno</td><td>7/1876</td><td>Antoni</td></tr>
        <tr><td style="padding:16px">Marianna Żółkiewska</td><td>—</td><td>Brzeźno</td><td>31/1877</td><td>Antoni</td></tr>
      </table>
      <div style="margin:60px 40px;font-size:22px;color:#a2402f;font-weight:600;letter-spacing:3px">ZRZUT EKRANU ZASTĘPCZY — DANE FIKCYJNE</div></div>`,
  },
};

const PDF_PAGES = [
  ["Księga małżeństw", "Parafia św. Wojciecha w Brzeźnie · rok 1875", "Strona tytułowa (dokument przykładowy, fikcyjny)."],
  [
    "Akt nr 14 · 7 lutego 1875",
    "Antoni Józef Żółkiewski, lat 22, rolnik, i Marianna z Kowalczyków, lat 20",
    "Działo się we wsi Brzeźno… Zapowiedzi ogłoszono w trzy kolejne niedziele. Świadkowie: Wojciech Żółkiewski, Jan Kowalczyk. — Treść fikcyjna, do testów.",
  ],
  ["Uwagi", "Dopiski proboszcza", "Strona trzecia dokumentu przykładowego."],
];

const browser = await chromium.launch(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH, args: ["--no-sandbox"] } : {});
const page = await browser.newPage({ deviceScaleFactor: 1 });

/** PNG → WebP (pełny + miniatura 400 px) przez <canvas> w przeglądarce. */
async function toWebp(png, quality) {
  return page.evaluate(
    async ({ b64, quality }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const enc = async (maxSide, q) => {
        const k = Math.min(1, maxSide / Math.max(img.width, img.height));
        const c = document.createElement("canvas");
        c.width = Math.round(img.width * k);
        c.height = Math.round(img.height * k);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        const blob = await new Promise((r) => c.toBlob(r, "image/webp", q));
        const buf = new Uint8Array(await blob.arrayBuffer());
        let s = "";
        for (const x of buf) s += String.fromCharCode(x);
        return { b64: btoa(s), w: c.width, h: c.height };
      };
      return { main: await enc(4000, quality), thumb: await enc(400, 0.8) };
    },
    { b64: png.toString("base64"), quality },
  );
}

const sizes = {};
for (const [name, s] of Object.entries(scenes)) {
  await page.setViewportSize({ width: s.w, height: s.h });
  await page.setContent(`<html><body style="margin:0">${s.html}</body></html>`);
  const png = await page.screenshot({ clip: { x: 0, y: 0, width: s.w, height: s.h } });
  const { main, thumb } = await toWebp(png, name.startsWith("metryka") || name.startsWith("zrzut") ? 0.88 : 0.8);
  writeFileSync(`${OUT}/${name}.webp`, Buffer.from(main.b64, "base64"));
  writeFileSync(`${OUT}/${name}-miniatura.webp`, Buffer.from(thumb.b64, "base64"));
  sizes[name] = [main.w, main.h];
}

const pdfHtml = PDF_PAGES.map(
  ([title, sub, body], i) => `<section style="page-break-after:${i < PDF_PAGES.length - 1 ? "always" : "auto"};height:257mm;position:relative;font-family:'DejaVu Serif',serif;color:#3b2f22">
    <h1 style="font-size:28pt;text-align:center;margin-top:30mm">${title}</h1>
    <p style="font-size:15pt;text-align:center">${sub}</p>
    <p style="font-size:13pt;line-height:1.8;margin:20mm 15mm;font-style:italic">${body}</p>
    <p style="position:absolute;bottom:10mm;left:0;right:0;text-align:center;font:600 11pt Inter,sans-serif;letter-spacing:3px;color:#a2402f">DOKUMENT PRZYKŁADOWY — FIKCYJNY · strona ${i + 1}</p>
  </section>`,
).join("");
await page.setViewportSize({ width: 794, height: 1123 });
await page.setContent(`<html><body style="margin:0;background:#f3ead6">${pdfHtml}</body></html>`);
writeFileSync(`${OUT}/akt-slubu.pdf`, await page.pdf({ format: "A4", printBackground: true, margin: { top: "20mm", bottom: "20mm", left: "15mm", right: "15mm" } }));
// Miniatura 1. strony PDF.
await page.setContent(`<html><body style="margin:0;width:794px;background:#f3ead6">${pdfHtml}</body></html>`);
const first = await page.screenshot({ clip: { x: 0, y: 0, width: 794, height: 1123 } });
const pdfThumb = await toWebp(first, 0.85);
writeFileSync(`${OUT}/akt-slubu-miniatura.webp`, Buffer.from(pdfThumb.thumb.b64, "base64"));

await browser.close();
console.log("Rozmiary (px):", JSON.stringify(sizes));
