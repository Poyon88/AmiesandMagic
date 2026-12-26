// Héritage du cimetière : les capacités d'ENTRÉE EN JEU reçues se déclenchent.
//
// Signalé par l'auteur (2026-12-26) sur « Fossoyeur des Sillons Gorgés » : le
// Dédoublement hérité s'affichait sur la carte mais ne créait aucune copie,
// alors que Mimique déclenche les capacités d'entrée qu'elle copie. L'Héritage
// se résolvait trop tard dans la chaîne d'entrée en jeu.
import { describe, expect, it } from "vitest";
import { applyAction, initRNG } from "./engine";
import { mkCard, mkInstance, mkState } from "./test-harness";

describe("Héritage du cimetière — capacités d'entrée en jeu héritées", () => {
  it("le Dédoublement hérité crée une copie, qui porte les capacités héritées", () => {
    initRNG(42);
    const s0 = mkState();
    const jumeau = mkInstance(mkCard({ name: "Jumeau", attack: 1, health: 1, keywords: ["dedoublement"] }));
    s0.players[0].graveyard.push(jumeau);
    const heritier = mkInstance(mkCard({ name: "Fossoyeur", attack: 8, health: 9, keywords: ["heritage_du_cimetiere"] }));
    s0.players[0].hand.push(heritier);
    const s1 = applyAction(s0, { type: "play_card", cardInstanceId: heritier.instanceId, graveyardTargetInstanceId: jumeau.instanceId });
    const fossoyeurs = s1.players[0].board.filter((c) => c.card.name === "Fossoyeur");
    expect(fossoyeurs).toHaveLength(2);
    expect(fossoyeurs.every((c) => c.card.keywords.includes("dedoublement") && c.currentAttack === 8)).toBe(true);
    // L'unité héritée reste au cimetière.
    expect(s1.players[0].graveyard.map((c) => c.instanceId)).toContain(jumeau.instanceId);
  });

  it("avec une Exhumation sur la même unité, la carte choisie est ranimée et l'Héritage en prend une autre", () => {
    initRNG(42);
    const s0 = mkState();
    const provoc = mkInstance(mkCard({ name: "Garde", attack: 1, health: 1, keywords: ["taunt"] }));
    const choisie = mkInstance(mkCard({ name: "Choisie", attack: 2, health: 2, keywords: ["ranged"] }));
    s0.players[0].graveyard.push(provoc, choisie);
    const heritier = mkInstance(mkCard({ name: "Héritier", attack: 3, health: 3, keywords: ["exhumation", "heritage_du_cimetiere"] }));
    s0.players[0].hand.push(heritier);
    const s1 = applyAction(s0, { type: "play_card", cardInstanceId: heritier.instanceId, graveyardTargetInstanceId: choisie.instanceId });
    expect(s1.players[0].board.some((c) => c.card.name === "Choisie")).toBe(true);
    const h = s1.players[0].board.find((c) => c.card.name === "Héritier")!;
    expect(h.card.keywords).toContain("taunt");
    expect(h.card.keywords).not.toContain("ranged");
  });
});
