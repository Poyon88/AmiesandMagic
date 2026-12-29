import { ROLES_SOLO } from "@/lib/solo/acces";
import {
  CARDS_DRAWN_PER_TURN,
  FIRST_PLAYER_HAND_SIZE,
  MAX_HAND_SIZE,
  MAX_MANA,
  MULLIGAN_TIMER_SECONDS,
  STARTING_HAND_SIZE,
  STARTING_MANA,
  TOURS_CHRONO_COURT,
  TOURS_INACTIFS_FORFAIT,
  TURN_TIMER_OPENING_SECONDS,
  TURN_TIMER_SECONDS,
} from "@/lib/game/constants";
import type { Chapitre, ContexteLivret } from "../livret";

const V1 = "2 Communes de sa faction et 1 Commune d'une autre faction de son alliance (celle-ci un cran plus chère)";
const V2 = "1 Commune de sa faction, 1 Commune d'une autre faction de son alliance, et 1 Commune d'une autre alliance de même alignement ou neutre (celle-ci un cran plus chère ; jamais de Mercenaires)";

function decouverte(ctx: ContexteLivret): string {
  if (ctx.decouverte === "off") return "";
  const offre =
    ctx.decouverte === "doc"
      ? `Selon le réglage en vigueur sur le site, l'offre est : soit ${V1} ; soit ${V2}.`
      : `L'offre : ${ctx.decouverte === 2 ? V2 : V1}.`;
  return `
**Découverte un tour sur deux.** À ses tours pairs (son 2e, son 4e, son 6e…), le joueur ne pioche pas : il fait une découverte, c'est-à-dire qu'il choisit 1 carte parmi 3. ${offre} La carte choisie est créée pour lui : son deck n'est pas entamé. Le coût des cartes proposées est tiré au hasard à chaque rang de découverte, et il est le même pour les deux joueurs à la même découverte (la 2e découverte de l'un et la 2e de l'autre). Si une alliance n'a qu'une seule faction, la case « autre faction » est remplacée par une 2e carte de la faction.
- Sans choix dans le délai, le joueur reçoit une des trois cartes au hasard.
- Tous les coûts de 1 à 10 sont possibles : rien ne garantit que la carte offerte soit jouable dans le tour. À 10, la carte « un cran plus chère » coûte 10 aussi.
- Si la faction n'a aucune carte au coût tiré, c'est le coût valide le plus proche qui est retenu (le moins cher en cas d'égalité).
- L'alliance et la faction de référence sont celles du héros ; à défaut, l'alliance puis la faction les plus représentées dans le deck, Mercenaires et cartes Universel exclus.
- Si aucune carte ne peut être offerte, le joueur pioche normalement.
`;
}

/** Paragraphe du mode « contre l'ordinateur ». Il n'entre dans le livret que
 *  lorsque le mode est ouvert à TOUS les joueurs (cf. src/lib/solo/acces.ts) :
 *  tant qu'il est réservé aux admins et testeurs, un joueur ne peut pas le voir. */
function contreLOrdinateur(): string {
  if (ROLES_SOLO !== "tous") return "";
  return `
**Partie contre l'ordinateur.** Depuis l'écran de jeu, « Jouer contre l'ordinateur » lance une partie d'entraînement : on choisit l'un de ses decks, puis l'adversaire parmi des decks prédéfinis (ou au hasard). Les règles sont celles d'une partie normale, à trois différences près : il n'y a aucun chrono (ni pour le tour, ni pour le mulligan, ni pour les choix), la partie ne rapporte rien (ni essence, ni victoire du jour) et elle n'entre dans aucune statistique. L'ordinateur ne voit ni la main ni le deck du joueur, sauf les cartes révélées par Espionnage. Une partie interrompue reprend au même point sur le même appareil.
`;
}

export const tour: Chapitre = {
  id: "tour",
  titre: "Mise en place et déroulement d'un tour",
  texte: (ctx) => `
**Qui commence.** Le premier joueur est désigné par le jeu. Commencer est un avantage, compensé de deux façons : le joueur qui commence en premier démarre avec une carte de moins, et celui qui commence en second reçoit une **Étincelle de mana** (+1 mana pour son premier tour).

**Main de départ et mulligan.** ${STARTING_HAND_SIZE} cartes pour le joueur en second, ${FIRST_PLAYER_HAND_SIZE} pour celui qui commence. Avant le premier tour, chacun peut remplacer autant de cartes de sa main qu'il le veut (mulligan), en ${MULLIGAN_TIMER_SECONDS} secondes ; passé ce délai, la sélection en cours est validée (tout garder si rien n'est sélectionné).

**Début de tour**, dans l'ordre :
1. le mana maximum du joueur augmente de 1 (plafond ${MAX_MANA}), puis son mana est entièrement rechargé. La partie commence à ${STARTING_MANA} mana ;
2. il pioche ${CARDS_DRAWN_PER_TURN} carte${ctx.decouverte === "off" ? "" : " — ou fait une découverte, voir plus bas"} ;
3. ses unités se « réveillent » : elles peuvent de nouveau attaquer et utiliser leur pouvoir activable.

**Pendant son tour**, le joueur joue autant de cartes que son mana le permet, attaque avec ses unités, utilise le pouvoir de son héros, dans l'ordre qu'il veut. Puis il passe la main (fin de tour).

**Chrono.** Un tour dure au plus ${TURN_TIMER_SECONDS} secondes ; à 0, le tour se termine. Les ${TOURS_CHRONO_COURT} premiers tours de chaque joueur sont plus courts : ${TURN_TIMER_OPENING_SECONDS} secondes.

**Inactivité.** Contre un autre joueur, celui qui laisse le chrono arriver à 0 pendant ${TOURS_INACTIFS_FORFAIT} de ses tours consécutifs sans avoir rien fait perd la partie. Jouer une carte, attaquer, utiliser un pouvoir, trancher un choix ou cliquer soi-même sur « Fin de tour » remet ce compte à zéro. Au début du tour décisif, un avertissement s'affiche ; il se renforce dans les dernières secondes. Cette règle ne s'applique pas contre l'ordinateur, où il n'y a pas de chrono.
${decouverte(ctx)}
**Main pleine.** La main contient au plus ${MAX_HAND_SIZE} cartes. Une carte piochée au-delà est perdue.

**Deck vide : la fatigue.** Un joueur qui doit piocher alors que son deck est vide subit des dégâts de fatigue : 1 la première fois, 2 la suivante, puis 3, et ainsi de suite.

**Fin de partie.** Un héros à 0 PV a perdu. Un joueur peut aussi concéder depuis les réglages (⚙).
${contreLOrdinateur()}`,
};
