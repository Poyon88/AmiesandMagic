// PACTE DU DÉMON X — arbitrages de l'auteur (2026-12-01), verrouillés ici :
//   1. entrée en jeu, UNE fois : un Démon (unité) en main ⇒ l'un d'eux est lié
//      au hasard et la porteuse gagne +X/+X ; sans Démon, rien, pour de bon ;
//   2. chaque coup subi par la porteuse est reporté EN ENTIER (net des
//      réductions, sans plafond aux PV restants) sur le Démon lié en main ;
//   3. à 0 PV le Démon meurt en main : cimetière, sans effet de mort ;
//   4. le Démon quitte la main ⇒ bonus perdu, blessures conservées, la
//      porteuse peut en mourir ; pas de relais sur un autre Démon ;
//   5. le Silence rompt le pacte.
import { describe, expect, it } from "vitest";
import { applyAction } from "./engine";
import { mkCard, mkInstance, mkState } from "./test-harness";
import type { GameAction, GameState, KeywordInstance } from "./types";

type Inst = ReturnType<typeof mkInstance>;

const pactisee = (x = 3, extra: Record<string, unknown> = {}) => mkInstance(mkCard({
  name: "Pactisée", mana_cost: 0, attack: 2, health: 2, keywords: ["pacte_du_demon"],
  keyword_instances: [{ id: "pacte_du_demon", x } as KeywordInstance],
  ...extra,
}));
const demon = (name = "Démon", health = 5, extra: Record<string, unknown> = {}) => mkInstance(mkCard({
  name, mana_cost: 0, attack: 4, health, race: "Démons", ...extra,
}));
/** Sort adverse de dégâts directs sur une unité. */
const eclair = (n: number) => mkInstance(mkCard({
  name: "Éclair", card_type: "spell", mana_cost: 0, attack: null, health: null,
  spell_keywords: [{ id: "impact", amount: n }] as never,
}));

const jouer = (s: GameState, ci: Inst, cible?: string): GameState =>
  applyAction(s, { type: "play_card", cardInstanceId: ci.instanceId, targetInstanceId: cible } as GameAction);
const finDeTour = (s: GameState) => applyAction(s, { type: "end_turn" } as GameAction);
const p = (st: GameState) => st.players[0].board.find(c => c.card.name === "Pactisée");
const stats = (c: Inst) => [c.currentAttack, c.currentHealth, c.maxHealth];
const enMain = (st: GameState, nom: string) => st.players[0].hand.find(c => c.card.name === nom);

/** Pactisée 2/2 posée avec `demons` en main. */
function pose(x: number, demons: Inst[], extra: Record<string, unknown> = {}) {
  const s = mkState();
  const ci = pactisee(x, extra);
  s.players[0].hand.push(ci, ...demons);
  s.players[0].mana = 20;
  return jouer(s, ci);
}
/** L'adversaire inflige `n` dégâts de sort à la Pactisée. */
function frapper(st: GameState, n: number): GameState {
  let s = finDeTour(st);
  const sort = eclair(n);
  s.players[1].hand.push(sort);
  s.players[1].mana = 20;
  return jouer(s, sort, s.players[0].board.find(c => c.card.name === "Pactisée")!.instanceId);
}

describe("Pacte du Démon — le pacte se noue à l'entrée en jeu", () => {
  it("un Démon en main ⇒ +X/+X et lien", () => {
    const d = demon();
    const st = pose(3, [d]);
    expect(stats(p(st)!)).toEqual([5, 5, 5]);
    expect(p(st)!.pacteDemonId).toBe(d.instanceId);
    expect(enMain(st, "Démon")!.currentHealth).toBe(5);
  });

  it("aucun Démon en main ⇒ rien, et en piocher un plus tard ne change rien", () => {
    const st = pose(3, [mkInstance(mkCard({ name: "Humain", attack: 1, health: 1 }))]);
    expect(stats(p(st)!)).toEqual([2, 2, 2]);
    st.players[0].deck.unshift(demon());
    const apres = finDeTour(finDeTour(st));
    expect(stats(p(apres)!)).toEqual([2, 2, 2]);
    expect(p(apres)!.pacteDemonId).toBeUndefined();
  });

  it("une ACTION de race Démons ne compte pas", () => {
    const st = pose(3, [mkInstance(mkCard({ name: "Rite", card_type: "spell", attack: null, health: null, race: "Démons" }))]);
    expect(stats(p(st)!)).toEqual([2, 2, 2]);
  });

  it("plusieurs Démons : un seul est lié", () => {
    const st = pose(3, [demon("A"), demon("B"), demon("C")]);
    const lies = st.players[0].hand.filter(c => c.instanceId === p(st)!.pacteDemonId);
    expect(lies).toHaveLength(1);
    expect(stats(p(st)!)).toEqual([5, 5, 5]);
  });
});

describe("Pacte du Démon — le Démon lié paie les coups", () => {
  it("un coup auquel elle survit est reporté sur le Démon en main", () => {
    const st = frapper(pose(3, [demon()]), 2);
    expect(stats(p(st)!)).toEqual([5, 3, 5]);
    expect(enMain(st, "Démon")!.currentHealth).toBe(3);
  });

  it("un coup plus gros que ses PV est reporté EN ENTIER", () => {
    const st = frapper(pose(3, [demon("Démon", 9)]), 7);
    expect(p(st)).toBeUndefined();
    expect(enMain(st, "Démon")!.currentHealth).toBe(2);
  });

  it("Démon à 0 PV : il meurt en main, et le bonus tombe", () => {
    // 2/2 +5 = 7/7 ; 3 dégâts ⇒ Démon (3 PV) mort ; elle retombe à 2/2 avec 3
    // blessures : elle meurt aussi.
    const st = frapper(pose(5, [demon("Démon", 3)]), 3);
    expect(enMain(st, "Démon")).toBeUndefined();
    expect(st.players[0].graveyard.map(c => c.card.name).sort()).toEqual(["Démon", "Pactisée"]);
  });

  it("Démon tué, porteuse assez solide : elle survit sans son bonus", () => {
    const st = frapper(pose(3, [demon("Démon", 1)], { health: 6 }), 1);
    // 2/6 +3 = 5/9 ; 1 dégât ⇒ Démon mort ⇒ 2/6 avec 1 blessure.
    expect(stats(p(st)!)).toEqual([2, 5, 6]);
    expect(p(st)!.pacteDemonId).toBeUndefined();
  });

  it("la Résistance réduit d'abord : le Démon ne paie que le net", () => {
    const st = frapper(pose(3, [demon()], { keywords: ["pacte_du_demon", "resistance"] }), 3);
    const perdu = 5 - p(st)!.currentHealth;
    expect(perdu).toBeLessThan(3);
    expect(enMain(st, "Démon")!.currentHealth).toBe(5 - perdu);
  });
});

describe("Pacte du Démon — le lien se rompt quand le Démon quitte la main", () => {
  it("Démon joué ⇒ bonus perdu", () => {
    const d = demon();
    const st = jouer(pose(3, [d]), d);
    expect(stats(p(st)!)).toEqual([2, 2, 2]);
    expect(p(st)!.pacteDemonId).toBeUndefined();
  });

  it("pas de relais sur un autre Démon de la main", () => {
    const st0 = pose(3, [demon("A"), demon("B")]);
    const lie = st0.players[0].hand.find(c => c.instanceId === p(st0)!.pacteDemonId)!;
    const st = jouer(st0, lie);
    expect(st.players[0].hand.some(c => c.card.race === "Démons")).toBe(true);
    expect(stats(p(st)!)).toEqual([2, 2, 2]);
  });

  it("blessée au-delà de ses PV propres, jouer le Démon la tue", () => {
    const st1 = frapper(pose(3, [demon()]), 2); // 5/5 → 3 PV restants
    const st2 = finDeTour(st1);
    const st = jouer(st2, enMain(st2, "Démon")!);
    expect(p(st)).toBeUndefined();
    expect(st.players[0].graveyard.map(c => c.card.name)).toContain("Pactisée");
    // Le Démon arrive avec ses blessures.
    expect(st.players[0].board.find(c => c.card.name === "Démon")!.currentHealth).toBe(3);
  });
});

describe("Pacte du Démon — cas limites", () => {
  it("le Silence rompt le pacte : plus de bonus, plus de report", () => {
    let s = finDeTour(pose(3, [demon()]));
    const silence = mkInstance(mkCard({
      name: "Mutisme", card_type: "spell", mana_cost: 0, attack: null, health: null,
      spell_keywords: [{ id: "silence" }] as never,
    }));
    s.players[1].hand.push(silence);
    s = jouer(s, silence, p(s)!.instanceId);
    expect(stats(p(s)!)).toEqual([2, 2, 2]);
    expect(p(s)!.pacteDemonId).toBeUndefined();
  });

  it("le Poison est reporté lui aussi", () => {
    const st0 = pose(3, [demon()]);
    p(st0)!.isPoisoned = true;
    const st = finDeTour(finDeTour(st0)); // début du tour suivant du propriétaire
    expect(p(st)!.currentHealth).toBe(4);
    expect(enMain(st, "Démon")!.currentHealth).toBe(4);
  });

  it("la mort par rupture déclenche les effets de mort de la pactisée", () => {
    const d = demon();
    let st = frapper(pose(3, [d], { keywords: ["pacte_du_demon", "malefice"] }), 2);
    st = finDeTour(st);
    const ennemie = mkInstance(mkCard({ name: "Cible", attack: 1, health: 9 }));
    st.players[1].board.push(ennemie);
    st = jouer(st, enMain(st, "Démon")!);
    expect(p(st)).toBeUndefined();
    expect(st.players[0].graveyard.map(c => c.card.name)).toContain("Pactisée");
    // Maléfice à la mort : la seule ennemie en prend pour son ATK (2, bonus perdu).
    expect(st.players[1].board.find(c => c.card.name === "Cible")!.currentHealth).toBe(7);
  });
});
