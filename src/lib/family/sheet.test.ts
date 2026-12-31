import { describe, expect, it } from "vitest";
import { child, person, tree, union } from "../../../tests/support/tree-builder";
import { familySheet, lifeYears } from "./sheet";

const data = tree(
  [
    person("dziadek", { sex: "M", name: "Józef", surname: "Kowalski" }),
    person("babcia", { sex: "K", name: "Zofia", surname: "Kowalska" }),
    person("anna", { sex: "K", name: "Anna", surname: "Kowalska", birthSurname: "Nowak", birth: 1855 }),
    person("jan", { sex: "M", name: "Jan", surname: "Kowalski", birth: "1850-03-10", death: "1920-03-09" }),
    person("druga", { sex: "K", name: "Helena", surname: "Kowalska" }),
    person("c1", { sex: "K", name: "Maria", surname: "Kowalska", birth: 1878 }),
    person("c2", { sex: "M", name: "Piotr", surname: "Kowalski", birth: 1876, death: 1877 }),
    person("c3", { sex: "M", name: "Adam", surname: "Kowalski", birth: 1880 }),
    person("ziec", { sex: "M", name: "Karol", surname: "Lis" }),
  ],
  [
    union("u0", "dziadek", "babcia"),
    // Żona wpisana jako pierwsza — w karcie i tak pierwszy jest mąż.
    union("u1", "anna", "jan", { start: "1875-02-01" }),
    { ...union("u2", "jan", "druga", { start: 1902 }), orderA: 2 },
    union("u3", "c1", "ziec"),
  ],
  [child("u0", "jan"), child("u1", "c1"), child("u1", "c2"), child("u1", "c3", "adoptowane")],
);

describe("karta rodziny", () => {
  const sheet = familySheet(data, "u1")!;

  it("mąż pierwszy, rodzice małżonków i inne związki", () => {
    expect(sheet.title).toBe("Jan Kowalski i Anna Kowalska z d. Nowak");
    expect(sheet.partners.map((p) => [p.person.id, p.role])).toEqual([
      ["jan", "Mąż"],
      ["anna", "Żona"],
    ]);
    expect(sheet.partners[0].origin).toMatchObject({ unionId: "u0", father: { id: "dziadek" }, mother: { id: "babcia" } });
    expect(sheet.partners[1].origin).toBeNull();
    expect(sheet.partners[0].others).toEqual([{ unionId: "u2", label: "Helena Kowalska" }]);
  });

  it("dzieci w kolejności urodzenia, z wiekiem, rodzajem powiązania i własnymi rodzinami", () => {
    expect(sheet.children.map((c) => c.person.id)).toEqual(["c2", "c1", "c3"]);
    expect(sheet.children[0].age).toBe(1);
    expect(sheet.children[1].families).toEqual([{ unionId: "u3", label: "Karol Lis" }]);
    expect(sheet.children[2].relation).toBe("adoptowane");
  });

  it("nieznany związek → null; związek z jednym rodzicem działa", () => {
    expect(familySheet(data, "nie-ma")).toBeNull();
    const single = familySheet(tree([person("m", { sex: "K" }), person("d")], [union("u", "m", null, { type: "nieznany" })], [child("u", "d")]), "u")!;
    expect(single.partners.map((p) => p.role)).toEqual(["Matka"]);
    expect(single.children).toHaveLength(1);
  });

  it("wiek z pewnych dat, dzień przed urodzinami się nie liczy", () => {
    expect(lifeYears(person("x", { birth: "1850-03-10", death: "1920-03-09" }))).toBe(69);
    expect(lifeYears(person("x", { birth: "przed 1850", death: 1920 }))).toBeNull();
    expect(lifeYears(person("x", { birth: 1850 }))).toBeNull();
  });
});
