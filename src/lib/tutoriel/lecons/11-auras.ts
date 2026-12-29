import { cond } from "../lecteur";
import type { Lecon } from "../types";

/** Leçon 11 — bonus permanents et auras. Jouée avec des cartes des Royaumes
 *  Libres : une aura de Commandement ne profite qu'aux unités de son alliance. */
export const AURAS: Lecon = {
  id: "auras",
  chapitre: "capacites",
  titre: "Auras et bonus",
  resume: "Un bonus donné pour de bon, ou une aura qui s'éteint avec sa source.",
  mana: 3,
  cartes: {
    milice: { id: 208 },     // Milice villageoise — 2/1
    banniere: { id: 485 },   // Porte-Bannière de l'Ordre — Commandement
    ecuyer: { id: 2731 },    // Écuyer Shieldcross — Renforcement à l'entrée
    garde: { id: 100 },      // Garde-lame Vétéran — 4/3
    tueur: { type: "creature", camp: "ordinateur", cout: [2, 3], atkMin: 2 },
    reserve: { type: "creature", camp: "ordinateur", cout: 2 },
  },
  joueur: { main: ["banniere", "ecuyer"], plateau: ["milice"], pioche: ["garde", "milice", "garde", "milice", "garde", "milice"] },
  ordinateur: { main: ["reserve"], plateau: ["tueur"], pv: 3, pioche: ["reserve", "reserve", "reserve", "reserve", "reserve", "reserve"] },
  ordinateurJoue: { 2: [{ attaquer: "tueur", cible: "banniere" }] },
  etapes: [
    { id: "intro", type: "bulle", ancre: { carte: "milice" },
      texte: "Seule, {milice} ne pèse pas lourd. Mais une armée, ce sont des unités qui se renforcent les unes les autres. Il y a deux façons de le faire." },
    { id: "aura", type: "geste", geste: { action: "jouer", carte: "banniere" }, ancre: { carte: "banniere" },
      effet: cond.renforcee("milice"),
      texte: "La première : une aura. {banniere} a le Commandement, qui renforce les unités de son alliance tant qu'il est en jeu. Pose-le et regarde {milice}." },
    { id: "aura-note", type: "bulle", ancre: { carte: "milice" },
      texte: "Ses chiffres sont passés au vert. Retiens deux choses : une aura ne profite qu'aux unités qu'elle nomme, ici celles de la même alliance, et elle s'éteint avec sa source." },
    { id: "permanent", type: "geste", geste: { action: "jouer", carte: "ecuyer", sur: "milice" }, ancre: { carte: "ecuyer" },
      effet: cond.renforcee("milice"),
      texte: "La seconde : un bonus permanent. {ecuyer} a un Renforcement à l'entrée en jeu. Joue-le et désigne {milice} : ce bonus-là, elle le gardera." },
    { id: "fin", type: "geste", geste: { action: "fin-de-tour" }, ancre: "fin-de-tour",
      texte: "Termine ton tour. Ton adversaire a compris d'où vient ta force." },
    { id: "tour-adverse", type: "attente", jusqua: cond.et(cond.monTour(3), (etat, moi, cartes) => !etat.players.find((p) => p.id === moi)!.board.some((c) => c.card.id === cartes.banniere.id)),
      texte: "Il s'en prend à {banniere}." },
    { id: "eteinte", type: "bulle", ancre: { carte: "milice" },
      texte: "{banniere} est tombé, et son aura avec lui : {milice} a perdu ce bonus. Mais le Renforcement de {ecuyer}, lui, est resté. Protège tes porteurs d'aura." },
    { id: "exercice", type: "exercice", objectif: cond.victoire(), ancre: "heros-adverse",
      texte: "À toi : {milice} est assez forte pour en finir. Fais tomber le héros adverse.",
      solution: [{ action: "attaquer", avec: "milice", cible: "heros" }],
      indices: ["Le héros adverse n'a plus que 3 points de vie. Compare avec l'attaque de {milice}."] },
  ],
  conclusion: "Un bonus permanent suit l'unité jusqu'au bout ; une aura ne vaut que tant que sa source tient debout. En face, vise toujours le porteur d'aura.",
};
