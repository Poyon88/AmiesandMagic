import { cond } from "../lecteur";
import type { Lecon } from "../types";

/** Leçon 3 — le combat : unité contre unité, unité contre héros. */
export const ATTAQUER: Lecon = {
  id: "attaquer",
  chapitre: "premiers-pas",
  titre: "Attaquer, défendre, viser le héros",
  resume: "Une attaque par tour, des dégâts échangés, et le héros adverse pour cible.",
  mana: 3,
  cartes: {
    // Assez solide pour survivre au combat même si une aura adverse s'en mêle.
    lame: { type: "creature", camp: "joueur", cout: [3, 4], atkMin: 3, pvMin: 4 },
    garde: { type: "creature", camp: "joueur", cout: 2, atkMin: 2, pvMin: 2 },
    renfort: { type: "creature", camp: "joueur", cout: 2 },
    renfortBis: { type: "creature", camp: "joueur", cout: 1 },
    faible: { type: "creature", camp: "ordinateur", cout: 1, atkMax: 2, pvMax: 2 },
    pillard: { type: "creature", camp: "ordinateur", cout: 2, atkMin: 1, atkMax: 3, pvMax: 3 },
    reserve: { type: "creature", camp: "ordinateur", cout: 3 },
  },
  joueur: { main: ["renfort"], plateau: ["lame", "garde"], pioche: ["renfortBis", "renfort", "renfortBis", "renfort", "renfortBis", "renfort"] },
  ordinateur: { main: ["reserve"], plateau: ["faible", "pillard"], pv: 7, pioche: ["reserve", "faible", "reserve", "faible", "reserve", "faible"] },
  ordinateurJoue: { 2: [{ attaquer: "pillard", cible: "heros" }] },
  etapes: [
    { id: "pretes", type: "bulle", ancre: "plateau",
      texte: "Tes deux unités sont prêtes. Chacune peut attaquer une fois par tour : soit une unité ennemie, soit le héros adverse." },
    { id: "frapper", type: "geste", geste: { action: "attaquer", avec: "lame", cible: "faible" }, ancre: { carte: "faible", camp: "ordinateur" },
      effet: cond.et(cond.adverseTombee("faible"), cond.enVie("lame")),
      texte: "Attaque {faible} avec {lame} : clique sur ton unité, puis sur sa cible." },
    { id: "echange", type: "bulle", ancre: { carte: "lame" },
      texte: "Dans un combat entre unités, chacune inflige son attaque à l'autre, en même temps. {faible} n'avait plus de points de vie : elle est partie au cimetière. {lame} a été blessée, et ses blessures restent." },
    { id: "heros", type: "geste", geste: { action: "attaquer", avec: "garde", cible: "heros" }, ancre: "heros-adverse",
      effet: cond.et(cond.herosAdverseBlesse(), cond.enVie("garde")),
      texte: "À présent, vise le héros adverse avec {garde}." },
    { id: "sans-riposte", type: "bulle", ancre: "heros-adverse",
      texte: "Un héros ne riposte pas : ton unité n'a rien subi, et il a perdu autant de points de vie qu'elle a d'attaque. C'est ainsi qu'on gagne une partie." },
    { id: "fin", type: "geste", geste: { action: "fin-de-tour" }, ancre: "fin-de-tour",
      texte: "Tes unités ont toutes attaqué. Termine ton tour." },
    { id: "tour-adverse", type: "attente", jusqua: cond.et(cond.monTour(3), cond.monHerosBlesse()),
      texte: "Attention : ton adversaire a les mêmes droits que toi." },
    { id: "blesse", type: "bulle", ancre: "heros",
      texte: "Il a préféré frapper ton héros plutôt que tes unités. C'est un choix à faire à chaque attaque : éliminer une menace, ou rapprocher la victoire." },
    { id: "attaque-generale", type: "bulle", ancre: "attaque-generale",
      texte: "Souviens-toi du bouton aux épées croisées : il envoie toutes tes unités prêtes sur le héros adverse, l'une après l'autre. Pratique pour conclure." },
    { id: "exercice", type: "exercice", objectif: cond.victoire(), ancre: "heros-adverse",
      texte: "À toi de conclure : fais tomber le héros adverse à 0.",
      solution: [{ action: "attaquer", avec: "lame", cible: "heros" }, { action: "attaquer", avec: "garde", cible: "heros" }],
      indices: [
        "Tes unités se sont réveillées : elles peuvent de nouveau attaquer ce tour-ci.",
        "Rien ne t'oblige à attaquer les unités ennemies. Envoie tout sur le héros : le bouton aux épées croisées le fait d'un seul geste.",
      ] },
  ],
  conclusion: "Voilà le cœur du jeu : une attaque par unité et par tour, des coups échangés entre unités, et le héros adverse à abattre.",
};
