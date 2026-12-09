// COÛT ADDITIONNEL PAR ÉTAPES — ce que le parcours garantit côté interface :
// l'étape de coût d'abord, les cibles ensuite, rien de payé avant la fin, un
// « Retour » qui rend l'étape de coût intacte.
//
// Arbitrages de l'auteur (2026-12-09). Le moteur a ses propres tests des
// coûts ; ceux-ci couvrent l'enchaînement, que lui ne voit pas.
import { describe, expect, it, beforeEach, afterEach, vi } from "vitest";
import { useGameStore } from "./gameStore";
import { mkCard, mkInstance, mkState } from "@/lib/game/test-harness";
import type { CardInstance, SpellKeywordInstance } from "@/lib/game/types";

const unite = (name: string, extra: Record<string, unknown> = {}) =>
  mkInstance(mkCard({ name, mana_cost: 1, attack: 1, health: 1, ...extra }));
const action = (name: string, extra: Record<string, unknown> = {}) =>
  mkInstance(mkCard({ name, card_type: "spell", mana_cost: 1, attack: null, health: null, ...extra }));

function poser(main: CardInstance[], plateau: CardInstance[] = [], adverse: CardInstance[] = []) {
  const s = mkState();
  s.players[0].board.push(...plateau);
  s.players[1].board.push(...adverse);
  s.players[0].hand.push(...main);
  for (const p of s.players) p.deck.push(...Array.from({ length: 6 }, () => unite("Pioche")));
  useGameStore.setState({
    gameState: s, localPlayerId: s.players[0].id,
    targetingMode: "none", pendingCostCard: null, coutConfirme: null, validTargets: [],
    selectedDiscardIds: [], selectedSacrificeIds: [], selectedTopdeckIds: [], selectedRetreatIds: [],
    selectedCardInstanceId: null, spellTargetSlots: [], currentTargetSlotIndex: 0, collectedTargetMap: {},
    isAnimating: false, pendingIncomingActions: [],
  });
}
const st = () => useGameStore.getState();

// L'animation d'une mort (sacrifice) cherche la créature dans la page pour en
// connaître la position : sans navigateur, on lui rend « introuvable ».
function sansPage() {
  vi.stubGlobal("document", { querySelectorAll: () => [], querySelector: () => null });
}

/** Une action « +2/+2 à une alliée ciblée » qui demande un sacrifice. */
const benedictionSanglante = () => action("Bénédiction sanglante", {
  sacrifice_cost: 1,
  spell_keywords: [{ id: "renforcement", attack: 2, health: 2 } as SpellKeywordInstance],
});

describe("coût puis cible", () => {
  beforeEach(() => { vi.useFakeTimers(); sansPage(); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("l'étape de coût s'ouvre d'abord ; la valider ouvre le ciblage sans rien payer", () => {
    const a = unite("A"), b = unite("B"), carte = benedictionSanglante();
    poser([carte], [a, b]);
    expect(st().selectCardInHand(carte.instanceId)).toBeNull();
    expect(st().targetingMode).toBe("cost_payment");

    st().toggleSacrificeSelection(a.instanceId);
    expect(st().confirmCostPayment(), "une cible reste à désigner : rien ne part").toBeNull();

    expect(st().targetingMode).toBe("spell");
    expect(st().coutConfirme?.sacrificeNeeded).toBe(1);
    // Rien n'est payé : la créature désignée est toujours sur le plateau.
    expect(st().gameState!.players[0].board.map(c => c.card.name)).toEqual(["A", "B"]);
  });

  it("la créature désignée au sacrifice n'est plus proposée comme cible", () => {
    const a = unite("A"), b = unite("B"), carte = benedictionSanglante();
    poser([carte], [a, b]);
    st().selectCardInHand(carte.instanceId);
    st().toggleSacrificeSelection(a.instanceId);
    st().confirmCostPayment();
    expect(st().validTargets).toEqual([b.instanceId]);
  });

  it("« Retour » rouvre l'étape de coût avec sa sélection, et libère la créature", () => {
    const a = unite("A"), b = unite("B"), carte = benedictionSanglante();
    poser([carte], [a, b]);
    st().selectCardInHand(carte.instanceId);
    st().toggleSacrificeSelection(a.instanceId);
    st().confirmCostPayment();

    st().retourAuCout();

    expect(st().targetingMode).toBe("cost_payment");
    expect(st().pendingCostCard?.instanceId).toBe(carte.instanceId);
    expect(st().selectedSacrificeIds).toEqual([a.instanceId]);
    expect(st().coutConfirme).toBeNull();
    // On change d'avis : B au sacrifice, A redevient ciblable.
    st().toggleSacrificeSelection(a.instanceId);
    st().toggleSacrificeSelection(b.instanceId);
    st().confirmCostPayment();
    expect(st().validTargets).toEqual([a.instanceId]);
  });

  it("au bout du parcours, l'action part avec le coût ET la cible", () => {
    const a = unite("A"), b = unite("B"), carte = benedictionSanglante();
    poser([carte], [a, b]);
    st().selectCardInHand(carte.instanceId);
    st().toggleSacrificeSelection(a.instanceId);
    st().confirmCostPayment();
    const envoyee = st().selectTarget(b.instanceId);
    vi.runAllTimers();
    expect(envoyee).toMatchObject({ type: "play_card", sacrificeInstanceIds: [a.instanceId] });
    const plateau = st().gameState!.players[0].board;
    expect(plateau.map(c => c.card.name)).toEqual(["B"]);
    expect([plateau[0].currentAttack, plateau[0].currentHealth]).toEqual([3, 3]);
    expect(st().coutConfirme).toBeNull();
    expect(st().selectedSacrificeIds).toEqual([]);
  });

  it("« Annuler » pendant la cible abandonne tout : rien de payé, rien de retenu", () => {
    const a = unite("A"), b = unite("B"), carte = benedictionSanglante();
    poser([carte], [a, b]);
    st().selectCardInHand(carte.instanceId);
    st().toggleSacrificeSelection(a.instanceId);
    st().confirmCostPayment();

    st().clearSelection();

    expect(st().targetingMode).toBe("none");
    expect(st().coutConfirme).toBeNull();
    expect(st().selectedSacrificeIds).toEqual([]);
    expect(st().gameState!.players[0].hand.map(c => c.card.name)).toContain("Bénédiction sanglante");
    expect(st().gameState!.players[0].board).toHaveLength(2);
  });

  it("« Retour » ne fait rien hors d'un parcours de coût", () => {
    const b = unite("B");
    const carte = action("Soin simple", { spell_keywords: [{ id: "renforcement", attack: 1, health: 1 } as SpellKeywordInstance] });
    poser([carte], [b]);
    st().selectCardInHand(carte.instanceId, { ciblageSeulement: true });
    expect(st().targetingMode).toBe("spell");
    st().retourAuCout();
    expect(st().targetingMode).toBe("spell");
  });
});

describe("une seule pose à la fois", () => {
  beforeEach(() => { vi.useFakeTimers(); sansPage(); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("pendant l'étape de coût, jouer une autre carte est ignoré", () => {
    const a = unite("A"), payante = unite("Payante", { sacrifice_cost: 1 }), autre = unite("Autre");
    poser([payante, autre], [a]);
    st().playCardDirect(payante.instanceId);
    st().toggleSacrificeSelection(a.instanceId);

    expect(st().playCardDirect(autre.instanceId)).toBeNull();
    expect(st().selectCardInHand(autre.instanceId)).toBeNull();

    expect(st().targetingMode).toBe("cost_payment");
    expect(st().pendingCostCard?.instanceId).toBe(payante.instanceId);
    expect(st().selectedSacrificeIds).toEqual([a.instanceId]);
    expect(st().gameState!.players[0].hand.map(c => c.card.name)).toContain("Autre");
  });

  it("une pose abandonnée en plein ciblage ne fait pas payer son coût à la carte suivante", () => {
    const a = unite("A"), b = unite("B"), carte = benedictionSanglante(), autre = unite("Autre");
    poser([carte, autre], [a, b]);
    st().selectCardInHand(carte.instanceId);
    st().toggleSacrificeSelection(a.instanceId);
    st().confirmCostPayment();
    // Le joueur joue une autre carte sans avoir annulé le ciblage.
    const envoyee = st().playCardDirect(autre.instanceId);
    vi.runAllTimers();
    expect(envoyee).toMatchObject({ type: "play_card", cardInstanceId: autre.instanceId });
    expect((envoyee as { sacrificeInstanceIds?: string[] }).sacrificeInstanceIds ?? []).toEqual([]);
    expect(st().gameState!.players[0].board.map(c => c.card.name).sort()).toEqual(["A", "Autre", "B"]);
  });
});

describe("coût sans cible ensuite", () => {
  beforeEach(() => { vi.useFakeTimers(); sansPage(); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("valider l'étape joue la carte : unité posée à la place demandée, créature sacrifiée", () => {
    const a = unite("A"), b = unite("B"), payante = unite("Payante", { sacrifice_cost: 1 });
    poser([payante], [a, b]);
    st().playCardDirect(payante.instanceId, 0);
    st().toggleSacrificeSelection(b.instanceId);
    const envoyee = st().confirmCostPayment();
    vi.runAllTimers();
    expect(envoyee).toMatchObject({ type: "play_card", boardPosition: 0, sacrificeInstanceIds: [b.instanceId] });
    expect(st().gameState!.players[0].board.map(c => c.card.name)).toEqual(["Payante", "A"]);
  });

  it("défausse : la carte désignée rejoint le cimetière, la carte jouée se résout", () => {
    const appat = unite("Appât"), payante = unite("Payante", { discard_cost: 1 });
    poser([payante, appat]);
    st().playCardDirect(payante.instanceId);
    st().toggleDiscardSelection(appat.instanceId);
    const envoyee = st().confirmCostPayment();
    vi.runAllTimers();
    expect(envoyee).toMatchObject({ type: "play_card", discardInstanceIds: [appat.instanceId] });
    expect(st().gameState!.players[0].graveyard.map(c => c.card.name)).toEqual(["Appât"]);
    expect(st().gameState!.players[0].board.map(c => c.card.name)).toEqual(["Payante"]);
  });
});
