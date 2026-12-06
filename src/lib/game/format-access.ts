// Formats ouverts et fermés.
//
// Un format inactif (`is_active = false`) est FERMÉ : il ne se joue pas — ni
// bouton sur « Jouer », ni file d'attente (verrou en base,
// supabase-migration-formats-fermes.sql ; admins exemptés).
//
// Fermé ne veut pas dire inconstructible : le format de COMPÉTITION reste
// proposé au deck builder, marqué « non disponible actuellement », pour qu'un
// joueur prépare son deck avant l'ouverture. Les autres formats fermés (les
// Étendus) ne sont proposés à personne d'autre qu'aux admins.

import type { DeckExtent, DeckMode, GameFormat } from "./types";

/** Formats de compétition : fermés hors événement, mais constructibles. */
export const FORMATS_DE_COMPETITION: readonly string[] = ["classique-standard"];

/** Formats dans lesquels on peut CONSTRUIRE un deck : les ouverts et ceux de
 *  compétition pour un joueur, tous pour un admin. Ordre reçu conservé. */
export function formatsConstructibles<F extends Pick<GameFormat, "is_active" | "code">>(
  formats: readonly F[],
  isAdmin: boolean,
): F[] {
  return isAdmin
    ? [...formats]
    : formats.filter((f) => f.is_active || FORMATS_DE_COMPETITION.includes(f.code));
}

/** Formats qu'on peut JOUER : les ouverts pour un joueur, tous pour un admin.
 *  Ordre reçu conservé. */
export function formatsProposes<F extends Pick<GameFormat, "is_active">>(
  formats: readonly F[],
  isAdmin: boolean,
): F[] {
  return isAdmin ? [...formats] : formats.filter((f) => f.is_active);
}

/** Vrai si le format est fermé POUR CE JOUEUR. Un format absent de la liste
 *  (deck sans format, format supprimé) n'est pas « fermé ». */
export function formatEstFerme(
  formatId: number | null | undefined,
  formats: readonly Pick<GameFormat, "id" | "is_active">[],
  isAdmin: boolean,
): boolean {
  if (isAdmin || formatId == null) return false;
  const f = formats.find((ff) => ff.id === formatId);
  return f != null && !f.is_active;
}

/** Modes proposés par une liste de formats, dans l'ordre d'affichage : Expert,
 *  le mode du jeu, d'abord. */
export function modesProposes(formats: readonly Pick<GameFormat, "code">[]): DeckMode[] {
  return (["expert", "classique"] as const).filter((m) =>
    formats.some((f) => f.code.startsWith(`${m}-`)),
  );
}

/** Étendues proposées par une liste de formats, dans l'ordre d'affichage. */
export function etenduesProposees(formats: readonly Pick<GameFormat, "code">[]): DeckExtent[] {
  return (["standard", "etendu"] as const).filter((x) =>
    formats.some((f) => f.code.endsWith(`-${x}`)),
  );
}
