// DÉFAUSSE composée (« Pillage ») : l'adversaire défausse X cartes au hasard
// parmi celles de sa main qui satisfont le filtre de pool.
import { describe, expect, it } from "vitest";
import { applyAction } from "./engine";
import { describeComposedCap } from "./composed-display";
import { mkCard, mkInstance, mkState } from "./test-harness";
import type { Capability, CardInstance, ComposedPoolFilter, DiscardVictim, GameState } from "./types";

function capDefausse(x: number, pool?: ComposedPoolFilter, discardVictim?: DiscardVictim, trigger = "spell_resolution"): Capability {
  return {
    uid: "cx_0", trigger, effectKind: "immediate", abilityId: "_composed",
    composed: { content: "discard", magnitude: { x }, ...(pool ? { pool } : {}), ...(discardVictim ? { discardVictim } : {}) },
  } as unknown as Capability;
}

function sort(x: number, pool?: ComposedPoolFilter): CardInstance {
  return mkInstance(mkCard({
    name: "Le Pillard", card_type: "spell", attack: null, health: null,
    capabilities: [capDefausse(x, pool)] as never,
  }));
}

const unite = (nom: string, cout: number) => mkInstance(mkCard({ name: nom, mana_cost: cout, attack: 1, health: 1 }));
const action = (nom: string, cout: number) => mkInstance(mkCard({ name: nom, mana_cost: cout, card_type: "spell", attack: null, health: null }));
const objet = (nom: string, cout: number) => mkInstance(mkCard({ name: nom, mana_cost: cout, card_type: "item", attack: null, health: null }));

function lancer(mainAdverse: CardInstance[], x: number, pool?: ComposedPoolFilter, mainLanceur: CardInstance[] = []): GameState {
  const s = mkState();
  s.players[1].hand = mainAdverse;
  s.players[0].hand = mainLanceur;
  const carte = sort(x, pool);
  s.players[0].hand.push(carte);
  return applyAction(s, { type: "play_card", cardInstanceId: carte.instanceId });
}

const noms = (l: CardInstance[]) => l.map(c => c.card.name).sort();

describe("défausse composée", () => {
  it("frappe la main de l'ADVERSAIRE, jamais celle du lanceur", () => {
    const s = lancer([unite("Ennemie", 2)], 1, undefined, [unite("Alliée", 2)]);
    expect(noms(s.players[1].graveyard)).toEqual(["Ennemie"]);
    expect(noms(s.players[0].hand)).toEqual(["Alliée"]);
  });

  it.each([
    ["creature", "U"], ["spell", "A"], ["item", "O"],
  ] as const)("filtre par type %s", (cardType, attendu) => {
    const s = lancer([unite("U", 2), action("A", 2), objet("O", 2)], 3, { cardType });
    expect(noms(s.players[1].graveyard)).toEqual([attendu]);
    expect(s.players[1].hand).toHaveLength(2);
  });

  it("respecte le coût minimum, borne incluse", () => {
    const s = lancer([unite("Deux", 2), unite("Trois", 3), unite("Cinq", 5)], 3, { minCost: 3 });
    expect(noms(s.players[1].graveyard)).toEqual(["Cinq", "Trois"]);
    expect(noms(s.players[1].hand)).toEqual(["Deux"]);
  });

  it("cumule type et coût minimum", () => {
    const s = lancer([unite("U5", 5), action("A5", 5), action("A1", 1)], 3, { cardType: "spell", minCost: 4 });
    expect(noms(s.players[1].graveyard)).toEqual(["A5"]);
  });

  it("ne défausse rien si aucune carte ne répond", () => {
    const s = lancer([unite("Petite", 1)], 2, { minCost: 4 });
    expect(s.players[1].graveyard).toHaveLength(0);
    expect(s.players[1].hand).toHaveLength(1);
  });

  it("annonce le filtre sur la carte", () => {
    const texte = describeComposedCap(capDefausse(2, { cardType: "spell", minCost: 3 }));
    expect(texte.toLowerCase()).toContain("l'adversaire défausse 2 cartes de type action de coût 3 ou plus au hasard");
  });
});

describe("défausse composée — joueur visé", () => {
  function lancerSur(victime: DiscardVictim, x = 1): GameState {
    const s = mkState();
    s.players[0].hand = [unite("Alliée 1", 2), unite("Alliée 2", 2)];
    s.players[1].hand = [unite("Ennemie 1", 2), unite("Ennemie 2", 2)];
    const carte = mkInstance(mkCard({
      name: "Le Pillard", card_type: "spell", attack: null, health: null,
      capabilities: [capDefausse(x, undefined, victime)] as never,
    }));
    s.players[0].hand.push(carte);
    return applyAction(s, { type: "play_card", cardInstanceId: carte.instanceId });
  }
  const defaussees = (s: GameState, i: 0 | 1) => s.players[i].graveyard.filter(c => c.card.name !== "Le Pillard").length;

  it("« vous » : le lanceur défausse, l'adversaire garde sa main", () => {
    const s = lancerSur("self");
    expect(defaussees(s, 0)).toBe(1);
    expect(s.players[1].hand).toHaveLength(2);
  });

  it("« joueur actif » pendant son propre tour : le lanceur défausse", () => {
    const s = lancerSur("active");
    expect(defaussees(s, 0)).toBe(1);
    expect(s.players[1].hand).toHaveLength(2);
  });

  it("« les deux » : X cartes CHACUN", () => {
    const s = lancerSur("both", 2);
    expect(defaussees(s, 0)).toBe(2);
    expect(defaussees(s, 1)).toBe(2);
  });

  it("« joueur actif » sur un râle déclenché au tour ADVERSE : l'adversaire du porteur défausse", () => {
    const s = mkState();
    // Le porteur appartient au joueur 1 ; c'est le tour du joueur 0, qui le tue.
    const porteur = mkInstance(mkCard({
      name: "Porteur", attack: 0, health: 1,
      capabilities: [capDefausse(1, undefined, "active", "on_death")] as never,
    }));
    const tueur = mkInstance(mkCard({ name: "Tueur", attack: 5, health: 5 }));
    tueur.hasSummoningSickness = false;
    s.players[1].board = [porteur];
    s.players[0].board = [tueur];
    s.players[0].hand = [unite("Main active", 2)];
    s.players[1].hand = [unite("Main du porteur", 2)];
    const apres = applyAction(s, { type: "attack", attackerInstanceId: tueur.instanceId, targetInstanceId: porteur.instanceId });
    expect(noms(apres.players[0].graveyard)).toEqual(["Main active"]);
    expect(apres.players[1].hand).toHaveLength(1);
  });

  it.each([
    ["self", "défaussez 1 carte au hasard"],
    ["active", "le joueur actif défausse 1 carte au hasard"],
    ["both", "chaque joueur défausse 1 carte au hasard"],
  ] as const)("annonce le joueur visé (%s)", (victime, attendu) => {
    expect(describeComposedCap(capDefausse(1, undefined, victime)).toLowerCase()).toContain(attendu);
  });
});
