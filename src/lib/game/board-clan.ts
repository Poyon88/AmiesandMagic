// Plateaux de clan : un plateau rattaché à un clan ne s'utilise que dans un
// deck de ce clan. Un plateau sans clan reste ouvert à toute sa faction.
//
// Helpers purs, partagés par le sélecteur de plateau et la validation
// d'enregistrement du DeckBuilder.

/** Clan d'un deck : celui de son héros ; à défaut (héros sans clan, ou pas
 *  encore choisi), l'unique clan de ses cartes. null = aucun clan établi. */
export function clanDuDeck(
  clanDuHeros: string | null | undefined,
  clansDesCartes: Iterable<string>,
): string | null {
  if (clanDuHeros) return clanDuHeros;
  const clans = [...new Set(clansDesCartes)];
  return clans.length === 1 ? clans[0] : null;
}

/** Le plateau est-il utilisable dans un deck de ce clan ? */
export function plateauPermis(
  clanDuPlateau: string | null | undefined,
  clanDeck: string | null,
): boolean {
  return !clanDuPlateau || clanDuPlateau === clanDeck;
}
