// PROTOTYPE — bot HEURISTIQUE glouton à un coup d'avance.
//
// À chaque décision, il applique chaque coup candidat sur une COPIE de l'état
// (le moteur est un réducteur pur) et note la position obtenue avec `evaluer`.
// Il joue le meilleur coup s'il améliore la position actuelle, sinon il finit
// son tour. Pas de recherche en profondeur : c'est le niveau « joueur
// raisonnable » qui sert de référence pour les simulations d'équilibrage.
//
// Limite connue : appliquer un coup révèle son issue exacte (la RNG est dans
// l'état), y compris une pioche. Le bot « voit » donc l'effet immédiat d'un coup
// aléatoire — biais mineur pour un usage de simulation, à corriger avant d'en
// faire un adversaire humain (déterminisation).
import { applyAction, canAttack, getValidTargets } from "@/lib/game/engine";
import { getConqueteOffer, getFoiOffer } from "@/lib/game/engine";
import { MAX_CONQUETE, MAX_EPARGNE, MAX_FOI, MAX_INVENTIONS_MACHINE } from "@/lib/game/constants";
import { bonusDObjet, objetsDe } from "@/lib/game/items";
import type { CardInstance, GameAction, GameState, PlayerState } from "@/lib/game/types";
import { candidateActions, coupsDeRessources, seededRand, type Rand } from "./random-bot";

export interface Poids {
  heroAdverse: number;   // par PV retiré au héros adverse
  heroAllie: number;     // par PV de son propre héros
  heroAllieDanger: number; // supplément par PV quand il passe sous `seuilDanger`
  seuilDanger: number;
  creatureAllie: number; // par point (ATK + PV) de créature alliée
  creatureAdverse: number; // par point (ATK + PV) de créature adverse
  main: number;          // par carte en main
  mainParMana: number;   // + par point de coût d'une carte en main (une grosse carte vaut plus)
  manaGaspille: number;  // pénalité par mana non dépensé en fin d'évaluation
  // Valeur des points MIS DE CÔTÉ : sans elle, le bot ne verrait aucun intérêt
  // à jouer une carte qui alimente un compteur, ni rien à perdre à le vider.
  epargne: number;       // par point d'Épargne
  foi: number;           // par point de Foi
  conquete: number;      // par point de Conquête
  invention: number;     // par Invention de la machine en construction
  eveil: number;         // par point d'Éveil déjà versé
  // Objet posé SANS porteur : une part de son bonus (ATK + PV). Équipé, il vaut
  // plein pot puisque ses stats passent dans celles du porteur — d'où l'intérêt
  // de l'équiper. Sans cette valeur, poser un objet paraissait une perte.
  objetLibre: number;
  // ── ÉCHANGES ET COURSE (2026-12-25) ──────────────────────────────────────
  // Un PV du héros adverse ne vaut pas la même chose à 30 PV et à 5 : loin de
  // la mort il pèse peu (mieux vaut tenir le plateau), près de la mort il pèse
  // lourd (on finit). Trois pentes, multipliées par `heroAdverse`.
  pvPres: number;        // en dessous : pente `visagePres`
  pvLoin: number;        // au-dessus : pente `visageLoin` ; entre les deux : `visageMilieu`
  visagePres: number;
  visageMilieu: number;
  visageLoin: number;
  // L'ATTAQUE d'une unité est ce qu'elle refera à chaque tour : elle compte en
  // plus de ses stats. Côté adverse, c'est ce qui rend un nettoyage rentable.
  menace: number;        // par point d'ATK d'une unité adverse en état d'agir
  menaceAllie: number;   // par point d'ATK d'une unité alliée en état d'agir
  // Coup fatal SUR LE PLATEAU : le mien ce tour-ci (ne pas le gâcher dans un
  // échange), celui de l'adversaire au tour suivant (le désamorcer).
  letal: number;
  letalSubi: number;
  // PRESSION (2026-12-26) : le coup fatal adverse n'est pas tout ou rien. Dès
  // que l'ATK d'en face atteint la part `pressionDebut` de mes PV (et de ceux
  // de mes Provocations), une fraction de `letalSubi` s'applique, qui croît
  // jusqu'à `pression` × `letalSubi` juste avant le coup fatal. Sans elle, à
  // 13 PV devant 12 d'ATK le bot ne voyait aucun danger — l'adversaire n'avait
  // plus qu'une carte à poser — et frappait le héros au lieu de défendre.
  // 0 = l'ancien tout ou rien.
  // MESURE (600 parties par dosage contre le réglage sans pression) : 0,3 →
  // 49,7 % ; 0,6 → 49,3 % ; 1 → 49,2 % ; 0,6 dès 30 % des PV → 49,7 % (± 4,0).
  // Aucun écart de force entre bots : le terme est gardé pour ce qu'il change
  // face à un humain (il défend quand il perd la course), pas pour un gain mesuré.
  pression: number;
  pressionDebut: number;
  // ANTICIPATION (2026-12-26) : nombre de coups, parmi les mieux classés à un
  // coup d'avance, que le bot rejoue JUSQU'AU BOUT — il finit son tour, joue le
  // tour adverse à sa place, et note la position au début de son tour suivant.
  // 0 = un seul coup d'avance (le bot d'avant). Cf. `coupsHeuristiques`.
  anticipation: number;
  // PRUDENCE : part (0 à 1) du jugement donnée au PIRE des deux adversaires
  // simulés — celui qui joue comme le bot, et un adversaire AGRESSIF qui
  // frappe le héros plutôt que d'échanger. Sans elle, le bot compte sur un
  // adversaire qui échange à sa place et se permet de frapper le héros d'abord.
  prudence: number;
  // Profondeur de la SUITE D'ATTAQUES sur une même cible : une attaque qui ne
  // tue pas est notée avec les attaques alliées qui peuvent l'achever (échange
  // à plusieurs). 0 = aucun regard au-delà du coup.
  suiteAttaques: number;
  // ESSAYÉ ET ÉCARTÉ (2026-12-25) : un terme « riposte » — estimation statique
  // de ce que le plateau adverse peut prendre au tour suivant (meilleure cible
  // par attaquant, Provocations, Bouclier, PV entamés suivis). Quatre dosages,
  // 600 parties chacun contre ce réglage : 48,2 % à 50,0 % (± 4,0), aucun gain.
  // Dans ce jeu, attaquer n'expose pas davantage l'unité qui attaque : la
  // riposte ne départage donc presque aucun coup que `menace` ne départage déjà.
}

export const POIDS_DEFAUT: Poids = {
  heroAdverse: 1, heroAllie: 0.7, heroAllieDanger: 1.5, seuilDanger: 10,
  creatureAllie: 1, creatureAdverse: 1.15, main: 1.2, mainParMana: 0.15, manaGaspille: 0,
  epargne: 0.3, foi: 0.2, conquete: 0.8, invention: 0.6, eveil: 0.5, objetLibre: 0.5,
  pvPres: 8, pvLoin: 15, visagePres: 1.4, visageMilieu: 0.8, visageLoin: 0.45,
  menace: 0.6, menaceAllie: 0.3, letal: 40, letalSubi: 30, suiteAttaques: 2,
  pression: 0.6, pressionDebut: 0.5, anticipation: 0, prudence: 0,
};

/** Le bot d'AVANT le 2026-12-25 : un PV de héros vaut toujours 1, aucune notion
 *  de menace, de coup fatal ni de suite d'attaques. Gardé comme adversaire de
 *  référence pour mesurer une variante (scripts/sim/run-variantes.ts). */
export const POIDS_ANCIENS: Poids = {
  ...POIDS_DEFAUT,
  visagePres: 1, visageMilieu: 1, visageLoin: 1,
  menace: 0, menaceAllie: 0, letal: 0, letalSubi: 0, suiteAttaques: 0, pression: 0,
};

const VICTOIRE = 1e6;

function valeurCreature(c: CardInstance): number {
  const atk = Math.max(0, c.currentAttack ?? 0);
  const pv = Math.max(0, c.currentHealth ?? 0);
  // Une créature qui ne peut plus agir vaut un peu moins ; une Provocation un peu plus.
  let v = atk + pv;
  if (c.isParalyzed) v *= 0.6;
  if (c.card.keywords?.includes("taunt")) v += 1;
  // Une capacité vaut quelque chose, même sans modèle fin de chacune : sans ce
  // terme, l'Armure ou la Première frappe qu'apporte un objet ne comptaient pas.
  v += 0.5 * (c.card.keywords?.length ?? 0);
  if (c.hasDivineShield) v += Math.min(atk, 3);
  return v;
}

/** Ce qu'un objet promet tant qu'il n'est pas porté : une part de son bonus
 *  et de ses capacités. Toujours en dessous de ce qu'il vaut une fois équipé. */
function potentielObjet(o: CardInstance, w: Poids): number {
  const b = bonusDObjet(o);
  return w.objetLibre * (b.atk + b.pv) + 0.3 * (o.card.keywords?.length ?? 0) + 0.3;
}

function pvHeros(p: PlayerState): number { return p.hero.hp + (p.hero.armor ?? 0); }

/** Ce que pèsent les PV restants du héros adverse : chaque PV compte d'autant
 *  plus qu'il est proche du dernier. */
function poidsPvAdverse(pv: number, w: Poids): number {
  const p = Math.max(0, pv);
  return w.visagePres * Math.min(p, w.pvPres)
    + w.visageMilieu * Math.min(Math.max(p - w.pvPres, 0), Math.max(w.pvLoin - w.pvPres, 0))
    + w.visageLoin * Math.max(p - w.pvLoin, 0);
}

const aProvocation = (c: CardInstance) => !!c.card.keywords?.includes("taunt");
/** ATK qu'une unité pourra porter à son prochain tour d'attaque. */
const atkDurable = (c: CardInstance) => (c.isParalyzed ? 0 : Math.max(0, c.currentAttack ?? 0));
/** ATK encore disponible CE tour-ci contre un héros. */
function atkCeTour(c: CardInstance): number {
  if (c.isParalyzed || c.tapped || c.hasSummoningSickness) return 0;
  return Math.max(0, c.currentAttack ?? 0) * Math.max(0, c.attacksRemaining ?? 0);
}

/** Valeur de la position du point de vue de `moi` (id joueur). */
export function evaluer(state: GameState, moi: string, w: Poids = POIDS_DEFAUT): number {
  if (state.winner) return state.winner === moi ? VICTOIRE : -VICTOIRE;
  const me = state.players.find((p) => p.id === moi)!;
  const opp = state.players.find((p) => p.id !== moi)!;
  const pvMoi = pvHeros(me);
  let v = 0;
  const pvAdv = pvHeros(opp);
  v -= w.heroAdverse * poidsPvAdverse(pvAdv, w);
  // MENACE : l'ATK qui reste sur la table frappera encore.
  const atkAdverse = opp.board.reduce((s, c) => s + atkDurable(c), 0);
  v -= w.menace * atkAdverse;
  v += w.menaceAllie * me.board.reduce((s, c) => s + atkDurable(c), 0);
  // COUP FATAL en vue. Le mien : c'est mon tour, rien n'est en attente, aucune
  // Provocation en face, et ce qui peut encore attaquer suffit. Celui d'en
  // face : son ATK dépasse mes PV et ceux de mes Provocations.
  if (w.letal && state.players[state.currentPlayerIndex].id === moi && !state.pendingTriggers?.length
      && !opp.board.some(aProvocation) && me.board.reduce((s, c) => s + atkCeTour(c), 0) >= pvAdv) v += w.letal;
  if (w.letalSubi) {
    const rempart = pvMoi + me.board.reduce((s, c) => s + (aProvocation(c) ? Math.max(0, c.currentHealth ?? 0) : 0), 0);
    if (atkAdverse >= rempart) v -= w.letalSubi;
    else if (w.pression > 0 && rempart > 0 && w.pressionDebut < 1) {
      v -= w.letalSubi * w.pression * Math.max(0, (atkAdverse / rempart - w.pressionDebut) / (1 - w.pressionDebut));
    }
  }
  v += w.heroAllie * pvMoi + w.heroAllieDanger * Math.min(pvMoi - w.seuilDanger, 0);
  v += w.creatureAllie * me.board.reduce((s, c) => s + valeurCreature(c), 0);
  v -= w.creatureAdverse * opp.board.reduce((s, c) => s + valeurCreature(c), 0);
  v += me.hand.reduce((s, c) => s + (c.card.card_type === "item"
    ? potentielObjet(c, w)
    : w.main + w.mainParMana * Math.min(c.card.mana_cost ?? 0, 8)), 0);
  v += w.epargne * (me.epargne ?? 0) + w.foi * (me.foi ?? 0) + w.conquete * (me.conquete ?? 0);
  v += w.invention * (me.machine?.inventions ?? 0);
  // OBJETS : en main, ils valent leur potentiel ; posés sans porteur, un peu
  // plus (ils sont en jeu) ; équipés, leur bonus passe dans le porteur et vaut
  // davantage encore — l'ordre main < posé < équipé pousse à les jouer.
  for (const o of objetsDe(me)) if (!o.equippedToInstanceId) v += potentielObjet(o, w) + 0.2;
  v += w.eveil * (me.eveil ?? []).reduce((s, e) => s + Math.max(0, (e.instance.card.eveil_cost ?? 0) - e.remaining), 0);
  return v;
}

/** Une DÉPENSE de compteur est-elle opportune maintenant ? L'évaluation dit
 *  quel coup est le meilleur ; ces règles disent si c'est le MOMENT de vider la
 *  réserve plutôt que de la laisser grossir :
 *  · compteur au plafond (il ne peut plus rien gagner) ;
 *  · ce qu'on obtient tient sa place dans la courbe : coût ≥ mana max − 2 (entre
 *    2 et 5). Viser « ≥ mana max » laissait la réserve dormir toute la fin de
 *    partie, le mana montant plus vite que les compteurs ;
 *  · son héros est en danger (on prend ce qui est là) ;
 *  · la Conquête ne se dépense qu'au palier : on la prend dès qu'elle y est. */
export function depenseOpportune(state: GameState, a: GameAction, w: Poids = POIDS_DEFAUT): boolean {
  const me = state.players[state.currentPlayerIndex];
  const danger = pvHeros(me) <= w.seuilDanger;
  const courbe = me.maxMana;
  // Plafonné à 5 : en fin de partie le mana max atteint 10, et « mana max − 2 »
  // ne serait plus jamais atteint — une carte à 5 tient toujours sa place.
  const seuil = (plafond: number) => Math.min(plafond, 5, Math.max(2, courbe - 2));
  switch (a.type) {
    case "spend_epargne": {
      const n = me.epargne ?? 0;
      return n >= seuil(MAX_EPARGNE) || danger;
    }
    case "spend_foi": {
      const n = me.foi ?? 0;
      const offre = getFoiOffer(state).find((c) => c.instanceId === a.cardInstanceId);
      return n >= MAX_FOI || danger || (offre?.card.mana_cost ?? 0) >= seuil(n);
    }
    case "spend_conquete":
      return (me.conquete ?? 0) >= MAX_CONQUETE || getConqueteOffer(state).length > 0;
    case "take_machine": {
      const n = me.machine?.inventions ?? 0;
      return n >= seuil(MAX_INVENTIONS_MACHINE) || danger;
    }
    default:
      return true;
  }
}

/** Qui choisit maintenant : le contrôleur d'un déclencheur en attente, sinon le joueur actif. */
export function decideur(state: GameState): string {
  return state.pendingTriggers?.[0]?.controllerId ?? state.players[state.currentPlayerIndex].id;
}

/** Meilleure position atteignable en continuant d'attaquer `cibleId` avec les
 *  unités du joueur actif, sur `profondeur` attaques au plus. `-Infinity` si la
 *  cible n'est plus là, si la main a changé ou si un choix est en attente. */
function suiteSurCible(state: GameState, cibleId: string, moi: string, w: Poids, profondeur: number): number {
  if (profondeur <= 0 || state.phase !== "playing" || state.pendingTriggers?.length || state.attaqueSuspendue) return -Infinity;
  const actif = state.players[state.currentPlayerIndex];
  if (actif.id !== moi) return -Infinity;
  if (!state.players[1 - state.currentPlayerIndex].board.some((c) => c.instanceId === cibleId)) return -Infinity;
  let meilleur = -Infinity;
  for (const c of actif.board) {
    if (!canAttack(state, c.instanceId) || !getValidTargets(state, c.instanceId).includes(cibleId)) continue;
    let apres: GameState;
    try { apres = applyAction(state, { type: "attack", attackerInstanceId: c.instanceId, targetInstanceId: cibleId }); } catch { continue; }
    if (apres === state) continue;
    meilleur = Math.max(meilleur, evaluer(apres, moi, w), suiteSurCible(apres, cibleId, moi, w, profondeur - 1));
  }
  return meilleur;
}

/** Note d'UN coup du point de vue de `moi` : la position obtenue en l'appliquant,
 *  avec les deux regards d'un cran plus loin (objet posé puis équipé, mana
 *  gagné puis dépensé). `null` si le moteur refuse le coup. Extrait de
 *  `coupsHeuristiques` pour que le bot ÉQUITABLE (src/lib/solo) note le même
 *  coup sur plusieurs vues déterminisées ; l'ordre des tirages est inchangé. */
export function noterCoup(state: GameState, a: GameAction, moi: string, rand: Rand, w: Poids = POIDS_DEFAUT, variantes = 6): number | null {
  let suivant: GameState;
  try { suivant = applyAction(state, a); } catch { return null; }
  if (suivant === state) return null;
  let v = evaluer(suivant, moi, w);
  // ATTAQUE QUI NE TUE PAS : on la note avec les attaques alliées qui peuvent
  // achever la même cible. Sans ce regard, un échange à plusieurs (deux petites
  // unités pour une grosse) paraissait mauvais dès son premier coup, et le bot
  // préférait frapper le héros.
  if (a.type === "attack" && w.suiteAttaques > 0) v = Math.max(v, suiteSurCible(suivant, a.targetInstanceId, moi, w, w.suiteAttaques));
  // POSER UN OBJET : on le note avec le meilleur équipement qui peut suivre
  // dans la foulée — sans ce regard d'un coup plus loin, le bot ne voyait
  // jamais l'intérêt de poser un objet seul.
  if (a.type === "play_card" && !a.fromEveil && !a.fromGraveyard) {
    const pose = state.players[state.currentPlayerIndex].hand.find((c) => c.instanceId === a.cardInstanceId);
    if (pose?.card.card_type === "item") {
      for (const e of coupsDeRessources(suivant, rand, variantes)) {
        if (e.type !== "equip_item" || e.itemInstanceId !== a.cardInstanceId) continue;
        try {
          const apres = applyAction(suivant, e);
          if (apres !== suivant) v = Math.max(v, evaluer(apres, moi, w));
        } catch { /* équipement refusé : on garde la note de la pose seule */ }
      }
    }
  }
  // GAIN DE MANA pour ce tour (Étincelle de mana, Afflux…) : ce mana ne vaut
  // que par ce qu'il permet de jouer ensuite. On note donc le coup avec le
  // meilleur coup qu'il rend possible — un seul cran, pas de récursion. Sans
  // ce regard, l'Étincelle restait en main dans 100 % des parties.
  const actif = state.currentPlayerIndex;
  if (suivant.phase === "playing" && suivant.currentPlayerIndex === actif && !suivant.pendingTriggers?.length
      && suivant.players[actif].mana > state.players[actif].mana) {
    for (const b of candidateActions(suivant, rand, variantes)) {
      if (b.type === "end_turn" || b.type === "auto_resolve_pending_triggers") continue;
      if (!depenseOpportune(suivant, b, w)) continue;
      try {
        const apres = applyAction(suivant, b);
        if (apres !== suivant) v = Math.max(v, evaluer(apres, moi, w));
      } catch { /* coup refusé : sans effet sur la note */ }
    }
  }
  return v;
}

/** Garde-fou d'une suite simulée : un tour et demi ne demande jamais autant de coups. */
const MAX_COUPS_SUITE = 60;

/** Position au DÉBUT DU PROCHAIN TOUR de `moi` si `a` est joué maintenant : les
 *  deux joueurs continuent à un coup d'avance (le bot finit son tour, puis joue
 *  celui d'en face comme il jouerait le sien). `null` si le moteur refuse `a`.
 *  Les tirages de la suite viennent d'une graine FIXE, la même pour tous les
 *  coups comparés : leurs notes ne diffèrent que par le coup lui-même. */
export function noterAvecSuite(
  state: GameState, a: GameAction, moi: string, w: Poids = POIDS_DEFAUT, variantes = 6,
  // Poids prêtés à l'ADVERSAIRE pendant la suite (défaut : les miens).
  wAdverse: Poids = w,
): number | null {
  let s: GameState;
  try { s = applyAction(state, a); } catch { return null; }
  if (s === state) return null;
  const w1: Poids = { ...w, anticipation: 0 };
  const w2: Poids = { ...wAdverse, anticipation: 0 };
  const rand = seededRand(977);
  const moiActif = (x: GameState) => x.players[x.currentPlayerIndex].id === moi;
  // On s'arrête quand la main me revient APRÈS un tour adverse.
  let adverseVu = !moiActif(state);
  for (let n = 0; n < MAX_COUPS_SUITE && s.phase === "playing"; n++) {
    if (!moiActif(s)) adverseVu = true;
    else if (adverseVu && !s.pendingTriggers?.length) break;
    let avance = false;
    for (const act of coupsHeuristiques(s, rand, decideur(s) === moi ? w1 : w2, variantes)) {
      let suivant: GameState;
      try { suivant = applyAction(s, act); } catch { continue; }
      if (suivant === s) continue;
      // La photo intermédiaire d'une attaque ne sert qu'à l'animation (cf. simulate.ts).
      if (suivant.onAttackWave) suivant.onAttackWave = undefined;
      s = suivant; avance = true;
      break;
    }
    if (!avance) break;
  }
  return evaluer(s, moi, w);
}

/** L'adversaire AGRESSIF : il fait la course au héros et n'échange presque pas. */
export function poidsAgressifs(w: Poids): Poids {
  return { ...w, visagePres: 3 * w.visagePres, visageMilieu: 3 * w.visageMilieu, visageLoin: 3 * w.visageLoin, menace: 0, creatureAdverse: 0.5 * w.creatureAdverse };
}

/** Note d'un coup avec sa suite, selon `w.prudence` : la suite face au bot
 *  lui-même, tirée vers la pire des deux quand l'adversaire agressif fait mieux. */
export function noterPrudemment(state: GameState, a: GameAction, moi: string, w: Poids = POIDS_DEFAUT, variantes = 6): number | null {
  const calme = noterAvecSuite(state, a, moi, w, variantes);
  if (calme === null || !(w.prudence > 0)) return calme;
  const agressif = noterAvecSuite(state, a, moi, w, variantes, poidsAgressifs(w));
  return agressif === null ? calme : (1 - w.prudence) * calme + w.prudence * Math.min(calme, agressif);
}

/** Reclasse les coups notés à un coup d'avance en rejouant les mieux placés
 *  jusqu'au début du tour suivant (`noterAvecSuite`), par paquets de
 *  `w.anticipation`. Un coup n'est gardé devant la fin de tour que s'il laisse
 *  une meilleure position qu'elle APRÈS la réponse adverse — c'est ce qui fait
 *  préférer un échange à un coup au héros que l'adversaire punirait. */
export function classerAvecSuite(
  state: GameState, moi: string, notes: readonly { a: GameAction; v: number }[], repli: GameAction | null,
  w: Poids = POIDS_DEFAUT, variantes = 6, noter: (a: GameAction) => number | null = (a) => noterPrudemment(state, a, moi, w, variantes),
  // Note de la position actuelle à un coup d'avance : départage un coup dont la
  // suite vaut exactement celle de la fin de tour.
  ici = -Infinity,
): GameAction[] {
  const doitChoisir = !!state.pendingTriggers?.length;
  const base = !doitChoisir && repli ? noter(repli) : null;
  const seuil = base === null ? -Infinity : base + 0.01;
  const creuses: { a: GameAction; v: number; suite: number }[] = [];
  const paquet = Math.max(1, Math.floor(w.anticipation));
  // Meilleur que finir le tour — ou ÉGAL après la réponse adverse mais utile
  // tout de suite : à suite égale, le coup ne coûte rien, autant le jouer.
  const bon = (c: { v: number; suite: number }) => c.suite > seuil || (base !== null && Math.abs(c.suite - base) <= 0.01 && c.v > ici + 0.01);
  // Deux paquets au plus : si rien ne bat la fin de tour dans le premier, on
  // regarde le suivant avant de renoncer.
  for (let debut = 0; debut < Math.min(notes.length, 2 * paquet); debut += paquet) {
    for (const n of notes.slice(debut, debut + paquet)) {
      const suite = noter(n.a);
      if (suite !== null) creuses.push({ ...n, suite });
    }
    if (creuses.some(bon)) break;
  }
  creuses.sort((x, y) => y.suite - x.suite || y.v - x.v);
  const vus = new Set(creuses.map((c) => c.a));
  const bons = creuses.filter(bon).map((c) => c.a);
  const autres = [...creuses.filter((c) => !bon(c)).map((c) => c.a), ...notes.filter((n) => !vus.has(n.a)).map((n) => n.a)];
  if (doitChoisir) return [...bons, ...autres, ...(repli ? [repli] : [])];
  return [...bons, ...(repli ? [repli] : []), ...autres];
}

/** Coups classés du meilleur au moins bon. La fin de tour (ou la résolution
 *  automatique) est placée là où elle se range : juste après les coups qui
 *  améliorent la position. */
export function coupsHeuristiques(state: GameState, rand: Rand, w: Poids = POIDS_DEFAUT, variantes = 6): GameAction[] {
  if (state.phase === "mulligan") {
    // Garde la main, sauf les cartes trop chères pour le début de partie.
    return state.players.flatMap((p, i) => state.mulliganReady[i] ? [] : [{
      type: "mulligan" as const, playerId: p.id,
      replacedInstanceIds: p.hand.filter((c) => (c.card.mana_cost ?? 0) >= 5).map((c) => c.instanceId),
    }]);
  }
  const moi = decideur(state);
  const ici = evaluer(state, moi, w);
  const notes: { a: GameAction; v: number }[] = [];
  let repli: GameAction | null = null;
  for (const a of candidateActions(state, rand, variantes)) {
    if (a.type === "end_turn" || a.type === "auto_resolve_pending_triggers") { repli = a; continue; }
    if (!depenseOpportune(state, a, w)) continue;
    const v = noterCoup(state, a, moi, rand, w, variantes);
    if (v === null) continue;
    notes.push({ a, v });
  }
  notes.sort((x, y) => y.v - x.v);
  if (w.anticipation > 0 && state.phase === "playing" && notes.length) return classerAvecSuite(state, moi, notes, repli, w, variantes, undefined, ici);
  const utiles = notes.filter((n) => n.v > ici + 0.01).map((n) => n.a);
  const reste = notes.filter((n) => n.v <= ici + 0.01).map((n) => n.a);
  // Un déclencheur en attente DOIT être résolu : on y prend le meilleur choix,
  // même s'il dégrade la position.
  if (state.pendingTriggers?.length) return [...utiles, ...reste, ...(repli ? [repli] : [])];
  return [...utiles, ...(repli ? [repli] : []), ...reste];
}
