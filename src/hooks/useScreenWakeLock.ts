"use client";

import { useEffect } from "react";

type Verrou = { release: () => Promise<void> };
type NavigateurAvecVerrou = Navigator & {
  wakeLock?: { request: (type: "screen") => Promise<Verrou> };
};

/**
 * Empêche l'écran de s'éteindre tant que le composant est monté (partie en
 * cours). Sans ça, un joueur qui réfléchit sans toucher l'écran voit son
 * iPhone se mettre en veille : musique coupée, websocket mort.
 *
 * Le système RELÂCHE le verrou dès que la page est masquée ; il faut donc le
 * redemander à chaque retour au premier plan. Un refus (mode économie
 * d'énergie, navigateur sans l'API) est silencieux : l'écran s'éteindra comme
 * avant, rien d'autre ne casse.
 */
export default function useScreenWakeLock(actif = true) {
  useEffect(() => {
    if (!actif) return;
    const api = (navigator as NavigateurAvecVerrou).wakeLock;
    if (!api) return;

    let verrou: Verrou | null = null;
    let demonte = false;

    const demander = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const v = await api.request("screen");
        if (demonte) void v.release().catch(() => {});
        else verrou = v;
      } catch {
        /* refusé : on réessaiera au prochain retour au premier plan */
      }
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void demander();
    };

    void demander();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      demonte = true;
      document.removeEventListener("visibilitychange", onVisible);
      void verrou?.release().catch(() => {});
      verrou = null;
    };
  }, [actif]);
}
