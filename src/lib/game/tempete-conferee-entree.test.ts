// TEMPÊTE X CONFÉRÉE « À L'ENTRÉE EN JEU » à des unités de la main / du deck.
//
// Le don « à l'entrée » n'a pas de mode : aucune instance n'est posée, son X ne
// vit que dans `grantedKeywordX`. Les résolveurs d'entrée en jeu lisaient la
// carte seule, puis leur valeur par défaut — une Tempête 2 conférée à une unité
// à 1 mana ne lançait donc qu'un point.
import { describe, expect, it } from "vitest";
import { applyAction, initRNG } from "./engine";
import { mkCard, mkInstance, mkState } from "./test-harness";
import type { Capability, CardInstance, ComposedEffect, GameState } from "./types";

function donneur(abilityId: string, x: number): CardInstance {
  const composed: ComposedEffect = {
    content: "grant_keyword", grantAbilityId: abilityId, grantTrigger: "on_play", magnitude: { x },
    target: { entity: "unit", count: "all", side: "ally", location: "hand", designation: "automatic" },
  } as ComposedEffect;
  const caps: Capability[] = [{ uid: "cx_0", trigger: "on_play", effectKind: "immediate", abilityId: "_composed", composed }];
  return mkInstance(mkCard({ name: "Le Donneur", attack: 2, health: 2, capabilities: caps as never }));
}

function jouer(s: GameState, c: CardInstance): GameState {
  initRNG(42);
  return applyAction(s, { type: "play_card", cardInstanceId: c.instanceId });
}

function partie(abilityId: string, x: number, coutReceveuse: number) {
  const s0 = mkState();
  const lucas = donneur(abilityId, x);
  const receveuse = mkInstance(mkCard({ name: "Receveuse", mana_cost: coutReceveuse, attack: 1, health: 1 }));
  s0.players[0].hand = [lucas, receveuse];
  s0.players[0].mana = 10;
  s0.players[1].board = [mkInstance(mkCard({ name: "Ennemie", attack: 0, health: 20 }))];
  let s = jouer(s0, lucas);
  const enMain = s.players[0].hand.find((c) => c.instanceId === receveuse.instanceId)!;
  const pvAvant = s.players[1].board[0].currentHealth;
  s = jouer(s, enMain);
  return { enMain, perdus: pvAvant - s.players[1].board[0].currentHealth };
}

describe("capacité à X conférée « à l'entrée en jeu » à une unité en main", () => {
  it("Tempête 2 conférée à une unité à 1 mana inflige 2 points, pas 1", () => {
    const { enMain, perdus } = partie("tempete", 2, 1);
    expect(enMain.card.keywords as unknown as string[]).toContain("tempete");
    expect(perdus).toBe(2);
  });

  it("le X du don prime aussi sur la valeur dérivée d'un coût élevé (Tempête 2, unité à 9 mana)", () => {
    expect(partie("tempete", 2, 9).perdus).toBe(2);
  });

  it("vaut pour Cataclysme conféré", () => {
    expect(partie("cataclysme", 3, 1).perdus).toBe(3);
  });
});
