// « Lectrices de Pluie » : « à la fin du tour, détruisez 1 unité AU CHOIX dans
// le deck adverse ». Le moteur suspendait bien le tour et proposait les unités
// du deck, mais l'écran ne savait ouvrir une fenêtre que pour un cimetière : le
// joueur restait devant le seul bandeau « choisissez une unité à détruire »,
// sans rien à cliquer. Ce test fixe le contrat dont la fenêtre dépend : les
// cibles proposées sont les UNITÉS du deck adverse, et en désigner une l'envoie
// au cimetière de son propriétaire.
import { describe, expect, it, beforeEach } from "vitest";
import { useGameStore } from "./gameStore";
import { applyAction, initRNG } from "@/lib/game/engine";
import { mkCard, mkInstance, mkState } from "@/lib/game/test-harness";
import type { Capability, GameState } from "@/lib/game/types";

function finDeTour(): GameState {
  initRNG(7);
  const s = mkState();
  s.rngState = 7;
  s.players[0].board.push(mkInstance(mkCard({
    name: "Lectrices", mana_cost: 9, attack: 6, health: 11,
    capabilities: [{
      uid: "cx_0", trigger: "on_end_of_turn", effectKind: "immediate", abilityId: "_composed",
      composed: {
        content: "destroy", magnitude: { x: 1 },
        target: { side: "enemy", count: 1, entity: "unit", location: "deck", designation: "choice" },
      },
    }] as Capability[],
  })));
  s.players[1].deck = [
    mkInstance(mkCard({ name: "Unité A", attack: 2, health: 2 })),
    mkInstance(mkCard({ name: "Action", card_type: "spell", attack: null as unknown as number, health: null as unknown as number })),
    mkInstance(mkCard({ name: "Unité B", attack: 3, health: 3 })),
  ];
  return applyAction(s, { type: "end_turn" });
}

describe("fin de tour : détruire une unité au choix dans le deck adverse", () => {
  beforeEach(() => {
    useGameStore.setState({
      targetingMode: "none", validTargets: [], selectedCardInstanceId: null,
      isAnimating: false, pendingIncomingActions: [], pendingTriggerId: null,
    });
  });

  it("propose les unités du deck adverse, pas les actions", () => {
    const next = finDeTour();
    expect(next.endTurnPending).toBe(true);
    useGameStore.setState({ localPlayerId: "P1" });
    useGameStore.getState().setGameState(next);

    const st = useGameStore.getState();
    expect(st.targetingMode).toBe("pending_trigger");
    const unites = next.players[1].deck.filter((c) => c.card.card_type === "creature").map((c) => c.instanceId);
    expect([...st.validTargets].sort()).toEqual([...unites].sort());
  });

  it("l'unité désignée quitte le deck pour le cimetière adverse", () => {
    const next = finDeTour();
    useGameStore.setState({ localPlayerId: "P1" });
    useGameStore.getState().setGameState(next);
    const cible = next.players[1].deck.find((c) => c.card.name === "Unité B")!;

    const action = useGameStore.getState().selectTarget(cible.instanceId);
    expect(action).toBeTruthy();
    const apres = applyAction(next, action!);

    // Le tour passe ensuite à l'adversaire, qui pioche : on ne compare donc
    // pas le deck entier, seulement le sort de l'unité désignée.
    expect(apres.players[1].deck.map((c) => c.card.name)).not.toContain("Unité B");
    expect([...apres.players[1].hand, ...apres.players[1].deck].map((c) => c.card.name)).toContain("Unité A");
    expect(apres.players[1].graveyard.map((c) => c.card.name)).toContain("Unité B");
    expect(apres.pendingTriggers ?? []).toHaveLength(0);
  });
});
