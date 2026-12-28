import { getAssignableRaces, getAllRaces, FACTIONS, FACTION_UNIVERSELLE, getAllClanNames } from '@/lib/card-engine/constants';

/** Universel ne contient que des actions et des objets : une UNITÉ y est
 *  refusée. Rend le message d'erreur, ou null si la carte est acceptable. */
export function refusUniteUniverselle(faction: unknown, cardType: unknown): string | null {
  if (faction === FACTION_UNIVERSELLE && cardType === 'creature') {
    return 'Universel ne contient que des actions et des objets : une unité doit appartenir à une alliance.';
  }
  return null;
}

export type FactionClanResult =
  | { ok: true; faction: string | null; clan: string | null }
  | { ok: false; error: string };

export function validateFactionClan(
  faction: unknown,
  clan: unknown,
): FactionClanResult {
  let f: string | null = null;
  if (typeof faction === 'string' && faction.trim()) {
    if (!(faction in FACTIONS)) return { ok: false, error: 'Alliance invalide' };
    f = faction;
  } else if (faction === null) {
    f = null;
  }
  let c: string | null = null;
  if (typeof clan === 'string' && clan.trim()) {
    if (!f) return { ok: false, error: 'Faction sans alliance' };
    const validClans = getAllClanNames(f);
    if (validClans.length > 0 && !validClans.includes(clan)) {
      return { ok: false, error: 'Faction invalide pour cette alliance' };
    }
    c = clan;
  } else if (clan === null) {
    c = null;
  }
  return { ok: true, faction: f, clan: c };
}

export type RaceResult =
  | { ok: true; race: string | null }
  | { ok: false; error: string };

// Validates a race against the granular race list of the chosen faction.
// If no faction is provided, the race must belong to at least one faction.
export function validateRace(race: unknown, faction: string | null): RaceResult {
  if (race === null || race === undefined || (typeof race === 'string' && !race.trim())) {
    return { ok: true, race: null };
  }
  if (typeof race !== 'string') {
    return { ok: false, error: 'Race invalide' };
  }
  if (faction) {
    const def = FACTIONS[faction];
    // Même liste que l'éditeur (getAssignableRaces) : races de la faction, pool
    // neutre des Mercenaires et races TRANSVERSES (Insectes). Sans cet accord,
    // l'éditeur proposait une race que le serveur refusait.
    if (!def || !getAssignableRaces(faction).includes(race)) {
      return { ok: false, error: 'Race invalide pour cette alliance' };
    }
    return { ok: true, race };
  }
  if (!getAllRaces().includes(race)) return { ok: false, error: 'Race inconnue' };
  return { ok: true, race };
}

// Seconde race d'une unité bi-race : n'importe quelle race connue, toutes
// factions confondues (un Dragon zombie croise deux factions). Elle exige une
// race principale et doit en différer.
export function validateRace2(race2: unknown, race: string | null | undefined): RaceResult {
  const rc = validateRace(race2, null);
  if (!rc.ok || !rc.race) return rc;
  if (!race) return { ok: false, error: 'Seconde race sans race principale' };
  if (rc.race === race) return { ok: false, error: 'La seconde race doit différer de la première' };
  return rc;
}
