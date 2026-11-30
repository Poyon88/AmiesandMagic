// Un sort RETARDÉ s'annonce au début du tour où il part — et seulement là.
//
// Signalé en partie sur « Signal de la lanterne » (Invocation retardée d'un
// tour) : la révélation du sort revenait quand le joueur posait sa première
// carte du tour. Le moteur avait pourtant résolu l'effet au bon moment ; c'est
// l'annonce (`recastEvents`) qui survivait dans l'état engagé — les instantanés
// de frontière la recopiaient, et l'action suivante la relisait.
//
// Ce test lit la séquence réellement émise par le store, action par action.
import { describe, expect, it, beforeEach, afterEach, vi } from "vitest";
import { useGameStore } from "./gameStore";
import { mkCard, mkInstance, mkState } from "@/lib/game/test-harness";
import type { GameAction } from "@/lib/game/types";

// Environnement `node` : document VIDE pour les ancres de popups (cf.
// draw-wave-order.test.ts — même raison, même sentinelle).
if (typeof globalThis.document === "undefined") {
  (globalThis as unknown as { document: unknown }).document = {
    querySelectorAll: () => [] as unknown as NodeListOf<Element>,
    querySelector: () => null,
  };
}

/** P0 joue le sort retardé, les deux joueurs passent, puis P0 pose une unité.
 *  Rend, pour chaque action, les révélations de sort émises pendant elle. */
function partie(): { annonces: Record<string, string[]>; plateauAuDebutDuTour: number } {
  const s = mkState();
  for (let i = 0; i < 8; i++) {
    s.players[0].deck.push(mkInstance(mkCard({ name: "Pioche0" })));
    s.players[1].deck.push(mkInstance(mkCard({ name: "Pioche1" })));
  }
  s.tokenTemplates = [{ id: 55, name: "Soldat", attack: 1, health: 1, race: "Humains" } as never];
  const signal = mkInstance(mkCard({
    name: "Signal", card_type: "spell", attack: null as unknown as number, health: null as unknown as number,
    mana_cost: 0, spell_keywords: [{ id: "invocation_multiple", delay: 1 } as never],
    convocation_tokens: [{ token_id: 55 }, { token_id: 55 }] as never,
  }));
  const autre = mkInstance(mkCard({ name: "Autre", attack: 1, health: 1, mana_cost: 0 }));
  s.players[0].hand.push(signal, autre);

  useGameStore.setState({
    gameState: s, localPlayerId: s.players[0].id,
    isAnimating: false, pendingIncomingActions: [],
    damageEvents: [], spellCastEvent: null, deathEvents: [],
  });

  const annonces: Record<string, string[]> = {};
  let etape = "";
  let derniere: unknown = null;
  const desabonner = useGameStore.subscribe((st) => {
    const ev = st.spellCastEvent;
    if (ev && ev !== derniere) {
      derniere = ev;
      (annonces[etape] ??= []).push(ev.spellName);
    }
  });
  const jouer = (nom: string, action: GameAction) => {
    etape = nom;
    annonces[nom] = [];
    useGameStore.getState().dispatchAction(action);
    vi.runAllTimers();
  };

  jouer("sort", { type: "play_card", cardInstanceId: signal.instanceId } as GameAction);
  jouer("fin P0", { type: "end_turn" });
  jouer("fin P1", { type: "end_turn" });
  const plateauAuDebutDuTour = useGameStore.getState().gameState!.players[0].board.length;
  jouer("premiere carte", { type: "play_card", cardInstanceId: autre.instanceId } as GameAction);
  desabonner();
  return { annonces, plateauAuDebutDuTour };
}

describe("Sort retardé — une seule annonce, au début du tour", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("s'annonce quand le tour du lanceur commence, les jetons déjà posés", () => {
    const { annonces, plateauAuDebutDuTour } = partie();
    expect(annonces["fin P0"]).toEqual([]);
    expect(annonces["fin P1"]).toEqual(["♻️ Signal"]);
    expect(plateauAuDebutDuTour).toBe(2);
  });

  it("ne se ré-annonce PAS à la première carte jouée du tour", () => {
    const { annonces } = partie();
    expect(annonces["premiere carte"]).toEqual([]);
  });

  it("l'état engagé ne porte plus d'annonce en attente", () => {
    partie();
    expect(useGameStore.getState().gameState!.recastEvents).toBeUndefined();
  });
});
