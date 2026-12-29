// Installation d'une leçon, telle que le serveur la renvoie
// (POST /api/tutoriel/setup) et que la page la pose dans le store.
import type { Card, HeroDefinition, TokenTemplate } from "@/lib/game/types";
import type { DecorSolo } from "@/lib/solo/installation";

export interface InstallationLecon {
  leconId: string;
  joueurId: string;
  alliance: string;
  /** Rôle → carte du catalogue, lue à l'instant. */
  cartes: Record<string, Card>;
  heros: { joueur: HeroDefinition | null; ordinateur: HeroDefinition | null };
  mentor: { nom: string; portrait: string | null; salut: string };
  viviers: {
    allianceCards: Card[]; allSpells: Card[]; mutationPool: Card[]; linkedCards: Card[];
    tokenTemplates: TokenTemplate[]; machineTemplates: Card[];
  };
  decor: DecorSolo;
}
