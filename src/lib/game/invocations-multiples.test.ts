// « Invocations multiples » : une Invocation par coût listé, dans l'ordre.
// Même famille que Convocations multiples (plusieurs corps d'un coup), mais on
// y saisit des COÛTS et ce sont de vraies cartes de la collection, tirées au
// hasard au coût EXACT — pas des tokens configurés.
//
// La liste vit dans keyword_instances (créature) / spell_keywords (sort) :
// deux colonnes JSONB déjà existantes, donc aucune migration.
import { describe, expect, it } from "vitest";
import { applyAction } from "./engine";
import { mkCard, mkInstance, mkState } from "./test-harness";
import { describeKeyword } from "./keyword-display";
import { getSpellKeywordDesc } from "./spell-keywords";
import type { Card, CardInstance, GameState } from "./types";

function poolCreature(name: string, mana: number, over: Partial<Card> = {}): Card {
  return mkCard({ name, alliance: "Mercenaires", rarity: "Commune", mana_cost: mana, attack: 1, health: 1, ...over });
}

/** Sort porteur du mot-clé, tel que la forge l'enregistre. */
function spell(costs: number[], restrict: { race?: string; alliance?: string; faction?: string } = {}): CardInstance {
  return mkInstance(mkCard({
    name: "Grand Appel", card_type: "spell", attack: null, health: null,
    spell_keywords: [{ id: "invocations_multiples", costs, ...restrict }] as never,
  }));
}

/** Créature porteuse du mot-clé (effet à l'entrée en jeu). */
function creature(costs: number[], restrict: { race?: string; alliance?: string; faction?: string } = {}): CardInstance {
  return mkInstance(mkCard({
    name: "Grand Invocateur", mana_cost: 5, attack: 1, health: 1,
    keywords: ["invocations_multiples"] as never,
    keyword_instances: [{ id: "invocations_multiples", costs, ...restrict }] as never,
  }));
}

function play(s: GameState, ci: CardInstance): GameState {
  s.players[0].hand.push(ci);
  return applyAction(s, { type: "play_card", cardInstanceId: ci.instanceId });
}

const summonedNames = (s: GameState, exclude: string) =>
  s.players[0].board.filter((c) => c.card.name !== exclude).map((c) => c.card.name).sort();

describe("Invocations multiples", () => {
  it("invoque une créature par coût listé, au coût EXACT", () => {
    const s = mkState();
    s.allianceCardPool = [poolCreature("Recrue", 1), poolCreature("Vétéran", 3), poolCreature("Champion", 5)];

    const next = play(s, spell([1, 3]));

    expect(summonedNames(next, "Grand Appel")).toEqual(["Recrue", "Vétéran"]);
  });

  it("un coût sans candidat est sauté sans bloquer les suivants", () => {
    const s = mkState();
    s.allianceCardPool = [poolCreature("Recrue", 1)];

    const next = play(s, spell([9, 1]));

    expect(summonedNames(next, "Grand Appel")).toEqual(["Recrue"]);
  });

  it("le même coût listé deux fois invoque deux créatures", () => {
    const s = mkState();
    s.allianceCardPool = [poolCreature("Recrue", 2)];

    const next = play(s, spell([2, 2]));

    expect(summonedNames(next, "Grand Appel")).toEqual(["Recrue", "Recrue"]);
  });

  it("fonctionne aussi à l'entrée en jeu d'une créature", () => {
    const s = mkState();
    s.allianceCardPool = [poolCreature("Recrue", 1), poolCreature("Vétéran", 4)];

    const next = play(s, creature([1, 4]));

    expect(summonedNames(next, "Grand Invocateur")).toEqual(["Recrue", "Vétéran"]);
  });

  it("restreint le pool à une RACE, hors alignement de la carte", () => {
    const s = mkState();
    s.allianceCardPool = [
      poolCreature("Loup", 2, { race: "Loups", alliance: "La Meute" }),
      poolCreature("Nain", 2, { race: "Nains", alliance: "Mercenaires" }),
    ];

    const next = play(s, spell([2, 2], { race: "Loups" }));

    expect(summonedNames(next, "Grand Appel")).toEqual(["Loup", "Loup"]);
  });

  it("restreint le pool à une ALLIANCE", () => {
    const s = mkState();
    s.allianceCardPool = [
      poolCreature("Meutard", 2, { alliance: "La Meute" }),
      poolCreature("Merco", 2, { alliance: "Mercenaires" }),
    ];

    const next = play(s, spell([2], { alliance: "La Meute" }));

    expect(summonedNames(next, "Grand Appel")).toEqual(["Meutard"]);
  });

  it("sans race ni alliance : repli sur l'alignement (comportement d'Invocation X)", () => {
    const s = mkState();
    s.allianceCardPool = [
      poolCreature("Merco", 2, { alliance: "Mercenaires" }),
      // Alliance hors du repli d'alignement (deck vide + Mercenaires) → exclue.
      poolCreature("Meutard", 2, { alliance: "La Meute" }),
    ];

    const next = play(s, spell([2]));

    expect(summonedNames(next, "Grand Appel")).toEqual(["Merco"]);
  });

  it("sans coût configuré : aucune invocation, aucune erreur", () => {
    const s = mkState();
    s.allianceCardPool = [poolCreature("Recrue", 1)];

    const next = play(s, spell([]));

    expect(summonedNames(next, "Grand Appel")).toEqual([]);
  });
});

describe("Invocations multiples — restriction par faction", () => {
  const vivier = () => [
    poolCreature("Garde du Nord", 2, { alliance: "Les Royaumes Libres", faction: "Le Royaume du Nord" }),
    poolCreature("Lancier du Nord", 3, { alliance: "Les Royaumes Libres", faction: "Le Royaume du Nord" }),
    poolCreature("Écuyer d'ailleurs", 2, { alliance: "Les Royaumes Libres", faction: "Autre faction" }),
    poolCreature("Mercenaire", 2),
    poolCreature("Mercenaire lourd", 3),
  ];

  it("action : seules les unités de la faction désignée sont invoquées, hors de l'alignement de la carte", () => {
    for (let i = 0; i < 10; i++) {
      const s = mkState();
      s.allianceCardPool = vivier();
      const next = play(s, spell([2, 3], { faction: "Le Royaume du Nord" }));
      expect(summonedNames(next, "Grand Appel")).toEqual(["Garde du Nord", "Lancier du Nord"]);
    }
  });

  it("unité : même restriction à l'entrée en jeu", () => {
    const s = mkState();
    s.allianceCardPool = vivier();
    const next = play(s, creature([2], { faction: "Le Royaume du Nord" }));
    expect(summonedNames(next, "Grand Invocateur")).toEqual(["Garde du Nord"]);
  });

  it("faction et race se cumulent ; sans candidat, rien n'est invoqué", () => {
    const s = mkState();
    s.allianceCardPool = [
      ...vivier(),
      poolCreature("Ours du Nord", 2, { alliance: "Les Royaumes Libres", faction: "Le Royaume du Nord", race: "Ours" }),
    ];
    const next = play(s, spell([2, 3], { faction: "Le Royaume du Nord", race: "Ours" }));
    expect(summonedNames(next, "Grand Appel")).toEqual(["Ours du Nord"]);
  });
});

describe("Invocations multiples — le texte dit la restriction", () => {
  const texteAction = (restrict: Record<string, string>) =>
    getSpellKeywordDesc({ id: "invocations_multiples", costs: [3, 2], ...restrict } as never);

  it("faction seule, sur une action comme sur une unité", () => {
    expect(texteAction({ faction: "Les Lames de l'Ombre" }))
      .toContain("une unité aléatoire de coût 3 et une de coût 2 (parmi la faction Les Lames de l'Ombre)");
    expect(describeKeyword("invocations_multiples", { instance: { costs: [3, 2], faction: "Les Lames de l'Ombre" } as never }))
      .toContain("(parmi la faction Les Lames de l'Ombre)");
  });

  it("race et faction : les deux sont dites, dans une seule parenthèse", () => {
    expect(texteAction({ race: "Oni", faction: "Les Lames de l'Ombre" }))
      .toContain("(parmi les Oni, parmi la faction Les Lames de l'Ombre)");
  });

  it("faction et alliance : la faction suffit ; sans restriction, rien n'est ajouté", () => {
    const avecAlliance = texteAction({ faction: "Les Lames de l'Ombre", alliance: "Empire du Milieu" });
    expect(avecAlliance).toContain("(parmi la faction Les Lames de l'Ombre)");
    expect(avecAlliance).not.toContain("alliance");
    expect(texteAction({})).not.toContain("parmi");
  });
});
