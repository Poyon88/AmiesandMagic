"use client";

// Branche une leçon sur le store de partie : pose la garde qui filtre les
// gestes du joueur, dicte ses coups à l'ordinateur, et avance d'étape en étape.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useGameStore } from "@/lib/store/gameStore";
import { decideur } from "@/lib/sim/heuristic-bot";
import type { Card, GameState } from "@/lib/game/types";
import type { CoupsDictes } from "@/lib/solo/useAdversaireOrdinateur";
import { actionPermise, coupEcritSuivant } from "./lecteur";
import type { Etape, Lecon } from "./types";

export type IssueLecon = "en-cours" | "reussie" | "perdue";

export interface LeconEnCours {
  etape: Etape | undefined;
  rang: number;
  issue: IssueLecon;
  /** Incrémenté à chaque geste refusé : l'écran secoue la bulle. */
  refus: number;
  suivant: () => void;
  /** À passer à `useAdversaireOrdinateur`. */
  dictes: { current: CoupsDictes | null };
}

export function useLecon(lecon: Lecon | null, cartes: Record<string, Card>, joueurId: string | null, botId: string): LeconEnCours {
  const [rang, setRang] = useState(0);
  const [issue, setIssue] = useState<IssueLecon>("en-cours");
  const [refus, setRefus] = useState(0);
  const rangRef = useRef(0);
  const gesteFait = useRef(false);
  const curseur = useRef({ tour: -1, n: 0 });
  const dictes = useRef<CoupsDictes | null>(null);

  const aller = useCallback((n: number) => { rangRef.current = n; gesteFait.current = false; setRang(n); }, []);
  const suivant = useCallback(() => {
    if (lecon?.etapes[rangRef.current]?.type === "bulle") aller(rangRef.current + 1);
  }, [lecon, aller]);

  useEffect(() => {
    if (!lecon || !joueurId) return;
    const etapeCourante = () => lecon.etapes[rangRef.current];

    useGameStore.getState().setGardeAction((action, etat) => {
      // Seuls les gestes du JOUEUR sont filtrés : l'ordinateur passe par le
      // même `dispatchAction`.
      if (decideur(etat) !== joueurId) return true;
      const etape = etapeCourante();
      const ok = actionPermise(etape, action, etat, cartes);
      if (ok && etape?.type === "geste") gesteFait.current = true;
      if (!ok) setRefus((n) => n + 1);
      return ok;
    });

    dictes.current = (etat: GameState) => {
      if (etat.pendingTriggers?.length) return null;
      if (curseur.current.tour !== etat.turnNumber) curseur.current = { tour: etat.turnNumber, n: 0 };
      const ecrit = coupEcritSuivant(lecon, etat, botId, cartes, curseur.current.n);
      if (ecrit) { curseur.current.n = ecrit.curseur; return [ecrit.action]; }
      // Rien d'écrit : libre pendant l'exercice, sinon il passe son tour.
      return etapeCourante()?.type === "exercice" ? null : [{ type: "end_turn" }];
    };

    const observer = () => {
      const s = useGameStore.getState();
      const etat = s.gameState;
      if (!etat || s.isAnimating) return;
      const etape = etapeCourante();
      if (etat.phase === "finished") {
        setIssue(etat.winner === joueurId && etape?.type === "exercice" ? "reussie" : etat.winner === joueurId ? "reussie" : "perdue");
        return;
      }
      if (!etape) { setIssue("reussie"); return; }
      if (etape.type === "geste" && gesteFait.current) aller(rangRef.current + 1);
      else if (etape.type === "attente" && etape.jusqua(etat, joueurId, cartes)) aller(rangRef.current + 1);
      else if (etape.type === "exercice" && etape.objectif(etat, joueurId, cartes)) setIssue("reussie");
    };
    const desabonner = useGameStore.subscribe(observer);
    const filet = setInterval(observer, 500);
    return () => {
      desabonner();
      clearInterval(filet);
      dictes.current = null;
      useGameStore.getState().setGardeAction(null);
    };
  }, [lecon, cartes, joueurId, botId, aller]);

  return useMemo(
    () => ({ etape: lecon?.etapes[rang], rang, issue, refus, suivant, dictes }),
    [lecon, rang, issue, refus, suivant],
  );
}
