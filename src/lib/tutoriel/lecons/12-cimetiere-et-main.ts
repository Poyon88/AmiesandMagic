import { cond } from "../lecteur";
import type { Lecon } from "../types";

/** Leçon 12 — reprendre au cimetière (Rappel, Exhumation), préparer sa pioche (Divination). */
export const CIMETIERE_ET_MAIN: Lecon = {
  id: "cimetiere-et-main",
  chapitre: "capacites",
  titre: "Cimetière et main",
  resume: "Rappel, Exhumation, Divination : rien n'est perdu, rien n'est laissé au hasard.",
  mana: 5,
  cartes: {
    ramasseuse: { id: 888 },  // Ramasseuse de Rouages — Rappel 2
    compagne: { id: 295 },    // Compagne des Ancêtres — Exhumation 2
    eclaireur: { id: 569 },   // Éclaireur Elmrunner — Divination
    milice: { id: 208 },      // coût 1
    piquier: { id: 102 },     // coût 2
    reserve: { type: "creature", camp: "ordinateur", cout: 2 },
  },
  joueur: { main: ["ramasseuse", "compagne", "eclaireur"], cimetiere: ["milice", "piquier"], pioche: ["piquier", "milice", "piquier", "milice", "piquier", "milice"] },
  ordinateur: { main: ["reserve"], pioche: ["reserve", "reserve", "reserve", "reserve", "reserve", "reserve"] },
  ordinateurJoue: { 2: [{ jouer: "reserve" }] },
  etapes: [
    { id: "cimetiere", type: "bulle", ancre: "cimetiere",
      texte: "Voici ton cimetière : les unités tombées et les actions jouées y vont. Clique dessus pour voir ce qu'il contient. Deux de tes unités y reposent déjà." },
    { id: "rappel", type: "geste", geste: { action: "jouer", carte: "ramasseuse", sur: "milice" }, ancre: { carte: "ramasseuse" },
      effet: cond.enMain("milice"),
      texte: "{ramasseuse} a « Rappel 2 » : elle ramène dans ta main une carte du cimetière qui coûte 2 ou moins. Joue-la et choisis {milice}." },
    { id: "exhumation", type: "geste", geste: { action: "jouer", carte: "compagne", sur: "piquier" }, ancre: { carte: "compagne" },
      effet: cond.enVie("piquier"),
      texte: "{compagne} fait mieux, avec « Exhumation 2 » : l'unité choisie revient directement en jeu. Joue-la et choisis {piquier}." },
    { id: "x", type: "bulle", ancre: "plateau",
      texte: "Dans les deux cas, le chiffre est une limite de coût : plus il est grand, plus la carte reprise peut être puissante." },
    { id: "divination", type: "geste", geste: { action: "jouer", carte: "eclaireur" }, ancre: { carte: "eclaireur" },
      texte: "{eclaireur} a la Divination : tu vois les 3 premières cartes de ton deck et tu choisis celle qui reste dessus. Joue-le et choisis ta prochaine pioche." },
    { id: "fin", type: "geste", geste: { action: "fin-de-tour" }, ancre: "fin-de-tour",
      texte: "Tu sais ce que tu piocheras. Termine ton tour." },
    { id: "tour-adverse", type: "attente", jusqua: cond.monTour(3),
      texte: "Ton adversaire joue." },
    { id: "exercice", type: "exercice", objectif: cond.unitesEnJeu(5), ancre: "main",
      texte: "À toi : remets en jeu la carte que tu as rappelée. Aie cinq unités sur ton terrain.",
      solution: [{ action: "jouer", carte: "milice" }],
      indices: ["{milice} est revenue dans ta main tout à l'heure : il ne reste qu'à la jouer."] },
  ],
  conclusion: "Une unité tombée n'est pas toujours perdue, et ta pioche n'est pas toujours un hasard. Garde un œil sur ton cimetière : c'est une seconde main.",
};
