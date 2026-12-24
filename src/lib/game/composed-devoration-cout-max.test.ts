// DÉVORATION en EFFET COMPOSÉ : le plafond de coût de la cible (« COÛT MAX »
// de la forge, `target.maxCost`) borne les unités dévorées, quelle que soit la
// désignation.
import { describe, expect, it } from "vitest";
import { applyAction, getCreatureTargets, initRNG } from "./engine";
import { mkCard, mkInstance, mkState } from "./test-harness";
import type { Capability, GameState, TargetSpec } from "./types";

function devoreur(target: Partial<TargetSpec>) {
  const caps = [{
    uid: "cx_0", trigger: "on_play", effectKind: "immediate", abilityId: "_composed",
    composed: { content: "devoration", target: { entity: "unit", count: 1, side: "enemy", location: "board", designation: "choice", ...target } },
  }] as unknown as Capability[];
  return mkInstance(mkCard({ name: "Dévoreur", mana_cost: 5, attack: 2, health: 2, capabilities: caps as never }));
}
function table() {
  const s = mkState();
  const petit = mkInstance(mkCard({ name: "Petit", mana_cost: 2, attack: 1, health: 1 }));
  const gros = mkInstance(mkCard({ name: "Gros", mana_cost: 6, attack: 5, health: 5 }));
  s.players[1].board.push(petit, gros);
  return { s, petit, gros };
}
const ennemis = (st: GameState) => st.players[1].board.map((c) => c.card.name);
const sur = (st: GameState) => st.players[0].board.find((c) => c.card.name === "Dévoreur")!;

describe("Dévoration composée — plafond de coût de la cible", () => {
  it("au choix : seules les unités de coût ≤ plafond sont désignables", () => {
    const { s, petit, gros } = table();
    const ids = getCreatureTargets(s, devoreur({ maxCost: 3 }).card);
    expect(ids).toContain(petit.instanceId);
    expect(ids).not.toContain(gros.instanceId);
  });

  it("au choix : une cible trop chère imposée malgré tout n'est pas dévorée", () => {
    const { s, gros } = table();
    const d = devoreur({ maxCost: 3 });
    s.players[0].hand.push(d);
    const st = applyAction(s, { type: "play_card", cardInstanceId: d.instanceId, targetInstanceId: gros.instanceId, targetMap: { cx_0: gros.instanceId } });
    expect(ennemis(st)).toContain("Gros");
    expect([sur(st).currentAttack, sur(st).currentHealth]).toEqual([2, 2]);
  });

  it("au choix : la cible permise est dévorée", () => {
    const { s, petit } = table();
    const d = devoreur({ maxCost: 3 });
    s.players[0].hand.push(d);
    const st = applyAction(s, { type: "play_card", cardInstanceId: d.instanceId, targetInstanceId: petit.instanceId, targetMap: { cx_0: petit.instanceId } });
    expect(ennemis(st)).toEqual(["Gros"]);
    expect([sur(st).currentAttack, sur(st).currentHealth]).toEqual([3, 3]);
  });

  it("au hasard : ne prend jamais une unité plus chère que le plafond", () => {
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const { s } = table();
      initRNG(seed);
      const d = devoreur({ maxCost: 3, designation: "random" });
      s.players[0].hand.push(d);
      const st = applyAction(s, { type: "play_card", cardInstanceId: d.instanceId });
      expect(ennemis(st)).toEqual(["Gros"]);
    }
  });

  it("toutes les unités ennemies : le plafond juge chacune", () => {
    const { s } = table();
    const d = devoreur({ maxCost: 3, designation: "automatic", count: "all" });
    s.players[0].hand.push(d);
    const st = applyAction(s, { type: "play_card", cardInstanceId: d.instanceId });
    expect(ennemis(st)).toEqual(["Gros"]);
    expect([sur(st).currentAttack, sur(st).currentHealth]).toEqual([3, 3]);
  });
});
