// CLANS — troisième niveau, après l'alliance et la faction.
//
// Dix clans par faction. Le clan est NARRATIF : il explique le nom des cartes
// (« Stratège Tianheng »), donne une identité à un groupe d'unités et nourrit
// l'univers. AUCUNE règle ne le lit : ni capacité, ni contrainte de deck. Seules
// les unités et les héros en portent un ; les actions et les jetons, jamais.
//
// Source : `clans.generated.json`, produit à partir de docs/CLANS-PAR-FACTION.md
// et de docs/noms/data/ (présentation de chaque clan, transcriptions).
//
// Un nom de clan NE SE TRADUIT PAS. Il s'écrit tel quel dans les langues à
// alphabet latin et en russe ; en chinois, japonais, coréen et arabe il suit la
// transcription fixée dans le registre, pour qu'une même carte ne soit jamais
// transcrite de deux façons.

import type { SafeT } from "@/i18n/config";
import registre from "./clans.generated.json";

export interface ClanDef {
  nom: string;
  /** Ce que le clan regroupe, en une phrase (français, source des traductions). */
  presentation: string;
  /** Écriture fixe du nom hors alphabet latin : zh, zh-TW, ja, ko, ar. */
  transcriptions: Record<string, string>;
}

export const CLANS_PAR_FACTION: Record<string, ClanDef[]> = registre;

const PAR_NOM: Map<string, ClanDef & { faction: string }> = new Map(
  Object.entries(CLANS_PAR_FACTION).flatMap(([faction, clans]) =>
    clans.map((c) => [c.nom, { ...c, faction }] as const)),
);

/** Les dix clans d'une faction, dans l'ordre du registre ; vide si la faction
 *  est inconnue ou absente (cartes sans faction : pas de clan). */
export function getClansForFaction(faction: string | null | undefined): string[] {
  return faction ? (CLANS_PAR_FACTION[faction] ?? []).map((c) => c.nom) : [];
}

export function isClanOfFaction(faction: string | null | undefined, clan: string | null | undefined): boolean {
  return !!clan && getClansForFaction(faction).includes(clan);
}

/** Faction à laquelle appartient un clan (les noms de clan sont uniques dans le jeu). */
export function getFactionOfClan(clan: string | null | undefined): string | null {
  return clan ? PAR_NOM.get(clan)?.faction ?? null : null;
}

/** Nom à AFFICHER : le nom lui-même, ou sa transcription fixe dans la langue. */
export function getClanDisplayName(clan: string | null | undefined, locale?: string | null): string {
  if (!clan) return "";
  return (locale && PAR_NOM.get(clan)?.transcriptions[locale]) || clan;
}

/** Présentation du clan, traduite si le catalogue la connaît (`vocab.clans.<nom>`). */
export function getClanPresentation(clan: string | null | undefined, t?: SafeT): string {
  if (!clan) return "";
  return t?.(`vocab.clans.${clan}`) ?? PAR_NOM.get(clan)?.presentation ?? "";
}

/** Validation d'écriture : un clan n'est accepté que s'il appartient à la faction. */
export function validateClan(faction: string | null | undefined, clan: string | null | undefined):
  { ok: true; clan: string | null } | { ok: false; error: string } {
  if (clan == null || clan === "") return { ok: true, clan: null };
  if (!faction) return { ok: false, error: "Clan sans faction" };
  if (!isClanOfFaction(faction, clan)) return { ok: false, error: "Clan inconnu de cette faction" };
  return { ok: true, clan };
}
