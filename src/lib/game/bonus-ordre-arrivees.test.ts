// ORDRE DE LA CARTE entre un bonus « à toutes les autres unités alliées » et
// une capacité qui fait arriver des unités. Cas d'origine : une unité portant
// Convocations multiples ×3 PUIS Renforcement +2/+2 « A » — ses trois jetons
// restaient 1/1, parce que la cascade d'entrée en jeu jouait toujours le bonus
// avant les convocations, quel que soit l'ordre inscrit.
import { describe, expect, it } from "vitest";
import { applyAction } from "./engine";
import { mkCard, mkInstance, mkState } from "./test-harness";
import type { Capability, GameAction, Keyword, TokenTemplate } from "./types";

const SOLDAT: TokenTemplate = {
  id: 42, race: "Humains", alliance: "Humains", faction: null,
  name: "Soldat", attack: 1, health: 1, image_url: null, keywords: [],
};

const CONVOCATIONS: Capability = {
  uid: "cw_conv", trigger: "on_play", effectKind: "immediate", abilityId: "convocations_multiples", targets: [],
};
const RENFORCEMENT: Capability = {
  uid: "cw_renf", trigger: "on_play", effectKind: "immediate", abilityId: "renforcement",
  params: { x: 2 }, targetScope: "all_allies", targets: [],
};

/** L'ordre d'auteur est celui de `keywords[]` : on le déduit des capacités. */
function jouer(capabilities: Capability[]) {
  const s = mkState();
  s.tokenTemplates = [SOLDAT];
  s.players[0].board.push(mkInstance(mkCard({ name: "Vétéran", attack: 1, health: 1, mana_cost: 0 })));
  const carte = mkInstance(mkCard({
    name: "Capitaine", attack: 3, health: 4, mana_cost: 0,
    keywords: capabilities.map(c => c.abilityId) as Keyword[],
    keyword_instances: [{ id: "renforcement", x: 2, y: 2, targetScope: "all_allies" }],
    convocation_tokens: [{ token_id: 42 }, { token_id: 42 }, { token_id: 42 }],
    capabilities,
  }));
  s.players[0].hand.push(carte);
  const st = applyAction(s, { type: "play_card", cardInstanceId: carte.instanceId } as GameAction);
  const de = (nom: string) => st.players[0].board
    .filter(c => c.card.name === nom).map(c => [c.currentAttack, c.currentHealth]);
  return { jetons: de("Soldat"), veteran: de("Vétéran"), capitaine: de("Capitaine") };
}

describe("bonus « à toutes » et arrivées d'unités — ordre de la carte", () => {
  it("Convocations inscrites AVANT le Renforcement : les jetons le reçoivent", () => {
    const r = jouer([CONVOCATIONS, RENFORCEMENT]);
    expect(r.jetons).toEqual([[3, 3], [3, 3], [3, 3]]);
    expect(r.veteran).toEqual([[3, 3]]);
    expect(r.capitaine).toEqual([[3, 4]]); // jamais la porteuse
  });

  it("Convocations inscrites APRÈS le Renforcement : les jetons arrivent trop tard", () => {
    const r = jouer([RENFORCEMENT, CONVOCATIONS]);
    expect(r.jetons).toEqual([[1, 1], [1, 1], [1, 1]]);
    expect(r.veteran).toEqual([[3, 3]]);
    expect(r.capitaine).toEqual([[3, 4]]);
  });
});
