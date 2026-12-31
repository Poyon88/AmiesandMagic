// Contenu composé « Entrainement » : +X/+X permanent aux unités EN MAIN du
// contrôleur qui sont de la même alliance que la carte porteuse. Même corps
// que la capacité du registre (cf. entrainement.test.ts), ouvert à tous les
// déclencheurs composés, à l'emblème et au « ? » sur X.
import { describe, expect, it } from "vitest";
import { applyAction } from "./engine";
import { describeComposedCap, composedIcon, composedValueText } from "./composed-display";
import { mkCard, mkInstance, mkState } from "./test-harness";
import type { Capability, Card, CardInstance, CapabilityTrigger, GameState } from "./types";

const cap = (trigger: CapabilityTrigger, x: number, extra: Record<string, unknown> = {}, emblem = false): Capability => ({
  uid: "cx_0", trigger, effectKind: emblem ? "emblem" : "immediate", abilityId: "_composed",
  composed: { content: "entrainement", magnitude: { x, ...extra } },
} as unknown as Capability);

const unite = (name: string, alliance: string, over: Partial<Card> = {}): CardInstance =>
  mkInstance(mkCard({ name, alliance, attack: 2, health: 2, mana_cost: 0, ...over }));
const action = (alliance: string, c: Capability): CardInstance => mkInstance(mkCard({
  name: "Manœuvres", alliance, card_type: "spell", attack: null, health: null, mana_cost: 0,
  capabilities: [c] as never,
}));

/** Main de départ : un Elfe, un Orc, une action elfe. */
function etat(): GameState {
  const s = mkState();
  s.players[0].hand.push(
    unite("Elfe", "Elfes"), unite("Orc", "Orcs"),
    mkInstance(mkCard({ name: "Action elfe", alliance: "Elfes", card_type: "spell", attack: null, health: null })),
  );
  for (let i = 0; i < 4; i++) {
    s.players[0].deck.push(mkInstance(mkCard({ name: `D${i}`, card_type: "spell", attack: null, health: null })));
    s.players[1].deck.push(mkInstance(mkCard({ name: `A${i}`, card_type: "spell", attack: null, health: null })));
  }
  return s;
}
function jouer(s: GameState, carte: CardInstance): GameState {
  s.players[0].hand.push(carte);
  return applyAction(s, { type: "play_card", cardInstanceId: carte.instanceId });
}
const enMain = (s: GameState, nom: string) => s.players[0].hand.find((c) => c.card.name === nom)!;
const stats = (c: CardInstance) => [c.currentAttack, c.currentHealth, c.maxHealth, c.card.attack, c.card.health];

describe("Entrainement composé", () => {
  it("action : +X/+X aux unités en main de l'alliance de l'action, et à elles seules", () => {
    const s = jouer(etat(), action("Elfes", cap("spell_resolution", 3)));

    expect(stats(enMain(s, "Elfe"))).toEqual([5, 5, 5, 5, 5]);
    expect(stats(enMain(s, "Orc"))).toEqual([2, 2, 2, 2, 2]);
    expect(enMain(s, "Action elfe").card.attack ?? null).toBeNull();
  });

  it("unité à l'entrée en jeu : son alliance désigne les unités renforcées, le bonus suit l'unité jouée", () => {
    let s = jouer(etat(), unite("Instructeur", "Elfes", { capabilities: [cap("on_play", 2)] as never }));

    expect(stats(enMain(s, "Elfe"))).toEqual([4, 4, 4, 4, 4]);
    expect(stats(enMain(s, "Orc"))).toEqual([2, 2, 2, 2, 2]);
    // L'instructeur est sur le plateau, sans bonus pour lui-même.
    const instructeur = s.players[0].board.find((c) => c.card.name === "Instructeur")!;
    expect(instructeur.currentAttack).toBe(2);

    s = applyAction(s, { type: "play_card", cardInstanceId: enMain(s, "Elfe").instanceId });
    const pose = s.players[0].board.find((c) => c.card.name === "Elfe")!;
    expect([pose.currentAttack, pose.maxHealth]).toEqual([4, 4]);
  });

  it("à la mort : renforce la main du joueur qui contrôlait l'unité", () => {
    let s = etat();
    const martyr = unite("Martyr", "Elfes", { attack: 1, health: 1, capabilities: [cap("on_death", 1)] as never });
    s = jouer(s, martyr);
    const tueur = mkInstance(mkCard({
      name: "Trait", card_type: "spell", attack: null, health: null, mana_cost: 0,
      capabilities: [{
        uid: "cx_0", trigger: "spell_resolution", effectKind: "immediate", abilityId: "_composed",
        composed: { content: "destroy", target: { entity: "unit", count: "all", side: "ally", location: "board", designation: "automatic" } },
      }] as never,
    }));
    s = jouer(s, tueur);

    expect(s.players[0].board).toHaveLength(0);
    expect(stats(enMain(s, "Elfe"))).toEqual([3, 3, 3, 3, 3]);
  });

  it("emblème : l'alliance de la carte qui l'a posé, redonné à chaque fin de tour", () => {
    let s = jouer(etat(), action("Elfes", cap("on_end_of_turn", 1, {}, true)));
    expect(s.players[0].emblems).toHaveLength(1);
    expect(stats(enMain(s, "Elfe"))).toEqual([2, 2, 2, 2, 2]);

    s = applyAction(s, { type: "end_turn" });
    expect(stats(enMain(s, "Elfe"))).toEqual([3, 3, 3, 3, 3]);
    expect(stats(enMain(s, "Orc"))).toEqual([2, 2, 2, 2, 2]);

    s = applyAction(s, { type: "end_turn" }); // tour adverse : l'emblème se tait
    expect(stats(enMain(s, "Elfe"))).toEqual([3, 3, 3, 3, 3]);
    s = applyAction(s, { type: "end_turn" });
    expect(stats(enMain(s, "Elfe"))).toEqual([4, 4, 4, 4, 4]);
  });

  it("« ? » sur X : le bonus est tiré entre 1 et X, le même pour l'ATK et les PV", () => {
    const s = jouer(etat(), action("Elfes", cap("spell_resolution", 4, { randomX: true })));
    const [atk, pv] = stats(enMain(s, "Elfe"));
    expect(atk).toBeGreaterThanOrEqual(3);
    expect(atk).toBeLessThanOrEqual(6);
    expect(pv).toBe(atk);
  });

  it("carte sans alliance : rien ne se passe", () => {
    const s = jouer(etat(), action(null as never, cap("spell_resolution", 3)));
    expect(stats(enMain(s, "Elfe"))).toEqual([2, 2, 2, 2, 2]);
  });

  it("texte, icône et valeur reprennent ceux de la capacité", () => {
    const c = cap("on_play", 2);
    expect(describeComposedCap(c)).toContain("+2/+2 à vos unités en main de la même alliance");
    expect(composedIcon(c).keyword).toBe("entrainement");
    expect(composedValueText(c)).toBe("2");
  });
});
