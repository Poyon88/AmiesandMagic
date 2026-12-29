"use client";

// L'ORDINATEUR joue : ce hook regarde le store et, quand c'est au bot d'agir
// (son mulligan, son tour, un choix qui lui revient) et que rien n'anime,
// demande ses coups au worker, marque une pause « humaine », puis joue le
// premier coup que le moteur accepte — par `dispatchAction`, le chemin même des
// actions reçues du réseau dans une partie en ligne.
//
// Il ne doit JAMAIS figer la partie : coup refusé → coup suivant ; liste vide,
// worker en panne ou délai dépassé → fin de tour (ou résolution automatique du
// choix en attente).
import { useEffect } from "react";
import { useGameStore } from "@/lib/store/gameStore";
import type { GameAction, GameState } from "@/lib/game/types";
import { auBotDeJouer } from "./politique-solo";
import { alleger, viviersDe } from "./etat-allege";
import type { DemandeBot, ReponseBot } from "./bot.worker";

/** Pause avant un coup, et avant le premier coup d'un tour (ms). */
const PAUSE_COUP = 900;
const PAUSE_DEBUT_DE_TOUR = 1500;
/** Au-delà, on n'attend plus le worker. */
const DELAI_WORKER = 8000;

function repli(etat: GameState): GameAction {
  const tete = etat.pendingTriggers?.[0];
  return tete ? { type: "auto_resolve_pending_triggers", headTriggerId: tete.id } : { type: "end_turn" };
}

/** Coups dictés à l'ordinateur (leçon du tutoriel). Rend `null` pour le laisser
 *  réfléchir. Lue à chaque décision : la référence peut changer sans relancer le bot. */
export type CoupsDictes = (etat: GameState) => GameAction[] | null;

export function useAdversaireOrdinateur(botId: string | null, graine: number, dictes?: { current: CoupsDictes | null }) {
  useEffect(() => {
    if (!botId) return;
    const worker = new Worker(new URL("./bot.worker.ts", import.meta.url));
    let viviersEnvoyes = false;
    let occupe = false;
    let arrete = false;
    let demandes = 0;
    let tourDuDernierCoup = -1;
    const attentes = new Map<number, (coups: GameAction[] | null) => void>();

    worker.onmessage = (ev: MessageEvent<ReponseBot>) => {
      const r = ev.data;
      const suite = attentes.get(r.id);
      if (!suite) return;
      attentes.delete(r.id);
      if (r.type === "erreur") console.error("[solo] bot :", r.message);
      suite(r.type === "coups" ? r.coups : null);
    };
    worker.onerror = (e) => {
      console.error("[solo] worker du bot :", e.message);
      for (const suite of attentes.values()) suite(null);
      attentes.clear();
    };

    const demander = (etat: GameState): Promise<GameAction[] | null> => new Promise((resolve) => {
      if (!viviersEnvoyes) {
        worker.postMessage({ type: "init", viviers: viviersDe(etat) } as DemandeBot);
        viviersEnvoyes = true;
      }
      const id = ++demandes;
      attentes.set(id, resolve);
      setTimeout(() => { if (attentes.delete(id)) resolve(null); }, DELAI_WORKER);
      // Graine propre à chaque décision, dérivée de la partie et du rang de la
      // demande : rien de caché n'y entre.
      worker.postMessage({ type: "coups", id, etat: alleger(etat), botId, graine: (graine + id * 7919) >>> 0 } as DemandeBot);
    });

    const pret = (): GameState | null => {
      const s = useGameStore.getState();
      if (!s.gameState || s.isAnimating) return null;
      return auBotDeJouer(s.gameState, botId) ? s.gameState : null;
    };

    const jouer = async () => {
      if (occupe || arrete) return;
      const etat = pret();
      if (!etat) return;
      occupe = true;
      try {
        const debutDeTour = etat.phase === "playing" && etat.turnNumber !== tourDuDernierCoup;
        const pause = etat.phase === "mulligan" ? 0 : debutDeTour ? PAUSE_DEBUT_DE_TOUR : PAUSE_COUP;
        const ecrits = etat.phase === "playing" ? dictes?.current?.(etat) ?? null : null;
        const [coups] = await Promise.all([ecrits ?? demander(etat), new Promise((r) => setTimeout(r, pause))]);
        if (arrete) return;
        // L'état a bougé pendant la réflexion (abandon, animation tardive) : on
        // repart de l'état courant plutôt que de jouer un coup périmé.
        const s = useGameStore.getState();
        if (s.gameState !== etat || s.isAnimating) return;
        tourDuDernierCoup = etat.turnNumber;
        for (const coup of [...(coups ?? []), repli(etat)]) {
          useGameStore.getState().dispatchAction(coup);
          const apres = useGameStore.getState();
          if (apres.gameState !== etat || apres.isAnimating) return;
        }
        console.warn("[solo] aucun coup accepté par le moteur", etat.turnNumber);
      } finally {
        occupe = false;
        // Un changement d'état a pu passer pendant que nous étions occupés.
        if (!arrete) setTimeout(jouer, 0);
      }
    };

    const desabonner = useGameStore.subscribe(jouer);
    // Filet : si un changement d'état nous a échappé, on revérifie.
    const filet = setInterval(jouer, 1500);
    jouer();
    return () => {
      arrete = true;
      desabonner();
      clearInterval(filet);
      worker.terminate();
    };
  }, [botId, graine, dictes]);
}
