import { cond } from "../lecteur";
import type { Lecon } from "../types";

/** Leçon 7 — une icône par capacité, le chiffre accolé, la fiche de détail. */
export const ICONES: Lecon = {
  id: "icones",
  chapitre: "lire-une-carte",
  titre: "Les icônes de capacité",
  resume: "Une icône par capacité, son chiffre, et la fiche qui dit tout.",
  mana: 3,
  cartes: {
    conscrit: { id: 2566 }, // Conscrit des Rizières — Provocation
    ecuyer: { id: 6 },      // Écuyer Dawncrest — Bouclier
    roc: { id: 232 },       // Roc Ancien — Résistance 1
    brute: { type: "creature", camp: "ordinateur", cout: [2, 3], atkMin: 2, pvMin: 2 },
    reserve: { type: "creature", camp: "ordinateur", cout: 2 },
  },
  joueur: { main: ["conscrit", "ecuyer", "roc"], pioche: ["conscrit", "ecuyer", "roc", "conscrit", "ecuyer", "roc"] },
  ordinateur: { main: ["reserve"], plateau: ["brute"], pioche: ["reserve", "reserve", "reserve", "reserve", "reserve", "reserve"] },
  ordinateurJoue: { 2: [{ attaquer: "brute", cible: "conscrit" }] },
  etapes: [
    { id: "barre", type: "bulle", ancre: { carte: "conscrit" },
      texte: "Jusqu'ici, tes unités n'avaient que des chiffres. Regarde le bas de {conscrit} : cette petite icône est une capacité. Une carte porte une icône par capacité." },
    { id: "fiche", type: "bulle", ancre: { carte: "conscrit" },
      texte: "Tu n'as pas à les apprendre par cœur. Un clic droit sur la carte, ou un appui long, ouvre sa fiche : chaque capacité y est nommée et expliquée. Essaie." },
    { id: "provocation", type: "geste", geste: { action: "jouer", carte: "conscrit" }, ancre: { carte: "conscrit" },
      texte: "{conscrit} a la Provocation : tant qu'il est en jeu, l'adversaire doit l'attaquer avant tout le reste. Pose-le." },
    { id: "bouclier", type: "geste", geste: { action: "jouer", carte: "ecuyer" }, ancre: { carte: "ecuyer" },
      texte: "{ecuyer} porte un Bouclier : il absorbe la première blessure qu'elle reçoit. Pose-la aussi." },
    { id: "blanc", type: "bulle", ancre: "plateau",
      texte: "Ces deux icônes sont blanches. Le blanc veut dire « permanent » : la capacité agit tant que l'unité est en jeu, sans que tu aies rien à faire." },
    { id: "fin", type: "geste", geste: { action: "fin-de-tour" }, ancre: "fin-de-tour",
      texte: "Termine ton tour, et regarde ce que la Provocation impose à ton adversaire." },
    { id: "tour-adverse", type: "attente", jusqua: cond.monTour(3),
      texte: "Il voudrait sans doute frapper ton héros…" },
    { id: "oblige", type: "bulle", ancre: "plateau",
      texte: "Il n'a pas eu le choix : la Provocation l'a forcé à frapper {conscrit}. Ton héros et {ecuyer} n'ont rien eu." },
    { id: "chiffre", type: "bulle", ancre: { carte: "roc" },
      texte: "Certaines icônes sont suivies d'un chiffre : c'est la valeur de la capacité sur cette carte. {roc} a « Résistance 1 » : chaque coup qu'il reçoit est réduit de 1." },
    { id: "exercice", type: "exercice", objectif: cond.enVie("roc"), ancre: { carte: "roc" },
      texte: "À toi : ouvre la fiche de {roc} pour lire sa capacité, puis pose-le sur le terrain.",
      solution: [{ action: "jouer", carte: "roc" }],
      indices: ["Clic droit sur la carte pour sa fiche ; glisse-la ensuite sur le terrain, ou double-clique."] },
  ],
  conclusion: "Une icône par capacité, un chiffre quand elle a une valeur, et la fiche pour tout lire. Reste à comprendre leurs couleurs.",
};
