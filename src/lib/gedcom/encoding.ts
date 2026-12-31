import { decodeAnsel } from "./ansel";

/*
  Rozpoznanie kodowania pliku GEDCOM: znacznik BOM → nagłówek „1 CHAR …” → sprawdzenie, czy bajty są poprawnym UTF-8.
  MyHeritage eksportuje UTF-8 (często z BOM); starsze programy — ANSEL; polskie programy z Windows — „ANSI” (cp1250).
*/

export type GedcomEncoding = "UTF-8" | "UTF-16" | "ANSEL" | "windows-1250";

function isValidUtf8(bytes: Uint8Array): boolean {
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

/** Wartość „1 CHAR …” z nagłówka (szukana w pierwszych kilku KB, bajty ASCII). */
function declaredCharset(bytes: Uint8Array): string | null {
  const head = bytes.subarray(0, 16384);
  let ascii = "";
  for (const b of head) ascii += b < 0x80 ? String.fromCharCode(b) : " ";
  const m = /(?:^|[\r\n])\s*1\s+CHAR\s+([^\r\n]+)/.exec(ascii);
  return m ? m[1]!.trim().toUpperCase() : null;
}

export function decodeGedcom(bytes: Uint8Array): { text: string; encoding: GedcomEncoding; declared: string | null; warnings: string[] } {
  const warnings: string[] = [];
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return { text: new TextDecoder("utf-8").decode(bytes.subarray(3)), encoding: "UTF-8", declared: declaredCharset(bytes), warnings };
  }
  if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff)) {
    const le = bytes[0] === 0xff;
    return { text: new TextDecoder(le ? "utf-16le" : "utf-16be").decode(bytes.subarray(2)), encoding: "UTF-16", declared: "UNICODE", warnings };
  }
  // UTF-16 bez BOM: co drugi bajt zerowy.
  if (bytes.length > 4 && (bytes[1] === 0 || bytes[0] === 0)) {
    const le = bytes[1] === 0;
    return { text: new TextDecoder(le ? "utf-16le" : "utf-16be").decode(bytes), encoding: "UTF-16", declared: "UNICODE", warnings };
  }
  const declared = declaredCharset(bytes);
  const utf8 = isValidUtf8(bytes);
  if (declared === "ANSEL") {
    if (utf8 && bytes.some((b) => b >= 0x80)) {
      // Część programów deklaruje ANSEL, a zapisuje UTF-8. Poprawny UTF-8 z polskimi literami jest wtedy pewniejszy.
      const text = new TextDecoder("utf-8").decode(bytes);
      if (/[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/.test(text)) {
        warnings.push("Plik deklaruje kodowanie ANSEL, ale zawiera tekst UTF-8 — odczytano jako UTF-8.");
        return { text, encoding: "UTF-8", declared, warnings };
      }
    }
    return { text: decodeAnsel(bytes), encoding: "ANSEL", declared, warnings };
  }
  if (utf8) return { text: new TextDecoder("utf-8").decode(bytes), encoding: "UTF-8", declared, warnings };
  if (declared && !["ANSI", "ASCII", "IBMPC", "WINDOWS-1250", "CP1250", "WINDOWS", "ISO-8859-2", "LATIN2"].includes(declared)) {
    warnings.push(`Nieznane kodowanie „${declared}” — odczytano jako Windows-1250 (polskie znaki z Windows).`);
  }
  if (declared === "ISO-8859-2" || declared === "LATIN2") {
    return { text: new TextDecoder("iso-8859-2").decode(bytes), encoding: "windows-1250", declared, warnings };
  }
  return { text: new TextDecoder("windows-1250").decode(bytes), encoding: "windows-1250", declared, warnings };
}
