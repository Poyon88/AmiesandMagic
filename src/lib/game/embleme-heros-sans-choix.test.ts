// Un effet « au choix » qui ne vise qu'UN héros d'un bord précis n'a qu'un
// candidat : il part seul, sans suspendre le tour pour une désignation.
// Cas d'origine : « Plan des Neuf Étapes » (emblème, fin de tour, 3 dégâts au
// héros adverse) ouvrait un sélecteur à une seule cible.
import { describe, expect, it } from "vitest";
import { applyAction } from "./engine";
import type { ComposedEffect } from "./types";
import { mkCard, mkInstance, mkState } from "./test-harness";

const degatsHeros = (side: "enemy" | "ally" | "any"): ComposedEffect => ({
  content: "deal_damage", magnitude: { x: 3 },
  target: { entity: "hero", count: 1, side, location: "board", designation: "choice" },
});

function etat(side: "enemy" | "ally" | "any") {
  const s = mkState();
  s.players[1].deck.push(mkInstance(mkCard({ name: "Pioche" })));
  s.players[0].emblems = [{ composed: degatsHeros(side), stacks: 1, trigger: "on_end_of_turn" } as never];
  return s;
}

describe("Emblème de fin de tour visant un héros", () => {
  it("héros ADVERSE : les dégâts partent seuls, le tour passe", () => {
    const s = etat("enemy");
    const pv = s.players[1].hero.hp;
    const apres = applyAction(s, { type: "end_turn" });
    expect(apres.pendingTriggers ?? []).toHaveLength(0);
    expect(apres.endTurnPending ?? false).toBe(false);
    expect(apres.players[1].hero.hp).toBe(pv - 3);
    expect(apres.currentPlayerIndex).toBe(1);
  });

  it("son PROPRE héros : pas de désignation non plus", () => {
    const s = etat("ally");
    const pv = s.players[0].hero.hp;
    const apres = applyAction(s, { type: "end_turn" });
    expect(apres.pendingTriggers ?? []).toHaveLength(0);
    expect(apres.players[0].hero.hp).toBe(pv - 3);
  });

  it("l'un OU l'autre héros : le joueur désigne toujours", () => {
    const pause = applyAction(etat("any"), { type: "end_turn" });
    expect(pause.endTurnPending).toBe(true);
    expect(pause.pendingTriggers?.[0].emblemIndex).toBe(0);
  });
});
