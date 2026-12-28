// Plateaux et dos de carte de faction : rattachés à une faction, ils ne s'utilisent
// que dans un deck de cette faction. Sans faction, ils restent ouverts à toute leur
// alliance. `plateauPermis` vaut pour les deux.
//
// Helpers purs, partagés par le sélecteur de plateau et la validation
// d'enregistrement du DeckBuilder.

/** Faction d'un deck : celui de son héros ; à défaut (héros sans faction, ou pas
 *  encore choisi), l'unique faction de ses cartes. null = aucune faction établi. */
export function factionDuDeck(
  factionDuHeros: string | null | undefined,
  factionsDesCartes: Iterable<string>,
): string | null {
  if (factionDuHeros) return factionDuHeros;
  const factions = [...new Set(factionsDesCartes)];
  return factions.length === 1 ? factions[0] : null;
}

/** Le plateau est-il utilisable dans un deck de cette faction ? */
export function plateauPermis(
  factionDuPlateau: string | null | undefined,
  factionDeck: string | null,
): boolean {
  return !factionDuPlateau || factionDuPlateau === factionDeck;
}
