// Une unité JOUÉE se pose d'abord ; sa capacité d'entrée en jeu frappe ensuite.
//
// Signalé en partie sur Dévoration : on voyait la victime dévorée avant que
// l'unité qui porte la capacité ne soit réellement sur le plateau. Le store
// posait l'unité DANS LE MÊME ÉTAT que l'impact de sa capacité (victime à 0 PV,
// statistiques déjà absorbées) : il n'existait aucun temps d'entrée.
//
// Ce test lit la séquence réellement émise par le store et compare des RANGS
// d'émission, avec une inégalité stricte : deux moments peints ensemble
// partagent le même rang (cf. le piège de méthode des tests de vagues).
import { describe, expect, it, beforeEach, afterEach, vi } from "vitest";
import { useGameStore } from "./gameStore";
import { mkCard, mkInstance, mkState } from "@/lib/game/test-harness";
import type { Capability, GameAction } from "@/lib/game/types";

if (typeof globalThis.document === "undefined") {
  (globalThis as unknown as { document: unknown }).document = {
    querySelectorAll: () => [] as unknown as NodeListOf<Element>,
    querySelector: () => null,
  };
}

interface Releve {
  /** Rang de la première émission où l'unité jouée est sur le plateau. */
  pose: number;
  /** Rang de la première émission où la victime est touchée (0 PV ou partie). */
  victimeTouchee: number;
  /** Statistiques de l'unité à l'émission où elle se pose. */
  statsALaPose: [number, number] | null;
  statsFinales: [number, number];
  mainALaPose: number;
}

function jouerDevoreur(): Releve {
  const s = mkState();
  const devoreur = mkInstance(mkCard({
    name: "Dévoreur", mana_cost: 2, attack: 4, health: 4,
    keywords: ["devoration"] as never,
    capabilities: [
      { uid: "cw_0", targets: [], trigger: "on_play", effectKind: "immediate", abilityId: "devoration" },
    ] as unknown as Capability[],
  }));
  const victime = mkInstance(mkCard({ name: "Victime", attack: 3, health: 5 }));
  s.players[0].hand.push(devoreur);
  s.players[1].board.push(victime);

  useGameStore.setState({
    gameState: s, localPlayerId: s.players[0].id,
    isAnimating: false, pendingIncomingActions: [],
    damageEvents: [], spellCastEvent: null, deathEvents: [],
  });

  const r: Releve = { pose: -1, victimeTouchee: -1, statsALaPose: null, statsFinales: [0, 0], mainALaPose: -1 };
  let rang = 0;
  let dernier: unknown = null;
  const desabonner = useGameStore.subscribe((st) => {
    const g = st.gameState;
    if (!g || g === dernier) return;
    dernier = g;
    rang++;
    const pose = g.players[0].board.find((c) => c.instanceId === devoreur.instanceId);
    if (pose && r.pose < 0) {
      r.pose = rang;
      r.statsALaPose = [pose.currentAttack, pose.currentHealth];
      r.mainALaPose = g.players[0].hand.length;
    }
    const v = g.players[1].board.find((c) => c.instanceId === victime.instanceId);
    if ((!v || v.currentHealth <= 0) && r.victimeTouchee < 0) r.victimeTouchee = rang;
  });

  useGameStore.getState().dispatchAction({
    type: "play_card", cardInstanceId: devoreur.instanceId, targetInstanceId: victime.instanceId,
  } as GameAction);
  vi.runAllTimers();
  desabonner();

  const fin = useGameStore.getState().gameState!.players[0].board.find((c) => c.instanceId === devoreur.instanceId)!;
  r.statsFinales = [fin.currentAttack, fin.currentHealth];
  return r;
}

describe("Entrée en jeu — l'unité se pose avant que sa capacité ne frappe", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("la victime de Dévoration n'est touchée qu'APRÈS la pose de l'unité", () => {
    const r = jouerDevoreur();
    expect(r.pose).toBeGreaterThan(0);
    expect(r.victimeTouchee).toBeGreaterThan(r.pose);
  });

  it("l'unité se pose avec ses statistiques d'origine, sortie de la main", () => {
    const r = jouerDevoreur();
    expect(r.statsALaPose).toEqual([4, 4]);
    expect(r.mainALaPose).toBe(0);
  });

  it("les statistiques absorbées sont bien là à la fin", () => {
    expect(jouerDevoreur().statsFinales).toEqual([7, 9]);
  });
});
