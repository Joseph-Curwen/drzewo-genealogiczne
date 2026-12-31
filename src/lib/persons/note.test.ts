import { describe, expect, it } from "vitest";
import { hideCodes } from "@/lib/links/codes";
import { certaintyOf, readNote } from "./note";

const REASONS = "(indeks, aktu nie widziałem (G:przykładowe,_Brzeźno,_zgony_1864/3); wiek rodzica przy urodzeniu ok. 33 lat; zgodne miejsce; znany ślub rodziców)";
const NOTE = `Pewność pokrewieństwa: ojciec 75% ${REASONS}; matka 60% ${REASONS}`;

describe("notatka osoby", () => {
  it("sama pewność pokrewieństwa: dwa procenty, żadnego tekstu", () => {
    expect(readNote(NOTE)).toEqual({ text: null, certainty: { ojciec: 75, matka: 60 } });
    expect(readNote("Pewność pokrewieństwa: matka 90%")).toEqual({ text: null, certainty: { matka: 90 } });
    expect(readNote("**Pewność pokrewieństwa:**\n- ojciec: 80%\n- matka: ok. 85%.")).toEqual({ text: null, certainty: { ojciec: 80, matka: 85 } });
    expect(readNote("Pewność pokrewieństwa: rodzice 95% (akt)")).toEqual({ text: null, certainty: { ojciec: 95, matka: 95 } });
    expect(readNote("Pewność pokrewieństwa: ojciec i matka 95%")).toEqual({ text: null, certainty: { ojciec: 95, matka: 95 } });
  });

  it("reszta notatki zostaje, z akapitami", () => {
    expect(readNote(`Kowal z Brzeźna.\n\n${NOTE}\n\nZmarł młodo.`).text).toBe("Kowal z Brzeźna.\n\nZmarł młodo.");
    expect(readNote(`${NOTE}\n\nZmarł młodo.`).text).toBe("Zmarł młodo.");
    expect(readNote(`Kowal. ${NOTE}. Zmarł młodo.`).text).toBe("Kowal. Zmarł młodo.");
    expect(readNote("Zwykła notatka (z nawiasem) i 75% czegoś.")).toEqual({ text: "Zwykła notatka (z nawiasem) i 75% czegoś.", certainty: {} });
    expect(readNote(null)).toEqual({ text: null, certainty: {} });
  });

  it("niedomknięty nawias nie zjada następnego rodzica ani akapitu", () => {
    expect(readNote("Pewność pokrewieństwa: ojciec 75% (indeks (G:a,_b/3; matka 60% (akt\n\nZmarł młodo.")).toEqual({ text: "Zmarł młodo.", certainty: { ojciec: 75, matka: 60 } });
  });

  it("nieznany zapis zostaje w tekście", () => {
    expect(readNote("Pewność pokrewieństwa: do ustalenia.").text).toBe("Pewność pokrewieństwa: do ustalenia.");
    expect(readNote("Pewność pokrewieństwa: ojciec 75% (akt); dziadek niepewny")).toEqual({ text: "Pewność pokrewieństwa: dziadek niepewny", certainty: { ojciec: 75 } });
    expect(readNote("Pewność pokrewieństwa: ojciec 750%").certainty).toEqual({});
  });

  it("procent trafia do właściwego rodzica", () => {
    const c = { ojciec: 75, matka: 60 };
    const father = { role: "ojciec", percent: 75 };
    const mother = { role: "matka", percent: 60 };
    expect([...certaintyOf(c, [{ id: "k", sex: "K" }, { id: "m", sex: "M" }])]).toEqual([["m", father], ["k", mother]]);
    expect([...certaintyOf(c, [{ id: "n", sex: "N" }, { id: "m", sex: "M" }])]).toEqual([["m", father], ["n", mother]]);
    expect([...certaintyOf(c, [{ id: "m", sex: "M" }])]).toEqual([["m", father]]);
    expect(certaintyOf(c, [{ id: "n", sex: "N" }]).size).toBe(0);
  });
});

describe("oznaczenia robocze", () => {
  it("w nawiasie znikają, w zdaniu są czytelne", () => {
    expect(hideCodes("Zgon z indeksu (G:przykładowe,_Brzeźno,_zgony_1864/3).")).toBe("Zgon z indeksu.");
    expect(hideCodes("Zgon (G:a,_b_1864/3; G:a,_c_1865/4) w Brzeźnie")).toBe("Zgon w Brzeźnie");
    expect(hideCodes("G:przykładowe,_Brzeźno,_zgony_1864/3")).toBe("przykładowe, Brzeźno, zgony 1864/3");
  });

  it("adresy, ścieżki i zwykły tekst bez zmian", () => {
    for (const t of ["https://example.org/a_b", "zrodla/akty/a_1852.jpg", "Akt 45/1921 (USC: Brzeźno)", "C:\\folder_badan\\a_b"]) expect(hideCodes(t)).toBe(t);
  });
});
