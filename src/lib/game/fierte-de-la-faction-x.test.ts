// FIERTÉ DU FACTION X : X est le bonus +X/+X des unités de la même faction posées tant
// que le porteur est en jeu. Les cartes en base ne déclarent aucun X : elles
// doivent rester à +1/+1, et l'écrire.
import { describe, expect, it } from "vitest";
import { applyAction } from "./engine";
import { describeKeyword } from "./keyword-display";
import { applyKeywordValueToLabel } from "./keyword-labels";
import { getSpellKeywordDesc, getSpellKeywordLabel } from "./spell-keywords";
import { mkCard, mkInstance, mkState } from "./test-harness";
import type { Card, GameAction, GameState } from "./types";

const FACTION = "Les Premiers Géants";
const porteur = (x?: number, over: Partial<Card> = {}) => mkInstance(mkCard({
  name: "Étendard", mana_cost: 0, attack: 2, health: 3, faction: FACTION,
  keywords: ["fierte_de_la_faction"] as never,
  ...(x != null
    ? { capabilities: [{ uid: "cw_0", targets: [], trigger: "automatic", effectKind: "immediate", abilityId: "fierte_de_la_faction", params: { x } }] as never }
    : {}),
  ...over,
}));
const recrue = (faction: string | undefined = FACTION) => mkInstance(mkCard({ name: "Recrue", mana_cost: 0, attack: 2, health: 2, faction }));

function poser<T extends ReturnType<typeof recrue>>(s: GameState, c: T): GameState {
  s.players[0].hand.push(c);
  return applyAction(s, { type: "play_card", cardInstanceId: c.instanceId } as GameAction);
}
const stats = (s: GameState, name = "Recrue") => {
  const c = s.players[0].board.find((u) => u.card.name === name)!;
  return [c.currentAttack, c.currentHealth, c.maxHealth];
};

describe("Fierté de la faction X", () => {
  it("carte existante sans X : +1/+1", () => {
    expect(stats(poser(poser(mkState(), porteur()), recrue()))).toEqual([3, 3, 3]);
  });

  it("X = 3 : +3/+3", () => {
    expect(stats(poser(poser(mkState(), porteur(3)), recrue()))).toEqual([5, 5, 5]);
  });

  it("deux porteurs d'amplitudes différentes s'additionnent", () => {
    const st = poser(poser(poser(mkState(), porteur(2)), porteur(1, { name: "Second" })), recrue());
    // Le second porteur, de la même faction, a lui-même reçu le +2/+2 du premier.
    expect(stats(st, "Second")).toEqual([4, 5, 5]);
    expect(stats(st)).toEqual([5, 5, 5]);
  });

  it("le porteur n'en profite pas lui-même", () => {
    expect(stats(poser(mkState(), porteur(2)), "Étendard")).toEqual([2, 3, 3]);
  });

  it("une unité d'une autre faction, ou sans faction, ne reçoit rien", () => {
    expect(stats(poser(poser(mkState(), porteur(2)), recrue("La Forge Ardente")))).toEqual([2, 2, 2]);
    expect(stats(poser(poser(mkState(), porteur(2)), mkInstance(mkCard({ name: "Recrue", mana_cost: 0, attack: 2, health: 2 }))))).toEqual([2, 2, 2]);
  });

  it("le bonus reste acquis quand le porteur quitte le terrain", () => {
    const st = poser(poser(mkState(), porteur(2)), recrue());
    const idx = st.players[0].board.findIndex((u) => u.card.name === "Étendard");
    st.players[0].board.splice(idx, 1);
    const apres = poser(st, mkInstance(mkCard({ name: "Neutre", mana_cost: 0 })));
    expect(stats(apres)).toEqual([4, 4, 4]);
  });

  it("une carte sans X affiche Fierté de la faction 1, jamais la lettre", () => {
    expect(applyKeywordValueToLabel("fierte_de_la_faction", "Fierté de la faction X", undefined)).toBe("Fierté de la faction 1");
    expect(applyKeywordValueToLabel("fierte_de_la_faction", "Fierté de la faction X", 3)).toBe("Fierté de la faction 3");
    const carte = mkCard({ keywords: ["fierte_de_la_faction"] as never, faction: FACTION });
    expect(describeKeyword("fierte_de_la_faction", { card: carte })).toContain("+1/+1");
    expect(describeKeyword("fierte_de_la_faction", { card: carte, x: 3 })).toContain("+3/+3");
  });
});

// FORME ACTION : l'action pose un emblème chez son lanceur — faction de l'action,
// durée réglable (absente = permanent).
const action = (x: number, over: Partial<Card> = {}, duration?: number) => mkInstance(mkCard({
  name: "Ban du clan", card_type: "spell", mana_cost: 0, attack: null, health: null, faction: FACTION,
  spell_keywords: [{ id: "fierte_de_la_faction", amount: x, ...(duration ? { duration } : {}) }] as never,
  ...over,
}));
const finDeTour = (s: GameState) => applyAction(s, { type: "end_turn" } as GameAction);

describe("Fierté de la faction X — forme action", () => {
  it("pose un emblème : les unités de la faction posées ensuite arrivent avec +X/+X", () => {
    const st = poser(mkState(), action(2));
    expect(st.players[0].emblems).toMatchObject([{ abilityId: "fierte_de_la_faction", params: { amount: 2 }, stacks: 1, sourceFaction: FACTION }]);
    expect(st.players[0].emblems![0].duration).toBeUndefined();
    expect(stats(poser(st, recrue()))).toEqual([4, 4, 4]);
  });

  it("ne renforce pas les unités déjà en jeu, ni celles d'une autre faction", () => {
    const st = poser(poser(mkState(), recrue()), action(2));
    expect(stats(st)).toEqual([2, 2, 2]);
    expect(stats(poser(st, mkInstance(mkCard({ name: "Autre", mana_cost: 0, attack: 2, health: 2, faction: "La Forge Ardente" }))), "Autre")).toEqual([2, 2, 2]);
  });

  it("l'emblème ne fait pas des alliées des porteuses : le bonus ne se multiplie pas", () => {
    let st = poser(mkState(), action(1));
    st = poser(st, recrue());
    st = poser(st, mkInstance(mkCard({ name: "Seconde", mana_cost: 0, attack: 2, health: 2, faction: FACTION })));
    expect(stats(st, "Seconde")).toEqual([3, 3, 3]);
    expect(st.players[0].board.every((u) => !(u.card.keywords as unknown as string[]).includes("fierte_de_la_faction"))).toBe(true);
  });

  it("deux actions identiques s'empilent, et s'ajoutent à une unité porteuse", () => {
    let st = poser(poser(mkState(), action(2)), action(2));
    expect(st.players[0].emblems).toHaveLength(1);
    expect(st.players[0].emblems![0].stacks).toBe(2);
    st = poser(st, porteur(1));
    expect(stats(poser(st, recrue()))).toEqual([7, 7, 7]);
  });

  it("deux factions différentes posent deux emblèmes distincts", () => {
    const st = poser(poser(mkState(), action(2)), action(2, { faction: "La Forge Ardente" }));
    expect(st.players[0].emblems).toHaveLength(2);
    expect(stats(poser(st, recrue()))).toEqual([4, 4, 4]);
  });

  it("une action sans faction ne pose rien", () => {
    expect(poser(mkState(), action(2, { faction: undefined })).players[0].emblems ?? []).toHaveLength(0);
  });

  it("durée réglée : l'emblème disparaît après ce nombre de fins de tour du lanceur", () => {
    let st = poser(mkState(), action(2, {}, 1));
    expect(st.players[0].emblems![0].duration).toBe(1);
    expect(stats(poser(st, recrue()))).toEqual([4, 4, 4]);
    st = finDeTour(poser(mkState(), action(2, {}, 1)));
    expect(st.players[0].emblems ?? []).toHaveLength(0);
  });

  it("le bonus reçu reste acquis après la fin de l'emblème", () => {
    const st = finDeTour(poser(poser(mkState(), action(2, {}, 1)), recrue()));
    expect(stats(st)).toEqual([4, 4, 4]);
  });

  it("libellé et description annoncent X et la durée", () => {
    const carte = mkCard({ card_type: "spell", faction: FACTION });
    expect(getSpellKeywordLabel({ id: "fierte_de_la_faction", amount: 3 } as never)).toBe("Fierté de la faction 3");
    const permanent = getSpellKeywordDesc({ id: "fierte_de_la_faction", amount: 3 } as never, carte);
    expect(permanent).toContain("+3/+3");
    expect(permanent).toContain("permanent");
    const borne = getSpellKeywordDesc({ id: "fierte_de_la_faction", amount: 3, duration: 2 } as never, carte);
    expect(borne).toContain("+3/+3");
    expect(borne).toContain("2 tour");
    expect(borne).not.toContain("{");
  });
});
