// Pouvoir de héros « Renouveau » (Lioraë) : Prescience 4, déclenchée une fois.
// Prescience est une capacité d'UNITÉ sans forme action : le pouvoir tombait
// dans le repli muet — mana et utilisation consommés, aucune carte piochée.
import { describe, expect, it } from "vitest";
import { applyAction } from "./engine";
import { mkCard, mkInstance, mkState } from "./test-harness";
import type { GameState, HeroDefinition } from "./types";

const HEROS: HeroDefinition = {
  id: 74, name: "Fée", race: "Fées", powerName: "Renouveau", powerCost: 2, powerUsageLimit: 1,
  powerDescription: "Piochez des cartes jusqu'à avoir 4 cartes en main.",
  powerEffect: { mode: "spell_trigger", keywordId: "prescience", params: { amount: 4 } },
} as HeroDefinition;

function partie(enMain: number, enDeck: number): GameState {
  const s = mkState();
  const p = s.players[0];
  p.hero.heroDefinition = HEROS;
  p.mana = 5;
  p.hand = Array.from({ length: enMain }, (_, i) => mkInstance(mkCard({ name: `Main ${i}` })));
  p.deck = Array.from({ length: enDeck }, (_, i) => mkInstance(mkCard({ name: `Deck ${i}` })));
  return s;
}

const activer = (s: GameState) => applyAction(s, { type: "hero_power" } as never);

describe("pouvoir de héros : Prescience", () => {
  it("main vide : pioche jusqu'à 4 cartes, paie 2 mana et consomme l'utilisation", () => {
    const s = activer(partie(0, 10));
    expect(s.players[0].hand).toHaveLength(4);
    expect(s.players[0].deck).toHaveLength(6);
    expect(s.players[0].mana).toBe(3);
    expect(s.players[0].hero.heroPowerActivationsUsed).toBe(1);
  });

  it("complète la main sans dépasser 4", () => {
    expect(activer(partie(3, 10)).players[0].hand).toHaveLength(4);
    expect(activer(partie(5, 10)).players[0].hand).toHaveLength(5);
  });

  it("s'arrête quand le deck est vide, sans fatigue", () => {
    const s = activer(partie(0, 2));
    expect(s.players[0].hand).toHaveLength(2);
    expect(s.players[0].hero.hp).toBe(partie(0, 2).players[0].hero.hp);
  });
});

describe("capacités déclenchables par un pouvoir de héros", () => {
  it("Prescience l'est ; une passive d'unité ne l'est pas", async () => {
    const { pouvoirDeclenchable } = await import("./hero-power");
    expect(pouvoirDeclenchable("prescience")).toBe(true);
    expect(pouvoirDeclenchable("impact")).toBe(true);
    expect(pouvoirDeclenchable("taunt")).toBe(false);
  });
});
