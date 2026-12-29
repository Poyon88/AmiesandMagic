import type { Lecon } from "../types";

/** Leçon 20 — les tournois et leurs tickets. Sans plateau. */
export const TOURNOIS: Lecon = {
  id: "tournois",
  chapitre: "le-site",
  titre: "Les tournois et les tickets",
  resume: "S'inscrire à un tournoi, et ce qu'est un ticket.",
  sansPartie: { lien: "/tournois", libelle: "Voir les tournois" },
  cartes: {},
  joueur: { main: [], pioche: [] },
  ordinateur: { main: [], pioche: [] },
  etapes: [
    { id: "page", type: "bulle",
      texte: "Quand tu voudras te mesurer à plus fort que moi, il y a les tournois. Leur page liste ceux qui sont ouverts ou en cours, avec leur type, leur nombre de places et leur date de début." },
    { id: "types", type: "bulle",
      texte: "Il en existe trois types. Un tournoi Gratuit ne coûte rien. Un tournoi Hebdomadaire ou Spécial coûte un ticket à l'inscription." },
    { id: "inscription", type: "bulle",
      texte: "Tu peux t'inscrire à un tournoi tant qu'il est ouvert et qu'il lui reste des places. Tu n'y occupes qu'une seule place, mais rien ne t'empêche de t'inscrire à plusieurs tournois. On ne paie jamais au moment de s'inscrire : pour un tournoi à ticket, l'inscription dépense simplement un ticket que tu possèdes déjà." },
    { id: "tickets", type: "bulle",
      texte: "Les tickets s'achètent en boutique, à l'unité ou par carnet. Ils ont une date de péremption : garde-la à l'œil. À l'inscription, c'est toujours le ticket qui périme le plus tôt qui part." },
    { id: "conditions", type: "bulle",
      texte: "L'achat de tickets est réservé aux joueurs qui ont déclaré avoir l'âge minimum de leur pays, et il est fermé dans certains pays, tout comme l'inscription aux tournois à ticket. L'équipe peut aussi t'offrir des tickets, et l'abonnement en apporte chaque mois." },
    { id: "format", type: "bulle",
      texte: "Souviens-toi des formats : une compétition peut ouvrir le format Classique, tout en Communes. Tu y entreras avec un deck construit pour lui." },
  ],
  conclusion: "Un tournoi Gratuit pour commencer, un ticket pour les Hebdomadaires et les Spéciaux. Regarde ce qui est ouvert en ce moment.",
};
