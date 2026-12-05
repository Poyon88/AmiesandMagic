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
    const vv = window.visualViewport;
    const mesurer = () => setTaille({ w: vv?.width ?? window.innerWidth, h: vv?.height ?? window.innerHeight });
    mesurer();
    window.addEventListener("resize", mesurer);
    vv?.addEventListener("resize", mesurer);
    return () => {
      window.removeEventListener("resize", mesurer);
      vv?.removeEventListener("resize", mesurer);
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
