// REPRISE LOCALE d'une partie contre l'ordinateur : une seule partie en cours
// par compte, gardée dans le navigateur. Rien ne part au serveur.
import type { GameState } from "@/lib/game/types";

export interface PartieSolo {
  partieId: string;
  deckId: number;
  botDeckId: number;
  /** Nom du deck adverse, pour proposer la reprise sans rappeler le serveur. */
  adversaire: string;
  /** État allégé (sans viviers) ; absent tant que la partie n'a pas démarré. */
  etat?: GameState;
}

const cle = (userId: string) => `aol-solo:${userId}`;

export function lirePartie(userId: string): PartieSolo | null {
  try {
    const brut = localStorage.getItem(cle(userId));
    if (!brut) return null;
    const p = JSON.parse(brut) as PartieSolo;
    return typeof p?.partieId === "string" && Number.isInteger(p.deckId) && Number.isInteger(p.botDeckId) ? p : null;
  } catch { return null; }
}

/** Faux si le navigateur refuse l'écriture (quota, navigation privée) : la
 *  partie continue, seule la reprise est perdue. */
export function ecrirePartie(userId: string, partie: PartieSolo): boolean {
  try { localStorage.setItem(cle(userId), JSON.stringify(partie)); return true; }
  catch { return false; }
}

export function effacerPartie(userId: string): void {
  try { localStorage.removeItem(cle(userId)); } catch { /* rien à effacer */ }
}
