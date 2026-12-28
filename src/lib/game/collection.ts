import type { Card } from "./types";
import { estAllianceTransverse } from "@/lib/card-engine/constants";

/** Alliance neutre : ses cartes échappent déjà à la règle mono-alliance du deck
 *  builder (`DeckBuilder.tsx`), elles servent de liant à tous les decks. Les
 *  exclure du socle gratuit rendrait la construction d'un premier deck
 *  nettement plus dure sans rien rapporter. */
export const NEUTRAL_ALLIANCE = "Mercenaires";

/** Rareté du socle gratuit. Une carte sans rareté est traitée comme Commune,
 *  cohérent avec le reste du code (`DeckBuilder` autorise 3 exemplaires quand
 *  `rarity` est absente, et son filtre « expert » applique le même repli). */
export const FREE_RARITY = "Commune";

/** Droits du joueur vis-à-vis du catalogue. Objet plutôt que paramètres
 *  positionnels : trois booléens voisins s'intervertissent en silence, et le
 *  compilateur ne dirait rien. */
export interface OwnershipContext {
  /** Rôle privilégié : possède tout le catalogue.
   *  ⚠️ Les deux appelants ne s'accordent pas sur sa définition —
   *  `collection/page.tsx` compte `testeur` ET `admin`, `decks/builder/page.tsx`
   *  seulement `testeur`. Divergence PRÉEXISTANTE, laissée telle quelle : la
   *  corriger changerait ce qu'un admin voit dans le deck builder, ce qui n'est
   *  pas l'objet de ce changement. */
  ownsEverything: boolean;
  /** Cartes acquises personnellement : `user_collections` (dons admin) et
   *  `card_prints` (enchères, exemplaires numérotés). */
  collectedCardIds: ReadonlySet<number>;
  /** Compte créé AVANT le passage au modèle « une alliance offerte ». Conserve
   *  la règle d'origine — toute carte de set est à lui — pour qu'aucun deck
   *  existant ne devienne injouable. */
  legacyFullAccess: boolean;
  /** Alliance choisie à l'inscription. `null` tant qu'elle ne l'est pas : le
   *  joueur ne possède alors que sa collection personnelle et le neutre.
   *
   *  ⚠️ CONSERVÉ mais plus autoritaire : depuis la boutique d'alliances, c'est
   *  `unlockedAlliances` qui fait foi, et l'alliance offerte n'y est qu'une
   *  entrée parmi d'autres. Ce champ reste pour l'onboarding, qui écrit encore
   *  `profiles.starter_alliance`, et pour les profils dont la migration de la
   *  table n'a pas encore été jouée. */
  starterAlliance: string | null;
  /** TOUTES les alliances dont le joueur détient les communes : celle offerte à
   *  l'inscription ET celles achetées en boutique, lues dans
   *  `user_alliance_unlocks`.
   *
   *  OPTIONNELLE à dessein : un appelant qui ne l'a pas encore branchée retombe
   *  sur `starterAlliance`, et ne retire donc aucune carte. Un champ obligatoire
   *  aurait forcé chaque site de construction à écrire `new Set()`, c'est-à-dire
   *  exactement le contraire — plus aucune alliance. */
  unlockedAlliances?: ReadonlySet<string>;
  /** Option payante : les communes de TOUTES les alliances, définitivement. */
  allCommonsUnlocked: boolean;
}

/** Part sérialisable du contexte : ce qu'un Server Component lit dans
 *  `profiles` et transmet tel quel au composant client. Le rôle et la
 *  collection sont déjà passés séparément par les deux surfaces. */
export type Entitlements = Pick<
  OwnershipContext,
  "legacyFullAccess" | "starterAlliance" | "allCommonsUnlocked" | "unlockedAlliances"
>;

/** Profil PRÉSENT mais sans les colonnes du nouveau modèle : la migration n'est
 *  pas encore appliquée. On retombe sur la règle d'AVANT, pour que déployer le
 *  code sans la migration ne retire aucune carte à personne. */
export const LEGACY_ENTITLEMENTS: Entitlements = {
  legacyFullAccess: true,
  starterAlliance: null,
  allCommonsUnlocked: false,
  unlockedAlliances: new Set(),
};

/** Profil ABSENT — état anormal : le compte existe dans `auth.users` mais sa
 *  ligne `profiles` n'a jamais été créée (trigger en échec). Droits minimaux :
 *  seule la collection personnelle subsiste.
 *
 *  Le repli permissif était un vrai défaut : un compte cassé obtenait le
 *  CATALOGUE COMPLET, puisqu'aucune donnée ne venait le restreindre. Le plus
 *  permissif est le mauvais défaut face à l'inconnu — d'autant qu'ici l'anomalie
 *  se voyait d'autant moins qu'elle était généreuse. */
export const NO_PROFILE_ENTITLEMENTS: Entitlements = {
  legacyFullAccess: false,
  starterAlliance: null,
  allCommonsUnlocked: false,
  unlockedAlliances: new Set(),
};

/** Lit les droits depuis une ligne `profiles`.
 *
 *  Distingue deux absences que l'on confondait :
 *    • la LIGNE manque      ⇒ état cassé, droits minimaux ;
 *    • la COLONNE manque    ⇒ migration en attente, régime grand-père. */
export function entitlementsFromProfile(
  profile: {
    legacy_full_access?: boolean | null;
    starter_alliance?: string | null;
    all_commons_unlocked?: boolean | null;
  } | null | undefined,
  /** Alliances débloquées, lues dans `user_alliance_unlocks`. Omise ⇒ on retombe
   *  sur la seule alliance de départ : c'est le cas d'un appelant qui n'a pas
   *  encore été branché sur la table, et il ne doit RIEN perdre pour autant. */
  unlockedAlliances?: Iterable<string>,
): Entitlements {
  if (!profile) return NO_PROFILE_ENTITLEMENTS;
  if (profile.legacy_full_access == null) return LEGACY_ENTITLEMENTS;
  const starter = profile.starter_alliance ?? null;
  // L'alliance de départ est TOUJOURS incluse, même si la table ne la contient
  // pas encore : déployer le code avant la migration ne doit retirer aucune
  // carte à personne.
  const unlocked = new Set(unlockedAlliances ?? []);
  if (starter) unlocked.add(starter);
  return {
    legacyFullAccess: profile.legacy_full_access,
    starterAlliance: starter,
    allCommonsUnlocked: profile.all_commons_unlocked ?? false,
    unlockedAlliances: unlocked,
  };
}

/**
 * Une carte est-elle utilisable par ce joueur ?
 *
 * Modèle : à l'inscription le joueur choisit une alliance et en reçoit les
 * communes ; une option payante ouvre les communes de toutes les alliances. Les
 * raretés supérieures ne s'obtiennent que par la collection personnelle.
 *
 * Évaluation du plus permissif au plus restrictif. L'ordre est load-bearing :
 * la collection personnelle est testée AVANT toute restriction de rareté ou de
 * alliance, sinon une Légendaire remportée aux enchères deviendrait inutilisable.
 */
export function isCardOwned(card: Card, ctx: OwnershipContext): boolean {
  // Carte HORS DECK : elle ne se possède pas — pour aucun compte, admin et
  // testeur compris. Avant tout le reste, pour qu'aucun chemin ne la rende.
  if (card.deckable === false) return false;
  if (ctx.ownsEverything) return true;

  // Acquisition personnelle : enchères, dons admin, futurs boosters. Ce chemin
  // ignore délibérément rareté et alliance — il ne doit jamais se rétrécir.
  if (ctx.collectedCardIds.has(card.id)) return true;

  // Hors set : jamais distribuée, uniquement acquise (test ci-dessus).
  if (card.set_id == null) return false;

  // Grand-père : la règle d'avant le changement de modèle.
  if (ctx.legacyFullAccess) return true;

  if ((card.rarity ?? FREE_RARITY) !== FREE_RARITY) return false;

  if (ctx.allCommonsUnlocked) return true;

  const alliance = card.alliance ?? null;
  // Mercenaires et Universel : leurs communes appartiennent à tout le monde.
  if (estAllianceTransverse(alliance)) return true;
  if (alliance == null) return false;
  // `unlockedAlliances` contient l'alliance offerte ET les alliances achetées.
  // Le repli sur `starterAlliance` couvre les appelants pas encore branchés sur
  // la table : sans lui, un déploiement partiel retirerait son alliance au
  // joueur.
  if (ctx.unlockedAlliances?.has(alliance)) return true;
  return ctx.starterAlliance != null && alliance === ctx.starterAlliance;
}

export function filterOwnedCards(cards: Card[], ctx: OwnershipContext): Card[] {
  return cards.filter((card) => isCardOwned(card, ctx));
}
