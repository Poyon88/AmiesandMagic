// Contrôle ce qu'un joueur peut utiliser : un bug fuite des cartes non possédées
// ou masque des cartes possédées. Fonctions pures.
//
// Depuis le passage au modèle « une alliance offerte », ce fichier couvre DEUX
// régimes qui coexistent en base :
//   • grand-père — comptes créés avant le changement, règle d'origine
//     (toute carte de set est à eux). Les tests correspondants sont des
//     NON-RÉGRESSIONS : si l'un tombe, des joueurs installés perdent des cartes
//     et leurs decks deviennent injouables ;
//   • nouveau modèle — communes de l'alliance choisie, option payante pour les
//     communes de toutes les alliances.
import { describe, expect, it } from "vitest";
import {
  isCardOwned,
  filterOwnedCards,
  entitlementsFromProfile,
  NEUTRAL_ALLIANCE,
  type OwnershipContext,
} from "./collection";
import type { Card } from "./types";

function card(
  id: number,
  setId: number | null,
  rarity: string | null = "Commune",
  alliance: string | null = "Elfes",
): Card {
  return { id, set_id: setId, rarity, alliance } as unknown as Card;
}

function ctx(over: Partial<OwnershipContext> = {}): OwnershipContext {
  return {
    ownsEverything: false,
    collectedCardIds: new Set<number>(),
    legacyFullAccess: false,
    starterAlliance: null,
    allCommonsUnlocked: false,
    ...over,
  };
}

describe("isCardOwned — rôle privilégié", () => {
  it("possède tout, y compris hors set et toutes raretés", () => {
    const c = ctx({ ownsEverything: true });
    expect(isCardOwned(card(1, null, "Légendaire", "Nains"), c)).toBe(true);
  });
});

describe("isCardOwned — collection personnelle", () => {
  it("une carte acquise est possédée QUELLE QUE SOIT sa rareté", () => {
    // Garantit que les enchères et les dons admin survivent au changement de
    // modèle : une Légendaire remportée doit rester utilisable.
    const c = ctx({ collectedCardIds: new Set([7]), starterAlliance: "Elfes" });
    expect(isCardOwned(card(7, 3, "Légendaire", "Nains"), c)).toBe(true);
  });

  it("une carte acquise est possédée même hors set", () => {
    const c = ctx({ collectedCardIds: new Set([8]) });
    expect(isCardOwned(card(8, null, "Rare", "Nains"), c)).toBe(true);
  });

  it("hors set et non acquise : pas possédée", () => {
    expect(isCardOwned(card(9, null), ctx({ starterAlliance: "Elfes" }))).toBe(false);
  });
});

describe("isCardOwned — comptes grand-père (non-régression)", () => {
  it("garde l'accès à TOUTE carte de set, toutes raretés, toutes alliances", () => {
    const c = ctx({ legacyFullAccess: true });
    for (const rarity of ["Commune", "Peu Commune", "Rare", "Épique", "Légendaire"]) {
      expect(isCardOwned(card(1, 4, rarity, "Nains"), c)).toBe(true);
    }
  });

  it("n'obtient pas pour autant les cartes hors set", () => {
    expect(isCardOwned(card(2, null, "Commune"), ctx({ legacyFullAccess: true }))).toBe(false);
  });
});

describe("isCardOwned — nouveau modèle", () => {
  const elfe = ctx({ starterAlliance: "Elfes" });

  it("possède les communes de SON alliance", () => {
    expect(isCardOwned(card(1, 2, "Commune", "Elfes"), elfe)).toBe(true);
  });

  it("ne possède PAS les communes d'une autre alliance", () => {
    expect(isCardOwned(card(2, 2, "Commune", "Nains"), elfe)).toBe(false);
  });

  it("ne possède PAS une rareté supérieure, même dans sa propre alliance", () => {
    for (const rarity of ["Peu Commune", "Rare", "Épique", "Légendaire"]) {
      expect(isCardOwned(card(3, 2, rarity, "Elfes"), elfe)).toBe(false);
    }
  });

  it("possède les cartes neutres : elles échappent déjà à la règle mono-alliance", () => {
    expect(isCardOwned(card(4, 2, "Commune", NEUTRAL_ALLIANCE), elfe)).toBe(true);
  });

  it("une carte sans rareté compte comme Commune (repli du reste du code)", () => {
    expect(isCardOwned(card(5, 2, null, "Elfes"), elfe)).toBe(true);
  });

  it("sans alliance choisie : rien hormis le neutre", () => {
    const aucune = ctx();
    expect(isCardOwned(card(6, 2, "Commune", "Elfes"), aucune)).toBe(false);
    expect(isCardOwned(card(7, 2, "Commune", NEUTRAL_ALLIANCE), aucune)).toBe(true);
  });
});

describe("isCardOwned — option « toutes les communes »", () => {
  const debloque = ctx({ starterAlliance: "Elfes", allCommonsUnlocked: true });

  it("ouvre les communes de toutes les alliances", () => {
    expect(isCardOwned(card(1, 2, "Commune", "Nains"), debloque)).toBe(true);
    expect(isCardOwned(card(2, 2, "Commune", "Morts-Vivants"), debloque)).toBe(true);
  });

  it("n'ouvre PAS les raretés supérieures — c'est bien l'offre « communes »", () => {
    expect(isCardOwned(card(3, 2, "Rare", "Nains"), debloque)).toBe(false);
    expect(isCardOwned(card(4, 2, "Légendaire", "Elfes"), debloque)).toBe(false);
  });

  it("n'ouvre pas les cartes hors set", () => {
    expect(isCardOwned(card(5, null, "Commune", "Nains"), debloque)).toBe(false);
  });
});

describe("filterOwnedCards", () => {
  it("ne garde que le possédé, en combinant socle d'alliance et acquisitions", () => {
    const cards = [
      card(1, 2, "Commune", "Elfes"),       // socle : son alliance
      card(2, 2, "Commune", "Nains"),       // autre alliance → non
      card(3, 2, "Rare", "Elfes"),          // rareté supérieure → non
      card(4, 2, "Légendaire", "Nains"),    // mais acquise → oui
      card(5, null, "Commune", "Elfes"),    // hors set → non
      card(6, 2, "Commune", NEUTRAL_ALLIANCE), // neutre → oui
    ];
    const owned = filterOwnedCards(
      cards,
      ctx({ starterAlliance: "Elfes", collectedCardIds: new Set([4]) }),
    );
    expect(owned.map((c) => c.id)).toEqual([1, 4, 6]);
  });
});

describe("entitlementsFromProfile — les deux absences ne se valent pas", () => {
  it("LIGNE absente ⇒ droits minimaux, surtout PAS l'accès complet", () => {
    // Régression : un compte dont le trigger a échoué existe dans auth.users
    // sans profil. Le repli permissif lui offrait tout le catalogue — l'anomalie
    // passait d'autant plus inaperçue qu'elle était généreuse.
    for (const vide of [null, undefined]) {
      const e = entitlementsFromProfile(vide);
      expect(e.legacyFullAccess).toBe(false);
      expect(e.starterAlliance).toBeNull();
      expect(e.allCommonsUnlocked).toBe(false);
    }
  });

  it("COLONNE absente ⇒ régime grand-père : déployer avant la migration ne retire rien", () => {
    expect(entitlementsFromProfile({}).legacyFullAccess).toBe(true);
  });

  it("profil complet ⇒ lu tel quel", () => {
    expect(
      entitlementsFromProfile({
        legacy_full_access: false,
        starter_alliance: "Nains",
        all_commons_unlocked: true,
      }),
    ).toEqual({
      legacyFullAccess: false,
      starterAlliance: "Nains",
      allCommonsUnlocked: true,
      // L'alliance de départ figure TOUJOURS parmi les débloquées, même sans
      // que la table soit fournie : déployer le code avant la migration ne doit
      // retirer aucune carte.
      unlockedAlliances: new Set(["Nains"]),
    });
  });

  it("les alliances ACHETÉES s'ajoutent à celle de départ", () => {
    const e = entitlementsFromProfile(
      { legacy_full_access: false, starter_alliance: "Nains", all_commons_unlocked: false },
      ["Elfes", "Humains"],
    );
    expect(e.unlockedAlliances).toEqual(new Set(["Nains", "Elfes", "Humains"]));
  });

  it("l'alliance de départ n'est pas perdue si la table ne la contient pas encore", () => {
    // Cas du déploiement partiel : le code lit la table, la migration n'a pas
    // encore recopié les alliances de départ.
    const e = entitlementsFromProfile(
      { legacy_full_access: false, starter_alliance: "Nains", all_commons_unlocked: false },
      [],
    );
    expect(e.unlockedAlliances).toEqual(new Set(["Nains"]));
  });

  it("un profil sans ligne ne donne accès qu'à la collection personnelle", () => {
    const c: OwnershipContext = {
      ownsEverything: false,
      collectedCardIds: new Set([42]),
      ...entitlementsFromProfile(null),
    };
    expect(isCardOwned(card(42, 2, "Légendaire", "Nains"), c)).toBe(true);  // acquise
    expect(isCardOwned(card(43, 2, "Commune", "Nains"), c)).toBe(false);    // rien d'autre
  });
});
