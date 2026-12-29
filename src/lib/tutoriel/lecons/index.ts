import type { Lecon } from "../types";
import { TOUR_ET_MANA } from "./01-tour-et-mana";
import { JOUER_UNE_UNITE } from "./02-jouer-une-unite";
import { ATTAQUER } from "./03-attaquer";
import { ACTIONS } from "./04-actions";
import { HEROS } from "./05-heros";
import { PREMIERE_PARTIE } from "./06-premiere-partie";
import { ICONES } from "./07-icones";
import { DECLENCHEURS } from "./08-declencheurs";
import { SIGNES } from "./09-signes";
import { COMBAT } from "./10-combat";
import { AURAS } from "./11-auras";
import { CIMETIERE_ET_MAIN } from "./12-cimetiere-et-main";
import { OBJETS } from "./13-objets";
import { COUTS_ADDITIONNELS } from "./14-couts-additionnels";
import { COMPTEURS } from "./15-compteurs";
import { DECOUVERTE } from "./16-decouverte";
import { DECK } from "./17-deck";
import { FORGE_ESSENCE } from "./18-forge-essence";
import { ENCHERES } from "./19-encheres";
import { TOURNOIS } from "./20-tournois";
import { ABONNEMENT } from "./21-abonnement";

/** Toutes les leçons, dans l'ordre du sommaire. */
export const LECONS: Lecon[] = [
  TOUR_ET_MANA, JOUER_UNE_UNITE, ATTAQUER, ACTIONS, HEROS, PREMIERE_PARTIE,
  ICONES, DECLENCHEURS, SIGNES,
  COMBAT, AURAS, CIMETIERE_ET_MAIN,
  OBJETS, COUTS_ADDITIONNELS, COMPTEURS, DECOUVERTE, DECK,
  FORGE_ESSENCE, ENCHERES, TOURNOIS, ABONNEMENT,
];

export function leconParId(id: string): Lecon | undefined {
  return LECONS.find((l) => l.id === id);
}
