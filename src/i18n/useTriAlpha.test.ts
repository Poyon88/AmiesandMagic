// Le tri des listes suit la LANGUE ACTIVE et le libellé AFFICHÉ, pas la clé
// française qui indexe alliances, factions, races et capacités.
import { describe, expect, it } from "vitest";
import { triAlpha } from "./useTriAlpha";

describe("triAlpha", () => {
  const EN: Record<string, string> = { Nains: "Dwarves", Elfes: "Elves", Orcs: "Orcs", "Morts-Vivants": "Undead", Hommes: "Humans" };

  it("trie sur le libellé affiché, pas sur la clé française", () => {
    const cles = ["Elfes", "Hommes", "Morts-Vivants", "Nains", "Orcs"]; // ordre alphabétique FRANÇAIS
    expect(triAlpha(cles, (k) => EN[k], "en")).toEqual(["Nains", "Elfes", "Hommes", "Orcs", "Morts-Vivants"]);
  });

  it("ignore accents et casse en français", () => {
    expect(triAlpha(["Zèle", "éveil", "Elfe", "Ombre"], (x) => x, "fr")).toEqual(["Elfe", "éveil", "Ombre", "Zèle"]);
  });

  it("applique les règles de la langue : « ä » après « z » en suédois, avec « a » en allemand", () => {
    const mots = ["Zug", "Ärger", "Apfel"];
    expect(triAlpha(mots, (x) => x, "de")).toEqual(["Apfel", "Ärger", "Zug"]);
    expect(triAlpha(mots, (x) => x, "sv")).toEqual(["Apfel", "Zug", "Ärger"]);
  });

  it("ne modifie pas la liste reçue", () => {
    const liste = ["b", "a"];
    triAlpha(liste, (x) => x, "fr");
    expect(liste).toEqual(["b", "a"]);
  });
});
