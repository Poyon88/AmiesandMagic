import { cond } from "../lecteur";
import type { Lecon } from "../types";

const DECK = ["un", "deux", "trois", "un", "quatre", "deux", "trois", "cinq", "un", "deux", "quatre", "trois", "deux", "un", "trois", "quatre"];
const DECK_ADVERSE = ["eDeux", "eUn", "eTrois", "eDeux", "eQuatre", "eUn", "eTrois", "eDeux", "eQuatre", "eUn", "eTrois", "eDeux", "eUn", "eTrois", "eQuatre", "eDeux"];

/** Leçon 6 — une vraie partie, du premier tour au dernier, contre un
 *  adversaire qui joue librement. Seul son héros est affaibli. */
export const PREMIERE_PARTIE: Lecon = {
  id: "premiere-partie",
  chapitre: "premiers-pas",
  titre: "Première partie guidée",
  resume: "Une partie entière contre un adversaire qui joue pour de bon.",
  cartes: {
    un: { type: "creature", camp: "joueur", cout: 1 },
    deux: { type: "creature", camp: "joueur", cout: 2 },
    trois: { type: "creature", camp: "joueur", cout: 3 },
    quatre: { type: "creature", camp: "joueur", cout: 4 },
    cinq: { type: "creature", camp: "joueur", cout: [5, 4, 3] },
    eUn: { type: "creature", camp: "ordinateur", cout: 1 },
    eDeux: { type: "creature", camp: "ordinateur", cout: 2 },
    eTrois: { type: "creature", camp: "ordinateur", cout: 3 },
    eQuatre: { type: "creature", camp: "ordinateur", cout: 4 },
  },
  joueur: { main: ["un", "deux", "trois"], pioche: DECK },
  ordinateur: { main: ["eUn", "eDeux", "eTrois", "eDeux"], pv: 15, pioche: DECK_ADVERSE },
  etapes: [
    { id: "regles", type: "bulle", ancre: "main",
      texte: "Cette fois, c'est une vraie partie. Tu commences : le premier joueur a 3 cartes en main, le second en a 4. Dans une partie ordinaire, tu pourrais d'abord échanger les cartes de départ qui ne te plaisent pas." },
    { id: "adversaire", type: "bulle", ancre: "heros-adverse",
      texte: "Ton adversaire joue librement et cherchera à te battre. Pour cette première fois, son héros n'a que 15 points de vie." },
    { id: "conseil", type: "bulle", ancre: "mana",
      texte: "Un conseil : dépense ton mana à chaque tour. Un cristal inutilisé est perdu, il ne s'ajoute pas au tour suivant." },
    { id: "exercice", type: "exercice", objectif: cond.victoire(), ancre: "heros-adverse",
      texte: "Gagne la partie : fais tomber le héros adverse à 0.",
      indices: [
        "Pose une unité à chaque tour, en dépensant le plus de mana possible.",
        "Une unité ennemie qui te menace vaut souvent la peine d'être éliminée ; sinon, frappe le héros.",
        "Mon pouvoir de héros t'attend dès que tu as du mana en trop.",
      ] },
  ],
  conclusion: "Ta première victoire ! Tu connais maintenant les bases. La suite te montrera comment lire les capacités de tes cartes.",
};
