// État de partie SANS ses viviers statiques (plusieurs Mo) : ce qui voyage vers
// le worker du bot et ce qui est sauvegardé dans le navigateur. Même allègement
// que l'instantané `match_state` d'une partie en ligne.
import type { GameState } from "@/lib/game/types";

export type Viviers = Pick<GameState, "allianceCardPool" | "allSpellsPool" | "tokenTemplates" | "machineTemplates" | "mutationPool" | "linkedCardPool">;

export function alleger(etat: GameState): GameState {
  const { allianceCardPool: _f, allSpellsPool: _a, tokenTemplates: _t, machineTemplates: _m, mutationPool: _mu, linkedCardPool: _l, ...reste } = etat;
  void _f; void _a; void _t; void _m; void _mu; void _l;
  return reste as GameState;
}

export function viviersDe(etat: GameState): Viviers {
  return {
    allianceCardPool: etat.allianceCardPool, allSpellsPool: etat.allSpellsPool, tokenTemplates: etat.tokenTemplates,
    machineTemplates: etat.machineTemplates, mutationPool: etat.mutationPool, linkedCardPool: etat.linkedCardPool,
  };
}
