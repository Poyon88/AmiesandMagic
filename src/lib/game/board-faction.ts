// Héros, plateaux et dos de carte appartiennent à UNE faction et ne servent
// qu'aux decks de cette faction (règle du 2027-01-01 ; avant, un élément sans
// faction restait ouvert à toute son alliance).
//
// Seule exception : le décor NEUTRE (plateau ou dos sans alliance ni faction),
// proposé uniquement aux factions qui n'ont encore aucun plateau / aucun dos à
// elles. Il n'existe pas de héros neutre.
//
// Helpers purs, partagés par le constructeur de deck (sélecteurs et
// enregistrement) et par le contrôle des decks enregistrés.

/** Faction d'un deck : celle de son héros ; à défaut (pas encore de héros),
 *  l'unique faction de ses cartes. null = aucune faction établie. */
export function factionDuDeck(
  factionDuHeros: string | null | undefined,
  factionsDesCartes: Iterable<string>,
): string | null {
  if (factionDuHeros) return factionDuHeros;
  const factions = [...new Set(factionsDesCartes)];
  return factions.length === 1 ? factions[0] : null;
}

type Decor = { faction?: string | null; alliance?: string | null };

/** Décor neutre : rattaché à rien, ni alliance ni faction. */
export function estNeutre(d: Decor): boolean {
  return !d.faction && !d.alliance;
}

/** Plateaux (ou dos) utilisables par un deck de `factionDeck`, parmi ceux que
 *  le joueur peut prendre : ceux de sa faction ; s'il n'y en a AUCUN, les
 *  neutres. Sans faction établie, rien. */
export function decorsPermis<T extends Decor>(disponibles: readonly T[], factionDeck: string | null): T[] {
  if (!factionDeck) return [];
  const deLaFaction = disponibles.filter((d) => d.faction === factionDeck);
  return deLaFaction.length > 0 ? deLaFaction : disponibles.filter(estNeutre);
}

/** Ce héros peut-il mener un deck de cette faction ? Un deck sans faction
 *  établie (aucune carte de faction) accepte tout héros de faction : c'est lui
 *  qui la fixera. */
export function herosPermis(factionDuHeros: string | null | undefined, factionDesCartes: string | null): boolean {
  if (!factionDuHeros) return false;
  return factionDesCartes == null || factionDuHeros === factionDesCartes;
}

/** Cette carte entre-t-elle dans un deck mené par un héros de `factionDuHeros` ?
 *  Les cartes sans faction (Mercenaires, Universel) entrent partout. */
export function cartePermise(factionDeLaCarte: string | null | undefined, factionDuHeros: string | null | undefined): boolean {
  return !factionDeLaCarte || !factionDuHeros || factionDeLaCarte === factionDuHeros;
}
