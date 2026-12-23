// ACCÈS au mode « contre l'ordinateur ». Ouvert d'abord aux admins et aux
// testeurs, le temps de juger le niveau du bot ; pour l'ouvrir à tous, passer
// `ROLES_SOLO` à "tous" — c'est le seul endroit à changer.
export const ROLES_SOLO: readonly string[] | "tous" = ["admin", "testeur"];

export function accesSolo(role: string | null | undefined): boolean {
  return ROLES_SOLO === "tous" || ROLES_SOLO.includes(role ?? "");
}

/** Identifiant de joueur de l'ordinateur dans l'état de partie. Ce n'est pas un
 *  compte : la partie solo ne touche jamais la base. */
export const BOT_ID = "ordinateur";
