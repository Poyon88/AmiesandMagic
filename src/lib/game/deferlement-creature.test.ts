// Déferlement X en forme UNITÉ : X dégâts à toutes les unités ENNEMIES, à
// l'entrée en jeu ou sur un autre déclencheur. Les unités du porteur, les
// héros et le porteur lui-même ne sont pas touchés.
import { describe, expect, it } from "vitest";
import { applyAction } from "./engine";
import { mkCard, mkInstance, mkState } from "./test-harness";
import type { GameAction } from "./types";

function play(state: ReturnType<typeof mkState>, ci: ReturnType<typeof mkInstance>): GameAction {
  state.players[0].hand.push(ci);
  return { type: "play_card", cardInstanceId: ci.instanceId };
}
const porteur = (extra: Record<string, unknown> = {}) => mkInstance(mkCard({
  name: "Porteur", mana_cost: 3, attack: 2, health: 2,
  keywords: ["deferlement"], keyword_instances: [{ id: "deferlement", x: 3 }], ...extra,
}));

describe("Déferlement X — unité", () => {
  it("à l'entrée en jeu : X à chaque unité ennemie, rien aux alliées, au porteur ni aux héros", () => {
    const s = mkState();
    s.players[0].board.push(mkInstance(mkCard({ name: "Allie", attack: 1, health: 4 })));
    s.players[1].board.push(mkInstance(mkCard({ name: "E1", attack: 1, health: 4 })), mkInstance(mkCard({ name: "E2", attack: 1, health: 3 })));
    const heros = [s.players[0].hero.hp, s.players[1].hero.hp];
    const next = applyAction(s, play(s, porteur()));
    expect(next.players[0].board.find(c => c.card.name === "Allie")!.currentHealth).toBe(4);
    expect(next.players[0].board.find(c => c.card.name === "Porteur")!.currentHealth).toBe(2);
    expect(next.players[1].board.find(c => c.card.name === "E1")!.currentHealth).toBe(1);
    // 3 PV − 3 : morte, au cimetière.
    expect(next.players[1].board.some(c => c.card.name === "E2")).toBe(false);
    expect(next.players[1].graveyard.some(c => c.card.name === "E2")).toBe(true);
    expect([next.players[0].hero.hp, next.players[1].hero.hp]).toEqual(heros);
  });

  it("capacité d'unité : une ennemie à Transcendance est blessée", () => {
    const s = mkState();
    s.players[1].board.push(mkInstance(mkCard({ name: "Transcendante", attack: 1, health: 5, keywords: ["transcendance"] })));
    const next = applyAction(s, play(s, porteur()));
    expect(next.players[1].board.find(c => c.card.name === "Transcendante")!.currentHealth).toBe(2);
  });

  it("déclencheur « à la mort » : rien à l'entrée, X aux ennemies quand le porteur meurt", () => {
    const s = mkState();
    s.players[1].board.push(mkInstance(mkCard({ name: "Ennemi", attack: 1, health: 5 })));
    const p = porteur({ keyword_instances: [{ id: "deferlement", x: 2, mode: "death" }] });
    const pose = applyAction(s, play(s, p));
    expect(pose.players[1].board.find(c => c.card.name === "Ennemi")!.currentHealth).toBe(5);
    // Un Cataclysme 2 du même joueur tue le porteur (2 PV) : 5 − 2 (Cataclysme) − 2 (Déferlement).
    const sort = mkInstance(mkCard({ name: "Cata", card_type: "spell", attack: null, health: null, mana_cost: 0, spell_keywords: [{ id: "cataclysme", amount: 2 }] }));
    const apres = applyAction(pose, play(pose, sort));
    expect(apres.players[0].graveyard.some(c => c.card.name === "Porteur")).toBe(true);
    expect(apres.players[1].board.find(c => c.card.name === "Ennemi")!.currentHealth).toBe(1);
  });

  it("plateau adverse vide : sans effet", () => {
    const s = mkState();
    expect(() => applyAction(s, play(s, porteur()))).not.toThrow();
  });
});
