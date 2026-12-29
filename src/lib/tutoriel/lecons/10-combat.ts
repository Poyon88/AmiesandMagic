import { cond } from "../lecteur";
import type { Lecon } from "../types";

/** Leçon 10 — trois capacités qui changent un combat : Vol, Première Frappe, Poison. */
export const COMBAT: Lecon = {
  id: "combat",
  chapitre: "capacites",
  titre: "Capacités de combat",
  resume: "Vol, Première Frappe, Poison : choisir qui attaque quoi.",
  mana: 3,
  cartes: {
    zephyr: { id: 230 },       // Zéphyr Foudroyant — Vol
    piquier: { id: 102 },      // Jeune Piquier — Première Frappe
    eclaireur: { id: 77 },     // Éclaireur Empoisonné — Poison
    conscrit: { id: 2566 },    // Conscrit des Rizières — 1/2 Provocation
    colosse: { type: "creature", camp: "ordinateur", cout: [4, 3, 5], atkMin: 1, pvMin: 4 },
    reserve: { type: "creature", camp: "ordinateur", cout: 2 },
  },
  joueur: { main: [], plateau: ["zephyr", "piquier", "eclaireur"], pioche: ["zephyr", "piquier", "eclaireur", "zephyr", "piquier", "eclaireur"] },
  ordinateur: { main: ["reserve"], plateau: ["conscrit", "colosse"], pv: 6, pioche: ["reserve", "reserve", "reserve", "reserve", "reserve", "reserve"] },
  ordinateurJoue: { 2: [] },
  etapes: [
    { id: "mur", type: "bulle", ancre: { carte: "conscrit", camp: "ordinateur" },
      texte: "{conscrit} a la Provocation : tes unités doivent l'attaquer avant tout. Presque toutes, du moins." },
    { id: "vol", type: "geste", geste: { action: "attaquer", avec: "zephyr", cible: "heros" }, ancre: { carte: "zephyr" },
      effet: cond.herosAdverseBlesse(),
      texte: "{zephyr} a le Vol : il passe au-dessus des Provocations. Envoie-le droit sur le héros adverse." },
    { id: "premiere-frappe", type: "geste", geste: { action: "attaquer", avec: "piquier", cible: "conscrit" }, ancre: { carte: "piquier" },
      effet: cond.et(cond.adverseTombee("conscrit"), cond.enVie("piquier")),
      texte: "{piquier} a la Première Frappe : quand il attaque, il frappe d'abord, et sa cible ne riposte que si elle survit. Attaque {conscrit}." },
    { id: "indemne", type: "bulle", ancre: { carte: "piquier" },
      texte: "{conscrit} est tombé avant d'avoir pu rendre le coup : {piquier} n'a pas une égratignure. Sans la Première Frappe, il aurait été blessé en retour." },
    { id: "poison", type: "geste", geste: { action: "attaquer", avec: "eclaireur", cible: "colosse" }, ancre: { carte: "eclaireur" },
      effet: cond.adverseBlessee("colosse"),
      texte: "{eclaireur} est trop faible pour abattre {colosse}, mais il porte le Poison : une unité qu'il blesse perd ensuite 1 point de vie à chaque tour. Attaque." },
    { id: "fin", type: "geste", geste: { action: "fin-de-tour" }, ancre: "fin-de-tour",
      texte: "Le poison fera son œuvre. Termine ton tour." },
    { id: "tour-adverse", type: "attente", jusqua: cond.monTour(3),
      texte: "Regarde les points de vie de {colosse}." },
    { id: "exercice", type: "exercice", objectif: cond.victoire(), ancre: "heros-adverse",
      texte: "À toi : la voie est libre. Fais tomber le héros adverse.",
      solution: [{ action: "attaquer", avec: "zephyr", cible: "heros" }, { action: "attaquer", avec: "piquier", cible: "heros" }],
      indices: ["Il n'y a plus de Provocation en face : toutes tes unités peuvent viser le héros."] },
  ],
  conclusion: "Avant d'attaquer, lis les icônes des deux camps : une Provocation à contourner, une Première Frappe à craindre, un Poison à laisser agir.",
};
