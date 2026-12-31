import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseImportJson, type ImportPackage } from "@/lib/import/format";
import { sampleMyHeritageGedcom } from "../../../tests/support/myheritage-gedcom";
import { semantic } from "../../../tests/support/package-compare";
import { decodeAnsel, encodeAnsel } from "./ansel";
import { formatGedcomDate, parseGedcomDate } from "./dates";
import { decodeGedcom } from "./encoding";
import { writeGedcom } from "./from-package";
import { parseLines, writeLines } from "./lines";
import { readGedcom, uidToUuid, uuidToUid } from "./to-package";

const enc = (s: string) => new TextEncoder().encode(s);

describe("ANSEL i kodowanie pliku", () => {
  it("polskie litery w ANSEL: znak łączący przed literą, ł/Ł osobnymi bajtami", () => {
    const text = "Zażółć gęślą jaźń: ŁĘCKA, Świętochłowice, Óśka";
    const bytes = encodeAnsel(text);
    expect([...encodeAnsel("ą")]).toEqual([0xf1, 0x61]);
    expect([...encodeAnsel("ł")]).toEqual([0xb1]);
    expect([...encodeAnsel("ż")]).toEqual([0xe7, 0x7a]);
    expect(decodeAnsel(bytes)).toBe(text);
    expect(decodeAnsel(encodeAnsel("Łęcka Żółkiewska"))).toBe("Łęcka Żółkiewska");
    expect(() => encodeAnsel("—")).toThrow();
  });

  it("rozpoznaje UTF-8 z BOM, ANSEL z nagłówka, Windows-1250 i UTF-16", () => {
    const head = (charset: string) => `0 HEAD\n1 CHAR ${charset}\n0 @I1@ INDI\n1 NAME Józef /Łęcki/\n0 TRLR\n`;
    const utf8 = decodeGedcom(new Uint8Array([0xef, 0xbb, 0xbf, ...enc(head("UTF-8"))]));
    expect(utf8.encoding).toBe("UTF-8");
    expect(utf8.text).toContain("Józef /Łęcki/");

    const ansel = decodeGedcom(encodeAnsel(head("ANSEL")));
    expect(ansel.encoding).toBe("ANSEL");
    expect(ansel.text).toContain("Józef /Łęcki/");

    const cp = Uint8Array.from([...head("ANSI")].map((ch) => ({ ó: 0xf3, Ł: 0xa3, ę: 0xea })[ch] ?? ch.charCodeAt(0)));
    const ansi = decodeGedcom(cp);
    expect(ansi.encoding).toBe("windows-1250");
    expect(ansi.text).toContain("Józef /Łęcki/");

    const le = new Uint8Array([0xff, 0xfe, ...[...head("UNICODE")].flatMap((ch) => [ch.charCodeAt(0) & 0xff, ch.charCodeAt(0) >> 8])]);
    expect(decodeGedcom(le).text).toContain("Józef /Łęcki/");

    // Deklaracja ANSEL, a w środku UTF-8 (zdarza się) — czytamy jako UTF-8.
    const lying = decodeGedcom(enc(head("ANSEL")));
    expect(lying.encoding).toBe("UTF-8");
    expect(lying.text).toContain("Józef /Łęcki/");
    expect(lying.warnings.length).toBe(1);
  });
});

describe("linie GEDCOM", () => {
  it("scala CONC (bez spacji) i CONT (nowa linia), zachowuje spację na końcu kawałka", () => {
    const { records, warnings } = parseLines("0 @N1@ NOTE Ala ma \r\n1 CONC kota\r\n1 CONT i psa\n0 TRLR");
    expect(warnings).toEqual([]);
    expect(records[0]!.xref).toBe("@N1@");
    expect(records[0]!.value).toBe("Ala ma kota\ni psa");
  });

  it("zapis dzieli długie wartości (CONC) i nowe linie (CONT), odczyt odtwarza tekst", () => {
    const long = "Bardzo długa notatka ".repeat(30) + "\nDruga linia\n\nPo pustej linii";
    const lines = writeLines([{ tag: "NOTE", value: long }]);
    expect(lines.every((l) => [...l].length < 255)).toBe(true);
    expect(lines.some((l) => l.startsWith("1 CONC "))).toBe(true);
    expect(parseLines(lines.join("\n")).records[0]!.value).toBe(long);
  });

  it("pomija niepoprawne linie z ostrzeżeniem", () => {
    const { records, warnings } = parseLines("0 HEAD\nto nie jest linia\n1 CHAR UTF-8\n");
    expect(records[0]!.children[0]!.tag).toBe("CHAR");
    expect(warnings[0]).toContain("Linia 2");
  });
});

describe("daty GEDCOM", () => {
  const cases: [string, string | null][] = [
    ["12 MAR 1852", "12 marca 1852"],
    ["MAR 1852", "marzec 1852"],
    ["1852", "1852"],
    ["ABT 1832", "ok. 1832"],
    ["EST 1832", "ok. 1832"],
    ["CAL 1832", "ok. 1832"],
    ["BEF 1900", "przed 1900"],
    ["AFT MAY 1900", "po maju 1900"],
    ["BET 1890 AND 1895", "1890–1895"],
    ["FROM 1914 TO 1918", "1914–1918"],
    ["FROM 1914", "po 1914"],
    ["TO 1918", "przed 1918"],
    ["1700/01", "1701"],
    ["abt 3 feb 1921", "ok. 3 lutego 1921"],
  ];
  it.each(cases)("%s → %s", async (raw, pl) => {
    const { formatPl } = await import("@/lib/dates");
    const p = parseGedcomDate(raw);
    expect(p.unparsed).toBe(false);
    expect(formatPl(p.date)).toBe(pl);
  });

  it("opis słowny i daty niezrozumiałe", () => {
    expect(parseGedcomDate("(w czasie wojny)")).toEqual({ date: null, phrase: "w czasie wojny", unparsed: false });
    const int = parseGedcomDate("INT 1852 (według księgi)");
    expect(int.date?.year).toBe(1852);
    expect(int.phrase).toBe("według księgi");
    expect(parseGedcomDate("wiosną 1900").unparsed).toBe(true);
    expect(parseGedcomDate("31 FEB 1900").unparsed).toBe(true);
    expect(parseGedcomDate("BET 1900 AND 1890").unparsed).toBe(true);
  });

  it("zapis: dokładna, ok., przed, po, między", () => {
    expect(formatGedcomDate({ qualifier: "dokladna", year: 1852, month: 3, day: 12 })).toBe("12 MAR 1852");
    expect(formatGedcomDate({ qualifier: "ok", year: 1832 })).toBe("ABT 1832");
    expect(formatGedcomDate({ qualifier: "przed", year: 1900, month: 5 })).toBe("BEF MAY 1900");
    expect(formatGedcomDate({ qualifier: "po", year: 1900 })).toBe("AFT 1900");
    expect(formatGedcomDate({ qualifier: "miedzy", year: 1890, year2: 1895 })).toBe("BET 1890 AND 1895");
  });

  it("_UID ↔ UUID tylko dla poprawnych UUID", () => {
    const id = "3f2b8c1e-4d5a-4b6c-9d7e-8f9a0b1c2d3e";
    expect(uidToUuid(uuidToUid(id))).toBe(id);
    expect(uidToUuid(uuidToUid(id) + "ABCD")).toBe(id);
    expect(uidToUuid("509FDAC3C24774367076905E38C856BA")).toBeNull(); // wersja 7? nie — wariant 0 → nie UUID RFC
    expect(uidToUuid("@I1@")).toBeNull();
  });
});

describe("plik w stylu MyHeritage (dane przykładowe)", () => {
  const ged = sampleMyHeritageGedcom();
  const { pkg, info, warnings } = readGedcom(enc(ged));
  const fixture = JSON.parse(readFileSync("tests/fixtures/sample-family.json", "utf8"));
  const byName = (given: string, surname: string) => pkg.persons.find((p) => p.givenNames?.includes(given) && (p.surname === surname || p.birthSurname === surname))!;

  it("plik w repozytorium jest aktualny (pnpm gen:gedcom)", () => {
    expect(readFileSync("tests/fixtures/przyklad-myheritage.ged", "utf8")).toBe(ged);
  });

  it("nagłówek, liczby osób i związków", () => {
    expect(info).toMatchObject({ encoding: "UTF-8", source: "MyHeritage Family Tree Builder", version: "5.5.1" });
    expect(pkg.persons).toHaveLength(fixture.persons.length);
    expect(pkg.unions).toHaveLength(fixture.unions.length);
    expect(warnings.join(" ")).not.toContain("_UPD");
  });

  it("nazwisko po mężu (_MARNM), inne nazwiska (TYPE aka), przydomek", () => {
    const ewa = byName("Ewa", "Mazur");
    expect(ewa).toMatchObject({ surname: "Łęcka", birthSurname: "Mazur", sex: "K" });
    const kazik = pkg.persons.find((p) => p.nickname === "Kazik")!;
    expect(kazik.givenNames).toContain("Kazimierz");
    expect(pkg.persons.filter((p) => p.otherSurnames?.includes("Łęcka")).length).toBe(2);
  });

  it("notatka sklejona z CONC w środku słowa", () => {
    const tomasz = byName("Tomasz", "Łęcki");
    expect(tomasz.bio).toBe("Kowal z Wólki Łęckiej. Według rodzinnej opowieści w 1863 roku dołączył do oddziału powstańczego.");
    expect(tomasz.occupation).toBe("kowal");
  });

  it("daty niepewne, zdarzenia EVEN/TYPE, miejsca z GPS", () => {
    const tomasz = byName("Tomasz", "Łęcki");
    expect(tomasz.events!.map((e) => [e.type, e.date])).toEqual([
      ["urodzenie", "ok 1832"],
      ["inne", "1863"],
      ["smierc", "1895-11-02"],
    ]);
    expect(tomasz.events![1]!.customLabel).toBe("Udział w powstaniu styczniowym");
    const wolka = pkg.places.find((p) => p.name === "Wólka Łęcka")!;
    expect(wolka).toMatchObject({ lat: 52.243, lng: 21.874, kind: "miejscowosc" });
    expect(pkg.places.find((p) => p.name.startsWith("Cmentarz parafialny"))?.kind).toBe("cmentarz");
    expect(pkg.places.find((p) => p.name === "Chicago")?.details).toBe("Illinois, USA");
    const between = pkg.persons.flatMap((p) => p.events ?? []).filter((e) => e.date?.includes(".."));
    expect(between.length).toBeGreaterThan(0);
  });

  it("kolejność małżeństw z FAMS, adopcja (_FREL) i rodzina główna z kolejności FAMC", () => {
    const antoni = byName("Antoni", "Żółkiewski");
    const his = pkg.unions.filter((u) => u.a === antoni.key || u.b === antoni.key);
    expect(his.map((u) => (u.a === antoni.key ? u.orderA : u.orderB)).sort()).toEqual([1, 2, 3]);
    const adopted = pkg.unions.flatMap((u) => (u.children ?? []).map((c) => ({ u, c }))).filter((x) => x.c.relation === "adoptowane");
    expect(adopted.length).toBe(2);
    // Dziecko z dwóch rodzin: biologiczna (dodatkowa) i adopcyjna (główna).
    const twoFamilies = new Map<string, number>();
    for (const u of pkg.unions) for (const c of u.children ?? []) twoFamilies.set(c.child, (twoFamilies.get(c.child) ?? 0) + 1);
    const child = [...twoFamilies.entries()].find(([, n]) => n === 2)![0];
    const links = pkg.unions.flatMap((u) => (u.children ?? []).filter((c) => c.child === child));
    expect(links.find((c) => c.relation === "adoptowane")!.primary).toBeUndefined();
    expect(links.find((c) => c.relation !== "adoptowane")!.primary).toBe(false);
  });

  it("źródła z adresem → dowody z linkami, zdjęcia MyHeritage → linki przy osobach", () => {
    expect(pkg.citations.length).toBe(fixture.citations.length);
    const c = pkg.citations.find((x) => x.reference?.startsWith("akt małżeństwa"))!;
    expect(c.reference).toBe("akt małżeństwa nr 14/1875, s. 7");
    expect(pkg.links.some((l) => l.url.startsWith("https://www.myheritageimages.com/") && l.persons!.length === 1)).toBe(true);
    expect(pkg.links.find((l) => l.url.includes("wikipedia"))).toMatchObject({ kind: "baza", persons: [] });
    expect(pkg.links.find((l) => l.url.includes("kronika-zalesia"))?.persons?.length).toBe(1);
  });

  it("_UID z MyHeritage, który nie jest UUID, zostaje jako gedcomXref", () => {
    const withXref = pkg.persons.filter((p) => p.gedcomXref);
    const withId = pkg.persons.filter((p) => p.id);
    expect(withXref.length + withId.length).toBe(pkg.persons.length);
  });

  it("ten sam plik w ANSEL daje te same dane", () => {
    const anselText = ged.replace(/^﻿/, "").replace("1 CHAR UTF-8", "1 CHAR ANSEL");
    // Znaki spoza ANSEL (myślniki, cudzysłowy) zamieniamy na zwykłe.
    const plain = anselText.replace(/[—–]/g, "-").replace(/[„”]/g, '"');
    const ansel = readGedcom(encodeAnsel(plain));
    expect(ansel.info.encoding).toBe("ANSEL");
    const utf = readGedcom(enc(plain));
    expect(ansel.pkg).toEqual(utf.pkg);
  });
});

describe("eksport GEDCOM → odczyt: bez strat (rozszerzenia Drzewa)", () => {
  it("dane przykładowe → GEDCOM → paczka: te same osoby, związki, zdarzenia, miejsca, linki, opieka", () => {
    const { pkg } = parseImportJson(readFileSync("tests/fixtures/sample-family.json", "utf8"));
    const ged = writeGedcom(pkg!, { now: new Date("2026-11-08T12:00:00Z") });
    expect(ged.startsWith("0 HEAD\r\n")).toBe(true);
    const back = readGedcom(enc(ged));
    expect(back.warnings).toEqual([]);
    // Odczytana paczka ma klucze z GEDCOM (I1…) i miejsca po nazwie — porównujemy treść.
    const norm = (p: ImportPackage) => {
      const s = semantic(p);
      // Kolejność dzieci (birthOrder) i 1./2. związek zachowane rozszerzeniami; dowody liczone osobno.
      return s;
    };
    const a = norm(pkg!);
    const b = norm(back.pkg);
    expect(b.persons).toEqual(a.persons);
    expect(b.unions).toEqual(a.unions);
    expect(b.guardianships).toEqual(a.guardianships);
    expect(b.links).toEqual(a.links);
    expect(b.citations).toBe(a.citations);
  });
});
