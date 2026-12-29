// SOMMAIRE DU TUTORIEL — les leçons prévues, écrites ou non, et ce que
// rapporte chaque étape. Le serveur s'en sert pour refuser une étape inconnue
// et fixer les montants ; l'écran, pour dessiner le sommaire.
import { ESSENCE_TUTORIEL_CHAPITRE, ESSENCE_TUTORIEL_LECON } from "@/lib/economy/constants";
import { LECONS } from "./lecons";
import { CHAPITRES, type ChapitreId } from "./types";

export interface EntreeSommaire { id: string; chapitre: ChapitreId; titre: string }

/** Dans l'ordre du sommaire. Une leçon absente de `LECONS` est « à venir ». */
export const SOMMAIRE: EntreeSommaire[] = [
  { id: "tour-et-mana", chapitre: "premiers-pas", titre: "Le tour et le mana" },
  { id: "jouer-une-unite", chapitre: "premiers-pas", titre: "Jouer une unité" },
  { id: "attaquer", chapitre: "premiers-pas", titre: "Attaquer, défendre, viser le héros" },
  { id: "actions", chapitre: "premiers-pas", titre: "Les actions et le ciblage" },
  { id: "heros", chapitre: "premiers-pas", titre: "Le héros et son pouvoir" },
  { id: "premiere-partie", chapitre: "premiers-pas", titre: "Première partie guidée" },
  { id: "icones", chapitre: "lire-une-carte", titre: "Les icônes de capacité" },
  { id: "declencheurs", chapitre: "lire-une-carte", titre: "Les déclencheurs par la couleur" },
  { id: "signes", chapitre: "lire-une-carte", titre: "Les signes autour de l'icône" },
  { id: "combat", chapitre: "capacites", titre: "Capacités de combat" },
  { id: "auras", chapitre: "capacites", titre: "Auras et bonus" },
  { id: "cimetiere-et-main", chapitre: "capacites", titre: "Cimetière et main" },
  { id: "objets", chapitre: "regles-avancees", titre: "Objets et équipement" },
  { id: "couts-additionnels", chapitre: "regles-avancees", titre: "Coûts additionnels" },
  { id: "compteurs", chapitre: "regles-avancees", titre: "Compteurs de faction et emblèmes" },
  { id: "decouverte", chapitre: "regles-avancees", titre: "La Découverte" },
  { id: "deck", chapitre: "regles-avancees", titre: "Construire son deck" },
  { id: "forge-essence", chapitre: "le-site", titre: "L'essence et la forge" },
  { id: "encheres", chapitre: "le-site", titre: "Les enchères" },
  { id: "tournois", chapitre: "le-site", titre: "Les tournois et les tickets" },
  { id: "abonnement", chapitre: "le-site", titre: "L'abonnement" },
];

/** Ce que rapportent une leçon et un chapitre. Tous rapportent pareil, le
 *  chapitre de présentation du site compris (décision de Fab, 2026-12-29). */
export const essenceLecon = (_c: ChapitreId) => ESSENCE_TUTORIEL_LECON;
export const essenceChapitre = (_c: ChapitreId) => ESSENCE_TUTORIEL_CHAPITRE;

export const CHAPITRE_ORDONNE: ChapitreId = "premiers-pas";
export const etapeChapitre = (c: ChapitreId) => `chapitre:${c}`;
export const ETAPE_PASSE = `passe:${CHAPITRE_ORDONNE}`;

export const estEcrite = (id: string) => LECONS.some((l) => l.id === id);
const duChapitre = (c: ChapitreId) => SOMMAIRE.filter((e) => e.chapitre === c);

/** La leçon est-elle ouverte au joueur ? Le chapitre d'ouverture se suit dans
 *  l'ordre ; les autres s'ouvrent quand il est terminé ou passé. */
export function estOuverte(id: string, faites: ReadonlySet<string>): boolean {
  const entree = SOMMAIRE.find((e) => e.id === id);
  if (!entree || !estEcrite(id)) return false;
  const ouverture = duChapitre(CHAPITRE_ORDONNE);
  if (entree.chapitre !== CHAPITRE_ORDONNE) {
    return faites.has(ETAPE_PASSE) || ouverture.every((e) => faites.has(e.id));
  }
  if (faites.has(ETAPE_PASSE)) return true;
  const rang = ouverture.findIndex((e) => e.id === id);
  return ouverture.slice(0, rang).every((e) => faites.has(e.id));
}

/** Étapes à inscrire quand `id` vient d'être terminée : la leçon, et son
 *  chapitre si c'était la dernière qui manquait. Un chapitre dont une leçon
 *  n'est pas encore écrite ne peut pas être achevé. */
export function etapesGagnees(id: string, faites: ReadonlySet<string>): { etape: string; essence: number }[] {
  const entree = SOMMAIRE.find((e) => e.id === id);
  if (!entree) return [];
  const gagnees = [{ etape: id, essence: essenceLecon(entree.chapitre) }];
  const chapitre = duChapitre(entree.chapitre);
  if (chapitre.every((e) => estEcrite(e.id) && (e.id === id || faites.has(e.id)))) {
    gagnees.push({ etape: etapeChapitre(entree.chapitre), essence: essenceChapitre(entree.chapitre) });
  }
  return gagnees;
}

/** Ce que rapporte le tutoriel entier. */
export const ESSENCE_TUTORIEL_TOTAL = SOMMAIRE.reduce((n, e) => n + essenceLecon(e.chapitre), 0) + CHAPITRES.reduce((n, c) => n + essenceChapitre(c.id), 0);
