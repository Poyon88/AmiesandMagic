import { describe, expect, it } from "vitest";
import { cartePermise, decorsPermis, estNeutre, factionDuDeck, herosPermis } from "./board-faction";

describe("faction d'un deck", () => {
  it("est celle du héros, même si les cartes en portent une autre", () => {
    expect(factionDuDeck("Templiers", ["Nordiques"])).toBe("Templiers");
  });
  it("à défaut de héros, l'unique faction des cartes", () => {
    expect(factionDuDeck(null, ["Nordiques", "Nordiques"])).toBe("Nordiques");
  });
  it("reste indéterminée sans héros ni faction unique", () => {
    expect(factionDuDeck(null, [])).toBeNull();
    expect(factionDuDeck(undefined, ["Nordiques", "Templiers"])).toBeNull();
  });
});

describe("plateaux et dos : une faction, et elle seule", () => {
  const templiers = { id: 1, faction: "Templiers", alliance: "Humains" };
  const nordiques = { id: 2, faction: "Nordiques", alliance: "Humains" };
  const dAlliance = { id: 3, faction: null, alliance: "Humains" };
  const neutre = { id: 4, faction: null, alliance: null };
  const tous = [templiers, nordiques, dAlliance, neutre];

  it("un deck ne voit que les décors de sa faction", () => {
    expect(decorsPermis(tous, "Templiers")).toEqual([templiers]);
  });
  it("un décor d'alliance sans faction n'est plus proposé à personne", () => {
    expect(decorsPermis([dAlliance], "Templiers")).toEqual([]);
    expect(estNeutre(dAlliance)).toBe(false);
  });
  it("le neutre ne sert qu'à la faction qui n'a rien à elle", () => {
    expect(decorsPermis(tous, "Sublime Porte")).toEqual([neutre]);
    expect(decorsPermis(tous, "Nordiques")).toEqual([nordiques]);
  });
  it("sans faction établie, rien n'est proposé", () => {
    expect(decorsPermis(tous, null)).toEqual([]);
  });
});

describe("héros et cartes", () => {
  it("un héros sans faction ne mène aucun deck", () => {
    expect(herosPermis(null, null)).toBe(false);
    expect(herosPermis(undefined, "Templiers")).toBe(false);
  });
  it("un héros ne mène que les cartes de sa faction ; un deck vide l'accepte", () => {
    expect(herosPermis("Templiers", "Templiers")).toBe(true);
    expect(herosPermis("Templiers", "Nordiques")).toBe(false);
    expect(herosPermis("Templiers", null)).toBe(true);
  });
  it("une fois le héros choisi, seules les cartes de sa faction entrent", () => {
    expect(cartePermise("Templiers", "Templiers")).toBe(true);
    expect(cartePermise("Nordiques", "Templiers")).toBe(false);
    expect(cartePermise(null, "Templiers")).toBe(true); // Mercenaires, Universel
    expect(cartePermise("Nordiques", null)).toBe(true); // pas encore de héros
  });
});
