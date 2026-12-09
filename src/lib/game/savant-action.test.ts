// SAVANT en forme ACTION : l'action donne UNE fois, à une unité alliée ciblée,
// +1/+1 par action dans le cimetière de son lanceur.
//
// Arbitrages de l'auteur (2026-12-09), verrouillés ici :
//   1. cible : une unité alliée (portée « toutes mes unités » réglable) ;
//   2. l'action elle-même ne se compte pas ;
//   3. +1/+1 fixe par action, pas de « Savant X » ;
//   4. bonus définitif, calculé à la résolution et jamais recalculé.
import { describe, expect, it } from "vitest";
import { applyAction, getSpellTargets } from "./engine";
import { getSpellKeywordDesc, getSpellKeywordLabel } from "./spell-keywords";
import { mkCard, mkInstance, mkState } from "./test-harness";
import type { Card, GameAction, GameState, SpellKeywordInstance } from "./types";

type Inst = ReturnType<typeof mkInstance>;

const lecon = (over: Partial<SpellKeywordInstance> = {}): Inst => mkInstance(mkCard({
  name: "Leçon", card_type: "spell", mana_cost: 0, attack: null, health: null,
  spell_keywords: [{ id: "savant", ...over } as SpellKeywordInstance],
}));
const unite = (name: string, over: Partial<Card> = {}): Inst => mkInstance(mkCard({ name, attack: 2, health: 2, ...over }));
const sortUse = (name = "Vieux grimoire"): Inst => mkInstance(mkCard({ name, card_type: "spell", attack: null, health: null }));

/** Une alliée « Élève » en jeu et `n` actions déjà au cimetière du lanceur. */
function etat(n: number): GameState {
  const s = mkState();
  s.players[0].board.push(unite("Élève"));
  for (let i = 0; i < n; i++) s.players[0].graveyard.push(sortUse());
  return s;
}
function lancer(s: GameState, action: Inst, cible?: string): GameState {
  s.players[0].hand.push(action);
  return applyAction(s, {
    type: "play_card", cardInstanceId: action.instanceId,
    ...(cible ? { targetMap: { kw_0: cible } } : {}),
  } as GameAction);
}
const eleve = (s: GameState) => s.players[0].board.find((c) => c.card.name === "Élève")!;
const stats = (c: Inst) => [c.currentAttack, c.currentHealth, c.maxHealth];
const idEleve = (s: GameState) => eleve(s).instanceId;

describe("Savant — forme action", () => {
  it("+1/+1 à l'alliée ciblée par action déjà au cimetière", () => {
    const s = etat(3);
    expect(stats(eleve(lancer(s, lecon(), idEleve(s))))).toEqual([5, 5, 5]);
  });

  it("l'action elle-même ne se compte pas, mais rejoint bien le cimetière ensuite", () => {
    const s = etat(1);
    const st = lancer(s, lecon(), idEleve(s));
    expect(stats(eleve(st))).toEqual([3, 3, 3]);
    expect(st.players[0].graveyard.filter((c) => c.card.card_type === "spell")).toHaveLength(2);
  });

  it("cimetière sans action : aucun effet", () => {
    const s = etat(0);
    expect(stats(eleve(lancer(s, lecon(), idEleve(s))))).toEqual([2, 2, 2]);
  });

  it("seules les ACTIONS comptent : ni les unités ni les objets du cimetière", () => {
    const s = etat(1);
    s.players[0].graveyard.push(unite("Morte"), mkInstance(mkCard({ name: "Épée", card_type: "item", attack: null, health: null })));
    expect(stats(eleve(lancer(s, lecon(), idEleve(s))))).toEqual([3, 3, 3]);
  });

  it("le cimetière adverse ne compte pas", () => {
    const s = etat(0);
    s.players[1].graveyard.push(sortUse(), sortUse());
    expect(stats(eleve(lancer(s, lecon(), idEleve(s))))).toEqual([2, 2, 2]);
  });

  it("bonus définitif : cuit dans la carte, inchangé quand le cimetière grossit ensuite", () => {
    const s = etat(2);
    const st = lancer(s, lecon(), idEleve(s));
    expect([eleve(st).card.attack, eleve(st).card.health]).toEqual([4, 4]);
    // Une autre action, sans Savant, rejoint le cimetière : rien ne bouge.
    const suite = lancer(st, mkInstance(mkCard({ name: "Bruit", card_type: "spell", mana_cost: 0, attack: null, health: null })));
    expect(stats(eleve(suite))).toEqual([4, 4, 4]);
  });

  it("deux Savant d'affilée : le second compte le premier", () => {
    const s = etat(1);
    const st = lancer(s, lecon(), idEleve(s));
    expect(stats(eleve(lancer(st, lecon(), idEleve(st))))).toEqual([5, 5, 5]);
  });

  it("ne se cible que sur une unité alliée", () => {
    const s = etat(1);
    s.players[1].board.push(unite("Ennemie"));
    const action = lecon();
    expect(getSpellTargets(s, action.card)).toEqual([idEleve(s)]);
  });

  it("portée « toutes » : chaque alliée reçoit le même bonus, les ennemies rien", () => {
    const s = etat(2);
    s.players[0].board.push(unite("Second"));
    s.players[1].board.push(unite("Ennemie"));
    const st = lancer(s, lecon({ targetScope: "all_allies" }));
    expect(st.players[0].board.map(stats)).toEqual([[4, 4, 4], [4, 4, 4]]);
    expect(stats(st.players[1].board[0])).toEqual([2, 2, 2]);
  });

  it("libellé et description de l'action", () => {
    expect(getSpellKeywordLabel({ id: "savant" } as SpellKeywordInstance)).toBe("Savant");
    expect(getSpellKeywordDesc({ id: "savant" } as SpellKeywordInstance)).toBe("+1/+1 à une unité alliée ciblée par action dans votre cimetière.");
    const toutes = getSpellKeywordDesc({ id: "savant", targetScope: "all_allies" } as SpellKeywordInstance);
    expect(toutes).toContain("par action dans votre cimetière");
    expect(toutes).not.toContain("{");
    expect(toutes).not.toContain("ciblée");
  });
});

describe("Savant — la forme unité ne change pas", () => {
  it("à l'entrée en jeu : +1/+1 par action de son cimetière", () => {
    const s = mkState();
    s.players[0].graveyard.push(sortUse(), sortUse());
    const erudit = mkInstance(mkCard({ name: "Érudit", mana_cost: 0, attack: 1, health: 1, keywords: ["savant"] as never }));
    s.players[0].hand.push(erudit);
    const st = applyAction(s, { type: "play_card", cardInstanceId: erudit.instanceId } as GameAction);
    expect(stats(st.players[0].board[0])).toEqual([3, 3, 3]);
  });
});
