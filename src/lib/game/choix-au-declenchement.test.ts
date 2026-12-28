// Choix au DÉCLENCHEMENT, quel que soit le tour.
//
// Signalé avec l'Acheteur des Étals Dorés (Sélection Royale 2 « à l'attaque ») :
// la carte arrivait directement en main, sans modale. Le moteur n'offrait un
// choix qu'au joueur ACTIF et jamais en mode attaque ou pioche ; partout
// ailleurs il tirait au hasard.
//
// Règle désormais : le PROPRIÉTAIRE de l'effet choisit.
//   - choix sans incidence sur l'action en cours (Sélection, cibles d'un râle
//     d'agonie, d'une Blessure…) → posé à la FIN de l'action, chez son
//     propriétaire, même au tour adverse ;
//   - cible d'un mot-clé ciblé « à l'attaque » → elle doit frapper AVANT les
//     dégâts : pré-désignée en déclarant l'attaque (AttackAction.targetMap) ;
//   - fenêtre expirée → tirage au hasard (rng semée), limité aux choix du
//     joueur en tête de file.
import { describe, expect, it } from "vitest";
import { applyAction, getOnAttackChoiceSlots, initRNG } from "./engine";
import { mkCard, mkInstance, mkState } from "./test-harness";
import type { Capability, Card, GameAction, Keyword } from "./types";

const atk = (attackerInstanceId: string, targetInstanceId: string, targetMap?: Record<string, string>): GameAction =>
  ({ type: "attack", attackerInstanceId, targetInstanceId, ...(targetMap ? { targetMap } : {}) } as GameAction);

function creature(name: string, attack: number, health: number, extra: Partial<Card> = {}): Card {
  return mkCard({ name, attack, health, mana_cost: 0, ...extra });
}

const commune = (id: number) =>
  mkCard({ id, name: `Commune-${id}`, alliance: "Mercenaires", rarity: "Commune", card_type: "creature", attack: 1, health: 1 });

describe("Sélection à l'attaque (cas de l'Acheteur des Étals Dorés)", () => {
  function scene() {
    const s = mkState();
    s.allianceCardPool = [commune(911), commune(912)];
    const acheteur = mkInstance(creature("Acheteur", 4, 2, {
      alliance: undefined,
      keywords: ["selection"] as unknown as Card["keywords"],
      keyword_instances: [{ id: "selection" as Keyword, mode: "attack", x: 0 }],
    }));
    acheteur.hasSummoningSickness = false;
    s.players[0].board.push(acheteur);
    return { s, acheteur };
  }

  it("la modale s'ouvre À L'ATTAQUE, le combat attend le choix puis la reprise", () => {
    const { s, acheteur } = scene();
    const pv = s.players[1].hero.hp;

    const next = applyAction(s, atk(acheteur.instanceId, "enemy_hero"));
    expect(next.players[1].hero.hp, "pas encore de dégâts").toBe(pv);
    expect(next.attaqueSuspendue).toEqual({ attackerInstanceId: acheteur.instanceId, targetInstanceId: "enemy_hero" });
    const t = (next.pendingTriggers ?? []).find(p => p.selectionType);
    expect(t?.controllerId).toBe(next.players[0].id);
    expect(next.players[0].hand, "aucune carte tirée d'office").toHaveLength(0);

    // Reprise refusée tant que le choix attend.
    expect(applyAction(next, { ...atk(acheteur.instanceId, "enemy_hero"), reprise: true } as GameAction)).toBe(next);

    const choisie = t!.selectionOptionIds![t!.selectionOptionIds!.length - 1];
    const choisi = applyAction(next, { type: "resolve_pending_trigger", triggerId: t!.id, selectionCardId: choisie });
    expect(choisi.players[0].hand.map(c => c.card.id)).toEqual([choisie]);
    expect(choisi.players[1].hero.hp).toBe(pv);

    const fin = applyAction(choisi, { ...atk(acheteur.instanceId, "enemy_hero"), reprise: true } as GameAction);
    expect(fin.players[1].hero.hp, "le combat a lieu à la reprise").toBe(pv - 4);
    expect(fin.attaqueSuspendue).toBeUndefined();
    expect(fin.pendingTriggers ?? [], "la Sélection ne se redéclenche pas").toHaveLength(0);
    const attaquant = fin.players[0].board.find(c => c.instanceId === acheteur.instanceId)!;
    expect(attaquant.attacksRemaining).toBe(0);
    // Une seconde reprise est sans effet.
    expect(applyAction(fin, { ...atk(acheteur.instanceId, "enemy_hero"), reprise: true } as GameAction)).toBe(fin);
  });

  it("aucune autre attaque pendant la suspension", () => {
    const { s, acheteur } = scene();
    const autre = mkInstance(creature("Autre", 2, 2));
    autre.hasSummoningSickness = false;
    s.players[0].board.push(autre);
    const next = applyAction(s, atk(acheteur.instanceId, "enemy_hero"));
    const t = next.pendingTriggers![0];
    const choisi = applyAction(next, { type: "resolve_pending_trigger", triggerId: t.id, selectionCardId: t.selectionOptionIds![0] });
    expect(applyAction(choisi, atk(autre.instanceId, "enemy_hero"))).toBe(choisi);
  });

  it("fin de tour sans reprise (client parti) : le combat se joue d'abord", () => {
    const { s, acheteur } = scene();
    s.players[0].deck = [mkInstance(mkCard({ name: "D" }))];
    s.players[1].deck = [mkInstance(mkCard({ name: "E" }))];
    const pv = s.players[1].hero.hp;
    const next = applyAction(s, atk(acheteur.instanceId, "enemy_hero"));
    const t = next.pendingTriggers![0];
    const choisi = applyAction(next, { type: "resolve_pending_trigger", triggerId: t.id, selectionCardId: t.selectionOptionIds![0] });
    const fin = applyAction(choisi, { type: "end_turn" });
    expect(fin.players[1].hero.hp).toBe(pv - 4);
    expect(fin.attaqueSuspendue).toBeUndefined();
    expect(fin.currentPlayerIndex).toBe(1);
  });
});

describe("mot-clé ciblé à l'attaque — cible pré-désignée", () => {
  function scene() {
    const s = mkState();
    const sorcier = mkInstance(creature("Sorcier", 2, 5, {
      keywords: ["affaiblissement"] as unknown as Card["keywords"],
      keyword_instances: [{ id: "affaiblissement" as Keyword, mode: "attack", x: 2, y: 0 }],
    }));
    sorcier.hasSummoningSickness = false;
    const garde = mkInstance(creature("Garde", 3, 9));
    const autre = mkInstance(creature("Autre", 3, 9));
    s.players[0].board.push(sorcier);
    s.players[1].board.push(garde, autre);
    return { s, sorcier, garde, autre };
  }

  it("expose un slot `kw_0` avec les ennemis comme cibles", () => {
    const { s, sorcier, garde, autre } = scene();
    const slots = getOnAttackChoiceSlots(s, sorcier);
    expect(slots).toEqual([{ key: "kw_0", targets: [garde.instanceId, autre.instanceId], kw: "affaiblissement" }]);
  });

  it("la cible désignée est affaiblie AVANT les dégâts du combat", () => {
    const { s, sorcier, garde } = scene();
    const next = applyAction(s, atk(sorcier.instanceId, garde.instanceId, { kw_0: garde.instanceId }));
    // Garde -2 ATK avant la riposte : le Sorcier ne prend qu'1 dégât (5 → 4).
    expect(next.players[0].board.find(c => c.instanceId === sorcier.instanceId)!.currentHealth).toBe(4);
    expect(next.players[1].board.find(c => c.instanceId === garde.instanceId)!.currentAttack).toBe(1);
    expect(next.pendingTriggers ?? []).toHaveLength(0);
  });

  it("sans désignation (ancien client), tirage au hasard parmi les ennemis", () => {
    const { s, sorcier, garde, autre } = scene();
    initRNG(7);
    const next = applyAction(s, atk(sorcier.instanceId, garde.instanceId));
    const atks = [garde, autre].map(g => next.players[1].board.find(c => c.instanceId === g.instanceId)!.currentAttack);
    expect(atks.filter(a => a === 1)).toHaveLength(1);
    expect(next.pendingTriggers ?? []).toHaveLength(0);
  });
});

describe("effet composé « au choix » à la mort, au tour adverse", () => {
  const capMort: Capability = {
    uid: "m0", trigger: "on_death", effectKind: "immediate", abilityId: "_composed", targets: [],
    composed: { content: "deal_damage", magnitude: { x: 2 }, target: { entity: "unit", count: 1, side: "enemy", location: "board", designation: "choice" } },
  };

  it("pose la question au propriétaire de la victime, qui choisit sa cible", () => {
    const s = mkState();
    const brute = mkInstance(creature("Brute", 5, 9));
    brute.hasSummoningSickness = false;
    const ciblePreferee = mkInstance(creature("Préférée", 1, 9));
    s.players[0].board.push(mkInstance(creature("Première", 1, 9)), ciblePreferee, brute);
    const martyr = mkInstance(creature("Martyr", 1, 1, { capabilities: [capMort] }));
    s.players[1].board.push(martyr);

    const next = applyAction(s, atk(brute.instanceId, martyr.instanceId));
    const t = (next.pendingTriggers ?? []).find(p => p.frameId);
    expect(t?.controllerId, "le propriétaire du Martyr choisit").toBe(next.players[1].id);
    // Avant le correctif : repli déterministe sur la PREMIÈRE unité ennemie.
    expect(next.players[0].board.every(c => c.currentHealth === 9 || c.instanceId === brute.instanceId)).toBe(true);

    const fin = applyAction(next, { type: "resolve_pending_trigger", triggerId: t!.id, targetInstanceId: ciblePreferee.instanceId });
    expect(fin.players[0].board.find(c => c.instanceId === ciblePreferee.instanceId)!.currentHealth).toBe(7);
    expect(fin.players[0].board.find(c => c.card.name === "Première")!.currentHealth).toBe(9);
    expect(fin.effectStack ?? []).toEqual([]);
  });
});

describe("repli à l'expiration — un joueur à la fois", () => {
  function deuxChoix() {
    // File mixte fabriquée à la main : un choix de P1 (tour adverse) en tête,
    // puis un choix de P0.
    const s = mkState();
    s.allianceCardPool = [commune(921), commune(922)];
    s.pendingTriggers = [
      { id: "a#selection", controllerId: s.players[1].id, sourceInstanceId: null, selectionType: "selection", selectionOptionIds: [921] },
      { id: "b#selection", controllerId: s.players[0].id, sourceInstanceId: null, selectionType: "selection", selectionOptionIds: [922] },
    ];
    return s;
  }

  it("ne tranche que les choix du joueur en tête de file", () => {
    const s = deuxChoix();
    const next = applyAction(s, { type: "auto_resolve_pending_triggers", headTriggerId: "a#selection" });
    expect(next.players[1].hand.map(c => c.card.id)).toEqual([921]);
    expect(next.pendingTriggers?.map(t => t.id), "P0 garde sa propre fenêtre").toEqual(["b#selection"]);
  });

  it("est sans effet si la tête a changé (repli déjà appliqué par l'autre client)", () => {
    const s = deuxChoix();
    const une = applyAction(s, { type: "auto_resolve_pending_triggers", headTriggerId: "a#selection" });
    const deux = applyAction(une, { type: "auto_resolve_pending_triggers", headTriggerId: "a#selection" });
    expect(deux).toBe(une);
  });
});

describe("la fenêtre de choix suspend le chrono de tour", () => {
  it("le temps passé à choisir est rendu au tour quand la fenêtre se ferme", () => {
    const s = mkState();
    s.allianceCardPool = [commune(931)];
    // Choix de P1 pendant le tour de P0, ouvert depuis 10 s.
    s.pendingTriggers = [{ id: "x#selection", controllerId: s.players[1].id, sourceInstanceId: null, selectionType: "selection", selectionOptionIds: [931] }];
    s.turnStartedAt = 1_000_000;
    s.choiceStartedAt = Date.now() - 10_000;

    const fin = applyAction(s, { type: "resolve_pending_trigger", triggerId: "x#selection", selectionCardId: 931 });

    expect(fin.choiceStartedAt).toBeUndefined();
    expect(fin.turnStartedAt - s.turnStartedAt).toBeGreaterThanOrEqual(10_000);
    expect(fin.turnStartedAt - s.turnStartedAt).toBeLessThan(11_000);
  });

  it("pas de décalage quand le tour a basculé pendant l'action (chrono neuf)", () => {
    const s = mkState();
    s.players[0].deck = [mkInstance(mkCard({ name: "D" }))];
    s.players[1].deck = [mkInstance(mkCard({ name: "E" }))];
    const sorcier = mkInstance(creature("Sorcier", 2, 3, {
      keywords: ["impact"] as unknown as Card["keywords"],
      keyword_instances: [{ id: "impact" as Keyword, mode: "end_of_turn", x: 1 }],
    }));
    s.players[0].board.push(sorcier);
    const pause = applyAction(s, { type: "end_turn" });
    const t = pause.pendingTriggers![0];
    const avant = Date.now();
    const fin = applyAction({ ...pause, choiceStartedAt: avant - 60_000 }, { type: "resolve_pending_trigger", triggerId: t.id, targetInstanceId: "enemy_hero" });
    expect(fin.currentPlayerIndex).toBe(1);
    // startTurn a posé une ancre neuve : on ne lui ajoute pas la minute de choix.
    expect(fin.turnStartedAt).toBeLessThanOrEqual(Date.now());
    expect(fin.turnStartedAt).toBeGreaterThanOrEqual(avant);
  });
});
