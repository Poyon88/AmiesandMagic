import { cond } from "../lecteur";
import type { Lecon } from "../types";

/** Leçon 14 — payer autrement qu'en mana : points de vie, sacrifice ; les
 *  autres coûts (exil, défausse, repli, éveil, coût « ? ») sont dits. */
export const COUTS_ADDITIONNELS: Lecon = {
  id: "couts-additionnels",
  chapitre: "regles-avancees",
  titre: "Coûts additionnels",
  resume: "Certaines cartes se paient aussi en points de vie, en unités ou en cartes.",
  mana: 3,
  cartes: {
    golem: { id: 1864 },     // Golem de Braise — 1 mana + 3 PV
    javelot: { id: 297 },    // Javelot incandescent — 1 mana + 1 sacrifice, Impact
    recrue: { type: "creature", camp: "joueur", cout: 1 },
    renfort: { type: "creature", camp: "joueur", cout: 2 },
    cible: { type: "creature", camp: "ordinateur", cout: [2, 1], pvMax: 3 },
    reserve: { type: "creature", camp: "ordinateur", cout: 2 },
  },
  joueur: { main: ["golem", "javelot"], plateau: ["recrue"], pioche: ["renfort", "renfort", "renfort", "renfort", "renfort", "renfort"] },
  ordinateur: { main: ["reserve"], plateau: ["cible"], pioche: ["reserve", "reserve", "reserve", "reserve", "reserve", "reserve"] },
  ordinateurJoue: { 2: [{ jouer: "reserve" }] },
  etapes: [
    { id: "jetons", type: "bulle", ancre: { carte: "golem" },
      texte: "Regarde le coin en haut à droite de {golem} : ce jeton est un coût additionnel. La carte ne coûte qu'1 mana, mais elle réclame autre chose en plus." },
    { id: "pv", type: "geste", geste: { action: "jouer", carte: "golem" }, ancre: { carte: "golem" },
      effet: cond.et(cond.enVie("golem"), cond.monHerosBlesse()),
      texte: "Ici, des points de vie : {golem} coûte aussi 3 PV à ton héros. C'est cher payé pour 1 mana, et parfois ça vaut le coup. Joue-le." },
    { id: "pv-note", type: "bulle", ancre: "heros",
      texte: "Ton héros a payé. Survole un jeton pour lire ce qu'il demande, avant de jouer la carte." },
    { id: "sacrifice", type: "geste", geste: { action: "jouer", carte: "javelot", sur: "cible", sacrifie: "recrue" }, ancre: { carte: "javelot" },
      effet: cond.adverseBlessee("cible"),
      texte: "{javelot} demande un sacrifice : une de tes unités part au cimetière pour payer. Joue-le, désigne {recrue} comme prix, valide par « OK » dans le bandeau du haut, puis désigne {cible} comme cible." },
    { id: "autres", type: "bulle",
      texte: "Il existe d'autres prix. L'exil : des cartes de ton deck quittent la partie. La défausse : des cartes de ta main. Le repli : des cartes de ta main retournent sur ton deck. La retraite : des unités en jeu reviennent en main." },
    { id: "eveil", type: "bulle",
      texte: "Enfin l'éveil, pour les cartes trop chères : tu la mets de côté sans rien payer, puis tu verses son coût en plusieurs tours. Elle entre en jeu au dernier point payé. Et un coût marqué « ? » est tiré au hasard quand tu joues la carte." },
    { id: "fin", type: "geste", geste: { action: "fin-de-tour" }, ancre: "fin-de-tour",
      texte: "Termine ton tour." },
    { id: "tour-adverse", type: "attente", jusqua: cond.monTour(3),
      texte: "Ton adversaire joue." },
    { id: "exercice", type: "exercice", objectif: cond.aAttaque("golem"), ancre: { carte: "golem" },
      texte: "À toi : {golem} a coûté 3 points de vie à ton héros. Qu'il les rembourse : attaque avec lui.",
      solution: [{ action: "attaquer", avec: "golem", cible: "heros" }],
      indices: ["{golem} est en jeu depuis un tour : il peut attaquer.", "Clique sur {golem}, puis sur le héros adverse ou sur une unité ennemie."] },
  ],
  conclusion: "Avant de jouer une carte, regarde ses jetons : le mana n'est pas toujours le seul prix, et un coût en points de vie se paie toujours.",
};
