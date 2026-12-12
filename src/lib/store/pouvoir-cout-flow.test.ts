// Le parcours RÉEL d'un pouvoir de héros à coût additionnel, côté interface :
// l'activer ouvre l'étape de coût (comme une carte), valider enchaîne sur la
// cible, et l'action diffusée porte coûts ET cible. Le moteur a ses tests
// (hero-power-couts.test.ts) ; ceux-ci couvrent l'enchaînement du magasin.
import { describe, expect, it, beforeEach, afterEach, vi } from "vitest";
import { useGameStore, COUT_POUVOIR_ID } from "./gameStore";
import { mkCard, mkInstance, mkState } from "@/lib/game/test-harness";
import type { CoutsPouvoir, HeroPowerEffect } from "@/lib/game/types";

const PIOCHE: HeroPowerEffect = { mode: "spell_trigger", keywordId: "inspiration", params: { amount: 1 } };
const BOUCLIER: HeroPowerEffect = { mode: "grant_keyword", keywordId: "divine_shield" };

function poser(couts: CoutsPouvoir | null, effet: HeroPowerEffect = PIOCHE) {
  const s = mkState();
  s.players[0].mana = 10;
  s.players[0].hero.heroDefinition = {
    id: 1, name: "Héros test", race: "humans",
    powerName: "Pouvoir", powerCost: 2, powerEffect: effet, powerDescription: "", powerExtraCosts: couts,
  };
  s.players[0].hand = ["A", "B"].map(n => mkInstance(mkCard({ name: n })));
  s.players[0].deck = [mkInstance(mkCard({ name: "D1" })), mkInstance(mkCard({ name: "D2" }))];
  s.players[0].board = ["U1", "U2"].map(n => mkInstance(mkCard({ name: n, attack: 1, health: 3 })));
  useGameStore.setState({
    gameState: s, localPlayerId: s.players[0].id,
    targetingMode: "none", pendingCostCard: null, coutConfirme: null, pouvoirEnCours: null,
    selectedDiscardIds: [], selectedSacrificeIds: [], selectedTopdeckIds: [], selectedRetreatIds: [],
    validTargets: [], isAnimating: false, pendingIncomingActions: [],
  });
  return s;
}
const st = () => useGameStore.getState();

describe("pouvoir de héros — étape de coût", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // Les animations lisent la page : un document vide suffit.
    vi.stubGlobal("document", { querySelectorAll: () => [], querySelector: () => null });
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("un coût à désigner ouvre l'étape de coût au lieu de partir", () => {
    poser({ discard: 1 });
    expect(st().activateHeroPower()).toBeNull();
    expect(st().targetingMode).toBe("cost_payment");
    expect(st().pendingCostCard).toMatchObject({ instanceId: COUT_POUVOIR_ID, discardNeeded: 1, origine: "pouvoir" });
  });

  it("PV et exil seuls : aucune étape, le pouvoir part aussitôt", () => {
    poser({ life: 2, exile: 1 });
    const action = st().activateHeroPower();
    expect(action).toMatchObject({ type: "hero_power" });
    expect(st().targetingMode).toBe("none");
  });

  it("valider l'étape diffuse l'action avec la carte désignée", () => {
    const s = poser({ discard: 1 });
    const b = s.players[0].hand[1].instanceId;
    st().activateHeroPower();
    expect(st().confirmCostPayment(), "coût incomplet : rien ne part").toBeNull();
    st().toggleDiscardSelection(b);
    const action = st().confirmCostPayment();
    expect(action).toMatchObject({ type: "hero_power", discardInstanceIds: [b] });
  });

  it("coût puis cible : l'unité sacrifiée n'est pas proposée, Retour ramène au coût", () => {
    const s = poser({ sacrifice: 1 }, BOUCLIER);
    const [u1, u2] = s.players[0].board.map(c => c.instanceId);
    st().activateHeroPower();
    st().toggleSacrificeSelection(u1);
    expect(st().confirmCostPayment()).toBeNull(); // une cible reste à désigner
    expect(st().targetingMode).toBe("hero_power");
    expect(st().validTargets).toContain(u2);
    expect(st().validTargets).not.toContain(u1);

    st().retourAuCout();
    expect(st().targetingMode).toBe("cost_payment");
    expect(st().selectedSacrificeIds).toEqual([u1]);

    st().confirmCostPayment();
    const action = st().selectTarget(u2);
    expect(action).toMatchObject({ type: "hero_power", sacrificeInstanceIds: [u1] });
  });

  it("annuler l'étape de coût vide les désignations", () => {
    const s = poser({ discard: 1 });
    st().activateHeroPower();
    st().toggleDiscardSelection(s.players[0].hand[0].instanceId);
    st().cancelCostPayment();
    expect(st().targetingMode).toBe("none");
    expect(st().selectedDiscardIds).toEqual([]);
  });
});
