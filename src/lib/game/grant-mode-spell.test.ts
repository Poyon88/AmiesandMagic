// DON PORTÉ PAR UNE ACTION, avec déclencheur choisi : « confère Savant, qui se
// déclenchera à la fin du tour ». Sans déclencheur, une capacité « à l'arrivée
// en jeu » conférée à une unité déjà posée ne se déclenchait jamais.
import { describe, expect, it } from "vitest";
import { applyAction } from "./engine";
import { getCapabilities } from "./capability-adapter";
import { mkCard, mkInstance, mkState } from "./test-harness";
import type { CardInstance, GameState, KeywordMode } from "./types";

function action(grantMode?: KeywordMode, kw = "savant"): CardInstance {
  return mkInstance(mkCard({
    name: "Présent", card_type: "spell", attack: null, health: null, mana_cost: 0,
    keywords: [kw] as never,
    keyword_instances: (grantMode ? [{ id: kw, grantMode }] : []) as never,
  }));
}

function jouer(sort: CardInstance): { s: GameState; cible: CardInstance } {
  const s = mkState();
  const cible = mkInstance(mkCard({ name: "Élève", attack: 1, health: 1 }));
  s.players[0].board = [cible];
  // Deux actions déjà au cimetière ; le sort joué fera la troisième.
  s.players[0].graveyard = [1, 2].map((n) => mkInstance(mkCard({ name: `Vieux sort ${n}`, card_type: "spell", attack: null, health: null })));
  s.players[0].hand = [sort];
  return { s: applyAction(s, { type: "play_card", cardInstanceId: sort.instanceId, targetInstanceId: cible.instanceId }), cible };
}

const eleve = (s: GameState) => s.players[0].board.find((c) => c.card.name === "Élève")!;
const stats = (c: CardInstance) => [c.currentAttack, c.currentHealth];

describe("don d'une action avec déclencheur", () => {
  it("l'adaptateur transporte le déclencheur choisi", () => {
    const cap = getCapabilities(action("end_of_turn").card).find((c) => c.effectKind === "grant");
    expect(cap).toMatchObject({ abilityId: "savant", grantTrigger: "on_end_of_turn" });
    expect(getCapabilities(action().card).find((c) => c.effectKind === "grant")?.grantTrigger).toBeUndefined();
  });

  it("une passive conférée ne reçoit pas de déclencheur, même si on en a saisi un", () => {
    const cap = getCapabilities(action("end_of_turn", "taunt").card).find((c) => c.effectKind === "grant");
    expect(cap?.grantTrigger).toBeUndefined();
  });

  it("Savant conféré « fin du tour » : rien à la pose, +1/+1 par action au cimetière à la fin du tour", () => {
    const { s } = jouer(action("end_of_turn"));
    expect(eleve(s).card.keyword_instances).toContainEqual(expect.objectContaining({ id: "savant", mode: "end_of_turn" }));
    expect(stats(eleve(s))).toEqual([1, 1]);
    const fin = applyAction(s, { type: "end_turn" });
    expect(stats(eleve(fin))).toEqual([4, 4]);
  });

  it("sans déclencheur : comportement d'avant, le mot-clé est posé et rien ne part à la fin du tour", () => {
    const { s } = jouer(action());
    expect(eleve(s).card.keywords).toContain("savant");
    const fin = applyAction(s, { type: "end_turn" });
    expect(stats(eleve(fin))).toEqual([1, 1]);
  });

  it("Renforcement +X/+Y conféré : le Y saisi arrive chez la receveuse avec le X", () => {
    const sort = mkInstance(mkCard({
      name: "Rage", card_type: "spell", attack: null, health: null, mana_cost: 0,
      keywords: ["renforcement"] as never,
      keyword_instances: [{ id: "renforcement", x: 3, y: 2, grantMode: "wound" }] as never,
    }));
    const { s } = jouer(sort);
    expect(eleve(s).card.keyword_instances).toContainEqual(expect.objectContaining({ id: "renforcement", mode: "wound", x: 3, y: 2 }));
  });

  // Rage Gobeline : l'action APPLIQUE Renforcement +2/+2 et CONFÈRE
  // « Renforcement +3/+0, à la blessure ». Le don était avalé par la règle qui
  // masque les doublons hérités (même capacité des deux côtés de la carte).
  describe("même capacité appliquée ET conférée", () => {
    const rage = (capsStockees: boolean) => mkInstance(mkCard({
      name: "Rage", card_type: "spell", attack: null, health: null, mana_cost: 0,
      keywords: ["renforcement"] as never,
      spell_keywords: [{ id: "renforcement", attack: 2, health: 2 }] as never,
      keyword_instances: [{ id: "renforcement", x: 3, y: 0, grantMode: "wound" }] as never,
      // Telle qu'enregistrée avant le correctif : la seule forme action.
      ...(capsStockees ? { capabilities: [{ uid: "sk_0", params: { attack: 2, health: 2 },
        targets: [{ type: "friendly_creature", label: "Renforcement +X/+Y" }],
        trigger: "spell_resolution", abilityId: "renforcement", effectKind: "immediate" }] as never } : {}),
    }));
    for (const stockees of [false, true]) {
      it(`+2/+2 tout de suite, et la capacité à la blessure est conférée (capacités ${stockees ? "enregistrées" : "dérivées"})`, () => {
        const { s } = jouer(rage(stockees));
        expect(stats(eleve(s))).toEqual([3, 3]);
        expect(eleve(s).card.keyword_instances).toContainEqual(expect.objectContaining({ id: "renforcement", mode: "wound", x: 3, y: 0 }));
        expect(getCapabilities(rage(stockees).card).filter((c) => c.abilityId === "renforcement").map((c) => c.effectKind).sort())
          .toEqual(["grant", "immediate"]);
      });
    }
    it("sans déclencheur choisi, le doublon hérité reste masqué", () => {
      const carte = mkCard({ card_type: "spell", attack: null, health: null,
        keywords: ["renforcement"] as never, spell_keywords: [{ id: "renforcement", attack: 2, health: 2 }] as never });
      expect(getCapabilities(carte).filter((c) => c.effectKind === "grant")).toEqual([]);
    });
  });
});
