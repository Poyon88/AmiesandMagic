// UN CHOIX DE CIMETIÈRE PAR MOT-CLÉ — une unité qui porte Exhumation ET Rappel
// (« Hiérophante Highantler ») fait choisir l'unité ranimée PUIS la carte
// rappelée. Avant, un seul choix : le Rappel prenait d'office la dernière
// carte du cimetière.
import { describe, expect, it } from "vitest";
import { applyAction, prochainChoixCimetiere } from "./engine";
import { mkCard, mkInstance, mkState } from "./test-harness";
import type { GameAction, Keyword, KeywordInstance } from "./types";

function scene() {
  const s = mkState();
  const hierophante = mkInstance(mkCard({
    name: "Hiérophante", mana_cost: 0,
    keywords: ["rappel", "exhumation"] as Keyword[],
    keyword_instances: [{ id: "exhumation", x: 4 } as KeywordInstance],
  }));
  const petite = mkInstance(mkCard({ name: "Petite unité", mana_cost: 2 }));
  const grosse = mkInstance(mkCard({ name: "Grosse unité", mana_cost: 7 }));
  const action = mkInstance(mkCard({ name: "Action", mana_cost: 3, card_type: "spell", attack: null, health: null }));
  const derniere = mkInstance(mkCard({ name: "Dernière", mana_cost: 1 }));
  s.players[0].hand = [hierophante];
  s.players[0].graveyard = [petite, grosse, action, derniere];
  return { s, hierophante, petite, grosse, action, derniere };
}
const noms = (l: { card: { name: string } }[]) => l.map((c) => c.card.name);

describe("choix de cimetière par mot-clé", () => {
  it("deux choix successifs : l'Exhumation d'abord (unités ≤ X), puis le Rappel (le reste)", () => {
    const { s, hierophante, petite, grosse, action, derniere } = scene();
    const un = prochainChoixCimetiere(s, hierophante.card)!;
    expect(un.kw).toBe("exhumation");
    expect(un.targets).toEqual([petite.instanceId, derniere.instanceId]);
    const deux = prochainChoixCimetiere(s, hierophante.card, { exhumation: petite.instanceId })!;
    expect(deux.kw).toBe("rappel");
    // La carte déjà retenue n'est pas reproposée.
    expect(deux.targets).toEqual([grosse.instanceId, action.instanceId, derniere.instanceId]);
    expect(prochainChoixCimetiere(s, hierophante.card, { exhumation: petite.instanceId, rappel: action.instanceId })).toBeNull();
  });

  it("chaque mot-clé reçoit SA carte : l'unité choisie revient en jeu, la carte choisie en main", () => {
    const { s, hierophante, petite, action } = scene();
    const apres = applyAction(s, {
      type: "play_card", cardInstanceId: hierophante.instanceId,
      graveyardTargetInstanceId: petite.instanceId,
      graveyardTargets: { exhumation: petite.instanceId, rappel: action.instanceId },
    } as GameAction);
    expect(noms(apres.players[0].board)).toEqual(["Hiérophante", "Petite unité"]);
    expect(noms(apres.players[0].hand)).toEqual(["Action"]);
    expect(noms(apres.players[0].graveyard)).toEqual(["Grosse unité", "Dernière"]);
  });

  it("action d'avant (un seul choix) : rejouée à l'identique — le Rappel prend la dernière carte", () => {
    const { s, hierophante, petite } = scene();
    const apres = applyAction(s, {
      type: "play_card", cardInstanceId: hierophante.instanceId, graveyardTargetInstanceId: petite.instanceId,
    } as GameAction);
    expect(noms(apres.players[0].board)).toEqual(["Hiérophante", "Petite unité"]);
    expect(noms(apres.players[0].hand)).toEqual(["Dernière"]);
  });
});
