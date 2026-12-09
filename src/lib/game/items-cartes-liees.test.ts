// OBJETS — capacités à CARTES LIÉES (Tuteur, Compagnons).
//
// Les capacités d'un objet sont transférées à son porteur. Celles qui désignent
// des cartes (`linkedCardIds`) doivent emporter cette désignation : sans elle,
// le porteur héritait d'un Tuteur vide, qui ne donnait rien en fin de tour —
// vu en partie avec « Écrin de Vie ».
import { describe, expect, it } from "vitest";
import { applyAction } from "./engine";
import { mkCard, mkInstance, mkState } from "./test-harness";
import type { Card, GameAction, GameState, Keyword } from "./types";

const GEMME = { ...mkCard({ name: "Gemme de vie", mana_cost: 1, card_type: "spell" }), id: 990001 } as Card;

function table(kw: "tuteur" | "compagnons") {
  const s = mkState();
  for (const p of s.players) for (let i = 0; i < 6; i++) p.deck.push(mkInstance(mkCard({ name: `Lest ${i}` })));
  const soldat = mkInstance(mkCard({ name: "Soldat", mana_cost: 0, attack: 1, health: 3, capabilities: [] } as unknown as Parameters<typeof mkCard>[0]));
  const ecrin = mkInstance(mkCard({
    name: "Écrin", card_type: "item", mana_cost: 0, attack: 0, health: 1,
    keywords: [kw] as unknown as Keyword[],
    keyword_instances: [{ id: kw as unknown as Keyword, mode: "end_of_turn", linkedCardIds: [GEMME.id] }],
  } as unknown as Parameters<typeof mkCard>[0]));
  s.players[0].board.push(soldat);
  s.players[0].items = [ecrin];
  s.linkedCardPool = [GEMME];
  const equipe = applyAction(s, { type: "equip_item", itemInstanceId: ecrin.instanceId, targetInstanceId: soldat.instanceId } as GameAction);
  return applyAction(equipe, { type: "end_turn" } as GameAction);
}

const noms = (s: GameState, zone: "hand" | "deck") => s.players[0][zone].map((c) => c.card.name);

describe("Objet à cartes liées", () => {
  it("un Tuteur de fin de tour porté par un objet met la carte désignée en main", () => {
    expect(noms(table("tuteur"), "hand")).toContain("Gemme de vie");
  });

  it("des Compagnons de fin de tour portés par un objet mélangent la carte désignée au deck", () => {
    expect(noms(table("compagnons"), "deck")).toContain("Gemme de vie");
  });
});
