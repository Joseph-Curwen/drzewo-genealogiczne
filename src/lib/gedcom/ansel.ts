/*
  ANSEL (ANSI Z39.47, z rozszerzeniami GEDCOM) — kodowanie starszych plików GEDCOM (np. Family Tree Builder, PAF).
  Znaki diakrytyczne są tu osobnymi bajtami (0xE0–0xFE) zapisanymi PRZED literą: „ą” = 0xF1 + „a”.
  Litery bez rozkładu (ł, Ł, ø, æ…) mają własne bajty (0xA1–0xCF).
*/

/** Znaki samodzielne 0xA1–0xCF. */
const SPACING: Record<number, string> = {
  0xa1: "Ł", // Ł
  0xa2: "Ø", // Ø
  0xa3: "Đ", // Đ
  0xa4: "Þ", // Þ
  0xa5: "Æ", // Æ
  0xa6: "Œ", // Œ
  0xa7: "ʹ",
  0xa8: "·",
  0xa9: "♭",
  0xaa: "®",
  0xab: "±",
  0xac: "Ơ",
  0xad: "Ư",
  0xae: "ʼ",
  0xb0: "ʻ",
  0xb1: "ł", // ł
  0xb2: "ø", // ø
  0xb3: "đ", // đ
  0xb4: "þ", // þ
  0xb5: "æ", // æ
  0xb6: "œ", // œ
  0xb7: "ʺ",
  0xb8: "ı", // ı
  0xb9: "£", // £
  0xba: "ð", // ð
  0xbc: "ơ",
  0xbd: "ư",
  0xbe: "□",
  0xbf: "■",
  0xc0: "°", // °
  0xc1: "ℓ",
  0xc2: "℗",
  0xc3: "©", // ©
  0xc4: "♯",
  0xc5: "¿", // ¿
  0xc6: "¡", // ¡
  0xc7: "ß", // ß
  0xc8: "€", // €
  0xcf: "ß", // ß (wariant GEDCOM)
};

/** Znaki łączące 0xE0–0xFE → znak łączący Unicode (zapisywany PO literze). */
const COMBINING: Record<number, string> = {
  0xe0: "̉",
  0xe1: "̀", // grave
  0xe2: "́", // acute (ć, ń, ó, ś, ź)
  0xe3: "̂", // circumflex
  0xe4: "̃", // tilde
  0xe5: "̄", // macron
  0xe6: "̆", // breve
  0xe7: "̇", // dot above (ż)
  0xe8: "̈", // diaeresis
  0xe9: "̌", // caron
  0xea: "̊", // ring above
  0xeb: "︠",
  0xec: "︡",
  0xed: "̕",
  0xee: "̋", // double acute
  0xef: "̐",
  0xf0: "̧", // cedilla
  0xf1: "̨", // ogonek (ą, ę)
  0xf2: "̣",
  0xf3: "̤",
  0xf4: "̥",
  0xf5: "̳",
  0xf6: "̲",
  0xf7: "̦",
  0xf8: "̜",
  0xf9: "̮",
  0xfa: "︢",
  0xfb: "︣",
  0xfe: "̓",
};

/** Dekoduje bajty ANSEL do tekstu Unicode (NFC). Nieznane bajty → „�”. */
export function decodeAnsel(bytes: Uint8Array): string {
  let out = "";
  let pending = "";
  for (const b of bytes) {
    if (b < 0x80) {
      out += String.fromCharCode(b) + pending;
      pending = "";
    } else if (COMBINING[b]) {
      pending += COMBINING[b];
    } else {
      out += (SPACING[b] ?? "�") + pending;
      pending = "";
    }
  }
  return (out + pending).normalize("NFC");
}

const SPACING_REV = new Map(Object.entries(SPACING).map(([k, v]) => [v, Number(k)]));
const COMBINING_REV = new Map(Object.entries(COMBINING).map(([k, v]) => [v, Number(k)]));

/** Koduje tekst do ANSEL (do testów i plików przykładowych). Znak spoza ANSEL → błąd. */
export function encodeAnsel(text: string): Uint8Array {
  const out: number[] = [];
  const chars = [...text.normalize("NFD")];
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i]!;
    const marks: number[] = [];
    while (i + 1 < chars.length && COMBINING_REV.has(chars[i + 1]!)) marks.push(COMBINING_REV.get(chars[++i]!)!);
    const code = ch.charCodeAt(0);
    if (code < 0x80) out.push(...marks, code);
    else if (SPACING_REV.has(ch)) out.push(...marks, SPACING_REV.get(ch)!);
    else throw new Error(`Znak „${ch}” nie istnieje w ANSEL.`);
  }
  return Uint8Array.from(out);
}
