// Gabarit du plateau : sa taille de dessin et son échelle dans la fenêtre.
//
// Le plateau est un canevas de HAUTEUR fixe (1080), mis à l'échelle d'un seul
// tenant pour tenir dans la fenêtre : cartes, portraits et textes rétrécissent
// ensemble (c'est ce qui évite les chevauchements sur petit écran et iPad).
//
// Sa LARGEUR, elle, suit la fenêtre entre deux bornes :
//   - 16:9 (1920) au minimum — le gabarit d'origine, inchangé sur un écran
//     standard ou plus étroit ;
//   - 2,4:1 (2592) au maximum — de quoi couvrir un écran « ultra-large » du
//     commerce (3440×1440 et 2560×1080 font 2,39 et 2,37, un peu plus que le
//     21:9 de leur étiquette), que les illustrations de plateau en 21:9
//     couvrent en rognant à peine le haut et le bas.
// Entre les deux, le terrain occupe toute la largeur : les zones ancrées aux
// bords (héros, pioche, cimetière, fin de tour) s'écartent, les rangées et la
// main restent centrées. Avant (retour joueur du 2026-11-20), le canevas
// restait en 16:9 au milieu d'une fenêtre large, entre deux bandes.
//
// L'échelle reste la MÊME en largeur et en hauteur : les effets visuels
// comparent des rectangles d'écran à des tailles de dessin (cf. overlayRect,
// src/lib/fx/overlayMotion.ts) et supposent une échelle uniforme.
export const DESIGN_W = 1920;
export const DESIGN_H = 1080;
// TÉLÉPHONE (paysage, ~390 px de haut). Réduire le canevas de bureau d'un bloc
// y donne des cartes de ~58 px de large : illisibles, intappables. Le plateau
// téléphone est donc un canevas MOINS HAUT (760 au lieu de 1080) — de quoi
// empiler les deux rangées et la main (3 × 237) sans les marges du bureau —
// si bien qu'à hauteur d'écran égale tout y est ~1,4 fois plus grand. Sa mise
// en page propre (zones resserrées, icônes compactes) vit dans GameBoard.
export const DESIGN_H_PHONE = 760;
/** Sous cette hauteur disponible, un écran tactile est un téléphone. */
export const SEUIL_TELEPHONE_H = 500;
// TABLETTE (iPad, 4:3). Réduire le canevas 16:9 pour qu'il tienne en largeur y
// laissait une bande vide en haut et en bas, et tout à 71 % de sa taille : des
// cartes petites au milieu d'un écran à moitié inoccupé (retour joueur du
// 2026-12-31). Sur un écran tactile plus haut que le 16:9, le canevas garde sa
// hauteur et RÉTRÉCIT EN LARGEUR, jusqu'au 4:3 : il remplit l'écran, et tout y
// est ~1,3 fois plus grand. Les zones ancrées aux bords (héros, pioche,
// cimetière) se rapprochent des rangées — cf. `tablette` dans GameBoard.
/** Largeur de dessin la plus étroite du canevas tablette (4:3). */
export const LARGEUR_MIN_TABLETTE = Math.round((DESIGN_H * 4) / 3);
/** Rapport largeur/hauteur le plus large que le terrain accepte. */
export const RATIO_MAX = 2.4;
export const DESIGN_W_MAX = Math.round(DESIGN_H * RATIO_MAX);

export interface GabaritPlateau {
  /** Facteur d'échelle du canevas, identique en X et en Y. */
  echelle: number;
  /** Largeur du canevas en pixels de dessin, de DESIGN_W à DESIGN_W_MAX. */
  largeur: number;
  /** Des bandes entourent-elles encore le canevas ? (fenêtre plus large que
   *  RATIO_MAX, ou plus haute que 16:9) */
  bandes: boolean;
}

/** Échelle du canevas pour tenir dans la zone disponible. */
export function echellePlateau(
  availW: number, availH: number, hauteur: number = DESIGN_H, plancher: number = largeurMin(hauteur),
): number {
  return Math.min(availW / plancher, availH / hauteur);
}

/** Largeur 16:9 d'un canevas de cette hauteur (1920 pour 1080). */
export function largeurMin(hauteur: number): number {
  return Math.round((hauteur * DESIGN_W) / DESIGN_H);
}

/** Gabarit pour une zone disponible donnée. Zone pas encore mesurée : le
 *  gabarit d'origine, sans bande. `plancher` : largeur de dessin la plus
 *  étroite admise — le 16:9 par défaut, moins sur tablette. */
export function gabaritPlateau(
  availW: number, availH: number, hauteur: number = DESIGN_H, plancher: number = largeurMin(hauteur),
): GabaritPlateau {
  const min = Math.min(plancher, largeurMin(hauteur));
  const max = Math.round(hauteur * RATIO_MAX);
  if (!(availW > 0) || !(availH > 0)) return { echelle: 1, largeur: min, bandes: false };
  const echelle = echellePlateau(availW, availH, hauteur, min);
  // Arrondi à l'entier : une largeur fractionnaire décalerait d'un demi-pixel
  // tout ce qui est centré dans le canevas.
  const largeur = Math.min(max, Math.max(min, Math.floor(availW / echelle)));
  // Deux pixels d'écart sont un arrondi, pas une bande.
  const bandes = availW - largeur * echelle > 2 || availH - hauteur * echelle > 2;
  return { echelle, largeur, bandes };
}
