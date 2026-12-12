// COÛTS ADDITIONNELS du pouvoir de héros : payés en plus du mana à chaque
// activation, mêmes six membres que ceux des cartes (PV, défausse, sacrifice,
// exil, repli, retraite). Tout ou rien : une désignation qui ne correspond pas
// refuse l'activation.
import { describe, expect, it } from "vitest";
import { applyAction, canUseHeroPower, initRNG } from "./engine";
import { coutsDuPouvoir, coutsPouvoirStockes, pouvoirACoutADesigner } from "./hero-power";
import { decrireCoutsPouvoir } from "./hero-power-text";
import { candidateActions, seededRand } from "@/lib/sim/random-bot";
import { mkCard, mkInstance, mkState } from "./test-harness";
import type { CoutsPouvoir, GameAction, GameState, HeroPowerEffect } from "./types";

const PIOCHE: HeroPowerEffect = { mode: "spell_trigger", keywordId: "inspiration", params: { amount: 1 } };

function etat(couts: CoutsPouvoir | null, effet: HeroPowerEffect = PIOCHE): GameState {
  const s = mkState();
  initRNG(7);
  s.players[0].hero.heroDefinition = {
    id: 1, name: "Héros test", race: "humans",
    powerName: "Pouvoir", powerCost: 2, powerEffect: effet, powerDescription: "", powerExtraCosts: couts,
  };
  s.players[0].hand = ["M1", "M2", "M3"].map((n) => mkInstance(mkCard({ name: n })));
  s.players[0].deck = ["D1", "D2", "D3", "D4"].map((n) => mkInstance(mkCard({ name: n })));
  s.players[0].board = ["U1", "U2"].map((n) => mkInstance(mkCard({ name: n, attack: 1, health: 3 })));
  return s;
}
const pouvoir = (s: GameState, extra: Partial<Extract<GameAction, { type: "hero_power" }>> = {}) =>
  applyAction(s, { type: "hero_power", ...extra });
const noms = (l: { card: { name: string } }[]) => l.map((c) => c.card.name);

describe("coutsDuPouvoir", () => {
  it("normalise une donnée absente, partielle ou mal typée", () => {
    expect(coutsDuPouvoir(null)).toEqual({ life: 0, discard: 0, sacrifice: 0, exile: 0, topdeck: 0, retreat: 0 });
    expect(coutsDuPouvoir({ powerExtraCosts: { life: 2, discard: -1, exile: "x" as unknown as number } }).life).toBe(2);
    expect(coutsDuPouvoir({ powerExtraCosts: { discard: -1 } }).discard).toBe(0);
    expect(coutsPouvoirStockes({ life: 0, discard: 1 })).toEqual({ discard: 1 });
    expect(coutsPouvoirStockes({ life: 0 })).toBeNull();
  });
  it("seuls défausse, repli, sacrifice et retraite se désignent", () => {
    expect(pouvoirACoutADesigner({ powerExtraCosts: { life: 2, exile: 1 } })).toBe(false);
    expect(pouvoirACoutADesigner({ powerExtraCosts: { discard: 1 } })).toBe(true);
  });
});

describe("pouvoir de héros — coûts additionnels", () => {
  it("sans coût additionnel : rien ne change", () => {
    const st = pouvoir(etat(null));
    expect(st.players[0].mana).toBe(8);
    expect(st.players[0].hero.hp).toBe(30);
  });

  it("PV : payés d'office en plus du mana ; refusé si cela tuerait le héros", () => {
    const st = pouvoir(etat({ life: 3 }));
    expect(st.players[0].hero.hp).toBe(27);
    expect(st.players[0].mana).toBe(8);
    const mourant = etat({ life: 3 });
    mourant.players[0].hero.hp = 3;
    expect(canUseHeroPower(mourant)).toBe(false);
    expect(pouvoir(mourant)).toBe(mourant);
  });

  it("exil : les cartes du dessus du deck disparaissent avant l'effet ; deck trop mince ⇒ refus", () => {
    const st = pouvoir(etat({ exile: 2 }));
    // D1 et D2 exilées, puis Inspiration pioche D3.
    expect(noms(st.players[0].hand)).toContain("D3");
    expect(noms(st.players[0].deck)).toEqual(["D4"]);
    expect(noms(st.players[0].graveyard)).toEqual([]);
    const mince = etat({ exile: 5 });
    expect(canUseHeroPower(mince)).toBe(false);
  });

  it("défausse : la carte désignée part au cimetière ; sans désignation exacte, refus", () => {
    const s = etat({ discard: 1 });
    const m2 = s.players[0].hand[1].instanceId;
    const st = pouvoir(s, { discardInstanceIds: [m2] });
    expect(noms(st.players[0].graveyard)).toEqual(["M2"]);
    expect(st.players[0].mana).toBe(8);
    expect(pouvoir(s)).toBe(s);
    expect(pouvoir(s, { discardInstanceIds: [m2, m2] })).toBe(s);
    expect(pouvoir(s, { discardInstanceIds: ["inconnue"] })).toBe(s);
  });

  it("repli : la première carte désignée finit sur le dessus et l'effet la repioche", () => {
    const s = etat({ topdeck: 2 });
    const [m1, m2] = s.players[0].hand.map((c) => c.instanceId);
    const st = pouvoir(s, { topdeckInstanceIds: [m1, m2] });
    // M1 au-dessus, repiochée par Inspiration ; M2 reste sur le deck.
    expect(noms(st.players[0].hand).sort()).toEqual(["M1", "M3"]);
    expect(noms(st.players[0].deck).slice(0, 2)).toEqual(["M2", "D1"]);
  });

  it("une même carte ne paie pas la défausse ET le repli", () => {
    const s = etat({ discard: 1, topdeck: 1 });
    const m1 = s.players[0].hand[0].instanceId;
    expect(pouvoir(s, { discardInstanceIds: [m1], topdeckInstanceIds: [m1] })).toBe(s);
  });

  it("sacrifice : l'unité désignée meurt ; retraite : elle remonte en main", () => {
    const s = etat({ sacrifice: 1, retreat: 1 });
    const [u1, u2] = s.players[0].board.map((c) => c.instanceId);
    const st = pouvoir(s, { sacrificeInstanceIds: [u1], retreatInstanceIds: [u2] });
    expect(st.players[0].board).toEqual([]);
    expect(noms(st.players[0].graveyard)).toEqual(["U1"]);
    expect(noms(st.players[0].hand)).toContain("U2");
    // La même unité ne paie pas les deux.
    expect(pouvoir(s, { sacrificeInstanceIds: [u1], retreatInstanceIds: [u1] })).toBe(s);
  });

  it("le pouvoir est indisponible quand un coût ne peut pas être payé en entier", () => {
    const mainVide = etat({ discard: 1 });
    mainVide.players[0].hand = [];
    expect(canUseHeroPower(mainVide)).toBe(false);
    const plateauVide = etat({ sacrifice: 1 });
    plateauVide.players[0].board = [];
    expect(canUseHeroPower(plateauVide)).toBe(false);
    expect(canUseHeroPower(etat({ sacrifice: 1, retreat: 2 }))).toBe(false); // 2 unités pour 3 demandées
  });

  it("le bot désigne lui-même les coûts : son coup est accepté", () => {
    const s = etat({ discard: 1, sacrifice: 1 });
    const coup = candidateActions(s, seededRand(3)).find((a) => a.type === "hero_power");
    expect(coup).toBeDefined();
    const st = applyAction(s, coup!);
    expect(st).not.toBe(s);
    expect(st.players[0].hero.heroPowerUsedThisTurn).toBe(true);
  });
});

describe("texte des coûts", () => {
  it("une phrase, dans l'ordre des coûts ; null sans coût", () => {
    expect(decrireCoutsPouvoir({ life: 2, discard: 1 })).toBe("Coût additionnel : 2 PV, défaussez 1 carte(s).");
    expect(decrireCoutsPouvoir(null)).toBeNull();
    expect(decrireCoutsPouvoir({ life: 0 })).toBeNull();
  });
});
