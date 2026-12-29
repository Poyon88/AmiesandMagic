import { cond } from "../lecteur";
import type { Lecon } from "../types";

/** Leçon 5 — le héros et son pouvoir. Le joueur incarne son mentor : le
 *  pouvoir change d'une alliance à l'autre, les répliques le citent par son nom. */
export const HEROS: Lecon = {
  id: "heros",
  chapitre: "premiers-pas",
  titre: "Le héros et son pouvoir",
  resume: "Un pouvoir propre à chaque héros, une fois par tour, payé en mana.",
  mana: 6,
  cartes: {
    soldat: { type: "creature", camp: "joueur", cout: 2, atkMin: 2, pvMin: 2 },
    lame: { type: "creature", camp: "joueur", cout: 3, atkMin: 3 },
    renfort: { type: "creature", camp: "joueur", cout: 2 },
    ennemi: { type: "creature", camp: "ordinateur", cout: 2, atkMax: 3 },
    reserve: { type: "creature", camp: "ordinateur", cout: 3 },
  },
  joueur: { main: ["renfort"], plateau: ["soldat", "lame"], pioche: ["renfort", "renfort", "renfort", "renfort", "renfort", "renfort"] },
  ordinateur: { main: ["reserve"], plateau: ["ennemi"], pv: 10, pioche: ["reserve", "reserve", "reserve", "reserve", "reserve", "reserve"] },
  ordinateurJoue: { 2: [{ jouer: "reserve" }] },
  etapes: [
    { id: "portrait", type: "bulle", ancre: "heros",
      texte: "Ce portrait, c'est moi : le héros que tu incarnes. Sous le portrait, mes points de vie. Chaque héros a aussi un pouvoir qui lui est propre." },
    { id: "lire", type: "bulle", ancre: "heros",
      texte: "Le mien s'appelle « {pouvoir} » et coûte {pouvoirCout} mana : {pouvoirTexte} Un clic droit sur le portrait, ou un appui long, te le rappellera à tout moment." },
    { id: "utiliser", type: "geste", geste: { action: "pouvoir" }, ancre: "heros",
      effet: cond.pouvoirUtilise(),
      texte: "Utilise-le : clique sur mon portrait. S'il demande une cible, désigne-la ensuite." },
    { id: "une-fois", type: "bulle", ancre: "heros",
      texte: "Un pouvoir de héros ne sert qu'une fois par tour. Il reviendra au tour suivant, tant que tu as le mana pour le payer." },
    { id: "fin", type: "geste", geste: { action: "fin-de-tour" }, ancre: "fin-de-tour",
      texte: "Termine maintenant ton tour." },
    { id: "tour-adverse", type: "attente", jusqua: cond.monTour(3),
      texte: "Le héros adverse a son propre pouvoir, différent du mien." },
    { id: "exercice", type: "exercice", objectif: cond.victoire(), ancre: "heros-adverse",
      texte: "À toi : fais tomber le héros adverse. Tes unités, tes cartes et mon pouvoir sont à ta disposition.",
      indices: [
        "Mon pouvoir est de nouveau disponible : sers-t'en chaque tour où il t'aide.",
        "Pour gagner vite, envoie tes unités sur le héros adverse plutôt que sur ses unités.",
      ] },
  ],
  conclusion: "Ton héros n'est pas qu'une réserve de points de vie : son pouvoir revient à chaque tour. Pense à lui quand il te reste du mana.",
};
