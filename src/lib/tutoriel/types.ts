// TUTORIEL JOUABLE — le format d'une leçon.
//
// Une leçon est DÉCLARATIVE : quelles cartes, quel plateau de départ, quelles
// étapes. Le lecteur (`lecteur.ts`) la déroule en observant l'état de partie ;
// le plateau reste le vrai `GameBoard`, et le moteur le vrai moteur.
//
// Les cartes sont LUES EN DIRECT dans le catalogue : une leçon ne recopie ni
// coût ni statistiques. Elle désigne ses cartes par un NOM DE RÔLE (« petite »,
// « garde »…), que le serveur résout soit par critères dans l'alliance du
// joueur (`CritereCarte`), soit par identifiant (`{ id }`).
import type { Card, GameState } from "@/lib/game/types";

/** Choix d'une carte par critères, dans les COMMUNES jouables d'une alliance.
 *  À critères égaux, la carte la plus simple gagne (cf. `selection.ts`). */
export interface CritereCarte {
  type: "creature" | "spell";
  /** Alliance où chercher : celle du joueur, ou celle de l'ordinateur. */
  camp: "joueur" | "ordinateur";
  /** Coût en mana ; une liste donne un ordre de préférence (alliance sans
   *  commune simple à ce coût). */
  cout: number | number[];
  atkMin?: number; atkMax?: number;
  pvMin?: number; pvMax?: number;
}
export type ChoixCarte = CritereCarte | { id: number };

/** Mise en place d'un camp. Chaque entrée est un nom de rôle de `Lecon.cartes`. */
export interface MiseEnPlace {
  main: string[];
  /** Pioche, du DESSUS vers le dessous. */
  pioche: string[];
  /** Unités déjà en jeu, prêtes à attaquer. */
  plateau?: string[];
  /** Cartes déjà au cimetière. */
  cimetiere?: string[];
  pv?: number;
}

/** Où pointer la bulle : une zone du plateau, ou une carte par son rôle. */
export type Ancre =
  | "main" | "mana" | "fin-de-tour" | "attaque-generale" | "plateau" | "plateau-adverse"
  | "heros" | "heros-adverse" | "pioche" | "cimetiere" | "objets"
  | { carte: string; camp?: "joueur" | "ordinateur" };

/** Geste attendu du joueur pendant les rails. Un champ absent = indifférent. */
export type Geste =
  /** `sur` : la cible à désigner (rôle d'une unité en jeu), pour une action ciblée. */
  | { action: "jouer"; carte?: string; sur?: string; /** Unité alliée sacrifiée pour payer la carte. */ sacrifie?: string }
  | { action: "attaquer"; avec?: string; cible?: string | "heros" }
  | { action: "fin-de-tour" }
  | { action: "pouvoir" }
  /** Pouvoir activable d'une unité en jeu (icône orange). */
  | { action: "activer"; avec?: string; sur?: string | "heros" }
  /** Fixer un objet posé sur une unité alliée. */
  | { action: "equiper"; objet?: string; sur?: string };

export type Condition = (etat: GameState, joueurId: string, cartes: Record<string, Card>) => boolean;

interface EtapeBase {
  /** Identifiant stable dans la leçon : clé de traduction (`<lecon>.<id>`). */
  id: string;
  /** Réplique du mentor, en français (source des traductions). */
  texte: string;
  ancre?: Ancre;
}
export type Etape =
  /** Le mentor parle ; le joueur lit et passe à la suite. Le plateau est verrouillé. */
  | (EtapeBase & { type: "bulle" })
  /** Rails : UN geste est permis, tous les autres sont refusés. */
  | (EtapeBase & {
      type: "geste"; geste: Geste;
      /** Ce que le geste doit avoir produit pour que la suite de la leçon ait
       *  un sens. Jamais lu en jeu : c'est le vérificateur qui s'en sert, pour
       *  signaler une leçon qu'un changement de carte a faussée. */
      effet?: Condition;
    })
  /** Le plateau est verrouillé jusqu'à ce que la condition soit vraie (tour adverse…). */
  | (EtapeBase & { type: "attente"; jusqua: Condition })
  /** Exercice libre : tout est permis, la leçon se termine quand l'objectif est atteint. */
  | (EtapeBase & {
      type: "exercice"; objectif: Condition; indices?: string[];
      /** Une suite de gestes qui atteint l'objectif, quand il en existe une
       *  qui ne dépend pas de l'adversaire. Jouée par le vérificateur. */
      solution?: Geste[];
    });

/** Coup écrit d'avance pour l'ordinateur. */
export type CoupEcrit =
  | { jouer: string }
  | { attaquer: string; cible: string | "heros" };

export interface Lecon {
  id: string;
  chapitre: ChapitreId;
  titre: string;
  resume: string;
  /** Rôle → carte. */
  cartes: Record<string, ChoixCarte>;
  joueur: MiseEnPlace;
  ordinateur: MiseEnPlace;
  /** Mana maximal des deux camps au premier tour (1 par défaut). */
  mana?: number;
  /** Règle de la Découverte un tour sur deux, comme en partie ordinaire. Les
   *  autres leçons s'en passent : la pioche y est écrite d'avance. */
  decouverte?: boolean;
  etapes: Etape[];
  /** Coups de l'ordinateur par numéro de tour GLOBAL (le joueur joue les
   *  impairs, l'ordinateur les pairs). Un tour absent : il passe pendant les
   *  rails, et joue librement (bot du mode solo) pendant l'exercice. */
  ordinateurJoue?: Record<number, CoupEcrit[]>;
  /** Leçon SANS plateau : le mentor parle, étape par étape (toutes des
   *  bulles), puis renvoie vers une page du jeu. */
  sansPartie?: { lien: string; libelle: string };
  /** Réplique de fin. */
  conclusion: string;
}

export type ChapitreId = "premiers-pas" | "lire-une-carte" | "capacites" | "regles-avancees" | "le-site";

export const CHAPITRES: { id: ChapitreId; titre: string }[] = [
  { id: "premiers-pas", titre: "Premiers pas" },
  { id: "lire-une-carte", titre: "Lire une carte" },
  { id: "capacites", titre: "Capacités" },
  { id: "regles-avancees", titre: "Règles avancées" },
  { id: "le-site", titre: "Le site" },
];
