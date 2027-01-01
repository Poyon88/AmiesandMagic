// Double Attaque CONFÉRÉE en cours de tour (« Grande Cavalcade » : Double
// Attaque à tous les alliés). L'attaque supplémentaire doit valoir dès le tour
// où la capacité est gagnée, pas seulement au tour suivant.
import { describe, expect, it } from "vitest";
import { applyAction, canAttack, initRNG } from "./engine";
import { mkCard, mkInstance, mkState } from "./test-harness";
import type { Capability, CardInstance, GameState } from "./types";

function cavalcade(): CardInstance {
  const cap: Capability = {
    uid: "c_cav", trigger: "spell_resolution", effectKind: "immediate", abilityId: "_composed",
    composed: {
      content: "grant_keyword", grantAbilityId: "celerite",
      target: { entity: "unit", count: "all", side: "ally", location: "board", designation: "automatic" },
    },
  };
  return mkInstance(mkCard({ card_type: "spell", attack: null, health: null, capabilities: [cap] }));
}
function jouer(state: GameState, ci: CardInstance): GameState {
  initRNG(42);
  state.players[0].hand.push(ci);
  return applyAction(state, { type: "play_card", cardInstanceId: ci.instanceId });
}
function attaquer(state: GameState, id: string): GameState {
  return applyAction(state, { type: "attack", attackerInstanceId: id, targetInstanceId: "enemy_hero" });
}
const unite = (s: GameState, id: string) => s.players[0].board.find((c) => c.instanceId === id)!;

describe("Double Attaque conférée en cours de tour", () => {
  it("jouée AVANT d'attaquer : l'unité attaque deux fois ce tour-ci", () => {
    const s0 = mkState();
    const u = mkInstance(mkCard({ attack: 2, health: 5 }));
    s0.players[0].board = [u];
    let s = jouer(s0, cavalcade());
    expect(unite(s, u.instanceId).attacksRemaining).toBe(2);
    s = attaquer(s, u.instanceId);
    expect(canAttack(s, u.instanceId)).toBe(true);
    s = attaquer(s, u.instanceId);
    expect(canAttack(s, u.instanceId)).toBe(false);
    expect(s.players[1].hero.hp).toBe(s0.players[1].hero.hp - 4);
  });

  it("jouée APRÈS une première attaque : l'unité se redresse et attaque encore une fois", () => {
    const s0 = mkState();
    const u = mkInstance(mkCard({ attack: 2, health: 5 }));
    s0.players[0].board = [u];
    let s = attaquer(s0, u.instanceId);
    expect(canAttack(s, u.instanceId)).toBe(false);
    s = jouer(s, cavalcade());
    expect(canAttack(s, u.instanceId)).toBe(true);
    s = attaquer(s, u.instanceId);
    expect(canAttack(s, u.instanceId)).toBe(false);
  });

  it("une unité qui avait déjà Double Attaque ne gagne pas de troisième attaque", () => {
    const s0 = mkState();
    const u = mkInstance(mkCard({ attack: 2, health: 5, keywords: ["celerite"] as never }));
    u.attacksRemaining = 2;
    s0.players[0].board = [u];
    const s = jouer(s0, cavalcade());
    expect(unite(s, u.instanceId).attacksRemaining).toBe(2);
  });

  it("une unité engagée par un pouvoir activé reste engagée", () => {
    const s0 = mkState();
    const u = mkInstance(mkCard({ attack: 2, health: 5 }));
    u.tapped = true;
    s0.players[0].board = [u];
    const s = jouer(s0, cavalcade());
    expect(canAttack(s, u.instanceId)).toBe(false);
  });

  it("une unité arrivée ce tour-ci garde son mal d'invocation", () => {
    const s0 = mkState();
    const u = mkInstance(mkCard({ attack: 2, health: 5 }));
    u.hasSummoningSickness = true;
    s0.players[0].board = [u];
    const s = jouer(s0, cavalcade());
    expect(canAttack(s, u.instanceId)).toBe(false);
  });
});
