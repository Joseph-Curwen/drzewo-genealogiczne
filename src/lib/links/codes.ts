/*
  Oznaczenia robocze badacza, np. „G:podkarpackie,_Sławęcin,_zgony_1864/3”: skrót bazy, dwukropek i nazwa z podkreśleniami.
  Dla rodziny są nieczytelne (uwaga właściciela 24.12.2026). Zmienia się tylko to, co widać: w bazie, w formularzach edycji
  i w folderze badań zostaje pełny zapis.
*/
const CODE = String.raw`(?<![\p{L}\d])\p{Lu}{1,3}:(?![\\/])[^\s();]*_[^\s();]*`;
const IN_BRACKETS = new RegExp(String.raw`\s*\(\s*(?:${CODE}[;\s]*)+\)`, "gu");
const BARE = new RegExp(CODE, "gu");

/** Samo oznaczenie w nawiasie znika; w zdaniu albo jako źródło zostaje czytelne: „podkarpackie, Sławęcin, zgony 1864/3”. */
export const hideCodes = (text: string) =>
  text.includes("_") ? text.replace(IN_BRACKETS, "").replace(BARE, (code) => code.slice(code.indexOf(":") + 1).replaceAll("_", " ").trim()) : text;
