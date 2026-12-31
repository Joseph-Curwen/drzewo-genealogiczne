/*
  Linie GEDCOM: „poziom [@xref@] TAG [wartość]” → drzewo węzłów. CONC (doklejenie) i CONT (nowa linia)
  są od razu scalane z wartością rodzica. Zapis odwrotny dzieli długie wartości na CONC (limit 255 znaków linii).
*/

export type GedNode = {
  level: number;
  xref: string | null;
  tag: string;
  value: string;
  children: GedNode[];
  /** Numer linii w pliku (do komunikatów). */
  line: number;
};

const LINE_RE = /^\s*(\d{1,2})\s+(?:(@[^@\s]+@)\s+)?([A-Za-z0-9_]+)(?: (.*))?$/;

export function parseLines(text: string): { records: GedNode[]; warnings: string[] } {
  const warnings: string[] = [];
  const records: GedNode[] = [];
  const stack: GedNode[] = [];
  const lines = text.replace(/^﻿/, "").split(/\r\n|\r|\n/);
  let bad = 0;
  lines.forEach((raw, i) => {
    if (raw.trim() === "") return;
    const m = LINE_RE.exec(raw);
    if (!m) {
      bad++;
      if (bad <= 5) warnings.push(`Linia ${i + 1} nie jest poprawną linią GEDCOM — pominięto: „${raw.slice(0, 60)}”.`);
      return;
    }
    const level = Number(m[1]);
    const node: GedNode = { level, xref: m[2] ?? null, tag: m[3]!.toUpperCase(), value: m[4] ?? "", children: [], line: i + 1 };
    while (stack.length && stack[stack.length - 1]!.level >= level) stack.pop();
    const parent = stack[stack.length - 1];
    if (level === 0) {
      records.push(node);
    } else if (!parent) {
      bad++;
      if (bad <= 5) warnings.push(`Linia ${i + 1}: brak rekordu nadrzędnego — pominięto.`);
      return;
    } else if (node.tag === "CONC") {
      parent.value += node.value;
      return;
    } else if (node.tag === "CONT") {
      parent.value += "\n" + node.value;
      return;
    } else {
      if (level > parent.level + 1) node.level = parent.level + 1;
      parent.children.push(node);
    }
    stack.push(node);
  });
  if (bad > 5) warnings.push(`…oraz ${bad - 5} innych niepoprawnych linii.`);
  return { records, warnings };
}

/** Pierwsze dziecko o danym tagu. */
export function child(node: GedNode | undefined, tag: string): GedNode | undefined {
  return node?.children.find((c) => c.tag === tag);
}

export function children(node: GedNode | undefined, tag: string): GedNode[] {
  return node?.children.filter((c) => c.tag === tag) ?? [];
}

/** Wartość pierwszego dziecka o danym tagu (przycięta) albo null. */
export function childValue(node: GedNode | undefined, tag: string): string | null {
  const v = child(node, tag)?.value.trim();
  return v ? v : null;
}

// ───────────────────────────── zapis ─────────────────────────────

/** Węzeł do zapisu: [tag, wartość?, dzieci?] albo z xref. */
export type OutNode = { tag: string; value?: string | null; xref?: string; children?: (OutNode | null | undefined | false)[] };

const MAX_VALUE = 200;

/** Dzieli wartość na kawałki dla CONC, nie zostawiając spacji na końcu ani początku kawałka. */
function splitConc(value: string): string[] {
  const parts: string[] = [];
  let rest = value;
  while ([...rest].length > MAX_VALUE) {
    const chars = [...rest];
    let cut = MAX_VALUE;
    // Nie tniemy tuż przy spacji (niektóre programy ją gubią).
    while (cut > 1 && (chars[cut] === " " || chars[cut - 1] === " ")) cut--;
    parts.push(chars.slice(0, cut).join(""));
    rest = chars.slice(cut).join("");
  }
  parts.push(rest);
  return parts;
}

export function writeLines(nodes: OutNode[], level = 0, out: string[] = []): string[] {
  for (const n of nodes) {
    const value = n.value ?? "";
    const [first, ...more] = value.replace(/\r\n?/g, "\n").split("\n");
    const head = splitConc(first!);
    out.push(`${level}${n.xref ? ` ${n.xref}` : ""} ${n.tag}${head[0] ? ` ${head[0]}` : ""}`);
    for (const c of head.slice(1)) out.push(`${level + 1} CONC ${c}`);
    for (const line of more) {
      const parts = splitConc(line);
      out.push(`${level + 1} CONT${parts[0] ? ` ${parts[0]}` : ""}`);
      for (const c of parts.slice(1)) out.push(`${level + 1} CONC ${c}`);
    }
    const kids = (n.children ?? []).filter((c): c is OutNode => !!c);
    if (kids.length) writeLines(kids, level + 1, out);
  }
  return out;
}
