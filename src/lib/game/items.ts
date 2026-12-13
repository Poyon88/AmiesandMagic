// OBJETS — prédicats et comptage de places partagés.
//
// Module minuscule et à part, pour la raison habituelle dans ce dépôt : la
// forge, l'éditeur et les composants de jeu ont besoin de ces réponses sans
// tirer `engine.ts` (un demi-mégaoctet) dans le bundle client.
//
// RÈGLE DU JEU, en une phrase : un joueur a au plus MAX_BOARD_SIZE unités ET,
// à part, au plus MAX_OBJETS_EN_JEU objets (règle du 2026-12-13 ; avant, huit
// places partagées). Un objet n'est une unité pour rien : ni attaquable, ni
// détruit par les effets qui visent les unités, et aucune aura ni aucun
// comptage ne le voit.

import type { Card, CardInstance, PlayerState } from "./types";
import { MAX_BOARD_SIZE, MAX_OBJETS_EN_JEU } from "./constants";

/** La carte est-elle un OBJET ? */
export function estUnObjet(card: Pick<Card, "card_type">): boolean {
  return card.card_type === "item";
}

/** La carte est-elle une UNITÉ, au sens de tout ce que le moteur fait subir au
 *  plateau (attaquer, cibler, compter, buffer, tuer) ?
 *
 *  Écrit en positif — `card_type === "creature"` — et non « tout sauf objet » :
 *  un sort n'est pas davantage une unité, et la forme positive reste juste si
 *  un quatrième type apparaît. */
export function estUneUnite(card: Pick<Card, "card_type">): boolean {
  return card.card_type === "creature";
}

/** Les objets en jeu d'un joueur. `items` est optionnel (parties en cours et
 *  instantanés d'avant les objets) : on rend toujours un tableau.
 *
 *  Prend le JOUEUR ENTIER, et non `Pick<PlayerState, "items">` : ce Pick n'a que
 *  des champs optionnels, donc le typage structurel l'aurait laissé accepter
 *  n'importe quel objet — un `GameState`, par exemple. C'est arrivé en test, et
 *  TypeScript n'a rien dit. */
export function objetsDe(p: PlayerState): CardInstance[] {
  return p.items ?? [];
}

/** Reste-t-il une place d'UNITÉ ? Les objets n'y comptent pas.
 *
 *  Points de comptage UNIQUES, avec `placeLibreObjet` : tous les tests de
 *  plafond du moteur passent par ces deux prédicats. Un test garde-fou
 *  (`items-socle.test.ts`) échoue si `MAX_BOARD_SIZE` ou `MAX_OBJETS_EN_JEU`
 *  est comparé à la main ailleurs dans la source. */
export function placeLibreUnite(p: PlayerState): boolean {
  return p.board.length < MAX_BOARD_SIZE;
}

/** Reste-t-il une place d'OBJET ? Équipés et libres comptent pareil. */
export function placeLibreObjet(p: PlayerState): boolean {
  return objetsDe(p).length < MAX_OBJETS_EN_JEU;
}

/** Reste-t-il de quoi mettre CETTE carte en jeu ? Un objet regarde le plafond
 *  d'objets, une unité celui des unités ; un sort ne réclame aucune place.
 *
 *  `unitesLiberees` : unités que le paiement de la carte fait quitter le
 *  plateau AVANT sa pose (sacrifice, repli). Elles ne libèrent que des places
 *  d'unité — aucun coût ne retire un objet. */
export function placeLibrePour(p: PlayerState, card: Pick<Card, "card_type">, unitesLiberees = 0): boolean {
  if (card.card_type === "item") return placeLibreObjet(p);
  if (card.card_type === "creature") return p.board.length - unitesLiberees < MAX_BOARD_SIZE;
  return true;
}

/** COÛT D'ÉQUIPEMENT, en mana. Null, négatif ou absent ⇒ gratuit. */
export function getEquipCost(card: Pick<Card, "equip_cost">): number {
  return Math.max(0, card.equip_cost ?? 0);
}

/** L'objet que porte cette créature, s'il y en a un.
 *
 *  Sens DÉRIVÉ du lien : la source de vérité vit sur l'objet
 *  (`equippedToInstanceId`). Balayer une poignée d'objets coûte moins cher que
 *  d'entretenir un second pointeur sur la créature — lequel se serait
 *  désynchronisé au premier chemin de retrait oublié. */
export function objetPorteParUnite(
  p: PlayerState,
  creatureInstanceId: string,
): CardInstance | undefined {
  return objetsDe(p).find(o => o.equippedToInstanceId === creatureInstanceId);
}

/** Bonus d'ATK et de PV qu'un objet confère à son porteur.
 *
 *  Ce sont les colonnes `attack` / `health` de la carte objet, réutilisées : ce
 *  que l'objet ajoute au combat. Nulles ⇒ 0, parce qu'un objet qui ne donne que
 *  des capacités est une carte légitime. */
export function bonusDObjet(item: CardInstance): { atk: number; pv: number } {
  return { atk: item.card.attack ?? 0, pv: item.card.health ?? 0 };
}

/** uid que prend une capacité composée d'objet une fois greffée sur son
 *  porteur. Déterministe : l'objet se regreffe à chaque recalcul, et un uid
 *  instable créerait un doublon par passe. Préfixé par l'instance de l'OBJET
 *  (et non par sa carte) pour que deux exemplaires du même objet, portés par
 *  deux créatures, ne se marchent pas dessus. */
export function uidCapaciteObjet(item: CardInstance, uidOrigine: string): string {
  return `obj_${item.instanceId}_${uidOrigine}`;
}

/** Nombre MAXIMUM d'objets qu'une unité peut porter — Maître d'arme compris
 *  (règle d'auteur du 2026-09-27 : avant, une unité en portait un seul et un
 *  Maître d'arme tous ceux de son contrôleur). */
export const MAX_OBJETS_PAR_UNITE = 2;

/** Objets portés par une créature, dans l'ordre de la table. */
export function objetsPortesPar(p: PlayerState, creatureInstanceId: string): CardInstance[] {
  return objetsDe(p).filter(o => o.equippedToInstanceId === creatureInstanceId);
}

/** La créature porte-t-elle MAÎTRE D'ARME ? Elle s'équipe d'elle-même, sans
 *  payer, des objets de son contrôleur — dans la limite de MAX_OBJETS_PAR_UNITE,
 *  les plus chers d'abord. Lu sur `keywords`, où toute capacité curée figure —
 *  ce module ne tire pas le moteur. */
export function estMaitreDArme(c: Pick<CardInstance, "card">): boolean {
  return (c.card.keywords as unknown as string[]).includes("maitre_darme");
}

/** Cette créature peut-elle recevoir `item` (en plus de ce qu'elle porte) ?
 *  Règle UNIQUE pour le moteur (equipItem), le store (cibles d'équipement) et le
 *  plateau (vignette cliquable) : une créature qui porte moins de
 *  MAX_OBJETS_PAR_UNITE objets — Maître d'arme compris. Pleine, elle n'est plus
 *  une cible ; rien n'est remplacé. Un objet déjà porté par cette même créature
 *  n'a nulle part où aller. */
export function peutRecevoirObjet(p: PlayerState, c: CardInstance, item: CardInstance): boolean {
  if (item.equippedToInstanceId === c.instanceId) return false;
  return objetsPortesPar(p, c.instanceId).length < MAX_OBJETS_PAR_UNITE;
}

/** Somme des bonus d'ATK / PV de TOUS les objets portés par une créature
 *  (MAX_OBJETS_PAR_UNITE au plus). */
export function bonusDesObjetsPortes(p: PlayerState, creatureInstanceId: string): { atk: number; pv: number } {
  let atk = 0, pv = 0;
  for (const o of objetsDe(p)) {
    if (o.equippedToInstanceId !== creatureInstanceId) continue;
    const b = bonusDObjet(o);
    atk += b.atk; pv += b.pv;
  }
  return { atk, pv };
}
