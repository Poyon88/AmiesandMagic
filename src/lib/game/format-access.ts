// Formats ouverts et fermés.
//
// Un format inactif (`is_active = false`) est FERMÉ : absent de l'interface,
// ses decks sont figés (consultables, supprimables, ni modifiables ni
// jouables). Seuls les admins y gardent accès, pour préparer un événement
// avant de l'ouvrir depuis /admin/formats.
//
// Le vrai verrou est en base (supabase-migration-formats-fermes.sql) ; ce
// fichier ne sert qu'à faire dire la même chose à tous les écrans.

import type { DeckExtent, DeckMode, GameFormat } from "./types";

/** Formats qu'un écran peut PROPOSER : les ouverts pour un joueur, tous pour
 *  un admin. Ordre reçu conservé. */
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
