// Le portrait d'un FACTION, entièrement dérivé du moteur.
//
// Ce module ne rend plus que le RATTACHEMENT d'une faction : son nom et les races
// qu'il accueille — deux faits que seul le moteur détient.
//
// Tout ce qui décrit sa MANIÈRE DE JOUER se mesure désormais sur les cartes :
// les capacités emblématiques (faction-signature.ts) et le penchant offensif /
// défensif (faction-stat-profile.ts). Les deux se lisaient auparavant dans
// l'intention déclarée du générateur — `likelyKeywords` et `statWeights` — et
// les deux s'en écartaient : jusqu'à 11,6 points pour le second.
//
// Module pur : aucune requête, aucun DOM. C'est ce qui le rend testable.

import { ALLIANCES } from "@/lib/card-engine/constants";

export interface FactionProfile {
  /** Nom canonique FR — c'est la clé de `vocab.factions` ET la valeur stockée
   *  dans `cards.faction`. */
  nom: string;
  /** Races que la faction accueille, dédoublonnées, dans l'ordre de déclaration.
   *  Une faction « transversal » (`appliesTo: "all"`) hérite de toute l'alliance. */
  races: string[];
}

/** Les factions d'une alliance, dans l'ordre de déclaration.
 *
 *  Un même faction est déclaré une fois PAR RACE qu'il accueille (La Combe Verte
 *  apparaît pour les Hobbits et pour les Hommes-Arbres). On le rend une seule
 *  fois, en réunissant ses races — sinon la page afficherait deux sections
 *  identiques. */
export function factionsOfAlliance(allianceId: string): FactionProfile[] {
  const alliance = ALLIANCES[allianceId];
  if (!alliance) return [];

  const parNom = new Map<string, { races: string[] }>();
  for (const groupe of alliance.factions ?? []) {
    for (const nom of groupe.names) {
      const entree = parNom.get(nom) ?? { races: [] };
      // « all » : la faction est transversal, il accueille toute l'alliance.
      const races = groupe.appliesTo === "all" ? alliance.races : [groupe.appliesTo];
      for (const r of races) if (!entree.races.includes(r)) entree.races.push(r);
      parNom.set(nom, entree);
    }
  }

  return [...parNom.entries()].map(([nom, { races }]) => ({ nom, races }));
}
