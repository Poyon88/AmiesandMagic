// POLITIQUE SOLO — le bot heuristique rendu ÉQUITABLE pour jouer contre un humain.
//
// Même évaluation et mêmes coups candidats que `coupsHeuristiques`
// (src/lib/sim/heuristic-bot.ts), mais le bot ne touche JAMAIS l'état réel : il
// note chaque coup sur K vues déterminisées (cf. vue-du-bot.ts) et retient la
// moyenne des gains. Il ANTICIPE ensuite la réponse adverse sur ses meilleurs
// coups (POIDS_SOLO), toujours sur une vue. Un coup dont l'effet dépend du hasard ou de la main adverse
// est donc jugé sur ce qu'il donne « en général », pas sur ce qui va arriver.
//
// La décision est une fonction de (information publique, graine) : c'est ce que
// vérifie le test de non-ingérence.
import { candidateActions, seededRand } from "@/lib/sim/random-bot";
import { POIDS_DEFAUT, classerAvecSuite, decideur, depenseOpportune, evaluer, noterCoup, noterEnDeux, noterPrudemment, type Poids } from "@/lib/sim/heuristic-bot";
import type { GameAction, GameState } from "@/lib/game/types";
import { vueDuBot } from "./vue-du-bot";

export interface OptionsSolo {
  /** Nombre de vues déterminisées par décision. */
  vues?: number;
  poids?: Poids;
  /** Cibles essayées par choix principal (cf. `candidateActions`). */
  variantes?: number;
  /** Temps de réflexion au-delà duquel l'anticipation s'arrête (ms). Les coups
   *  pas encore rejoués gardent alors leur classement à un coup d'avance.
   *  Absent = sans limite (tests, mesures : la décision reste reproductible). */
  budgetMs?: number;
  /** Horloge, injectable pour les tests. */
  horloge?: () => number;
}

/** Plafond de réflexion par décision en partie (cf. bot.worker.ts). Une
 *  décision ordinaire prend quelques dixièmes de seconde ; sur un plateau
 *  chargé, sans plafond, les pires dépassaient dix secondes. */
export const BUDGET_REFLEXION_MS = 1500;

export const VUES_PAR_DEFAUT = 3;

/** Réglage de l'ordinateur face à un joueur (2026-12-26) : il ANTICIPE — ses
 *  deux meilleurs coups sont rejoués jusqu'au début de son tour suivant, face à
 *  un adversaire qui joue comme lui puis face à un adversaire agressif, et le
 *  pire des deux fait foi. Le bot de simulation (équilibrage) garde, lui, un
 *  seul coup d'avance : il doit rester rapide.
 *  Mesuré contre le bot à un coup d'avance : cf. heuristic-bot.ts.
 *  BALAYAGE : face à un humain, une unité à Maléfice (ou tout balayage à la
 *  mort) condamne les petites unités — le bot ne vide plus sa main devant elle. */
export const POIDS_SOLO: Poids = { ...POIDS_DEFAUT, anticipation: 2, prudence: 1, balayage: 0.7 };

/** Vues sur lesquelles la suite d'un coup est rejouée. Une seule : chaque suite
 *  coûte un tour et demi de partie simulée, et le temps de réflexion doit
 *  rester de l'ordre de la seconde par coup. */
export const VUES_DE_SUITE = 1;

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
  const w = options.poids ?? POIDS_SOLO;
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
  // ANTICIPATION : les mieux classés sont rejoués jusqu'au tour suivant, sur
  // des VUES (jamais l'état réel) — la main qu'on prête à l'adversaire pour sa
  // réponse est un tirage plausible, pas la sienne.
  if (w.anticipation > 0 && state.phase === "playing" && notes.length) {
    const suites = vues.slice(0, VUES_DE_SUITE);
    const horloge = options.horloge ?? (() => performance.now());
    const limite = options.budgetMs == null ? Infinity : horloge() + options.budgetMs;
    const rejoues = new Set<GameAction>();
    let coupe = false;
    const noter = (a: GameAction): number | null => {
      // La fin de tour (le repère) est toujours rejouée ; le reste, tant qu'il reste du temps.
      if (a !== repli && horloge() > limite) { coupe = true; return null; }
      rejoues.add(a);
      let somme = 0, n = 0;
      for (const vue of suites) {
        const v = noterPrudemment(vue, a, botId, w, variantes);
        if (v !== null) { somme += v; n++; }
      }
      return n > 0 ? somme / n : null;
    };
    const ordre = classerAvecSuite(state, botId, notes.map((x) => ({ a: x.a, v: x.gain })), repli, w, variantes, noter, 0,
      // En deux coups, sur la première vue, ramené en GAIN comme les notes.
      (a) => { const v = noterEnDeux(vues[0], a, botId, rand, w, variantes); return v === null ? null : v - ici[0]; });
    // Temps écoulé : un coup utile à un coup d'avance qui n'a pas pu être rejoué
    // n'est pas sacrifié — il passe devant la fin de tour, comme sans anticipation.
    const laisses = coupe ? notes.filter((x) => !rejoues.has(x.a) && x.gain > 0.01).map((x) => x.a) : [];
    if (!laisses.length || !repli || state.pendingTriggers?.length) return ordre;
    const reste = ordre.filter((a) => !laisses.includes(a));
    const k = reste.indexOf(repli);
    return k < 0 ? ordre : [...reste.slice(0, k), ...laisses, ...reste.slice(k)];
  }
  const utiles = notes.filter((x) => x.gain > 0.01).map((x) => x.a);
  const reste = notes.filter((x) => x.gain <= 0.01).map((x) => x.a);
  if (state.pendingTriggers?.length) return [...utiles, ...reste, ...(repli ? [repli] : [])];
  return [...utiles, ...(repli ? [repli] : []), ...reste];
}
