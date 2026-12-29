import { ESSENCE_CRAFT_COST, ESSENCE_DAILY_WIN } from "@/lib/economy/constants";
import type { Lecon } from "../types";

/** Leçon 18 — l'essence et la forge d'essence. Sans plateau. */
export const FORGE_ESSENCE: Lecon = {
  id: "forge-essence",
  chapitre: "le-site",
  titre: "L'essence et la forge",
  resume: "Gagner de l'essence en jouant, et la changer en carte en édition limitée.",
  sansPartie: { lien: "/essence", libelle: "Ouvrir la forge d'essence" },
  cartes: {},
  joueur: { main: [], pioche: [] },
  ordinateur: { main: [], pioche: [] },
  etapes: [
    { id: "essence", type: "bulle",
      texte: "Tu as vu ce cristal en finissant tes leçons : c'est l'essence. Elle se gagne en jouant." },
    { id: "gains", type: "bulle",
      texte: `Deux sources. Tes leçons, tu le sais déjà. Et ta première victoire de chaque journée, qui rapporte ${ESSENCE_DAILY_WIN} essence ; les autres victoires du même jour n'en donnent pas. Reviens te battre chaque jour.` },
    { id: "forge", type: "bulle",
      texte: `L'essence se dépense à la forge : ${ESSENCE_CRAFT_COST} essence contre une carte en édition limitée, tirée au hasard parmi les exemplaires qui n'appartiennent encore à personne. Tu y arrives en cliquant sur ton solde d'essence, en haut de l'écran.` },
    { id: "tirage", type: "bulle",
      texte: "Le sort tire d'abord la rareté, puis l'alliance, la faction, et enfin la carte. Jamais de Commune : au moins une Peu Commune, parfois une Rare, une Épique, une Unique, voire un héros. Les chances exactes sont affichées sur la page." },
    { id: "numero", type: "bulle",
      texte: "Chaque carte forgée est un exemplaire numéroté, et tu reçois toujours le plus petit numéro encore libre. Les premiers à forger une carte en gardent donc les premiers numéros." },
    { id: "libre", type: "bulle",
      texte: "Aucune limite au nombre de forges : dès que ta jauge est pleine, le bouton s'allume. Et l'historique de tes gains et de tes forges se relit dans ton compte, page « Mon essence »." },
  ],
  conclusion: "L'essence se gagne en jouant et se forge en cartes rares. Si tu as suivi toutes mes leçons, tu as déjà de quoi allumer la forge une première fois.",
};
