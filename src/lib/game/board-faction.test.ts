import { describe, expect, it } from "vitest";
import { factionDuDeck, plateauPermis } from "./board-faction";

describe("clan d'un deck", () => {
  it("est celui du héros, même si les cartes en portent un autre", () => {
    expect(factionDuDeck("Templiers", ["Nordiques"])).toBe("Templiers");
  });
  it("à défaut de héros de clan, l'unique clan des cartes", () => {
    expect(factionDuDeck(null, ["Nordiques", "Nordiques"])).toBe("Nordiques");
  });
  it("reste indéterminé sans héros de clan ni clan unique", () => {
    expect(factionDuDeck(null, [])).toBeNull();
    expect(factionDuDeck(undefined, ["Nordiques", "Templiers"])).toBeNull();
  });
});

describe("plateau de clan", () => {
  it("un plateau sans clan va à tous les decks", () => {
    expect(plateauPermis(null, null)).toBe(true);
    expect(plateauPermis(null, "Templiers")).toBe(true);
  });
  it("un plateau de clan ne va qu'au deck de ce clan", () => {
    expect(plateauPermis("Templiers", "Templiers")).toBe(true);
    expect(plateauPermis("Templiers", "Nordiques")).toBe(false);
    expect(plateauPermis("Templiers", null)).toBe(false);
  });
});
