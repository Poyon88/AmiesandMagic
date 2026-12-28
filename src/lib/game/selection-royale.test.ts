// SÉLECTION ROYALE X (règle du 2026-12-26) : jusqu'à 3 cartes de la ALLIANCE de
// la source, parmi celles que le joueur possède — toutes les Communes, plus ses
// éditions limitées — chaque carte non commune ayant 3 fois plus de chances de
// sortir. Coût exactement X, ou tiré entre A et X avec « ? ».
import { describe, expect, it } from "vitest";
import { getRenfortRoyalCards, POIDS_ROYAL_NON_COMMUNE } from "./engine";
import { mkCard, mkState } from "./test-harness";
import type { Card } from "./types";

const commune = (id: number, p: Partial<Card> = {}) => mkCard({ id, name: `C${id}`, alliance: "Nains", rarity: "Commune", mana_cost: 3, set_id: 1, ...p });
const limitee = (id: number, p: Partial<Card> = {}) => mkCard({ id, name: `L${id}`, alliance: "Nains", rarity: "Rare", mana_cost: 3, card_year: 2026, set_id: null, ...p });
const source = { alliance: "Nains" };

function etat(pool: Card[], possedees: number[] = []) {
  const s = mkState();
  s.allianceCardPool = pool;
  s.players[s.currentPlayerIndex].ownedLimitedCardIds = possedees;
  return s;
}
/** Offres sur beaucoup d'états visibles différents (le tirage est semé sur l'état). */
function offres(pool: Card[], possedees: number[], n = 600): Card[][] {
  return Array.from({ length: n }, (_, i) => {
    const s = etat(pool, possedees);
    s.turnNumber = 1 + i;
    return getRenfortRoyalCards(s, 3, source, undefined, `src${i}`);
  });
}

describe("Sélection Royale X — vivier", () => {
  it("alliance de la source seule : ni autre alliance du même alignement, ni neutre", () => {
    const s = etat([commune(1), commune(2), commune(3, { alliance: "Humains" }), commune(4, { alliance: "Mercenaires" })]);
    expect(getRenfortRoyalCards(s, 3, source).map((c) => c.id).sort()).toEqual([1, 2]);
  });

  it("une édition limitée n'est proposée que si le joueur la possède ; une Commune l'est toujours", () => {
    const pool = [commune(1), limitee(10), limitee(11)];
    expect(getRenfortRoyalCards(etat(pool, [10]), 3, source).map((c) => c.id).sort()).toEqual([1, 10]);
    expect(getRenfortRoyalCards(etat(pool), 3, source).map((c) => c.id)).toEqual([1]);
  });

  it("plus de seuil de 30 limitées : une seule suffit à entrer dans l'offre", () => {
    expect(getRenfortRoyalCards(etat([limitee(10)], [10]), 3, source).map((c) => c.id)).toEqual([10]);
  });

  it("une non-commune hors édition limitée (carte de set) n'est pas « possédée »", () => {
    const s = etat([commune(1), limitee(12, { card_year: null, set_id: 1 })], [12]);
    expect(getRenfortRoyalCards(s, 3, source).map((c) => c.id)).toEqual([1]);
  });

  it("les Uniques possédées sont dans le lot", () => {
    const s = etat([limitee(20, { rarity: "Légendaire" })], [20]);
    expect(getRenfortRoyalCards(s, 3, source).map((c) => c.id)).toEqual([20]);
  });

  it("coût exactement X ; avec « ? », entre A et X ; aucune carte : offre vide", () => {
    const pool = [commune(1, { mana_cost: 1 }), commune(2, { mana_cost: 2 }), commune(3), commune(4, { mana_cost: 4 })];
    expect(getRenfortRoyalCards(etat(pool), 3, source).map((c) => c.id)).toEqual([3]);
    expect(getRenfortRoyalCards(etat(pool), 3, source, undefined, undefined, true, 2).map((c) => c.id).sort()).toEqual([2, 3]);
    expect(getRenfortRoyalCards(etat(pool), 7, source)).toEqual([]);
  });

  it("le filtre de la carte se cumule, et une alliance imposée par le filtre remplace celle de la source", () => {
    const pool = [commune(1, { race: "Nains" }), commune(2, { race: "Golems" }), commune(3, { alliance: "Elfes" })];
    expect(getRenfortRoyalCards(etat(pool), 3, source, { race: "Golems" }).map((c) => c.id)).toEqual([2]);
    expect(getRenfortRoyalCards(etat(pool), 3, source, { alliance: "Elfes" }).map((c) => c.id)).toEqual([3]);
  });

  it("jamais deux fois la même carte, au plus 3", () => {
    for (const o of offres([1, 2, 3, 4, 5].map((i) => commune(i)), [], 50)) {
      expect(o).toHaveLength(3);
      expect(new Set(o.map((c) => c.id)).size).toBe(3);
    }
  });

  it("même état : même offre (les deux clients voient la même chose)", () => {
    const pool = [1, 2, 3, 4, 5, 6].map((i) => commune(i));
    expect(getRenfortRoyalCards(etat(pool), 3, source, undefined, "a")).toEqual(getRenfortRoyalCards(etat(pool), 3, source, undefined, "a"));
  });
});

describe("Sélection Royale X — poids des non-communes", () => {
  it("la première carte tirée est une non-commune 3 fois plus souvent que son nombre ne le voudrait", () => {
    // 9 Communes et 1 limitée possédée : poids 3 sur 12, soit 25 % (10 % sans pondération).
    const pool = [...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => commune(i)), limitee(50)];
    const tirages = offres(pool, [50], 2000);
    const part = tirages.filter((o) => o[0].id === 50).length / tirages.length;
    expect(POIDS_ROYAL_NON_COMMUNE).toBe(3);
    expect(part).toBeGreaterThan(0.21);
    expect(part).toBeLessThan(0.29);
  });

  it("sans limitée possédée, la non-commune ne sort jamais", () => {
    const pool = [...[1, 2, 3, 4].map((i) => commune(i)), limitee(50)];
    expect(offres(pool, [], 200).some((o) => o.some((c) => c.id === 50))).toBe(false);
  });
});
