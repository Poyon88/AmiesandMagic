import { describe, it, expect } from "vitest";
import { lireHistorique } from "./historique-vocabulaire";

describe("historique d'avant le renommage faction → alliance", () => {
  it("convertit les clés en profondeur, pas les valeurs", () => {
    const ancien = {
      factionCardPool: [{ id: 1, faction: "Elfes", clan: "Les Sylvains" }],
      players: [{ hand: [{ card: { faction: "Humains", capabilities: [{ pool: { faction: "Humains" } }] } }] }],
      note: "faction",
    };
    expect(lireHistorique(ancien)).toEqual({
      allianceCardPool: [{ id: 1, alliance: "Elfes", clan: "Les Sylvains" }],
      players: [{ hand: [{ card: { alliance: "Humains", capabilities: [{ pool: { alliance: "Humains" } }] } }] }],
      note: "faction",
    });
  });

  it("laisse intact, sans copie, un document déjà au nouveau format", () => {
    const nouveau = { allianceCardPool: [{ alliance: "Elfes" }], seq: 3 };
    expect(lireHistorique(nouveau)).toBe(nouveau);
  });

  it("ne modifie pas l'objet reçu", () => {
    const ancien = { card: { faction: "Nains" } };
    lireHistorique(ancien);
    expect(ancien).toEqual({ card: { faction: "Nains" } });
  });

  it("passe les valeurs simples et nulles", () => {
    expect(lireHistorique(null)).toBeNull();
    expect(lireHistorique(7)).toBe(7);
  });
});
