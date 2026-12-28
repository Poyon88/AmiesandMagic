// Web Worker de l'ORDINATEUR (mode solo). Les viviers lui sont confiés une fois
// (`init`) ; chaque demande ne porte ensuite que l'état allégé de la partie. Il
// répond par la liste ordonnée des coups du bot équitable (cf. politique-solo).
import type { Card, GameAction, GameState, TokenTemplate } from "@/lib/game/types";
import { BUDGET_REFLEXION_MS, coupsSolo } from "./politique-solo";

export interface ViviersBot {
  allianceCardPool: Card[]; allSpellsPool: Card[]; mutationPool: Card[]; linkedCardPool: Card[];
  tokenTemplates: TokenTemplate[]; machineTemplates: Card[];
}
export type DemandeBot =
  | { type: "init"; viviers: ViviersBot }
  | { type: "coups"; id: number; etat: GameState; botId: string; graine: number };
export type ReponseBot =
  | { type: "coups"; id: number; coups: GameAction[] }
  | { type: "erreur"; id: number; message: string };

// Le moteur journalise chaque bascule de tour : silence dans le worker.
console.log = () => {};
console.info = () => {};
console.warn = () => {};

let viviers: ViviersBot | null = null;

self.onmessage = (ev: MessageEvent<DemandeBot>) => {
  const m = ev.data;
  if (m.type === "init") { viviers = m.viviers; return; }
  try {
    const etat: GameState = { ...m.etat, ...(viviers ?? {}) };
    const coups = coupsSolo(etat, m.botId, m.graine, { budgetMs: BUDGET_REFLEXION_MS });
    postMessage({ type: "coups", id: m.id, coups } satisfies ReponseBot);
  } catch (e) {
    postMessage({ type: "erreur", id: m.id, message: e instanceof Error ? e.message : String(e) } satisfies ReponseBot);
  }
};
