// CARTES « HORS DECK » (`cards.deckable = false`).
//
// Arbitrages de l'auteur (2026-12-08), verrouillés ici :
//   1. écartée de TOUS les tirages : elle n'arrive que désignée nommément ;
//   2. ni possédée ni listée ;
//   3. un deck qui la contient déjà est invalide, mais intact ;
//   4. aucune exception pour les comptes admin ou testeur.
//
// Le point délicat : une carte hors deck est, par nature, une carte LIÉE. Or
// les cartes liées étaient ajoutées au vivier d'alliance, où Sélection, Faveur
// ou Invocation X pouvaient les tirer. Elles vivent désormais dans un vivier à
// part (`linkedCardPool`), lu par les seules recherches par id.
import { afterEach, describe, expect, it, vi } from "vitest";
import { applyAction, getSelectionCards } from "./engine";
import {
  cartesIndisponiblesDansLeDeck, estAjoutableAuDeck, excludeHorsDeck, objetsDansLeDeck, tirables,
} from "./deck-rules";
import { buildMutationPool, buildPools } from "./match-setup";
import { isCardOwned, type OwnershipContext } from "./collection";
import { viviersDuMatch } from "@/lib/sim/match-pools";
import { mkCard, mkInstance, mkState } from "./test-harness";
import type { Capability, Card, CardInstance, GameState } from "./types";

const carte = (name: string, over: Partial<Card> = {}): Card =>
  mkCard({ name, card_type: "creature", alliance: "Mercenaires", rarity: "Commune", mana_cost: 1, attack: 1, health: 1, set_id: 1, ...over } as Partial<Card>);
const horsDeck = (name: string, over: Partial<Card> = {}): Card => carte(name, { deckable: false, ...over });

afterEach(() => vi.restoreAllMocks());

describe("construction de deck", () => {
  it("une carte hors deck n'est pas ajoutable ; undefined et true le sont", () => {
    expect(estAjoutableAuDeck(horsDeck("Spectre"))).toBe(false);
    expect(estAjoutableAuDeck(carte("Soldat"))).toBe(true);
    expect(estAjoutableAuDeck(carte("Soldat", { deckable: true }))).toBe(true);
  });

  it("un deck qui en contient est invalide — pour un admin/testeur aussi", () => {
    const deck = [{ card: horsDeck("Spectre"), quantity: 2 }, { card: carte("Soldat"), quantity: 3 }];
    expect(cartesIndisponiblesDansLeDeck(deck, false)).toBe(2);
    expect(cartesIndisponiblesDansLeDeck(deck, true)).toBe(2);
  });

  it("elle n'est pas comptée comme un objet (message distinct)", () => {
    expect(objetsDansLeDeck([{ card: horsDeck("Spectre"), quantity: 2 }])).toBe(0);
  });
});

describe("possession", () => {
  const ctx = (over: Partial<OwnershipContext> = {}): OwnershipContext => ({
    ownsEverything: false, collectedCardIds: new Set<number>(), legacyFullAccess: false,
    allCommonsUnlocked: true, unlockedAlliances: new Set<string>(), starterAlliance: null, ...over,
  } as OwnershipContext);

  it("jamais possédée : ni par les communes d'alliance, ni acquise, ni par un compte qui voit tout", () => {
    const c = horsDeck("Spectre", { id: 77 });
    expect(isCardOwned(c, ctx())).toBe(false);
    expect(isCardOwned(c, ctx({ collectedCardIds: new Set([77]) }))).toBe(false);
    expect(isCardOwned(c, ctx({ ownsEverything: true }))).toBe(false);
    expect(isCardOwned(carte("Soldat"), ctx())).toBe(true);
  });
});

describe("viviers de tirage", () => {
  it("excludeHorsDeck et tirables l'écartent", () => {
    const cartes = [carte("Soldat"), horsDeck("Spectre")];
    expect(excludeHorsDeck(cartes).map((c) => c.name)).toEqual(["Soldat"]);
    expect(tirables(cartes, new Set()).map((c) => c.name)).toEqual(["Soldat"]);
  });

  it("buildPools : absente du vivier d'alliance et du vivier des sorts", () => {
    const sort = (name: string, over: Partial<Card> = {}) => carte(name, { card_type: "spell", attack: null, health: null, ...over });
    const { allianceCards, allSpells } = buildPools(
      [carte("Soldat"), horsDeck("Spectre")],
      [sort("Éclair"), sort("Rite caché", { deckable: false })],
      undefined, new Set(),
    );
    expect(allianceCards.map((c) => c.name)).toEqual(["Soldat"]);
    expect(allSpells.map((c) => c.name)).toEqual(["Éclair"]);
  });

  it("buildMutationPool : absente du vivier de Mutation", () => {
    expect(buildMutationPool([carte("Soldat", { id: 1 }), horsDeck("Spectre", { id: 2 })], new Set()).map((c) => c.name)).toEqual(["Soldat"]);
  });

  it("une Sélection ne la propose pas, même quand une autre carte la désigne", () => {
    const s = mkState();
    s.allianceCardPool = tirables([carte("Base1"), carte("Base2")], new Set());
    s.linkedCardPool = [horsDeck("Spectre", { id: 9301 })];
    expect(getSelectionCards(s, 1).map((c) => c.name).sort()).toEqual(["Base1", "Base2"]);
  });
});

describe("arrivée en partie : désignée seulement", () => {
  const composee = (content: "tuteur" | "invocation", cardId: number): CardInstance => {
    const caps: Capability[] = [{
      uid: "cx_0", trigger: "spell_resolution", effectKind: "immediate", abilityId: "_composed",
      composed: { content, cardId } as never,
    }];
    return mkInstance(mkCard({ name: "Appel", card_type: "spell", mana_cost: 0, attack: null, health: null, capabilities: caps as never }));
  };
  const jouer = (s: GameState, inst: CardInstance): GameState => {
    s.players[0].hand.push(inst);
    return applyAction(s, { type: "play_card", cardInstanceId: inst.instanceId });
  };

  it("Tuteur : la carte hors deck rejoint la main depuis le vivier des cartes liées", () => {
    const s = mkState();
    s.allianceCardPool = [carte("Autre", { id: 9300 })];
    s.linkedCardPool = [horsDeck("Spectre", { id: 9301 })];
    expect(jouer(s, composee("tuteur", 9301)).players[0].hand.map((c) => c.card.name)).toEqual(["Spectre"]);
  });

  it("Invocation désignée : elle arrive sur le plateau", () => {
    const s = mkState();
    s.allianceCardPool = [carte("Autre", { id: 9300 })];
    s.linkedCardPool = [horsDeck("Spectre", { id: 9301 })];
    expect(jouer(s, composee("invocation", 9301)).players[0].board.map((c) => c.card.name)).toEqual(["Spectre"]);
  });

  it("partie lancée AVANT le vivier à part : la carte liée restée dans le vivier d'alliance se résout toujours", () => {
    const s = mkState();
    s.allianceCardPool = [carte("Autre", { id: 9300 }), carte("Liée d'avant", { id: 9302 })];
    // Pas de linkedCardPool : état d'une partie en cours au déploiement.
    expect(jouer(s, composee("tuteur", 9302)).players[0].hand.map((c) => c.card.name)).toEqual(["Liée d'avant"]);
  });
});

describe("simulation : mêmes viviers qu'en partie", () => {
  it("la carte liée hors deck est rangée à part, pas dans le vivier d'alliance", () => {
    const spectre = horsDeck("Spectre", { id: 9301 });
    const invocateur = carte("Invocateur", {
      id: 9303,
      capabilities: [{ uid: "cx_0", trigger: "on_play", effectKind: "immediate", abilityId: "_composed", composed: { content: "invocation", cardId: 9301 } }] as never,
    });
    const v = viviersDuMatch([carte("Soldat", { id: 9304 }), invocateur, spectre], new Set(), [[{ card: invocateur, quantity: 1 }], []], [null, null]);
    expect(v.allianceCardPool.some((c) => c.id === 9301)).toBe(false);
    expect(v.linkedCardPool.map((c) => c.id)).toEqual([9301]);
  });
});
