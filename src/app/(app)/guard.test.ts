import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

/** Każda strona po zalogowaniu sama sprawdza dostęp, zanim o cokolwiek zapyta (layout nie wystarcza — audyt E8, W1). */
it("pierwszą instrukcją każdej strony w (app) jest requirePage()", () => {
  const pages = readdirSync("src/app/(app)", { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith("page.tsx"))
    .map((f) => `src/app/(app)/${f.replaceAll("\\", "/")}`); // Windows podaje ścieżki z „\”
  expect(pages.length).toBeGreaterThan(10);
  for (const file of pages) {
    if (file.endsWith("(app)/page.tsx")) continue; // samo przekierowanie na /drzewo
    const source = readFileSync(file, "utf8");
    const role = file.includes("/admin/") ? "admin" : file.includes("/historia/") ? "editor" : "viewer";
    expect(source, file).toMatch(new RegExp(`export default async function \\w+\\([^\\n]*\\) \\{\\n  await requirePage\\("${role}"\\);`));
    expect(source, file).not.toContain("generateMetadata");
  }
});
