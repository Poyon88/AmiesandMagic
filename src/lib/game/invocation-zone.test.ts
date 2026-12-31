// INVOCATION DEPUIS LA MAIN ET/OU LE DECK (effet composé).
//
// Dès qu'une Invocation porte une cible hors plateau, elle ne tire plus dans la
// collection : elle met en jeu de VRAIES cartes du contrôleur — `count` unités
// de sa main, de son deck ou des deux (vivier commun), au choix ou au hasard.
// Simple mise en jeu : les effets d'arrivée de l'unité ne partent pas.
import { describe, expect, it } from "vitest";
import { applyAction, getComposedGraveyardTargets, getCreatureComposedGraveyardChoice, getSpellSlotTargets, getSpellTargetSlots } from "./engine";
import type { Capability, Card, CardInstance, ComposedEffect, GameState, TargetSpec } from "./types";
import { mkCard, mkInstance, mkState } from "./test-harness";
import { invocationDeZone } from "./target-scope";
import { describeComposedCap } from "./composed-display";

function cible(extra: Partial<TargetSpec> = {}): TargetSpec {
  return { entity: "unit", side: "ally", location: "hand", count: 1, designation: "random", ...extra };
}

function cap(target: TargetSpec, trigger: Capability["trigger"] = "spell_resolution"): Capability {
  const composed: ComposedEffect = { content: "invocation", target };
  return { uid: "inv", trigger, effectKind: "immediate", abilityId: "_composed", composed, targets: [] };
}

function sort(target: TargetSpec): Card {
  return mkCard({ name: "Ralliement", card_type: "spell", attack: null, health: null, mana_cost: 1, capabilities: [cap(target)] });
}

function unite(name: string, extra: Partial<Card> = {}): CardInstance {
  return mkInstance(mkCard({ name, mana_cost: 2, attack: 2, health: 2, ...extra }));
}

function jouer(s: GameState, card: Card, targetMap?: Record<string, string>): GameState {
  const inst = mkInstance(card);
  s.players[0].hand.push(inst);
  return applyAction(s, { type: "play_card", cardInstanceId: inst.instanceId, targetMap } as never);
}

const noms = (l: CardInstance[]) => l.map((c) => c.card.name).sort();

describe("Invocation depuis une zone — reconnaissance", () => {
  it("se reconnaît à sa cible hors plateau, et à rien d'autre", () => {
    expect(invocationDeZone({ content: "invocation", target: cible() })).toBeDefined();
    expect(invocationDeZone({ content: "invocation", target: cible({ location: "deck" }) })).toBeDefined();
    expect(invocationDeZone({ content: "invocation" })).toBeUndefined();
    expect(invocationDeZone({ content: "invocation", target: cible({ location: "board" }) })).toBeUndefined();
    expect(invocationDeZone({ content: "buff", target: cible() })).toBeUndefined();
  });
});

describe("Invocation depuis une zone — au hasard", () => {
  it("main : met en jeu la carte elle-même, jamais une action", () => {
    const s = mkState();
    const loup = unite("Loup");
    s.players[0].hand.push(loup, mkInstance(mkCard({ name: "Éclair", card_type: "spell", attack: null, health: null })));
    const st = jouer(s, sort(cible()));
    expect(noms(st.players[0].board)).toEqual(["Loup"]);
    expect(st.players[0].board[0].instanceId).toBe(loup.instanceId);
    expect(noms(st.players[0].hand)).toEqual(["Éclair"]);
  });

  it("deck : N unités quittent le deck pour le plateau", () => {
    const s = mkState();
    s.players[0].deck.push(unite("A"), unite("B"), unite("C"));
    const st = jouer(s, sort(cible({ location: "deck", count: 2 })));
    expect(st.players[0].board).toHaveLength(2);
    expect(st.players[0].deck).toHaveLength(1);
    expect(noms([...st.players[0].board, ...st.players[0].deck])).toEqual(["A", "B", "C"]);
  });

  it("main ET deck : un seul vivier, pris indifféremment dans l'une ou l'autre", () => {
    const s = mkState();
    s.players[0].hand.push(unite("Main"));
    s.players[0].deck.push(unite("Deck"));
    const st = jouer(s, sort(cible({ extraLocations: ["deck"], zonesCumulees: true, count: 2 })));
    expect(noms(st.players[0].board)).toEqual(["Deck", "Main"]);
    expect(st.players[0].hand).toHaveLength(0);
    expect(st.players[0].deck).toHaveLength(0);
  });

  it("filtres de la cible : coût max, race, mot-clé porté", () => {
    const s = mkState();
    s.players[0].deck.push(
      unite("Trop chère", { mana_cost: 6, race: "Elfes" }),
      unite("Mauvaise race", { race: "Nains" }),
      unite("Sans Traque", { race: "Elfes" }),
      unite("Bonne", { race: "Elfes", keywords: ["charge"] as never }),
    );
    const st = jouer(s, sort(cible({ location: "deck", count: 3, maxCost: 3, membership: { race: ["Elfes"] }, keywordId: "charge" })));
    expect(noms(st.players[0].board)).toEqual(["Bonne"]);
    // Traque : elle peut attaquer le tour de son arrivée.
    expect(st.players[0].board[0].hasSummoningSickness).toBe(false);
  });

  it("mal d'invocation par défaut, et aucun effet « à l'arrivée en jeu »", () => {
    const s = mkState();
    const hp = s.players[1].hero.hp;
    const frappe: Capability = {
      uid: "cx_0", trigger: "on_play", effectKind: "immediate", abilityId: "_composed", targets: [],
      composed: { content: "deal_damage", magnitude: { x: 3 }, target: { entity: "hero", side: "enemy", location: "board", count: 1, designation: "automatic" } },
    };
    s.players[0].hand.push(unite("Artilleur", { capabilities: [frappe] }));
    const st = jouer(s, sort(cible()));
    expect(noms(st.players[0].board)).toEqual(["Artilleur"]);
    expect(st.players[0].board[0].hasSummoningSickness).toBe(true);
    expect(st.players[1].hero.hp).toBe(hp);
  });

  it("plateau plein : les cartes en trop restent où elles sont", () => {
    const s = mkState();
    for (let i = 0; i < 20; i++) s.players[0].board.push(unite(`Garde ${i}`));
    const avant = jouer(structuredClone(s), sort(cible({ location: "deck" }))).players[0].board.length;
    // Le plateau est rempli jusqu'à son plafond réel, quel qu'il soit.
    s.players[0].board = s.players[0].board.slice(0, avant);
    s.players[0].hand.push(unite("Renfort"));
    const st = jouer(s, sort(cible()));
    expect(st.players[0].board).toHaveLength(avant);
    expect(noms(st.players[0].hand)).toEqual(["Renfort"]);
  });

  it("ne touche jamais à la main ni au deck adverses", () => {
    const s = mkState();
    s.players[1].hand.push(unite("Adverse main"));
    s.players[1].deck.push(unite("Adverse deck"));
    const st = jouer(s, sort(cible({ extraLocations: ["deck"], zonesCumulees: true, count: 2 })));
    expect(st.players[0].board).toHaveLength(0);
    expect(st.players[1].hand).toHaveLength(1);
    expect(st.players[1].deck).toHaveLength(1);
  });
});

describe("Invocation depuis une zone — automatique et « toutes »", () => {
  it("automatique : les premières éligibles, la main d'abord puis le dessus du deck", () => {
    const s = mkState();
    s.players[0].hand.push(unite("Main 1"), unite("Main 2"));
    s.players[0].deck.push(unite("Dessus"), unite("Dessous"));
    const card = sort(cible({ location: "deck", extraLocations: ["hand"], zonesCumulees: true, count: 3, designation: "automatic" }));
    expect(getSpellTargetSlots(card)).toEqual([]); // rien à désigner
    const st = jouer(s, card);
    expect(st.players[0].board.map((c) => c.card.name)).toEqual(["Main 1", "Main 2", "Dessus"]);
    expect(noms(st.players[0].deck)).toEqual(["Dessous"]);
  });

  it("toutes : chaque unité éligible arrive, les autres cartes restent", () => {
    const s = mkState();
    s.players[0].hand.push(unite("A"), unite("Chère", { mana_cost: 7 }), mkInstance(mkCard({ name: "Éclair", card_type: "spell", attack: null, health: null })));
    s.players[0].deck.push(unite("B"));
    const card = sort(cible({ extraLocations: ["deck"], count: "all", designation: "automatic", maxCost: 3 }));
    expect(getSpellTargetSlots(card)).toEqual([]);
    const st = jouer(s, card);
    expect(st.players[0].board.map((c) => c.card.name)).toEqual(["A", "B"]);
    expect(noms(st.players[0].hand)).toEqual(["Chère", "Éclair"]);
  });

  it("texte de carte", () => {
    expect(describeComposedCap(cap(cible({ location: "deck", count: 2, designation: "automatic" }))))
      .toBe("Met en jeu les 2 premières unités de votre deck.");
    expect(describeComposedCap(cap(cible({ count: "all", designation: "automatic", maxCost: 2 }))))
      .toBe("Met en jeu toutes les unités de votre main (coût ≤ 2).");
  });
});

describe("Invocation depuis une zone — au choix", () => {
  it("action : un créneau par unité, et le vivier couvre la main ET le deck", () => {
    const s = mkState();
    const main = unite("Main");
    const deck = unite("Deck");
    const action = mkInstance(mkCard({ name: "Éclair", card_type: "spell", attack: null, health: null }));
    s.players[0].hand.push(main, action);
    s.players[0].deck.push(deck);
    const card = sort(cible({ extraLocations: ["deck"], zonesCumulees: true, count: 2, designation: "choice" }));
    const slots = getSpellTargetSlots(card);
    expect(slots.map((sl) => sl.slot)).toEqual(["inv#0", "inv#1"]);
    expect(getSpellSlotTargets(s, card, slots[0]).sort()).toEqual([main.instanceId, deck.instanceId].sort());
  });

  it("met en jeu exactement les cartes désignées", () => {
    const s = mkState();
    const a = unite("A"), b = unite("B"), c = unite("C");
    s.players[0].deck.push(a, b, c);
    const st = jouer(s, sort(cible({ location: "deck", count: 2, designation: "choice" })), { "inv#0": c.instanceId, "inv#1": a.instanceId });
    expect(noms(st.players[0].board)).toEqual(["A", "C"]);
    expect(noms(st.players[0].deck)).toEqual(["B"]);
  });

  it("une carte désignée hors du vivier est refusée", () => {
    const s = mkState();
    const chere = unite("Chère", { mana_cost: 8 });
    s.players[0].hand.push(chere);
    const st = jouer(s, sort(cible({ designation: "choice", maxCost: 3 })), { "inv#0": chere.instanceId });
    expect(st.players[0].board).toHaveLength(0);
    expect(noms(st.players[0].hand)).toEqual(["Chère"]);
  });

  it("unité à l'entrée en jeu : la fenêtre s'ouvre, et la porteuse ne se désigne pas elle-même", () => {
    const s = mkState();
    const autre = unite("Autre");
    s.players[0].deck.push(autre);
    const porteuse = mkInstance(mkCard({ name: "Capitaine", mana_cost: 3, attack: 3, health: 3, capabilities: [cap(cible({ location: "deck", extraLocations: ["hand"], zonesCumulees: true, designation: "choice" }), "on_play")] }));
    s.players[0].hand.push(porteuse);
    expect(getCreatureComposedGraveyardChoice(porteuse.card)).toEqual({ uid: "inv", count: 1 });
    expect(getComposedGraveyardTargets(s, porteuse.card, "inv", porteuse.instanceId)).toEqual([autre.instanceId]);
  });
});

describe("Invocation depuis une zone — texte de carte", () => {
  const phrase = (t: TargetSpec) => describeComposedCap(cap(t));

  it("dit le nombre, la désignation, la zone et le plafond de coût", () => {
    expect(phrase(cible())).toBe("Met en jeu une unité au hasard de votre main.");
    expect(phrase(cible({ location: "deck", count: 2, designation: "choice", maxCost: 4 })))
      .toBe("Met en jeu jusqu'à 2 unités de votre deck (coût ≤ 4).");
    expect(phrase(cible({ extraLocations: ["deck"], zonesCumulees: true, designation: "choice" })))
      .toBe("Met en jeu une unité de votre main ou de votre deck.");
  });
});
