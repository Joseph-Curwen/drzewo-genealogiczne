import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/* „Większe litery”: każdy rozmiar tekstu podany w pikselach (`text-[13px]`) musi mieć w globals.css swoją większą wersję. */

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith(".tsx") ? [join(dir, e.name)] : []));
}

describe("większe litery", () => {
  const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");

  it("każdy rozmiar w pikselach ma regułę z rozmiarem o ok. 15% większym", () => {
    const sizes = new Set<string>();
    for (const f of files(join(process.cwd(), "src"))) for (const m of readFileSync(f, "utf8").matchAll(/(?<![:\w-])text-\[([0-9.]+)px\]/g)) sizes.add(m[1]);
    expect(sizes.size).toBeGreaterThan(5);
    for (const size of sizes) {
      const rule = new RegExp(`\\[class~="text-\\[${size.replace(".", "\\.")}px\\]"\\][^{]*\\{\\s*font-size: ([0-9.]+)px;`).exec(css);
      expect(rule, `brak reguły „większe litery” dla text-[${size}px] w globals.css`).not.toBeNull();
      const ratio = Number(rule![1]) / Number(size);
      expect(ratio, `text-[${size}px]`).toBeGreaterThan(1.1);
      expect(ratio, `text-[${size}px]`).toBeLessThan(1.2);
    }
  });

  it("rozmiary Tailwinda mają większe zmienne, a pasek górny i płótno wracają do zwykłych", () => {
    for (const name of ["xs", "sm", "base", "lg", "xl", "2xl", "3xl"]) expect(css.match(new RegExp(`--text-${name}: `, "g"))?.length, name).toBe(2);
    expect(css).toContain('html[data-litery="duze"] .bez-skali');
  });
});
