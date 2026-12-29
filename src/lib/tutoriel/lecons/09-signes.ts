import { cond } from "../lecteur";
import type { Lecon } from "../types";

/** Leçon 9 — les signes autour de l'icône : ✦ effet composé, A toutes les
 *  unités, S sur elle-même, icône barrée. C, « / » et bicolore sont dits. */
export const SIGNES: Lecon = {
  id: "signes",
  chapitre: "lire-une-carte",
  titre: "Les signes autour de l'icône",
  resume: "L'étincelle, le A, le S, l'icône barrée : ce que disent les petits signes.",
  mana: 7,
  cartes: {
    porteuse: { id: 2197 },      // Porteuse de Paniers — ✦ +1/+1 à une alliée, à l'entrée
    ceremoniaire: { id: 3575 },  // Cérémoniaire Blackhalo — Renforcement 2 « A », à l'entrée
    pousse: { id: 2200 },        // Jeune Pousse — Renforcement « S », fin de tour
    geolier: { id: 1043 },       // Geôlier Hexgate — Neutralisation, à l'entrée
    portier: { id: 1977 },       // Portier Doorward — 0/4 Provocation
    soldat: { type: "creature", camp: "joueur", cout: 2, atkMin: 2, pvMin: 2 },
    reserve: { type: "creature", camp: "ordinateur", cout: 2 },
  },
  joueur: { main: ["porteuse", "ceremoniaire", "pousse", "geolier"], plateau: ["soldat"], pioche: ["pousse", "porteuse", "pousse", "porteuse", "pousse", "porteuse"] },
  ordinateur: { main: ["reserve"], plateau: ["portier"], pioche: ["reserve", "reserve", "reserve", "reserve", "reserve", "reserve"] },
  etapes: [
    { id: "intro", type: "bulle", ancre: "main",
      texte: "Dernier détail de lecture : les petits signes posés sur une icône. Ils précisent sur qui la capacité agit." },
    { id: "etincelle", type: "geste", geste: { action: "jouer", carte: "porteuse", sur: "soldat" }, ancre: { carte: "porteuse" },
      effet: cond.renforcee("soldat"),
      texte: "Une étincelle ✦ en haut à droite : l'effet est fait sur mesure pour cette carte, et son texte exact est dans sa fiche. Joue {porteuse} et désigne {soldat}." },
    { id: "a", type: "geste", geste: { action: "jouer", carte: "ceremoniaire" }, ancre: { carte: "ceremoniaire" },
      effet: cond.renforcee("porteuse"),
      texte: "Un « A » en bas à gauche : pas de cible à choisir, la capacité touche TOUTES les unités d'un camp. Joue {ceremoniaire} et regarde tes rangs." },
    { id: "s", type: "geste", geste: { action: "jouer", carte: "pousse" }, ancre: { carte: "pousse" },
      texte: "Un « S » au même endroit : la capacité s'applique à l'unité qui la porte, et à elle seule. Pose {pousse}, qui se renforce elle-même à chaque fin de tour." },
    { id: "barree-avant", type: "bulle", ancre: { carte: "portier", camp: "ordinateur" },
      texte: "En face, {portier} a la Provocation : impossible d'atteindre le héros adverse tant qu'il est là." },
    { id: "barree", type: "geste", geste: { action: "jouer", carte: "geolier", sur: "portier" }, ancre: { carte: "geolier" },
      texte: "Joue {geolier} et désigne {portier} : sa Neutralisation rend muettes les capacités de sa cible." },
    { id: "barree-apres", type: "bulle", ancre: { carte: "portier", camp: "ordinateur" },
      texte: "L'icône de {portier} est barrée d'un trait rouge : sa Provocation ne compte plus, tant que {geolier} reste en jeu." },
    { id: "preuve", type: "geste", geste: { action: "attaquer", avec: "soldat", cible: "heros" }, ancre: "heros-adverse",
      effet: cond.herosAdverseBlesse(),
      texte: "La preuve : attaque le héros adverse avec {soldat}." },
    { id: "autres", type: "bulle",
      texte: "Trois autres signes existent. Un « C » : l'unité ne garde pas la capacité, elle la confère à une alliée. Une barre « / » entre deux effets : tu n'en joues qu'un, à ton choix. Une icône bicolore : la capacité n'agit que si ton deck ne contient aucune carte en double." },
    { id: "exercice", type: "exercice", objectif: cond.renforcee("pousse"), ancre: { carte: "pousse" },
      texte: "À toi : fais agir le « S » de {pousse}.",
      solution: [{ action: "fin-de-tour" }],
      indices: ["Son icône est verte : elle agit à la fin de ton tour."] },
  ],
  conclusion: "✦ pour un effet sur mesure, A pour tout un camp, S pour elle-même, un trait rouge quand la capacité est muette. Tu sais maintenant lire une carte en entier.",
};
