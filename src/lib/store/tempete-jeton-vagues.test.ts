// TEMPÊTE qui déclenche une invocation EN COURS de résolution.
//
// Vu en partie le 2026-11-28 : « Pluie des Mille Flèches » (Tempête 4) sur une
// Matriarche des Ours (« Blessure : invoque un Ours »). Le premier éclair
// blesse la Matriarche, un Ours arrive, les éclairs suivants le tuent — mais à
// l'écran l'Ours apparaissait, rapetissait et disparaissait sans qu'on voie
// le moindre éclair ni dégât sur lui.
//
// Deux causes, dans les vagues d'animation qui SUIVENT la première :
//   1. elles ne tiraient aucun éclair (seule la 1re vague en construisait) ;
//   2. la position des cibles était relevée au départ de l'action, quand le
//      jeton n'existait pas encore — corrigé côté affichage (résolution au
//      montage du popup), non testable ici faute de DOM.
// Ce fichier verrouille la cause 1.
import { describe, expect, it, beforeEach, afterEach, vi } from "vitest";
import { useGameStore } from "./gameStore";
import { mkCard, mkInstance, mkState } from "@/lib/game/test-harness";
import type { GameState } from "@/lib/game/types";

if (typeof globalThis.document === "undefined") {
  (globalThis as unknown as { document: unknown }).document = {
    querySelectorAll: () => [] as unknown as NodeListOf<Element>,
    querySelector: () => null,
  };
}

const JETON = { id: 13, name: "Ours", race: "Ours", faction: null, attack: 2, health: 2, keywords: [], image_url: null };

/** Graine 1 : éclair sur la Matriarche, puis deux sur l'Ours invoqué (qui en
 *  meurt), puis un dernier sur la Matriarche. */
function partie(): GameState {
  const s = mkState();
  s.rngState = 1;
  s.players[0].mana = 10;
  s.tokenTemplates = [JETON] as never;
  s.players[1].board = [mkInstance(mkCard({
    name: "Matriarche", attack: 7, health: 8,
    keywords: ["convocation_simple", "taunt"] as never,
    keyword_instances: [{ id: "convocation_simple", mode: "wound" }] as never,
    convocation_token_id: 13,
  }))];
  s.players[0].hand = [mkInstance(mkCard({
    name: "Pluie", card_type: "spell", attack: null, health: null, mana_cost: 1,
    spell_keywords: [{ id: "tempete", amount: 4 }] as never,
  }))];
  return s;
}

/** Joue la Pluie et relève, vague après vague, les cibles des éclairs et celles
 *  des dégâts (un relevé par évènement d'éclairs distinct). */
function jouer(s: GameState) {
  useGameStore.setState({
    gameState: s, localPlayerId: s.players[0].id, isAnimating: false, pendingIncomingActions: [],
    damageEvents: [], deathEvents: [], summonEvents: [], spellCastEvent: null, tempeteEvent: null,
    targetingMode: "none", validTargets: [], selectedCardInstanceId: null,
    tokenTemplates: s.tokenTemplates,
  } as never);
  const salves: Array<{ eclairs: string[]; delais: number[]; degats: Array<{ cible: string; delai: number }> }> = [];
  let dernier = 0;
  const desabonner = useGameStore.subscribe((st) => {
    const ev = st.tempeteEvent;
    if (!ev || ev.timestamp === dernier) return;
    dernier = ev.timestamp;
    salves.push({
      eclairs: ev.targetIds,
      delais: ev.delaysMs ?? [],
      degats: st.damageEvents.filter((d) => (d.type ?? "damage") === "damage").map((d) => ({ cible: d.targetId, delai: d.delayMs ?? 0 })),
    });
  });
  useGameStore.getState().dispatchAction({ type: "play_card", cardInstanceId: s.players[0].hand[0].instanceId });
  vi.runAllTimers();
  desabonner();
  return salves;
}

describe("Tempête — un jeton invoqué en cours de résolution", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("le scénario est bien celui visé : un Ours est invoqué puis tué par la Tempête", () => {
    const s = partie();
    jouer(s);
    const fin = useGameStore.getState().gameState!;
    expect(fin.players[1].graveyard.some((c) => c.card.name === "Ours")).toBe(true);
  });

  it("les éclairs qui frappent le jeton sont TIRÉS, dans la vague où il est frappé", () => {
    const s = partie();
    const matriarche = s.players[1].board[0].instanceId;
    const salves = jouer(s);

    // Deux salves : celle qui blesse la Matriarche, puis celle d'après l'invocation.
    expect(salves.length).toBeGreaterThanOrEqual(2);
    expect(salves[0].eclairs).toEqual([matriarche]);
    const surLeJeton = salves[1].eclairs.filter((id) => id !== matriarche);
    expect(surLeJeton.length).toBeGreaterThan(0);
  });

  it("chaque dégât tombe à l'ARRIVÉE de son éclair, pas à son départ", () => {
    const salves = jouer(partie());
    for (const salve of salves) {
      expect(salve.degats).toHaveLength(salve.eclairs.length);
      salve.degats.forEach((d, i) => {
        expect(d.cible).toBe(salve.eclairs[i]);
        expect(d.delai).toBeGreaterThan(salve.delais[i]);
      });
    }
  });
});
