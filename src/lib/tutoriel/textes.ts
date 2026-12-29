// TEXTES DU TUTORIEL. Le français est écrit dans les leçons (et ci-dessous pour
// l'habillage) : c'est la source. `npm run tutoriel:textes` le recopie dans
// messages/fr.json sous `lecons.*` (cf. catalogue.ts), d'où le pipeline de
// traduction le porte dans les autres langues. Une clé absente d'une langue
// retombe sur le français écrit ici.
import type { Card } from "@/lib/game/types";

export const HABILLAGE = {
  suivant: "Suivant",
  indice: "Un indice",
  quitter: "Quitter la leçon",
  chargement: "Préparation de la leçon…",
  indisponible: "Cette leçon est momentanément indisponible.",
  erreur: "La leçon n'a pas pu être chargée.",
  sommaire: "Retour au sommaire",
  rejouer: "Rejouer la leçon",
  reussie: "Leçon terminée",
  perdue: "Ton héros est tombé",
  perdueTexte: "Ce n'est qu'un exercice : reprends la leçon, tu sais maintenant à quoi t'attendre.",
  choisirMentor: "Choisis ton mentor",
  choisirMentorTexte: "Un héros de l'alliance choisie te guidera. Ce choix ne change rien à ta collection.",
  ongletLecons: "Leçons jouables",
  sommaireIntro: "De courtes parties guidées par un héros de ton alliance. Chaque leçon terminée rapporte de l'essence, une seule fois ; tu peux les rejouer quand tu veux.",
  progression: "{faites} leçons sur {total}",
  essenceGagnee: "+{n} essence",
  jouer: "Jouer",
  rejouerCourt: "Rejouer",
  aVenir: "Bientôt",
  fermee: "Termine la leçon précédente",
  fermeeChapitre: "Termine d'abord « Premiers pas »",
  passer: "Je connais déjà les jeux de cartes",
  passerTexte: "Ouvre toutes les leçons sans suivre l'ordre. Elles restent jouables et récompensées.",
  suivante: "Leçon suivante",
  chapitreAcheve: "Chapitre achevé",
  aideMemoire: "Icônes et signes",
  aideCouleurs: "La couleur dit quand",
  aideSignes: "Les signes sur l'icône",
  fermer: "Fermer",
  precedent: "Précédent",
  terminer: "Terminer",
} as const;

/** Écran de bienvenue, proposé à la fin de l'inscription. */
export const BIENVENUE = {
  titre: "Ton armée t'attend",
  invitation: "Je suis {mentor}. Avant ta première bataille, laisse-moi te montrer comment on mène une armée : quelques parties courtes, à ton rythme.",
  recompense: "Le tutoriel entier rapporte {n} essence, de quoi forger une carte.",
  commencer: "Commencer la première leçon",
  plusTard: "Plus tard",
  retrouver: "Tu retrouveras les leçons à tout moment dans « Comment jouer ».",
} as const;

type Traducteur = { raw: (cle: string) => unknown; has: (cle: string) => boolean };

/** La traduction si elle existe, sinon le français d'origine.
 *
 *  Lue BRUTE (`t.raw`) : ces textes portent leurs propres repères — {archere},
 *  {mentor}, {n} — remplis par `remplir` / `avec`. Passés par le formateur de
 *  next-intl, ils seraient pris pour des arguments manquants. */
export function traduit(t: Traducteur, cle: string, fr: string): string {
  const complete = `lecons.${cle}`;
  if (!t.has(complete)) return fr;
  const brut = t.raw(complete);
  return typeof brut === "string" ? brut : fr;
}

/** Remplace {salut}, {mentor} et {rôle de carte} dans une réplique. */
export function remplir(texte: string, valeurs: Record<string, string>, cartes: Record<string, Card>, nomDe: (c: Card) => string): string {
  return texte.replace(/\{(\w+)\}/g, (tout, cle: string) => valeurs[cle] ?? (cartes[cle] ? nomDe(cartes[cle]) : tout));
}

/** Remplace {n}, {faites}… dans un texte d'habillage. */
export function avec(texte: string, valeurs: Record<string, string | number>): string {
  return texte.replace(/\{(\w+)\}/g, (tout, cle: string) => (cle in valeurs ? String(valeurs[cle]) : tout));
}
