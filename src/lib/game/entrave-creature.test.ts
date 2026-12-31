// ENTRAVE X devient aussi une capacité d'UNITÉ (2026-12-31), en plus de sa
// forme action. Même schéma qu'Exécution (cf. actions-ciblees-creature.test.ts) :
//   • une unité ENNEMIE désignée, paralysée X tours ;
//   • « A » = toutes les unités ennemies ;
//   • capacité d'unité : Transcendance ne protège pas ; Invisible écarte du ciblage.
import { describe, expect, it } from "vitest";
import { applyAction, creatureNeedsTarget, getCreatureTargets, getTapActivateTargets } from "./engine";
import { ABILITIES } from "./abilities";
import { mkCard, mkInstance, mkState } from "./test-harness";
import type { GameAction, GameState, KeywordInstance, KeywordMode } from "./types";

const porteuse = (x: number | undefined, extra: Partial<KeywordInstance> = {}, mode?: KeywordMode) => mkInstance(mkCard({
  name: "Geôlière", attack: 1, health: 5, mana_cost: 0, keywords: ["entrave"],
  keyword_instances: [{ id: "entrave", ...(x != null ? { x } : {}), ...(mode ? { mode } : {}), ...extra } as KeywordInstance],
}));

function plateau(): GameState {
  const s = mkState();
  s.players[0].board.push(mkInstance(mkCard({ name: "Allié", attack: 2, health: 6 })));
  s.players[1].board.push(
    mkInstance(mkCard({ name: "Ennemi", attack: 2, health: 6 })),
    mkInstance(mkCard({ name: "Transcendant", attack: 2, health: 6, keywords: ["transcendance"] })),
    mkInstance(mkCard({ name: "Invisible", attack: 2, health: 6, keywords: ["invisible"] })),
  );
  return s;
}
const unite = (s: GameState, name: string) => [...s.players[0].board, ...s.players[1].board].find(c => c.card.name === name)!;
const jouer = (s: GameState, h: ReturnType<typeof mkInstance>, targetInstanceId?: string) => {
  s.players[0].hand.push(h);
  return applyAction(s, { type: "play_card", cardInstanceId: h.instanceId, targetInstanceId } as GameAction);
};

describe("Entrave X (unité)", () => {
  it("est déclarée pour les unités comme pour les actions", () => {
    expect(ABILITIES.entrave.applicable_to).toEqual(["creature", "spell"]);
    expect(ABILITIES.entrave.creature?.scalable).toBe(true);
  });

  it("vise une unité ennemie désignable, et la paralyse X tours — Transcendance ne protège pas", () => {
    const s = plateau();
    const h = porteuse(2);
    expect(creatureNeedsTarget(h.card)).toBe(true);
    expect(getCreatureTargets(s, h.card).sort()).toEqual(
      [unite(s, "Ennemi").instanceId, unite(s, "Transcendant").instanceId].sort(),
    );
    const st = jouer(s, h, unite(s, "Transcendant").instanceId);
    expect(unite(st, "Transcendant").isParalyzed).toBe(true);
    expect(unite(st, "Transcendant").paralysisTurnsLeft).toBe(2);
    expect(unite(st, "Ennemi").isParalyzed).toBeFalsy();
    expect(unite(st, "Allié").isParalyzed).toBeFalsy();
  });

  it("sans X : un tour de paralysie", () => {
    const s = plateau();
    const st = jouer(s, porteuse(undefined), unite(s, "Ennemi").instanceId);
    expect(unite(st, "Ennemi").isParalyzed).toBe(true);
    expect(unite(st, "Ennemi").paralysisTurnsLeft ?? 1).toBe(1);
  });

  it("« A » : toutes les unités ennemies, aucune alliée, sans cible à désigner", () => {
    const s = plateau();
    const h = porteuse(3, { targetScope: "all_enemies" });
    expect(creatureNeedsTarget(h.card)).toBe(false);
    const st = jouer(s, h);
    for (const nom of ["Ennemi", "Transcendant", "Invisible"]) {
      expect(unite(st, nom).isParalyzed).toBe(true);
      expect(unite(st, nom).paralysisTurnsLeft).toBe(3);
    }
    expect(unite(st, "Allié").isParalyzed).toBeFalsy();
    expect(unite(st, "Geôlière").isParalyzed).toBeFalsy();
  });

  it("activable : propose les unités ennemies désignables", () => {
    const s = plateau();
    const h = porteuse(1, {}, "tap" as KeywordMode);
    s.players[0].board.push(h);
    const cibles = getTapActivateTargets(s, "entrave", h.instanceId, h.card.keyword_instances![0]);
    expect((cibles ?? []).sort()).toEqual([unite(s, "Ennemi").instanceId, unite(s, "Transcendant").instanceId].sort());
  });
});
