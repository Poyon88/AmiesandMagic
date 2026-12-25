// LUNE / SOLEIL et le PLAFOND DE COÛT d'une cible — le ciblage doit proposer ce
// que la résolution accepte.
//
// Signalé en partie (2026-12-25) : « Fuseur des Nœuds Pressés » (Lune 1,
// Dévoration 2), joué en deuxième carte du tour. La Lune porte sa Dévoration à
// 3, et la résolution dévorait bien jusqu'au coût 3 (elle lit la carte gravée à
// la pose) — mais le ciblage, ouvert quand la carte est encore en main, ne
// proposait que les coûts ≤ 2, et le bandeau annonçait « coût ≤ 2 ».
import { describe, expect, it } from "vitest";
import { applyAction, getCreatureTargets } from "./engine";
import { effetsDuChoixEnCours, type EtatDuChoix } from "./choix-en-cours";
import { mkCard, mkInstance, mkState } from "./test-harness";
import type { GameState, Keyword, KeywordInstance } from "./types";

function porteuse(kw: string, x: number, lune = 1) {
  return mkInstance(mkCard({
    name: "Fuseur", attack: 2, health: 2, mana_cost: 5,
    keywords: [kw, "lune"] as never,
    keyword_instances: [{ id: kw as Keyword, x } as KeywordInstance, { id: "lune", x: lune } as KeywordInstance],
  }));
}

function table(dejaJoue: number) {
  const s = mkState();
  const cout2 = mkInstance(mkCard({ name: "Coût 2", mana_cost: 2, attack: 1, health: 1 }));
  const cout3 = mkInstance(mkCard({ name: "Coût 3", mana_cost: 3, attack: 3, health: 5 }));
  const cout4 = mkInstance(mkCard({ name: "Coût 4", mana_cost: 4, attack: 4, health: 4 }));
  s.players[1].board = [cout2, cout3, cout4];
  s.players[0].cardsPlayedThisTurn = dejaJoue;
  return { s, cout2, cout3, cout4 };
}

const bandeau = (s: GameState, id: string) => effetsDuChoixEnCours({
  gameState: s, targetingMode: "creature", selectedCardInstanceId: id, spellTargetSlots: [], currentTargetSlotIndex: 0,
} as unknown as EtatDuChoix)[0];

describe("Dévoration 2 sous Lune 1", () => {
  it("en DEUXIÈME carte du tour : propose le coût 3, pas le coût 4 — et le dévore", () => {
    const { s, cout2, cout3, cout4 } = table(1);
    const f = porteuse("devoration", 2);
    s.players[0].hand = [f];

    const cibles = getCreatureTargets(s, f.card);
    expect(cibles).toContain(cout2.instanceId);
    expect(cibles).toContain(cout3.instanceId);
    expect(cibles).not.toContain(cout4.instanceId);

    const apres = applyAction(s, { type: "play_card", cardInstanceId: f.instanceId, targetInstanceId: cout3.instanceId });
    expect(apres.players[1].board.map((c) => c.card.name)).toEqual(["Coût 2", "Coût 4"]);
    const posee = apres.players[0].board[0];
    expect([posee.currentAttack, posee.currentHealth]).toEqual([2 + 3, 2 + 5]);
  });

  it("en PREMIÈRE carte du tour : la Lune dort, le plafond reste 2", () => {
    const { s, cout3 } = table(0);
    const f = porteuse("devoration", 2);
    s.players[0].hand = [f];
    expect(getCreatureTargets(s, f.card)).not.toContain(cout3.instanceId);
  });

  it("le bandeau du choix annonce le plafond réel", () => {
    const { s } = table(1);
    const f = porteuse("devoration", 2);
    s.players[0].hand = [f];
    expect(bandeau(s, f.instanceId).phrase).toContain("≤ 3");
    s.players[0].cardsPlayedThisTurn = 0;
    expect(bandeau(s, f.instanceId).phrase).toContain("≤ 2");
  });
});

describe("les autres plafonds de coût suivent la même règle", () => {
  it.each(["corruption", "malediction", "retour_differe", "execution"])("%s 2 sous Lune 1 propose le coût 3", (kw) => {
    const { s, cout3, cout4 } = table(1);
    const f = porteuse(kw, 2);
    s.players[0].hand = [f];
    const cibles = getCreatureTargets(s, f.card);
    expect(cibles).toContain(cout3.instanceId);
    expect(cibles).not.toContain(cout4.instanceId);
  });
});
