import { describe, expect, it } from "vitest";
import { child, person, tree, union } from "../../../tests/support/tree-builder";
import { familyStats } from "./index";

describe("rodzina w liczbach", () => {
  const data = tree(
    [
      person("jan", { sex: "M", name: "Jan", surname: "Kowalski", birth: "1850-03-10", death: "1920-03-09", birthPlace: "Wieś" }),
      person("anna", { sex: "K", name: "Anna", surname: "Kowalska", birthSurname: "Nowak", birth: "1855-06-01", death: 1900, birthPlace: "Wieś" }),
      person("jan2", { sex: "M", name: "Jan", surname: "Kowalski", birth: "1876-03-02", death: 1877 }),
      person("maria", { sex: "K", name: "Maria", surname: "Kowalska", birth: "1878-03-20", death: "ok. 1950", birthPlace: "Miasto" }),
      person("ewa", { sex: "K", name: "Ewa", surname: "Kowalska", birth: "przed 1880", death: 1960 }),
      person("ochrzczony", { sex: "M", name: "Piotr", surname: "Kowalski", birth: "1881-05-05", baptism: true, death: 1950 }),
      person("zyje", { sex: "K", name: "Zofia", surname: "Lis", birth: "1990-12-24", living: true }),
    ],
    [union("u1", "jan", "anna", { start: "1875-02-01" })],
    [child("u1", "jan2"), child("u1", "maria"), child("u1", "ewa"), child("u1", "ochrzczony")],
  );
  const s = familyStats(data);

  it("długość życia: tylko dorośli z pewnymi datami urodzenia i śmierci, pełne lata", () => {
    // Jan 69 (dzień przed urodzinami), Anna 45 (bez miesiąca śmierci: różnica lat), Maria 72; dziecko, „przed” i chrzest pominięte.
    expect(s.lifespanAll).toEqual({ value: 62, n: 3 });
    expect(s.lifespan).toEqual([{ label: "1850–1899", value: 62, n: 3 }]);
  });

  it("wiek przy pierwszym ślubie osobno dla mężczyzn i kobiet, te same okresy", () => {
    expect(s.marriage.maleAll).toEqual({ value: 24, n: 1 });
    expect(s.marriage.femaleAll).toEqual({ value: 19, n: 1 });
    expect(s.marriage.male.map((b) => b.label)).toEqual(s.marriage.female.map((b) => b.label));
  });

  it("dzieci w rodzinie i największa rodzina", () => {
    expect(s.children).toEqual([
      { label: "1", value: 0 },
      { label: "2", value: 0 },
      { label: "3", value: 0 },
      { label: "4", value: 1 },
    ]);
    expect(s.childrenAll).toEqual({ value: 4, n: 1 });
    expect(s.largest).toEqual({ unionId: "u1", count: 4 });
    expect(s.tiles.find((t) => t.label === "Największa rodzina")?.href).toBe("/rodzina/u1");
  });

  it("imiona: najczęstsze i w stuleciach; link do listy osób", () => {
    expect(s.maleNames[0]).toEqual({ label: "Jan", value: 2, href: "/osoby?q=Jan" });
    expect(s.namesByCentury.map((r) => r.century)).toEqual(["XIX wiek", "XX wiek"]);
    expect(s.namesByCentury[1].female).toEqual([{ label: "Zofia", value: 1, href: "/osoby?q=Zofia" }]);
  });

  it("miesiące urodzin tylko z dokładnych dat urodzenia (chrzest nie udaje urodzenia)", () => {
    expect(s.months).toHaveLength(12);
    expect(s.months[2]).toEqual({ label: "marzec", value: 3 });
    expect(s.months[4].value).toBe(0);
    expect(s.monthsTotal).toBe(5);
  });

  it("nazwiska od urodzenia (formy męska i żeńska razem), miejsca urodzenia, kafle", () => {
    expect(s.surnames[0]).toMatchObject({ label: "Kowalski / Kowalska", value: 5 });
    expect(s.birthPlaces[0]).toEqual({ label: "Wieś", value: 2 });
    expect(s.tiles[0]).toMatchObject({ label: "Osoby w drzewie", value: "7", note: "w tym żyjących: 1" });
    expect(s.tiles.find((t) => t.label === "Najdawniejsze urodzenie")?.value).toBe("1850");
  });

  it("puste drzewo nie wywraca strony", () => {
    const empty = familyStats(tree([]));
    expect(empty.lifespan).toEqual([]);
    expect(empty.children).toEqual([]);
    expect(empty.lifespanAll).toBeNull();
  });
});
