// CONTRES EN ATTENTE — Contresort (actions) et Exclusion (unités) armés en face.
//
// Signalé par l'auteur en partie (2026-12-27) : devant un joueur qui tenait un
// Contresort et une Exclusion, l'ordinateur finissait son tour sans rien jouer,
// 10 de mana et 5 cartes en main, plateau vide — et recommençait au tour
// suivant. Une carte jouée dans un contre n'était pour lui qu'une carte perdue.
import { describe, expect, it } from "vitest";
import { applyAction } from "@/lib/game/engine";
import { mkCard, mkInstance, mkState } from "@/lib/game/test-harness";
import type { CardInstance, GameAction, GameState } from "@/lib/game/types";
import { POIDS_DEFAUT, coupsHeuristiques, type Poids } from "./heuristic-bot";
import { seededRand } from "./random-bot";

const AVEC: Poids = { ...POIDS_DEFAUT, anticipation: 2, prudence: 1, balayage: 0.7 };
const SANS: Poids = { ...AVEC, contre: 0 };
let n = 0;
const unite = (nom: string, atk: number, pv: number, cout: number): CardInstance =>
  mkInstance(mkCard({ id: 9500 + n++, name: nom, attack: atk, health: pv, mana_cost: cout }));

function partie(main: CardInstance[], exclusion: number): GameState {
  const s = mkState();
  s.players[0].hand = main;
  s.players[0].mana = 10; s.players[0].maxMana = 10;
  s.players[1].exclusion = exclusion;
  s.players[1].board = [unite("Dragon", 7, 5, 6)];
  return s;
}
/** Noms des cartes jouées par le bot jusqu'à sa fin de tour. */
function jouees(s: GameState, w: Poids): string[] {
  const noms: string[] = [];
  for (let i = 0; i < 20; i++) {
    const a: GameAction = coupsHeuristiques(s, seededRand(1), w, 8)[0];
    if (!a || a.type === "end_turn") break;
    if (a.type === "play_card") noms.push(s.players[0].hand.find((c) => c.instanceId === a.cardInstanceId)!.card.name);
    s = applyAction(s, a);
  }
  return noms;
}
const main = () => [unite("Jarl", 6, 6, 6), unite("Pillard", 2, 1, 1), unite("Guerrier", 3, 3, 3)];

describe("contres armés en face", () => {
  // Deux charges, comme en donne « Xiu Lan, Stratège de la Dernière Heure »
  // (Contresort 2, Exclusion 2) : en faire tomber UNE ne débloque encore rien,
  // et la suite simulée ne voyait donc aucun gain à commencer.
  it("sans ce regard, il ne jouait rien devant deux charges d'Exclusion", () => {
    expect(jouees(partie(main(), 2), SANS)).toEqual([]);
  });

  it("il fait tomber les charges avec ses cartes les moins chères, puis joue le reste", () => {
    const noms = jouees(partie(main(), 2), AVEC);
    expect(noms).toEqual(["Pillard", "Guerrier", "Jarl"]);
  });

  it("plus de charges que de cartes jouables : il les entame quand même", () => {
    expect(jouees(partie(main(), 5), AVEC).length).toBeGreaterThan(0);
  });

  it("une seule grosse carte en main : il la joue quand même", () => {
    expect(jouees(partie([unite("Jarl", 6, 6, 6)], 2), AVEC)).toEqual(["Jarl"]);
  });

  it("sans contre en face, rien ne change", () => {
    expect(jouees(partie(main(), 0), AVEC).sort()).toEqual(jouees(partie(main(), 0), SANS).sort());
  });
});
