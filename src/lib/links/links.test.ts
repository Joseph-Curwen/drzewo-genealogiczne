import { describe, expect, it } from "vitest";
import { buildKnown, deadTargets, findLinks, hasLink, prettyUrl, splitLinks, withoutTargets, type KnownFile } from "./links";

const f = (id: string, path: string | null, x: Partial<KnownFile> = {}): KnownFile => ({ id, path, caption: null, source: null, url: null, ...x });
const known = buildKnown(
  [
    f("1", "zrodla/akty/a-1852-023.jpg", { caption: "Metryka chrztu Antoniego, 1852", source: "Księga chrztów 1852" }),
    f("2", "zrodla/listy/list (kopia).png", { source: "AP Brzeźno, sygn. 7" }),
    f("3", "zrodla/a/skan.jpg", { source: "AP Brzeźno, sygn. 7" }),
    f("4", "zrodla/b/skan.jpg", { source: "Baza Przykładowa", url: "https://example.org/baza" }),
    f("5", null, { source: "Baza Przykładowa", url: "https://example.org/baza" }),
    f("6", null, { caption: "Kuźnia" }),
  ],
  new Map([["C72", "/ciekawostki#C72"], ["O5", "/os-czasu#O5"]]),
);
/** „tekst” albo „tekst → cel”. */
const show = (text: string, source = [text]) =>
  splitLinks(text, findLinks(source, known)).map((p) => (p.target ? `${p.text} → ${p.target.kind === "plik" ? `plik ${p.target.id}` : p.target.kind === "www" ? p.target.url : p.target.kind === "galeria" ? `galeria ${p.target.query}` : p.target.href}` : p.text));

describe("klikalne źródła", () => {
  it("nasz dokument: ścieżka, sama nazwa pliku i nazwa bez rozszerzenia; zamiast ścieżki widać podpis", () => {
    expect(show("Zob. zrodla/akty/a-1852-023.jpg.")).toEqual(["Zob. ", "Metryka chrztu Antoniego, 1852 → plik 1", "."]);
    expect(show("a-1852-023.jpg; list (kopia).png")).toEqual(["Metryka chrztu Antoniego, 1852 → plik 1", "; ", "list (kopia).png → plik 2"]);
    expect(show("plik a-1852-023")).toEqual(["plik ", "Metryka chrztu Antoniego, 1852 → plik 1"]);
    // Dwa pliki o tej samej nazwie w różnych katalogach — sama nazwa niczego nie wskazuje.
    expect(show("skan.jpg i zrodla/b/skan.jpg")).toEqual(["skan.jpg i ", "skan.jpg → plik 4"]);
  });

  it("podpis albo źródło pliku: w zdaniu dosłownie, jako cały wpis bez względu na wielkość liter", () => {
    expect(show("Księga chrztów 1852, akt 23")).toEqual(["Księga chrztów 1852 → plik 1", ", akt 23"]);
    expect(show("ksiega CHRZTOW 1852.; inne")).toEqual(["ksiega CHRZTOW 1852 → plik 1", ".; inne"]);
    expect(show("Kuźnia")).toEqual(["Kuźnia → plik 6"]);
    expect(show("Kuźnia stała przy drodze")).toEqual(["Kuźnia stała przy drodze"]); // krótki podpis w zdaniu to zwykłe słowo
    expect(show("Księga chrztów 18523")).toEqual(["Księga chrztów 18523"]);
  });

  it("kilka dokumentów z jednego źródła: galeria, a gdy mają wspólny adres — strona www", () => {
    expect(show("AP Brzeźno, sygn. 7, s. 4")).toEqual(["AP Brzeźno, sygn. 7 → galeria AP Brzeźno, sygn. 7", ", s. 4"]);
    expect(show("Baza Przykładowa")).toEqual(["Baza Przykładowa → https://example.org/baza"]);
  });

  it("numery tylko istniejących ciekawostek i opowieści", () => {
    expect(show("zob. C72, C73, AC72 i O5.")).toEqual(["zob. ", "C72 → /ciekawostki#C72", ", C73, AC72 i ", "O5 → /os-czasu#O5", "."]);
    expect(show("zob. c72")).toEqual(["zob. c72"]);
  });

  it("adresy www: z https, z www, sama domena; bez kropki i nawiasu z końca zdania; nie e-mail ani nazwa pliku", () => {
    expect(show("(https://example.org/a_(b)).")).toEqual(["(", "example.org/a_(b) → https://example.org/a_(b)", ")."]);
    expect(show("www.example.org/x, geneteka.example.pl")).toEqual(["www.example.org/x → https://www.example.org/x", ", ", "geneteka.example.pl → https://geneteka.example.pl"]);
    expect(show("https://example.org/C72")).toEqual(["example.org/C72 → https://example.org/C72"]);
    for (const t of ["jan@example.com", "rodzina.ged", "m.in. to", "ur. 1890 r.", "akt.plik", "dr. n. med."]) expect(show(t)).toEqual([t]);
    expect(prettyUrl(`https://www.example.org/${"a".repeat(90)}`)).toHaveLength(60);
  });

  it("własny podpis: [opis](plik, numer albo adres); zły cel zostawia sam opis", () => {
    expect(show("[Akt 23](zrodla/akty/a-1852-023.jpg), [List](zrodla/listy/list (kopia).png)")).toEqual(["Akt 23 → plik 1", ", ", "List → plik 2"]);
    expect(show("[baza](example.org/baza) i [zob.](C72)")).toEqual(["baza → https://example.org/baza", " i ", "zob. → /ciekawostki#C72"]);
    expect(show("[opis](nie-ma.jpg)!")).toEqual(["opis!"]);
    expect(deadTargets("[a](nie-ma.jpg) [b](C72) [c](https://example.org)", known)).toEqual(["nie-ma.jpg"]);
    expect(withoutTargets("Zob. [Akt 23](zrodla/x.jpg).")).toBe("Zob. Akt 23.");
    for (const bad of ["javascript:alert(1)", "constructor", "__proto__"]) expect(splitLinks(`[x](${bad})`)).toEqual([{ text: "x", target: null }]);
  });

  it("kilka tysięcy dokumentów i złośliwie długie teksty: bez zacięć", () => {
    const many = buildKnown(Array.from({ length: 4000 }, (_, i) => f(String(i), `zrodla/akty/akt-${i}-skan.jpg`, { caption: `Akt numer ${i} z księgi`, source: `Księga ${i % 300}, parafia zmyślona` })), new Map());
    const texts = [...Array.from({ length: 600 }, (_, i) => `Opis ciekawostki ${i}. Źródło: Akt numer ${i * 3} z księgi; zrodla/akty/akt-${i}-skan.jpg`), "[".repeat(5000), "(".repeat(5000), "a-".repeat(5000), "a.".repeat(5000), `[x](${"(a)".repeat(2000)}`, `https://${"x)".repeat(3000)}`];
    const start = performance.now();
    const links = findLinks(texts, many);
    const parts = texts.map((t) => splitLinks(t, links));
    expect(performance.now() - start).toBeLessThan(1500);
    expect(parts[5]!.filter((p) => p.target)).toHaveLength(2);
  });

  it("sam opis bez dokumentu i adresu zostaje tekstem", () => {
    expect(hasLink("Relacja ustna, 1998", findLinks(["Relacja ustna, 1998"], known))).toBe(false);
    expect(hasLink("C72", findLinks(["C72"], known))).toBe(true);
  });
});
