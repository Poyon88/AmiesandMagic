import { cond } from "../lecteur";
import type { Lecon } from "../types";

/** Leçon 4 — les actions. Jouée avec des actions de l'alliance UNIVERSELLE,
 *  que tout deck peut contenir : la leçon est la même pour chaque alliance. */
export const ACTIONS: Lecon = {
  id: "actions",
  chapitre: "premiers-pas",
  titre: "Les actions et le ciblage",
  resume: "Un effet immédiat, avec ou sans cible, puis la carte part au cimetière.",
  mana: 4,
  cartes: {
    foudre: { id: 3436 },      // Foudre en bouteille — Tempête 2
    sommeil: { id: 3434 },     // Sommeil de pierre des sentinelles — Entrave 2
    philtre: { id: 3425 },     // Philtre de la muraille tenue — Renforcement +1/+1
    elixir: { id: 3428 },      // Élixir du bélier hargneux — Renforcement +3/+3
    champion: { type: "creature", camp: "joueur", cout: 2, atkMin: 2, pvMin: 2 },
    renfort: { type: "creature", camp: "joueur", cout: 1 },
    faible: { type: "creature", camp: "ordinateur", cout: 1, pvMax: 2 },
    colosse: { type: "creature", camp: "ordinateur", cout: 4, atkMin: 3, pvMin: 4, pvMax: 6 },
    reserve: { type: "creature", camp: "ordinateur", cout: 2 },
  },
  joueur: { main: ["foudre", "sommeil", "philtre"], plateau: ["champion"], pioche: ["elixir", "renfort", "renfort", "renfort", "renfort", "renfort"] },
  ordinateur: { main: ["colosse"], plateau: ["faible"], pioche: ["reserve", "reserve", "reserve", "reserve", "reserve", "reserve"] },
  ordinateurJoue: { 2: [{ jouer: "colosse" }] },
  etapes: [
    { id: "quoi", type: "bulle", ancre: "main",
      texte: "Ces cartes à la pointe basse sont des actions. Une action n'a ni attaque ni points de vie : elle produit son effet tout de suite, puis part au cimetière." },
    { id: "sans-cible", type: "geste", geste: { action: "jouer", carte: "foudre" }, ancre: { carte: "foudre" },
      effet: cond.plateauAdverseVide(),
      texte: "Certaines actions agissent seules. Joue {foudre} : elle répartit 2 dégâts entre les unités ennemies." },
    { id: "resultat", type: "bulle", ancre: "cimetiere",
      texte: "L'unité ennemie est tombée, et ton action a rejoint ton cimetière. Une action ne sert qu'une fois." },
    { id: "fin", type: "geste", geste: { action: "fin-de-tour" }, ancre: "fin-de-tour",
      texte: "Garde tes autres actions pour plus tard, et termine ton tour." },
    { id: "tour-adverse", type: "attente", jusqua: cond.monTour(3),
      texte: "Ton adversaire fait entrer une unité bien plus dangereuse." },
    { id: "cible-ennemie", type: "geste", geste: { action: "jouer", carte: "sommeil", sur: "colosse" }, ancre: { carte: "colosse", camp: "ordinateur" },
      effet: cond.adverseParalysee("colosse"),
      texte: "D'autres actions demandent une cible. Clique sur {sommeil}, puis sur {colosse} : il sera paralysé pendant 2 tours et ne pourra plus attaquer." },
    { id: "cible-alliee", type: "geste", geste: { action: "jouer", carte: "philtre", sur: "champion" }, ancre: { carte: "champion" },
      effet: cond.renforcee("champion"),
      texte: "Une action peut aussi renforcer les tiens. Joue {philtre} sur {champion} : elle gagne +1 en attaque et +1 en points de vie." },
    { id: "chiffres", type: "bulle", ancre: { carte: "champion" },
      texte: "Vois ses chiffres : ils sont passés au vert, signe d'un bonus. Un chiffre rouge signale au contraire une valeur diminuée." },
    { id: "exercice", type: "exercice", objectif: cond.plateauAdverseVide(), ancre: { carte: "colosse", camp: "ordinateur" },
      texte: "À toi : débarrasse le terrain de {colosse}. Tu viens de piocher de quoi y arriver.",
      solution: [{ action: "jouer", carte: "elixir", sur: "champion" }, { action: "attaquer", avec: "champion", cible: "colosse" }],
      indices: [
        "{elixir} donne +3/+3 à une de tes unités. Compare ensuite son attaque aux points de vie de {colosse}.",
        "Joue {elixir} sur {champion}, puis attaque {colosse} avec elle.",
      ] },
  ],
  conclusion: "Les actions renversent un combat : éliminer, paralyser, renforcer. Lis toujours si elles demandent une cible, et laquelle.",
};
