// « POUR QUEL EFFET JE CHOISIS ? »
//
// Quand une pose demande un choix (une cible sur le plateau, une carte du
// cimetière, du deck, une Sélection…), l'écran doit dire pour QUEL effet. Ce
// module le retrouve à partir de l'état de ciblage du magasin, et rend le nom
// et la phrase de chaque effet que le choix sert.
//
// Le PREMIER effet est celui qui reçoit le choix. Les suivants existent parce
// que, sur une unité, un seul choix sert tous ses effets du même genre : la
// carte désignée au cimetière va à l'Exhumation, puis à l'Héritage, puis au
// Rappel ; la cible désignée sur le plateau sert tous ses mots-clés ciblés.
// C'est la règle du moteur (cf. effetsDuChoixCimetiere / effetsDeLaCibleDUnite) ;
// on l'AFFICHE ici, on ne la décide pas.
//
// Module PUR : aucun accès au magasin ni à React, donc testable tel quel. Les
// textes viennent des descripteurs existants ; sans traducteur (`t`), ils
// retombent sur le français.
import type { SafeT } from "@/i18n/config";
import type {
  Capability, Card, CardInstance, GameState, HeroPowerEffect, Keyword, KeywordInstance,
  PlayerState, SpellKeywordInstance, SpellTargetSlot, TokenTemplate,
} from "./types";
import { getCapabilities } from "./capability-adapter";
import { composedKeywordName, describeComposedCap } from "./composed-display";
import { carteAvecPrimeDeTempo, effetDuCreneau, effetsDeLaCibleDUnite, effetsDuChoixCimetiere, prochainChoixCimetiere } from "./engine";
import { effetsDuPouvoir } from "./hero-power";
import { decrireEffetPouvoir } from "./hero-power-text";
import { describeKeyword } from "./keyword-display";
import { applyKeywordValueToLabel, buildKeywordDisplayEntries, getKeywordDisplayLabel } from "./keyword-labels";
import { getSpellKeywordDesc, getSpellKeywordLabel } from "./spell-keywords";

/** Un effet servi par le choix en cours. */
export interface EffetDuChoix {
  nom: string;
  phrase: string | null;
}

/** Ce que le module lit de l'état de ciblage — un sous-ensemble du magasin. */
export interface EtatDuChoix {
  gameState: GameState | null;
  targetingMode: string;
  selectedCardInstanceId: string | null;
  spellTargetSlots: SpellTargetSlot[];
  currentTargetSlotIndex: number;
  pendingComposedGraveyard: { caps: { uid: string; count: number }[]; capIndex: number; context: "spell" | "creature" | "hero_power" } | null;
  /** Cartes du cimetière déjà désignées par l'unité en cours de pose (mot-clé → carte). */
  cimetierePris?: Partial<Record<string, string>>;
  deckPickerKeyword: string | null;
  learnPickerFor: string | null;
  selectionPickerKeyword: string | null;
  pendingHeroPowerSelection: boolean;
  pendingEpargneSelection: boolean;
  pendingFoiSelection: boolean;
  pendingConqueteSelection: boolean;
  pouvoirEnCours: { i: number } | null;
  pendingTapSourceId: string | null;
  pendingTapInstanceIdx: number | null;
  pendingTapComposedUid: string | null;
  pendingEquipItemId: string | null;
}

/** La carte EN COURS DE POSE, où qu'elle soit : main, éveil, cimetière (Seconde
 *  vie) ou sort mémorisé par une unité (Apprentissage). */
export function carteDuChoix(joueur: PlayerState, instanceId: string | null): CardInstance | undefined {
  if (!instanceId) return undefined;
  return joueur.hand.find(c => c.instanceId === instanceId)
    ?? joueur.board.find(c => c.apprentissageSpell?.instanceId === instanceId)?.apprentissageSpell
    ?? (joueur.eveil ?? []).find(e => e.instance.instanceId === instanceId)?.instance
    ?? joueur.graveyard.find(c => c.instanceId === instanceId);
}

/** Nom et phrase d'un mot-clé d'UNITÉ tel qu'il est écrit sur cette carte. */
function effetDeMotCle(card: Card, kw: Keyword, tokens: TokenTemplate[] | undefined, t?: SafeT, instance?: KeywordInstance): EffetDuChoix {
  const entree = instance
    ? { kw, x: instance.x, instance }
    // L'instance D'ENTRÉE en jeu (sans mode propre). `mode` de l'entrée ne
    // convient pas : il vaut la teinte par défaut de l'icône, jamais vide.
    : buildKeywordDisplayEntries(card).find(e => e.kw === kw && !e.instance?.mode) ?? { kw, x: undefined, instance: undefined };
  return {
    nom: applyKeywordValueToLabel(kw, getKeywordDisplayLabel(kw, t), entree.x, entree.instance),
    phrase: describeKeyword(kw, { card, instance: entree.instance, x: entree.x, tokens }, t),
  };
}

/** Nom et phrase d'un mot-clé d'ACTION. */
function effetDAction(card: Card, kw: SpellKeywordInstance, tokens: TokenTemplate[] | undefined, t?: SafeT): EffetDuChoix {
  return { nom: getSpellKeywordLabel(kw, t), phrase: getSpellKeywordDesc(kw, card, tokens, t) };
}

/** Nom et phrase d'un effet COMPOSÉ. Le nom peut manquer (effet sans icône de
 *  mot-clé) : la phrase suffit alors. */
function effetCompose(cap: Capability, tokens: TokenTemplate[] | undefined, t?: SafeT): EffetDuChoix {
  const phrase = describeComposedCap(cap, tokens, t) || null;
  return { nom: composedKeywordName(cap, t), phrase };
}

/** Un mot-clé cherché d'abord côté action, puis côté unité : les fenêtres de
 *  deck et les Sélections s'ouvrent pour les deux types de carte. */
function effetNomme(card: Card, id: string, tokens: TokenTemplate[] | undefined, t?: SafeT): EffetDuChoix {
  const dAction = card.card_type === "spell" ? (card.spell_keywords ?? []).find(k => k.id === id) : undefined;
  return dAction ? effetDAction(card, dAction, tokens, t) : effetDeMotCle(card, id as Keyword, tokens, t);
}

function effetDePouvoir(effet: HeroPowerEffect | undefined, i: number, tokens: TokenTemplate[] | undefined, t?: SafeT): EffetDuChoix[] {
  if (!effet) return [];
  const phrase = decrireEffetPouvoir(effet, i, tokens, t);
  const nom = effet.mode === "composed" && effet.composed
    ? composedKeywordName({ uid: "", trigger: "spell_resolution", effectKind: "immediate", abilityId: "_composed", composed: effet.composed } as Capability, t)
    : getKeywordDisplayLabel(effet.keywordId as Keyword, t);
  return [{ nom, phrase }];
}

/** Les effets que sert le choix en cours, le premier recevant le choix.
 *  Tableau vide : rien à annoncer (mode sans choix, ou effet introuvable). */
export function effetsDuChoixEnCours(etat: EtatDuChoix, t?: SafeT): EffetDuChoix[] {
  const gs = etat.gameState;
  if (!gs) return [];
  const joueur = gs.players[gs.currentPlayerIndex];
  const tokens = gs.tokenTemplates;
  const mode = etat.targetingMode;
  const brute = carteDuChoix(joueur, etat.selectedCardInstanceId)?.card;
  // Une unité encore en main se décrit avec les valeurs qu'elle aura à sa pose
  // (prime de Lune / Soleil) : ce sont elles que le ciblage et la résolution
  // appliquent.
  const carte = brute && joueur.hand.some(c => c.card === brute) ? carteAvecPrimeDeTempo(gs, brute) : brute;
  const pouvoir = () => effetDePouvoir(effetsDuPouvoir(joueur.hero.heroDefinition)[etat.pouvoirEnCours?.i ?? -1], etat.pouvoirEnCours?.i ?? 0, tokens, t);
  // Capacité ACTIVÉE d'une unité en jeu : son instance, ou son effet composé.
  const activee = (): EffetDuChoix[] => {
    const source = joueur.board.find(c => c.instanceId === etat.pendingTapSourceId);
    if (!source) return [];
    if (etat.pendingTapComposedUid) {
      const cap = getCapabilities(source.card).find(c => c.uid === etat.pendingTapComposedUid);
      return cap ? [effetCompose(cap, tokens, t)] : [];
    }
    const inst = etat.pendingTapInstanceIdx != null ? source.card.keyword_instances?.[etat.pendingTapInstanceIdx] : undefined;
    return inst ? [effetDeMotCle(source.card, inst.id as Keyword, tokens, t, inst)] : [];
  };

  switch (mode) {
    case "creature": {
      if (!carte) return [];
      const { motsCles, compose } = effetsDeLaCibleDUnite(carte);
      if (motsCles.length) return motsCles.map(kw => effetDeMotCle(carte, kw, tokens, t));
      return compose ? [effetCompose(compose, tokens, t)] : [];
    }

    case "spell":
    case "spell_multi": {
      const creneau = etat.spellTargetSlots[etat.currentTargetSlotIndex];
      if (!carte || !creneau) return [];
      return effetsDUnCreneau(carte, creneau, tokens, t);
    }

    case "graveyard": {
      // Effet composé « au choix » (cimetière, ou main pour un don).
      const attente = etat.pendingComposedGraveyard;
      if (attente) {
        if (attente.context === "hero_power") return pouvoir();
        const cap = carte ? getCapabilities(carte).find(c => c.uid === attente.caps[attente.capIndex]?.uid) : undefined;
        return cap ? [effetCompose(cap, tokens, t)] : [];
      }
      if (!carte) return [];
      // Créneau d'une action (Rappel, Exhumation en forme action).
      const creneau = etat.spellTargetSlots[etat.currentTargetSlotIndex];
      if (carte.card_type === "spell" && creneau) return effetsDUnCreneau(carte, creneau, tokens, t);
      // Unité : le mot-clé pour lequel on choisit MAINTENANT (un choix par
      // mot-clé de cimetière) ; à défaut de pouvoir le dire, tous.
      const enCours = etat.gameState ? prochainChoixCimetiere(etat.gameState, carte, etat.cimetierePris ?? {}) : null;
      if (enCours) return [effetDeMotCle(carte, enCours.kw, tokens, t)];
      return effetsDuChoixCimetiere(carte).map(kw => effetDeMotCle(carte, kw, tokens, t));
    }

    case "divination": {
      if (etat.pendingFoiSelection) return [{ nom: getKeywordDisplayLabel("foi" as Keyword, t), phrase: describeKeyword("foi" as Keyword, {}, t) }];
      if (etat.pendingConqueteSelection) return [{ nom: getKeywordDisplayLabel("conquete" as Keyword, t), phrase: describeKeyword("conquete" as Keyword, {}, t) }];
      if (etat.pendingTapSourceId) return activee();
      if (etat.pouvoirEnCours) return pouvoir();
      if (!carte) return [];
      if (etat.learnPickerFor) return [effetNomme(carte, "apprentissage", tokens, t)];
      if (etat.deckPickerKeyword) return [effetNomme(carte, etat.deckPickerKeyword, tokens, t)];
      // Seule fenêtre de deck qui ne se nomme pas dans le magasin.
      return [effetNomme(carte, "traque_du_destin", tokens, t)];
    }

    case "selection": {
      if (etat.pendingEpargneSelection) return [{ nom: getKeywordDisplayLabel("epargne" as Keyword, t), phrase: describeKeyword("epargne" as Keyword, {}, t) }];
      if (etat.pendingHeroPowerSelection) return pouvoir();
      if (etat.pendingTapSourceId) return activee();
      if (!carte || !etat.selectionPickerKeyword) return [];
      return [effetNomme(carte, etat.selectionPickerKeyword, tokens, t)];
    }

    case "hero_power":
      return pouvoir();

    case "tap":
      return activee();

    default:
      return [];
  }
}

function effetsDUnCreneau(carte: Card, creneau: SpellTargetSlot, tokens: TokenTemplate[] | undefined, t?: SafeT): EffetDuChoix[] {
  const effet = effetDuCreneau(carte, creneau);
  switch (effet.genre) {
    case "motcle": return [effetDAction(carte, effet.instance, tokens, t)];
    case "compose": return [effetCompose(effet.capacite, tokens, t)];
    // Don : tous les mots-clés conférés atterrissent sur la même alliée.
    case "don": return (carte.keywords ?? []).map(kw => effetDeMotCle(carte, kw, tokens, t));
    case "herite": return effet.label ? [{ nom: effet.label, phrase: null }] : [];
  }
}

// ─── Rang de l'étape ────────────────────────────────────────────────────────

/** Identité d'un choix, pour reconnaître qu'on y REVIENT (« Retour ») plutôt
 *  que d'en ouvrir un nouveau. Chaîne vide : aucun choix en cours. */
export function cleDuChoix(etat: Pick<EtatDuChoix, "targetingMode" | "currentTargetSlotIndex" | "spellTargetSlots" | "pendingComposedGraveyard" | "cimetierePris" | "deckPickerKeyword" | "learnPickerFor" | "selectionPickerKeyword">): string {
  const m = etat.targetingMode;
  if (m === "none" || m === "attack" || m === "attack_power" || m === "pending_trigger" || m === "equip") return "";
  if (m === "cost_payment") return "cout";
  if (m === "spell" || m === "spell_multi") return `cible:${etat.spellTargetSlots[etat.currentTargetSlotIndex]?.slot ?? etat.currentTargetSlotIndex}`;
  if (m === "graveyard") {
    const a = etat.pendingComposedGraveyard;
    return a ? `cimetiere:${a.caps[a.capIndex]?.uid ?? a.capIndex}` : `cimetiere:${etat.spellTargetSlots[etat.currentTargetSlotIndex]?.slot ?? ""}:${Object.keys(etat.cimetierePris ?? {}).length}`;
  }
  if (m === "divination") return `deck:${etat.learnPickerFor ? "apprentissage" : etat.deckPickerKeyword ?? "traque"}`;
  if (m === "selection") return `selection:${etat.selectionPickerKeyword ?? ""}`;
  return m;
}

/** La pile des choix de la pose en cours, après l'arrivée de `cle`.
 *  Un choix déjà dans la pile y RAMÈNE (retour en arrière) ; un nouveau s'y
 *  ajoute ; une clé vide la vide — sauf `garder`, quand la pose continue
 *  malgré un passage par « aucun mode » (coût validé, cible à venir). */
export function pileApres(pile: readonly string[], cle: string, garder = false): string[] {
  if (!cle) return garder ? [...pile] : [];
  const deja = pile.indexOf(cle);
  return deja === -1 ? [...pile, cle] : pile.slice(0, deja + 1);
}
