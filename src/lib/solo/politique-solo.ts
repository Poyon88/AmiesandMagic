// POLITIQUE SOLO — le bot heuristique rendu ÉQUITABLE pour jouer contre un humain.
//
// Même évaluation et mêmes coups candidats que `coupsHeuristiques`
// (src/lib/sim/heuristic-bot.ts), mais le bot ne touche JAMAIS l'état réel : il
// note chaque coup sur K vues déterminisées (cf. vue-du-bot.ts) et retient la
// moyenne des gains. Un coup dont l'effet dépend du hasard ou de la main adverse
// est donc jugé sur ce qu'il donne « en général », pas sur ce qui va arriver.
//
// La décision est une fonction de (information publique, graine) : c'est ce que
// vérifie le test de non-ingérence.
import { candidateActions, seededRand } from "@/lib/sim/random-bot";
import { POIDS_DEFAUT, decideur, depenseOpportune, evaluer, noterCoup, type Poids } from "@/lib/sim/heuristic-bot";
import type { GameAction, GameState } from "@/lib/game/types";
import { vueDuBot } from "./vue-du-bot";

export interface OptionsSolo {
  /** Nombre de vues déterminisées par décision. */
  vues?: number;
  poids?: Poids;
  /** Cibles essayées par choix principal (cf. `candidateActions`). */
  variantes?: number;
}

export const VUES_PAR_DEFAUT = 3;

/** Le bot doit-il agir maintenant ? Son mulligan, un choix qui lui revient, ou
 *  son tour sans choix en attente chez l'adversaire. */
export function auBotDeJouer(state: GameState, botId: string): boolean {
  if (state.phase === "finished") return false;
  const i = state.players[0].id === botId ? 0 : 1;
  if (state.phase === "mulligan") return !state.mulliganReady[i];
  return decideur(state) === botId;
}

/** Coups du bot, du meilleur au moins bon ; la fin de tour (ou la résolution
 *  automatique d'un choix) y est rangée comme dans `coupsHeuristiques`. Liste
 *  vide si ce n'est pas au bot d'agir. */
export function coupsSolo(state: GameState, botId: string, graine: number, options: OptionsSolo = {}): GameAction[] {
  if (!auBotDeJouer(state, botId)) return [];
  const bot = state.players.find((p) => p.id === botId)!;
  if (state.phase === "mulligan") {
    // Sa propre main : il a le droit de la lire. Même règle que le simulateur.
    return [{
      type: "mulligan", playerId: botId,
      replacedInstanceIds: bot.hand.filter((c) => (c.card.mana_cost ?? 0) >= 5).map((c) => c.instanceId),
    }];
  }
  const w = options.poids ?? POIDS_DEFAUT;
  const variantes = options.variantes ?? 6;
  const rand = seededRand(graine);
  const vues = Array.from({ length: Math.max(1, options.vues ?? VUES_PAR_DEFAUT) }, () => vueDuBot(state, botId, rand));
  const ici = vues.map((v) => evaluer(v, botId, w));

  const notes: { a: GameAction; gain: number }[] = [];
  let repli: GameAction | null = null;
  // Les coups candidats sont énumérés sur la première vue : ils ne portent que
  // des identifiants d'instance, valables sur toutes les vues et sur l'état réel.
  for (const a of candidateActions(vues[0], rand, variantes)) {
    if (a.type === "end_turn" || a.type === "auto_resolve_pending_triggers") { repli = a; continue; }
    if (!depenseOpportune(vues[0], a, w)) continue;
    let somme = 0, n = 0;
    vues.forEach((vue, k) => {
      const v = noterCoup(vue, a, botId, rand, w, variantes);
      if (v !== null) { somme += v - ici[k]; n++; }
    });
    if (n > 0) notes.push({ a, gain: somme / n });
  }
  notes.sort((x, y) => y.gain - x.gain);
  const utiles = notes.filter((x) => x.gain > 0.01).map((x) => x.a);
  const reste = notes.filter((x) => x.gain <= 0.01).map((x) => x.a);
  if (state.pendingTriggers?.length) return [...utiles, ...reste, ...(repli ? [repli] : [])];
  return [...utiles, ...(repli ? [repli] : []), ...reste];
}
