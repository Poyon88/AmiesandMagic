import { getAssignableRaces, getAllRaces, ALLIANCES, ALLIANCE_UNIVERSELLE, getAllClanNames } from '@/lib/card-engine/constants';

/** Universel ne contient que des actions et des objets : une UNITÉ y est
 *  refusée. Rend le message d'erreur, ou null si la carte est acceptable. */
export function refusUniteUniverselle(alliance: unknown, cardType: unknown): string | null {
  if (alliance === ALLIANCE_UNIVERSELLE && cardType === 'creature') {
    return 'Universel ne contient que des actions et des objets : une unité doit appartenir à une alliance.';
  }
  return null;
}

export type AllianceClanResult =
  | { ok: true; alliance: string | null; clan: string | null }
  | { ok: false; error: string };

export function validateAllianceClan(
  alliance: unknown,
  clan: unknown,
): AllianceClanResult {
  let f: string | null = null;
  if (typeof alliance === 'string' && alliance.trim()) {
    if (!(alliance in ALLIANCES)) return { ok: false, error: 'Alliance invalide' };
    f = alliance;
  } else if (alliance === null) {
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
  return { ok: true, alliance: f, clan: c };
}

export type RaceResult =
  | { ok: true; race: string | null }
  | { ok: false; error: string };

// Validates a race against the granular race list of the chosen alliance.
// If no alliance is provided, the race must belong to at least one alliance.
export function validateRace(race: unknown, alliance: string | null): RaceResult {
  if (race === null || race === undefined || (typeof race === 'string' && !race.trim())) {
    return { ok: true, race: null };
  }
  if (typeof race !== 'string') {
    return { ok: false, error: 'Race invalide' };
  }
  if (alliance) {
    const def = ALLIANCES[alliance];
    // Même liste que l'éditeur (getAssignableRaces) : races de l'alliance, pool
    // neutre des Mercenaires et races TRANSVERSES (Insectes). Sans cet accord,
    // l'éditeur proposait une race que le serveur refusait.
    if (!def || !getAssignableRaces(alliance).includes(race)) {
      return { ok: false, error: 'Race invalide pour cette alliance' };
    }
    return { ok: true, race };
  }
  if (!getAllRaces().includes(race)) return { ok: false, error: 'Race inconnue' };
  return { ok: true, race };
}

// Seconde race d'une unité bi-race : n'importe quelle race connue, toutes
// alliances confondues (un Dragon zombie croise deux alliances). Elle exige une
// race principale et doit en différer.
export function validateRace2(race2: unknown, race: string | null | undefined): RaceResult {
  const rc = validateRace(race2, null);
  if (!rc.ok || !rc.race) return rc;
  if (!race) return { ok: false, error: 'Seconde race sans race principale' };
  if (rc.race === race) return { ok: false, error: 'La seconde race doit différer de la première' };
  return rc;
}
