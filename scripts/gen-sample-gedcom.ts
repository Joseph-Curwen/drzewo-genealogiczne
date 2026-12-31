import { writeFileSync } from "node:fs";
import { sampleMyHeritageGedcom } from "../tests/support/myheritage-gedcom";

/** pnpm gen:gedcom — zapisuje tests/fixtures/przyklad-myheritage.ged (GEDCOM w stylu MyHeritage z danych przykładowych). */
writeFileSync("tests/fixtures/przyklad-myheritage.ged", sampleMyHeritageGedcom());
console.log("Zapisano tests/fixtures/przyklad-myheritage.ged");
