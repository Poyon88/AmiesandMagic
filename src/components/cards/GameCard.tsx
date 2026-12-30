"use client";

import { useEffect, useState, useRef } from "react";
import Image from "next/image";
import type { Card, CardSet, TokenTemplate } from "@/lib/game/types";
import { CostShield, EquipToken, StatShields, cardAriaLabel, statShieldsReserve, SHIELD_GEOMETRY } from "@/components/card/CardCounters";
import { getEquipCost } from "@/lib/game/items";
import { OBJET_TEINTE } from "@/lib/game/objet-theme";
import { RightSlots, additionalCostOf, awakenOf, rightSlotsAriaParts } from "@/components/card/CardTokens";
import { useCardText } from "@/components/game/CardTextProvider";
import { useVocab } from "@/i18n/useVocab";

// Module-level lazy cache so any GameCard mounted out of the in-game flow
// (deck builder, collection, auctions, landing showcase…) can still resolve
// token names in spell-keyword descriptions without prop drilling. The
// fetch happens at most once per session.
let _tokenRegistryCache: TokenTemplate[] | null = null;
let _tokenRegistryPromise: Promise<TokenTemplate[]> | null = null;
function loadTokenRegistry(): Promise<TokenTemplate[]> {
  if (_tokenRegistryCache) return Promise.resolve(_tokenRegistryCache);
  if (_tokenRegistryPromise) return _tokenRegistryPromise;
  _tokenRegistryPromise = fetch("/api/token-templates")
    .then((r) => (r.ok ? r.json() : []))
    .then((data: unknown) => {
      _tokenRegistryCache = Array.isArray(data) ? (data as TokenTemplate[]) : [];
      return _tokenRegistryCache;
    })
    .catch(() => {
      _tokenRegistryCache = [];
      return _tokenRegistryCache;
    });
  return _tokenRegistryPromise;
}

// Même pattern que tokens : cache module-level pour résoudre le nom du set
// depuis `card.set_id` sans prop drilling. Affiché en bas-droite du
// descriptif (overlay).
let _setRegistryCache: CardSet[] | null = null;
let _setRegistryPromise: Promise<CardSet[]> | null = null;
function loadSetRegistry(): Promise<CardSet[]> {
  if (_setRegistryCache) return Promise.resolve(_setRegistryCache);
  if (_setRegistryPromise) return _setRegistryPromise;
  _setRegistryPromise = fetch("/api/sets")
    .then((r) => (r.ok ? r.json() : []))
    .then((data: unknown) => {
      _setRegistryCache = Array.isArray(data) ? (data as CardSet[]) : [];
      return _setRegistryCache;
    })
    .catch(() => {
      _setRegistryCache = [];
      return _setRegistryCache;
    });
  return _setRegistryPromise;
}
import { KEYWORD_SYMBOLS as keywordSymbols, cleanEffectText, buildKeywordDisplayEntries, keywordModeColor, keywordBadgeValue, applyKeywordValueToLabel, valeursAffichees, TEXT_CONTRAST_HALO } from "@/lib/game/keyword-labels";
import { SPELL_KEYWORDS, SPELL_KEYWORD_SYMBOLS, getSpellKeywordBadgeValue } from "@/lib/game/spell-keywords";
import { isCreatureKwShadowedBySpell } from "@/lib/game/abilities";
import KeywordIcon from "@/components/shared/KeywordIcon";
import { titleFontScale } from "@/lib/game/card-title";
import { useKeywordIconStore } from "@/lib/store/keywordIconStore";
import { alternativeSuivieDunSlash, composedCapsOf, composedIcon, composedTriggerMode, composedValueText } from "@/lib/game/composed-display";
import { authorSlotCount, composedDisplayOrder, grantedKeywordDisplayOrder, keywordDisplayOrder, spellKeywordDisplayOrder } from "@/lib/game/composed-position";

import ComposedMarker from "@/components/cards/ComposedMarker";
import AllAlliesMarker from "@/components/cards/AllAlliesMarker";
import { LIMITED_PRINT_COUNTS, ALIGNMENTS, getEffectiveAlignment } from "@/lib/card-engine/constants";
import RarityFrame from "./RarityFrame";
import useLongPress, { LONG_PRESS_RESET_STYLE } from "@/hooks/useLongPress";
import useCoarsePointer from "@/hooks/useCoarsePointer";
import CompagnonsNames from "./CompagnonsNames";
import { designatedCardIds } from "@/lib/game/tuteur";
import TokenNames from "./TokenNames";
import { tokenCardsForKeyword, tokenCardsForComposed } from "@/lib/game/token-preview";
import { SOI_ARIA_FR, porteeLibelle, composedScope, composedSoi, kwInstanceScope, kwInstanceSoi, scopeAriaLabel, spellKwScope } from "@/lib/game/target-scope";
import { keywordIconFor } from "@/lib/game/keyword-labels";
import type { Tone } from "@/components/card/CardCounters";

/** Statut d'une carte EN PARTIE (poison, bouclier, Fureur…) : l'état d'un
 *  pouvoir, peint avec l'icône de ce pouvoir. */
export interface StatutEnJeu { kw: string; label: string; color: string }

/** Ce que la partie sait d'une carte et que la collection ignore. Passé par
 *  les surfaces de jeu (plateau, main, mulligan) pour que leur descriptif soit
 *  CELUI de la collection, enrichi de l'état courant. */
export interface CarteEnJeu {
  /** Caractéristiques COURANTES, peintes dans les écus (teinte bonus/blessure). */
  atk?: number; hp?: number; atkTone?: Tone; hpTone?: Tone;
  statuts?: StatutEnJeu[];
  /** X conféré en jeu à une capacité qui n'en portait pas sur la carte. */
  grantedKeywordX?: Record<string, number>;
  /** Y conféré en jeu (second membre des paires +X/+Y). */
  grantedKeywordY?: Record<string, number>;
  /** Place exigée d'un Positionnement conféré en jeu. */
  grantedKeywordPosition?: Record<string, import("@/lib/game/position").Position>;
  /** Capacités neutralisées : icône barrée. */
  neutralises?: Set<string>;
  espritCount?: number;
  /** Usurpation : cartes adverses jouées qui comptent pour cette carte. */
  usurpationCount?: number;
  /** Sort mémorisé par Apprentissage. */
  apprentissage?: Card | null;
}
import { formatRaces } from "@/lib/game/races";

interface GameCardProps {
  card: Card;
  onClick?: () => void;
  disabled?: boolean;
  /** Apparence grisée (opacity réduite) sans bloquer le clic — sert à signaler
   *  un état comme « max d'exemplaires atteint » tout en gardant la carte
   *  cliquable (pour retirer un exemplaire). */
  dimmed?: boolean;
  selected?: boolean;
  size?: "sm" | "md" | "lg";
  count?: number;
  /** Progression d'ÉVEIL à afficher dans l'écu à jauge (zone d'éveil). Absente
   *  ⇒ jauge vide (carte en main / au catalogue), `total` = coût d'éveil. */
  eveil?: { total: number; paid: number } | null;
  printNumber?: number;
  maxPrints?: number;
  disableHoverZoom?: boolean;
  /** Controlled override for the description overlay. When defined, internal
   *  right-click toggle is bypassed and the consumer drives visibility. */
  showDetails?: boolean;
  /** Override for right-click. Called with the React mouse event; the consumer
   *  is responsible for `preventDefault()`. When omitted, GameCard toggles its
   *  internal `showDetails` state (legacy behavior). */
  onContextMenu?: (e: React.MouseEvent) => void;
  /** Optional registry to resolve names/stats inside spell-keyword
   *  descriptions (e.g. "Invocation multiple" → "crée 2 tokens X 1/1"). */
  tokens?: TokenTemplate[];
  /** Floating-preview contexts (graveyard / deck overlays) render a "large"
   *  card with hover-zoom disabled — so the rarity frame would never appear.
   *  Setting this to true forces the frame on regardless of hover. The
   *  Commune / non-creature gates still apply. */
  forceRarityFrame?: boolean;
  /** Override for the displayed mana cost (badge + details footer). Used by
   *  zone-specific callers — hand renderers compute it themselves; graveyard
   *  overlays pass `getTokenManaCost(card)` so a token shows its re-cast
   *  cost instead of the on-board 0. Omit to show `card.mana_cost`. */
  effectiveManaCost?: number;
  /** Descriptif EN PARTIE : état courant (statuts, stats, X conférés) en plus,
   *  et sans les lignes de catalogue (set, date, alliance, tirage). */
  enJeu?: CarteEnJeu;
  /** Main en partie : l'écu d'Éveil devient le bouton « mettre en éveil »
   *  (le descriptif recouvre la carte de main, dont l'écu est alors caché). */
  onAwaken?: () => void;
  awakenTitle?: string;
}

export default function GameCard({
  card,
  onClick,
  disabled = false,
  dimmed = false,
  selected = false,
  size = "md",
  count,
  eveil,
  printNumber,
  maxPrints,
  disableHoverZoom = false,
  showDetails: showDetailsProp,
  onContextMenu: onContextMenuProp,
  tokens,
  forceRarityFrame = false,
  effectiveManaCost,
  enJeu,
  onAwaken,
  awakenTitle,
}: GameCardProps) {
  const displayedManaCost = effectiveManaCost ?? card.mana_cost;
  const { localizeName, localizeFlavor } = useCardText();
  const vocab = useVocab();
  // localizeName already localises token names (via CardTextProvider →
  // vocab.tokens.{token_id}), so no token-specific handling is needed here.
  const [hovered, setHovered] = useState(false);
  const [internalShowDetails, setInternalShowDetails] = useState(false);
  const showDetails = showDetailsProp ?? internalShowDetails;
  // Resolve the token registry: explicit prop wins, otherwise lazy-load on
  // mount (cached module-level so subsequent GameCards reuse the same data).
  const [autoTokens, setAutoTokens] = useState<TokenTemplate[] | null>(null);
  useEffect(() => {
    if (tokens || _tokenRegistryCache !== null) return;
    let alive = true;
    loadTokenRegistry().then((reg) => { if (alive) setAutoTokens(reg); });
    return () => { alive = false; };
  }, [tokens]);
  const effectiveTokens = tokens ?? _tokenRegistryCache ?? autoTokens ?? undefined;

  const longPress = useLongPress(() => {
    if (onContextMenuProp) {
      // Mirror the right-click branch: consumer drives visibility, but we
      // can't synthesise a React.MouseEvent — we just toggle internal state
      // so the description still shows. Consumers that fully override
      // onContextMenu can pass `showDetails` to force visibility.
      setInternalShowDetails((p) => !p);
    } else {
      setInternalShowDetails((p) => !p);
    }
    if (detailTimer.current) clearTimeout(detailTimer.current);
  });

  // Set registry — chargé uniquement si la carte porte un set_id (sinon on
  // affichera mois/année à la place dans le coin bas-droite du descriptif).
  const [autoSets, setAutoSets] = useState<CardSet[] | null>(null);
  useEffect(() => {
    if (!card.set_id || _setRegistryCache !== null) return;
    let alive = true;
    loadSetRegistry().then((reg) => { if (alive) setAutoSets(reg); });
    return () => { alive = false; };
  }, [card.set_id]);
  const effectiveSets = _setRegistryCache ?? autoSets ?? undefined;
  const cardSet = card.set_id && effectiveSets ? effectiveSets.find(s => s.id === card.set_id) ?? null : null;
  const detailTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const dims = {
    sm: { w: 180, h: 252 },
    md: { w: 260, h: 364 },
    lg: { w: 340, h: 476 },
  };
  const { w, h } = dims[size];
  const s = size === "sm" ? 0.7 : size === "md" ? 0.85 : 1;
  // Échelle des icônes de mots-clés de la barre du bas : +50% par rapport au
  // gabarit historique (33·s), pour une meilleure lisibilité. La normalisation
  // fine par icône (marges internes des PNG) se règle en plus dans l'admin.
  const CARD_ICON_MULT = 1.5;
  const icoS = s * CARD_ICON_MULT;
  // Agrandissement des CHIFFRES (coût de mana, attaque, PV) et du NOM sur la
  // face de carte, pour rester proportionnés aux icônes agrandies (ci-dessus).
  const CARD_STAT_MULT = 1.3;
  // Touch devices have no hover-zoom: enlarge the detail-overlay text only.
  // `so` is the overlay text scale (base `s` bumped on coarse pointers); the
  // always-visible card body keeps using `s` so its layout is unchanged.
  const so = s * (useCoarsePointer() ? 1.3 : 1);
  const isCreature = card.card_type === "creature";
  // OBJET : il porte une paire de chiffres (son bonus) et un coût d'équipement.
  // `cadreDroit` = le cadre RECTANGULAIRE, celui d'une unité : la pointe du
  // pentagone des sorts passe sous les écus du bas, et la main comme la forge
  // dessinent déjà l'objet ainsi. Tout ce qui tient à la SILHOUETTE lit
  // `cadreDroit` ; ce qui tient à la nature de la carte (couleurs de sort,
  // portée des dons) continue de lire `isCreature`.
  const isItem = card.card_type === "item";
  const cadreDroit = isCreature || isItem;
  const bonusAtk = card.attack ?? 0;
  const bonusPv = card.health ?? 0;

  // ILLUSTRATION : une nouvelle tentative en cas d'échec. Plus de la moitié
  // des illustrations sont des JPEG d'environ 900 Ko (et non les webp légers
  // que supposait le commentaire plus bas) : sur une page de 200 cartes, le
  // navigateur en abandonne parfois quelques-unes, et la carte restait vide.
  // Deux nouvelles tentatives espacées, puis le fond de repli.
  const [tentativeImage, setTentativeImage] = useState(0);
  const [imageEnEchec, setImageEnEchec] = useState(false);
  const surErreurImage = () => {
    if (tentativeImage >= 2) { setImageEnEchec(true); return; }
    window.setTimeout(() => setTentativeImage((n) => n + 1), 800 * (tentativeImage + 1));
  };
  // Nouvelle illustration (carte réutilisée par une liste) : on repart de zéro.
  useEffect(() => { setTentativeImage(0); setImageEnEchec(false); }, [card.image_url]);

  // `sizes` hint for the art slot (kept for the underlying <img> even though
  // the card art is served unoptimized — see the Image below). Values track the
  // rendered width with a little headroom for the 1.5× hover zoom.
  const artSizes = size === "sm" ? "270px" : size === "lg" ? "510px" : "390px";

  // Pentagonal frame for spell cards: top edge straight, sides converge to a
  // bottom point. The clip-path crops the rectangular bounding box to this
  // shape; downstream paddings (bar, overlay, corner badges) are bumped so
  // their content stays inside the polygon's full-width area.
  const spellClipPct = 92;
  const spellPointDepth = (1 - spellClipPct / 100) * h;
  const spellClipPath = `polygon(0 0, 100% 0, 100% ${spellClipPct}%, 50% 100%, 0 ${spellClipPct}%)`;

  const borderColor = selected ? "#c8a84e" : isCreature ? "#3d3d5c" : isItem ? OBJET_TEINTE : "#6c3483";
  const bgGradient = isCreature
    ? "linear-gradient(160deg, #1a1a2e, #0d0d1a)"
    : "linear-gradient(160deg, #1a0a2a, #0d0d1a)";
  const accentColor = isCreature ? "#74b9ff" : "#ce93d8";
  const iconOverrides = useKeywordIconStore((st) => st.overrides);

  // Hover-zoom is moved to the wrapper so the rarity frame (sibling of the
  // inner card) scales together with it. Without that, a 1.5× card would
  // grow past a frame that stayed at its original size.
  const isZoomed = !disabled && !disableHoverZoom && hovered;
  // Marges du survol détaillé, en cqw comme les écus qu'elles dégagent.
  const detailPadHaut = isItem
    ? SHIELD_GEOMETRY.cost.top + SHIELD_GEOMETRY.cost.size + SHIELD_GEOMETRY.equip.gap + SHIELD_GEOMETRY.equip.height + 1.5
    : SHIELD_GEOMETRY.cost.top + SHIELD_GEOMETRY.cost.size + 1.5;
  const detailPadBas = SHIELD_GEOMETRY.stat.bottom + SHIELD_GEOMETRY.stat.height + 1.5;
  // Écu d'Éveil : progression fournie (zone d'éveil) ou jauge vide (catalogue, main).
  const awakenAffiche = eveil ?? awakenOf(card, 0);

  return (
    <div
      style={{
        position: "relative",
        // Explicit width/height (instead of display:inline-block sizing
        // to content) — inline-block introduces a baseline-descent gap
        // that pushed the inner card down inside its container in
        // collection contexts (ExpertCardFrame). Block + explicit size
        // mirrors the original outer div's layout exactly.
        width: w,
        height: h,
        transform: isZoomed ? "scale(1.5)" : "none",
        transformOrigin: "center",
        transition: "transform 0.3s ease",
        zIndex: isZoomed ? 20 : 1,
      }}
    >
      {/* The wrapper sizes to the card's border-box (no border on the
          wrapper itself), so a 4px inset gives a 4px visible ring around
          the card. For concentric corners with the card's
          borderRadius:10*s, the frame's borderRadius must be
          inset + card_borderRadius = 4 + 10*s. */}
      <RarityFrame
        rarity={card.rarity}
        visible={cadreDroit && (isZoomed || forceRarityFrame)}
        inset={4}
        borderRadius={4 + 10 * s}
      />
    <div
      {...longPress.handlers}
      onClick={disabled ? undefined : () => {
        if (longPress.consume()) return;
        onClick?.();
      }}
      onMouseEnter={() => {
        setHovered(true);
        if (showDetailsProp === undefined) {
          detailTimer.current = setTimeout(() => setInternalShowDetails(true), 600);
        }
      }}
      onMouseLeave={() => {
        setHovered(false);
        if (showDetailsProp === undefined) setInternalShowDetails(false);
        if (detailTimer.current) clearTimeout(detailTimer.current);
      }}
      onContextMenu={(e) => {
        if (onContextMenuProp) {
          onContextMenuProp(e);
          return;
        }
        e.preventDefault();
        setInternalShowDetails(prev => !prev);
        if (detailTimer.current) clearTimeout(detailTimer.current);
      }}
      aria-label={cardAriaLabel(localizeName(card), displayedManaCost, cadreDroit ? { atk: bonusAtk, hp: bonusPv } : null, rightSlotsAriaParts(card, awakenAffiche), isItem ? { equip: getEquipCost(card) } : null)}
      style={{
        ...LONG_PRESS_RESET_STYLE,
        width: w, height: h,
        borderRadius: cadreDroit ? 10 * s : 0,
        position: "relative",
        // Conteneur de taille : les écus héraldiques (CardCounters) sont
        // dimensionnés en cqw, 1cqw = 1 % de la largeur de la carte.
        containerType: "inline-size",
        background: bgGradient,
        border: cadreDroit ? `2px solid ${borderColor}` : "none",
        clipPath: cadreDroit ? undefined : spellClipPath,
        // box-shadow is clipped by clip-path, so spells use drop-shadow
        // (which follows the polygon outline) for the selected glow.
        boxShadow: cadreDroit && selected ? "0 0 12px #c8a84e44" : "none",
        filter: !cadreDroit && selected ? "drop-shadow(0 0 10px rgba(200,168,78,0.7))" : undefined,
        overflow: "hidden",
        cursor: disabled ? "not-allowed" : "pointer",
        opacity: disabled || dimmed ? 0.5 : 1,
        transition: "border-color 0.3s ease, box-shadow 0.3s ease, opacity 0.3s ease, filter 0.3s ease",
      }}
    >
      {/* ── Full-bleed art ── */}
      <div style={{ position: "absolute", inset: 0 }}>
        {card.image_url && !imageEnEchec ? (
          <Image
            // La clé force un vrai nouveau chargement à chaque tentative.
            key={tentativeImage}
            src={tentativeImage === 0 ? card.image_url : `${card.image_url}${card.image_url.includes("?") ? "&" : "?"}r=${tentativeImage}`}
            // Texte alternatif VIDE : une image en échec affichait le nom de la
            // carte en clair par-dessus le titre. Le nom est déjà porté par le
            // titre et par l'aria-label de la carte.
            alt=""
            onError={surErreurImage}
            fill
            className="object-cover"
            sizes={artSizes}
            // Served directly from the Supabase CDN (no Next image optimizer).
            // Card art sources are already small webp (≤800px, ~60-150KB, the
            // forge compresses on upload), so the optimizer added little value
            // while its dev-time serial transform queue left many grid cards
            // blank when 10+ images requested optimization at once. Bypassing it
            // loads all thumbnails in parallel from the CDN — reliable in dev
            // and prod alike. (quality is ignored when unoptimized.)
            unoptimized
          />
        ) : (
          <div style={{
            width: "100%", height: "100%",
            background: isCreature ? "linear-gradient(135deg, #1a1a2e, #2a2a4599, #1a1a2e)" : "linear-gradient(135deg, #1a0a2a, #6c348333, #1a0a2a)",
            display: "flex", alignItems: "center", justifyContent: "center",
          }}>
            <span style={{
              fontSize: 48 * s, opacity: 0.5,
              filter: `drop-shadow(0 0 12px ${accentColor})`,
            }}>{isCreature ? "⚔️" : "✨"}</span>
          </div>
        )}
      </div>


      {/* ── Coût : écu héraldique en haut à GAUCHE ; les coûts additionnels
             (vie, défausse, sacrifice, exil, repli, éveil) restent en pastilles,
             en JETONS à droite (Éveil d'abord, coût additionnel ensuite), et le
             badge « ×N » de la collection descend d'un cran par jeton. ── */}
      {/* Écus et jetons dans une couche AU-DESSUS du survol détaillé (z 3) :
          coût, coûts additionnels et caractéristiques restent à leur place
          habituelle quand le texte de la carte s'affiche. La couche laisse
          passer les clics ; les jetons réactivent les leurs pour leurs bulles. */}
      <div style={{ position: "absolute", inset: 0, zIndex: 4, pointerEvents: "none" }}>
      <CostShield
        value={displayedManaCost}
        discounted={effectiveManaCost != null && effectiveManaCost < card.mana_cost}
        title={`Coût en mana : ${displayedManaCost}`}
      />
      <RightSlots
        awaken={awakenAffiche}
        cost={additionalCostOf(card, card.name)}
        onAwaken={onAwaken}
        awakenTitle={awakenTitle}
        after={count !== undefined ? (
          <div style={{
            width: "12cqw", height: "12cqw", borderRadius: "50%",
            background: "#c8a84e", color: "#0d0d1a",
            display: "flex", alignItems: "center", justifyContent: "center",
            fontSize: "5.6cqw", fontWeight: 700, lineHeight: 1,
            boxShadow: "0 0.4cqw 0.8cqw rgba(0,0,0,.4)",
          }}>x{count}</div>
        ) : undefined}
      />
      {/* ── ATK / PV : écus héraldiques en bas à droite (créatures seulement).
             Carte « catalogue » : valeurs de la définition, ton neutre. ── */}
      {cadreDroit && <StatShields atk={enJeu?.atk ?? bonusAtk} hp={enJeu?.hp ?? bonusPv} atkTone={enJeu?.atkTone} hpTone={enJeu?.hpTone} bonus={isItem} />}
      {/* ── ÉQUIPEMENT (objets) : sous l'écu de mana — les deux se paient en
             mana. Affiché à 0 aussi : « gratuit » est une information. ── */}
      {isItem && <EquipToken value={getEquipCost(card)} sousLeCout={displayedManaCost > 0} />}
      </div>

      {/* ── Card name — top bar (ocre, 2 lignes, ombre). Padding horizontal
             pour dégager les badges de coût (haut-gauche) et count (haut-droit). ── */}
      <div style={{
        position: "absolute", top: 0, left: 0, right: 0, zIndex: 2,
        // Retrait latéral = largeur de l'écu de coût (17.4cqw) + sa marge
        // (2.6cqw) + 1cqw d'air, des deux côtés pour garder le titre centré.
        padding: `${4 * s}px 21cqw ${8 * s}px`,
        background: "linear-gradient(180deg, #0d0d1add 0%, #0d0d1a88 45%, transparent 78%)",
      }}>
        {/* La boîte tronquée ne porte AUCUN padding : `overflow: hidden` découpe
            au bord de la BOÎTE, pas du contenu, si bien qu'un padding bas
            laissait passer le haut de la troisième ligne sous le « … ». */}
        <div style={{
          fontSize: 13 * so * CARD_STAT_MULT * titleFontScale(localizeName(card)),
          color: "#d8b25a", fontWeight: 700, textAlign: "center",
          overflow: "hidden", textOverflow: "ellipsis", lineHeight: 1.15,
          display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: 2,
          fontFamily: "'Cinzel', serif",
          textShadow: "0 1px 2px #000, 0 0 3px #000, 0 0 5px #000",
        }}>{localizeName(card)}</div>
      </div>

      {/* ── Bottom bar: keywords + stats ── */}
      <div style={{
        position: "absolute", bottom: 0, left: 0, right: 0, zIndex: 2,
        // À droite : la place des écus ATK / PV (en absolu, bas droite) pour
        // que les icônes s'arrêtent avant, au lieu de passer dessous.
        padding: `${6 * s}px ${cadreDroit ? `${statShieldsReserve(bonusAtk, bonusPv, isItem)}cqw` : `${8 * s}px`} ${cadreDroit ? 6 * s : spellPointDepth + 4}px ${8 * s}px`,
        background: "linear-gradient(0deg, #0d0d1add 0%, #0d0d1a88 40%, transparent 65%)",
        display: "flex", flexDirection: "column", gap: 4 * s,
      }}>
        {/* Keywords + Stats — single row */}
        <div style={{ display: "flex", alignItems: "center", gap: 4 * s, flexWrap: "wrap" }}>
          {/* Keyword symbols */}
          {(card.keywords.length > 0 || (card.keyword_instances?.length ?? 0) > 0) && (() => {
            // Skip the creature side of a polymorphic ability when the same
            // card also carries the spell side — avoids duplicated rows on
            // legacy cards authored before the registry merge.
            const entries = buildKeywordDisplayEntries(card)
              .filter((e) => !isCreatureKwShadowedBySpell(e.kw, card.spell_keywords, card.keyword_instances));
            return entries.map((entry, idx) => {
              const { kw, x, mode, instance } = entry;
              const label = vocab.keywordLabel(kw);
              const baseTitle = applyKeywordValueToLabel(kw, label, x, instance);
              // Pas d'annotation de déclencheur (« · fin du tour »…) : la couleur de
              // l'icône la transmet désormais.
              // On a spell, these keywords are CONFERRED to creature(s). La portée
              // « tous les alliés » ne repeint plus la pastille en vert (le pavé
              // masquait l'icône) : l'icône reste classique et un marqueur ✦ vert
              // dans le coin porte le signal, comme pour les effets composés.
              const grantScope = !isCreature
                ? (card.keyword_instances?.find((k) => k.id === kw)?.grantScope ?? "target")
                : null;
              // « A » : don à tous les alliés, ou capacité ciblée réglée sur
              // « toutes les créatures » (cf. target-scope.ts).
              const portee = kwInstanceScope(instance ?? card.keyword_instances?.find((k) => k.id === kw));
              const isAllAllies = portee != null;
              const grantSuffix = grantScope === "all_allies" ? " · conférée à tous les alliés"
                : grantScope === "target" ? " · conférée à la cible"
                : portee ? ` · ${porteeLibelle(portee, kw)}` : "";
              const displayTitle = baseTitle + grantSuffix;
              const hasImg = !!iconOverrides[keywordIconFor(kw, entry.instance).keyword];
              const modeColor = keywordModeColor(mode);
              return (
              <div key={`${kw}-${entry.instanceIdx ?? `legacy-${idx}`}`} title={displayTitle} style={{ order: (card.card_type === "creature" ? keywordDisplayOrder(card, kw) : grantedKeywordDisplayOrder(card, kw)),
                minWidth: 40 * icoS, height: 40 * icoS, borderRadius: 4 * s,
                padding: x != null ? `0 ${4 * s}px` : 0,
                background: hasImg ? "transparent" : `${accentColor}33`,
                border: hasImg ? "none" : `1px solid ${accentColor}66`,
                display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 2 * s,
                fontSize: 10 * s, overflow: "visible",
              }}>
                <span style={{ position: "relative", display: "inline-flex", lineHeight: 0 }}>
                  <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 33 * icoS, height: 33 * icoS, flexShrink: 0 }}>
                    <KeywordIcon {...keywordIconFor(kw, entry.instance)} size={33 * icoS} fill mode={mode} singulier={entry.singulier} />
                  </span>
                  {portee && <AllAlliesMarker size={13 * icoS} color={modeColor} label={scopeAriaLabel(portee, kw)} />}
                  {kwInstanceSoi(instance ?? card.keyword_instances?.find((k) => k.id === kw)) && <AllAlliesMarker letter="S" size={13 * icoS} color={modeColor} label={SOI_ARIA_FR} />}
                </span>
                {keywordBadgeValue(kw, x, instance) != null && <span style={{ fontSize: 15 * s, fontWeight: 900, color: modeColor ?? "#fff", fontFamily: "'Cinzel',serif", textShadow: `0 0 3px ${modeColor ?? accentColor}, ${TEXT_CONTRAST_HALO}`, marginLeft: 1 * s }}>{keywordBadgeValue(kw, x, instance)}</span>}
              </div>
              );
            });
          })()}

          {/* Spell keyword symbols */}
          {card.spell_keywords && card.spell_keywords.length > 0 && card.spell_keywords.map((spellKw, i) => {
              const def = SPELL_KEYWORDS[spellKw.id];
              // Skip stale ids that no longer exist in the registry — silently
              // dropping a single icon is better than crashing the whole card.
              if (!def) return null;
              const porteeSk = spellKwScope(spellKw);
              const displayTitle = vocab.spellKeywordLabel(spellKw) + (porteeSk ? ` · ${porteeLibelle(porteeSk, spellKw.id)}` : "");
              // Format centralisé (signe ±X/±Y d'après le libellé, paire
              // neutre amount+health de Déchainement, repli legacy Invocation).
              const valueText = getSpellKeywordBadgeValue(spellKw);
              const hasValue = valueText != null;
              const spellKey = `spell_${spellKw.id}`;
              const hasImg = !!iconOverrides[spellKey];
              return (
              <div key={`sk_${i}`} title={displayTitle} style={{ order: spellKeywordDisplayOrder(i),
                minWidth: 40 * icoS, height: 40 * icoS, borderRadius: 4 * s,
                padding: hasValue ? `0 ${4 * s}px` : 0,
                background: hasImg ? "transparent" : `${accentColor}33`,
                border: hasImg ? "none" : `1px solid ${accentColor}66`,
                display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 2 * s,
                fontSize: 10 * s, overflow: "visible",
              }}>
                <span style={{ position: "relative", display: "inline-flex", alignItems: "center", justifyContent: "center", width: 33 * icoS, height: 33 * icoS, flexShrink: 0 }}>
                  <KeywordIcon symbol={SPELL_KEYWORD_SYMBOLS[spellKw.id] || "✦"} size={33 * icoS} keyword={spellKey} fill mode={spellKw.delay ? "delay" : "spell"} singulier={spellKw.singulier} />
                  {porteeSk && <AllAlliesMarker size={13 * icoS} color={keywordModeColor(spellKw.delay ? "delay" : "spell")} label={scopeAriaLabel(porteeSk, spellKw.id)} />}
                </span>
                {valueText && <span style={{
                  fontSize: 15 * s, fontWeight: 900, color: keywordModeColor(spellKw.delay ? "delay" : "spell") ?? "#fff",
                  fontFamily: "'Cinzel',serif", textShadow: `0 0 3px ${accentColor}, ${TEXT_CONTRAST_HALO}`,
                  marginLeft: 1 * s,
                }}>{valueText}</span>}
              </div>
              );
          })}

          {/* Effets composés (icônes sans cadre, teintées selon le déclencheur).
              Même gabarit que les keywords classiques (boîte 40·s, image fill). */}
          {composedCapsOf(card.capabilities).map((cap, i) => {
            const ic = composedIcon(cap);
            const cmode = composedTriggerMode(cap);
            const hasImg = !!iconOverrides[ic.keyword];
            const val = composedValueText(cap);
            const tint = keywordModeColor(composedTriggerMode(cap)) ?? accentColor;
            return (
              <div key={`cx-${i}`} title={vocab.composedDesc(cap, effectiveTokens)} style={{ order: composedDisplayOrder(cap, authorSlotCount(card)), minWidth: 40 * icoS, height: 40 * icoS, padding: val ? `0 ${4 * s}px` : 0, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 2 * s }}>
                <span style={{ position: "relative", display: "inline-flex", lineHeight: 0 }}>
                  <span style={{ display: "inline-flex", lineHeight: 0 }}>
                  {/* Boîte image alignée sur celle des mots-clés normaux
                      (33·icoS). La pastille englobante fait bien 40·icoS des
                      deux côtés, mais l'image des composés y occupait 40
                      contre 33 — soit ~21 % de plus à l'écran. */}
                  {hasImg ? (
                    <div style={{ width: 33 * icoS, height: 33 * icoS, flexShrink: 0 }}><KeywordIcon symbol={ic.symbol} size={33 * icoS} keyword={ic.keyword} fill mode={cmode} singulier={cap.singulier} /></div>
                  ) : (
                    <KeywordIcon symbol={ic.symbol} size={22 * icoS} keyword={ic.keyword} mode={cmode} singulier={cap.singulier} />
                  )}
                  </span>
                  <ComposedMarker cap={cap} mode={cmode} size={11 * icoS} />
                  {composedScope(cap) && <AllAlliesMarker size={13 * icoS} color={keywordModeColor(cmode)} label={scopeAriaLabel(composedScope(cap)!)} />}
                  {composedSoi(cap) && <AllAlliesMarker letter="S" size={13 * icoS} color={keywordModeColor(cmode)} label={SOI_ARIA_FR} />}
                </span>
                {val && <span style={{ fontSize: 15 * s, fontWeight: 900, color: keywordModeColor(composedTriggerMode(cap)) ?? "#fff", fontFamily: "'Cinzel',serif", textShadow: `0 0 3px ${tint}, ${TEXT_CONTRAST_HALO}`, marginLeft: 1 * s }}>{val}</span>}
                {/* « / » du groupe OU : les branches s'excluent, la rangée doit le montrer. */}
                {alternativeSuivieDunSlash(card.capabilities, cap) && <span style={{ fontSize: 24 * s, color: keywordModeColor(composedTriggerMode(cap)) ?? "#fff", fontWeight: 900, lineHeight: 1, textShadow: `0 0 3px ${tint}, ${TEXT_CONTRAST_HALO}`, margin: `0 ${3 * s}px`, fontFamily: "'Cinzel',serif" }}>/</span>}
              </div>
            );
          })}

          {/* Les stats ne vivent plus dans la barre : écus héraldiques en
              absolu (StatShields, ci-dessous), la barre leur réserve la place. */}
        </div>

        {/* Print number */}
        {(() => {
          if (enJeu) return null;
          const mp = maxPrints || (!card.set_id && card.card_year && card.rarity ? LIMITED_PRINT_COUNTS[card.rarity] : undefined);
          // Tirage à UN exemplaire (rareté Unique) : « 1/1 » ou « /1 » n'apprend
          // rien — la carte est unique par définition. Le numéro est MASQUÉ mais
          // garde sa place : retiré, il faisait descendre la rangée d'icônes
          // sous le niveau des caractéristiques, contrairement aux autres
          // éditions limitées.
          return mp ? (
            <span aria-hidden={mp === 1 || undefined} style={{
              fontSize: 9 * s, color: "#ffffff", fontWeight: 600, fontFamily: "'Cinzel',serif",
              letterSpacing: 0.5,
              textShadow: "0 1px 3px rgba(0,0,0,0.8)",
              visibility: mp === 1 ? "hidden" : undefined,
            }}>{printNumber ? `${printNumber}/${mp}` : `/${mp}`}</span>
          ) : null;
        })()}
      </div>

      {/* ── Hover overlay: effect text ── */}
      <div className="no-scrollbar" data-verso-defilant="" style={{
        position: "absolute", inset: 0, zIndex: 3,
        background: "#060612b3",
        backdropFilter: "blur(2px)",
        WebkitBackdropFilter: "blur(2px)",
        opacity: showDetails ? 1 : 0,
        transition: "opacity 0.25s ease",
        pointerEvents: showDetails ? "auto" : "none",
        // « safe center » : centré quand le texte tient, collé en haut (puis
        // défilant) quand il déborde — un simple « center » repoussait le
        // titre sous l'écu de coût et le bas sous les écus ATK / PV.
        display: "flex", flexDirection: "column", justifyContent: "safe center",
        // Haut et bas dégagés pour les écus restés visibles par-dessus :
        // coût (+ jeton d'équipement d'un objet) en haut, ATK / PV en bas.
        padding: `${detailPadHaut}cqw ${14 * s}px ${cadreDroit ? `${detailPadBas}cqw` : `${16 * s + 2 * spellPointDepth}px`}`,
        gap: 8 * s,
        overflowY: "auto",
      }}>
        {/* Name */}
        <div style={{
          fontSize: 18 * so, color: accentColor, fontWeight: 700,
          textAlign: "center", fontFamily: "'Cinzel', serif",
          borderBottom: `1px solid ${accentColor}55`, paddingBottom: 7 * s,
        }}>{localizeName(card)}</div>

        {/* Race */}
        {card.race && (
          <div style={{ display: "flex", justifyContent: "center", fontSize: 13 * so, color: "#ddd", fontFamily: "'Crimson Text',serif" }}>
            <span>{formatRaces(card, vocab.raceName)}</span>
          </div>
        )}

        {/* Appartenance : Alliance · Faction · Clan, dans cet ordre. Le clan est
            narratif (aucune règle) ; il n'existe que sur les unités. Ligne
            propre à la carte détaillée : les petites cartes ne la montrent pas. */}
        {(card.alliance || card.faction || card.clan) && (
          <div data-appartenance style={{ display: "flex", justifyContent: "center", flexWrap: "wrap", columnGap: 6 * s, rowGap: 2 * s, fontSize: 13 * so, color: "#ddd", fontFamily: "'Crimson Text',serif", textAlign: "center" }}>
            {card.alliance && <span style={{ color: accentColor, fontWeight: 600 }}>{vocab.allianceName(card.alliance)}</span>}
            {card.alliance && card.faction && <span style={{ color: "#888" }}>·</span>}
            {card.faction && <span style={{ fontStyle: "italic" }}>{vocab.factionName(card.faction)}</span>}
            {card.clan && (card.alliance || card.faction) && <span style={{ color: "#888" }}>·</span>}
            {card.clan && <span title={vocab.clanPresentation(card.clan)}>{vocab.clanName(card.clan)}</span>}
          </div>
        )}

        {/* STATUTS (en partie) : ce qui affecte la carte en ce moment. */}
        {enJeu?.statuts && enJeu.statuts.length > 0 && (
          <div style={{
            display: "flex", flexDirection: "column", gap: 3 * s,
            padding: `${5 * s}px ${8 * s}px`,
            background: "#0d0d1acc", borderRadius: 5 * s, border: "1px solid #ffffff1f",
          }}>
            {enJeu.statuts.map((st) => (
              <div key={st.label} style={{ display: "flex", alignItems: "center", gap: 6 * s, fontSize: 12.5 * so, color: st.color, fontFamily: "'Crimson Text',serif", fontWeight: 600 }}>
                <span style={{ flexShrink: 0, display: "inline-flex", lineHeight: 0 }}>
                  <KeywordIcon symbol={keywordSymbols[st.kw as keyof typeof keywordSymbols]} keyword={st.kw} size={15 * s} />
                </span>
                <span>{st.label}</span>
              </div>
            ))}
          </div>
        )}

        {/* ORDRE D'AUTEUR : les trois listes (mots-clés, mécaniques de sort,
            effets composés) partagent un seul conteneur en colonne ; chaque ligne
            porte un `order` (composed-position.ts), ce qui intercale les composés
            à leur place sans réécrire les boucles. */}
        {(card.keywords.length > 0 || (card.keyword_instances?.length ?? 0) > 0 || (card.spell_keywords?.length ?? 0) > 0 || composedCapsOf(card.capabilities).length > 0) && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 * s }}>
        {/* Capacités detail */}
        {(card.keywords.length > 0 || (card.keyword_instances?.length ?? 0) > 0) && (() => {
          const entries = buildKeywordDisplayEntries(card)
            .filter((e) => !isCreatureKwShadowedBySpell(e.kw, card.spell_keywords, card.keyword_instances));
          if (entries.length === 0) return null;
          return (
          <div style={{ display: "contents" }}>
            {entries.map((entry, idx) => {
              const { kw, mode } = entry;
              const { x, instance } = valeursAffichees(kw, entry.x, entry.instance, enJeu?.grantedKeywordX, enJeu?.grantedKeywordY, enJeu?.grantedKeywordPosition);
              const ctx = { card, instance, x, tokens: effectiveTokens, espritCount: enJeu?.espritCount };
              const label = vocab.keywordLabelFor(kw, ctx);
              // Plus d'annotation de déclencheur (« · fin du tour »…) dans le label :
              // la couleur de l'icône/du texte la transmet, le descriptif est allégé.
              const displayLabel = applyKeywordValueToLabel(kw, label, x, instance);
              const desc = vocab.keywordDesc(kw, ctx);
              // Portée d'un mot-clé conféré par un sort : note « · à tous les alliés » / « · à la créature ciblée ».
              const grantScope = !isCreature ? (instance?.grantScope ?? "target") : null;
              const scopeNote = vocab.keywordScopeNote(grantScope);
              const modeColor = keywordModeColor(mode);
              // Nom = couleur de l'icône : teinte de mode si présente, sinon BLANC
              // (l'icône d'un effet persistant/passif est une silhouette blanche).
              // La portée « tous les alliés » est portée par le « A » de l'icône ;
              // le nom garde la couleur de l'icône, comme toute autre capacité.
              const labelColor = modeColor ?? "#fff";
              return (
              <div key={`${kw}-${entry.instanceIdx ?? `legacy-${idx}`}`} style={{ order: (card.card_type === "creature" ? keywordDisplayOrder(card, kw) : grantedKeywordDisplayOrder(card, kw)), display: "flex", alignItems: "flex-start", gap: 7 * s }}>
                <span style={{ flexShrink: 0, display: "inline-flex", lineHeight: 0 }}><KeywordIcon {...keywordIconFor(kw, entry.instance, enJeu?.neutralises)} size={18 * s} mode={mode} singulier={entry.singulier} /></span>
                <div>
                  <div style={{ fontSize: 14 * so, color: labelColor, fontWeight: 700 }}>{displayLabel}{(() => { const d = vocab.keywordTrigger(kw, instance); return d ? <span style={{ color: d.color }}> ({d.label})</span> : null; })()}</div>
                  {scopeNote && <div style={{ fontSize: 11.5 * so, color: "#9fb0c0", fontStyle: "italic", fontFamily: "'Crimson Text',serif" }}>{scopeNote}</div>}
                  {desc && <div style={{ fontSize: 12 * so, color: "#ddd", lineHeight: 1.4, fontFamily: "'Crimson Text',serif" }}>{desc}</div>}
                  {/* Compagnons : les cartes liées, nommées, avec leur verso au survol. */}
                  {(kw === "compagnons" || kw === "tuteur" || kw === "transformation") && <CompagnonsNames ids={instance?.linkedCardIds} scale={s} icon={kw === "tuteur" ? "🎓" : kw === "transformation" ? "🦋" : undefined} />}
                  {/* Tokens créés : leur nom seul dans la phrase, leur VERSO au survol. */}
                  <TokenNames cards={tokenCardsForKeyword(kw, card, effectiveTokens, x)} scale={s} />
                  {/* Apprentissage : le sort MÉMORISÉ (en partie seulement). */}
                  {kw === "apprentissage" && enJeu?.apprentissage && <CompagnonsNames cards={[enJeu.apprentissage]} scale={s} icon="📖" />}
                  {/* Usurpation : le gain du moment (en partie seulement). */}
                  {kw === "usurpation" && (enJeu?.usurpationCount ?? 0) > 0 && <div style={{ fontSize: 11.5 * so, color: "#e8c56a", fontStyle: "italic", fontFamily: "'Crimson Text',serif" }}>{vocab.usurpationNote(enJeu!.usurpationCount!, x ?? 0, instance?.y ?? 0)}</div>}
                </div>
              </div>
              );
            })}
          </div>
          );
        })()}

        {/* Spell keyword details */}
        {card.spell_keywords && card.spell_keywords.length > 0 && (
          <div style={{ display: "contents" }}>
            {card.spell_keywords.map((spellKw, i) => {
              const label = vocab.spellKeywordLabel(spellKw);
              const desc = vocab.spellKeywordDesc(spellKw, card, effectiveTokens);
              return (
              <div key={`sk_${i}`} style={{ order: spellKeywordDisplayOrder(i), display: "flex", alignItems: "flex-start", gap: 7 * s }}>
                <span style={{ flexShrink: 0 }}><KeywordIcon symbol={SPELL_KEYWORD_SYMBOLS[spellKw.id] || "✦"} size={18 * s} keyword={`spell_${spellKw.id}`} mode={spellKw.delay ? "delay" : "spell"} singulier={spellKw.singulier} /></span>
                <div>
                  <div style={{ fontSize: 14 * so, color: keywordModeColor(spellKw.delay ? "delay" : "spell") ?? accentColor, fontWeight: 700 }}>{label}</div>
                  <div style={{ fontSize: 12 * so, color: "#ddd", lineHeight: 1.4, fontFamily: "'Crimson Text',serif" }}>{desc}</div>
                  {spellKw.id === "usurpation" && (enJeu?.usurpationCount ?? 0) > 0 && <div style={{ fontSize: 11.5 * so, color: "#e8c56a", fontStyle: "italic", fontFamily: "'Crimson Text',serif" }}>{vocab.usurpationNote(enJeu!.usurpationCount!, spellKw.attack ?? 0, spellKw.health ?? 0)}</div>}
                  {/* Compagnons (sort) : les cartes liées vivent sur l'instance de mot-clé. */}
                  {(spellKw.id === "compagnons" || spellKw.id === "tuteur") && <CompagnonsNames ids={spellKw.linkedCardIds} scale={s} icon={spellKw.id === "tuteur" ? "🎓" : undefined} />}
                  <TokenNames cards={tokenCardsForKeyword(spellKw.id, card, effectiveTokens)} scale={s} />
                </div>
              </div>
              );
            })}
          </div>
        )}

        {/* Effets composés — détail (icône + texte généré) */}
        {composedCapsOf(card.capabilities).length > 0 && (
          <div style={{ display: "contents" }}>
            {composedCapsOf(card.capabilities).map((cap, i) => {
              const ic = composedIcon(cap);
              const cmode = composedTriggerMode(cap);
              const nm = vocab.composedName(cap);
              return (
                <div key={`cxd-${i}`} style={{ order: composedDisplayOrder(cap, authorSlotCount(card)), display: "flex", alignItems: "flex-start", gap: 7 * s }}>
                  <span style={{ position: "relative", flexShrink: 0, display: "inline-flex", lineHeight: 0 }}><span style={{ display: "inline-flex", lineHeight: 0 }}><KeywordIcon symbol={ic.symbol} size={18 * s} keyword={ic.keyword} mode={cmode} singulier={cap.singulier} /></span><ComposedMarker cap={cap} mode={cmode} size={9 * s} /></span>
                  <div>
                    {nm && <div style={{ fontSize: 14 * so, color: keywordModeColor(cmode) ?? "#fff", fontWeight: 700 }}>{nm}{(() => { const d = vocab.composedBadge(cap); return d ? <span style={{ color: d.color }}> ({d.label})</span> : null; })()}</div>}
                    <div style={{ fontSize: 12 * so, color: "#ddd", lineHeight: 1.4, fontFamily: "'Crimson Text',serif" }}>{vocab.composedDesc(cap, effectiveTokens)}</div>
                    {cap.composed?.content === "usurpation" && (enJeu?.usurpationCount ?? 0) > 0 && <div style={{ fontSize: 11.5 * so, color: "#e8c56a", fontStyle: "italic", fontFamily: "'Crimson Text',serif" }}>{vocab.usurpationNote(enJeu!.usurpationCount!, cap.composed.magnitude?.x ?? 0, cap.composed.magnitude?.y ?? 0)}</div>}
                    <TokenNames cards={tokenCardsForComposed(cap.composed, effectiveTokens)} scale={s} />
                    {/* Invocation DÉSIGNÉE : la carte nommée, verso au survol. */}
                    {designatedCardIds(cap.composed).length > 0 && <CompagnonsNames ids={designatedCardIds(cap.composed)} icon={cap.composed?.content === "tuteur" ? "🎓" : cap.composed?.content === "transformation" ? "🦋" : "📣"} scale={s} />}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        </div>
        )}

        {/* Effect text */}
        {cleanEffectText(card.effect_text, card.spell_keywords) && (
        <div style={{
          padding: `${8 * s}px ${10 * s}px`,
          background: `${accentColor}18`, borderRadius: 5 * s,
          border: `1px solid ${accentColor}44`,
        }}>
          <p style={{
            margin: 0, fontSize: 13 * so, color: "#eee",
            lineHeight: 1.5, fontFamily: "'Crimson Text', serif",
          }}>{cleanEffectText(card.effect_text, card.spell_keywords)}</p>
        </div>
        )}

        {/* Flavor text */}
        {localizeFlavor(card) && (
          <p style={{
            margin: 0, fontSize: 12 * so, color: `${accentColor}dd`,
            fontStyle: "italic", lineHeight: 1.4, fontFamily: "'Crimson Text', serif",
            textAlign: "center",
          }}>&ldquo;{localizeFlavor(card)}&rdquo;</p>
        )}

        {/* Stats recap */}
        <div style={{
          display: "flex", justifyContent: "center", gap: 8 * s, flexWrap: "wrap",
          fontSize: 13 * so, color: "#ccc",
          borderTop: `1px solid ${accentColor}33`, paddingTop: 7 * s,
          // Dernière ligne : elle peut finir à hauteur des écus ATK / PV, restés
          // visibles par-dessus — on lui retire leur largeur à droite.
          ...(cadreDroit ? { paddingRight: `${statShieldsReserve(bonusAtk, bonusPv, isItem)}cqw` } : null),
        }}>
          {(() => {
            const align = getEffectiveAlignment(card);
            if (!align) return null;
            const def = ALIGNMENTS.find(a => a.id === align);
            if (!def) return null;
            return (
              <span style={{ color: def.color, fontWeight: 600 }}>
                {def.emoji} {vocab.alignmentLabel(align)}
              </span>
            );
          })()}
        </div>

        {/* Bas-droite : nom du set, ou mois/année si pas de set, ou rien.
            Position absolue par rapport à l'overlay (qui sert de containing
            block puisqu'il est lui-même position: absolute). */}
        {!enJeu && (() => {
          if (cardSet) {
            return (
              <div style={{
                position: "absolute",
                bottom: cadreDroit ? 4 * s : spellPointDepth + 4 * s,
                right: 6 * s,
                fontSize: 9 * s, color: "#aaa",
                fontFamily: "'Cinzel',serif", letterSpacing: 0.5,
                textShadow: "0 1px 2px rgba(0,0,0,0.8)",
              }}>
                {/* Icône IMPORTÉE en priorité, emoji sinon. Sans ce test, une
                    icône téléversée s'imprimerait telle quelle — l'URL complète
                    en toutes lettres dans le coin de la carte. */}
                {cardSet.icon_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={cardSet.icon_url} alt="" style={{
                    display: "inline-block", height: 9 * s, width: "auto",
                    verticalAlign: "-1px", marginRight: 3 * s, objectFit: "contain",
                  }} />
                ) : cardSet.icon ? `${cardSet.icon} ` : ""}{vocab.setName(cardSet.code, cardSet.name)}
              </div>
            );
          }
          if (card.card_year) {
            const month = card.card_month
              ? ["Jan","Fév","Mar","Avr","Mai","Juin","Juil","Aoû","Sep","Oct","Nov","Déc"][card.card_month - 1] + " "
              : "";
            return (
              <div style={{
                position: "absolute",
                bottom: cadreDroit ? 4 * s : spellPointDepth + 4 * s,
                right: 6 * s,
                fontSize: 9 * s, color: "#888",
                fontFamily: "'Crimson Text',serif",
                textShadow: "0 1px 2px rgba(0,0,0,0.8)",
              }}>
                {month}{card.card_year}
              </div>
            );
          }
          return null;
        })()}
      </div>

      {/* Pentagonal frame outline for spell cards. Drawn after the overlay
          (zIndex 5) so the contour stays visible even when the description
          is open — the shape is the primary signal that this card is a spell. */}
      {!cadreDroit && (
        <svg
          width={w} height={h}
          viewBox={`0 0 ${w} ${h}`}
          style={{
            position: "absolute", top: 0, left: 0,
            pointerEvents: "none", zIndex: 5,
          }}
        >
          <polygon
            points={`0,0 ${w},0 ${w},${h - spellPointDepth} ${w / 2},${h} 0,${h - spellPointDepth}`}
            fill="none"
            stroke={borderColor}
            strokeWidth={3}
            strokeLinejoin="miter"
          />
        </svg>
      )}
    </div>
    </div>
  );
}
