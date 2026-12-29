import { cond } from "../lecteur";
import type { Lecon } from "../types";

/** Leçon 16 — la Découverte : un tour sur deux, choisir 1 carte parmi 3 au lieu de piocher. */
export const DECOUVERTE: Lecon = {
  id: "decouverte",
  chapitre: "regles-avancees",
  titre: "La Découverte",
  resume: "Un tour sur deux, tu ne pioches pas : tu choisis une carte parmi trois.",
  mana: 2,
  decouverte: true,
  cartes: {
    un: { type: "creature", camp: "joueur", cout: 1 },
    deux: { type: "creature", camp: "joueur", cout: 2 },
    reserve: { type: "creature", camp: "ordinateur", cout: 2 },
  },
  joueur: { main: ["un", "deux"], pioche: ["un", "deux", "un", "deux", "un", "deux"] },
  ordinateur: { main: ["reserve"], pioche: ["reserve", "reserve", "reserve", "reserve", "reserve", "reserve"] },
  etapes: [
    { id: "regle", type: "bulle", ancre: "pioche",
      texte: "Dans les leçons, tu as pioché une carte à chaque tour. Dans une partie ordinaire, c'est vrai un tour sur deux seulement. À ton 2e tour, ton 4e, ton 6e… tu fais une Découverte à la place." },
    { id: "offre", type: "bulle", ancre: "main",
      texte: "Une Découverte te propose 3 cartes Communes, et tu en gardes une. Elles viennent de ta faction et de factions voisines : pas de ton deck, qui reste intact." },
    { id: "cout", type: "bulle", ancre: "mana",
      texte: "Leur coût est tiré au sort, de 1 à 10 : rien ne dit que la carte choisie sera jouable tout de suite. Ce tirage est le même pour ton adversaire et toi : à votre 1re Découverte, vous recevez tous deux des cartes du même coût, à la 2e aussi, et ainsi de suite. Personne n'est avantagé par le sort." },
    { id: "fin", type: "geste", geste: { action: "fin-de-tour" }, ancre: "fin-de-tour",
      texte: "Voyons cela tout de suite. Termine ton tour sans rien jouer : ton prochain tour sera ton 2e, donc une Découverte." },
    { id: "tour-adverse", type: "attente", jusqua: cond.monTour(3),
      texte: "Ton adversaire joue. Lui aussi fera ses Découvertes." },
    { id: "exercice", type: "exercice", objectif: cond.et(cond.sansChoixEnAttente(), cond.mainAuMoins(3)),
      texte: "À toi : trois cartes te sont proposées. Lis-les, clic droit si besoin, et prends celle que tu veux.",
      indices: ["Clique sur une des trois cartes pour la prendre en main.", "Si tu ne choisis pas à temps en partie ordinaire, une des trois t'est donnée au hasard."] },
  ],
  conclusion: "Une pioche, une Découverte, une pioche, une Découverte : c'est le rythme d'une vraie partie. La Découverte est ta chance de trouver ce que ton deck ne t'a pas donné.",
};
