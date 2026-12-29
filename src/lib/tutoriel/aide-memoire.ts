// AIDE-MÉMOIRE « Icônes et signes » : les déclencheurs (une couleur chacun) et
// les signes posés sur une icône. Textes repris du livret de règles, chapitre 5.
// Les couleurs ne sont PAS recopiées ici : l'écran les demande à
// `keywordModeColor`, comme le plateau.
import type { KeywordMode } from "@/lib/game/types";

export const DECLENCHEURS: { mode: KeywordMode | undefined; id: string; couleur: string; quand: string }[] = [
  { mode: undefined, id: "permanent", couleur: "Blanc", quand: "Permanent : la capacité agit tant que la carte est en jeu." },
  { mode: "entry", id: "entree", couleur: "Jaune", quand: "À l'entrée en jeu de l'unité, ou quand l'action est jouée." },
  { mode: "tap", id: "activation", couleur: "Orange", quand: "Quand tu l'actives : une fois par tour, pas le tour de son arrivée. Une unité activée ne peut plus attaquer ce tour-ci." },
  { mode: "attack", id: "attaque", couleur: "Magenta", quand: "Chaque fois que l'unité attaque, avant les coups du combat." },
  { mode: "death", id: "mort", couleur: "Rouge sombre", quand: "Quand l'unité meurt." },
  { mode: "wound", id: "blessure", couleur: "Vert citron", quand: "Quand l'unité est blessée sans mourir." },
  { mode: "low_hp", id: "sous-15", couleur: "Violet", quand: "Quand ton héros passe sous 15 points de vie." },
  { mode: "start_of_turn", id: "debut-de-tour", couleur: "Argent", quand: "Au début de chacun de tes tours." },
  { mode: "end_of_turn", id: "fin-de-tour", couleur: "Vert", quand: "À la fin de chacun de tes tours." },
  { mode: "return", id: "retour", couleur: "Bleu", quand: "Quand la carte revient dans ta main." },
  { mode: "draw", id: "pioche", couleur: "Cyan", quand: "Quand tu pioches cette carte." },
  { mode: "delay", id: "retard", couleur: "Ambre", quand: "Une seule fois, quelques tours après l'arrivée (Retard X)." },
];

export const SIGNES: { id: string; signe: string; sens: string }[] = [
  { id: "compose", signe: "✦", sens: "Effet composé : fait sur mesure pour la carte, son texte exact est dans sa fiche." },
  { id: "toutes", signe: "A", sens: "Touche toutes les unités d'un camp, au lieu d'une cible choisie." },
  { id: "soi", signe: "S", sens: "S'applique à l'unité qui porte la capacité, et à elle seule." },
  { id: "confere", signe: "C", sens: "L'unité confère la capacité à une alliée que tu désignes." },
  { id: "ou", signe: "/", sens: "Deux effets séparés par une barre : tu n'en joues qu'un, à ton choix." },
  { id: "singulier", signe: "◐", sens: "Icône bicolore : n'agit que si ton deck ne contient aucune carte en double." },
  { id: "neutralisee", signe: "⃠", sens: "Icône barrée de rouge : capacité rendue muette par une Neutralisation adverse." },
  { id: "valeur", signe: "2", sens: "Chiffre accolé : la valeur de la capacité sur cette carte. Un « ? » : valeur tirée au hasard." },
];
