import type { Lecon } from "../types";

/** Leçon 21 — l'abonnement mensuel. Sans plateau. */
export const ABONNEMENT: Lecon = {
  id: "abonnement",
  chapitre: "le-site",
  titre: "L'abonnement",
  resume: "Ce que livre chaque mois d'abonnement, et comment on le résilie.",
  sansPartie: { lien: "/abonnement", libelle: "Voir l'abonnement" },
  cartes: {},
  joueur: { main: [], pioche: [] },
  ordinateur: { main: [], pioche: [] },
  etapes: [
    { id: "page", type: "bulle",
      texte: "Dernière chose que je te dois : l'abonnement. Rien ne t'y oblige, tout ce que je t'ai appris se joue sans lui. Sa page s'ouvre par le bouton « Abonnement », en haut de l'écran." },
    { id: "lot", type: "bulle",
      texte: "Chaque mois payé livre un lot : des pièces d'or, des tickets de tournoi, et l'édition du mois. Le lot arrive dès que le paiement est confirmé." },
    { id: "edition", type: "bulle",
      texte: "L'édition du mois réunit un héros Peu Commun, un plateau et un dos de carte d'une même alliance, la même pour tous les abonnés. Elle n'existe que ce mois-là : on ne la trouve ni à la forge, ni aux enchères, ni plus tard." },
    { id: "anciennete", type: "bulle",
      texte: "La fidélité est récompensée : l'or du lot augmente tous les trois mois d'abonnement ininterrompu. L'ancienneté repart de zéro si l'abonnement se termine." },
    { id: "resiliation", type: "bulle",
      texte: "Il est sans engagement. Tu le résilies depuis « Mon abonnement », avec effet à la fin du mois déjà payé, et ce que tu as reçu te reste acquis." },
    { id: "conditions", type: "bulle",
      texte: "Il est réservé aux joueurs qui ont déclaré avoir l'âge minimum de leur pays, n'est pas vendu partout, et ne peut être souscrit qu'une fois l'édition du mois sortie. Un seul abonnement à la fois." },
  ],
  conclusion: "De l'or, des tickets et une édition qui ne reviendra pas, chaque mois, sans engagement. Tu sais maintenant tout ce que le site propose. Bonne guerre.",
};
