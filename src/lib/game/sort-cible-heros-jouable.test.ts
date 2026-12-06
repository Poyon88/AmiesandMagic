// Une action dont la seule cible est un HÉROS doit rester jouable.
//
// Signalé sur « Piétinement Coordonné » (5 dégâts au héros adverse) : la carte
// restait grisée en main. `canPlayCard` refuse un sort dont aucun créneau ne
// trouve de cible ; or un créneau « héros » n'a rien à désigner et ne figure
// dans aucune liste de cibles à choisir — il passait donc pour vide.
import { describe, expect, it } from "vitest";
import { applyAction, canPlayCard } from "./engine";
import { mkCard, mkInstance, mkState } from "./test-harness";
import type { CardInstance, TargetSpec } from "./types";

function sort(target: Partial<TargetSpec>): CardInstance {
  return mkInstance(mkCard({
    name: "Piétinement", card_type: "spell", attack: null as never, health: null as never, mana_cost: 3,
    capabilities: [{
      uid: "cx_0", trigger: "spell_resolution", abilityId: "_composed", effectKind: "immediate",
      composed: { content: "deal_damage", magnitude: { x: 5 }, target: { side: "enemy", count: 1, entity: "hero", location: "board", designation: "choice", ...target } },
    }] as never,
  }));
}

function enMain(carte: CardInstance) {
  const s = mkState();
  s.players[0].hand = [carte];
  s.players[0].mana = 10;
  return s;
}

describe("action visant un héros", () => {
  it("héros adverse, plateau adverse vide ou non : jouable, et les dégâts tombent", () => {
    const carte = sort({});
    const s = enMain(carte);
    expect(canPlayCard(s, carte.instanceId)).toBe(true);
    s.players[1].board = [mkInstance(mkCard({ name: "Phénix", attack: 4, health: 4 }))];
    expect(canPlayCard(s, carte.instanceId)).toBe(true);
    const pv = s.players[1].hero.hp;
    expect(applyAction(s, { type: "play_card", cardInstanceId: carte.instanceId }).players[1].hero.hp).toBe(pv - 5);
  });

  it("son propre héros : jouable aussi", () => {
    const carte = sort({ side: "ally" });
    expect(canPlayCard(enMain(carte), carte.instanceId)).toBe(true);
  });

  it("une action qui vise une UNITÉ ennemie reste injouable sans unité à viser", () => {
    const carte = sort({ entity: "unit" });
    const s = enMain(carte);
    expect(canPlayCard(s, carte.instanceId)).toBe(false);
    s.players[1].board = [mkInstance(mkCard({ name: "Cible", attack: 1, health: 1 }))];
    expect(canPlayCard(s, carte.instanceId)).toBe(true);
  });
});
