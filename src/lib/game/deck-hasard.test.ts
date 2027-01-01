// DECK AU HASARD — le tirage rend toujours un deck que le constructeur
// accepterait, ou rien.
import { describe, expect, it } from "vitest";
import { COURBE_DECK_HASARD, factionsTirables, genererDeckAuHasard } from "./deck-hasard";
import { capabilityLimitFor } from "./constants";
import { mkCard } from "./test-harness";
import type { Card, Keyword } from "./types";

const graine = (g: number) => () => ((g = (g * 16807) % 2147483647) - 1) / 2147483646;
const F = "Le Royaume du Nord";
const heros = [{ id: 1, faction: F }, { id: 2, faction: F }, { id: 3, faction: "Autre" }];

/** Une faction bien fournie : 8 unités et 4 actions Communes par coût. */
function catalogue(extra: Partial<Card> = {}, faction = F): Card[] {
  const out: Card[] = [];
  for (let cout = 1; cout <= 10; cout++) {
    for (let i = 0; i < 8; i++) out.push(mkCard({ name: `U${cout}-${i}`, mana_cost: cout, faction, alliance: "Humains", rarity: "Commune", ...extra }));
    for (let i = 0; i < 4; i++) out.push(mkCard({ name: `A${cout}-${i}`, mana_cost: cout, card_type: "spell", attack: null, health: null, faction, alliance: "Humains", rarity: "Commune", ...extra }));
  }
  return out;
}
const parId = (cartes: Card[]) => new Map(cartes.map((c) => [c.id, c]));
const aPlat = (cartes: Card[], deck: { card_id: number; quantity: number }[]) => {
  const m = parId(cartes);
  return deck.flatMap((d) => Array.from({ length: d.quantity }, () => m.get(d.card_id)!));
};

describe("deck au hasard — composition", () => {
  const cartes = catalogue();
  const deck = genererDeckAuHasard({ cartes, heros, faction: F, rng: graine(7) })!;
  const liste = aPlat(cartes, deck.cards);

  it("50 cartes, toutes de la faction, héros de la faction", () => {
    expect(liste).toHaveLength(50);
    expect(new Set(liste.map((c) => c.faction))).toEqual(new Set([F]));
    expect([1, 2]).toContain(deck.heroId);
  });

  it("suit la courbe de mana visée quand le vivier le permet", () => {
    const parCout = Array.from({ length: 10 }, (_, i) => liste.filter((c) => c.mana_cost === i + 1).length);
    expect(parCout).toEqual([...COURBE_DECK_HASARD]);
  });

  it("32 unités et 18 actions", () => {
    expect(liste.filter((c) => c.card_type === "creature")).toHaveLength(32);
  });

  it("jamais plus de 3 exemplaires d'une Commune", () => {
    expect(Math.max(...deck.cards.map((c) => c.quantity))).toBeLessThanOrEqual(3);
  });

  it("même graine, même deck", () => {
    expect(genererDeckAuHasard({ cartes, heros, faction: F, rng: graine(7) })).toEqual(deck);
  });
});

describe("deck au hasard — règles de deck", () => {
  it("un seul exemplaire hors Commune, dans la limite des emplacements (20 au plus)", () => {
    const cartes = [...catalogue(), ...catalogue({ rarity: "Rare" }), ...catalogue({ rarity: "Légendaire" })];
    for (const g of [1, 2, 3, 4, 5]) {
      const deck = genererDeckAuHasard({ cartes, heros, faction: F, rng: graine(g) })!;
      const m = parId(cartes);
      const horsCommune = deck.cards.filter((d) => m.get(d.card_id)!.rarity !== "Commune");
      expect(horsCommune.every((d) => d.quantity === 1)).toBe(true);
      const uniques = horsCommune.filter((d) => m.get(d.card_id)!.rarity === "Légendaire").length;
      expect(uniques).toBeLessThanOrEqual(2);
      // Rare : ses 6 emplacements + ceux, libres, des raretés supérieures.
      expect(horsCommune.length).toBeLessThanOrEqual(2 + 4 + 6 + 8);
    }
  });

  it("le plafond par capacité n'est jamais dépassé", () => {
    // Toutes les unités portent Traque : le tirage doit s'arrêter au plafond
    // et compléter par des actions.
    const cartes = catalogue().map((c) => (c.card_type === "creature" ? { ...c, keywords: ["charge"] as Keyword[] } : c));
    const pleinDActions = [...cartes, ...catalogue().filter((c) => c.card_type === "spell")];
    const deck = genererDeckAuHasard({ cartes: pleinDActions, heros, faction: F, rng: graine(3) })!;
    const traque = aPlat(pleinDActions, deck.cards).filter((c) => c.keywords.includes("charge" as Keyword)).length;
    expect(traque).toBe(capabilityLimitFor("charge"));
  });

  it("un coût sans carte est complété par le coût voisin", () => {
    const cartes = catalogue().filter((c) => c.mana_cost !== 2);
    const liste = aPlat(cartes, genererDeckAuHasard({ cartes, heros, faction: F, rng: graine(9) })!.cards);
    expect(liste).toHaveLength(50);
    expect(liste.some((c) => c.mana_cost === 2)).toBe(false);
    expect(liste.filter((c) => c.mana_cost === 1 || c.mana_cost === 3).length).toBe(6 + 9 + 9);
  });

  it("ni Mercenaires, ni Universel, ni objet, ni carte hors deck", () => {
    const intrus = [
      mkCard({ name: "Mercenaire", mana_cost: 1, faction: F, alliance: "Mercenaires", rarity: "Commune" }),
      mkCard({ name: "Objet", mana_cost: 1, card_type: "item", faction: F, alliance: "Humains", rarity: "Commune" }),
      mkCard({ name: "Hors deck", mana_cost: 1, faction: F, alliance: "Humains", rarity: "Commune", deckable: false }),
    ];
    const cartes = [...catalogue(), ...intrus];
    for (const g of [1, 2, 3]) {
      const ids = new Set(genererDeckAuHasard({ cartes, heros, faction: F, rng: graine(g) })!.cards.map((c) => c.card_id));
      expect(intrus.some((c) => ids.has(c.id))).toBe(false);
    }
  });
});

describe("deck au hasard — impossible", () => {
  it("vivier trop mince : rien", () => {
    expect(genererDeckAuHasard({ cartes: catalogue().slice(0, 10), heros, faction: F, rng: graine(1) })).toBeNull();
  });
  it("aucun héros de la faction : rien", () => {
    expect(genererDeckAuHasard({ cartes: catalogue(), heros: [{ id: 3, faction: "Autre" }], faction: F, rng: graine(1) })).toBeNull();
  });
  it("factionsTirables ne garde que les factions jouables", () => {
    const cartes = [...catalogue(), ...catalogue({}, "Autre").slice(0, 5)];
    expect(factionsTirables(cartes, heros)).toEqual([F]);
  });
});
