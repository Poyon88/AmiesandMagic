// POSITIONNEMENT — la place d'une unité sur le plateau de son propriétaire.
//
// Une seule définition, lue par le moteur (recalculateAuras) et par le halo
// (threshold-glow) : les deux doivent dire la même chose.
//
// Le plateau est une liste ordonnée, affichée de gauche à droite pour les DEUX
// joueurs (aucun plateau n'est inversé à l'écran) : l'indice 0 est la gauche.

export type Position = "gauche" | "droite" | "centre";

export const POSITIONS: readonly Position[] = ["gauche", "centre", "droite"];

/** Position par défaut d'un Positionnement qui n'en écrit pas. */
export const POSITION_PAR_DEFAUT: Position = "gauche";

export function positionValide(v: unknown): Position {
  return v === "droite" || v === "centre" || v === "gauche" ? v : POSITION_PAR_DEFAUT;
}

/** L'unité d'indice `index`, sur un plateau de `taille` unités, tient-elle la
 *  `position` ?
 *
 *  - gauche : la première ; droite : la dernière ;
 *  - centre : la place du milieu ; en nombre PAIR il n'y a pas de milieu,
 *    donc personne au centre (arbitrage de l'auteur, 2026-12-27 — auparavant
 *    les deux du milieu comptaient).
 *
 *  Une unité seule tient donc les trois positions à la fois. */
export function tientPosition(taille: number, index: number, position: Position): boolean {
  if (index < 0 || index >= taille) return false;
  if (position === "gauche") return index === 0;
  if (position === "droite") return index === taille - 1;
  return taille % 2 === 1 && index === (taille - 1) / 2;
}
