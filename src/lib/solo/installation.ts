// Installation d'une partie contre l'ordinateur, telle que le serveur la
// renvoie (POST /api/solo/setup) et que la page la pose dans le store.
import type { MatchSetup } from "@/lib/game/match-setup";
import type { ReglesDecouverte } from "@/lib/game/decouverte";

export interface DecorSolo {
  board: {
    image_url: string | null; image_url_wide: string | null; image_url_tall?: string | null; layout: string | null; graveyard_image_url: string | null;
    musiques: string[]; tendue: string | null; victoire: string | null; defaite: string | null;
  } | null;
  dosJoueur: string | null;
  dosOrdinateur: string | null;
}

export interface InstallationSolo {
  /** Identifiant de la partie : la graine et le premier joueur en dérivent
   *  (`seedForMatch`, `firstPlayerIndexForMatch`), comme pour une partie en ligne. */
  partieId: string;
  joueurId: string;
  deckId: number;
  adversaire: { deckId: number; nom: string; heros: string | null };
  /** Joueur 1 = l'humain, joueur 2 = l'ordinateur (`BOT_ID`). */
  setup: Omit<MatchSetup, "match">;
  regles: ReglesDecouverte;
  decor: DecorSolo;
}
