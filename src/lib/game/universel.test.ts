// UNIVERSEL (2026-12-24) — le réservoir SANS FACTION : actions et objets que
// tout deck peut utiliser, sans quota ni alignement, et que les tirages
// proposent à tous les joueurs. Ce n'est pas une faction : pas de héros, pas
// d'achat, pas d'unité, et il ne compte pas dans l'identité du deck.
import { describe, expect, it } from "vitest";
import {
  FACTIONS, FACTION_UNIVERSELLE, alignementAEnregistrer, compteCommeMercenaire,
  estFactionTransverse, getEffectiveAlignment,
} from "@/lib/card-engine/constants";
import { refusUniteUniverselle, validateFactionClan } from "@/lib/validation/faction-clan";
import { STARTER_FACTION_IDS } from "@/lib/auth/starterFaction";
import { showcaseFactionSlugs, factionSlug } from "./faction-slug";
import { isCardOwned, type OwnershipContext } from "./collection";
import { deckPlayability } from "./deckPlayability";
import { identiteDuDeck } from "./decouverte";
import { estAjoutableAuDeck } from "./deck-rules";
import { selectionFactionsFor } from "./match-setup";
import { factionsDuMatch } from "@/lib/sim/match-pools";
import { applyAction, getFaveurCard, getMagicalSelectionCards, getSelectionCards, selectionCardsForKeyword } from "./engine";
import { mkCard, mkInstance, mkState } from "./test-harness";
import type { Card, GameState, SpellKeywordInstance, TokenTemplate } from "./types";

const U = FACTION_UNIVERSELLE;

const droits = (over: Partial<OwnershipContext> = {}): OwnershipContext => ({
  ownsEverything: false, collectedCardIds: new Set<number>(), legacyFullAccess: false,
  starterFaction: null, unlockedFactions: new Set<string>(), allCommonsUnlocked: false, ...over,
});
const carte = (id: number, over: Partial<Card> = {}) =>
  ({ id, set_id: 1, rarity: "Commune", faction: U, card_type: "spell", ...over }) as unknown as Card;

describe("définition", () => {
  it("est une entrée du registre, transverse comme les Mercenaires, sans clan", () => {
    expect(FACTIONS[U]).toBeDefined();
    expect(FACTIONS[U].clans ?? []).toEqual([]);
    expect(estFactionTransverse(U)).toBe(true);
    expect(estFactionTransverse("Mercenaires")).toBe(true);
    expect(estFactionTransverse("Elfes")).toBe(false);
    expect(estFactionTransverse(null)).toBe(false);
  });

  it("n'a jamais d'alignement, quoi que l'auteur ait choisi", () => {
    for (const choisi of ["bon", "neutre", "maléfique", null]) {
      expect(alignementAEnregistrer(U, choisi)).toBeNull();
      expect(getEffectiveAlignment({ faction: U, card_alignment: choisi })).toBeNull();
    }
  });

  it("n'est ni une faction de départ, ni une faction en boutique, ni une page de faction", () => {
    expect(STARTER_FACTION_IDS).not.toContain(U);
    expect(showcaseFactionSlugs()).not.toContain(factionSlug(U));
  });

  it("passe la validation serveur, sans clan", () => {
    expect(validateFactionClan(U, null)).toEqual({ ok: true, faction: U, clan: null });
  });

  it("refuse une unité, accepte une action et un objet", () => {
    expect(refusUniteUniverselle(U, "creature")).toMatch(/actions et des objets/);
    expect(refusUniteUniverselle(U, "spell")).toBeNull();
    expect(refusUniteUniverselle(U, "item")).toBeNull();
    expect(refusUniteUniverselle("Elfes", "creature")).toBeNull();
    expect(refusUniteUniverselle("Mercenaires", "creature")).toBeNull();
  });
});

describe("deck", () => {
  it("ne compte pas dans le quota de Mercenaires", () => {
    expect(compteCommeMercenaire({ faction: U })).toBe(false);
  });

  it("une action entre dans un deck, un objet reste hors deck", () => {
    expect(estAjoutableAuDeck(carte(1))).toBe(true);
    expect(estAjoutableAuDeck(carte(2, { card_type: "item" }))).toBe(false);
  });

  it("ne devient jamais l'identité du deck, même majoritaire", () => {
    const deck = [
      { card: carte(1), quantity: 40 },
      { card: mkCard({ id: 2, faction: "Nains", clan: undefined }), quantity: 10 },
    ];
    expect(identiteDuDeck(deck)?.faction).toBe("Nains");
    expect(identiteDuDeck([{ card: carte(1), quantity: 50 }])).toBeNull();
  });
});

describe("possession", () => {
  it("une commune appartient à tous, même sans aucune faction", () => {
    expect(isCardOwned(carte(1), droits())).toBe(true);
    expect(isCardOwned(carte(1), droits({ starterFaction: "Elfes" }))).toBe(true);
  });

  it("une rare ne se possède qu'acquise carte par carte", () => {
    const rare = carte(2, { rarity: "Rare" });
    expect(isCardOwned(rare, droits({ allCommonsUnlocked: true }))).toBe(false);
    expect(isCardOwned(rare, droits({ collectedCardIds: new Set([2]) }))).toBe(true);
  });

  it("une rare manquante ne promet aucune faction à racheter", () => {
    const r = deckPlayability([carte(1), carte(2, { rarity: "Rare" })], droits());
    expect(r.playable).toBe(false);
    expect(r.missingCount).toBe(1);
    expect(r.missingFactions).toEqual([]);
  });
});

describe("vivier du match", () => {
  it("est chargé pour tout match, quel que soit l'alignement des decks", () => {
    for (const f of ["Elfes", "Humains", "Morts-Vivants"]) {
      const deck = [{ card: mkCard({ faction: f }), quantity: 1 }];
      expect(selectionFactionsFor(deck)).toContain(U);
      expect(factionsDuMatch([deck]).has(U)).toBe(true);
    }
  });
});

describe("tirages : proposé à tous", () => {
  const SOURCES = [{ faction: "Elfes" }, { faction: "Humains" }, { faction: "Morts-Vivants" }, { faction: "Mercenaires" }, null] as (Card | null)[];

  /** Vivier où la SEULE carte au coût 2 est Universel : toute offre à ce coût
   *  prouve qu'elle est éligible, sans dépendre d'un tirage. */
  function etat(type: "spell" | "creature" | "item"): GameState {
    const s = mkState();
    const potion = mkCard({ id: 800, name: "Fiole", card_type: type, mana_cost: 2, faction: U, rarity: "Commune", attack: null, health: null });
    s.factionCardPool = [potion];
    s.allSpellsPool = [potion];
    return s;
  }

  it("Sélection et Faveur la proposent à un deck bon, neutre, maléfique, ou sans alignement", () => {
    for (const source of SOURCES) {
      // Le vivier de Sélection et de Faveur est celui des unités : une carte
      // Universel y serait proposée si elle en était une (aucune n'existe).
      const s = etat("creature");
      expect(getSelectionCards(s, 2, source).map((c) => c.name), JSON.stringify(source)).toEqual(["Fiole"]);
      expect(getFaveurCard(s, 2, source)?.name, JSON.stringify(source)).toBe("Fiole");
    }
  });

  it("la Sélection d'actions la propose à tous", () => {
    for (const source of SOURCES) {
      expect(getMagicalSelectionCards(etat("spell"), 2, source).map((c) => c.name), JSON.stringify(source)).toEqual(["Fiole"]);
    }
  });

  it("Trésor donne un objet Universel à tous, même à une source maléfique ou bonne", () => {
    for (const source of SOURCES) {
      expect(selectionCardsForKeyword("tresor", etat("item"), 2, source as Card).map((c) => c.name), JSON.stringify(source)).toEqual(["Fiole"]);
    }
  });

  it("l'alignement propre reste prioritaire : au plus un Universel sur trois quand il a de quoi remplir", () => {
    const s = mkState();
    s.factionCardPool = [
      ...[1, 2, 3, 4].map((i) => mkCard({ id: 810 + i, name: `Elfe${i}`, mana_cost: 2, faction: "Elfes", rarity: "Commune" })),
      ...[1, 2, 3, 4].map((i) => mkCard({ id: 820 + i, name: `Fiole${i}`, mana_cost: 2, faction: U, rarity: "Commune" })),
    ];
    for (let i = 0; i < 30; i++) {
      s.players[0].mana = i;
      const offre = getSelectionCards(s, 2, { faction: "Elfes" });
      expect(offre).toHaveLength(3);
      expect(offre.filter((c) => c.faction === U).length).toBeLessThanOrEqual(1);
    }
  });
});

describe("jetons", () => {
  /** Jeton d'une race SANS faction (Bâtiments) : sa faction ne peut venir
   *  que de la carte qui le crée. */
  const jetonDe = (faction: string) => {
    const s = mkState();
    s.tokenTemplates = [{ id: 55, race: "Bâtiments", faction: null, clan: null, name: "Alambic", attack: 0, health: 2, image_url: null, keywords: [] }] as unknown as TokenTemplate[];
    const ci = mkInstance(mkCard({
      name: "Fiole d'essaim", card_type: "spell", attack: null, health: null, mana_cost: 1, faction,
      spell_keywords: [{ id: "convocation_simple" }] as SpellKeywordInstance[], convocation_token_id: 55,
    }));
    s.players[0].hand.push(ci);
    const apres = applyAction(s, { type: "play_card", cardInstanceId: ci.instanceId });
    expect(apres.players[0].board).toHaveLength(1);
    return apres.players[0].board[0];
  };

  it("un jeton né d'une carte de faction en hérite…", () => {
    expect(jetonDe("Elfes").card.faction).toBe("Elfes");
  });

  it("… mais un jeton né d'une carte Universel reste sans faction", () => {
    expect(jetonDe(U).card.faction).toBeUndefined();
  });
});
