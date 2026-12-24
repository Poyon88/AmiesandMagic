// RIPOSTE CONFÉRÉE à une unité qui ne la portait pas — vu en partie le
// 2026-12-24 : « Vol de Cible » (don de Riposte 4) posé sur un Chef de Guerre
// Orc (3 mana), qui attaque ensuite ; la riposte n'infligeait que 1 dégât
// (valeur dérivée du coût en mana) au lieu de 4.
import { describe, expect, it } from "vitest";
import { applyAction, initRNG } from "./engine";
import { mkCard, mkInstance, mkState } from "./test-harness";
import type { Capability, CardInstance, GameState } from "./types";

function volDeCible(x: number): CardInstance {
  const caps = [{
    uid: "grant_0", params: { x }, targets: [{ type: "friendly_creature", label: "Cible du don" }],
    trigger: "spell_resolution", abilityId: "riposte", effectKind: "grant", grantScope: "target",
  }] as unknown as Capability[];
  return mkInstance(mkCard({ name: "Vol de Cible", card_type: "spell", attack: null, health: null, mana_cost: 0, capabilities: caps as never }));
}

function partie(): { s: GameState; chef: CardInstance; ennemi: CardInstance } {
  const s = mkState();
  const chef = mkInstance(mkCard({ name: "Chef", attack: 2, health: 3, mana_cost: 3 }));
  const ennemi = mkInstance(mkCard({ name: "Capitaine", attack: 2, health: 10, mana_cost: 4 }));
  chef.hasSummoningSickness = false;
  s.players[0].board = [chef];
  s.players[1].board = [ennemi];
  return { s, chef, ennemi };
}

describe("Riposte conférée par une action", () => {
  it("l'unité reçoit le X du don, pas la valeur dérivée de son coût", () => {
    const { s, chef } = partie();
    initRNG(42);
    const sort = volDeCible(4);
    s.players[0].hand.push(sort);
    const apres = applyAction(s, { type: "play_card", cardInstanceId: sort.instanceId, targetMap: { grant_0: chef.instanceId, target_0: chef.instanceId } });
    expect(apres.players[0].board[0].card.keywords).toContain("riposte");
    expect(apres.players[0].board[0].riposteX).toBe(4);
  });

  it("en attaquant, elle renvoie X à l'unité qui la blesse en retour", () => {
    const { s, chef, ennemi } = partie();
    initRNG(42);
    const sort = volDeCible(4);
    s.players[0].hand.push(sort);
    const dote = applyAction(s, { type: "play_card", cardInstanceId: sort.instanceId, targetMap: { grant_0: chef.instanceId, target_0: chef.instanceId } });
    const fin = applyAction(dote, { type: "attack", attackerInstanceId: chef.instanceId, targetInstanceId: ennemi.instanceId } as never);
    expect(fin.players[0].board[0].currentHealth).toBe(1); // 3 − 2 de contre-attaque
    expect(fin.players[1].board[0].currentHealth).toBe(10 - 2 - 4); // attaque + Riposte 4
  });
});
