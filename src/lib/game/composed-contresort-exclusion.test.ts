// Contenus composés « contresort » et « exclusion » : X gardes armées chez le
// CONTRÔLEUR (PlayerState.contresort / .exclusion), comme une action
// Contresort X / Exclusion X — mais en ligne composée, donc avec tous les
// déclencheurs et la case « OU ».
import { describe, expect, it } from "vitest";
import { applyAction } from "./engine";
import { composedIcon, composedKeywordName, describeComposedCap } from "./composed-display";
import { mkCard, mkInstance, mkState } from "./test-harness";
import type { Capability, CardInstance, ComposedEffect, GameState, SpellKeywordInstance } from "./types";

const cap = (uid: string, trigger: Capability["trigger"], composed: ComposedEffect, alternative = false): Capability =>
  ({ uid, trigger, effectKind: "immediate", abilityId: "_composed", composed, ...(alternative ? { alternative: true } : {}) });

const action = (caps: Capability[]): CardInstance =>
  mkInstance(mkCard({ name: "Veto", card_type: "spell", attack: null, health: null, mana_cost: 1, capabilities: caps as never }));
const unite = (nom: string, caps: Capability[] = []): CardInstance =>
  mkInstance(mkCard({ name: nom, attack: 1, health: 3, mana_cost: 1, capabilities: caps as never }));
const eclair = (): CardInstance => mkInstance(mkCard({
  name: "Éclair", card_type: "spell", attack: null, health: null, mana_cost: 1,
  spell_keywords: [{ id: "impact", amount: 2 }] as SpellKeywordInstance[],
}));

function jouer(s: GameState, joueur: 0 | 1, carte: CardInstance, target?: string): GameState {
  s.currentPlayerIndex = joueur;
  s.players[joueur].hand.push(carte);
  return applyAction(s, { type: "play_card", cardInstanceId: carte.instanceId, ...(target ? { targetMap: { target_0: target } } : {}) });
}

describe("Contresort composé", () => {
  it("une action arme X contres chez son lanceur, cumulés avec ceux déjà armés", () => {
    const s = mkState();
    s.players[0].contresort = 1;
    const apres = jouer(s, 0, action([cap("cx_0", "spell_resolution", { content: "contresort", magnitude: { x: 2 } })]));
    expect(apres.players[0].contresort).toBe(3);
  });

  it("une unité l'arme à son entrée, chez le joueur : l'action adverse suivante est annulée", () => {
    let s = jouer(mkState(), 0, unite("Censeur", [cap("cx_0", "on_play", { content: "contresort", magnitude: { x: 1 } })]));
    expect(s.players[0].contresort).toBe(1);
    expect(s.players[0].board.find((c) => c.card.name === "Censeur")!.contresortActive ?? false).toBe(false);
    const pv = s.players[0].hero.hp;
    s = jouer(s, 1, eclair(), "enemy_hero");
    expect(s.players[0].hero.hp).toBe(pv);
    expect(s.players[0].contresort).toBe(0);
    s = jouer(s, 1, eclair(), "enemy_hero");
    expect(s.players[0].hero.hp).toBe(pv - 2);
  });

  it("s'affiche sous le nom et l'icône de Contresort", () => {
    const c = cap("cx_0", "spell_resolution", { content: "contresort", magnitude: { x: 2 } });
    expect(composedIcon(c).keyword).toBe("contresort");
    expect(composedKeywordName(c)).toContain("Contresort");
    expect(describeComposedCap(c).toLowerCase()).toContain("annule les 2 prochaines actions jouées par l'adversaire");
    const un = cap("cx_0", "spell_resolution", { content: "contresort", magnitude: { x: 1 } });
    expect(describeComposedCap(un).toLowerCase()).toContain("annule la prochaine action jouée par l'adversaire");
  });
});

describe("Exclusion composée", () => {
  it("arme X exclusions : la prochaine unité jouée par l'adversaire part au cimetière", () => {
    let s = jouer(mkState(), 0, action([cap("cx_0", "spell_resolution", { content: "exclusion", magnitude: { x: 1 } })]));
    expect(s.players[0].exclusion).toBe(1);
    s = jouer(s, 1, unite("Recrue"));
    expect(s.players[1].board.map((c) => c.card.name)).not.toContain("Recrue");
    expect(s.players[1].graveyard.map((c) => c.card.name)).toContain("Recrue");
    expect(s.players[0].exclusion).toBe(0);
    s = jouer(s, 1, unite("Seconde"));
    expect(s.players[1].board.map((c) => c.card.name)).toContain("Seconde");
  });

  it("s'affiche sous le nom et l'icône d'Exclusion", () => {
    const c = cap("cx_0", "on_play", { content: "exclusion", magnitude: { x: 1 } });
    expect(composedIcon(c).keyword).toBe("exclusion");
    expect(composedKeywordName(c)).toContain("Exclusion");
    expect(describeComposedCap(c).toLowerCase()).toContain("annule la prochaine unité jouée par l'adversaire");
  });
});

describe("choix « OU » en FIN DE TOUR", () => {
  const juge = () => unite("Juge", [
    cap("cx_0", "on_end_of_turn", { content: "contresort", magnitude: { x: 1 } }, true),
    cap("cx_1", "on_end_of_turn", { content: "exclusion", magnitude: { x: 1 } }, true),
  ]);
  const enJeu = () => {
    const s = mkState();
    const j = juge();
    j.hasSummoningSickness = false;
    s.players[0].board.push(j);
    return s;
  };

  it("la question est posée avant la bascule du tour : aucune branche n'est résolue d'office", () => {
    const suspendu = applyAction(enJeu(), { type: "end_turn" });
    expect(suspendu.pendingTriggers).toHaveLength(1);
    expect(suspendu.pendingTriggers![0].alternativeOptions).toHaveLength(2);
    expect(suspendu.players[0].contresort ?? 0).toBe(0);
    expect(suspendu.players[0].exclusion ?? 0).toBe(0);
    expect(suspendu.currentPlayerIndex).toBe(0);
  });

  it("une seule garde est armée, celle choisie, puis le tour passe", () => {
    const suspendu = applyAction(enJeu(), { type: "end_turn" });
    const apres = applyAction(suspendu, { type: "resolve_pending_trigger", triggerId: suspendu.pendingTriggers![0].id, alternativeCapUid: "cx_0" });
    expect(apres.players[0].contresort).toBe(1);
    expect(apres.players[0].exclusion ?? 0).toBe(0);
    expect(apres.pendingTriggers ?? []).toEqual([]);
    expect(apres.currentPlayerIndex).toBe(1);
  });

  it("sans réponse (chrono) : une seule branche, tirée au sort", () => {
    const apres = applyAction(applyAction(enJeu(), { type: "end_turn" }), { type: "auto_resolve_pending_triggers" });
    expect((apres.players[0].contresort ?? 0) + (apres.players[0].exclusion ?? 0)).toBe(1);
    expect(apres.currentPlayerIndex).toBe(1);
  });
});

describe("choix « OU » entre Contresort et Exclusion", () => {
  const veto = () => action([
    cap("cx_0", "spell_resolution", { content: "contresort", magnitude: { x: 1 } }, true),
    cap("cx_1", "spell_resolution", { content: "exclusion", magnitude: { x: 1 } }, true),
  ]);

  it("la question est posée, et seule la branche choisie arme sa garde", () => {
    const suspendu = jouer(mkState(), 0, veto());
    expect(suspendu.pendingTriggers).toHaveLength(1);
    expect(suspendu.pendingTriggers![0].alternativeOptions).toHaveLength(2);
    expect(suspendu.players[0].contresort ?? 0).toBe(0);
    expect(suspendu.players[0].exclusion ?? 0).toBe(0);

    const apres = applyAction(suspendu, { type: "resolve_pending_trigger", triggerId: suspendu.pendingTriggers![0].id, alternativeCapUid: "cx_1" });
    expect(apres.pendingTriggers ?? []).toEqual([]);
    expect(apres.players[0].exclusion).toBe(1);
    expect(apres.players[0].contresort ?? 0).toBe(0);
  });
});
