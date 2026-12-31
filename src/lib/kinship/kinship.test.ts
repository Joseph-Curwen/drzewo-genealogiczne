import { describe, expect, it } from "vitest";
import { buildSeedRows, sampleId } from "@/lib/seed";
import type { Sex, TreeData, TreeUnion } from "@/lib/tree/model";
import { treeFromSeed } from "../../../tests/support/layout-from-seed";
import { kinIndex, kinSummary, pathSet, relationship, stepLabel, type Relation } from ".";

/*
  Każdy termin ze specyfikacji 9.3 na jednej syntetycznej rodzinie (A = „ja”) + przypadki z danych przykładowych.
*/

type ChildRel = TreeData["children"][number]["relation"];

function family() {
  const persons: TreeData["persons"] = [];
  const unions: TreeUnion[] = [];
  const children: TreeData["children"] = [];
  const person = (id: string, sex: Sex) =>
    persons.push({
      id,
      givenNames: [id],
      surname: null,
      birthSurname: null,
      otherSurnames: [],
      nickname: null,
      sex,
      occupation: null,
      birth: null,
      death: null,
      hasDeath: false,
      living: true,
      photo: null,
    });
  const union = (
    id: string,
    a: string | null,
    b: string | null,
    kids: (string | [string, ChildRel])[] = [],
    opts: { type?: TreeUnion["type"]; end?: TreeUnion["endReason"] } = {},
  ) => {
    unions.push({ id, partnerA: a, partnerB: b, type: opts.type ?? "malzenstwo", orderA: 1, orderB: 1, endReason: opts.end ?? null, start: null, end: null });
    for (const k of kids) {
      const [childId, relation] = typeof k === "string" ? [k, "biologiczne" as ChildRel] : k;
      children.push({ id: `${id}-${childId}`, unionId: id, childId, relation, isPrimary: true, birthOrder: null });
    }
  };

  const M = ["ja", "oj", "dz", "pdz", "ppdz", "stryj", "dzM", "wuj", "dzc", "brat", "bp", "oc", "syn", "wnuk", "prawnuk", "tesc", "szwagier", "exmaz", "pasierb", "ziec", "bratanek", "szwagierS", "siostrzeniec", "kuzynS", "kuzynC", "c1", "c2", "bratanekSyn", "x1"];
  const K = ["mat", "bb", "pbb", "ppbb", "ciotkaO", "bbM", "ciotkaM", "bcz", "siostra", "sp", "mac", "zona", "corka", "adopt", "wnuczka", "synowa", "tesciowa", "szwagierka", "pasierbica", "bratowa", "bratanica", "siostrzenica", "stryjenka", "wujenka", "kuzynkaW", "exzona", "partnerka", "y1", "y2", "y3", "y4", "y5"];
  M.forEach((id) => person(id, "M"));
  K.forEach((id) => person(id, "K"));

  union("U00", "ppdz", "ppbb", ["pdz"]);
  union("U0", "pdz", "pbb", ["dz", "dzc", "bcz"]);
  union("U1", "dz", "bb", ["oj", "stryj", "ciotkaO"]);
  union("U2", "dzM", "bbM", ["mat", "wuj", "ciotkaM"]);
  union("U3", "oj", "mat", ["ja", "siostra", "brat"]);
  union("U4", "oj", "mac", ["bp"]);
  union("U5", "mat", "oc", ["sp"]);
  union("U6", "ja", "zona", ["syn", "corka", ["adopt", "adoptowane"]]);
  union("U7", "tesc", "tesciowa", ["zona", "szwagier", "szwagierka"]);
  union("U8", "zona", "exmaz", ["pasierb", "pasierbica"]);
  union("U9", "syn", "synowa", ["wnuk"]);
  union("U10", "wnuk", "y1", ["prawnuk"]);
  union("U11", "corka", "ziec", ["wnuczka"]);
  union("U12", "brat", "bratowa", ["bratanek", "bratanica"]);
  union("U13", "siostra", "szwagierS", ["siostrzeniec", "siostrzenica"]);
  union("U14", "stryj", "stryjenka", ["kuzynS"]);
  union("U15", "wuj", "wujenka", ["kuzynkaW"]);
  union("U16", "ciotkaO", null, ["kuzynC"], { type: "nieznany" });
  union("U17", "dzc", "y2", ["c1"]);
  union("U18", "c1", "y3", ["c2"]);
  union("U19", "ja", "exzona", [], { end: "rozwod" });
  union("U20", "bratanek", "y4", ["bratanekSyn"]);
  union("U21", "bp", "partnerka", [], { type: "nieformalny" });
  union("U22", "dzM", "y5", []); // drugi związek dziadka ze strony matki, bez dzieci

  const tree: TreeData = { persons, unions, children, guardianships: [], familyName: null };
  return kinIndex(tree);
}

const index = family();
const rel = (x: string, a = "ja"): Relation[] => relationship(index, a, x);
const main = (x: string, a = "ja") => {
  const r = rel(x, a)[0];
  return r ? [r.term, ...r.details].join(" · ") : "brak";
};

describe("pokrewieństwo w linii prostej", () => {
  it.each([
    ["oj", "ojciec"],
    ["mat", "matka"],
    ["dz", "dziadek · ze strony ojca"],
    ["bbM", "babcia · ze strony matki"],
    ["pdz", "pradziadek · ze strony ojca"],
    ["pbb", "prababcia · ze strony ojca"],
    ["ppdz", "prapradziadek · ze strony ojca"],
    ["ppbb", "praprababcia · ze strony ojca"],
    ["syn", "syn"],
    ["corka", "córka"],
    ["wnuk", "wnuk"],
    ["wnuczka", "wnuczka"],
    ["prawnuk", "prawnuk"],
  ])("%s → %s", (x, expected) => expect(main(x)).toBe(expected));
});

describe("rodzeństwo i krewni boczni", () => {
  it.each([
    ["brat", "brat"],
    ["siostra", "siostra"],
    ["bp", "brat przyrodni · wspólny ojciec"],
    ["sp", "siostra przyrodnia · wspólna matka"],
    ["stryj", "stryj"],
    ["wuj", "wuj"],
    ["ciotkaO", "ciotka · ze strony ojca"],
    ["ciotkaM", "ciotka · ze strony matki"],
    ["bratanek", "bratanek"],
    ["bratanica", "bratanica"],
    ["siostrzeniec", "siostrzeniec"],
    ["siostrzenica", "siostrzenica"],
    ["kuzynS", "kuzyn pierwszego stopnia · ze strony ojca"],
    ["kuzynkaW", "kuzynka pierwszego stopnia · ze strony matki"],
    ["kuzynC", "kuzyn pierwszego stopnia · ze strony ojca"],
    ["c2", "kuzyn drugiego stopnia · ze strony ojca"],
    ["dzc", "dziadek cioteczny · ze strony ojca"],
    ["bcz", "babcia cioteczna · ze strony ojca"],
  ])("%s → %s", (x, expected) => expect(main(x)).toBe(expected));

  it("krótkie nazwy mają wyjaśnienie słowami, kuzyni — nazwę tradycyjną", () => {
    expect(rel("stryj")[0].explain).toBe("brat ojca");
    expect(rel("wuj")[0].explain).toBe("brat matki");
    expect(rel("ciotkaO")[0].explain).toBe("siostra ojca");
    expect(rel("bratanica")[0].explain).toBe("córka brata");
    expect(rel("siostrzeniec")[0].explain).toBe("syn siostry");
    expect(rel("dzc")[0].explain).toBe("brat dziadka");
    expect(rel("kuzynS")[0].alias).toBe("brat stryjeczny");
    expect(rel("kuzynkaW")[0].alias).toBe("siostra wujeczna");
    expect(rel("kuzynC")[0].alias).toBe("brat cioteczny");
  });

  it("brak krótkiej nazwy → opis ścieżki", () => {
    expect(main("bratanekSyn")).toBe("wnuk brata");
    expect(main("c1")).toBe("kuzyn ojca · ze strony ojca");
    expect(main("ja", "dzc")).toBe("wnuk brata");
    expect(main("ja", "c2")).toBe("kuzyn drugiego stopnia · ze strony ojca");
  });

  it("w drugą stronę", () => {
    expect(main("ja", "dz")).toBe("wnuk");
    expect(main("ja", "stryj")).toBe("bratanek");
    expect(main("ja", "wuj")).toBe("siostrzeniec");
    expect(main("ja", "ppdz")).toBe("praprawnuk");
  });

  it("adopcja jest oznaczona", () => {
    expect(main("adopt")).toBe("córka · przez adopcję");
    expect(main("syn", "adopt")).toBe("brat · przez adopcję");
  });
});

describe("powinowactwo", () => {
  it.each([
    ["zona", "żona"],
    ["exzona", "była żona · rozwód"],
    ["ja", "mąż", "zona"],
    ["oc", "ojczym"],
    ["mac", "macocha"],
    ["pasierb", "pasierb"],
    ["pasierbica", "pasierbica"],
    ["tesc", "teść"],
    ["tesciowa", "teściowa"],
    ["ziec", "zięć"],
    ["synowa", "synowa"],
    ["szwagier", "szwagier"],
    ["szwagierka", "szwagierka"],
    ["szwagierS", "szwagier"],
    ["bratowa", "bratowa"],
    ["stryjenka", "stryjenka"],
    ["wujenka", "wujenka"],
    ["partnerka", "partnerka brata przyrodniego · wspólny ojciec"],
    ["exzona", "była żona brata · rozwód", "siostra"],
    ["exmaz", "brak"], // dwa kroki przez związki — poza zakresem
    ["y5", "żona dziadka · ze strony matki"],
  ] as [string, string, string?][])("%s → %s", (x, expected, a) => expect(main(x, a ?? "ja")).toBe(expected));

  it("ojczym ma wyjaśnienie, ścieżka prowadzi przez związek", () => {
    const r = rel("oc")[0];
    expect(r.explain).toBe("mąż matki");
    expect(r.path.map((s) => [s.to, s.kind])).toEqual([
      ["mat", "rodzic"],
      ["oc", "partner"],
    ]);
    expect(r.path.map((s) => stepLabel(index, s))).toEqual(["matka", "mąż"]);
  });

  it("ścieżka do podświetlenia na drzewie: osoby i związki", () => {
    const r = rel("kuzynS")[0];
    const set = pathSet(index, "ja", r.path);
    expect([...set.persons].sort()).toEqual(["bb", "dz", "ja", "kuzynS", "oj", "stryj"].sort());
    expect([...set.unions].sort()).toEqual(["U1", "U14", "U3"].sort());
  });

  it("jedno zdanie do karty osoby", () => {
    const rel = (term: string, over: Partial<Relation> = {}): Relation => ({ kind: "pokrewienstwo", term, explain: null, details: [], alias: null, path: [], ...over });
    expect(kinSummary([rel("stryj", { explain: "brat ojca", details: ["ze strony ojca"] })])).toBe("stryj (brat ojca)");
    expect(kinSummary([rel("babcia", { details: ["ze strony matki"] })])).toBe("babcia, ze strony matki");
    expect(kinSummary([rel("ojczym", { explain: "mąż matki", details: ["przez adopcję"] })])).toBe("ojczym (mąż matki, przez adopcję)");
    expect(kinSummary([rel("żona"), rel("kuzynka drugiego stopnia")])).toBe("żona, a także kuzynka drugiego stopnia");
    expect(kinSummary([])).toBe("");
  });
  it("brak związku i ta sama osoba", () => {
    const lonely = kinIndex({
      persons: [
        { id: "a", givenNames: [], surname: null, birthSurname: null, otherSurnames: [], nickname: null, sex: "M", occupation: null, birth: null, death: null, hasDeath: false, living: true, photo: null },
        { id: "b", givenNames: [], surname: null, birthSurname: null, otherSurnames: [], nickname: null, sex: "K", occupation: null, birth: null, death: null, hasDeath: false, living: true, photo: null },
      ],
      unions: [],
      children: [],
      guardianships: [],
      familyName: null,
    });
    expect(relationship(lonely, "a", "b")).toEqual([]);
    expect(relationship(lonely, "a", "a")[0].term).toBe("ta sama osoba");
  });
});

describe("dane przykładowe", () => {
  const sample = kinIndex(treeFromSeed(buildSeedRows()));
  const id = sampleId;
  const terms = (x: string, a: string) => relationship(sample, id(a), id(x)).map((r) => [r.term, ...r.details].join(" · "));

  it("małżeństwo kuzynów drugiego stopnia (pedigree collapse): obie relacje", () => {
    expect(terms("p22", "p19")).toEqual(["żona", "kuzynka drugiego stopnia · ze strony ojca"]);
    expect(terms("p19", "p22")).toEqual(["mąż", "kuzyn drugiego stopnia · ze strony matki"]);
  });

  it("rodzina po rozwodzie i powtórnym ślubie", () => {
    expect(terms("p27", "p26")).toEqual(["ojczym"]); // Tadeusz dla Piotra (bez adopcji)
    expect(terms("p27", "p28")).toEqual(["ojciec · przez adopcję"]); // Tadeusz dla Magdaleny
    expect(terms("p29", "p26")).toEqual(["brat przyrodni · wspólna matka"]); // Tomasz Wróbel dla Piotra
    expect(terms("p28", "p26")).toEqual(["siostra"]); // Magdalena dla Piotra
    expect(terms("p25", "p23")).toEqual(["była żona · rozwód"]); // Ewa dla Andrzeja
  });

  it("rodzeństwo przyrodnie w pokoleniu wyżej", () => {
    expect(terms("p11", "p19")).toEqual(["ciotka · ze strony ojca · przez rodzeństwo przyrodnie"]); // Helena dla Kazimierza
    expect(terms("p11", "p10")).toEqual(["siostra przyrodnia · wspólna matka"]); // Helena dla Stanisława
    expect(terms("p05", "p11")).toEqual(["brat przyrodni · wspólny ojciec"]); // Jan dla Heleny
  });

  it("adopcja i nieznany ojciec", () => {
    expect(terms("p34", "p21")).toEqual(["córka · przez adopcję"]); // Krystyna dla Danuty
    expect(terms("p32", "p21")).toEqual(["siostrzeniec"]); // Jerzy dla Danuty (bliźniaczki matki)
  });
});
