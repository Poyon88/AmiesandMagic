// Unité à DEUX choix : cimetière d'un mot-clé, puis cible d'une autre capacité.
//
// Signalé par l'auteur (2026-12-26) sur « Usurpateur des Tombes Sourdes »
// (Héritage du cimetière + Dévoration composée « au choix » dans le cimetière) :
// seule la Dévoration faisait choisir ; l'Héritage prenait d'office la dernière
// unité du cimetière. Le joueur choisit désormais l'Héritage, puis la Dévoration.
import { beforeEach, describe, expect, it } from "vitest";
import { useGameStore } from "./gameStore";
import { applyAction } from "@/lib/game/engine";
import { mkCard, mkInstance, mkState } from "@/lib/game/test-harness";
import type { Card } from "@/lib/game/types";

// Environnement `node` : document vide, cf. death-wave-order.test.ts.
if (typeof globalThis.document === "undefined") {
  (globalThis as unknown as { document: unknown }).document = {
    querySelectorAll: () => [] as unknown as NodeListOf<Element>,
    querySelector: () => null,
  };
}

const usurpateur = (): Card => mkCard({
  name: "Usurpateur", attack: 4, health: 4, mana_cost: 5, keywords: ["heritage_du_cimetiere"],
  capabilities: [
    { uid: "cw_0", targets: [], trigger: "on_play", abilityId: "heritage_du_cimetiere", effectKind: "immediate" },
    { uid: "cx_0", trigger: "on_play", abilityId: "_composed", effectKind: "immediate",
      composed: { content: "devoration", target: { side: "ally", count: 1, entity: "unit", location: "graveyard", designation: "choice" } } },
  ] as never,
});

describe("Héritage du cimetière puis Dévoration", () => {
  beforeEach(() => {
    useGameStore.setState({
      targetingMode: "none", validTargets: [], selectedCardInstanceId: null,
      pendingComposedGraveyard: null, creatureComposedCollected: [], cimetiereAvantCible: null,
      isAnimating: false, pendingIncomingActions: [],
    });
  });

  for (const entree of ["clic", "glisser"] as const) {
    it(`${entree} : deux choix, Héritage d'abord, et l'action porte les deux`, () => {
      const s = mkState();
      const volant = mkInstance(mkCard({ name: "Volant", attack: 1, health: 1, keywords: ["ranged"] }));
      const gros = mkInstance(mkCard({ name: "Gros", attack: 5, health: 5 }));
      const dernier = mkInstance(mkCard({ name: "Dernier", attack: 1, health: 1, keywords: ["taunt"] }));
      s.players[0].graveyard = [volant, gros, dernier];
      const u = mkInstance(usurpateur());
      s.players[0].hand.push(u);
      useGameStore.setState({ gameState: s, localPlayerId: "P1" });
      const store = () => useGameStore.getState();

      if (entree === "clic") store().selectCardInHand(u.instanceId); else store().playCardDirect(u.instanceId, 0);
      // 1er choix : le cimetière de l'Héritage (pas celui de l'effet composé).
      expect(store().targetingMode).toBe("graveyard");
      expect(store().pendingComposedGraveyard).toBeNull();
      expect(store().cimetiereAvantCible).toEqual({ enCours: true, cible: null });
      expect(store().selectTarget(volant.instanceId)).toBeNull();
      // 2e choix : la Dévoration.
      expect(store().cimetiereAvantCible).toEqual({ enCours: false, cible: volant.instanceId });
      expect(store().targetingMode).not.toBe("none");
      const action = store().selectTarget(gros.instanceId);
      expect(action?.type).toBe("play_card");
      if (action?.type !== "play_card") return;
      expect(action.graveyardTargetInstanceId).toBe(volant.instanceId);
      expect(action.targetInstanceId ?? Object.values(action.targetMap ?? {})[0]).toBe(gros.instanceId);

      // Résultat en jeu : capacités du Volant héritées, le Gros dévoré.
      // Rejoué sur le moteur (le magasin anime la pose avant de publier l'état).
      const apres = applyAction(s, action);
      const pose = apres.players[0].board.find((c) => c.card.name === "Usurpateur")!;
      expect(pose.card.keywords).toContain("ranged");
      expect(pose.card.keywords).not.toContain("taunt");
      expect(apres.players[0].graveyard.map((c) => c.card.name)).not.toContain("Gros");
    });
  }
});
