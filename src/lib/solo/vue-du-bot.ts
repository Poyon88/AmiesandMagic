// VUE DU BOT — ce que l'ordinateur a le droit de savoir d'une partie.
//
// Le bot heuristique note un coup en l'appliquant sur une copie de l'état. Sur
// l'état RÉEL, il lirait donc la main adverse, l'ordre des deux decks et l'issue
// exacte des tirages (la RNG vit dans l'état). Contre un humain, ce serait
// tricher. `vueDuBot` fabrique une copie DÉTERMINISÉE où tout ce qu'un joueur
// ne voit pas est remplacé par un tirage plausible :
//
//   · main adverse : chaque carte non révélée (cf. Espionnage,
//     `CardInstance.revelee`) devient une carte tirée dans le vivier PUBLIC de
//     l'adversaire (son alliance, sa faction) ;
//   · deck adverse : même traitement, carte par carte ;
//   · deck du bot  : même contenu (il connaît sa liste), ordre remélangé ;
//   · RNG          : graine privée — l'issue d'un tirage est un échantillon.
//
// Les identifiants d'instance sont conservés : un coup choisi sur la vue reste
// jouable tel quel sur l'état réel. Le nombre de tirages consommés sur `rand`
// ne dépend que de données publiques (tailles de main et de deck, cartes
// révélées) : deux états qui ne diffèrent que par l'information cachée donnent
// la même vue (test : vue-du-bot.test.ts).
import type { Card, CardInstance, GameState, PlayerState } from "@/lib/game/types";
import { mkInstance } from "@/lib/game/test-harness";
import type { Rand } from "@/lib/sim/random-bot";
import { ALLIANCE_UNIVERSELLE } from "@/lib/card-engine/constants";

/** Carte de repli quand aucun vivier n'est chargé (tests, partie sans pool). */
const CARTE_INCONNUE = {
  id: -1, name: "?", mana_cost: 3, card_type: "creature", attack: 3, health: 3, effect_text: "",
  keywords: [], keyword_instances: null, spell_keywords: null, spell_effects: null, capabilities: null, image_url: null,
} as unknown as Card;

const viviersTries = new WeakMap<Card[], Card[]>();
function trie(pool: Card[]): Card[] {
  let t = viviersTries.get(pool);
  if (!t) { t = [...pool].sort((a, b) => a.id - b.id); viviersTries.set(pool, t); }
  return t;
}

/** Cartes que l'adversaire PEUT avoir, d'après ce qui est public : son alliance
 *  et sa faction (ceux de son deck, affichés par son héros). */
export function vivierPublic(state: GameState, adversaire: PlayerState): Card[] {
  const pool = trie(state.allianceCardPool ?? []).filter((c) => c.card_type === "creature" || c.card_type === "spell");
  const alliance = adversaire.identite?.alliance ?? adversaire.hero.heroDefinition?.alliance ?? null;
  const faction = adversaire.identite?.faction ?? adversaire.hero.heroDefinition?.faction ?? null;
  // Universel : tout deck peut en contenir, quelle que soit son alliance.
  const deAlliance = alliance ? pool.filter((c) => c.alliance === ALLIANCE_UNIVERSELLE || (c.alliance === alliance && (!faction || !c.faction || c.faction === faction))) : [];
  if (deAlliance.length) return deAlliance;
  return pool.length ? pool : [CARTE_INCONNUE];
}

/** Instance neuve d'une carte tirée, sous l'identifiant de la carte cachée :
 *  rien de l'instance d'origine (bonus de main, X figés…) ne passe. */
function inconnue(cachee: CardInstance, vivier: Card[], rand: Rand): CardInstance {
  const card = vivier[Math.floor(rand() * vivier.length)];
  return { ...mkInstance(card), instanceId: cachee.instanceId };
}

function melanger<T>(xs: T[], rand: Rand): T[] {
  for (let i = xs.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [xs[i], xs[j]] = [xs[j], xs[i]];
  }
  return xs;
}

/** Copie de `state` où l'information cachée à `botId` est tirée au hasard. */
export function vueDuBot(state: GameState, botId: string, rand: Rand): GameState {
  const iBot = state.players[0].id === botId ? 0 : 1;
  const bot = state.players[iBot];
  const adv = state.players[1 - iBot];
  const vivier = vivierPublic(state, adv);

  const advVue: PlayerState = {
    ...adv,
    hand: adv.hand.map((c) => (c.revelee ? c : inconnue(c, vivier, rand))),
    deck: adv.deck.map((c) => inconnue(c, vivier, rand)),
  };
  // Tri par identifiant AVANT le mélange : le résultat ne dépend plus de
  // l'ordre réel du deck, seulement de son contenu.
  const botVue: PlayerState = {
    ...bot,
    deck: melanger([...bot.deck].sort((a, b) => (a.instanceId < b.instanceId ? -1 : a.instanceId > b.instanceId ? 1 : 0)), rand),
  };
  const players = (iBot === 0 ? [botVue, advVue] : [advVue, botVue]) as [PlayerState, PlayerState];
  return { ...state, players, rngState: Math.floor(rand() * 4294967296) | 0 };
}
