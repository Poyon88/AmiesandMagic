// PIÉTINEMENT en forme ACTION : modificateur global de l'action (comme Touché
// mortel et Précision). Le surplus des dégâts que l'action inflige à une unité
// ENNEMIE — au-delà de ses PV restants — passe au héros de cette unité.
import { describe, expect, it } from "vitest";
import { applyAction } from "./engine";
import { getSpellKeywordDesc, getSpellKeywordLabel } from "./spell-keywords";
import { mkCard, mkInstance, mkState } from "./test-harness";
import type { Capability, Card, GameAction, GameState, SpellKeywordInstance } from "./types";

type Inst = ReturnType<typeof mkInstance>;

const action = (kws: Partial<SpellKeywordInstance>[], over: Partial<Card> = {}): Inst => mkInstance(mkCard({
  name: "Ruée", card_type: "spell", mana_cost: 0, attack: null, health: null,
  spell_keywords: kws as SpellKeywordInstance[], ...over,
}));
const unite = (name: string, health: number, over: Partial<Card> = {}): Inst =>
  mkInstance(mkCard({ name, attack: 1, health, ...over }));

function lancer(s: GameState, carte: Inst, targetMap?: Record<string, string>): GameState {
  s.players[0].hand.push(carte);
  return applyAction(s, { type: "play_card", cardInstanceId: carte.instanceId, ...(targetMap ? { targetMap } : {}) } as GameAction);
}
const pv = (s: GameState, joueur: 0 | 1) => s.players[joueur].hero.hp;

describe("Piétinement — forme action", () => {
  it("Impact : le surplus au-delà des PV de l'unité ennemie va à son héros", () => {
    const s = mkState();
    const cible = unite("Gobelin", 2);
    s.players[1].board.push(cible);
    const avant = pv(s, 1);
    const st = lancer(s, action([{ id: "impact", amount: 5 }, { id: "pietinement" }]), { kw_0: cible.instanceId });
    expect(pv(st, 1)).toBe(avant - 3);
    expect(st.players[1].board).toHaveLength(0);
  });

  it("sans Piétinement, le même Impact ne touche pas le héros", () => {
    const s = mkState();
    const cible = unite("Gobelin", 2);
    s.players[1].board.push(cible);
    const avant = pv(s, 1);
    expect(pv(lancer(s, action([{ id: "impact", amount: 5 }]), { kw_0: cible.instanceId }), 1)).toBe(avant);
  });

  it("l'ordre sur la carte n'y change rien : Piétinement écrit avant ou après les dégâts", () => {
    const s = mkState();
    const cible = unite("Gobelin", 2);
    s.players[1].board.push(cible);
    const avant = pv(s, 1);
    const st = lancer(s, action([{ id: "pietinement" }, { id: "impact", amount: 5 }]), { kw_1: cible.instanceId });
    expect(pv(st, 1)).toBe(avant - 3);
  });

  it("dégâts exacts ou insuffisants : aucun surplus", () => {
    for (const health of [5, 8]) {
      const s = mkState();
      const cible = unite("Ogre", health);
      s.players[1].board.push(cible);
      const avant = pv(s, 1);
      expect(pv(lancer(s, action([{ id: "impact", amount: 5 }, { id: "pietinement" }]), { kw_0: cible.instanceId }), 1)).toBe(avant);
    }
  });

  it("Déferlement : le surplus de CHAQUE unité ennemie s'additionne", () => {
    const s = mkState();
    s.players[1].board.push(unite("A", 1), unite("B", 2), unite("C", 6));
    const avant = pv(s, 1);
    const st = lancer(s, action([{ id: "deferlement", amount: 4 }, { id: "pietinement" }]));
    expect(pv(st, 1)).toBe(avant - 3 - 2);
    expect(st.players[1].board.map((c) => c.card.name)).toEqual(["C"]);
  });

  it("Cataclysme : les unités du lanceur ne font pas déborder sur son propre héros", () => {
    const s = mkState();
    s.players[0].board.push(unite("Mienne", 1));
    s.players[1].board.push(unite("Ennemie", 1));
    const [moi, lui] = [pv(s, 0), pv(s, 1)];
    const st = lancer(s, action([{ id: "cataclysme", amount: 3 }, { id: "pietinement" }]));
    expect(pv(st, 0)).toBe(moi);
    expect(pv(st, 1)).toBe(lui - 2);
  });

  it("un Bouclier qui absorbe le coup : aucun surplus", () => {
    const s = mkState();
    const cible = unite("Paladin", 1, { keywords: ["divine_shield"] as Card["keywords"] });
    cible.hasDivineShield = true; // posé à l'entrée en jeu, que le test court-circuite
    s.players[1].board.push(cible);
    const avant = pv(s, 1);
    const st = lancer(s, action([{ id: "impact", amount: 5 }, { id: "pietinement" }]), { kw_0: cible.instanceId });
    expect(pv(st, 1)).toBe(avant);
    expect(st.players[1].board).toHaveLength(1);
  });

  it("la Résistance réduit le coup avant le calcul du surplus", () => {
    const s = mkState();
    const cible = unite("Tortue", 2, { keywords: ["resistance"] as Card["keywords"], effect_text: "[Résistance 2]" });
    s.players[1].board.push(cible);
    const avant = pv(s, 1);
    const st = lancer(s, action([{ id: "impact", amount: 5 }, { id: "pietinement" }]), { kw_0: cible.instanceId });
    expect(pv(st, 1)).toBe(avant - 1);
  });

  it("dégâts d'un effet composé de l'action : le surplus déborde aussi", () => {
    const s = mkState();
    s.players[1].board.push(unite("A", 1), unite("B", 3));
    const avant = pv(s, 1);
    const caps: Capability[] = [
      { uid: "sk_0", trigger: "spell_resolution", effectKind: "immediate", abilityId: "pietinement", targets: [] },
      {
        uid: "cx_0", trigger: "spell_resolution", effectKind: "immediate", abilityId: "_composed",
        composed: {
          target: { side: "enemy", count: "all", entity: "unit", location: "board", designation: "choice" },
          content: "deal_damage", magnitude: { x: 4 },
        },
      } as Capability,
    ];
    const st = lancer(s, mkInstance(mkCard({
      name: "Charge", card_type: "spell", mana_cost: 0, attack: null, health: null, capabilities: caps,
    })));
    expect(pv(st, 1)).toBe(avant - 3 - 1);
  });

  it("l'action suivante, sans Piétinement, n'en hérite pas", () => {
    const s = mkState();
    const [a, b] = [unite("A", 1), unite("B", 1)];
    s.players[1].board.push(a, b);
    const avant = pv(s, 1);
    const st = lancer(s, action([{ id: "impact", amount: 3 }, { id: "pietinement" }]), { kw_0: a.instanceId });
    expect(pv(st, 1)).toBe(avant - 2);
    expect(pv(lancer(st, action([{ id: "impact", amount: 3 }]), { kw_0: b.instanceId }), 1)).toBe(avant - 2);
  });

  it("libellé et description de la forme action", () => {
    expect(getSpellKeywordLabel({ id: "pietinement" } as SpellKeywordInstance)).toBe("Piétinement");
    expect(getSpellKeywordDesc({ id: "pietinement" } as SpellKeywordInstance)).toContain("héros adverse");
  });
});
