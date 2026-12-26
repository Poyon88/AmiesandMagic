// BALAYAGE EN ATTENTE — une unité adverse qui blesse tout le plateau en mourant
// (Maléfice, Carnage, dégâts de zone à la mort) condamne les petites unités.
//
// Signalé par l'auteur en partie (2026-12-26) : devant une « Vessie des
// Gouffres Rassasiés » (Maléfice, ATK de carte 3), l'ordinateur vidait sa main
// en gobelins 1/1. Tant qu'aucune de ses unités ne pouvait tuer la Vessie en
// riposte, la suite simulée ne voyait pas le balayage venir.
import { describe, expect, it } from "vitest";
import { applyAction } from "@/lib/game/engine";
import { mkCard, mkInstance, mkState } from "@/lib/game/test-harness";
import type { CardInstance, GameAction, GameState } from "@/lib/game/types";
import { POIDS_DEFAUT, coupsHeuristiques, evaluer, type Poids } from "./heuristic-bot";
import { seededRand } from "./random-bot";

const AVEC: Poids = { ...POIDS_DEFAUT, anticipation: 2, prudence: 1, balayage: 0.7 };
const SANS: Poids = { ...AVEC, balayage: 0 };
let n = 0;
const unite = (nom: string, atk: number, pv: number, cout = 1): CardInstance =>
  mkInstance(mkCard({ id: 9000 + n++, name: nom, attack: atk, health: pv, mana_cost: cout }));
function vessie(): CardInstance {
  const v = mkInstance(mkCard({
    id: 3319, name: "Vessie", attack: 3, health: 3, mana_cost: 4, keywords: ["malefice"] as never,
    capabilities: [{ uid: "cw_0", targets: [], trigger: "on_death", abilityId: "malefice", effectKind: "immediate" }] as never,
  }));
  v.currentAttack = 6; v.currentHealth = 5; v.maxHealth = 5;
  return v;
}
function partie(plateau: CardInstance[], main: CardInstance[], adverses: CardInstance[]): GameState {
  const s = mkState();
  s.players[0].board = plateau; s.players[0].hand = main; s.players[1].board = adverses;
  s.players[0].hero.hp = 30; s.players[1].hero.hp = 15;
  s.players[0].mana = 4; s.players[0].maxMana = 4;
  return s;
}
/** Cartes posées par le bot jusqu'à sa fin de tour. */
function poses(s: GameState, w: Poids): number {
  let posees = 0;
  for (let i = 0; i < 20; i++) {
    const a: GameAction = coupsHeuristiques(s, seededRand(1), w, 8)[0];
    if (!a || a.type === "end_turn") break;
    if (a.type === "play_card") posees++;
    s = applyAction(s, a);
  }
  return posees;
}

describe("balayage en attente", () => {
  const gobelins = () => [1, 2, 3, 4].map((i) => unite(`Gobelin ${i}`, 1, 1));

  it("devant un Maléfice, il garde ses 1/1 en main", () => {
    const s = () => partie([unite("Orc", 2, 2), unite("Gobelin A", 1, 1)], gobelins(), [vessie()]);
    expect(poses(s(), SANS)).toBe(4);   // l'ancien comportement : il vide sa main
    expect(poses(s(), AVEC)).toBe(0);
  });

  it("sans Maléfice en face, il pose ses unités comme avant", () => {
    expect(poses(partie([unite("Orc", 2, 2)], gobelins(), [unite("Démon", 6, 5)]), AVEC)).toBe(4);
  });

  it("une unité qui survit au balayage est posée quand même", () => {
    expect(poses(partie([], [unite("Colosse", 3, 6, 4)], [vessie()]), AVEC)).toBe(1);
  });

  it("une unité condamnée vaut moins, une unité hors d'atteinte garde sa valeur", () => {
    const moi = (s: GameState) => s.players[0].id;
    const petit = partie([unite("Gobelin", 1, 1)], [], [vessie()]);
    expect(evaluer(petit, moi(petit), AVEC)).toBeLessThan(evaluer(petit, moi(petit), SANS));
    const gros = partie([unite("Colosse", 3, 6)], [], [vessie()]);
    expect(evaluer(gros, moi(gros), AVEC)).toBe(evaluer(gros, moi(gros), SANS));
  });
});
