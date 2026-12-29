// LECTEUR DE LEÇON — logique pure : quel geste est permis à cette étape, quel
// coup l'ordinateur doit jouer, quand passer à la suite. L'écran
// (`useLecon`) ne fait que brancher ces fonctions sur le store.
import type { Card, GameAction, GameState, PlayerState } from "@/lib/game/types";
import type { CoupEcrit, Etape, Geste, Lecon } from "./types";

const joueurDe = (etat: GameState, id: string): PlayerState => etat.players.find((p) => p.id === id)!;
const autreQue = (etat: GameState, id: string): PlayerState => etat.players.find((p) => p.id !== id)!;

function estCarte(etat: GameState, instanceId: string, carte: Card | undefined): boolean {
  if (!carte) return true;
  for (const p of etat.players) {
    for (const c of [...p.hand, ...p.board, ...(p.items ?? []), ...p.graveyard]) if (c.instanceId === instanceId) return c.card.id === carte.id;
  }
  return false;
}

/** L'action réalise-t-elle le geste attendu ? `etat` : AVANT l'action. */
export function gesteAccompli(geste: Geste, action: GameAction, etat: GameState, cartes: Record<string, Card>): boolean {
  switch (geste.action) {
    case "fin-de-tour": return action.type === "end_turn";
    case "pouvoir": return action.type === "hero_power";
    case "activer": {
      if (action.type !== "tap_activate") return false;
      if (!estCarte(etat, action.sourceInstanceId, geste.avec ? cartes[geste.avec] : undefined)) return false;
      if (!geste.sur) return true;
      const cibles = [action.targetInstanceId, ...Object.values(action.targetMap ?? {})];
      return geste.sur === "heros" ? cibles.includes("enemy_hero") : cibles.some((id) => !!id && estCarte(etat, id, cartes[geste.sur!]));
    }
    case "equiper": {
      if (action.type !== "equip_item") return false;
      const objet = etat.players.flatMap((p) => p.items ?? []).find((o) => o.instanceId === action.itemInstanceId);
      if (geste.objet && objet?.card.id !== cartes[geste.objet]?.id) return false;
      return !geste.sur || estCarte(etat, action.targetInstanceId, cartes[geste.sur]);
    }
    case "jouer":
      return action.type === "play_card"
        && estCarte(etat, action.cardInstanceId, geste.carte ? cartes[geste.carte] : undefined)
        && (!geste.sur || [action.targetInstanceId, action.graveyardTargetInstanceId, ...Object.values(action.targetMap ?? {})].some((id) => !!id && estCarte(etat, id, cartes[geste.sur!])));
    case "attaquer": {
      if (action.type !== "attack") return false;
      if (!estCarte(etat, action.attackerInstanceId, geste.avec ? cartes[geste.avec] : undefined)) return false;
      if (geste.cible == null) return true;
      if (geste.cible === "heros") return action.targetInstanceId === "enemy_hero";
      return estCarte(etat, action.targetInstanceId, cartes[geste.cible]);
    }
  }
}

/** Les actions qui ne sont jamais un « geste » du joueur : réponses à un choix
 *  que le moteur lui pose, abandon. Elles passent toujours. */
const TOUJOURS_PERMISES = new Set<GameAction["type"]>(["concede", "resolve_pending_trigger", "auto_resolve_pending_triggers", "mulligan"]);

/** Le joueur a-t-il le droit de faire cette action à cette étape ? */
export function actionPermise(etape: Etape | undefined, action: GameAction, etat: GameState, cartes: Record<string, Card>): boolean {
  if (TOUJOURS_PERMISES.has(action.type)) return true;
  if (!etape) return true;
  switch (etape.type) {
    case "exercice": return true;
    case "geste": return gesteAccompli(etape.geste, action, etat, cartes);
    default: return false;
  }
}

/** Traduit un coup écrit en action du moteur ; `null` s'il n'est pas jouable
 *  (carte absente) — l'ordinateur passe alors au coup suivant. */
export function coupEnAction(coup: CoupEcrit, etat: GameState, botId: string, cartes: Record<string, Card>): GameAction | null {
  const bot = joueurDe(etat, botId), humain = autreQue(etat, botId);
  if ("jouer" in coup) {
    const c = bot.hand.find((x) => x.card.id === cartes[coup.jouer]?.id);
    return c ? { type: "play_card", cardInstanceId: c.instanceId } : null;
  }
  const avec = bot.board.find((x) => x.card.id === cartes[coup.attaquer]?.id && !x.hasAttacked && !x.hasSummoningSickness);
  if (!avec) return null;
  if (coup.cible === "heros") return { type: "attack", attackerInstanceId: avec.instanceId, targetInstanceId: "enemy_hero" };
  const cible = humain.board.find((x) => x.card.id === cartes[coup.cible]?.id);
  return cible ? { type: "attack", attackerInstanceId: avec.instanceId, targetInstanceId: cible.instanceId } : null;
}

/** Prochain coup ÉCRIT de l'ordinateur pour ce tour, à partir du `curseur`
 *  (nombre de coups écrits déjà consommés). `null` : la leçon n'a rien écrit
 *  pour ce tour. Un coup injouable est sauté ; la liste épuisée, il passe. */
export function coupEcritSuivant(
  lecon: Pick<Lecon, "ordinateurJoue">, etat: GameState, botId: string, cartes: Record<string, Card>, curseur: number,
): { action: GameAction; curseur: number } | null {
  const ecrits = lecon.ordinateurJoue?.[etat.turnNumber];
  if (!ecrits) return null;
  for (let i = curseur; i < ecrits.length; i++) {
    const action = coupEnAction(ecrits[i], etat, botId, cartes);
    if (action) return { action, curseur: i + 1 };
  }
  return { action: { type: "end_turn" }, curseur: ecrits.length };
}

type Cartes = Record<string, Card>;
const enJeu = (p: PlayerState, role: string, cartes: Cartes) => p.board.find((c) => c.card.id === cartes[role]?.id);

/** Conditions courantes, pour écrire les leçons. */
export const cond = {
  monTour: (tour?: number) => (etat: GameState, moi: string) =>
    etat.players[etat.currentPlayerIndex].id === moi && (tour == null || etat.turnNumber >= tour),
  unitesEnJeu: (n: number) => (etat: GameState, moi: string) => joueurDe(etat, moi).board.length >= n,
  plateauAdverseVide: () => (etat: GameState, moi: string) => autreQue(etat, moi).board.length === 0,
  /** L'unité adverse de ce rôle n'est plus en jeu. */
  adverseTombee: (role: string) => (etat: GameState, moi: string, cartes: Cartes) => !enJeu(autreQue(etat, moi), role, cartes),
  /** Mon unité de ce rôle est toujours en jeu. */
  enVie: (role: string) => (etat: GameState, moi: string, cartes: Cartes) => !!enJeu(joueurDe(etat, moi), role, cartes),
  adverseParalysee: (role: string) => (etat: GameState, moi: string, cartes: Cartes) => !!enJeu(autreQue(etat, moi), role, cartes)?.isParalyzed,
  /** Mon unité de ce rôle a plus d'attaque que sa valeur imprimée. */
  renforcee: (role: string) => (etat: GameState, moi: string, cartes: Cartes) => {
    const u = enJeu(joueurDe(etat, moi), role, cartes);
    return !!u && u.currentAttack > (u.baseAttack ?? 0);
  },
  adverseBlessee: (role: string) => (etat: GameState, moi: string, cartes: Cartes) => {
    const u = enJeu(autreQue(etat, moi), role, cartes);
    return !u || u.currentHealth < u.maxHealth;
  },
  aAttaque: (role: string) => (etat: GameState, moi: string, cartes: Cartes) => !!enJeu(joueurDe(etat, moi), role, cartes)?.hasAttacked,
  /** Mon unité de ce rôle a utilisé son pouvoir activable ce tour-ci. */
  activee: (role: string) => (etat: GameState, moi: string, cartes: Cartes) => {
    // Une attaque engage aussi l'unité : seule une unité engagée SANS avoir attaqué s'est activée.
    const u = enJeu(joueurDe(etat, moi), role, cartes);
    return !!u?.tapped && !u.hasAttacked;
  },
  /** Mon objet de ce rôle est fixé sur une unité. */
  equipe: (role: string) => (etat: GameState, moi: string, cartes: Cartes) =>
    !!(joueurDe(etat, moi).items ?? []).find((o) => o.card.id === cartes[role]?.id)?.equippedToInstanceId,
  enMain: (role: string) => (etat: GameState, moi: string, cartes: Cartes) => joueurDe(etat, moi).hand.some((c) => c.card.id === cartes[role]?.id),
  mainAuMoins: (n: number) => (etat: GameState, moi: string) => joueurDe(etat, moi).hand.length >= n,
  compteur: (nom: "epargne" | "foi" | "conquete" | "exploration", min: number) => (etat: GameState, moi: string) => (joueurDe(etat, moi)[nom] ?? 0) >= min,
  ou: (...cs: ((etat: GameState, moi: string, cartes: Cartes) => boolean)[]) => (etat: GameState, moi: string, cartes: Cartes) => cs.some((c) => c(etat, moi, cartes)),
  /** L'Épargne a été dépensée : le compteur existe et il est revenu à 0. */
  epargneDepensee: () => (etat: GameState, moi: string) => joueurDe(etat, moi).epargne === 0,
  emblemePose: () => (etat: GameState, moi: string) => joueurDe(etat, moi).emblems.length > 0,
  objetPose: (role: string) => (etat: GameState, moi: string, cartes: Cartes) => (joueurDe(etat, moi).items ?? []).some((o) => o.card.id === cartes[role]?.id),
  sansChoixEnAttente: () => (etat: GameState) => !(etat.pendingTriggers?.length),
  herosAdverseBlesse: () => (etat: GameState, moi: string) => autreQue(etat, moi).hero.hp < autreQue(etat, moi).hero.maxHp,
  monHerosBlesse: () => (etat: GameState, moi: string) => joueurDe(etat, moi).hero.hp < joueurDe(etat, moi).hero.maxHp,
  pouvoirUtilise: () => (etat: GameState, moi: string) => joueurDe(etat, moi).hero.heroPowerUsedThisTurn,
  /** La partie est gagnée : le héros adverse est tombé. */
  victoire: () => (etat: GameState, moi: string) => etat.phase === "finished" && etat.winner === moi,
  et: (...cs: ((etat: GameState, moi: string, cartes: Cartes) => boolean)[]) => (etat: GameState, moi: string, cartes: Cartes) => cs.every((c) => c(etat, moi, cartes)),
};
