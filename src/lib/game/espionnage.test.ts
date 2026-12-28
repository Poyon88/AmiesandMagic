// ESPIONNAGE (2026-12-20) : révèle toute la main adverse au déclenchement.
// Instantané (les pioches suivantes restent cachées) ; une carte révélée le
// reste tant qu'elle est en main, et redevient cachée si elle en sort.
import { describe, expect, it } from "vitest";
import { applyAction, initRNG } from "./engine";
import { getCapabilityTriggers } from "./abilities";
import { CURATED_KEYWORD_MODES } from "../card-engine/constants";
import { mkCard, mkInstance, mkState } from "./test-harness";
import type { CardInstance, GameState, KeywordInstance, SpellKeywordInstance } from "./types";

const carte = (name: string) => mkInstance(mkCard({ name, mana_cost: 1, attack: 1, health: 1 }));

function espion(mode?: KeywordInstance["mode"], name = "Espion") {
  return mkInstance(mkCard({
    name, mana_cost: 2, attack: 1, health: 1,
    keywords: ["espionnage"] as never,
    keyword_instances: [{ id: "espionnage", ...(mode ? { mode } : {}) }] as never,
  }));
}

function sortEspion() {
  return mkInstance(mkCard({
    name: "Longue-vue", card_type: "spell", mana_cost: 1, attack: null, health: null,
    spell_keywords: [{ id: "espionnage" }] as SpellKeywordInstance[],
  }));
}

/** P2 a deux cartes en main ; P1 lance l'action Espionnage. */
function mainEspionnee(): { st: GameState; a: CardInstance; b: CardInstance } {
  const s = mkState();
  const a = carte("A"), b = carte("B");
  s.players[1].hand.push(a, b);
  const sort = sortEspion();
  s.players[0].hand.push(sort);
  initRNG(1);
  const st = applyAction(s, { type: "play_card", cardInstanceId: sort.instanceId });
  return { st, a, b };
}

const revelees = (st: GameState, i: number) => st.players[i].hand.filter(c => c.revelee).map(c => c.card.name);

describe("Espionnage — déclaration", () => {
  it("existe en créature et en action, sur tous les déclencheurs", () => {
    expect(getCapabilityTriggers("spell", "espionnage")).toEqual(["spell_resolution"]);
    const t = getCapabilityTriggers("creature", "espionnage");
    for (const m of ["on_play", "on_death", "on_activation", "on_return", "on_end_of_turn", "on_start_of_turn", "on_attack", "on_draw"]) {
      expect(t, m).toContain(m);
    }
    expect(CURATED_KEYWORD_MODES["Espionnage"]?.size).toBeGreaterThanOrEqual(7);
  });
});

describe("Espionnage — résolution", () => {
  it("l'action révèle toute la main adverse, pas la sienne", () => {
    const { st } = mainEspionnee();
    expect(revelees(st, 1)).toEqual(["A", "B"]);
    expect(st.players[0].hand.some(c => c.revelee)).toBe(false);
  });

  it("une unité l'applique à son entrée en jeu", () => {
    const s = mkState();
    s.players[1].hand.push(carte("A"));
    const e = espion();
    s.players[0].hand.push(e);
    const st = applyAction(s, { type: "play_card", cardInstanceId: e.instanceId });
    expect(revelees(st, 1)).toEqual(["A"]);
  });

  it("à la mort : le contrôleur de l'unité morte espionne son adversaire", () => {
    const s = mkState();
    s.players[0].hand.push(carte("A"));
    s.players[1].board.push(espion("death"));
    const tueur = mkInstance(mkCard({ name: "Tueur", attack: 5, health: 5 }));
    s.players[0].board.push(tueur);
    const st = applyAction(s, { type: "attack", attackerInstanceId: tueur.instanceId, targetInstanceId: s.players[1].board[0].instanceId });
    // P2 (propriétaire de l'espion) voit la main de P1.
    expect(revelees(st, 0)).toEqual(["A"]);
    expect(st.players[1].board).toHaveLength(0);
  });

  it("en fin de tour", () => {
    const s = mkState();
    s.players[1].hand.push(carte("A"));
    s.players[0].board.push(espion("end_of_turn"));
    const st = applyAction(s, { type: "end_turn" });
    expect(st.players[1].hand.find(c => c.card.name === "A")?.revelee).toBe(true);
  });

  it("à la pioche : celui qui pioche l'espion voit la main de l'autre", () => {
    const s = mkState();
    s.players[0].hand.push(carte("A"));
    s.players[1].deck.push(espion("draw", "Espion pioché"));
    const st = applyAction(s, { type: "end_turn" });
    expect(st.players[1].hand.map(c => c.card.name)).toContain("Espion pioché");
    expect(revelees(st, 0)).toEqual(["A"]);
  });
});

describe("Espionnage — durée", () => {
  it("les cartes révélées le restent d'une action à l'autre", () => {
    const { st } = mainEspionnee();
    const s2 = applyAction(st, { type: "end_turn" });
    expect(s2.players[1].hand.filter(c => ["A", "B"].includes(c.card.name)).every(c => c.revelee)).toBe(true);
  });

  it("une carte piochée après l'espionnage reste cachée", () => {
    const { st } = mainEspionnee();
    st.players[1].deck.push(carte("C"));
    const s2 = applyAction(st, { type: "end_turn" });
    const c = s2.players[1].hand.find(x => x.card.name === "C");
    expect(c).toBeDefined();
    expect(c?.revelee).toBeUndefined();
  });

  it("une carte qui quitte la main perd la révélation, et revient cachée", () => {
    const { st } = mainEspionnee();
    // P1 fait défausser une carte de P2 (Pillage 1).
    const pillage = mkInstance(mkCard({
      name: "Rafle", card_type: "spell", mana_cost: 1, attack: null, health: null,
      spell_keywords: [{ id: "pillage", amount: 1 }] as SpellKeywordInstance[],
    }));
    st.players[0].hand.push(pillage);
    const s2 = applyAction(st, { type: "play_card", cardInstanceId: pillage.instanceId });
    expect(s2.players[1].graveyard).toHaveLength(1);
    expect(s2.players[1].graveyard[0].revelee).toBeUndefined();
    expect(s2.players[1].hand[0].revelee).toBe(true);
    // La même instance qui repasserait en main n'a plus de marque.
    const defaussee = s2.players[1].graveyard[0];
    s2.players[1].hand.push(defaussee);
    expect(revelees(s2, 1)).toHaveLength(1);
  });

  it("une unité jouée depuis une main révélée n'est plus marquée en jeu", () => {
    const { st } = mainEspionnee();
    const s2 = applyAction(st, { type: "end_turn" });
    const a = s2.players[1].hand.find(c => c.card.name === "A")!;
    const s3 = applyAction(s2, { type: "play_card", cardInstanceId: a.instanceId });
    expect(s3.players[1].board.find(c => c.card.name === "A")?.revelee).toBeUndefined();
  });
});

describe("Espionnage — générateur", () => {
  it("une action générée n'a jamais Espionnage pour seul effet", async () => {
    const { planBatch, seededRng } = await import("../card-engine/brief-generator");
    const { sanitizeBrief } = await import("../card-engine/brief");
    let vues = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const brief = sanitizeBrief({
        count: 80, alliance: "Mercenaires", races: [], types: { "Action": 1 },
        rarities: { Commune: 1 }, abilities: ["espionnage"], triggers: [], additionalCosts: [],
        gender: { M: 50, F: 50, O: 0 },
      }).brief;
      for (const c of planBatch(brief, seededRng(seed)).cards) {
        if (!c.abilities.includes("espionnage")) continue;
        vues++;
        expect(c.abilities.length, c.abilities.join(",")).toBeGreaterThan(1);
      }
    }
    expect(vues).toBeGreaterThan(0);
  });
});
