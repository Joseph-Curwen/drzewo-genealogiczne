import { describe, expect, it } from "vitest";
import { excerpt, fileReferences, parseStory, plainText } from "./text";

const T = (text: string) => ({ t: "text", text });

describe("tekst opowieści", () => {
  it("akapity, śródtytuły, obraz w osobnej linii i odsyłacz w zdaniu", () => {
    const s = parseStory("Pierwszy **mocny** i *pochyły*,\ndruga linia.\n\n## Lata 1880–1900\nTekst (zob. [plik 2]).\n[plik 1]\nDalej.");
    expect(s.blocks).toEqual([
      { t: "p", content: [T("Pierwszy "), { t: "b", text: "mocny" }, T(" i "), { t: "i", text: "pochyły" }, T(",\ndruga linia.")] },
      { t: "h", text: "Lata 1880–1900" },
      { t: "p", content: [T("Tekst (zob. "), { t: "file", n: 2 }, T(").")] },
      { t: "file", n: 1 },
      { t: "p", content: [T("Dalej.")] },
    ]);
    expect([...s.files].sort()).toEqual([1, 2]);
  });

  it("przypisy: numery w tekście, treść (z linkiem) osobno, także gdy przypis ma kilka linii", () => {
    const s = parseStory("Zdanie[[USC Brzeźno, akt 12]] i drugie[[Zob.\nhttps://example.org/a_(b)).]] [[por. [plik 1]]]");
    expect(s.blocks).toEqual([{ t: "p", content: [T("Zdanie"), { t: "note", n: 1 }, T(" i drugie"), { t: "note", n: 2 }, T(" "), { t: "note", n: 3 }] }]);
    expect(s.notes).toEqual([[T("USC Brzeźno, akt 12")], [T("Zob.\nhttps://example.org/a_(b)).")], [T("por. "), { t: "file", n: 1 }]]);
  });

  it("odnośniki zostają w tekście nienaruszone (gwiazdki w adresie to nie kursywa)", () => {
    const t = "Zob. [akt *23*](zrodla/a (1).jpg) i https://example.org/*a*/b";
    expect(parseStory(t).blocks).toEqual([{ t: "p", content: [T(t)] }]);
    expect(plainText("Zob. [akt 23](zrodla/a.jpg).")).toBe("Zob. akt 23.");
  });

  it("gwiazdka w zwykłym tekście i kod HTML zostają tekstem", () => {
    expect(parseStory("ur. * 1890, zm. † 1950 <b>x</b>").blocks).toEqual([{ t: "p", content: [T("ur. * 1890, zm. † 1950 <b>x</b>")] }]);
    expect(parseStory("\u00015\u0001").notes).toEqual([]);
  });

  it("numery plików także z przypisów; sam tekst i skrót bez znaczników", () => {
    const body = "## Tytuł\nKowal **Jan**[[zob. [plik 3]]] z Brzeźna.\n\n[plik 1]";
    expect(fileReferences(body)).toEqual([3, 1]);
    expect(plainText("## Tytuł\nKowal **Jan**[[przypis]] z Brzeźna.\n\n[plik 1]")).toBe("Tytuł Kowal Jan z Brzeźna.");
    expect(excerpt("słowo ".repeat(100), 60)).toMatch(/^(słowo )+słowo…$/);
    expect(excerpt("## Wieś\nkrótko")).toBe("krótko");
  });
});
