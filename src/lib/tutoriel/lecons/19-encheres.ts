import type { Lecon } from "../types";

/** Leçon 19 — l'hôtel des ventes. Sans plateau. */
export const ENCHERES: Lecon = {
  id: "encheres",
  chapitre: "le-site",
  titre: "Les enchères",
  resume: "Miser, être surenchéri, remporter un lot à l'hôtel des ventes.",
  sansPartie: { lien: "/auction", libelle: "Ouvrir l'hôtel des ventes" },
  cartes: {},
  joueur: { main: [], pioche: [] },
  ordinateur: { main: [], pioche: [] },
  etapes: [
    { id: "hotel", type: "bulle",
      texte: "L'hôtel des ventes est l'autre chemin vers les cartes rares. La plateforme y met en vente des cartes, des exemplaires numérotés, des plateaux et des dos de cartes. Les joueurs y achètent ; ils ne revendent pas." },
    { id: "quoi", type: "bulle",
      texte: "Tu n'y trouveras jamais de Commune : seulement des Peu Communes, des Rares, des Épiques et des Uniques. Une vente peut réunir plusieurs objets en un lot, qui se remporte en entier, pour un seul prix." },
    { id: "miser", type: "bulle",
      texte: "Pour miser, tu annonces un montant en or : au moins la mise de départ, puis au moins la mise en cours plus l'incrément minimum. Ce montant quitte aussitôt ton solde et reste bloqué tant que tu mènes." },
    { id: "surenchere", type: "bulle",
      texte: "Si un autre joueur te dépasse, ta mise t'est rendue tout de suite et en entier, et une notification te prévient. Tu ne perds jamais rien à avoir tenté ta chance." },
    { id: "fin", type: "bulle",
      texte: "Inutile de guetter la dernière seconde : une mise déposée dans les derniers instants repousse d'autant la fin de la vente. Une vente ne se ferme que sur un silence. À l'échéance, le meilleur enchérisseur paie exactement sa dernière mise et reçoit le lot." },
    { id: "immediat", type: "bulle",
      texte: "Certaines ventes affichent un prix d'achat immédiat : le payer clôt la vente sur-le-champ, à ton profit. Il disparaît dès que les mises s'en approchent trop." },
    { id: "credits", type: "bulle",
      texte: "Tu recevras parfois des crédits marché. Ils ne servent qu'aux enchères, où un crédit vaut une pièce d'or, et une mise les utilise toujours avant ton or. Attention : ils expirent. L'onglet « Mes enchères » liste les ventes où tu as misé." },
  ],
  conclusion: "Mise au-dessus de l'enchère en cours, sois remboursé si l'on te dépasse, et remporte le lot si personne ne surenchérit. L'hôtel des ventes t'attend.",
};
