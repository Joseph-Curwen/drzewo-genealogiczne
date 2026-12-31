import { describe, expect, it } from "vitest";
import { describeBatch, makeLabel, parseLabel, verbForm } from "./describe";

describe("zdania historii zmian", () => {
  it("odmienia czasownik wg imienia edytującego", () => {
    expect(verbForm("dodac", "Anna")).toBe("dodała");
    expect(verbForm("dodac", "Jan")).toBe("dodał");
    expect(verbForm("usunac", "Ciocia Basia")).toBe("usunęła");
    expect(verbForm("usunac", "Kuba")).toBe("usunął");
    expect(verbForm("dodac", null)).toBe("Dodano");
    expect(verbForm("dodac", "J4n")).toBe("dodał(a)");
  });

  it("przykład ze specyfikacji: „Anna dodała datę chrztu: Jan Kowalski, 3 maja 1921”", () => {
    const label = makeLabel("dodac", "datę chrztu: Jan Kowalski, 3 maja 1921");
    expect(describeBatch({ editorName: "Anna", label, kind: "do", entries: [] })).toBe("Anna dodała datę chrztu: Jan Kowalski, 3 maja 1921");
    expect(describeBatch({ editorName: null, label, kind: "do", entries: [] })).toBe("Dodano datę chrztu: Jan Kowalski, 3 maja 1921");
  });

  it("cofnięcie i ponowienie opisują oryginalną zmianę", () => {
    const label = makeLabel("usunac", "osobę: Jan Kowalski");
    expect(describeBatch({ editorName: "Piotr", label, kind: "undo", entries: [] })).toBe("Piotr cofnął zmianę: „usunięto osobę: Jan Kowalski”");
    expect(describeBatch({ editorName: "Ewa", label, kind: "redo", entries: [] })).toBe("Ewa ponowiła zmianę: „usunięto osobę: Jan Kowalski”");
  });

  it("paczka bez etykiety (np. z API) — opis z pierwszego wpisu", () => {
    expect(describeBatch({ editorName: "Anna", label: null, kind: "do", entries: [{ action: "create", entityType: "person" }, { action: "create", entityType: "event" }] })).toBe(
      "Anna dodała osobę (+1)",
    );
    expect(parseLabel("stara etykieta")).toEqual({ verb: "zmienic", rest: "stara etykieta" });
  });
});
