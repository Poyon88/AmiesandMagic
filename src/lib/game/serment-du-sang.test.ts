// SERMENT DU SANG X : +X/+X PERMANENT à chaque blessure que son contrôleur
// inflige à son PROPRE héros.
//
// Arbitrages de l'auteur (2026-12-08), verrouillés ici :
//   1. ne compte que tant que l'unité est EN JEU (rien en main) ;
//   2. bonus acquis pour toujours (cuit dans la carte : ni soin ni zone) ;
//   3. +X/+X par BLESSURE, quel que soit le nombre de points ; aucune limite ;
//   4. comptent : ses propres cartes, coût en vie, Lien du sang, fatigue ;
//   5. ne comptent pas : attaques et actions adverses, malédictions adverses
//      posées chez soi, ripostes.
import { describe, expect, it } from "vitest";
import { applyAction } from "./engine";
import { describeKeyword } from "./keyword-display";
import { applyKeywordValueToLabel } from "./keyword-labels";
import { mkCard, mkInstance, mkState } from "./test-harness";
import type { Card, ComposedEffect, GameAction, GameState, KeywordInstance } from "./types";

type Inst = ReturnType<typeof mkInstance>;

const juree = (x?: number, over: Partial<Card> = {}) => mkInstance(mkCard({
  name: "Jurée", mana_cost: 0, attack: 2, health: 2, keywords: ["serment_du_sang"] as never,
  ...(x != null ? { keyword_instances: [{ id: "serment_du_sang", x } as KeywordInstance] } : {}),
  ...over,
}));
const pioche = () => mkInstance(mkCard({ name: "Pioche", attack: 1, health: 1 }));

/** Porteuse déjà en jeu, decks garnis (la fatigue fausserait les comptes). */
function enJeu(x?: number, decks = true): GameState {
  const s = mkState();
  s.players[0].board.push(juree(x));
  if (decks) for (const p of s.players) p.deck.push(...Array.from({ length: 6 }, pioche));
  return s;
}
function jouer(s: GameState, c: Inst, targetMap?: Record<string, string>, joueur = 0): GameState {
  s.players[joueur].hand.push(c);
  return applyAction(s, { type: "play_card", cardInstanceId: c.instanceId, ...(targetMap ? { targetMap } : {}) } as GameAction);
}
const finDeTour = (s: GameState) => applyAction(s, { type: "end_turn" } as GameAction);
const stats = (s: GameState, name = "Jurée") => {
  const c = s.players[0].board.find((u) => u.card.name === name)!;
  return [c.currentAttack, c.currentHealth, c.maxHealth];
};

const impact = (x: number) => mkInstance(mkCard({
  name: "Saignée", card_type: "spell", mana_cost: 0, attack: null, health: null,
  spell_keywords: [{ id: "impact", amount: x }] as never,
}));
const degatsAuHeros = (side: "ally" | "enemy", x = 2): ComposedEffect => ({
  content: "deal_damage", magnitude: { x },
  target: { entity: "hero", count: 1, side, location: "board", designation: "automatic" },
} as ComposedEffect);
const actionComposee = (effet: ComposedEffect) => mkInstance(mkCard({
  name: "Rite", card_type: "spell", mana_cost: 0, attack: null, health: null,
  capabilities: [{ uid: "cx_0", trigger: "spell_resolution", effectKind: "immediate", abilityId: "_composed", targets: [], composed: effet }] as never,
}));

describe("ce qui fait grossir Serment du sang", () => {
  it("coût en vie d'une de ses cartes", () => {
    const st = jouer(enJeu(2), mkInstance(mkCard({ name: "Chère", mana_cost: 0, life_cost: 3 } as Partial<Card>)));
    expect(st.players[0].hero.hp).toBe(27);
    expect(stats(st)).toEqual([4, 4, 4]);
  });

  it("Lien du sang d'une autre de ses unités", () => {
    const liee = mkInstance(mkCard({
      name: "Liée", mana_cost: 0, attack: 1, health: 1, keywords: ["lien_du_sang"] as never,
      keyword_instances: [{ id: "lien_du_sang", x: 2 } as KeywordInstance],
    }));
    expect(stats(jouer(enJeu(1), liee))).toEqual([3, 3, 3]);
  });

  it("action Impact visant son propre héros : +X/+X pour la blessure, pas par point", () => {
    const st = jouer(enJeu(2), impact(5), { kw_0: "friendly_hero" });
    expect(st.players[0].hero.hp).toBe(25);
    expect(stats(st)).toEqual([4, 4, 4]);
  });

  it("effet composé « dégâts à son héros »", () => {
    expect(stats(jouer(enJeu(1), actionComposee(degatsAuHeros("ally"))))).toEqual([3, 3, 3]);
  });

  it("fatigue de son deck vide", () => {
    const s = enJeu(2, false);
    s.players[1].deck.push(pioche(), pioche());
    // Fin de mon tour, puis du sien : je pioche dans un deck vide.
    const st = finDeTour(finDeTour(s));
    expect(st.players[0].fatigueDamage).toBe(1);
    expect(stats(st)).toEqual([4, 4, 4]);
  });

  it("aucune limite : deux blessures, deux gains", () => {
    let st = jouer(enJeu(1), impact(1), { kw_0: "friendly_hero" });
    st = jouer(st, impact(1), { kw_0: "friendly_hero" });
    expect(stats(st)).toEqual([4, 4, 4]);
  });

  it("emblème à soi qui blesse son héros en fin de tour", () => {
    const s = enJeu(1);
    s.players[0].emblems = [{ composed: degatsAuHeros("ally"), stacks: 1, trigger: "on_end_of_turn" }] as never;
    expect(stats(finDeTour(s))).toEqual([3, 3, 3]);
  });
});

describe("ce qui ne compte pas", () => {
  it("action adverse sur mon héros", () => {
    const s = finDeTour(enJeu(2));
    const st = jouer(s, impact(4), { kw_0: "enemy_hero" }, 1);
    expect(st.players[0].hero.hp).toBe(26);
    expect(stats(st)).toEqual([2, 2, 2]);
  });

  it("attaque d'une unité adverse sur mon héros", () => {
    const s = finDeTour(enJeu(2));
    const brute = mkInstance(mkCard({ name: "Brute", attack: 3, health: 3 }));
    brute.hasSummoningSickness = false;
    s.players[1].board.push(brute);
    const st = applyAction(s, { type: "attack", attackerInstanceId: brute.instanceId, targetInstanceId: "enemy_hero" } as GameAction);
    expect(st.players[0].hero.hp).toBe(27);
    expect(stats(st)).toEqual([2, 2, 2]);
  });

  it("malédiction adverse posée chez moi, même en fin de MON tour", () => {
    const s = enJeu(2);
    s.players[0].emblems = [{ composed: degatsAuHeros("ally"), stacks: 1, trigger: "on_end_of_turn", malediction: true }] as never;
    const st = finDeTour(s);
    expect(st.players[0].hero.hp).toBe(28);
    expect(stats(st)).toEqual([2, 2, 2]);
  });

  it("blessure entièrement absorbée par l'armure du héros", () => {
    const s = enJeu(2);
    s.players[0].hero.armor = 5;
    const st = jouer(s, impact(3), { kw_0: "friendly_hero" });
    expect(st.players[0].hero.hp).toBe(30);
    expect(stats(st)).toEqual([2, 2, 2]);
  });

  it("dégâts infligés au héros ADVERSE", () => {
    expect(stats(jouer(enJeu(2), actionComposee(degatsAuHeros("enemy"))))).toEqual([2, 2, 2]);
  });

  it("une porteuse en main ne compte rien", () => {
    const s = mkState();
    const enMain = juree(2);
    s.players[0].hand.push(enMain);
    const st = jouer(s, impact(2), { kw_0: "friendly_hero" });
    const c = st.players[0].hand.find((u) => u.instanceId === enMain.instanceId)!;
    expect([c.card.attack, c.card.health]).toEqual([2, 2]);
  });

  it("le Serment de l'adversaire ne répond pas à MES blessures", () => {
    const s = enJeu(2);
    s.players[1].board.push(juree(2, { name: "Rivale" }));
    const st = jouer(s, impact(2), { kw_0: "friendly_hero" });
    const rivale = st.players[1].board[0];
    expect([rivale.currentAttack, rivale.currentHealth]).toEqual([2, 2]);
  });
});

describe("valeur et permanence", () => {
  it("sans X indiqué : +1/+1", () => {
    expect(stats(jouer(enJeu(), impact(2), { kw_0: "friendly_hero" }))).toEqual([3, 3, 3]);
  });

  it("le bonus est cuit dans la carte : il survit aux changements de zone", () => {
    const st = jouer(enJeu(2), impact(2), { kw_0: "friendly_hero" });
    const c = st.players[0].board[0];
    expect([c.card.attack, c.card.health]).toEqual([4, 4]);
  });

  it("deux porteuses grossissent chacune de leur propre X", () => {
    const s = enJeu(1);
    s.players[0].board.push(juree(3, { name: "Aînée" }));
    const st = jouer(s, impact(2), { kw_0: "friendly_hero" });
    expect(stats(st)).toEqual([3, 3, 3]);
    expect(stats(st, "Aînée")).toEqual([5, 5, 5]);
  });

  it("Serment conféré : lit le X du don", () => {
    const s = mkState();
    for (const p of s.players) p.deck.push(...Array.from({ length: 6 }, pioche));
    const u = mkInstance(mkCard({ name: "Jurée", mana_cost: 0, attack: 2, health: 2, keywords: ["serment_du_sang"] as never }));
    u.grantedKeywordX["serment_du_sang"] = 3;
    s.players[0].board.push(u);
    expect(stats(jouer(s, impact(2), { kw_0: "friendly_hero" }))).toEqual([5, 5, 5]);
  });

  it("libellé et description portent X", () => {
    expect(applyKeywordValueToLabel("serment_du_sang" as never, "Serment du sang X", 2)).toBe("Serment du sang 2");
    const carte = mkCard({ keywords: ["serment_du_sang"] as never });
    expect(describeKeyword("serment_du_sang" as never, { card: carte, x: 2 })).toContain("+2/+2");
  });
});
