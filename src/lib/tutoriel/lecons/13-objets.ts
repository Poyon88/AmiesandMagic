import { cond } from "../lecteur";
import type { Lecon } from "../types";

/** Leçon 13 — les objets : poser, équiper, ce que l'unité y gagne. */
export const OBJETS: Lecon = {
  id: "objets",
  chapitre: "regles-avancees",
  titre: "Objets et équipement",
  resume: "Poser un objet, le fixer sur une unité, lire ses deux coûts.",
  mana: 4,
  cartes: {
    hache: { id: 2657 },   // Hache des Maîtres de Forge — pose 2, équipement 2, +3/+1
    porteur: { type: "creature", camp: "joueur", cout: 2, atkMin: 2, pvMin: 2 },
    renfort: { type: "creature", camp: "joueur", cout: 1 },
    reserve: { type: "creature", camp: "ordinateur", cout: 2 },
  },
  joueur: { main: ["hache"], plateau: ["porteur"], pioche: ["renfort", "renfort", "renfort", "renfort", "renfort", "renfort"] },
  ordinateur: { main: ["reserve"], pioche: ["reserve", "reserve", "reserve", "reserve", "reserve", "reserve"] },
  etapes: [
    { id: "quoi", type: "bulle", ancre: { carte: "hache" },
      texte: "Voici le troisième type de carte : l'objet. On ne le met pas dans son deck, on le trouve en cours de partie, grâce à certaines capacités. Celui-ci, je te l'offre." },
    { id: "deux-couts", type: "bulle", ancre: { carte: "hache" },
      texte: "Un objet a deux coûts. L'écu bleu, pour le poser. Et le cartouche juste en dessous : son coût d'équipement, pour le fixer sur une unité." },
    { id: "poser", type: "geste", geste: { action: "jouer", carte: "hache" }, ancre: { carte: "hache" },
      effet: cond.objetPose("hache"),
      texte: "Pose {hache} sur le terrain." },
    { id: "inerte", type: "bulle", ancre: "objets",
      texte: "Un objet posé ne fait rien tout seul : il n'attaque pas, ne peut pas être attaqué et ne prend pas la place d'une unité. Tu peux en avoir 2 en jeu." },
    { id: "equiper", type: "geste", geste: { action: "equiper", objet: "hache", sur: "porteur" }, ancre: "objets",
      effet: cond.et(cond.equipe("hache"), cond.renforcee("porteur")),
      texte: "Équipe-le maintenant : clique sur {hache}, puis sur {porteur}. Cela te coûte son coût d'équipement." },
    { id: "bonus", type: "bulle", ancre: { carte: "porteur" },
      texte: "{porteur} profite des bonus de l'objet tant qu'elle le porte. Tu peux le passer à une autre unité en repayant l'équipement ; et si sa porteuse tombe, l'objet reste en jeu, prêt à resservir." },
    { id: "exercice", type: "exercice", objectif: cond.herosAdverseBlesse(), ancre: "heros-adverse",
      texte: "À toi : fais goûter cette hache au héros adverse.",
      solution: [{ action: "attaquer", avec: "porteur", cible: "heros" }],
      indices: ["{porteur} était déjà en jeu : elle peut attaquer ce tour-ci."] },
  ],
  conclusion: "Un coût pour poser, un coût pour équiper, et un objet qui survit à sa porteuse. Une unité peut en porter deux.",
};
