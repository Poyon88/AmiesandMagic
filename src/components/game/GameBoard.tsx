"use client";

import { useState, useCallback, useEffect, useMemo, useRef, type DragEvent } from "react";
import Image from "next/image";
import { AnimatePresence, motion } from "framer-motion";
import { MAX_HAND_SIZE, MAX_CONQUETE } from "@/lib/game/constants";
import { estUnObjet, estUneUnite, getEquipCost, objetsDe, peutRecevoirObjet, placeLibreUnite } from "@/lib/game/items";
import { canPlayFromGraveyard, getOnAttackChoiceSlots, hasSecondeVie } from "@/lib/game/engine";
import { pouvoirACoutADesigner } from "@/lib/game/hero-power";
import { ancrageDuBadge, dureeDuTour } from "@/lib/game/choice-timer";
import { useSafeT, useVocab } from "@/i18n/useVocab";
import { effetsDuChoixEnCours } from "@/lib/game/choix-en-cours";
import { useGameStore, selectPowerTargetingColor } from "@/lib/store/gameStore";
import { useTranslations } from "next-intl";
import { canPlayCard, canSuspendToEveil, canMutate, canAttack, canUseHeroPower, effectiveManaCost, getSpellSlotTargets, getValidTargets, heroPowerNeedsTarget, isIncinerationSlot, creatureTargetsIncinerationCamp, needsTarget } from "@/lib/game/engine";
import HeroPortrait from "./HeroPortrait";
import HeroOrbit from "./orbite/HeroOrbit";
import DelayedSpellStrip from "./DelayedSpellStrip";
import Hero3DViewer from "./Hero3DViewer";
import useCoarsePointer from "@/hooks/useCoarsePointer";
import HeroPowerDescriptionOverlay from "./HeroPowerDescriptionOverlay";
import ManaBar from "./ManaBar";
import BoardCreature from "./BoardCreature";
import PlaqueZones from "./PlaqueZones";
import BoardItem, { OBJET_PILE_ECART, OBJET_ZOOM } from "./BoardItem";
import HandCard from "./HandCard";
import GraveyardOverlay from "./GraveyardOverlay";
import { cimetieresDuChoix } from "@/lib/game/target-scope";
import EveilOverlay from "./EveilOverlay";
import { EVEIL_TEINTE, EVEIL_GLYPHE } from "@/lib/game/eveil-theme";
import DivinationOverlay from "./DivinationOverlay";
import SelectionOverlay from "./SelectionOverlay";
import MutationOverlay from "./MutationOverlay";
import ChoixOuOverlay from "./ChoixOuOverlay";
import SynergieOverlay from "./SynergieOverlay";
import DisciplineOverlay from "./DisciplineOverlay";
import EtapeCout from "./EtapeCout";
import { useCardText } from "./CardTextProvider";
import EffectLog from "./EffectLog";
import ActionHistoryStrip from "./ActionHistoryStrip";
import { DESIGN_H, DESIGN_H_PHONE, LARGEUR_MIN_TABLETTE, SEUIL_TELEPHONE_H, gabaritPlateau, largeurMin } from "./board-fit";
import TurnTimer from "./TurnTimer";
import ChoiceTimerBadge from "./ChoiceTimerBadge";
import TargetingArrow from "./TargetingArrow";
import DamageOverlay from "./DamageOverlay";
import ImpactFxLayer from "./ImpactFxLayer";
import { AmesOverlay, CoupFatalOverlay, EntreeUniqueOverlay } from "./MomentsForts";
import AmbianceLayer, { genreAmbiance } from "./AmbianceLayer";
import BandeauJeu, { BoutonBandeau } from "./BandeauJeu";
import EcranDeFin from "./EcranDeFin";
import AlerteInactivite from "./AlerteInactivite";
import { TOURS_INACTIFS_FORFAIT } from "@/lib/game/constants";
import { BanniereDeTour, DangerOverlay, PalierOverlay, VersusOverlay } from "./MomentsRares";
import SpellCastOverlay from "./SpellCastOverlay";
import PowerArrowOverlay from "./PowerArrowOverlay";
import FireBreathOverlay from "./FireBreathOverlay";
import CycleEternelOverlay from "./CycleEternelOverlay";
import ExileCostOverlay from "./ExileCostOverlay";
import TopdeckCostOverlay from "./TopdeckCostOverlay";
import HeroPowerOverlay from "./HeroPowerOverlay";
import GraveyardAffectOverlay from "./GraveyardAffectOverlay";
import GraveyardBuffOverlay from "./GraveyardBuffOverlay";
import MaledictionOverlay from "./MaledictionOverlay";
import DiscardFromHandOverlay from "./DiscardFromHandOverlay";
import TempeteOverlay from "./TempeteOverlay";
import ManaReductionOverlay from "./ManaReductionOverlay";
import EpargneGainOverlay from "./EpargneGainOverlay";
import ArenaDeckGraveyardCluster from "./ArenaDeckGraveyardCluster";
import DeckEffectOverlay from "./DeckEffectOverlay";
import MulliganOverlay from "./MulliganOverlay";
import SettingsModal from "@/components/shared/SettingsModal";
import type { GameAction, CardInstance, DamageEvent, HeroDefinition } from "@/lib/game/types";
import useGameMusic from "@/hooks/useGameMusic";
import { useAudioStore } from "@/lib/store/audioStore";
import SfxEngine from "@/lib/audio/SfxEngine";
import { onPlaySfxChain } from "@/lib/game/on-play-sfx";
import useLongPress from "@/hooks/useLongPress";
import { useScreenShake } from "@/hooks/useScreenShake";
import { lent } from "@/lib/fx/overlayMotion";

/** Téléphone : largeur de dessin réservée à chaque colonne latérale (héros,
 *  icônes, fin de tour) — rangées et main tiennent entre les deux. */
const COTE_TELEPHONE = 235;
/** Tablette (canevas étroit) : largeur de dessin que les rangées laissent de
 *  chaque côté — bande d'historique à gauche, chrono et fin de tour à droite. */
const COTE_TABLETTE = 165;
/** Tablette : place que la main laisse à gauche (pioche, cimetière) et à
 *  droite (héros, mana). */
const MAIN_GAUCHE_TABLETTE = 300;
const MAIN_DROITE_TABLETTE = 270;
/** Tablette : les colonnes de héros, un peu réduites, tiennent dans les coins
 *  au-dessus et au-dessous des rangées. */
const ZOOM_HEROS_TABLETTE = 0.85;
/** Marges du cadre du plateau, en haut et en bas. `--am-mort-bas` :
 *  application installée sur iPad (cf. globals.css), bande du bas de l'écran
 *  que la fenêtre ne montre pas — nulle ailleurs.
 *  La bande que iOS floute SOUS la barre d'état (`--am-flou-haut`) n'est pas
 *  une marge : le plateau la couvre, et seuls les éléments du haut en sortent
 *  (marge `--am-decal-haut`) — la retirer au cadre rétrécissait tout. */
const MARGE_HAUT_PLATEAU = "env(safe-area-inset-top)";
const MARGE_BAS_PLATEAU = "max(env(safe-area-inset-bottom), var(--am-mort-bas, 0px))";
/** Téléphone : marge que garde une main pleine au bord gauche de l'écran. */
const MARGE_GAUCHE_MAIN_TELEPHONE = 16;
/** Téléphone : les colonnes de héros (portrait, écu, mana) sont réduites pour
 *  tenir dans la colonne latérale. */
const ZOOM_HEROS_TELEPHONE = 0.78;
/** Téléphone : chrono et fin de tour — moins agrandis que
 *  les autres commandes, le bouton de fin de tour étant déjà large. */
const ZOOM_FIN_DE_TOUR_TELEPHONE = 1.6;

// The board is a canvas of fixed design HEIGHT (DESIGN_H) whose width follows
// the window between 16:9 (DESIGN_W) and ultrawide (DESIGN_W_MAX), scaled uniformly to fit the
// viewport — see ./board-fit and boardScale / boardWidth below.

interface GameBoardProps {
  onAction?: (action: GameAction) => void;
  // Émis quand l'animation de révélation de mulligan locale est terminée
  // (prévient le pair). Vrai quand l'adversaire a émis le sien.
  onMulliganRevealDone?: () => void;
  opponentMulliganRevealDone?: boolean;
  /** Essence reçue pour la première victoire du jour ; nul sinon. */
  dailyWinEssence?: number | null;
  /** Partie CONTRE L'ORDINATEUR : aucun chrono (tour, mulligan, choix), la
   *  mention de l'adversaire, et un écran de fin sans récompense. */
  solo?: SoloBoard | null;
}

export interface SoloBoard {
  /** Nom du deck que joue l'ordinateur. */
  adversaire: string;
  onRejouer: () => void;
  onQuitter: () => void;
  /** Leçon du tutoriel : ni mention de l'adversaire, ni écran de fin — la
   *  leçon affiche les siens. */
  lecon?: boolean;
}


/** Créature posée mais dont la capacité d'entrée attend encore un choix.
 *
 *  Volontairement INERTE (aucun clic, aucune cible) et légèrement estompée : la
 *  pose n'est pas encore validée côté moteur, et le joueur peut toujours annuler
 *  son ciblage. Elle sert à rétablir l'ordre du récit — la créature arrive, PUIS
 *  son effet se résout — que la collecte des choix avant dispatch inversait. */
function PendingCreaturePreview({ instance }: { instance: CardInstance }) {
  return (
    <div
      aria-hidden
      style={{ opacity: 0.55, filter: "saturate(0.7)", pointerEvents: "none" }}
    >
      <BoardCreature creature={instance} isOwn entering />
    </div>
  );
}

export default function GameBoard({ onAction, onMulliganRevealDone, opponentMulliganRevealDone = false, dailyWinEssence = null, solo = null }: GameBoardProps) {
  useGameMusic();
  const t = useTranslations("game");
  const vocab = useVocab();
  const { shakeControls, isFrozen, isFrozenBig } = useScreenShake();
  // COUP FATAL : l'écran de fin attend la mise en scène du héros abattu.
  // "attente" → (éventuellement "encours") → "finie". Cf. CoupFatalOverlay, qui
  // passe directement à "finie" quand il n'y a rien à jouer.
  const [finale, setFinale] = useState<"attente" | "encours" | "finie">("attente");
  const debuterFinale = useCallback(() => setFinale("encours"), []);
  const finirFinale = useCallback(() => setFinale("finie"), []);

  const {
    gameState,
    localPlayerId,
    selectedAttackerInstanceId,
    selectedCardInstanceId,
    pendingBoardPosition,
    pendingCostCard,
    coutConfirme,
    retourAuCout,
    pileDesChoix,
    deckPickerKeyword,
    learnPickerFor,
    selectionPickerKeyword,
    pendingHeroPowerSelection,
    pendingEpargneSelection,
    pendingFoiSelection,
    pendingConqueteSelection,
    pouvoirEnCours,
    pendingTapInstanceIdx,
    pendingTapComposedUid,
    pendingTapSourceId,
    validTargets,
    targetingMode,
    pendingComposedGraveyard,
    creatureComposedCollected,
    attackPowerCollected,
    pendingTriggerPrompt,
    pendingTriggerNeeded,
    pendingTriggerPicked,
    divinationCards,
    selectionCards,
    alternativeOptions,
    effectLog,
    actionHistory,
    dispatchAction,
    playCardDirect,
    selectCardInHand,
    suspendToEveil,
    selectAttacker,
    selectTarget,
    startEquipItem,
    sacrificeItem,
    clearSelection,
    damageEvents,
    clearDamageEvents,
    deathEvents,
    clearDeathEvents,
    summonEvents,
    entryEvents,
    clearSummonEvents,
    spellCastEvent,
    clearSpellCastEvent,
    powerArrowEvent,
    clearPowerArrowEvent,
    fireBreathEvent,
    clearFireBreathEvent,
    cycleEternelEvent,
    compagnonsEvent,
    enterrementEvent,
    eclosionEvent,
    clearCycleEternelEvent,
    clearCompagnonsEvent,
    clearEnterrementEvent,
    clearEclosionEvent,
    exileCostEvent,
    deckEffectEvent,
    clearDeckEffectEvent,
    clearExileCostEvent,
    topdeckCostEvent,
    clearTopdeckCostEvent,
    heroPowerCastEvent,
    clearHeroPowerCastEvent,
    graveyardAffectEvent,
    clearGraveyardAffectEvent,
    graveyardBuffEvent,
    clearGraveyardBuffEvent,
    maledictionEvent,
    clearMaledictionEvent,
    disciplineEvent,
    clearDisciplineEvent,
    discardFromHandEvent,
    clearDiscardFromHandEvent,
    tempeteEvent,
    clearTempeteEvent,
    manaReductionEvent,
    clearManaReductionEvent,
    epargneGainEvent,
    clearEpargneGainEvent,
    foiGainEvent,
    clearFoiGainEvent,
    conqueteGainEvent,
    clearConqueteGainEvent,
    inventionGainEvent,
    clearInventionGainEvent,
    explorationGainEvent,
    clearExplorationGainEvent,
    emblemFireEvent,
    clearEmblemFireEvent,
    isAnimating,
    spellTargetSlots,
    currentTargetSlotIndex,
    confirmMulligan,
    activateHeroPower,
    openEpargnePicker,
    openFoiPicker,
    openConquetePicker,
    takeMachine,
    isMyTurn,
    getMyPlayerState,
    getOpponentPlayerState,
  } = useGameStore();

  const [graveyardView, setGraveyardView] = useState<
    "my" | "opponent" | null
  >(null);
  // ÉVEIL — quel camp est déplié. Même forme que `graveyardView` : la zone est
  // publique, on peut donc consulter celle de l'adversaire (en lecture seule).
  const [eveilView, setEveilView] = useState<"my" | "opponent" | null>(null);
  // ESPIONNAGE — panneau des cartes révélées de la main adverse.
  const [mainAdverseVue, setMainAdverseVue] = useState(false);
  // MUTATION X : carte en main dont les modales de mutation sont ouvertes.
  const [mutationEnCours, setMutationEnCours] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [hoveredTargetId, setHoveredTargetId] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Main REPLIÉE : glissée sous le bord bas, un liseré reste visible. Sert à
  // voir ce que la main recouvre (plateau, pioche, cimetière) quand elle est
  // pleine. Pilotée à la MOLETTE (cf. basculerMainMolette) et au clic sur le
  // liseré — le bouton dédié a été retiré à la demande de l'auteur, la molette
  // suffit. Repli local à l'écran, hors état de partie ; se relève d'elle-même
  // au changement de tour pour ne pas laisser un joueur croire sa main vide.
  const [handHidden, setHandHidden] = useState(false);
  // Molette sur la main : vers le HAUT sur une carte → repli ; vers le BAS sur
  // le liseré replié → dépli (sens choisi par l'auteur après essai : « tirer »
  // la main vers le bas la fait revenir). Anti-rebond : un pavé tactile émet une rafale
  // d'événements (inertie), sans ce délai un seul geste basculerait plusieurs
  // fois. Seuil sur deltaY pour ignorer les micro-mouvements horizontaux.
  const derniereBasculeMolette = useRef(0);
  const basculerMainMolette = useCallback((deltaY: number) => {
    if (Math.abs(deltaY) < 8) return;
    const maintenant = Date.now();
    if (maintenant - derniereBasculeMolette.current < 450) return;
    setHandHidden((cachee) => {
      const suivant = deltaY < 0;
      if (suivant === cachee) return cachee;
      derniereBasculeMolette.current = maintenant;
      return suivant;
    });
  }, []);
  const [heroDescriptionDef, setHeroDescriptionDef] = useState<HeroDefinition | null>(null);
  // « Voir le plateau » : masque temporairement (visuel-only) l'overlay de
  // sélection plein écran pour laisser le joueur consulter le gameboard avant
  // de décider. On ne touche JAMAIS au store (targetingMode/selectionCards) :
  // le mode "selection" est obligatoire (verrou), donc l'overlay reste
  // logiquement actif et le bouton de retour reste toujours monté.
  const [overlayPeeked, setOverlayPeeked] = useState(false);
  // Scale-to-fit canvas: the board is authored at a fixed 1920×1080 design size
  // (every zone is a % of it) and scaled uniformly to fit the viewport, so cards,
  // portraits, text and buttons all shrink TOGETHER on smaller screens instead of
  // crowding a shrinking 16:9 frame. At 1920×1080 the scale is 1 → pixel-identical
  // to before. scale = min(availW / 1920, availH / 1080).
  const boardWrapRef = useRef<HTMLDivElement>(null);
  const [boardScale, setBoardScale] = useState(1);
  // Largeur du canevas en pixels de dessin : 1920 en 16:9, davantage sur une
  // fenêtre plus large (jusqu'aux écrans ultra-larges) — le terrain occupe alors la largeur.
  const [boardWidth, setBoardWidth] = useState(largeurMin(DESIGN_H));
  // TÉLÉPHONE : écran tactile de moins de 500 px de haut (paysage). Le plateau
  // y prend son gabarit propre — canevas moins haut (cf. board-fit), disposition
  // compacte, zones resserrées — repéré partout ci-dessous par `phone`.
  // Tablette et bureau ne sont pas concernés.
  const coarse = useCoarsePointer();
  // Estimation dès le premier rendu (le plateau n'est jamais rendu côté
  // serveur : il attend l'état de partie) — sans elle, l'illustration du plateau
  // partait d'abord en version d'origine avant de basculer sur la version
  // allégée, soit deux téléchargements. La mesure ci-dessous fait foi ensuite.
  const [phone, setPhone] = useState(() =>
    typeof window !== "undefined" && window.innerHeight < SEUIL_TELEPHONE_H && window.matchMedia?.("(pointer: coarse)").matches === true);
  // TABLETTE : écran tactile qui n'est pas un téléphone. Le canevas y rétrécit
  // en largeur pour remplir un écran 4:3 (cf. board-fit) ; `etroit` dit de
  // combien il est plus étroit que le 16:9 — c'est lui, pas l'appareil, qui
  // resserre la mise en page ci-dessous.
  const [tablette, setTablette] = useState(false);
  const designH = phone ? DESIGN_H_PHONE : DESIGN_H;
  // Réduction du plateau par `zoom` sur téléphone (cf. le bloc data-board-scale).
  // Seulement là où `zoom` suit la norme — getBoundingClientRect y rend alors
  // les coordonnées PEINTES (vérifié sur iOS 27 et Chrome) ; `currentCSSZoom`
  // est arrivé avec elle. Les Safari plus anciens rendaient des coordonnées
  // d'avant zoom : ils gardent `scale`, sinon toutes les animations visant une
  // carte partiraient de travers.
  const zoomNatif = phone && typeof Element !== "undefined" && "currentCSSZoom" in Element.prototype;
  const designW = largeurMin(designH);
  // Canevas ÉTROIT (tablette en paysage) : à cette largeur, héros, pioches et
  // rangées ne tiennent plus côte à côte. La mise en page passe en trois
  // bandes — adversaire en haut, rangées au milieu sur toute la largeur, main
  // en bas entre ses pioches et son héros.
  const etroit = tablette && boardWidth < designW - 150;
  const zoomHeros = phone ? ZOOM_HEROS_TELEPHONE : etroit ? ZOOM_HEROS_TABLETTE : undefined;
  // Vrai quand des bandes entourent encore le canevas (fenêtre plus large
  // qu'un écran ultra-large, ou plus haute que 16:9).
  const [boardBands, setBoardBands] = useState(false);
  // Fenêtre plus HAUTE que le 16:9 (iPad) : le canevas laisse une bande en
  // haut et en bas, que la version 4:3 de l'illustration vient couvrir.
  const [ecranHaut, setEcranHaut] = useState(false);

  // Pulse des emblèmes qui viennent d'agir : l'orbite rejoue l'animation à
  // chaque horodatage, on vide l'événement une fois le pulse terminé.
  useEffect(() => {
    if (!emblemFireEvent) return;
    const t = setTimeout(clearEmblemFireEvent, lent(1000));
    return () => clearTimeout(t);
  }, [emblemFireEvent, clearEmblemFireEvent]);

  useEffect(() => {
    const el = boardWrapRef.current;
    const update = () => {
      // Measure the outer container's own padded box (already inset by the device
      // safe-area) rather than window.innerHeight / 100vh, which overshoots under
      // the collapsible iOS Safari toolbar and forces the user to scroll.
      const availW =
        el?.clientWidth || (typeof window !== "undefined" ? window.innerWidth : largeurMin(DESIGN_H));
      const hauteurCadre =
        el?.clientHeight || (typeof window !== "undefined" ? window.innerHeight : DESIGN_H);
      const telephone = coarse && hauteurCadre < SEUIL_TELEPHONE_H;
      // `clientHeight` COMPREND les marges intérieures : il faut les retirer
      // pour avoir la hauteur utile, sinon le canevas prenait la hauteur de
      // l'écran entier et passait sous la barre d'état comme sous la bande du
      // bas (constaté sur iPad le 2026-12-31 : mana et main coupés). Pas sur
      // téléphone, dont le gabarit a été réglé sur le cadre entier.
      const marges = el && !telephone ? getComputedStyle(el) : null;
      const availH = hauteurCadre - (marges ? (parseFloat(marges.paddingTop) || 0) + (parseFloat(marges.paddingBottom) || 0) : 0);
      const surTablette = coarse && !telephone;
      const gabarit = gabaritPlateau(
        availW, availH, telephone ? DESIGN_H_PHONE : DESIGN_H, surTablette ? LARGEUR_MIN_TABLETTE : undefined,
      );
      setPhone(telephone);
      setTablette(surTablette);
      setBoardScale(gabarit.echelle);
      setBoardWidth(gabarit.largeur);
      setBoardBands(gabarit.bandes);
      // Canevas tablette plus étroit que le 16:9 : c'est aussi un écran haut,
      // même sans bande — l'illustration 4:3 est celle qui le couvre.
      setEcranHaut(!telephone && (availH - DESIGN_H * gabarit.echelle > 2 || gabarit.largeur < largeurMin(DESIGN_H)));
    };
    update();
    const ro =
      typeof ResizeObserver !== "undefined" && el ? new ResizeObserver(update) : null;
    ro?.observe(el!);
    window.addEventListener("resize", update);
    window.addEventListener("orientationchange", update);
    // iOS Safari collapses/expands its toolbar without firing window "resize" —
    // visualViewport does fire, so listen there too to keep the fit exact.
    const vv = typeof window !== "undefined" ? window.visualViewport : null;
    vv?.addEventListener("resize", update);
    vv?.addEventListener("scroll", update);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", update);
      window.removeEventListener("orientationchange", update);
      vv?.removeEventListener("resize", update);
      vv?.removeEventListener("scroll", update);
    };
  }, [coarse]);

  // PAS DE ZOOM DE PAGE EN PARTIE. Sur iPhone, écarter deux doigts sur le
  // plateau zoomait la PAGE (Safari ignore `user-scalable=no`) : le navigateur
  // redessine alors à plus grande échelle les calques du plateau — canevas
  // large, flous, WebGL des héros — et tue l'onglet, faute de mémoire, sans la
  // moindre erreur JavaScript (constaté le 2026-12-05 : la partie « se
  // relançait »). Le pincement reste celui du descriptif de carte, qui pose
  // ses propres écouteurs (cf. DetailEnJeu) : ceux-ci ne font qu'empêcher le
  // geste par défaut du navigateur, ils n'arrêtent pas la propagation.
  // `pan-x pan-y` et non `none` : les modales défilantes doivent le rester.
  useEffect(() => {
    const racine = document.documentElement;
    const avant = racine.style.touchAction;
    racine.style.touchAction = "pan-x pan-y";
    const bloquer = (e: Event) => e.preventDefault();
    const bloquerPincement = (e: TouchEvent) => { if (e.touches.length > 1) e.preventDefault(); };
    // gesture* : évènements propres à Safari, premier signal d'un pincement.
    document.addEventListener("gesturestart", bloquer, { passive: false });
    document.addEventListener("gesturechange", bloquer, { passive: false });
    document.addEventListener("touchmove", bloquerPincement, { passive: false });
    return () => {
      racine.style.touchAction = avant;
      document.removeEventListener("gesturestart", bloquer);
      document.removeEventListener("gesturechange", bloquer);
      document.removeEventListener("touchmove", bloquerPincement);
    };
  }, []);
  // Guards against the second click of a double-click on a targeted hero
  // power instantly cancelling the targeting that the first click opened.
  const justOpenedHeroTargetingRef = useRef<number>(0);
  // Double appui tactile sur son portrait (cf. handleMyHeroClick).
  const dernierAppuiHerosRef = useRef(0);
  const descriptifDiffereRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (descriptifDiffereRef.current) clearTimeout(descriptifDiffereRef.current); }, []);
  const myBoardRef = useRef<HTMLDivElement>(null);

  // APERÇU de la créature en cours de pose. Les choix d'une capacité d'entrée en
  // jeu (cible, cimetière, Creuser, Sélection…) sont collectés AVANT que
  // l'action ne parte au moteur — la carte reste donc en main pendant que sa
  // modale s'ouvre, et l'effet semblait se déclencher avant l'arrivée de la
  // créature. Le moteur, lui, a le bon ordre : la créature est posée sur le
  // plateau (playCard) PUIS ses effets d'entrée résolvent.
  //
  // On rétablit donc la narration à l'écran en peignant la créature à sa place
  // dès l'ouverture du picker. `cost_payment` est exclu : une défausse ou un
  // sacrifice se paie AVANT de jouer la carte, la créature n'est pas encore
  // censée être là.
  const pendingPreview = useMemo(() => {
    if (!gameState || !selectedCardInstanceId) return null;
    if (targetingMode === "none" || targetingMode === "cost_payment") return null;
    const me = gameState.players.find(p => p.id === localPlayerId);
    const inst = me?.hand.find(c => c.instanceId === selectedCardInstanceId);
    if (!inst || inst.card.card_type !== "creature") return null;
    return { inst, position: pendingBoardPosition ?? me!.board.length };
  }, [gameState, localPlayerId, selectedCardInstanceId, pendingBoardPosition, targetingMode]);

  // Propriétaire du choix en tête de file — pas forcément le joueur actif : un
  // râle d'agonie, une Blessure ou une Sélection se tranchent aussi au tour
  // adverse. null quand aucun choix n'attend.
  const choiceOwnerId = gameState?.pendingTriggers?.[0]?.controllerId ?? null;
  const isChoiceMine = choiceOwnerId != null && choiceOwnerId === localPlayerId;

  // Départ VISIBLE de la fenêtre de choix. Le moteur l'ancre à la fin de
  // l'action (`choiceStartedAt`), mais la modale n'apparaît qu'une fois les
  // animations de cette action jouées : sur une attaque, elles mangeaient
  // l'essentiel des 15 s. Chaque client repart donc de l'instant où SES
  // animations se sont tues — c'est son propre compte à rebours, et le repli de
  // l'autre client garde son délai de grâce.
  const cleDuChoix = gameState?.pendingTriggers?.[0]
    ? `${gameState.pendingTriggers[0].id}@${gameState.choiceStartedAt ?? 0}` : null;
  const [choixVisible, setChoixVisible] = useState<{ cle: string; at: number } | null>(null);
  useEffect(() => {
    if (!cleDuChoix) { setChoixVisible(null); return; }
    if (isAnimating) return;
    setChoixVisible(v => (v?.cle === cleDuChoix ? v : { cle: cleDuChoix, at: Date.now() }));
  }, [cleDuChoix, isAnimating]);
  const choiceAnchor = cleDuChoix && choixVisible?.cle === cleDuChoix
    ? choixVisible.at : gameState?.choiceStartedAt;

  // Fenêtre de CHOIX ouverte : Sélection, Divination, mots-clés de Tactique, ou
  // déclencheur à trancher. Ces modales assombrissent le plateau et masquent le
  // chrono, au moment précis où il compte. Même règle que TurnTimer, partagée
  // via ancrageDuBadge.
  const choiceTimer = useMemo(() => {
    if (!gameState) return null;
    return ancrageDuBadge({
      targetingMode,
      overlayPeeked,
      estMonTour: gameState.players[gameState.currentPlayerIndex].id === localPlayerId,
      choixAMoi: isChoiceMine,
      pendingTriggers: gameState.pendingTriggers?.length ?? 0,
      choiceStartedAt: choiceAnchor,
      turnStartedAt: gameState.turnStartedAt,
      turnSeconds: dureeDuTour(gameState),
    });
  }, [gameState, targetingMode, overlayPeeked, localPlayerId, isChoiceMine, choiceAnchor]);

  // DÉCOUVERTE (variante un tour sur deux) : même modale « 1 parmi 3 » que la
  // Sélection, avec son propre titre et la carte d'un AUTRE faction signalée.
  const decouverteOverlay = useMemo(() => {
    const tete = gameState?.pendingTriggers?.[0];
    if (tete?.selectionType !== "decouverte") return {};
    const identite = gameState!.players.find(p => p.id === tete.controllerId)?.identite;
    const faction = identite?.faction;
    const badges: Record<number, string> = {};
    for (const c of selectionCards) {
      // Variante 2 : la 3e carte vient d'une AUTRE ALLIANCE — badge propre, qui
      // prime sur « Autre faction » (une carte d'ailleurs a forcément une autre faction).
      if (identite && c.alliance && c.alliance !== identite.alliance) badges[c.id] = t("discovery_other_alliance");
      else if (faction && c.faction && c.faction !== faction) badges[c.id] = t("discovery_other_faction");
    }
    return { title: t("discovery_title"), subtitle: t("discovery_subtitle"), badges };
  }, [gameState, selectionCards, t]);

  // Libellé de la désignation d'attaque EN COURS (cf. getOnAttackChoiceSlots).
  const attackPowerLabel = useMemo(() => {
    if (targetingMode !== "attack_power" || !gameState || !selectedAttackerInstanceId) return null;
    const attacker = gameState.players[gameState.currentPlayerIndex].board
      .find(c => c.instanceId === selectedAttackerInstanceId);
    if (!attacker) return null;
    const slot = getOnAttackChoiceSlots(gameState, attacker)[attackPowerCollected.length];
    if (!slot) return null;
    return slot.kw ? vocab.keywordLabel(slot.kw) : t("attack_power_label");
  }, [targetingMode, gameState, selectedAttackerInstanceId, attackPowerCollected, vocab, t]);

  // Une carte attend-elle la cible d'une INCINÉRATION ? Sa cible désigne un camp :
  // héros, unité, ou n'importe quelle carte du cimetière convoité. Ce dernier
  // geste est celui que les joueurs tentent spontanément, mais il se fait dans le
  // VISUALISEUR de cimetière — une modale de consultation, dont les cartes sont
  // inertes par défaut. On la rend donc sélectionnante pendant ce ciblage.
  //
  // Les deux formes sont couvertes : le SORT, qui porte l'Incinération dans un
  // créneau de cible (« Lame consacrée »), et la CRÉATURE, dont l'effet part à
  // l'entrée en jeu (« Porte-flamme du Matin »). La créature avait la même
  // impasse — flèche affichée, cartes du cimetière inertes.
  const incinerationSlotActive = useMemo(() => {
    if (!gameState || !selectedCardInstanceId) return false;
    const inst = gameState.players
      .find(p => p.id === localPlayerId)?.hand
      .find(c => c.instanceId === selectedCardInstanceId);
    if (!inst) return false;

    if (targetingMode === "spell" || targetingMode === "spell_multi") {
      if (spellTargetSlots.length === 0) return false;
      const slot = spellTargetSlots[currentTargetSlotIndex] ?? spellTargetSlots[0];
      return !!slot && isIncinerationSlot(inst.card, slot);
    }
    if (targetingMode === "creature") {
      return creatureTargetsIncinerationCamp(inst.card);
    }
    return false;
  }, [targetingMode, gameState, localPlayerId, selectedCardInstanceId, spellTargetSlots, currentTargetSlotIndex]);

  // Les bruitages suivent l'APERÇU, pas le dispatch. Sans cela, la créature se
  // posait en silence et l'on entendait son arrivée — puis son effet — une fois
  // la fenêtre de choix refermée, c'est-à-dire longtemps après ce qu'ils étaient
  // censés accompagner. `playChain` les enchaîne sans les superposer : la
  // créature arrive, puis l'effet se déclenche avec l'ouverture de la fenêtre.
  const markOnPlaySfxAnnounced = useGameStore(s => s.markOnPlaySfxAnnounced);
  const previewSfxKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const key = pendingPreview?.inst.instanceId ?? null;
    // Un seul déclenchement par pose : cet effet re-tourne à chaque frappe du
    // chrono ou changement d'état, et rejouerait sinon la chaîne en boucle.
    if (key === previewSfxKeyRef.current) return;
    previewSfxKeyRef.current = key;
    if (!key || !pendingPreview) return;

    const audio = useAudioStore.getState();
    if (!audio.userHasInteracted || audio.settings.sfxMuted) return;
    const chain = onPlaySfxChain(
      pendingPreview.inst.card,
      audio.abilitySfxUrls,
      audio.standardSfxUrls["play_card"],
    );
    if (chain.length === 0) return;
    // La musique s'efface sous les sons DÉDIÉS (voix de la carte, bruitages de
    // capacité), pas sous le son générique de pose.
    const generique = pendingPreview.inst.card.sfx_play_url ? undefined : audio.standardSfxUrls["play_card"];
    SfxEngine.getInstance().playChain(chain, new Set(chain.filter((u) => u !== generique)));
    // Le dispatch qui suivra ne doit pas les rejouer.
    markOnPlaySfxAnnounced(key);
  }, [pendingPreview, markOnPlaySfxAnnounced]);
  // Clear hover when targeting ends
  useEffect(() => {
    if (targetingMode === "none") setHoveredTargetId(null);
    // Chaque nouvel écran de sélection (ou sa résolution) repart en mode visible.
    setOverlayPeeked(false);
  }, [targetingMode]);

  // Overlays plein écran (fond noir) qui masquent le plateau et supportent le
  // peek. Bandeaux (spell_multi / pending_trigger, étape de coût) exclus :
  // non modaux, le plateau reste visible.
  const PEEKABLE_MODES = ["selection", "divination", "graveyard"] as const;
  const isPeekableOverlayActive = (PEEKABLE_MODES as readonly string[]).includes(targetingMode);

  // Auto-clear damage events after animation
  useEffect(() => {
    if (damageEvents.length === 0) return;
    const timer = setTimeout(clearDamageEvents, lent(2900));
    return () => clearTimeout(timer);
  }, [damageEvents, clearDamageEvents]);

  // Auto-clear death FX events after the burst has played out.
  useEffect(() => {
    if (deathEvents.length === 0) return;
    const timer = setTimeout(clearDeathEvents, lent(2500));
    return () => clearTimeout(timer);
  }, [deathEvents, clearDeathEvents]);

  // Auto-clear summon FX events after the portal burst has played out.
  useEffect(() => {
    if (summonEvents.length === 0) return;
    const timer = setTimeout(clearSummonEvents, lent(2500));
    return () => clearTimeout(timer);
  }, [summonEvents, clearSummonEvents]);

  function getDamage(targetId: string): number | null {
    // Damage only — buffs/heals/empowers must NOT trigger the hit reaction
    // (knockback/flash). Those drive the gentle boost pulse via getBoost().
    const evt = damageEvents.find(
      (e: DamageEvent) => e.targetId === targetId && (e.type ?? "damage") === "damage",
    );
    return evt ? evt.amount : null;
  }

  /** Délai du PREMIER coup reçu par cette cible dans la vague (effet de zone
   *  échelonné par cible) : le clignotement et la baisse des PV l'attendent. */
  function getDamageDelay(targetId: string): number {
    let min = Infinity;
    for (const e of damageEvents) {
      if (e.targetId === targetId && (e.type ?? "damage") === "damage") min = Math.min(min, e.delayMs ?? 0);
    }
    return Number.isFinite(min) ? min : 0;
  }

  // A positive boost (stat buff or capability gained) landed on this unit →
  // drives BoardCreature's graceful power-up pulse. Damage takes precedence.
  function getBoost(targetId: string): "buff" | "empower" | null {
    const evt = damageEvents.find(
      (e: DamageEvent) =>
        e.targetId === targetId && (e.type === "buff" || e.type === "empower"),
    );
    return evt ? (evt.type as "buff" | "empower") : null;
  }

  const boardImageUrl = useGameStore((s) => s.boardImageUrl);
  const boardImageWideUrl = useGameStore((s) => s.boardImageWideUrl);
  // Illustration affichée : la version 21:9 quand le plateau en a une (elle
  // couvre le terrain élargi), sinon l'illustration 16:9.
  // Sur un écran plus haut que le 16:9, c'est la version 4:3 qui sert, quand le
  // plateau en a une : sa bande centrale est l'illustration 16:9, et elle
  // déborde du canevas en haut et en bas, là où il restait des bandes.
  const boardImageTallUrl = useGameStore((s) => s.boardImageTallUrl);
  const boardArtHaute = ecranHaut && !!boardImageTallUrl;
  const boardArtUrl = (boardArtHaute ? boardImageTallUrl : boardImageWideUrl) || boardImageUrl || "/images/battlefield.jpg";
  const boardArtLarge = !boardArtHaute && !!boardImageWideUrl;
  // Hauteur de dessin de la version 4:3, et son débord de chaque côté du canevas.
  // Sur un canevas tablette (plus étroit que le 16:9), elle prend la largeur du
  // canevas : l'illustration 4:3 se voit alors EN ENTIER, au lieu d'être rognée
  // sur les côtés.
  const largeurArtHaute = Math.min(designW, boardWidth);
  const hauteurArtHaute = Math.round((largeurArtHaute * 3) / 4);
  const debordHaut = boardArtHaute ? Math.round((hauteurArtHaute - designH) / 2) : 0;
  // Fond flouté des bords : sur téléphone, une copie réduite par l'optimiseur
  // d'images suffit largement (elle est floutée de 28 px) et évite de
  // télécharger une seconde fois une illustration de plusieurs mégaoctets.
  const boardBackdropUrl = phone ? `/_next/image?url=${encodeURIComponent(boardArtUrl)}&w=640&q=75` : boardArtUrl;
  // Héros en 3D : jamais sur téléphone. Deux contextes WebGL animés en continu
  // y coûtent trop de mémoire et de batterie pour une figurine de 60 px ; le
  // portrait 2D prend leur place.
  const oppEn3D = !phone && !!gameState?.players.find((p) => p.id !== localPlayerId)?.hero.heroDefinition?.glbUrl;
  const moiEn3D = !phone && !!gameState?.players.find((p) => p.id === localPlayerId)?.hero.heroDefinition?.glbUrl;
  const boardLayout = useGameStore((s) => s.boardLayout);
  const boardGraveyardImageUrl = useGameStore((s) => s.boardGraveyardImageUrl);
  // Téléphone : toujours la disposition compacte (icônes de pioche et de
  // cimetière), les grandes tuiles de l'autre n'y tiennent pas.
  const isMtgo = boardLayout === "mtgo" && !phone;
  const opponentCardBackUrl = useGameStore((s) => s.opponentCardBackUrl);
  const myCardBackUrl = useGameStore((s) => s.myCardBackUrl);
  // Icon-matched highlight colour while targeting an activatable power (null
  // for attacks/spells → heroes keep their default red target ring).
  const powerTargetColor = useGameStore(selectPowerTargetingColor);
  const myPlayer = getMyPlayerState();
  const opponent = getOpponentPlayerState();
  const myTurn = isMyTurn() && !isAnimating;
  // Fin du tour (chrono compris) ou carte devenue inmutable : les modales se
  // ferment sans rien envoyer — la carte reste intacte.
  useEffect(() => {
    if (!mutationEnCours) return;
    if (!gameState || !isMyTurn() || !canMutate(gameState, mutationEnCours)) setMutationEnCours(null);
  }, [gameState, mutationEnCours, isMyTurn]);
  const pendingEquipItemId = useGameStore((s) => s.pendingEquipItemId);
  // « POUR QUEL EFFET JE CHOISIS ? » — les effets que sert le choix en cours,
  // le premier recevant le choix (cf. choix-en-cours.ts). Vide hors d'un choix.
  const safeT = useSafeT();
  const { localizeName } = useCardText();
  const effetsDuChoix = useMemo(() => effetsDuChoixEnCours({
    gameState, targetingMode, selectedCardInstanceId, spellTargetSlots, currentTargetSlotIndex,
    pendingComposedGraveyard, deckPickerKeyword, learnPickerFor, selectionPickerKeyword,
    pendingHeroPowerSelection, pendingEpargneSelection, pendingFoiSelection, pendingConqueteSelection,
    pouvoirEnCours, pendingTapSourceId, pendingTapInstanceIdx, pendingTapComposedUid, pendingEquipItemId,
  }, safeT), [
    gameState, targetingMode, selectedCardInstanceId, spellTargetSlots, currentTargetSlotIndex,
    pendingComposedGraveyard, deckPickerKeyword, learnPickerFor, selectionPickerKeyword,
    pendingHeroPowerSelection, pendingEpargneSelection, pendingFoiSelection, pendingConqueteSelection,
    pouvoirEnCours, pendingTapSourceId, pendingTapInstanceIdx, pendingTapComposedUid, pendingEquipItemId, safeT,
  ]);
  // `myPlayer` peut être null avant le retour anticipé plus bas, et un hook ne
  // peut pas attendre celui-ci (règle des hooks) : les deux dérivés ci-dessous
  // tiennent donc le cas nul eux-mêmes.
  // `useMemo` et non un simple ternaire : `objetsDe` rend un TABLEAU NEUF à
  // chaque appel quand `items` est absent (repli `?? []`), ce qui ferait changer
  // la dépendance de `peutEquiper` à chaque rendu — et invaliderait son
  // `useCallback` pour rien.
  const mesObjets = useMemo(() => (myPlayer ? objetsDe(myPlayer) : []), [myPlayer]);
  /** L'équipement est-il possible MAINTENANT pour cet objet ?
   *
   *  Trois conditions, et la vignette reste inerte si l'une manque. Le moteur
   *  refuserait de toute façon, mais un refus silencieux serait illisible : le
   *  joueur cliquerait sans rien voir se produire.
   *
   *  « Au moins une créature LIBRE » plutôt que « au moins une créature » :
   *  une créature porte 2 objets au plus, et proposer un ciblage sans cible
   *  possible serait une impasse. Un objet déjà porté peut se déplacer, mais
   *  seulement s'il existe une autre créature libre pour l'accueillir. */
  const peutEquiper = useCallback((o: CardInstance) => {
    if (!myTurn || !myPlayer) return false;
    if (myPlayer.mana < getEquipCost(o.card)) return false;
    return myPlayer.board.some(c => peutRecevoirObjet(myPlayer, c, o));
  }, [myTurn, myPlayer]);

  // Hand spacing keyed off card COUNT against the canvas width in design px
  // (boardWidth — not the window width: under scale-to-fit the window no longer
  // reflects on-canvas crowding). A card renders ≈169px (120 × zoom 1.41); usable width is the
  // canvas minus the hand row's px-6 padding. Gap stays at 4 until cards would
  // overflow (~11 cards), then fans negative, floored at -56 (the previous max
  // overlap) so even a very large hand stays on-canvas.
  const HAND_CARD_FOOTPRINT = 169;
  // Téléphone : la main laisse libre la colonne de DROITE (héros, plaque des
  // zones). À gauche, le bas de l'écran est vide : une main pleine peut s'y
  // étendre jusqu'à la marge (cf. margeGaucheMain plus bas).
  const HAND_USABLE_W = phone
    ? boardWidth - COTE_TELEPHONE - MARGE_GAUCHE_MAIN_TELEPHONE
    : etroit ? boardWidth - MAIN_GAUCHE_TABLETTE - MAIN_DROITE_TABLETTE : boardWidth - 48;
  // Téléphone : une rangée trop garnie pour tenir entre les deux colonnes
  // latérales rétrécit d'un bloc (jusqu'à 6 unités, taille pleine).
  const zoomRangee = (unites: number, objets: number) =>
    // `objets` = objets LIBRES seulement : un objet équipé est rangé sous son
    // porteur et ne tient plus de place dans la rangée. Libres, ils s'empilent
    // dans UNE colonne en bout de rangée (deux au plus) : qu'il y en ait un ou
    // deux, la rangée ne s'élargit que d'une largeur d'objet.
    phone || etroit
      ? Math.min(1, (boardWidth - 2 * (phone ? COTE_TELEPHONE : COTE_TABLETTE)) / (unites * 177 + (objets > 0 ? 110 : 0) + 16))
      : 1;
  const handCount = myPlayer?.hand.length ?? 0;
  const handGap =
    handCount > 1
      ? Math.max(
          phone || etroit ? -100 : -56,
          Math.min(4, Math.floor((HAND_USABLE_W - HAND_CARD_FOOTPRINT * handCount) / (handCount - 1)))
        )
      : 4;
  // Téléphone : tant qu'elle tient entre les deux colonnes, la main reste
  // centrée sous les rangées ; au-delà elle glisse vers la GAUCHE, sans jamais
  // passer sous le héros ni la plaque des zones.
  const largeurMain = handCount * HAND_CARD_FOOTPRINT + Math.max(0, handCount - 1) * handGap;
  const margeGaucheMain = Math.max(
    MARGE_GAUCHE_MAIN_TELEPHONE,
    Math.min(COTE_TELEPHONE, boardWidth - COTE_TELEPHONE - largeurMain),
  );

  // Broadcast helper
  const broadcast = useCallback(
    (action: GameAction | null) => {
      if (action && onAction) onAction(action);
    },
    [onAction]
  );

  // Pendant un ciblage d'INCINÉRATION, la pile de cimetière désigne son CAMP —
  // c'est le geste que tu fais naturellement, et le seul qui marche quand la pile
  // est VIDE : il n'y a alors aucune carte à cliquer, mais le camp existe
  // toujours. Les sentinelles de héros restent la valeur envoyée au moteur.
  const cliquerPileCimetiere = useCallback((camp: "my" | "opponent") => {
    if (incinerationSlotActive) {
      const action = selectTarget(camp === "my" ? "friendly_hero" : "enemy_hero");
      if (action) broadcast(action);
      return;
    }
    setGraveyardView(camp);
  }, [incinerationSlotActive, selectTarget, broadcast]);

  const handleEndTurn = useCallback(() => {
    // Guard: read the live state (not React's closure) so we never double-fire
    // end_turn (timer expiring + user clicking, or drain dispatch races).
    const s = useGameStore.getState();
    if (!s.gameState || s.isAnimating) return;
    if (s.gameState.players[s.gameState.currentPlayerIndex].id !== s.localPlayerId) return;
    broadcast(dispatchAction({ type: "end_turn" }));
  }, [dispatchAction, broadcast]);

  // Chrono de tour à ZÉRO. Fin de tour marquée `chrono` : elle compte pour la
  // règle d'inactivité, et peut venir de l'ADVERSAIRE quand le joueur actif est
  // parti (c'est TurnTimer qui décide qui l'émet, et quand). Le moteur l'ignore
  // si le tour a déjà changé.
  const handleChronoEcoule = useCallback(() => {
    const s = useGameStore.getState();
    if (!s.gameState || s.isAnimating) return;
    const mien = s.gameState.players[s.gameState.currentPlayerIndex].id === s.localPlayerId;
    if (!mien && !s.gameState.regles?.forfaitInactivite) return;
    broadcast(dispatchAction({ type: "end_turn", chrono: true }));
  }, [dispatchAction, broadcast]);

  // Fenêtre de choix écoulée : le propriétaire n'a pas choisi à temps → repli
  // automatique (résolution au hasard, déterministe côté moteur). QUI émet est
  // décidé par TurnTimer (le propriétaire, l'autre client en secours) ; l'id de
  // la tête de file rend l'action sans effet si elle a changé entre-temps — y
  // compris quand les deux clients l'émettent. dispatchAction no-op pendant une
  // animation, donc re-tentable.
  const handleAutoResolvePending = useCallback(() => {
    const s = useGameStore.getState();
    if (!s.gameState || s.isAnimating) return;
    const tete = s.gameState.pendingTriggers?.[0];
    if (!tete) return;
    broadcast(dispatchAction({ type: "auto_resolve_pending_triggers", headTriggerId: tete.id }));
  }, [dispatchAction, broadcast]);

  // Attaque SUSPENDUE sur un choix « à l'attaque » (cf. attaqueSuspendue) :
  // une fois la file vide et les animations jouées, le joueur actif — seul
  // émetteur légitime à son tour — rejoue le combat. Re-tenté à chaque rendu
  // utile ; le moteur ignore une reprise qui ne correspond plus à rien.
  const attaqueSuspendue = gameState?.attaqueSuspendue;
  const fileVide = (gameState?.pendingTriggers?.length ?? 0) === 0;
  const monTourActif = !!gameState && gameState.players[gameState.currentPlayerIndex].id === localPlayerId;
  useEffect(() => {
    if (!attaqueSuspendue || !fileVide || !monTourActif || isAnimating) return;
    const s = useGameStore.getState();
    if (!s.gameState?.attaqueSuspendue || s.isAnimating) return;
    const action = dispatchAction({ type: "attack", ...s.gameState.attaqueSuspendue, reprise: true });
    if (action) broadcast(action);
  }, [attaqueSuspendue, fileVide, monTourActif, isAnimating, dispatchAction, broadcast]);

  const handleActivateHeroPower = useCallback(() => {
    const action = activateHeroPower();
    broadcast(action);
  }, [activateHeroPower, broadcast]);

  // Épargne : le picker s'ouvre localement et ne renvoie jamais d'action —
  // seul le choix final part sur le réseau (cf. openEpargnePicker).
  const handleSpendEpargne = useCallback(() => {
    broadcast(openEpargnePicker());
  }, [openEpargnePicker, broadcast]);

  // Foi : même mécanique, modale de deck.
  const handleSpendFoi = useCallback(() => {
    broadcast(openFoiPicker());
  }, [openFoiPicker, broadcast]);

  // Conquête : même mécanique, modale de deck sur le deck ADVERSE.
  const handleSpendConquete = useCallback(() => {
    broadcast(openConquetePicker());
  }, [openConquetePicker, broadcast]);
  const handleTakeMachine = useCallback(() => {
    broadcast(takeMachine());
  }, [takeMachine, broadcast]);

  // Pouvoir héroïque au TACTILE : il passe par le portrait (un appui = le
  // voir, deux = l'activer, cf. handleMyHeroClick). L'ancien bouton à l'éclair
  // de la colonne de fin de tour a été retiré le 2026-12-13.
  // TÉLÉPHONE : même sur son canevas propre (échelle ~0,5), un bouton de 46 px
  // de dessin n'en fait que 22 à l'écran. `touchK` agrandit les commandes
  // vitales (annuler, pouvoir héroïque, réglages, repli de la main, « Activer »,
  // icônes de pioche et de cimetière) à ~40 px réels. Facteur FIXE et non
  // calculé sur l'échelle : la mise en page téléphone garde ainsi les mêmes
  // proportions sur tous les écrans. Il vaut 1 ailleurs.
  const touchK = phone ? 1.8 : 1;
  const numeroDeTour = gameState?.turnNumber;
  useEffect(() => { setHandHidden(false); }, [numeroDeTour]);

  // Auto-attack-all: fires each eligible creature's attack on the enemy hero,
  // leftmost first, waiting for the previous animation to finish before the
  // next dispatch. Sets `isAutoAttacking` to true throughout so the turn
  // timer pauses (TurnTimer.isPaused) and the button shows its busy state.
  const [isAutoAttacking, setIsAutoAttacking] = useState(false);
  const handleAttackAllOnHero = useCallback(async () => {
    if (isAutoAttacking) return;
    setIsAutoAttacking(true);
    try {
      const waitForIdle = (): Promise<void> =>
        new Promise((resolve) => {
          if (!useGameStore.getState().isAnimating) return resolve();
          const unsub = useGameStore.subscribe((s) => {
            if (!s.isAnimating) {
              unsub();
              resolve();
            }
          });
        });

      while (true) {
        const s = useGameStore.getState();
        const gs = s.gameState;
        if (!gs || gs.phase === "finished") break;
        if (gs.players[gs.currentPlayerIndex].id !== s.localPlayerId) break;
        // Un choix s'est ouvert (Sélection « à l'attaque »…) : on rend la main
        // au joueur plutôt que de geler sa fenêtre sous l'attaque automatique.
        if ((gs.pendingTriggers?.length ?? 0) > 0 || gs.attaqueSuspendue) break;
        const me = gs.players[gs.currentPlayerIndex];
        const nextAttacker = me.board.find(
          (c) =>
            canAttack(gs, c.instanceId) &&
            getValidTargets(gs, c.instanceId).includes("enemy_hero"),
        );
        if (!nextAttacker) break;
        const action = s.dispatchAction({
          type: "attack",
          attackerInstanceId: nextAttacker.instanceId,
          targetInstanceId: "enemy_hero",
        });
        if (!action) break;
        broadcast(action);
        await waitForIdle();
        await new Promise((r) => setTimeout(r, 80));
      }
    } finally {
      setIsAutoAttacking(false);
    }
  }, [isAutoAttacking, broadcast]);

  const handleMulliganConfirm = useCallback(
    (selectedIds: string[]) => {
      const action = confirmMulligan(selectedIds);
      broadcast(action);
    },
    [confirmMulligan, broadcast]
  );

  // Compute insertion index from cursor X relative to existing board creatures
  const computeDropIndex = useCallback(
    (clientX: number): number => {
      if (!myBoardRef.current) return 0;
      const creatures = myBoardRef.current.querySelectorAll("[data-instance-id]");
      if (creatures.length === 0) return 0;

      for (let i = 0; i < creatures.length; i++) {
        const rect = creatures[i].getBoundingClientRect();
        const center = rect.left + rect.width / 2;
        if (clientX < center) return i;
      }
      return creatures.length;
    },
    []
  );

  // Drag & drop: card dropped onto the board
  const handleDropOnBoard = useCallback(
    (e: DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      const idx = dropIndex;
      setIsDragOver(false);
      setDropIndex(null);
      if (!myTurn || !gameState) return;

      const cardInstanceId = e.dataTransfer.getData("cardInstanceId");
      if (!cardInstanceId) return;

      const cardType = e.dataTransfer.getData("cardType");
      if (cardType === "spell") {
        // Spells go through selectCardInHand (handles targeting vs direct play)
        const action = selectCardInHand(cardInstanceId);
        broadcast(action);
      } else {
        // Creatures are placed at the drop position
        const action = playCardDirect(cardInstanceId, idx ?? undefined);
        broadcast(action);
      }
    },
    [myTurn, gameState, playCardDirect, selectCardInHand, broadcast, dropIndex]
  );

  const handleDragOver = useCallback(
    (e: DragEvent<HTMLDivElement>) => {
      if (!myTurn) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      setIsDragOver(true);
      setDropIndex(computeDropIndex(e.clientX));
    },
    [myTurn, computeDropIndex]
  );

  const handleDragLeave = useCallback(() => {
    setIsDragOver(false);
    setDropIndex(null);
  }, []);

  // Pont du glisser MANUEL — HandCard émet ces CustomEvents pour le tactile
  // (où les évènements HTML5 n'existent pas) ET, désormais, pour la SOURIS : le
  // glisser natif a été abandonné côté main, Firefox pouvant abandonner sa
  // session sans motif observable. Ce pont est donc le chemin normal des deux
  // pointeurs, plus un cas particulier. L'aperçu de dépôt (isDragOver /
  // dropIndex) et la pose sont identiques à ce que faisait le chemin HTML5.
  useEffect(() => {
    const onMove = (e: Event) => {
      const ev = e as CustomEvent<{ clientX: number; cardType: string }>;
      if (!myTurn) return;
      setIsDragOver(true);
      setDropIndex(computeDropIndex(ev.detail.clientX));
    };
    const onDrop = (e: Event) => {
      const ev = e as CustomEvent<{
        cardInstanceId: string;
        cardType: string;
        clientX: number;
      }>;
      setIsDragOver(false);
      const idx = computeDropIndex(ev.detail.clientX);
      setDropIndex(null);
      if (!myTurn || !gameState) return;
      const { cardInstanceId, cardType } = ev.detail;
      if (cardType === "spell") {
        const action = selectCardInHand(cardInstanceId);
        broadcast(action);
      } else {
        const action = playCardDirect(cardInstanceId, idx);
        broadcast(action);
      }
    };
    const onEnd = () => {
      setIsDragOver(false);
      setDropIndex(null);
    };
    window.addEventListener("hand-touch-move", onMove);
    window.addEventListener("hand-touch-drop", onDrop);
    window.addEventListener("hand-touch-end", onEnd);
    return () => {
      window.removeEventListener("hand-touch-move", onMove);
      window.removeEventListener("hand-touch-drop", onDrop);
      window.removeEventListener("hand-touch-end", onEnd);
    };
  }, [myTurn, gameState, computeDropIndex, playCardDirect, selectCardInHand, broadcast]);

  const handleSelectAttacker = useCallback(
    (instanceId: string) => {
      if (!myTurn || !gameState) return;
      selectAttacker(instanceId);
    },
    [myTurn, gameState, selectAttacker]
  );

  const handleSelectTarget = useCallback(
    (targetId: string) => {
      // The lunge animation is now triggered inside dispatchAction's overlay
      // phase, so it plays for both the attacker and the passive opponent.
      const action = selectTarget(targetId);
      if (action) broadcast(action);
    },
    [selectTarget, broadcast]
  );

  // Keep the mulligan overlay mounted past the mulligan phase transition so
  // the local reveal animation (including replacements) can finish even if
  // the opponent confirms quickly. Declared before the early return below so
  // hook order stays stable across renders (rules-of-hooks).
  const [mulliganOverlayRequired, setMulliganOverlayRequired] = useState(false);
  const [localMulliganRevealDone, setLocalMulliganRevealDone] = useState(false);
  // Horodatage (wall-clock, hors-hash) du dévoilement synchronisé du plateau —
  // sert à ré-ancrer le chrono de tour pour qu'il ne compte pas pendant l'attente
  // de l'adversaire. 0 = pas encore dévoilé.
  const [boardRevealedAt, setBoardRevealedAt] = useState(0);
  useEffect(() => {
    if (gameState?.phase === "mulligan") setMulliganOverlayRequired(true);
  }, [gameState?.phase]);
  // On ne dévoile le plateau (démontage de l'overlay) que lorsque la partie a
  // démarré (phase "playing" = les DEUX confirmés) ET que les DEUX joueurs ont
  // fini leur animation de révélation (handshake "mulligan_reveal_done"). Sinon
  // le 1er à confirmer verrait le plateau + le chrono tourner pendant que l'autre
  // termine son remplacement. Fallback anti-blocage : si le signal de l'adversaire
  // n'arrive jamais (reconnexion, broadcast manqué), on dévoile après 10 s.
  useEffect(() => {
    if (gameState?.phase !== "playing" || !localMulliganRevealDone || !mulliganOverlayRequired) return;
    const reveal = () => {
      setBoardRevealedAt(Date.now());
      setMulliganOverlayRequired(false);
      // La pipeline mulligan a sauté draw_card exprès ; on le joue ici, au moment
      // exact où le plateau devient visible (pioche de début de tour + Mana Spark
      // du 2e joueur), pour l'accompagner d'un son.
      const audio = useAudioStore.getState();
      const url = audio.standardSfxUrls["draw_card"];
      if (url && audio.userHasInteracted && !audio.settings.sfxMuted) {
        SfxEngine.getInstance().play(url);
      }
    };
    if (opponentMulliganRevealDone) { reveal(); return; }
    const fallback = setTimeout(reveal, 10000);
    return () => clearTimeout(fallback);
  }, [gameState?.phase, localMulliganRevealDone, opponentMulliganRevealDone, mulliganOverlayRequired]);

  // Mana ENGAGÉ par la carte en cours de jeu. Le moteur ne débite qu'au
  // dispatch — c'est-à-dire une fois TOUS les choix faits (ciblage, sélection
  // « 1 parmi 3 », paiement alternatif). Pendant ces écrans, la jauge affichait
  // donc encore le mana plein alors que le sort était déjà engagé. On réserve
  // visuellement son coût, calculé par le helper du moteur pour coller à ce qui
  // sera réellement débité. Annuler le ciblage libère la réserve.
  const reservedMana = (() => {
    if (!gameState || !myPlayer || !myTurn) return 0;
    const pendingId = pendingCostCard?.instanceId ?? selectedCardInstanceId;
    if (!pendingId) return 0;
    // Modes de ciblage qui appartiennent au flux « je joue une carte ». Une
    // attaque, un pouvoir de héros ou une activation ne coûtent pas de mana de
    // main : les exclure évite de réserver à tort.
    const PLAY_FLOW = ["spell", "spell_multi", "creature", "graveyard", "divination", "selection", "cost_payment"];
    if (!PLAY_FLOW.includes(targetingMode)) return 0;
    const inst = myPlayer.hand.find((c) => c.instanceId === pendingId);
    return inst ? effectiveManaCost(inst, myPlayer) : 0;
  })();

  /** Revient au créneau de cible PRÉCÉDENT d'une action à plusieurs cibles.
   *  Rend faux s'il n'y a pas de créneau où revenir. Partagé par le clic droit,
   *  l'appui long et le bouton « Retour » du bandeau d'étape. */
  const reculerDUnCreneau = (): boolean => {
    if (targetingMode !== "spell_multi" || currentTargetSlotIndex <= 0) return false;
    const prevSlot = spellTargetSlots[currentTargetSlotIndex - 1];
    const prevMap = { ...useGameStore.getState().collectedTargetMap };
    delete prevMap[prevSlot.slot];
    const card = gameState?.players[gameState.currentPlayerIndex].hand.find(c => c.instanceId === selectedCardInstanceId);
    const prevTargets = card && gameState ? getSpellSlotTargets(gameState, card.card, prevSlot) : [];
    useGameStore.setState({
      currentTargetSlotIndex: currentTargetSlotIndex - 1,
      collectedTargetMap: prevMap,
      validTargets: prevTargets,
    });
    return true;
  };
  // Étape de CIBLE qui suit une étape de coût : le bandeau y porte « Retour »
  // et « Annuler », les autres boutons d'annulation s'effacent devant lui.
  const cibleApresCout = !!coutConfirme
    && (coutConfirme.origine === "pouvoir"
      ? targetingMode === "hero_power"
      : targetingMode === "spell" || targetingMode === "spell_multi" || targetingMode === "creature");
  const bandeauPorteAnnuler = targetingMode === "cost_payment" || cibleApresCout;

  // Le bandeau d'effet : sur-titre « [Étape n ·] Nom [+ Nom] », la phrase du
  // premier effet, et une ligne discrète (rang de la cible, autres effets
  // servis). Le rang ne s'affiche qu'à partir de la deuxième étape : annoncer
  // « Étape 1 » sans savoir s'il y en aura une autre ne dirait rien.
  const MODES_DE_CHOIX = ["creature", "spell", "spell_multi", "graveyard", "divination", "selection", "hero_power", "tap"];
  const bandeauDEffet = (() => {
    if (!MODES_DE_CHOIX.includes(targetingMode)) return null;
    const noms = effetsDuChoix.map(e => e.nom).filter(Boolean);
    const plusieursCibles = targetingMode === "spell_multi" && spellTargetSlots.length > 1;
    // Rien à dire de plus que le ciblage ordinaire : on n'ajoute pas un
    // bandeau vide à l'écran.
    if (noms.length === 0 && !effetsDuChoix[0]?.phrase && !cibleApresCout && !plusieursCibles) return null;
    const rang = pileDesChoix.length;
    return {
      surtitre: [rang >= 2 ? t("step_rank", { n: rang }) : null, noms.join(" + ") || null].filter(Boolean).join(" · ") || undefined,
      texte: effetsDuChoix[0]?.phrase ?? t("target_step_default"),
      detail: [
        plusieursCibles ? t("target_step_count", { i: currentTargetSlotIndex + 1, total: spellTargetSlots.length }) : null,
        noms.length > 1 ? t("choice_also_serves", { effets: noms.slice(1).join(", ") }) : null,
      ].filter(Boolean).join(" — ") || undefined,
    };
  })();
  const objetAEquiper = pendingEquipItemId ? mesObjets.find(o => o.instanceId === pendingEquipItemId) : undefined;
  // Les fenêtres de choix descendent SOUS le bandeau au lieu de se centrer
  // dessous : hauteur réservée en haut de l'écran, lue par elles en CSS.
  const reserveBandeau = bandeauDEffet ? (choiceTimer ? 72 : 16) + (bandeauDEffet.detail ? 118 : 96) : 0;
  const boutonsDEtapeDeCible = (
    <>
      <BoutonBandeau onClick={clearSelection}>{t("action_cancel")}</BoutonBandeau>
      <BoutonBandeau onClick={() => { if (!reculerDUnCreneau()) retourAuCout(); }}>{t("action_back")}</BoutonBandeau>
    </>
  );

  // Long-press equivalent of the board-level right-click: backs out of a
  // multi-target spell slot or cancels the active targeting mode entirely.
  const boardCancelLongPress = useLongPress(() => {
    if (!reculerDUnCreneau() && targetingMode !== "none") clearSelection();
  });

  /** Objets LIBRES : ceux qui attendent un porteur, seuls à tenir dans la
   *  rangée. Un objet équipé se range en languette contre sa créature. */
  const objetsLibres = (objets: CardInstance[]) => objets.filter(o => !o.equippedToInstanceId);

  /** Les LANGUETTES d'une créature : ses objets équipés, avec leurs gestes
   *  (déplacer, sacrifier, cibler), et l'empreinte que `BoardCreature` compare
   *  pour savoir s'il doit se redessiner. Rien si elle ne porte rien. */
  const languettesDe = (creature: CardInstance, objets: CardInstance[], aMoi: boolean) => {
    const portes = objets.filter(o => o.equippedToInstanceId === creature.instanceId);
    if (portes.length === 0) return {};
    const fine = portes.length > 1;
    const etat = portes.map(o => [
      o.instanceId, pendingEquipItemId === o.instanceId ? "e" : "", validTargets.includes(o.instanceId) ? "c" : "",
      aMoi && peutEquiper(o) ? "q" : "", aMoi && myTurn ? "s" : "",
    ].join(""));
    return {
      languettesCle: etat.join("|"),
      languettes: portes.map(o => (
        <BoardItem
          key={o.instanceId}
          forme="languette"
          fine={fine}
          item={o}
          isOwn={aMoi}
          bearerName={creature.card.name}
          isEquipping={pendingEquipItemId === o.instanceId}
          canEquip={aMoi && peutEquiper(o)}
          canSacrifice={aMoi && myTurn}
          onEquip={aMoi ? () => startEquipItem(o.instanceId) : undefined}
          onSacrifice={aMoi ? () => { const a = sacrificeItem(o.instanceId); if (a) broadcast(a); } : undefined}
          isTargetable={validTargets.includes(o.instanceId)}
          onTarget={() => handleSelectTarget(o.instanceId)}
        />
      )),
    };
  };

  if (!gameState || !myPlayer || !opponent) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <p className="text-foreground/50">Loading game...</p>
      </div>
    );
  }

  const isFinished = gameState.phase === "finished";
  const isWinner = gameState.winner === localPlayerId;
  const myPlayerIndex = gameState.players.findIndex((p) => p.id === localPlayerId);
  const myMulliganDone = myPlayerIndex !== -1 && gameState.mulliganReady[myPlayerIndex];

  // ─── Hero 3D interaction handlers ──────────────────────────────────────
  // Player's hero: click = targeted power (opens arrow), dblclick = non-targeted
  // cast, right-click = open description modal. The power button under the
  // figurine stays wired to the same activateHeroPower action for fallback.
  const myHeroDef = myPlayer.hero.heroDefinition;
  const oppHeroDef = opponent.hero.heroDefinition;
  const heroPowerAvailable = myTurn && canUseHeroPower(gameState) && !!myHeroDef;
  // Le compteur n'est cliquable qu'à son tour, avec au moins 1 d'épargne et de
  // la place en main. Le moteur re-valide tout : ceci n'est que l'affordance.
  const canSpendEpargne = myTurn
    && (myPlayer.epargne ?? 0) >= 1
    && myPlayer.hand.length < MAX_HAND_SIZE;
  const canSpendFoi = myTurn
    && (myPlayer.foi ?? 0) >= 1
    && myPlayer.hand.length < MAX_HAND_SIZE;
  // Conquête : découverte possible AU PALIER seulement, et s'il reste quelque
  // chose à prendre dans le deck adverse.
  const canSpendConquete = myTurn
    && (myPlayer.conquete ?? 0) >= MAX_CONQUETE
    && myPlayer.hand.length < MAX_HAND_SIZE
    && opponent.deck.length > 0;
  // Invention : la machine se prend dès qu'elle porte au moins une Invention.
  const canTakeMachine = myTurn
    && (myPlayer.machine?.inventions ?? 0) >= 1
    && myPlayer.hand.length < MAX_HAND_SIZE;

  // ORBITE du héros : emblèmes + compteurs autour du portrait. Celle d'en face
  // ne reçoit aucun `canSpend*` / `on*` : visible, jamais cliquable.
  const myOrbit = {
    side: "mine" as const, porteur: "self" as const,
    emblems: myPlayer.emblems,
    firedEmblems: emblemFireEvent?.bySide.mine, fireKey: emblemFireEvent?.timestamp,
    epargne: myPlayer.epargne, canSpendEpargne, onSpendEpargne: handleSpendEpargne,
    foi: myPlayer.foi, canSpendFoi, onSpendFoi: handleSpendFoi,
    conquete: myPlayer.conquete, canSpendConquete, onSpendConquete: handleSpendConquete,
    exploration: myPlayer.exploration,
    machine: myPlayer.machine ?? null, machineAlliance: myPlayer.hero.heroDefinition?.alliance ?? null,
    canTakeMachine, onTakeMachine: handleTakeMachine,
    contresort: myPlayer.contresort, exclusion: myPlayer.exclusion,
    singleton: myPlayer.singleton === true,
    mainCount: myPlayer.hand.length,
  };
  const opponentOrbit = {
    side: "theirs" as const, porteur: "opponent" as const,
    emblems: opponent.emblems,
    firedEmblems: emblemFireEvent?.bySide.theirs, fireKey: emblemFireEvent?.timestamp,
    epargne: opponent.epargne, foi: opponent.foi, conquete: opponent.conquete,
    exploration: opponent.exploration,
    machine: opponent.machine ?? null, machineAlliance: opponent.hero.heroDefinition?.alliance ?? null,
    contresort: opponent.contresort, exclusion: opponent.exclusion,
    singleton: opponent.singletonRevealed ? true : null,
  };

  // SECONDE VIE : cartes de MON cimetière jouables maintenant — créatures
  // (place sur le plateau) comme sorts (au moins une cible). Le verdict vient
  // de `canPlayFromGraveyard`, la même source que le moteur : l'écran ne
  // surligne que ce qui partira vraiment.
  // Valeurs dérivées SIMPLES, sans useMemo/useCallback : on se trouve après le
  // return anticipé qui garde `myPlayer`, et un hook conditionnel casserait
  // l'ordre des hooks entre deux rendus.
  const secondeViePlayableIds = myTurn
    ? myPlayer.graveyard
        .filter((c) => canPlayFromGraveyard(gameState, c.instanceId))
        .map((c) => c.instanceId)
    : [];

  // Pourquoi une Seconde vie n'est-elle pas jouable ? Le filtre ci-dessus est
  // muet : une carte inéligible s'affiche comme les autres et le double-clic
  // ne fait rien. On formule donc la raison, en ne parlant QUE si le cimetière
  // contient au moins une carte à Seconde vie — sinon il n'y a rien à dire.
  const secondeVieNotice = (() => {
    const candidates = myPlayer.graveyard.filter(hasSecondeVie);
    if (candidates.length === 0) return null;
    if (secondeViePlayableIds.length > 0) return t("seconde_vie_hint");
    if (!myTurn) return t("seconde_vie_blocked_turn");
    // Le plateau plein n'explique le blocage que si toutes les candidates y
    // auraient besoin d'une place — un sort, lui, n'en réclame pas.
    if (!placeLibreUnite(myPlayer)
      && candidates.every((c) => c.card.card_type === "creature")) return t("eveil_blocked_board_plein");
    return t("eveil_blocked_mana");
  })();

  // « (2/3) » quand une carte enchaîne PLUSIEURS choix de cimetière (ex. les
  // trois Exhumations de Légion des Damnés). Sans ce repère, les pickers
  // successifs sont indiscernables et on croit avoir mal cliqué. Muet sur un
  // choix unique, qui n'a pas besoin d'être compté.
  // Choix « au lancement » dont les cartes vivent dans MA main ou MON deck (don
  // en main, Invocation depuis la main et/ou le deck). Dès que le deck s'en
  // mêle, tri par coût puis par nom : l'ordre de la pioche ne se dévoile pas.
  const choixHorsCimetiere = (() => {
    if (targetingMode !== "graveyard") return [];
    const enMain = myPlayer.hand.filter((c) => validTargets.includes(c.instanceId));
    const auDeck = myPlayer.deck.filter((c) => validTargets.includes(c.instanceId));
    if (auDeck.length === 0) return enMain;
    return [...enMain, ...auDeck].sort((a, b) =>
      (a.card.mana_cost ?? 0) - (b.card.mana_cost ?? 0)
      || a.card.name.localeCompare(b.card.name)
      || a.instanceId.localeCompare(b.instanceId));
  })();

  const graveyardPickProgress = (() => {
    const p = pendingComposedGraveyard;
    if (!p) return null;
    const total = p.caps.reduce((sum, c) => sum + c.count, 0);
    if (total <= 1) return null;
    const done = Object.values(p.picked).reduce((sum, ids) => sum + ids.length, 0)
      + creatureComposedCollected.length;
    return `(${Math.min(done + 1, total)}/${total})`;
  })();

  // Cimetière concerné par un déclencheur en attente : celui où se trouvent
  // RÉELLEMENT les cibles valides. On ne déduit pas le camp du TargetSpec (le
  // store ne l'expose pas) mais de la présence des ids — robuste même pour un
  // effet qui viserait les deux cimetières.
  const pendingTriggerGraveyard = (() => {
    if (targetingMode !== "pending_trigger" || validTargets.length === 0) return null;
    const inMine = myPlayer.graveyard.some(c => validTargets.includes(c.instanceId));
    const inTheirs = opponent.graveyard.some(c => validTargets.includes(c.instanceId));
    if (inMine || inTheirs) {
      const cards = inTheirs ? opponent.graveyard : myPlayer.graveyard;
      return { cards, side: inTheirs ? ("theirs" as const) : ("mine" as const), horsCimetiere: false, zone: null as string | null };
    }
    // DECK ou MAIN (des deux camps) : « détruisez une unité du deck adverse au
    // choix » ne surlignait rien — ses cibles ne sont sur aucun écran. On ne
    // montre QUE les cartes désignables, triées par coût puis par nom : ni
    // l'ordre du deck ni le reste de la zone ne sont dévoilés.
    const horsPlateau = [...opponent.deck, ...opponent.hand, ...myPlayer.deck, ...myPlayer.hand]
      .filter(c => validTargets.includes(c.instanceId));
    if (horsPlateau.length === 0) return null; // cibles sur le plateau → surlignage habituel
    const cards = [...horsPlateau].sort((a, b) =>
      (a.card.mana_cost ?? 0) - (b.card.mana_cost ?? 0)
      || a.card.name.localeCompare(b.card.name)
      || a.instanceId.localeCompare(b.instanceId));
    const chezLui = opponent.deck.includes(cards[0]) || opponent.hand.includes(cards[0]);
    // Nom de la zone dans le titre, quand toutes les cartes viennent d'un deck.
    const zone = cards.every(c => opponent.deck.includes(c)) ? t("zone_deck_opponent")
      : cards.every(c => myPlayer.deck.includes(c)) ? t("zone_deck_yours") : null;
    return { cards, side: chezLui ? ("theirs" as const) : ("mine" as const), horsCimetiere: true, zone };
  })();

  // SECONDE VIE — la carte passe par le MÊME flux qu'une carte de la main :
  // paiement des coûts additionnels, ciblage, modales de deck, puis envoi.
  // Dispatcher l'action directement, comme avant, faisait partir un sort à
  // cible SANS cible (il se consumait dans le vide) et sautait les pickers des
  // créatures. `dispatchAction` estampille `fromGraveyard` lui-même.
  const handlePlayFromGraveyard = (instanceId: string) => {
    setGraveyardView(null);
    const action = selectCardInHand(instanceId);
    if (action) broadcast(action);
  };

  // Une carte de la main ADVERSE vient d'être boostée (Entrainement côté
  // adverse). La main adverse est un simple paquet de dos (pas d'élément par
  // carte), donc on flashe le paquet entier — un « tell » que la main a été
  // renforcée, sans révéler quelles cartes ni le montant (info cachée préservée).
  // ESPIONNAGE : cartes de la main adverse que l'on a vues (cf. CardInstance.revelee).
  const mainAdverseRevelee = opponent.hand.filter((c) => c.revelee);
  const boutonEspionnage = mainAdverseRevelee.length > 0 && (
    <button
      type="button"
      data-espionnage=""
      onClick={(e) => { e.stopPropagation(); setMainAdverseVue(true); }}
      title={t("espionnage_voir", { count: mainAdverseRevelee.length })}
      className="flex items-center gap-1 rounded-full border border-sky-400/80 bg-slate-900/85 px-2 py-0.5 text-xs font-bold text-sky-100 shadow-[0_0_8px_rgba(56,189,248,0.6)] hover:bg-slate-800"
    >
      <span aria-hidden>👁️</span>
      <span>{mainAdverseRevelee.length}</span>
    </button>
  );

  const opponentHandBoosted = damageEvents.some(
    (e: DamageEvent) =>
      (e.type === "buff" || e.type === "empower") &&
      opponent.hand.some((c) => c.instanceId === e.targetId),
  );

  // Number of friendly creatures that can currently attack the enemy hero
  // — drives the auto-attack-all button's enabled state and tooltip count.
  const eligibleHeroAttackerCount =
    myTurn && targetingMode === "none"
      ? myPlayer.board.filter(
          (c) =>
            canAttack(gameState, c.instanceId) &&
            getValidTargets(gameState, c.instanceId).includes("enemy_hero"),
        ).length
      : 0;
  const canAutoAttack = eligibleHeroAttackerCount > 0 && !isAutoAttacking;

  // Rendered above the hero portrait/3D viewer in both branches. Kept as a
  // local node (rather than a component) so it closes over the existing
  // canAutoAttack / eligibleHeroAttackerCount values without prop churn.
  const allAttackButton = (
    <button
      data-tuto="attaque-generale"
      onClick={handleAttackAllOnHero}
      disabled={!canAutoAttack}
      title={
        canAutoAttack
          ? `Attaquer le héros adverse avec ${eligibleHeroAttackerCount} unité${eligibleHeroAttackerCount > 1 ? "s" : ""}`
          : isAutoAttacking
            ? "Séquence d'attaques en cours…"
            : "Aucune unité ne peut attaquer le héros"
      }
      // Même médaillon que le bouton des réglages (jante dorée du « Fin de
      // tour ») ; le cœur passe au carmin des gemmes quand une attaque est
      // possible. Lames dessinées : le caractère ⚔ variait selon le système.
      className={`group relative w-9 h-9 rounded-full flex items-center justify-center transition-[filter,transform] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e8c44a] ${
        canAutoAttack
          ? "cursor-pointer hover:brightness-125 hover:scale-110 active:scale-95"
          : "cursor-not-allowed saturate-0 brightness-[0.6] opacity-70"
      }`}
      style={{
        // Téléphone : agrandi de moitié (retour d'auteur 2026-12-13) — dans la
        // colonne réduite du héros, il était trop petit pour un geste aussi
        // fréquent.
        zoom: phone ? 1.5 : undefined,
        background: "linear-gradient(180deg, #e8c44a 0%, #c8a84e 50%, #8a6e2f 100%)",
        boxShadow: canAutoAttack
          ? "0 0 0 1.5px #3a2a10, 0 3px 8px rgba(0,0,0,0.55), 0 0 12px rgba(231,76,60,0.55)"
          : "0 0 0 1.5px #3a2a10, 0 3px 8px rgba(0,0,0,0.55)",
      }}
    >
      <span
        aria-hidden="true"
        className="absolute rounded-full"
        style={{
          inset: 2.5,
          background: canAutoAttack
            ? "radial-gradient(circle at 50% 30%, #a3261b 0%, #4a0f0a 75%)"
            : "radial-gradient(circle at 50% 30%, #3b2c14 0%, #1a1208 70%)",
          boxShadow: "inset 0 1px 3px rgba(0,0,0,0.7), inset 0 0 0 1px rgba(232,196,74,0.25)",
        }}
      />
      <svg
        aria-hidden="true"
        viewBox="-12 -12 24 24"
        className={`relative w-[22px] h-[22px] ${isAutoAttacking ? "animate-pulse" : ""}`}
        style={{ filter: "drop-shadow(0 1px 1px rgba(0,0,0,0.65))" }}
      >
        <defs>
          <linearGradient id="lames-attaque" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#fbeaa0" />
            <stop offset="100%" stopColor="#c8a04a" />
          </linearGradient>
        </defs>
        {[-45, 45].map((angle) => (
          <g key={angle} transform={`rotate(${angle})`} fill="url(#lames-attaque)">
            <polygon points="0,-10.5 1.4,-8.3 1.4,3 -1.4,3 -1.4,-8.3" />
            <rect x={-3.8} y={3} width={7.6} height={1.7} rx={0.7} />
            <rect x={-0.95} y={4.7} width={1.9} height={3.4} />
            <circle cy={9} r={1.4} />
          </g>
        ))}
      </svg>
      {canAutoAttack && (
        <span
          className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full text-[11px] font-bold flex items-center justify-center text-[#2a1a00]"
          style={{
            background: "linear-gradient(180deg, #f6dc7a 0%, #c8a84e 100%)",
            boxShadow: "0 0 0 1.5px #3a2a10, 0 1px 3px rgba(0,0,0,0.6)",
          }}
        >
          {eligibleHeroAttackerCount}
        </span>
      )}
    </button>
  );
  // Un coût à désigner ouvre une étape, comme une cible : simple clic, et non
  // double-clic réservé aux pouvoirs qui partent aussitôt.
  const heroPowerIsTargeted = !!myHeroDef && (heroPowerNeedsTarget(myHeroDef) || pouvoirACoutADesigner(myHeroDef));
  const powerHalo: "blue" | "gold" | null =
    heroPowerAvailable
      ? heroPowerIsTargeted ? "blue" : "gold"
      : null;

  // TACTILE (téléphone, tablette) — règle d'auteur du 2026-12-13 : UN appui sur
  // son portrait MONTRE le pouvoir, DEUX appuis l'ACTIVENT (ou ouvrent son
  // ciblage). Le bouton à l'éclair de la colonne de fin de tour a disparu.
  // Les deux appuis sont comptés ICI, sans attendre l'événement `dblclick` du
  // navigateur : le descriptif ne s'ouvre qu'une fois la fenêtre du second
  // appui passée, sans quoi son voile avalerait ce second appui.
  const FENETRE_DOUBLE_APPUI_MS = 320;

  const handleMyHeroClick = () => {
    const now = performance.now();
    if (coarse) {
      // Le héros désigné comme CIBLE passe avant tout, comme au pointeur.
      if (validTargets.includes("friendly_hero")) { handleSelectTarget("friendly_hero"); return; }
      if (targetingMode === "hero_power") { clearSelection(); return; }
      if (descriptifDiffereRef.current) clearTimeout(descriptifDiffereRef.current);
      descriptifDiffereRef.current = null;
      const second = now - dernierAppuiHerosRef.current < FENETRE_DOUBLE_APPUI_MS;
      dernierAppuiHerosRef.current = second ? 0 : now;
      if (second && heroPowerAvailable) { handleActivateHeroPower(); return; }
      // Second appui sur un pouvoir indisponible : le descriptif tout de
      // suite — il dit le coût et les activations restantes.
      if (second) { if (myHeroDef) setHeroDescriptionDef(myHeroDef); return; }
      descriptifDiffereRef.current = setTimeout(() => {
        descriptifDiffereRef.current = null;
        if (myHeroDef) setHeroDescriptionDef(myHeroDef);
      }, FENETRE_DOUBLE_APPUI_MS);
      return;
    }
    // 1. Second click of a double-click that just opened hero-power targeting —
    //    swallow it. MUST run before the friendly_hero target check below, or a
    //    power that can legally target the hero (e.g. the elf power) would fire
    //    on the hero itself on the double-click. The arrow stays up so the
    //    player can then pick a real target.
    if (targetingMode === "hero_power" && now - justOpenedHeroTargetingRef.current < 400) {
      return;
    }
    // 2. Hero is being picked AS a target for another effect, or a deliberate
    //    (post-double-click-window) self-target of the hero power.
    if (validTargets.includes("friendly_hero")) {
      handleSelectTarget("friendly_hero");
      return;
    }
    // 3. Hero power targeting already active → cancel.
    if (targetingMode === "hero_power") {
      clearSelection();
      return;
    }
    // 4. Open targeting for a targeted power. Non-targeted powers wait for
    //    double-click to avoid misclick casts.
    if (heroPowerAvailable && heroPowerIsTargeted) {
      handleActivateHeroPower();
      justOpenedHeroTargetingRef.current = now;
    }
  };

  // Pointeur fin seulement : au tactile, les deux appuis sont comptés dans
  // handleMyHeroClick, et laisser aussi `dblclick` agir activerait deux fois.
  const handleMyHeroDoubleClick = () => {
    if (coarse) return;
    if (heroPowerAvailable && !heroPowerIsTargeted) {
      handleActivateHeroPower();
    }
  };

  const handleMyHeroContextMenu = () => {
    if (myHeroDef) setHeroDescriptionDef(myHeroDef);
  };

  const handleOppHeroClick = () => {
    if (validTargets.includes("enemy_hero")) {
      handleSelectTarget("enemy_hero");
    }
  };

  const handleOppHeroContextMenu = () => {
    if (oppHeroDef) setHeroDescriptionDef(oppHeroDef);
  };

  return (
    <div
      ref={boardWrapRef}
      className="fixed inset-0 select-none"
      style={{
        backgroundColor: "#0d0d1a",
        // Pad the board against the device safe-area so fixed UI (settings,
        // end-turn) doesn't slide under a notch / dynamic island in landscape.
        paddingTop: MARGE_HAUT_PLATEAU,
        paddingBottom: MARGE_BAS_PLATEAU,
        paddingLeft: "env(safe-area-inset-left)",
        paddingRight: "env(safe-area-inset-right)",
        // Hauteur que le bandeau d'effet occupe en haut de l'écran : les
        // fenêtres de choix (cimetière, deck, Sélection) la laissent libre.
        ["--am-bandeau-choix" as string]: `${reserveBandeau}px`,
      }}
      {...boardCancelLongPress.handlers}
      onClick={(e) => {
        if (boardCancelLongPress.consume()) return;
        // A tap anywhere that isn't a hand card dismisses an open card-detail
        // zoom (touch): the zoomed card snaps back to its normal board look.
        if (!(e.target as HTMLElement).closest('[data-hand-card="true"]')) {
          window.dispatchEvent(new CustomEvent("dismiss-card-detail"));
        }
        // Pendant une étape de COÛT, un clic égaré sur le fond ne doit pas
        // jeter la sélection en cours : on annule par le bouton du bandeau.
        if (e.target === e.currentTarget && targetingMode !== "cost_payment") clearSelection();
      }}
      onContextMenu={(e) => {
        if (reculerDUnCreneau()) {
          e.preventDefault();
        } else if (targetingMode !== "none") {
          e.preventDefault();
          clearSelection();
        }
      }}
    >
      {/* FOND FLOUTÉ. L'illustration d'un plateau est dessinée en 16:9. Elle
          est prolongée, floutée et assombrie, partout où l'image nette ne va
          pas : sur les côtés d'un terrain plus large que 16:9 (elle transparaît
          sous le canevas, cf. le fondu de l'illustration plus bas), et dans les
          bandes qui subsistent autour du canevas (fenêtre plus large qu'un écran
          ultra-large, ou plus haute que 16:9). Le décor couvre ainsi toute la fenêtre.
          Débordement de 6 % pour que le flou ne laisse pas voir ses bords. */}
      {(boardBands || (!boardArtLarge && boardWidth > designW)) && (
        <div
          aria-hidden="true"
          style={{ position: "absolute", inset: 0, overflow: "hidden", pointerEvents: "none" }}
        >
          <div
            style={{
              position: "absolute",
              inset: "-6%",
              backgroundImage: `url("${boardBackdropUrl}")`,
              backgroundSize: "cover",
              backgroundPosition: "center",
              filter: "blur(28px) brightness(0.6) saturate(1.1)",
            }}
          />
        </div>
      )}
      {/* Scale-to-fit canvas wrapper. The board is a boardWidth×DESIGN_H canvas
          centred in the viewport and scaled uniformly by boardScale, so
          every fixed-px child (cards, portraits, buttons, text) shrinks together
          on small screens. data-board-scale lets the FX layer (overlayMotion)
          keep particle placement aligned under the transform. NOTE: this
          transform becomes the containing block for any position:fixed
          descendant — new fixed-position UI added INSIDE must be portalled to
          document.body (as HandCard's drag ghost already is). */}
      <div
        data-board-scale={boardScale}
        style={{
          // Lu par les commandes qui s'agrandissent sur téléphone (cf. touchK).
          ["--touch-k" as string]: touchK,
          // Bande floutée de l'iPad, en pixels de DESSIN : les éléments du haut
          // (marge `--am-decal-haut`) descendent d'autant.
          ["--am-decal-haut" as string]: `calc(var(--am-flou-haut, 0px) / ${boardScale})`,
          position: "absolute",
          left: "50%",
          // Centré dans la zone UTILE et non dans le cadre entier : `50%` se
          // mesure marges comprises, or celle du haut (barre d'état + bande
          // floutée de l'iPad) n'égale pas celle du bas. Sans ce décalage, le haut
          // du plateau remontait dans la bande floutée et une bande vide
          // restait en bas. Hors téléphone : sous `zoom`, ces longueurs
          // seraient réduites avec le canevas.
          top: phone
            ? "50%"
            : `calc(50% + (${MARGE_HAUT_PLATEAU} - ${MARGE_BAS_PLATEAU}) / 2)`,
          width: boardWidth,
          height: designH,
          // TÉLÉPHONE : réduction par `zoom` (avant dessin) et non par
          // `scale` (après dessin). Sous `scale`, Safari garde chaque calque en
          // mémoire à sa taille de DESSIN × la densité de l'écran : le plateau
          // seul pesait 50 Mo sur un iPhone, là où 12 suffisent à la taille
          // affichée. Le processus graphique de Safari dépassait alors sa
          // limite (300 Mo) et iOS le tuait — son coupé, puis page rechargée
          // (journal noyau relevé le 2026-12-13 sur iPhone 13). Le `translate`
          // reste : il garde ce bloc comme repère des descendants `fixed`.
          ...(zoomNatif
            ? { zoom: boardScale, transform: "translate(-50%, -50%)", WebkitTextSizeAdjust: "100%" }
            : { transform: `translate(-50%, -50%) scale(${boardScale})` }),
          transformOrigin: "center center",
          overflow: "visible",
        }}
      >
      {/* Board canvas (16:9 to ultrawide) */}
      <motion.div
        animate={shakeControls}
        className="overflow-visible"
        style={{
          width: boardWidth,
          height: designH,
          position: "relative",
          filter: finale === "encours"
            // Coup fatal : le plateau se vide de ses couleurs autour du héros.
            ? "saturate(0.3) brightness(0.82)"
            : isFrozen
            ? isFrozenBig
              // Punchy but cross-browser safe. Firefox applies brightness()/
              // saturate() in a way that blows out the (already bright) board
              // art's highlights to yellow-white where Chrome stays soft, so the
              // beat now leans on contrast over raw brightness (was 1.85→1.55).
              ? "brightness(1.32) saturate(1.45) contrast(1.15)"
              : "brightness(1.22) saturate(1.3) contrast(1.1)"
            : "none",
          transition: finale === "encours" ? "filter 450ms ease-out" : isFrozen ? "none" : "filter 90ms ease-out",
        }}
      >
        {/* Board artwork — next/image pipeline respects DPR and serves the
            sharpest variant the source allows. Gemini outputs ~1024px native
            so we request a generous sizes hint and max quality.
            DEUX CAS :
            - illustration 16:9 seule : elle garde sa taille de dessin (DESIGN_W)
              au centre du canevas, pour que le décor reste en face des zones de
              jeu quelle que soit la largeur du terrain. Sur un terrain plus
              large, ses deux bords se fondent dans le fond flouté rendu sous le
              canevas — sans ce fondu, une arête nette coupait le décor ;
            - version 21:9 : elle couvre tout le canevas. Son centre étant
              identique à l'illustration 16:9, un terrain en 16:9 la rogne sur
              les côtés et retombe exactement sur l'image d'origine. */}
        <div
          className="pointer-events-none"
          style={{
            position: "absolute",
            // Version 4:3 : l'image déborde du canevas en haut et en bas, sa
            // bande centrale tombant exactement sur le canevas.
            top: -debordHaut,
            bottom: -debordHaut,
            left: "50%",
            width: boardArtLarge ? boardWidth : boardArtHaute ? largeurArtHaute : designW,
            transform: "translateX(-50%)",
            zIndex: -1,
            // Version 4:3 : ses bords haut et bas se fondent dans le fond flouté,
            // pour les fenêtres encore plus hautes que le 4:3.
            ...(boardArtHaute
              ? {
                  maskImage: "linear-gradient(to bottom, transparent 0, #000 4%, #000 96%, transparent 100%)",
                  WebkitMaskImage: "linear-gradient(to bottom, transparent 0, #000 4%, #000 96%, transparent 100%)",
                }
              : {}),
            ...(!boardArtHaute && !boardArtLarge && boardWidth > designW
              ? {
                  maskImage: "linear-gradient(to right, transparent 0, #000 7%, #000 93%, transparent 100%)",
                  WebkitMaskImage: "linear-gradient(to right, transparent 0, #000 7%, #000 93%, transparent 100%)",
                }
              : {}),
          }}
        >
          <Image
            src={boardArtUrl}
            alt=""
            fill
            priority
            className="object-cover select-none pointer-events-none"
            sizes="(min-resolution: 2dppx) 100vw, 100vw"
            // Téléphone : l'optimiseur sert une version webp/avif à la taille
            // de l'écran (certaines illustrations sont des PNG de 9 Mo). Ailleurs
            // l'original, sans recompression.
            quality={phone ? 75 : 100}
            unoptimized={!phone}
            draggable={false}
            // Base brightness lift: the raw board art renders too dark on both
            // Chrome and Firefox, so give the artwork a small always-on brightness
            // bump. Applied to the IMAGE only (not the motion.div) so cards/UI text
            // are untouched; the hit-stop freeze filter still stacks on top.
            style={{ imageRendering: "auto", filter: "brightness(1.12)" }}
          />
        </div>

        {/* Ambiance vivante, par héros : l'adversaire en haut, soi en bas. */}
        <AmbianceLayer
          largeur={boardWidth}
          hauteur={designH}
          haut={genreAmbiance(oppHeroDef?.alliance, oppHeroDef?.faction)}
          bas={genreAmbiance(myHeroDef?.alliance, myHeroDef?.faction)}
        />

        {/* Subtle overlay for readability — kept light (/5) so it doesn't fight
            the brightness lift above. */}
        <div className="absolute inset-0 bg-background/5 pointer-events-none z-0" />

        {/* ============= SETTINGS BUTTON =============
            Snaps to a slot below the opponent deck/graveyard cluster in
            MTGO layout so the corner cluster reads cleanly; otherwise
            stays in the top-right corner. */}
        <button
          onClick={() => setSettingsOpen(true)}
          // Médaillon dans la matière du bouton « Fin de tour » : jante dorée,
          // cœur sombre, roue dentée dessinée (le caractère ⚙ changeait
          // d'allure d'un système à l'autre et restait gris sur gris).
          className={`group absolute z-30 w-11 h-11 rounded-full flex items-center justify-center cursor-pointer transition-[filter,transform] duration-150 hover:brightness-125 hover:scale-105 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e8c44a] ${
            isMtgo ? "top-[26%] right-[2%]" : phone ? "top-[1%] right-[1%]" : "top-[1%] right-[2%]"
          }`}
          style={{
            // Téléphone : moitié moins grand que les autres commandes tactiles
            // (retour d'auteur 2026-12-13) — on l'ouvre rarement en partie.
            zoom: phone ? touchK * 0.5 : touchK,
            background: "linear-gradient(180deg, #e8c44a 0%, #c8a84e 50%, #8a6e2f 100%)",
            boxShadow: "0 0 0 1.5px #3a2a10, 0 3px 8px rgba(0,0,0,0.55)",
          }}
          title={t("settings")}
          aria-label={t("settings")}
        >
          <span
            aria-hidden="true"
            className="absolute rounded-full"
            style={{
              inset: 3,
              background: "radial-gradient(circle at 50% 30%, #3b2c14 0%, #1a1208 70%)",
              boxShadow: "inset 0 1px 3px rgba(0,0,0,0.7), inset 0 0 0 1px rgba(232,196,74,0.25)",
            }}
          />
          <svg
            aria-hidden="true"
            viewBox="-12 -12 24 24"
            className="relative w-[22px] h-[22px] transition-transform duration-300 ease-out group-hover:rotate-45 motion-reduce:transition-none"
            style={{ filter: "drop-shadow(0 1px 1px rgba(0,0,0,0.6))" }}
          >
            <defs>
              <linearGradient id="roue-reglages" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#f6dc7a" />
                <stop offset="100%" stopColor="#b8923a" />
              </linearGradient>
            </defs>
            <g fill="url(#roue-reglages)">
              {[0, 45, 90, 135, 180, 225, 270, 315].map((angle) => (
                <rect key={angle} x={-2.2} y={-11} width={4.4} height={5.5} rx={1} transform={`rotate(${angle})`} />
              ))}
              <circle r={7.6} />
            </g>
            <circle r={3.1} fill="#1a1208" />
          </svg>
        </button>

        {/* ============= OPPONENT HAND (single card back + count) =============
            In MTGO layout the deck+graveyard cluster occupies the top-right,
            so the hand-back stack hugs the opponent's hero portrait at the
            top-left — MTG Arena style. In classic layout it stays where
            it always was. */}
        {opponent.hand.length > 0 && !phone && (
          <div
            className={`mt-[var(--am-decal-haut,0px)] absolute z-20 flex items-center gap-3 ${
              isMtgo
                // Calée sur la LARGEUR du portrait de héros (1 % de marge +
                // 192 / 208 px de cadre + 12 px d'air) plutôt qu'un 14 % de
                // la largeur d'écran : à 14 %, la pile mordait sur le portrait
                // dès qu'on l'agrandissait ou que l'écran rétrécissait.
                ? etroit ? "top-[1%] left-[calc(1%_+_190px)]" : "top-[1%] left-[calc(1%_+_204px)] lg:left-[calc(1%_+_220px)]"
                : "top-[1%] right-[2%]"
            }`}
          >
            {/* ESPIONNAGE : la pile s'ouvre sur les cartes révélées. */}
            <motion.div
              className={`relative w-32 aspect-[5/7] rounded-lg overflow-hidden ${mainAdverseRevelee.length > 0 ? "cursor-pointer" : ""}`}
              onClick={mainAdverseRevelee.length > 0 ? (e) => { e.stopPropagation(); setMainAdverseVue(true); } : undefined}
              animate={
                opponentHandBoosted
                  ? {
                      filter: ["brightness(1)", "brightness(1.5)", "brightness(1)"],
                      boxShadow: [
                        "0 0 0px 0px rgba(234,179,8,0)",
                        "0 0 28px 8px rgba(234,179,8,0.8)",
                        "0 0 0px 0px rgba(234,179,8,0)",
                      ],
                    }
                  : { filter: "brightness(1)", boxShadow: "0 0 0px 0px rgba(234,179,8,0)" }
              }
              transition={{ duration: lent(0.6), ease: "easeOut" }}
            >
              {opponentCardBackUrl ? (
                <Image
                  src={opponentCardBackUrl}
                  alt=""
                  fill
                  sizes="(min-resolution: 3dppx) 768px, (min-resolution: 2dppx) 512px, 256px"
                  className="object-cover"
                  quality={100}
                  unoptimized
                  draggable={false}
                  style={{ imageRendering: "auto" }}
                />
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-secondary via-card-bg to-secondary flex items-center justify-center">
                  <div className="w-20 h-28 rounded border border-primary/20 bg-primary/10 flex items-center justify-center">
                    <span className="text-primary/40 text-xl font-bold">AoL</span>
                  </div>
                </div>
              )}
              <div className="absolute -bottom-2 -right-2 min-w-[32px] h-8 px-2 rounded-full bg-background/90 border-2 border-primary/60 flex items-center justify-center text-foreground font-bold text-sm shadow-lg">
                {opponent.hand.length}
              </div>
            </motion.div>
            {boutonEspionnage}
          </div>
        )}

        {/* ============= OPPONENT LEGACY PORTRAIT (top-left) =============
            Mirrors the opponent 3D-hero wrapper position so the badge
            lives in the same corner whether the opponent uses a 3D
            figurine or the legacy portrait. Skipped when a 3D skin is
            set (handled in the Hero3DViewer wrapper instead). */}
        {!oppEn3D && (
        <div data-colonne-heros-adverse className={`mt-[var(--am-decal-haut,0px)] absolute left-[1%] z-20 flex flex-col items-center gap-1 pointer-events-none [&>*]:pointer-events-auto ${phone ? "top-[1%]" : "top-[10%] lg:top-[3%]"}`} style={zoomHeros ? { zoom: zoomHeros } : undefined}>
          {/* The visible HeroPowerButton has been removed to mirror the
              3D-hero UX: left-click on the portrait selects the hero
              (or activates power on own hero), right-click opens the
              hero / power description overlay. The portrait now uses
              the same handlers the 3D viewer wires up. */}
          <HeroOrbit {...opponentOrbit}>
          <HeroPortrait
            hero={opponent.hero}
            isOpponent={true}
            isValidTarget={validTargets.includes("enemy_hero")}
            validTargetColor={powerTargetColor}
            damageAmount={getDamage("enemy_hero")}
            damageDelayMs={getDamageDelay("enemy_hero")}
            onClick={handleOppHeroClick}
            onContextMenu={handleOppHeroContextMenu}
            onMouseEnter={
              validTargets.includes("enemy_hero")
                ? () => setHoveredTargetId("enemy_hero")
                : undefined
            }
            onMouseLeave={
              validTargets.includes("enemy_hero")
                ? () => setHoveredTargetId(null)
                : undefined
            }
          />
          </HeroOrbit>
          <DelayedSpellStrip spells={opponent.delayedSpells} align="left" />
          {/* Calée à droite et sous l'écu des PV : centrée, elle passait dessous. */}

          <div className="self-end mt-5 pr-1"><ManaBar current={opponent.mana} max={opponent.maxMana} side="theirs" /></div>
        </div>
        )}

        {/* ============= OPPONENT 3D HERO (top-left, mirror of player) =============
            On smaller screens the figurine sits lower (just above the opponent
            creature row) so it doesn't crush the hand-count / mana UI. At lg+
            it snaps back to the top-left corner. */}
        {oppEn3D && (
          <div data-colonne-heros-adverse className={`mt-[var(--am-decal-haut,0px)] absolute left-[1%] z-20 flex flex-col items-center gap-1 pointer-events-none [&>*]:pointer-events-auto ${phone ? "top-[1%]" : "top-[10%] lg:top-[3%]"}`} style={zoomHeros ? { zoom: zoomHeros } : undefined}>
            <HeroOrbit {...opponentOrbit}>
            <Hero3DViewer
              hero={opponent.hero}
              isOpponent={true}
              isValidTarget={validTargets.includes("enemy_hero")}
              damageAmount={getDamage("enemy_hero")}
              onClick={handleOppHeroClick}
              onContextMenu={handleOppHeroContextMenu}
              onMouseEnter={
                validTargets.includes("enemy_hero")
                  ? () => setHoveredTargetId("enemy_hero")
                  : undefined
              }
              onMouseLeave={
                validTargets.includes("enemy_hero")
                  ? () => setHoveredTargetId(null)
                  : undefined
              }
            />
            </HeroOrbit>
            {/* Mana orbs sit directly under the 3D hero so they read as
                "next to the HP number" rendered inside the canvas. */}
            <DelayedSpellStrip spells={opponent.delayedSpells} align="left" />
            {/* Calée à droite et sous l'écu des PV : centrée, elle passait dessous. */}

            <div className="self-end mt-5 pr-1"><ManaBar current={opponent.mana} max={opponent.maxMana} side="theirs" /></div>
          </div>
        )}

        {/* ============= OPPONENT GRAVEYARD + DECK (legacy compact icon) =============
            Hidden in MTGO layout — the large clickable graveyard tile on
            the top-left and the deck stack on the top-right replace it. */}
        {/* TACTILE (téléphone, tablette) : une PLAQUE dessinée — main, deck,
            cimetière — à la place des emojis. Au pointeur fin, les icônes
            d'origine restent (plus bas). */}
        {!isMtgo && coarse && (
        // Téléphone : SOUS le héros adverse ; le repère de l'historique se range
        // dessous (il mesure `data-plaque-adverse`, cf. ActionHistoryStrip).
        <div data-plaque-adverse={phone ? "" : undefined} className={`absolute z-30 ${phone ? "top-[27%] left-[0.5%]" : "top-[2%] left-[2%]"}`} style={phone ? { zoom: touchK } : undefined}>
          <PlaqueZones
            camp="opponent"
            main={opponent.hand.length}
            deck={opponent.deck.length}
            cimetiere={opponent.graveyard.length}
            eveil={opponent.eveil?.length ?? 0}
            ciblable={incinerationSlotActive}
            onOuvrir={() => cliquerPileCimetiere("opponent")}
            onEveil={() => setEveilView("opponent")}
            titre={t("zone_graveyard_opponent")}
            titreEveil={t("zone_eveil_opponent")}
          />
          {boutonEspionnage && <div className="mt-1">{boutonEspionnage}</div>}
        </div>
        )}
        {!isMtgo && !coarse && (
        <div className={`absolute z-30 flex items-center ${phone ? "top-[47%] left-[0.5%]" : "top-[2%] left-[2%] gap-3"}`} style={phone ? { zoom: touchK } : undefined}>
          {/* Téléphone : la main adverse n'a pas de dos de carte (pas la place),
              son compte rejoint les icônes. */}
          {phone && (
            <div className="flex flex-col items-center px-2 py-1 text-foreground/75">
              <span className="text-lg">🃏</span>
              <span className="text-[10px]">{opponent.hand.length}</span>
              {boutonEspionnage}
            </div>
          )}
          <button
            data-graveyard-pile="opponent"
            onClick={() => cliquerPileCimetiere("opponent")}
            className={`flex flex-col items-center transition-colors ${phone ? "px-2 py-1 text-foreground/75" : "text-foreground/40 hover:text-foreground/60"}`}
          >
            <span className="text-lg">💀</span>
            <span className="text-[10px]">{opponent.graveyard.length}</span>
          </button>
          <div data-cycle-deck="opponent" className={`flex flex-col items-center ${phone ? "px-2 py-1 text-foreground/75" : "text-foreground/30"}`}>
            <span className="text-lg">📚</span>
            <span className="text-[10px]">{opponent.deck.length}</span>
          </div>
          {(opponent.eveil?.length ?? 0) > 0 && (
            <button
              onClick={() => setEveilView("opponent")}
              className="flex flex-col items-center transition-colors"
              style={{ color: EVEIL_TEINTE }}
              title={t("zone_eveil_opponent")}
            >
              <span className="text-lg">{EVEIL_GLYPHE}</span>
              <span className="text-[10px]">{opponent.eveil!.length}</span>
            </button>
          )}
        </div>
        )}

        {/* ============= MTGO OPPONENT DECK + GRAVEYARD CLUSTER (top-right) =============
            MTG Arena-style cluster: opponent's pioche tile + cimetière tile
            (showing the last-killed card face-up) sit together at top-right,
            mirroring the player's bottom-left arrangement. The opponent's
            hand-back stack moved to top-center to make room. */}
        {isMtgo && (
          <div data-cycle-deck="opponent" className="mt-[var(--am-decal-haut,0px)] absolute top-[3%] right-[1.5%] z-30">
            <ArenaDeckGraveyardCluster
              deckCount={opponent.deck.length}
              cardBackUrl={opponentCardBackUrl}
              graveyard={opponent.graveyard}
              emptyGraveyardImageUrl={boardGraveyardImageUrl}
              isOpponent={true}
              onGraveyardClick={() => cliquerPileCimetiere("opponent")}
              eveil={opponent.eveil}
              onEveilClick={() => setEveilView("opponent")}
            />
          </div>
        )}

        {/* ============= OPPONENT BOARD (creatures) ============= */}
        <div
          className={`absolute left-0 right-0 flex justify-center items-center overflow-visible ${phone ? "top-[1%] h-[31.5%]" : etroit ? "top-[22.5%] mt-[calc(var(--am-decal-haut,0px)*0.6)] h-[24%] px-8" : "top-[14%] h-[24%] px-8"}`}
        >
          {/* Enveloppe de la rangée : c'est elle qui rétrécit (zoom) quand la
              rangée est trop garnie pour un téléphone. */}
          <div className="flex justify-center items-center gap-2" style={{ zoom: zoomRangee(opponent.board.length, objetsLibres(objetsDe(opponent)).length) }}>
          {/* AnimatePresence TOUJOURS monté : rendu seulement si le plateau
              n'était pas vide, il était démonté avec ses enfants quand la
              dernière créature mourait, et celle-ci s'effaçait sans jouer
              sa sortie (animation de mort). Plateau vide : aucun texte
              incrusté, le décor reste nu. */}
            <AnimatePresence>
              {opponent.board.map((creature) => (
                <BoardCreature
                  key={creature.instanceId}
                  creature={creature}
                  isOwn={false}
                  {...languettesDe(creature, objetsDe(opponent), false)}
                  isValidTarget={validTargets.includes(creature.instanceId)}
                  damageAmount={getDamage(creature.instanceId)}
                  damageDelayMs={getDamageDelay(creature.instanceId)}
                  boostKind={getBoost(creature.instanceId)}
                  summoning={summonEvents.includes(creature.instanceId)}
                  entering={entryEvents.includes(creature.instanceId)}
                  onClick={
                    validTargets.includes(creature.instanceId)
                      ? () => handleSelectTarget(creature.instanceId)
                      : undefined
                  }
                  onMouseEnter={
                    validTargets.includes(creature.instanceId)
                      ? () => setHoveredTargetId(creature.instanceId)
                      : undefined
                  }
                  onMouseLeave={
                    validTargets.includes(creature.instanceId)
                      ? () => setHoveredTargetId(null)
                      : undefined
                  }
                />
              ))}
            </AnimatePresence>
          {/* OBJETS ADVERSES libres — une colonne au bout de sa ligne, après
              ses créatures (deux au plus, empilés). Ils ont leurs propres
              places, hors de celles des unités. Aucun geste possible dessus. */}
          {objetsLibres(objetsDe(opponent)).length > 0 && (
            <div className="flex flex-col shrink-0" style={{ gap: OBJET_PILE_ECART * OBJET_ZOOM }}>
              {objetsLibres(objetsDe(opponent)).map((o, _i, tous) => (
                <BoardItem key={o.instanceId} item={o} isOwn={false} demi={tous.length > 1}
                  isTargetable={validTargets.includes(o.instanceId)}
                  onTarget={() => handleSelectTarget(o.instanceId)} />
              ))}
            </div>
          )}
          </div>
        </div>

        {/* ============= PLAYER BOARD (creatures + drop zone) ============= */}
        <div
          data-droptarget="my-board"
          // Gestionnaires HTML5 conservés en repli : plus aucune carte de main
          // ne démarre de glisser natif (cf. HandCard), mais l'attribut
          // data-droptarget reste l'ancre que le glisser au pointeur interroge
          // via elementFromPoint.
          onDrop={handleDropOnBoard}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          className={`absolute left-0 right-0 flex items-center justify-center transition-all overflow-visible ${phone ? "top-[33.5%] h-[31.5%]" : etroit ? "top-[48%] mt-[calc(var(--am-decal-haut,0px)*0.3)] h-[24%] px-8" : "top-[46%] h-[24%] px-8"}`}
        >
          <div ref={myBoardRef} className="flex justify-center gap-2 min-h-[88px] items-center" style={{ zoom: zoomRangee(myPlayer.board.length, objetsLibres(mesObjets).length) }}>
          {myPlayer.board.length === 0 && pendingPreview ? (
            // Plateau vide : sans ce cas, l'aperçu serait avalé par le message
            // « glissez une carte ici » et la créature n'apparaîtrait jamais.
            <PendingCreaturePreview instance={pendingPreview.inst} />
          ) : null /* plateau vide : aucun texte incrusté, au repos comme au survol */}
          {/* AnimatePresence TOUJOURS monté : rendu seulement si le plateau
              n'était pas vide, il était démonté avec ses enfants quand la
              dernière créature mourait, et celle-ci s'effaçait sans jouer
              sa sortie (animation de mort). Le message de plateau vide est
              un frère, plus une alternative. */}
            <>
              <AnimatePresence>
                {myPlayer.board.flatMap((creature, i) => {
                  const canAtt =
                    myTurn && canAttack(gameState, creature.instanceId);
                  const items = [];
                  if (isDragOver && dropIndex === i) {
                    items.push(
                      <div key={`drop-${i}`} className="w-1 h-20 rounded-full bg-success shadow-[0_0_8px_rgba(34,197,94,0.6)] shrink-0" />
                    );
                  }
                  // Aperçu inséré À SA PLACE dans la file, pas en bout : la
                  // position choisie au dépôt est celle où la créature arrivera.
                  if (pendingPreview && pendingPreview.position === i) {
                    items.push(<PendingCreaturePreview key="pending-preview" instance={pendingPreview.inst} />);
                  }
                  items.push(
                    <BoardCreature
                      key={creature.instanceId}
                      creature={creature}
                      isOwn={true}
                      {...languettesDe(creature, mesObjets, true)}
                      canAttack={canAtt}
                      isSelected={
                        selectedAttackerInstanceId === creature.instanceId
                      }
                      isValidTarget={validTargets.includes(creature.instanceId)}
                      damageAmount={getDamage(creature.instanceId)}
                      damageDelayMs={getDamageDelay(creature.instanceId)}
                      boostKind={getBoost(creature.instanceId)}
                      summoning={summonEvents.includes(creature.instanceId)}
                      entering={entryEvents.includes(creature.instanceId)}
                      onClick={
                        validTargets.includes(creature.instanceId)
                          ? () => handleSelectTarget(creature.instanceId)
                          : canAtt
                          ? () => handleSelectAttacker(creature.instanceId)
                          : undefined
                      }
                      onMouseEnter={
                        validTargets.includes(creature.instanceId)
                          ? () => setHoveredTargetId(creature.instanceId)
                          : undefined
                      }
                      onMouseLeave={
                        validTargets.includes(creature.instanceId)
                          ? () => setHoveredTargetId(null)
                          : undefined
                      }
                      onAction={broadcast}
                    />
                  );
                  return items;
                })}
              </AnimatePresence>
              {/* Aperçu déposé en BOUT de file : la boucle ci-dessus ne peut pas
                  l'insérer, sa position valant board.length. */}
              {/* Plateau vide : l'aperçu et le repère de dépôt sont déjà rendus
                  par les messages ci-dessus. */}
              {myPlayer.board.length > 0 && pendingPreview && pendingPreview.position >= myPlayer.board.length && (
                <PendingCreaturePreview instance={pendingPreview.inst} />
              )}
              {myPlayer.board.length > 0 && isDragOver && dropIndex === myPlayer.board.length && (
                <div className="w-1 h-20 rounded-full bg-success shadow-[0_0_8px_rgba(34,197,94,0.6)] shrink-0" />
              )}
            </>
          {/* MES OBJETS libres — une colonne au bout de ma ligne, après mes
              créatures (deux au plus, empilés) : ils ont leurs propres places,
              hors de celles des unités.
              Clic = équiper ou déplacer, clic droit = sacrifier. */}
          {objetsLibres(mesObjets).length > 0 && (
          <div className="flex flex-col shrink-0" style={{ gap: OBJET_PILE_ECART * OBJET_ZOOM }}>
          {objetsLibres(mesObjets).map((o, _i, tous) => (
            <BoardItem
              key={o.instanceId}
              item={o}
              demi={tous.length > 1}
              isOwn
              isEquipping={pendingEquipItemId === o.instanceId}
              bearerName={o.equippedToInstanceId
                ? myPlayer.board.find(c => c.instanceId === o.equippedToInstanceId)?.card.name ?? null
                : null}
              canEquip={peutEquiper(o)}
              canSacrifice={myTurn}
              onEquip={() => startEquipItem(o.instanceId)}
              onSacrifice={() => { const a = sacrificeItem(o.instanceId); if (a) broadcast(a); }}
              isTargetable={validTargets.includes(o.instanceId)}
              onTarget={() => handleSelectTarget(o.instanceId)}
            />
          ))}
          </div>
          )}
          </div>
        </div>

        {/* ============= PLAYER GRAVEYARD + DECK (legacy compact icon) =============
            Hidden in MTGO layout for the same reason as the opponent's. */}
        {!isMtgo && coarse && (
        // Téléphone : coin bas DROIT, sous le héros ; sans le compteur de main
        // (le joueur a ses cartes sous les yeux).
        <div className={`absolute z-40 ${phone ? "bottom-[2%] right-[1%]" : "bottom-[18%] left-[2%]"}`} style={phone ? { zoom: touchK } : undefined}>
          <PlaqueZones
            camp="my"
            sansMain={phone}
            main={myPlayer.hand.length}
            deck={myPlayer.deck.length}
            cimetiere={myPlayer.graveyard.length}
            eveil={myPlayer.eveil?.length ?? 0}
            ciblable={incinerationSlotActive}
            onOuvrir={() => cliquerPileCimetiere("my")}
            onEveil={() => setEveilView("my")}
            titre={t("zone_graveyard_yours")}
            titreEveil={t("zone_eveil_yours")}
          />
        </div>
        )}
        {!isMtgo && !coarse && (
        <div className={`absolute z-40 flex items-center ${phone ? "bottom-[2%] left-[0.5%]" : "bottom-[18%] left-[2%] gap-3"}`} style={phone ? { zoom: touchK } : undefined}>
          <button
            data-graveyard-pile="my"
            onClick={() => cliquerPileCimetiere("my")}
            className={`flex flex-col items-center transition-colors ${phone ? "px-2 py-1 text-foreground/75" : "text-foreground/40 hover:text-foreground/60"}`}
          >
            <span className="text-lg">💀</span>
            <span className="text-[10px]">{myPlayer.graveyard.length}</span>
          </button>
          <div data-cycle-deck="my" className={`flex flex-col items-center ${phone ? "px-2 py-1 text-foreground/75" : "text-foreground/30"}`}>
            <span className="text-lg">📚</span>
            <span className="text-[10px]">{myPlayer.deck.length}</span>
          </div>
          {/* ÉVEIL — la disposition compacte n'a pas de tuiles, mais la zone
              doit rester atteignable : sans ce bouton, une carte mise en éveil
              y serait injoignable pour toujours. */}
          {(myPlayer.eveil?.length ?? 0) > 0 && (
            <button
              onClick={() => setEveilView("my")}
              className="flex flex-col items-center transition-colors"
              style={{ color: EVEIL_TEINTE }}
              title={t("zone_eveil_yours")}
            >
              <span className="text-lg">{EVEIL_GLYPHE}</span>
              <span className="text-[10px]">{myPlayer.eveil!.length}</span>
            </button>
          )}
        </div>
        )}

        {/* ============= MTGO PLAYER DECK + GRAVEYARD CLUSTER (bottom-left) ============= */}
        {isMtgo && (
          <div data-cycle-deck="my" className="absolute bottom-[3%] left-[1.5%] z-40">
            <ArenaDeckGraveyardCluster
              deckCount={myPlayer.deck.length}
              cardBackUrl={myCardBackUrl}
              graveyard={myPlayer.graveyard}
              emptyGraveyardImageUrl={boardGraveyardImageUrl}
              isOpponent={false}
              onGraveyardClick={() => cliquerPileCimetiere("my")}
              eveil={myPlayer.eveil}
              onEveilClick={() => setEveilView("my")}
            />
          </div>
        )}

        {/* ============= PLAYER LEGACY PORTRAIT (bottom-right) =============
            Mirrors the 3D-hero wrapper position so the badge lives in the
            same corner whether the player uses a 3D figurine or the
            legacy portrait. Skipped entirely when a 3D skin is set
            (handled in the Hero3DViewer wrapper instead). */}
        {!moiEn3D && (
        <div className={`absolute right-[1%] z-40 flex flex-col items-center gap-1 ${phone ? "bottom-[12%]" : "bottom-[28%] lg:bottom-[1%]"}`} style={zoomHeros ? { zoom: zoomHeros } : undefined}>
          {allAttackButton}
          {/* On desktop the portrait click/double-click drives the power
              (mirrors the 3D-hero UX). On touch, double-tap is unreliable and
              creatures/hand can cover the portrait, so an explicit single-tap
              button is shown instead. */}
          <HeroOrbit {...myOrbit}>
          <HeroPortrait
            hero={myPlayer.hero}
            isOpponent={false}
            isValidTarget={validTargets.includes("friendly_hero")}
            validTargetColor={powerTargetColor}
            damageAmount={getDamage("friendly_hero")}
            damageDelayMs={getDamageDelay("friendly_hero")}
            onClick={handleMyHeroClick}
            onDoubleClick={handleMyHeroDoubleClick}
            onContextMenu={handleMyHeroContextMenu}
            onMouseEnter={
              validTargets.includes("friendly_hero")
                ? () => setHoveredTargetId("friendly_hero")
                : undefined
            }
            onMouseLeave={
              validTargets.includes("friendly_hero")
                ? () => setHoveredTargetId(null)
                : undefined
            }
          />
          </HeroOrbit>
          <DelayedSpellStrip spells={myPlayer.delayedSpells} align="right" />
          {/* Calée à droite et sous l'écu des PV : centrée, elle passait dessous. */}

          <div className="self-end mt-5 pr-1"><ManaBar current={myPlayer.mana} max={myPlayer.maxMana} reserved={reservedMana} side="mine" /></div>
        </div>
        )}

        {/* ============= PLAYER 3D HERO (bottom-right) =============
            Under lg (< 1024px) the figurine floats above the hand of cards so
            it never collides with them; at lg+ it anchors to the corner. */}
        {moiEn3D && (
          <div className={`absolute right-[1%] z-40 flex flex-col items-center gap-1 ${phone ? "bottom-[12%]" : "bottom-[28%] lg:bottom-[1%]"}`} style={zoomHeros ? { zoom: zoomHeros } : undefined}>
            {allAttackButton}
            <HeroOrbit {...myOrbit}>
            <Hero3DViewer
              hero={myPlayer.hero}
              isOpponent={false}
              isValidTarget={validTargets.includes("friendly_hero")}
              damageAmount={getDamage("friendly_hero")}
              powerReadyHalo={powerHalo}
              onClick={handleMyHeroClick}
              onDoubleClick={handleMyHeroDoubleClick}
              onContextMenu={handleMyHeroContextMenu}
              onMouseEnter={
                validTargets.includes("friendly_hero")
                  ? () => setHoveredTargetId("friendly_hero")
                  : undefined
              }
              onMouseLeave={
                validTargets.includes("friendly_hero")
                  ? () => setHoveredTargetId(null)
                  : undefined
              }
            />
            </HeroOrbit>
            {/* Mana orbs directly under the 3D hero, next to the HP number
                rendered inside the canvas. */}
            <DelayedSpellStrip spells={myPlayer.delayedSpells} align="right" />
            {/* Calée à droite et sous l'écu des PV : centrée, elle passait dessous. */}

            <div className="self-end mt-5 pr-1"><ManaBar current={myPlayer.mana} max={myPlayer.maxMana} reserved={reservedMana} side="mine" /></div>
          </div>
        )}

        {/* ============= END TURN + TIMER + CANCEL =============
            z-[42] : au-dessus de la main (z-[41]). Cette colonne vit sur le bord
            droit à mi-hauteur, une zone que la main (centrée, en bas) n'atteint
            jamais. Le pouvoir héroïque tactile n'y est plus : il passe par le
            portrait (cf. handleMyHeroClick). */}
        {/* Téléphone : « Annuler » quitte la colonne de droite (pleine) pour le
            bord gauche, entre les icônes adverses et celles du joueur. */}
        {phone && targetingMode !== "none" && !bandeauPorteAnnuler && (
          <button
            onClick={clearSelection}
            className="absolute left-[1%] top-[57%] z-[42] text-sm text-accent bg-black/70 px-4 py-3 rounded min-h-[44px]"
            style={{ zoom: touchK }}
            aria-label={t("cancel_targeting")}
          >
            {t("action_cancel")}
          </button>
        )}
        <div
          // Téléphone : la colonne part du haut (sous les réglages) au lieu
          // d'être centrée à mi-hauteur, où se tient désormais le héros.
          // `am-colonne-tour` : passe DERRIÈRE la carte dont on lit le
          // descriptif (cf. DetailEnJeu et globals.css).
          className={`am-colonne-tour absolute z-[42] flex flex-col items-center ${
            phone ? "right-[1%] top-[13%] gap-2" : etroit ? "right-[1.5%] top-[47%] -translate-y-1/2 gap-3" : "right-[2%] top-[44%] -translate-y-1/2 gap-3"
          }`}
          style={phone ? { zoom: ZOOM_FIN_DE_TOUR_TELEPHONE } : undefined}
        >
          {targetingMode !== "none" && !phone && !bandeauPorteAnnuler && (
            <button
              onClick={clearSelection}
              className="text-sm text-accent hover:text-accent/80 transition-colors bg-black/50 px-4 py-3 rounded min-h-[44px]"
            >
              {t("cancel_targeting")}
            </button>
          )}
          {/* Contre l'ordinateur, le joueur prend son temps : pas de chrono. */}
          {!solo && <TurnTimer
            // `isMyTurn()` BRUT, et non `myTurn` (qui vaut faux pendant toute
            // animation) : c'est ce filtre qui empêchait le repli automatique de
            // partir et laissait la partie plantée sur un choix en attente. Les
            // deux poignées revérifient `isAnimating` de leur côté.
            isMyTurn={isMyTurn()}
            onTimeUp={handleChronoEcoule}
            secoursTour={!!gameState.regles?.forfaitInactivite}
            turnSeconds={dureeDuTour(gameState)}
            turnNumber={gameState.turnNumber}
            turnStartedAt={Math.max(gameState.turnStartedAt, boardRevealedAt)}
            // Gelé pendant les ANIMATIONS : le joueur ne peut rien faire tant
            // qu'elles tournent, et laisser le compteur descendre lui volait un
            // temps qu'il n'a jamais eu — l'alarme pouvait sonner, voire le tour
            // se terminer d'office, pendant qu'il regardait le plateau bouger.
            // C'est aussi ce qui creusait l'écart entre les deux clients : les
            // actions distantes reçues en pleine animation sont mises en file,
            // si bien que le client passif démarrait son tour en retard.
            isPaused={isAutoAttacking || isAnimating}
            hasPendingTriggers={(gameState.pendingTriggers?.length ?? 0) > 0}
            choiceStartedAt={choiceAnchor}
            onPendingTimeout={handleAutoResolvePending}
            isChoiceMine={isChoiceMine}
          />}
          <button
            data-tuto="fin-de-tour"
            onClick={handleEndTurn}
            disabled={!myTurn}
            // Téléphone : bouton réduit d'un quart — la colonne est déjà
            // agrandie (ZOOM_FIN_DE_TOUR_TELEPHONE) et il dominait le bord droit.
            className={`relative ${phone ? "w-[104px] h-[34px]" : "w-[140px] h-[46px]"} transition-all ${
              myTurn
                ? "hover:scale-105 hover:brightness-110 cursor-pointer"
                : "brightness-50 saturate-0 cursor-not-allowed"
            }`}
          >
            <img
              src="/images/end-turn-btn.svg"
              alt=""
              className="absolute inset-0 w-full h-full"
            />
            <span className={`relative z-10 font-bold ${phone ? "text-[11px]" : "text-sm"} tracking-wide ${
              myTurn ? "text-[#2a1a00] drop-shadow-[0_1px_0_rgba(255,255,255,0.3)]" : "text-gray-500"
            }`}>
              END TURN
            </span>
          </button>
        </div>

        {/* ============= REPLI DE LA MAIN (tactile) =============
            La main se replie à la MOLETTE, geste qu'un écran tactile n'a pas :
            sans ce bouton, rien ne permettait d'y voir ce qu'une main pleine
            recouvre. Tactile seulement — au pointeur fin, la molette suffit
            (le bouton y avait été retiré à la demande de l'auteur).
            Pas sur TÉLÉPHONE non plus (retour d'auteur 2026-12-13) : la main y
            tient sous les rangées sans rien recouvrir, le repli n'y montrait
            rien de plus. Même raison sur le canevas ÉTROIT d'une tablette en
            paysage (retour d'auteur 2026-12-31) : la main y a sa propre bande,
            et le bouton tombait sur les points de mana. Il reste pour une
            tablette dont le canevas garde la disposition du bureau. */}
        {coarse && !phone && !etroit && myPlayer.hand.length > 0 && (
          <button
            onClick={(e) => { e.stopPropagation(); setHandHidden((v) => !v); }}
            aria-label={t("hand_show")}
            aria-expanded={!handHidden}
            className="absolute bottom-[1.5%] right-[2%] z-[43] w-11 h-11 rounded-full flex items-center justify-center text-lg font-bold cursor-pointer active:scale-95"
            style={{
              zoom: touchK,
              color: "#e8c44a",
              background: "rgba(20,14,6,0.82)",
              border: "1.5px solid #8a6e2f",
              boxShadow: "0 3px 8px rgba(0,0,0,0.55)",
            }}
          >
            <span aria-hidden="true" style={{ transform: handHidden ? "rotate(180deg)" : "none", transition: "transform 0.2s" }}>⌄</span>
          </button>
        )}

        {/* ============= PLAYER HAND =============
            The hand fans (negative gap) only once the card COUNT would overflow
            the fixed canvas width (see handGap) — the zoomed-on-hover/long-press
            card lifts above siblings via z-index. */}
        <div
          // z-[41] : au-dessus du héros (z-40) pour que la dernière carte à
          // droite reste cliquable au lieu de déclencher le pouvoir héroïque
          // (tactile/iPad). pointer-events-none sur le conteneur pleine largeur
          // pour que ses zones vides laissent passer les clics vers le héros /
          // cimetière ; chaque carte réactive les events (pointer-events-auto).
          className={`absolute bottom-0 left-0 right-0 flex justify-center pt-1 overflow-visible z-[41] transition-transform duration-300 ease-out ${phone ? "pb-1" : "px-6 pb-4"} ${
            handHidden ? "pointer-events-auto cursor-pointer" : "pointer-events-none"
          }`}
          // Repliée : glissée sous le bord, 28 px de liseré restent visibles et
          // le conteneur redevient cliquable — un clic sur le liseré déplie.
          // Dépliée : pointer-events-none (cf. ci-dessus), chaque carte réactive.
          style={{
            // Un `gap` négatif n'existe pas en CSS : le chevauchement passe par
            // la marge de chaque carte (cf. plus bas), le gap ne porte que
            // l'écart positif.
            gap: Math.max(0, handGap),
            transform: handHidden ? "translateY(calc(100% - 28px))" : "none",
            // Téléphone : jamais sous la colonne de droite (héros, plaque) ;
            // la marge de gauche fond quand la main s'allonge.
            ...(phone ? { paddingLeft: margeGaucheMain, paddingRight: COTE_TELEPHONE } : {}),
            // Tablette : entre les pioches (à gauche) et le héros (à droite).
            ...(etroit ? { paddingLeft: MAIN_GAUCHE_TABLETTE, paddingRight: MAIN_DROITE_TABLETTE } : {}),
          }}
          onClick={handHidden ? () => setHandHidden(false) : undefined}
          // Les cartes (pointer-events auto quand la main est dépliée) laissent
          // remonter la molette jusqu'ici ; repliée, c'est le liseré du
          // conteneur qui la reçoit.
          onWheel={(e) => basculerMainMolette(e.deltaY)}
          title={handHidden ? t("hand_show") : undefined}
        >
          {myPlayer.hand.map((cardInstance, rang) => {
            const playable =
              myTurn && canPlayCard(gameState, cardInstance.instanceId);
            return (
              // Repliée : les cartes ne réagissent plus (ni survol-zoom ni clic),
              // seul le liseré du conteneur répond.
              <div key={cardInstance.instanceId} style={{ pointerEvents: handHidden ? "none" : "auto", position: "relative", marginLeft: rang > 0 && handGap < 0 ? handGap : undefined }}>
                {/* MUTATION X : bouton au-dessus de la carte, seulement quand la
                    mutation est réellement possible (cf. canMutate). */}
                {myTurn && !handHidden && canMutate(gameState, cardInstance.instanceId) && (
                  <button
                    onClick={(e) => { e.stopPropagation(); setMutationEnCours(cardInstance.instanceId); }}
                    onPointerDown={(e) => e.stopPropagation()}
                    title={t("mutation_button_title")}
                    style={{
                      position: "absolute", top: -22, left: "50%", transform: "translateX(-50%)", zIndex: 40,
                      // Téléphone : agrandi vers le haut (cf. touchK).
                      transformOrigin: "bottom center", scale: "var(--touch-k, 1)",
                      padding: "2px 10px", borderRadius: 999, border: "1px solid #a855f7",
                      background: "linear-gradient(180deg, #3b1d5e, #1e0f33)", color: "#e9d5ff",
                      fontFamily: "'Cinzel', serif", fontSize: 11, fontWeight: 700, cursor: "pointer",
                      boxShadow: "0 0 10px #a855f788", whiteSpace: "nowrap",
                    }}
                  >
                    🧬 {t("mutation_button")}
                  </button>
                )}
                <HandCard
                  cardInstance={cardInstance}
                  canPlay={playable}
                  boost={getBoost(cardInstance.instanceId)}
                  pacteLie={myPlayer.board.some(c => c.pacteDemonId === cardInstance.instanceId)}
                  isSelected={
                    selectedCardInstanceId === cardInstance.instanceId
                  }
                  onClick={() => {
                    // REPLI AU CLIC pour les créatures.
                    //
                    // Une créature se pose normalement par glisser-déposer :
                    // c'est le seul geste qui laisse CHOISIR sa position sur le
                    // plateau, et le clic était donc volontairement inerte. Mais
                    // « inerte » veut dire qu'une panne du glisser rend les
                    // créatures TOTALEMENT injouables, sans recours — constaté
                    // sur Firefox, où le glisser démarre et où ni `drop` ni
                    // `dragend` ne reviennent.
                    //
                    // Le clic les pose donc en BOUT de plateau : c'est déjà ce
                    // que fait un dépôt sans index (`idx ?? undefined` dans
                    // handleDropOnBoard), donc aucun comportement nouveau à
                    // apprendre côté moteur. Le glisser reste le geste normal,
                    // celui-ci n'est qu'un filet.
                    //
                    // C'est HandCard qui décide du GESTE : ce rappel n'est
                    // atteint que par un double-clic (pointeur fin) ou par le
                    // second tap d'une carte armée (tactile) — sorts, et depuis
                    // 2026-12 unités et objets aussi, posés en bout de rangée.
                    // Inutile de re-tester `coarse` ici : deux endroits qui
                    // énoncent la même règle finissent toujours par diverger.
                    // Unité OU objet, et non « est une créature » : un OBJET
                    // se pose lui aussi directement sur la table. L'envoyer dans
                    // le chemin des sorts lui aurait cherché une cible qu'il n'a
                    // pas — et le clic n'aurait rien fait, sans rien dire.
                    if (estUneUnite(cardInstance.card) || estUnObjet(cardInstance.card)) {
                      broadcast(playCardDirect(cardInstance.instanceId));
                      return;
                    }
                    const action = selectCardInHand(cardInstance.instanceId);
                    broadcast(action);
                  }}
                  // SORT À CIBLE — le simple clic ouvre le ciblage au lieu de
                  // ne rien faire. Passée UNIQUEMENT dans ce cas : sur une
                  // créature ou un sort sans cible, un clic isolé reste inerte
                  // et seul le double-clic joue.
                  //
                  // `ciblageSeulement` est la ceinture : `needsTarget` dit que
                  // la carte RÉCLAME une cible, pas qu'il en existe une. Quand
                  // il n'en reste aucune d'éligible, la cascade du store retombe
                  // sur un lancer direct — que ce drapeau interdit. Le clic ne
                  // fait alors rien, et le double-clic joue le sort comme avant.
                  onSelectForTargeting={
                    playable && cardInstance.card.card_type === "spell"
                      && needsTarget(cardInstance.card)
                      ? () => {
                          const action = selectCardInHand(cardInstance.instanceId, { ciblageSeulement: true });
                          if (action) broadcast(action);
                        }
                      : undefined
                  }
                  // ÉVEIL — la pastille n'est passée QUE si la mise en éveil est
                  // réellement possible (carte à coût d'éveil, plafond non
                  // atteint, notre tour). Un bouton qui ne fait rien serait
                  // indiscernable d'un bouton cassé, et `HandCard` s'appuie sur
                  // sa seule PRÉSENCE pour décider de l'afficher.
                  onSuspendEveil={
                    myTurn && canSuspendToEveil(gameState, cardInstance.instanceId)
                      ? () => broadcast(suspendToEveil(cardInstance.instanceId))
                      : undefined
                  }
                />
              </div>
            );
          })}
        </div>
      </motion.div>{/* end 16:9 board canvas */}
      </div>{/* end scale-to-fit wrapper */}

      {/* ============= FIXED OVERLAYS =============
          Rendered OUTSIDE the scale-to-fit wrapper so full-screen modals and the
          FX/targeting layers stay in true viewport space (unscaled). */}
      {/* Bascule « Voir le plateau / Revenir » : montée dès qu'un overlay de
          sélection plein écran est actif (indépendamment de overlayPeeked pour
          rester accessible une fois masqué → jamais de soft-lock). z-[60] pour
          passer au-dessus des overlays (z-50). */}
      {isPeekableOverlayActive && (
        <button
          onClick={() => setOverlayPeeked((v) => !v)}
          className="fixed top-4 right-4 z-[60] text-sm text-accent hover:text-accent/80 transition-colors bg-black/70 px-4 py-3 rounded min-h-[44px] backdrop-blur-sm"
        >
          {overlayPeeked ? "↩ Revenir à la sélection" : "👁 Voir le plateau"}
        </button>
      )}
      {mulliganOverlayRequired && (
        <MulliganOverlay
          hand={myPlayer.hand}
          onConfirm={handleMulliganConfirm}
          waitingForOpponent={myMulliganDone}
          sansChrono={!!solo}
          onRevealComplete={() => {
            setLocalMulliganRevealDone(true);
            onMulliganRevealDone?.();
          }}
        />
      )}
      {eveilView && targetingMode === "none" && (
        <EveilOverlay
          entries={(eveilView === "my" ? myPlayer.eveil : opponent.eveil) ?? []}
          title={eveilView === "my" ? t("zone_eveil_yours") : t("zone_eveil_opponent")}
          // On ne paie que sa PROPRE zone, et seulement à son tour : verser du
          // mana est un coup, pas une consultation.
          payable={eveilView === "my" && myTurn}
          onClose={() => setEveilView(null)}
          onAction={(action) => { if (action) broadcast(action); }}
        />
      )}
      {/* ESPIONNAGE : consultation des cartes révélées de la main adverse ; les
          autres restent cachées (seul leur nombre est donné). */}
      {mainAdverseVue && mainAdverseRevelee.length > 0 && (
        <GraveyardOverlay
          cards={mainAdverseRevelee}
          title={t("espionnage_titre")}
          onClose={() => setMainAdverseVue(false)}
          sansConsigneCimetiere
          notice={opponent.hand.length > mainAdverseRevelee.length
            ? t("espionnage_cachees", { count: opponent.hand.length - mainAdverseRevelee.length })
            : null}
        />
      )}
      {graveyardView && targetingMode !== "graveyard" && (
        <GraveyardOverlay
          cards={
            graveyardView === "my"
              ? myPlayer.graveyard
              : opponent.graveyard
          }
          title={
            graveyardView === "my"
              ? t("zone_graveyard_yours")
              : t("zone_graveyard_opponent")
          }
          onClose={() => setGraveyardView(null)}
          // Tactile : la modale est le détail de la plaque de zones, elle en
          // reprend les trois compteurs.
          compteurs={coarse ? (() => {
            const j = graveyardView === "my" ? myPlayer : opponent;
            return { main: j.hand.length, deck: j.deck.length, cimetiere: j.graveyard.length };
          })() : undefined}
          // Pendant un créneau d'Incinération, les cartes désignent le CAMP dont
          // on recycle la pile : elles prennent le pas sur la sélection Seconde
          // vie, qui n'a de sens qu'en consultation libre.
          selectableInstanceIds={
            incinerationSlotActive
              ? validTargets
              : graveyardView === "my" ? secondeViePlayableIds : undefined
          }
          onSelectCard={
            incinerationSlotActive
              ? (id) => {
                  const action = selectTarget(id);
                  if (action) broadcast(action);
                  setGraveyardView(null);
                }
              : graveyardView === "my" ? handlePlayFromGraveyard : undefined
          }
          // Seule la Seconde vie JOUE une carte : elle exige donc le double-clic,
          // comme en main. L'Incinération, elle, DÉSIGNE un camp et reste au
          // simple clic.
          selectOnDoubleClick={!incinerationSlotActive && graveyardView === "my"}
          notice={!incinerationSlotActive && graveyardView === "my" ? secondeVieNotice : null}
        />
      )}
      {/* Déclencheur en attente dont les cibles vivent dans un CIMETIÈRE (ex.
          Incinération « 4 cartes du cimetière adverse » en fin de tour). Le mode
          pending_trigger ne surligne que le plateau : sans ce sélecteur, le jeu
          réclamait une cible qu'aucun écran ne permettait de désigner, et seul
          le chrono en sortait, au hasard. Le CAMP est déduit de l'endroit où
          vivent réellement les `validTargets` — pas supposé. */}
      {/* Compte à rebours des fenêtres de CHOIX. Le chrono du plateau est masqué
          par la modale au moment précis où le joueur en a besoin : passé le
          délai, le choix est tranché au hasard à sa place. Même règle d'ancrage
          que TurnTimer — chrono de choix dédié s'il y a un déclencheur en
          attente, chrono de tour sinon — et même gel pendant les animations. */}
      {choiceTimer && !solo && (
        <ChoiceTimerBadge
          startedAt={choiceTimer.startedAt}
          seconds={choiceTimer.seconds}
          paused={isAutoAttacking || isAnimating}
        />
      )}

      {targetingMode === "pending_trigger" && !overlayPeeked && pendingTriggerGraveyard && (
        <GraveyardOverlay
          cards={pendingTriggerGraveyard.cards}
          sansConsigneCimetiere={pendingTriggerGraveyard.horsCimetiere}
          title={`${pendingTriggerPrompt ?? t("choose_card")}${
            pendingTriggerNeeded > 1 ? ` (${pendingTriggerPicked.length}/${pendingTriggerNeeded})` : ""
          }${pendingTriggerGraveyard.zone ? ` — ${pendingTriggerGraveyard.zone}` : ""}`}
          onClose={clearSelection}
          // Les cartes déjà retenues restent cliquables : un second clic les
          // retire (cf. selectTarget), seul moyen de corriger une erreur sur un
          // choix obligatoire.
          selectableInstanceIds={validTargets}
          highlightedInstanceIds={pendingTriggerPicked}
          onSelectCard={(id) => {
            const action = selectTarget(id);
            if (action) broadcast(action);
          }}
        />
      )}
      {targetingMode === "graveyard" && !overlayPeeked && (
        <GraveyardOverlay
          // Une Exhumation peut viser le cimetière adverse : on n'ouvre que le ou
          // les cimetières où se trouvent réellement les cartes désignables.
          // Un don « au choix en main » réutilise cette modale, sur la main seule.
          // Une Invocation « depuis la main et/ou le deck » aussi, deck compris.
          sansConsigneCimetiere={choixHorsCimetiere.length > 0}
          cards={choixHorsCimetiere.length > 0
            ? choixHorsCimetiere
            : cimetieresDuChoix(myPlayer.graveyard, opponent.graveyard, validTargets)}
          title={[
            t("choose_card"),
            graveyardPickProgress,
            // Toutes les cartes viennent du deck : le titre le dit.
            choixHorsCimetiere.length > 0 && choixHorsCimetiere.every((c) => myPlayer.deck.includes(c))
              ? `— ${t("zone_deck_yours")}`
              : null,
            opponent.graveyard.some((c) => validTargets.includes(c.instanceId))
              && !myPlayer.graveyard.some((c) => validTargets.includes(c.instanceId))
              ? `— ${t("zone_graveyard_opponent")}`
              : null,
          ].filter(Boolean).join(" ")}
          onClose={clearSelection}
          selectableInstanceIds={validTargets}
          onSelectCard={(id) => {
            const action = selectTarget(id);
            if (action) broadcast(action);
          }}
        />
      )}
      {targetingMode === "divination" && divinationCards.length > 0 && !overlayPeeked && (
        <DivinationOverlay
          cards={divinationCards}
          // Creuser et la Traque partagent la fenêtre de la Divination : le
          // nom et la phrase de l'effet RÉEL remplacent son titre générique.
          // Seulement pour Creuser : Divination et Traque gardent leur
          // consigne (« choisissez la carte à placer sur le dessus… »).
          titre={deckPickerKeyword === "creuser" ? effetsDuChoix[0]?.nom || undefined : undefined}
          sousTitre={deckPickerKeyword === "creuser" ? effetsDuChoix[0]?.phrase ?? undefined : undefined}
          onChoose={(idx) => {
            const action = selectTarget(String(idx));
            if (action) broadcast(action);
          }}
          onCancel={clearSelection}
        />
      )}
      {/* « OU » : la question porte sur l'EFFET, pas sur une cible — d'où une
          modale plutôt qu'un surlignage du plateau. */}
      {targetingMode === "pending_trigger" && alternativeOptions.length > 0 && !overlayPeeked && (
        <ChoixOuOverlay
          options={alternativeOptions}
          onChoose={(capUid) => {
            const action = selectTarget(capUid);
            if (action) broadcast(action);
          }}
        />
      )}
      {/* Synergie : choix de la capacité surveillée, à l'arrivée en jeu. */}
      {targetingMode === "pending_trigger" && gameState.pendingTriggers?.[0]?.kw === "synergie" && !overlayPeeked && (
        <SynergieOverlay
          gameState={gameState}
          onChoose={(abilityId) => {
            const action = selectTarget(abilityId);
            if (action) broadcast(action);
          }}
        />
      )}
      {mutationEnCours && (() => {
        const carte = myPlayer.hand.find((c) => c.instanceId === mutationEnCours);
        if (!carte) return null;
        return (
          <MutationOverlay
            carte={carte}
            pool={gameState.mutationPool}
            onCancel={() => setMutationEnCours(null)}
            onConfirm={(action) => {
              setMutationEnCours(null);
              broadcast(dispatchAction(action));
            }}
          />
        );
      })()}
      {targetingMode === "selection" && selectionCards.length > 0 && !overlayPeeked && (
        <SelectionOverlay
          cards={selectionCards}
          // Sélection magique, Royale, Trésor, Épargne : chacune son nom.
          title={effetsDuChoix[0]?.nom || undefined}
          {...decouverteOverlay}
          onChoose={(cardId) => {
            const action = selectTarget(String(cardId));
            if (action) broadcast(action);
          }}
        />
      )}
      <EtapeCout onConfirmedAction={broadcast} />
      {/* Action history (EffectLog) hidden for now per design feedback —
          the entries are still being logged in the store, the overlay
          is just not rendered. Re-enable by removing the comment when
          we revisit the feature. */}
      {false && <EffectLog entries={effectLog} />}
      {/* Bande d'historique : dernières actions en vignettes, bord gauche.
          Masquée pendant un overlay plein écran (mulligan, sélection…) pour
          ne pas encombrer une modale — elle n'a rien à dire à ce moment-là. */}
      {!mulliganOverlayRequired && !isFinished && (
        <ActionHistoryStrip entries={actionHistory} compact={phone} />
      )}
      {/* Contre l'ordinateur : l'adversaire est nommé, sans ambiguïté avec un joueur. */}
      {solo && !solo.lecon && !mulliganOverlayRequired && !isFinished && (
        <div
          data-mention-ordinateur=""
          className="pointer-events-none fixed left-1/2 top-1 z-30 -translate-x-1/2 rounded-full border border-am-gold/40 bg-slate-950/75 px-3 py-0.5 text-[11px] font-semibold tracking-wide text-am-ink"
          style={{ top: `max(0.25rem, calc(${MARGE_HAUT_PLATEAU} + var(--am-flou-haut, 0px)))` }}
        >
          {t("solo_adversaire", { deck: solo.adversaire })}
        </div>
      )}
      {isFinished && finale === "finie" && !solo?.lecon && (
        <EcranDeFin victoire={isWinner} essenceDuJour={solo ? null : dailyWinEssence} solo={solo} parInactivite={gameState.finPar === "inactivite"} />
      )}
      {/* Dernier tour avant la défaite par inactivité du joueur actif. */}
      {!isFinished && gameState.phase === "playing" && gameState.regles?.forfaitInactivite
        && (gameState.players[gameState.currentPlayerIndex].toursInactifs ?? 0) >= TOURS_INACTIFS_FORFAIT - 1
        && gameState.tourAgi !== gameState.turnNumber && (
        <AlerteInactivite
          pourMoi={gameState.players[gameState.currentPlayerIndex].id === localPlayerId}
          debutDuTour={Math.max(gameState.turnStartedAt, boardRevealedAt)}
          duree={dureeDuTour(gameState)}
        />
      )}

      {/* BANDEAU D'EFFET — pour quel effet le joueur choisit, dans TOUS les
          modes de choix d'une pose : cible sur le plateau, cimetière, fenêtre
          de deck, Sélection, pouvoir de héros, capacité activée. Monté après
          les fenêtres, il passe devant elles ; elles descendent d'autant (cf.
          `--am-bandeau-choix`). Le ciblage lui-même ne change pas. */}
      {bandeauDEffet && (
        <BandeauJeu
          ton="arcane"
          sousLeChrono={!!choiceTimer}
          surtitre={bandeauDEffet.surtitre}
          detail={bandeauDEffet.detail}
          actions={cibleApresCout ? boutonsDEtapeDeCible : undefined}
        >
          {bandeauDEffet.texte}
        </BandeauJeu>
      )}

      {/* Équipement d'un objet : on désigne la créature qui le portera. */}
      {targetingMode === "equip" && objetAEquiper && (
        <BandeauJeu ton="arcane" surtitre={localizeName(objetAEquiper.card)}>
          {t("equip_step")}
        </BandeauJeu>
      )}

      {/* Déclaration d'attaque : désignations à faire AVANT le combat (pouvoir
          composé « au choix », mots-clés ciblés en mode attaque). Le bandeau
          dit QUEL effet on cible — sans lui, rien ne distinguait le clic du
          pouvoir de celui d'un Affaiblissement. */}
      {targetingMode === "attack_power" && attackPowerLabel && (
        <BandeauJeu ton="arcane">{t("attack_choice_target", { label: attackPowerLabel })}</BandeauJeu>
      )}

      {/* Choix en attente chez l'ADVERSAIRE : la partie est suspendue (verrou
          du store) le temps de sa fenêtre — sans ce bandeau, le plateau
          semblait simplement figé. */}
      {choiceOwnerId != null && !isChoiceMine && (
        <BandeauJeu ton="attente">{t("opponent_choosing")}</BandeauJeu>
      )}

      {/* Déclencheur interactif en attente (Remontée mort/retour, ou effet
          composé de fin de tour). Le message reflète l'effet réel. */}
      {targetingMode === "pending_trigger" && alternativeOptions.length === 0 && (
        // ChoiceTimerBadge occupe EXACTEMENT le même point d'ancrage (fixed,
        // haut, centré) et passe devant : le libellé de l'effet en attente se
        // retrouvait tronqué en son milieu. Le bandeau descend donc sous le
        // chrono quand celui-ci est affiché.
        <BandeauJeu ton="cible" sousLeChrono={!!choiceTimer}>
          {pendingTriggerPrompt ?? "Choisissez une cible"}
        </BandeauJeu>
      )}

      {/* Damage animation overlay */}
      <ImpactFxLayer />
      <EntreeUniqueOverlay />
      <AmesOverlay />
      <VersusOverlay />
      <BanniereDeTour actif={!mulliganOverlayRequired && !isFinished} />
      <PalierOverlay />
      <DangerOverlay actif={!mulliganOverlayRequired && !isFinished} />
      <CoupFatalOverlay onDebut={debuterFinale} onFin={finirFinale} />
      <DamageOverlay events={damageEvents} />
      <SpellCastOverlay event={spellCastEvent} onComplete={clearSpellCastEvent} />
      <PowerArrowOverlay event={powerArrowEvent} onComplete={clearPowerArrowEvent} />
      <FireBreathOverlay event={fireBreathEvent} onComplete={clearFireBreathEvent} />
      <CycleEternelOverlay event={cycleEternelEvent} onComplete={clearCycleEternelEvent} />
      {/* Compagnons — même mise en scène, habillage ambre : les cartes liées
          filent vers la pile de deck du contrôleur. */}
      <CycleEternelOverlay event={compagnonsEvent} onComplete={clearCompagnonsEvent} variant={compagnonsEvent?.variant ?? "compagnons"} />
      <CycleEternelOverlay event={enterrementEvent} onComplete={clearEnterrementEvent} variant={enterrementEvent?.variant === "destruction" ? "destruction" : "enterrement"} />
      <CycleEternelOverlay event={eclosionEvent} onComplete={clearEclosionEvent} variant="eclosion" />
      <ExileCostOverlay event={exileCostEvent} onComplete={clearExileCostEvent} />
      <TopdeckCostOverlay event={topdeckCostEvent} onComplete={clearTopdeckCostEvent} />
      <HeroPowerOverlay event={heroPowerCastEvent} onComplete={clearHeroPowerCastEvent} />
      <GraveyardAffectOverlay event={graveyardAffectEvent} onComplete={clearGraveyardAffectEvent} />
      <GraveyardBuffOverlay event={graveyardBuffEvent} onComplete={clearGraveyardBuffEvent} />
      <MaledictionOverlay event={maledictionEvent} onComplete={clearMaledictionEvent} />
      <DisciplineOverlay event={disciplineEvent} onComplete={clearDisciplineEvent} />
      <DiscardFromHandOverlay event={discardFromHandEvent} onComplete={clearDiscardFromHandEvent} />
      <TempeteOverlay event={tempeteEvent} onComplete={clearTempeteEvent} />
      <ManaReductionOverlay event={manaReductionEvent} onComplete={clearManaReductionEvent} />
      <DeckEffectOverlay event={deckEffectEvent} onComplete={clearDeckEffectEvent} />
      <EpargneGainOverlay event={epargneGainEvent} onComplete={clearEpargneGainEvent} />
      <EpargneGainOverlay kind="foi" event={foiGainEvent} onComplete={clearFoiGainEvent} />
      <EpargneGainOverlay kind="conquete" event={conqueteGainEvent} onComplete={clearConqueteGainEvent} />
      <EpargneGainOverlay kind="exploration" event={explorationGainEvent} onComplete={clearExplorationGainEvent} />
      <EpargneGainOverlay kind="invention" event={inventionGainEvent} onComplete={clearInventionGainEvent} />

      {/* Targeting arrow overlay */}
      <TargetingArrow
        targetingMode={targetingMode}
        sourceInstanceId={selectedAttackerInstanceId ?? selectedCardInstanceId ?? pendingTapSourceId ?? (targetingMode === "hero_power" ? "hero_power" : null)}
        hoveredTargetId={hoveredTargetId}
      />

      <SettingsModal
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onConcede={() => {
          if (!localPlayerId) return;
          const action = dispatchAction({ type: "concede", playerId: localPlayerId });
          if (action) broadcast(action);
          setSettingsOpen(false);
        }}
      />

      {heroDescriptionDef && (
        <HeroPowerDescriptionOverlay
          heroDef={heroDescriptionDef}
          activationsUsed={
            heroDescriptionDef === myHeroDef
              ? myPlayer.hero.heroPowerActivationsUsed
              : opponent.hero.heroPowerActivationsUsed
          }
          onClose={() => setHeroDescriptionDef(null)}
        />
      )}
    </div>
  );
}
