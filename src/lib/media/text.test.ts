import { describe, expect, it } from "vitest";
import { searchTerms } from "@/lib/search/normalize";
import { findTerms, highlight, textFragment } from "./text";

const marked = (t: string, q: string) => highlight(t, searchTerms(q)).map((p) => (p.hit ? `[${p.text}]` : p.text)).join("");

describe("szukanie w przepisanej treści", () => {
  it("wyróżnia słowa w oryginalnej pisowni", () => {
    expect(marked("Łukasz Żółkiewski, żona Łucja", "zolk luc")).toBe("Łukasz [Żółk]iewski, żona [Łuc]ja");
    // Znak zapisany rozłożony (litera + osobny ogonek) i zachodzące trafienia.
    expect(marked("ksie\u0328ga", "ksieg")).toBe("[ksie\u0328g]a");
    expect(marked("Anna", "ann nna")).toBe("[Anna]");
    expect(marked("Bez trafień", "xyz")).toBe("Bez trafień");
    expect(findTerms("aaa", [""])).toEqual([]);
  });
  it("urywek: pełne słowa wokół trafienia, jedna linia", () => {
    const text = `${"początek ".repeat(20)}\n\nurodził się Józef,\nsyn kowala ${"dalej ".repeat(30)}`;
    const f = textFragment(text, ["jozef"], 30)!;
    expect(f).toBe("…początek urodził się Józef, syn kowala dalej dalej…");
    expect(textFragment("Józef", ["jozef"])).toBe("Józef");
    expect(textFragment("nic", ["jozef"])).toBeNull();
  });
});
