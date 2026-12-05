"use client";

import { useEffect, useState } from "react";

interface OverlayFitOptions {
  /** Taille de dessin d'une carte de la rangée (px). */
  cardW: number;
  cardH: number;
  /** Nombre de cartes côte à côte. */
  count: number;
  /** Écart entre deux cartes (px de dessin). */
  gap?: number;
  /** Hauteur prise par le reste de la modale en mode compact (titre, bouton…). */
  reservedH: number;
}

/** Sous ce seuil (hauteur OU largeur), l'écran est celui d'un téléphone. */
const SEUIL_COMPACT = 600;
/** Au-delà de ce nombre, la rangée passe à la ligne et la modale défile. */
const MAX_SUR_UNE_LIGNE = 5;
const ZOOM_MIN = 0.45;

/**
 * Ajuste une rangée de cartes d'une modale de partie à un petit écran.
 *
 * Les modales (mulligan, Sélection, Divination, Mutation…) sont dessinées pour
 * un écran de bureau : des cartes de 260×364 px ne tiennent pas dans les
 * ~390 px de haut d'un téléphone en paysage, et le bouton de validation
 * sortait de l'écran. `zoom` est le facteur à poser (propriété CSS `zoom`) sur
 * la rangée pour qu'elle tienne ; il vaut toujours 1 sur un grand écran, où
 * rien ne change.
 *
 * SSR : `compact` faux et `zoom` 1 au premier rendu, corrigés après montage.
 */
export default function useOverlayFit({ cardW, cardH, count, gap = 20, reservedH }: OverlayFitOptions): { compact: boolean; zoom: number } {
  const [taille, setTaille] = useState<{ w: number; h: number } | null>(null);

  useEffect(() => {
    // Fenêtre de MISE EN PAGE (clientWidth/Height de la racine), et surtout pas
    // `visualViewport` ni `innerWidth` : sur iPhone ces deux-là suivent le zoom
    // de page (pincement), si bien que la modale se redimensionnait PENDANT que
    // l'on zoomait dessus. La fenêtre de mise en page, elle, ne bouge qu'au
    // changement d'orientation ou de taille.
    const racine = document.documentElement;
    const mesurer = () => setTaille((avant) => {
      const w = racine.clientWidth, h = racine.clientHeight;
      return avant && avant.w === w && avant.h === h ? avant : { w, h };
    });
    mesurer();
    window.addEventListener("resize", mesurer);
    window.addEventListener("orientationchange", mesurer);
    return () => {
      window.removeEventListener("resize", mesurer);
      window.removeEventListener("orientationchange", mesurer);
    };
  }, []);

  if (!taille) return { compact: false, zoom: 1 };
  const compact = taille.h < SEUIL_COMPACT || taille.w < SEUIL_COMPACT;
  if (!compact) return { compact, zoom: 1 };

  const parLigne = Math.max(1, Math.min(count, MAX_SUR_UNE_LIGNE));
  const largeurRangee = parLigne * cardW + (parLigne - 1) * gap;
  const enHauteur = (taille.h - reservedH) / cardH;
  const enLargeur = (taille.w - 24) / largeurRangee;
  return { compact, zoom: Math.max(ZOOM_MIN, Math.min(1, enHauteur, enLargeur)) };
}
