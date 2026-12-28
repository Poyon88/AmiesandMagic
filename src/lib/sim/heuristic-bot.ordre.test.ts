// ORDRE DES COUPS — un coup de préparation doit passer avant celui qu'il sert.
//
// Signalé par l'auteur en partie (2026-12-26) : l'ordinateur lançait « Ondée
// des Marcheurs Fourbus » (Entrainement 1 : +1/+1 aux unités en main) AVANT son
// pouvoir de héros, qui met un Jumeau Gobelin en main — le Jumeau (Dédoublement)
// manquait le bonus. Le pouvoir, mal classé à un coup d'avance, n'était jamais
// rejoué jusqu'au bout.
import { expect, it } from "vitest";
import { applyAction } from "@/lib/game/engine";
import { mkCard, mkInstance, mkState } from "@/lib/game/test-harness";
import type { GameAction } from "@/lib/game/types";
import { POIDS_DEFAUT, coupsHeuristiques, type Poids } from "./heuristic-bot";
import { seededRand } from "./random-bot";

const W: Poids = { ...POIDS_DEFAUT, anticipation: 2, prudence: 1, balayage: 0.7 };

it("pouvoir de héros (une unité de plus en main) avant l'Entrainement, puis l'unité renforcée", () => {
  const s = mkState();
  const F = "LegionsDechues";
  const jumeau = mkCard({ id: 2276, name: "Jumeau", alliance: F, attack: 1, health: 1, mana_cost: 1, keywords: ["dedoublement"] as never,
    capabilities: [{ uid: "cw_0", targets: [], trigger: "on_play", abilityId: "dedoublement", effectKind: "immediate" }] as never });
  const ondee = mkCard({ id: 3296, name: "Ondée", alliance: F, card_type: "spell", mana_cost: 3,
    spell_keywords: [{ id: "entrainement", amount: 1 }, { id: "cataclysme", amount: 1 }] as never,
    capabilities: [{ uid: "sk_0", params: { x: 1 }, targets: [], trigger: "spell_resolution", abilityId: "entrainement", effectKind: "immediate" },
      { uid: "sk_1", params: { x: 1 }, targets: [], trigger: "spell_resolution", abilityId: "cataclysme", effectKind: "immediate" }] as never });
  s.allianceCardPool = [jumeau, ondee];
  s.players[0].hero.heroDefinition = { id: 66, name: "Orc", race: "Orcs", powerName: "Recrutement", powerCost: 2,
    powerEffect: { mode: "composed", keywordId: "_composed", composed: { content: "tuteur", cardId: 2276, magnitude: { x: 1 } } }, powerDescription: "" } as never;
  s.players[0].hand = [mkInstance(ondee), mkInstance(mkCard({ id: 950, name: "Orc", alliance: F, attack: 3, health: 3, mana_cost: 6 }))];
  s.players[1].board = [mkInstance(mkCard({ id: 1, name: "Crieur", attack: 4, health: 3 })), mkInstance(mkCard({ id: 2, name: "Diablotin", attack: 2, health: 1 })), mkInstance(mkCard({ id: 3, name: "Colporteur", attack: 2, health: 1 }))];
  s.players[0].hero.hp = 23; s.players[1].hero.hp = 21;
  s.players[0].mana = 7; s.players[0].maxMana = 7;
  let t = s;
  const joues: string[] = [];
  for (let n = 0; n < 8; n++) {
    const a: GameAction = coupsHeuristiques(t, seededRand(1), W, 8)[0];
    if (!a || a.type === "end_turn") break;
    joues.push(a.type === "play_card" ? t.players[0].hand.find((c) => c.instanceId === a.cardInstanceId)!.card.name : a.type);
    t = applyAction(t, a);
  }
  expect(joues.slice(0, 3)).toEqual(["hero_power", "Ondée", "Jumeau"]);
  // Le Jumeau et son double arrivent en 2/2.
  const jumeaux = t.players[0].board.filter((c) => c.card.name === "Jumeau");
  expect(jumeaux.map((c) => `${c.currentAttack}/${c.currentHealth}`)).toEqual(["2/2", "2/2"]);
});

// Signalé le même jour : il posait le « Warg Nécrophage » (Instinct de meute 3 :
// +3/+3 si un allié est mort ce tour) AVANT d'envoyer son Glaneur 1/1 mourir
// dans un échange — le Warg arrivait en 3/3 au lieu de 6/6.
it("l'attaque qui coûte une unité passe avant la pose de l'Instinct de meute", () => {
  const s = mkState();
  const F = "Démons";
  const glaneur = mkInstance(mkCard({ id: 3329, name: "Glaneur", alliance: F, attack: 1, health: 1, mana_cost: 1 }));
  glaneur.hasSummoningSickness = false;
  const warg = mkInstance(mkCard({ id: 192, name: "Warg", alliance: F, attack: 3, health: 3, mana_cost: 4, effect_text: "[Instinct de meute 3]", keywords: ["instinct_de_meute"] as never,
    keyword_instances: [{ id: "instinct_de_meute", x: 3 }] as never,
    capabilities: [{ uid: "cw_0", params: { x: 3 }, targets: [], trigger: "on_play", abilityId: "instinct_de_meute", effectKind: "immediate" }] as never }));
  s.players[0].board = [glaneur];
  s.players[0].hand = [warg];
  s.players[1].board = [1, 2, 3].map((i) => mkInstance(mkCard({ id: 800 + i, name: `Démon ${i}`, attack: 1, health: 1 })));
  s.players[0].hero.hp = 30; s.players[1].hero.hp = 28;
  s.players[0].mana = 4; s.players[0].maxMana = 4;
  let t = s;
  const joues: string[] = [];
  for (let n = 0; n < 6; n++) {
    const a: GameAction = coupsHeuristiques(t, seededRand(1), W, 8)[0];
    if (!a || a.type === "end_turn") break;
    joues.push(a.type === "play_card" ? "Warg" : a.type === "attack" ? (a.targetInstanceId === "enemy_hero" ? "héros" : "échange") : a.type);
    t = applyAction(t, a);
  }
  expect(joues).toEqual(["échange", "Warg"]);
  const pose = t.players[0].board.find((c) => c.card.name === "Warg")!;
  expect(`${pose.currentAttack}/${pose.currentHealth}`).toBe("6/6");
});

// Signalé le même jour : il lançait « Lamentation des Fosses Veuves »
// (Cataclysme 4) sans attaquer d'abord le Crieur 4/5 avec son 1/1, condamné de
// toute façon par le Cataclysme — le Crieur survivait à 1 PV.
it("l'unité que le Cataclysme va tuer attaque d'abord, pour que le Cataclysme achève", () => {
  const s = mkState();
  const gobelin = mkInstance(mkCard({ id: 901, name: "Gobelin", attack: 1, health: 1, mana_cost: 1 }));
  gobelin.hasSummoningSickness = false;
  const lamentation = mkInstance(mkCard({ id: 902, name: "Lamentation", card_type: "spell", mana_cost: 6,
    spell_keywords: [{ id: "cataclysme", amount: 4 }] as never,
    capabilities: [{ uid: "sk_0", params: { x: 4 }, targets: [], trigger: "spell_resolution", abilityId: "cataclysme", effectKind: "immediate" }] as never }));
  s.players[0].board = [gobelin];
  s.players[0].hand = [lamentation];
  s.players[1].board = [mkInstance(mkCard({ id: 903, name: "Crieur", attack: 4, health: 5, mana_cost: 5 }))];
  s.players[0].hero.hp = 26; s.players[1].hero.hp = 28;
  s.players[0].mana = 6; s.players[0].maxMana = 6;
  let t = s;
  const joues: string[] = [];
  for (let n = 0; n < 6; n++) {
    const a: GameAction = coupsHeuristiques(t, seededRand(1), W, 8)[0];
    if (!a || a.type === "end_turn") break;
    joues.push(a.type === "play_card" ? "Lamentation" : a.type === "attack" ? (a.targetInstanceId === "enemy_hero" ? "héros" : "Crieur") : a.type);
    t = applyAction(t, a);
  }
  expect(joues).toEqual(["Crieur", "Lamentation"]);
  expect(t.players[1].board).toHaveLength(0);
});
