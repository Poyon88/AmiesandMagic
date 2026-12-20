// DÉVORATION X (2026-12-20) : X = coût maximum de CHAQUE unité dévorée.
// X vide ⇒ aucun plafond (les cartes d'avant le X ne changent pas).
import { describe, expect, it } from "vitest";
import { applyAction, getCreatureTargets, initRNG } from "./engine";
import { ABILITIES, CAPACITES_A_COUT_MAX_CIBLE, COUT_OPTIONNEL } from "./abilities";
import { KEYWORD_LABELS } from "./keyword-labels";
import { mkCard, mkInstance, mkState } from "./test-harness";
import type { Capability, GameState } from "./types";

function devoreur(x?: number, extra: Partial<Capability> = {}) {
  return mkInstance(mkCard({
    name: "Dévoreur", mana_cost: 5, attack: 2, health: 2,
    keywords: ["devoration"] as never,
    capabilities: [{
      uid: "cw_0", targets: [], trigger: "on_play", effectKind: "immediate", abilityId: "devoration",
      ...(x != null ? { params: { x } } : {}), ...extra,
    }] as unknown as Capability[],
  }));
}

/** Ennemis : Petit (coût 2, 1/1) et Gros (coût 6, 5/5). Allié : Écuyer (coût 3, 2/2). */
function table() {
  const s = mkState();
  const petit = mkInstance(mkCard({ name: "Petit", mana_cost: 2, attack: 1, health: 1 }));
  const gros = mkInstance(mkCard({ name: "Gros", mana_cost: 6, attack: 5, health: 5 }));
  const ecuyer = mkInstance(mkCard({ name: "Écuyer", mana_cost: 3, attack: 2, health: 2 }));
  s.players[1].board.push(petit, gros);
  s.players[0].board.push(ecuyer);
  return { s, petit, gros, ecuyer };
}
const noms = (st: GameState, i: number) => st.players[i].board.map((c) => c.card.name);
const sur = (st: GameState) => st.players[0].board.find((c) => c.card.name === "Dévoreur")!;

describe("Dévoration X — déclaration", () => {
  it("porte un X, plafond de coût optionnel", () => {
    expect(ABILITIES.devoration.label).toBe("Dévoration X");
    expect(KEYWORD_LABELS.devoration).toBe("Dévoration X");
    expect(ABILITIES.devoration.creature?.scalable).toBe(true);
    expect(COUT_OPTIONNEL.devoration).toBe("max");
    expect(CAPACITES_A_COUT_MAX_CIBLE.has("devoration")).toBe(true);
  });

  it("sans X, elle coûte au barème ce qu'elle coûtait avant (22)", () => {
    const c = ABILITIES.devoration.creature!;
    expect(c.cost + 9 * c.costPerX).toBe(22);
  });
});

describe("Dévoration X — cibles proposées", () => {
  it("seules les unités de coût ≤ X sont désignables, des deux camps", () => {
    const { s, petit, gros, ecuyer } = table();
    const ids = getCreatureTargets(s, devoreur(3).card);
    expect(ids).toContain(petit.instanceId);
    expect(ids).toContain(ecuyer.instanceId);
    expect(ids).not.toContain(gros.instanceId);
  });

  it("le coût égal à X passe", () => {
    const { s, gros } = table();
    expect(getCreatureTargets(s, devoreur(6).card)).toContain(gros.instanceId);
  });

  it("sans X : toutes les unités", () => {
    const { s } = table();
    expect(getCreatureTargets(s, devoreur().card)).toHaveLength(3);
  });
});

describe("Dévoration X — résolution", () => {
  it("dévore une unité de coût ≤ X", () => {
    const { s, petit } = table();
    const d = devoreur(3);
    s.players[0].hand.push(d);
    const st = applyAction(s, { type: "play_card", cardInstanceId: d.instanceId, targetInstanceId: petit.instanceId });
    expect(noms(st, 1)).toEqual(["Gros"]);
    expect([sur(st).currentAttack, sur(st).currentHealth]).toEqual([3, 3]);
  });

  it("une cible trop chère imposée malgré tout n'est pas dévorée", () => {
    const { s, gros } = table();
    const d = devoreur(3);
    s.players[0].hand.push(d);
    const st = applyAction(s, { type: "play_card", cardInstanceId: d.instanceId, targetInstanceId: gros.instanceId });
    expect(noms(st, 1)).toContain("Gros");
    expect([sur(st).currentAttack, sur(st).currentHealth]).toEqual([2, 2]);
  });

  it("sans X, le Gros se dévore comme avant", () => {
    const { s, gros } = table();
    const d = devoreur();
    s.players[0].hand.push(d);
    const st = applyAction(s, { type: "play_card", cardInstanceId: d.instanceId, targetInstanceId: gros.instanceId });
    expect(noms(st, 1)).toEqual(["Petit"]);
    expect(sur(st).currentAttack).toBe(7);
  });

  it("portée « toutes les unités ennemies » : X juge chaque unité", () => {
    const { s } = table();
    const d = devoreur(3, { targetScope: "all_enemies" } as Partial<Capability>);
    s.players[0].hand.push(d);
    const st = applyAction(s, { type: "play_card", cardInstanceId: d.instanceId });
    expect(noms(st, 1)).toEqual(["Gros"]);
    expect([sur(st).currentAttack, sur(st).currentHealth]).toEqual([3, 3]);
  });

  it("sans cible désignée (fin de tour), le hasard ne prend que du coût ≤ X", () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const { s } = table();
      const d = mkInstance(mkCard({
        name: "Dévoreur", mana_cost: 5, attack: 2, health: 2,
        keywords: ["devoration"] as never,
        keyword_instances: [{ id: "devoration", mode: "end_of_turn", x: 3 }] as never,
      }));
      s.players[0].board.push(d);
      initRNG(seed);
      const st = applyAction(s, { type: "end_turn" });
      expect(noms(st, 1), `seed ${seed}`).toEqual(["Gros"]);
      expect(sur(st).currentAttack).toBe(3);
    }
  });
});
