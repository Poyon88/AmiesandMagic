import { cond } from "../lecteur";
import type { Lecon } from "../types";

/** Leçon 15 — les compteurs autour du héros (Épargne, Exploration) et les emblèmes. */
export const COMPTEURS: Lecon = {
  id: "compteurs",
  chapitre: "regles-avancees",
  titre: "Compteurs de faction et emblèmes",
  resume: "Ce qui gravite autour du portrait : médaillons à remplir, losanges qui durent.",
  mana: 5,
  cartes: {
    gardien: { id: 631 },      // Gardien des Cristaux — Épargne 1
    ramasseur: { id: 1976 },   // Ramasseur de Minerai — Épargne 2
    messagere: { id: 653 },    // Messagère Afefe — Exploration 2
    eclaireuse: { id: 891 },   // Éclaireuse Brasscompass — Exploration 2
    fleche: { id: 2087 },      // Flèche de ronce — emblème, 3 tours
    cible: { type: "creature", camp: "ordinateur", cout: [3, 4], pvMin: 4 },
    reserve: { type: "creature", camp: "ordinateur", cout: 2 },
    pioche: { type: "creature", camp: "joueur", cout: 2 },
  },
  joueur: { main: ["gardien", "ramasseur", "messagere", "eclaireuse", "fleche"], pioche: ["pioche", "pioche", "pioche", "pioche", "pioche", "pioche"] },
  ordinateur: { main: ["reserve"], plateau: ["cible"], pioche: ["reserve", "reserve", "reserve", "reserve", "reserve", "reserve"] },
  etapes: [
    { id: "orbite", type: "bulle", ancre: "heros",
      texte: "Autour de mon portrait peuvent graviter deux choses : des médaillons, qui sont des compteurs, et des losanges, qui sont des emblèmes. Remplissons-les." },
    { id: "epargne-1", type: "geste", geste: { action: "jouer", carte: "gardien" }, ancre: { carte: "gardien" },
      effet: cond.compteur("epargne", 1),
      texte: "{gardien} a « Épargne 1 » : il ajoute 1 à ton compteur d'Épargne. Joue-le et regarde le portrait." },
    { id: "epargne-2", type: "geste", geste: { action: "jouer", carte: "ramasseur" }, ancre: { carte: "ramasseur" },
      effet: cond.compteur("epargne", 3),
      texte: "Un médaillon est apparu. {ramasseur} y ajoute 2 de plus : joue-le." },
    { id: "epargne-note", type: "bulle", ancre: "heros",
      texte: "L'Épargne se dépense d'un clic sur son médaillon, sans mana : tu choisis alors 1 carte parmi 3, d'un coût à la mesure de ton compteur, qui retombe à 0. Garde-la pour l'exercice." },
    { id: "exploration-1", type: "geste", geste: { action: "jouer", carte: "messagere" }, ancre: { carte: "messagere" },
      effet: cond.compteur("exploration", 2),
      texte: "Chaque compteur a sa règle. {messagere} a « Exploration 2 » : joue-la." },
    { id: "exploration-2", type: "geste", geste: { action: "jouer", carte: "eclaireuse" }, ancre: { carte: "eclaireuse" },
      effet: cond.compteur("exploration", 1),
      texte: "L'Exploration ne se clique pas : dès qu'elle atteint 3, tu pioches une carte et 3 points sont retirés. Joue {eclaireuse} pour franchir le palier." },
    { id: "exploration-note", type: "bulle", ancre: "main",
      texte: "Tu viens de piocher, et le compteur a gardé le point en trop. D'autres compteurs existent, comme la Foi ou la Conquête : survole un médaillon pour lire sa règle." },
    { id: "embleme", type: "geste", geste: { action: "jouer", carte: "fleche" }, ancre: { carte: "fleche" },
      effet: cond.emblemePose(),
      texte: "Passons aux losanges. {fleche} pose un emblème : un effet attaché à toi, et non à une carte, qui se répétera pendant 3 tours. Joue-la." },
    { id: "embleme-note", type: "bulle", ancre: "heros",
      texte: "L'action est partie au cimetière, mais son losange reste : ses points dorés comptent les tours qui lui restent. Un emblème survit à ce qui l'a posé. Ceux de ton adversaire sont visibles aussi, autour de son portrait." },
    { id: "exercice", type: "exercice", objectif: cond.epargneDepensee(), ancre: "heros",
      texte: "À toi : dépense ton Épargne et choisis une carte.",
      indices: ["Clique sur le médaillon d'Épargne, près de mon portrait : son halo pulse quand il peut être dépensé.", "Trois cartes te sont proposées : clique sur celle que tu veux."] },
  ],
  conclusion: "Un médaillon se remplit puis se dépense ou se déclenche, un losange dure. Le portrait d'un héros raconte la partie : pense à y jeter un œil, le tien comme celui d'en face.",
};
