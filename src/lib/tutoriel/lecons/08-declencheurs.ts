import { cond } from "../lecteur";
import type { Lecon } from "../types";

/** Leçon 8 — la couleur de l'icône dit QUAND la capacité agit. Cinq couleurs
 *  sont jouées (jaune, orange, rouge, vert, magenta), les autres sont dites. */
export const DECLENCHEURS: Lecon = {
  id: "declencheurs",
  chapitre: "lire-une-carte",
  titre: "Les déclencheurs par la couleur",
  resume: "Entrée en jeu, activation, attaque, mort, fin de tour : chaque moment a sa couleur.",
  mana: 4,
  cartes: {
    archere: { id: 312 },       // Jeune Archère — Impact 1 à l'entrée (jaune)
    tireur: { id: 2733 },       // Archer Brightmere — Impact 1 à l'activation (orange)
    distillateur: { id: 898 },  // Distillateur Pendlewick — Tempête 2 à la mort (rouge)
    pousse: { id: 2200 },       // Jeune Pousse — +1/+1 sur elle-même en fin de tour (vert)
    sentinelle: { id: 2913 },   // Sentinelle du col — Tempête 2 à l'attaque (magenta)
    epais: { type: "creature", camp: "ordinateur", cout: [4, 3, 5], atkMin: 2, pvMin: 5 },
    reserve: { type: "creature", camp: "ordinateur", cout: 2 },
  },
  joueur: { main: ["archere", "pousse"], plateau: ["tireur", "distillateur", "sentinelle"], pioche: ["pousse", "archere", "pousse", "archere", "pousse", "archere"] },
  ordinateur: { main: ["reserve"], plateau: ["epais"], pioche: ["reserve", "reserve", "reserve", "reserve", "reserve", "reserve"] },
  ordinateurJoue: { 2: [{ jouer: "reserve" }] },
  etapes: [
    { id: "couleurs", type: "bulle", ancre: "plateau",
      texte: "La couleur d'une icône te dit QUAND sa capacité agit. Le blanc, tu le connais : c'est permanent. Voyons les autres, une par une." },
    { id: "jaune", type: "geste", geste: { action: "jouer", carte: "archere", sur: "epais" }, ancre: { carte: "archere" },
      effet: cond.adverseBlessee("epais"),
      texte: "Jaune : à l'entrée en jeu. {archere} inflige 1 dégât en arrivant. Joue-la, puis désigne {epais}." },
    { id: "orange", type: "geste", geste: { action: "activer", avec: "tireur", sur: "epais" }, ancre: { carte: "tireur" },
      effet: cond.activee("tireur"),
      texte: "Orange : activation. C'est toi qui la déclenches, une fois par tour. Clique sur le bouton doré « Activer » au-dessus de {tireur}, puis désigne {epais}." },
    { id: "orange-note", type: "bulle", ancre: { carte: "tireur" },
      texte: "Une unité ne peut pas s'activer le tour où elle arrive, comme pour attaquer. Et c'est l'un ou l'autre : une unité qui s'est activée ne peut plus attaquer ce tour-ci, et une unité qui a attaqué ne peut plus s'activer." },
    { id: "rouge", type: "geste", geste: { action: "attaquer", avec: "distillateur", cible: "epais" }, ancre: { carte: "distillateur" },
      effet: cond.adverseBlessee("epais"),
      texte: "Rouge sombre : à la mort. {distillateur} ne survivra pas à ce combat, mais regarde ce qu'il laisse derrière lui. Attaque {epais} avec lui." },
    { id: "rouge-note", type: "bulle", ancre: "plateau-adverse",
      texte: "En tombant, il a répandu 2 dégâts sur les unités ennemies. Une icône rouge n'est pas une faiblesse : c'est un dernier coup." },
    { id: "vert", type: "geste", geste: { action: "jouer", carte: "pousse" }, ancre: { carte: "pousse" },
      texte: "Vert : à la fin de ton tour. Pose {pousse}, bien fragile pour l'instant." },
    { id: "fin", type: "geste", geste: { action: "fin-de-tour" }, ancre: "fin-de-tour",
      texte: "Termine ton tour et garde l'œil sur elle." },
    { id: "tour-adverse", type: "attente", jusqua: cond.monTour(3),
      texte: "{pousse} a grandi dès la fin de ton tour : son icône verte a joué." },
    { id: "magenta", type: "geste", geste: { action: "attaquer", avec: "sentinelle" }, ancre: { carte: "sentinelle" },
      texte: "Magenta : à l'attaque, avant les coups du combat. Attaque avec {sentinelle}, sur la cible de ton choix : elle répandra d'abord 2 dégâts chez l'ennemi." },
    { id: "autres", type: "bulle",
      texte: "Il en reste six, plus rares. Vert citron : quand l'unité est blessée sans mourir. Argent : au début de ton tour. Bleu : quand la carte revient en main. Cyan : quand tu la pioches. Ambre : une seule fois, quelques tours après l'arrivée. Violet : quand ton héros passe sous 15 points de vie." },
    { id: "aide", type: "bulle",
      texte: "Inutile de tout retenir : le bouton « Icônes et signes » de cette bulle te rappelle chaque couleur à tout moment." },
    { id: "attention", type: "bulle", ancre: { carte: "tireur" },
      texte: "Avant de te laisser faire, un piège classique. Attaquer et activer sont deux gestes différents : glisser {tireur} sur une cible, ou cliquer dessus puis sur la cible, c'est une attaque. Son pouvoir orange, lui, ne part que par le bouton doré « Activer », au-dessus de la carte. L'erreur est vite arrivée, et elle coûte cher : une unité qui a attaqué ne peut plus s'activer ce tour-ci. Sois attentif." },
    { id: "exercice", type: "exercice", objectif: cond.activee("tireur"), ancre: { carte: "tireur" },
      texte: "À toi : fais jouer une icône orange une seconde fois.",
      solution: [{ action: "activer", avec: "tireur", sur: "heros" }],
      indices: ["{tireur} s'est réveillé avec ton tour : son pouvoir est de nouveau disponible.", "Si tu as attaqué avec {tireur} par mégarde, termine ton tour : son pouvoir reviendra au suivant.", "Clique sur le bouton doré « Activer » au-dessus de {tireur}, puis désigne une cible ennemie."] },
  ],
  conclusion: "Blanc permanent, jaune à l'entrée, orange quand tu l'actives, magenta à l'attaque, rouge à la mort, vert en fin de tour. Avec ces six-là, tu lis déjà presque toutes les cartes.",
};
