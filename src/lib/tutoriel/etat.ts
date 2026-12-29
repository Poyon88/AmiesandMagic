// PLATEAU DE DÉPART d'une leçon. On part d'une vraie partie (`initializeGame`
// puis les deux mulligans, pour que le moteur ouvre lui-même le premier tour),
// puis on RANGE les cartes comme la leçon le demande : main, pioche dans
// l'ordre, unités déjà en jeu. Fonction pure, rejouable par le vérificateur.
import { applyMulligan, initializeGame, recalculateAuras } from "@/lib/game/engine";
import type { Card, CardInstance, GameState, PlayerState } from "@/lib/game/types";
import { BOT_ID } from "@/lib/solo/acces";
import type { InstallationLecon } from "./installation";
import type { Lecon, MiseEnPlace } from "./types";

const roles = (m: MiseEnPlace) => [...m.main, ...m.pioche, ...(m.plateau ?? []), ...(m.cimetiere ?? [])];

function entrees(m: MiseEnPlace, cartes: Record<string, Card>): { card: Card; quantity: number }[] {
  const n = new Map<number, { card: Card; quantity: number }>();
  for (const r of roles(m)) {
    const card = cartes[r];
    if (!card) throw new Error(`[tutoriel] rôle inconnu : ${r}`);
    const e = n.get(card.id);
    if (e) e.quantity++; else n.set(card.id, { card, quantity: 1 });
  }
  return [...n.values()].sort((a, b) => a.card.id - b.card.id);
}

function ranger(p: PlayerState, m: MiseEnPlace, cartes: Record<string, Card>): void {
  // Tout ce que le moteur a distribué, moins ce qu'il a ajouté de lui-même
  // (Étincelle de Mana du second joueur).
  const ids = new Set(roles(m).map((r) => cartes[r].id));
  const reserve = [...p.hand, ...p.deck].filter((c) => ids.has(c.card.id));
  const prendre = (role: string): CardInstance => {
    const i = reserve.findIndex((c) => c.card.id === cartes[role].id);
    if (i < 0) throw new Error(`[tutoriel] plus d'exemplaire pour ${role}`);
    return reserve.splice(i, 1)[0];
  };
  p.hand = m.main.map(prendre);
  p.board = (m.plateau ?? []).map((r) => ({ ...prendre(r), hasSummoningSickness: false }));
  p.graveyard = (m.cimetiere ?? []).map(prendre);
  p.deck = m.pioche.map(prendre);
  if (m.pv != null) { p.hero.hp = m.pv; p.hero.maxHp = Math.max(p.hero.maxHp, m.pv); }
}

/** Graine fixe par leçon : la même leçon se déroule toujours de la même façon. */
function graine(id: string): number {
  let h = 2166136261;
  for (const ch of id) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

export function etatDeDepart(lecon: Lecon, inst: Pick<InstallationLecon, "cartes" | "heros" | "viviers">, joueurId: string): GameState {
  const { cartes, heros, viviers } = inst;
  let etat = initializeGame(
    joueurId, BOT_ID, entrees(lecon.joueur, cartes), entrees(lecon.ordinateur, cartes),
    0, graine(lecon.id), heros.joueur, heros.ordinateur, viviers.allianceCards, viviers.allSpells, null,
    lecon.decouverte ? { decouverteAlternee: true } : undefined,
  );
  etat.tokenTemplates = viviers.tokenTemplates;
  etat.machineTemplates = viviers.machineTemplates;
  etat.mutationPool = viviers.mutationPool;
  etat.linkedCardPool = viviers.linkedCards;
  etat = applyMulligan(etat, { type: "mulligan", playerId: joueurId, replacedInstanceIds: [] });
  etat = applyMulligan(etat, { type: "mulligan", playerId: BOT_ID, replacedInstanceIds: [] });
  const [moi, lui] = etat.players;
  ranger(moi, lecon.joueur, cartes);
  ranger(lui, lecon.ordinateur, cartes);
  const mana = lecon.mana ?? 1;
  moi.maxMana = mana; moi.mana = mana;
  // L'ordinateur gagnera son cristal à l'ouverture de son tour.
  lui.maxMana = mana - 1; lui.mana = mana - 1;
  recalculateAuras(moi, lui);
  recalculateAuras(lui, moi);
  return etat;
}
