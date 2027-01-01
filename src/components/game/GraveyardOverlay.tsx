"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import type { Card, CardInstance } from "@/lib/game/types";
import GameCard from "@/components/cards/GameCard";
import MaledictionMarker from "./MaledictionMarker";
import { getTokenManaCost } from "@/lib/game/abilities";
import { persistentStats } from "@/lib/game/engine";
import useCoarsePointer from "@/hooks/useCoarsePointer";
import { CompteursZones } from "./PlaqueZones";

// Carte à afficher pour une instance du cimetière : pour une créature, on
// réinjecte les stats EFFECTIVES (base + bonus conservés comme la Loyauté) dans
// attack/health, afin que le badge reflète l'état réel — les buffs génériques y
// sont déjà cuits, mais loyauté/summon/nécrophagie/richesse… vivent sur
// l'instance. Sans ça, le cimetière montrait les stats de base et la Loyauté
// paraissait perdue alors qu'elle est conservée (cf. returnInstanceToPlay).
function graveyardDisplayCard(inst: CardInstance): Card {
  if (inst.card.card_type !== "creature") return inst.card;
  const { attack, health } = persistentStats(inst);
  return { ...inst.card, attack, health };
}

interface GraveyardOverlayProps {
  cards: CardInstance[];
  title: string;
  onClose: () => void;
  // Selection mode
  selectableInstanceIds?: string[];
  /** Cartes DÉJÀ retenues dans une désignation à plusieurs cibles. Elles
   *  restent sélectionnables (re-cliquer les retire) mais se distinguent des
   *  candidates encore libres. */
  highlightedInstanceIds?: string[];
  onSelectCard?: (instanceId: string) => void;
  /** Modale réutilisée hors cimetière (choix en main) : pas de consigne « du cimetière ». */
  sansConsigneCimetiere?: boolean;
  /** JOUER une carte depuis le cimetière (Seconde vie) exige un DOUBLE-clic,
   *  comme en main : c'est un déclenchement irréversible, pas une désignation.
   *
   *  Sans ça, le double-clic auquel le joueur est désormais habitué lançait
   *  DEUX poses. Les deux séquences d'animation se chevauchaient et le dernier
   *  instantané programmé pouvait être un état intermédiaire de la première —
   *  coût payé, créature pas encore posée.
   *
   *  Les autres usages de cette modale (Incinération, déclencheur en attente,
   *  Remontée) restent au simple clic : ils DÉSIGNENT une cible. */
  selectOnDoubleClick?: boolean;
  /** Ligne d'explication affichée sous le titre : soit le geste attendu, soit la
   *  RAISON pour laquelle rien n'est jouable ici.
   *
   *  Sans elle, une Seconde vie inéligible se présentait exactement comme une
   *  Seconde vie éligible, et le double-clic ne faisait rien — un refus
   *  totalement muet, impossible à distinguer d'une panne. */
  notice?: string | null;
  /** Compteurs du joueur (main, deck, cimetière) repris dans l'en-tête : la
   *  modale est ouverte depuis sa plaque de zones (tactile), dont elle est le
   *  détail. Absent ⇒ en-tête inchangé. */
  compteurs?: { main: number; deck: number; cimetiere: number };
}

export default function GraveyardOverlay({
  cards,
  title,
  onClose,
  selectableInstanceIds,
  highlightedInstanceIds,
  onSelectCard,
  selectOnDoubleClick: exigeDoubleClic = false,
  notice,
  sansConsigneCimetiere = false,
  compteurs,
}: GraveyardOverlayProps) {
  const t = useTranslations("game");
  // Mode sélection : il faut des ids sélectionnables qui désignent réellement une
  // carte AFFICHÉE ici. Compter les ids bruts suffisait tant qu'ils étaient tous
  // des cartes du cimetière ; depuis qu'Incinération y mêle les sentinelles de
  // héros (elle désigne un CAMP), un cimetière VIDE affichait « Choisissez une
  // carte du cimetière » juste au-dessus de « Aucune carte dans le cimetière ».
  const isSelectionMode = !!selectableInstanceIds
    && cards.some((c) => selectableInstanceIds.includes(c.instanceId));
  // Touch devices have neither hover (to open the preview) nor right-click (to
  // flip to the description). On a coarse pointer we drive everything from tap.
  const coarse = useCoarsePointer();
  // Le double-clic n'a pas de sens sur un écran tactile : l'exiger y rendrait la
  // Seconde vie injouable. Le tap y reste donc le geste, comme avant.
  const selectOnDoubleClick = exigeDoubleClic && !coarse;

  // Hovered card → drives the floating preview. The preview is rendered in
  // position: fixed at viewport scope so the modal's overflow-y-auto doesn't
  // clip the zoomed card.
  const [previewInstanceId, setPreviewInstanceId] = useState<string | null>(null);
  // Right-click toggles description on the *currently focused* card. We key
  // it by instanceId so each card remembers its own toggle independently.
  const [detailsForId, setDetailsForId] = useState<string | null>(null);

  // FENÊTRE DÉPLAÇABLE : on la saisit par son en-tête pour dégager le plateau
  // qu'elle recouvre. Décalage par rapport au centre, borné pour que l'en-tête
  // reste toujours attrapable ; le fond s'éclaircit dès qu'elle a bougé, sinon
  // le plateau resterait illisible sous le voile.
  const [decalage, setDecalage] = useState({ x: 0, y: 0 });
  const prise = useRef<{ x: number; y: number; dx: number; dy: number } | null>(null);
  const panneau = useRef<HTMLDivElement | null>(null);
  const saisir = (e: React.PointerEvent<HTMLDivElement>) => {
    // Pas depuis un bouton de l'en-tête (Fermer), ni au clic droit.
    if (e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
    prise.current = { x: e.clientX, y: e.clientY, dx: decalage.x, dy: decalage.y };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const glisser = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = prise.current;
    if (!p) return;
    const r = panneau.current?.getBoundingClientRect();
    const larg = r?.width ?? 0;
    // Position de repos (centrée) reconstituée depuis le rectangle courant.
    const gauche0 = (r?.left ?? 0) - decalage.x, haut0 = (r?.top ?? 0) - decalage.y;
    const MARGE = 80; // portion de fenêtre qui doit rester visible
    const x = Math.min(window.innerWidth - MARGE - gauche0, Math.max(MARGE - larg - gauche0, p.dx + e.clientX - p.x));
    const y = Math.min(window.innerHeight - 56 - haut0, Math.max(-haut0, p.dy + e.clientY - p.y));
    setDecalage({ x, y });
  };
  const lacher = () => { prise.current = null; };
  const deplacee = decalage.x !== 0 || decalage.y !== 0;

  const previewCard = previewInstanceId
    ? cards.find((c) => c.instanceId === previewInstanceId)
    : null;

  // Sortie de l'aperçu. Sur pointeur grossier (iPad) il n'y a ni mouseleave ni
  // clic droit : sans ça, le zoom ne se ferme qu'en re-tapant deux fois LA MÊME
  // carte, et comme l'aperçu `lg` ancré à droite recouvre le bouton Fermer,
  // l'écran devenait un cul-de-sac. Tout tap hors d'une carte le referme.
  const dismissPreview = () => {
    setPreviewInstanceId(null);
    setDetailsForId(null);
  };

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center p-8 transition-colors ${deplacee ? "bg-black/20" : "bg-black/70"}`}
      // Sous le bandeau d'effet du haut de l'écran, quand il y en a un.
      style={{ paddingTop: "calc(2rem + var(--am-bandeau-choix, 0px))" }}
      // Clic sur le fond (hors du panneau) : ferme l'aperçu s'il y en a un,
      // sinon ferme l'overlay. `e.target === e.currentTarget` isole le fond des
      // clics remontés depuis le panneau.
      onClick={(e) => {
        if (e.target !== e.currentTarget) return;
        if (previewInstanceId) dismissPreview();
        else onClose();
      }}
    >
      <div
        ref={panneau}
        className="bg-secondary rounded-xl border border-card-border max-w-6xl w-full flex flex-col shadow-2xl"
        style={{ maxHeight: "calc(80vh - var(--am-bandeau-choix, 0px))", transform: `translate(${decalage.x}px, ${decalage.y}px)` }}
        // Clic dans le panneau mais hors d'une carte (marges, en-tête, vide
        // sous la grille) : referme l'aperçu. Les cartes stoppent la
        // propagation pour ne pas annuler le tap qui vient de l'ouvrir.
        onClick={() => {
          if (previewInstanceId) dismissPreview();
        }}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between p-4 border-b border-card-border cursor-move select-none touch-none"
          title={t('graveyard_drag_hint')}
          onPointerDown={saisir}
          onPointerMove={glisser}
          onPointerUp={lacher}
          onPointerCancel={lacher}
          onDoubleClick={() => setDecalage({ x: 0, y: 0 })}
        >
          <h2 className="text-lg font-bold text-foreground">
            {title} ({t('card_count', { count: cards.length })})
          </h2>
          {compteurs && <CompteursZones {...compteurs} />}
          <button
            onClick={onClose}
            className="px-4 py-1.5 bg-background border border-card-border rounded-lg text-sm text-foreground/60 hover:text-foreground transition-colors"
          >
            {isSelectionMode ? t('action_cancel') : t('action_close')}
          </button>
        </div>

        {/* Instruction */}
        {isSelectionMode && !sansConsigneCimetiere && (
          <div className="px-4 pt-3">
            <p className="text-sm text-primary font-medium text-center">
              {t('graveyard_select_prompt')}
            </p>
          </div>
        )}

        {/* Explication du mode Seconde vie (geste attendu, ou raison du refus). */}
        {notice && (
          <div className="px-4 pt-3 text-xs text-center text-am-gold/80">
            {notice}
          </div>
        )}

        {/* Hint — adapt to the input modality (skip in selection mode). */}
        {!isSelectionMode && cards.length > 0 && (
          <div className="px-4 pt-3 text-xs text-foreground/40 text-center">
            {coarse
              ? t('graveyard_hint_touch')
              : t('graveyard_hint_hover')}
          </div>
        )}

        {/* Cards */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden p-4">
          {cards.length === 0 ? (
            <p className="text-center text-foreground/30 py-8">
              {t('graveyard_empty')}
            </p>
          ) : (
            // Colonnes à la largeur RÉELLE d'une carte (180 px) : la grille en
            // paliers (3 à 6 colonnes) donnait des cases de 134 px, sur
            // lesquelles chaque carte débordait chez sa voisine — et la
            // dernière hors de la fenêtre, d'où un défilement horizontal.
            <div className="grid gap-3 justify-center" style={{ gridTemplateColumns: "repeat(auto-fill, 180px)" }}>
              {cards.map((cardInstance, i) => {
                const isSelectable = selectableInstanceIds?.includes(cardInstance.instanceId);
                const isPicked = highlightedInstanceIds?.includes(cardInstance.instanceId);
                const id = cardInstance.instanceId;
                return (
                  <div
                    key={`${id}-${i}`}
                    onMouseEnter={coarse ? undefined : () => setPreviewInstanceId(id)}
                    onMouseLeave={coarse ? undefined : () => {
                      setPreviewInstanceId((curr) => (curr === id ? null : curr));
                      // Reset details when leaving so next hover starts on the
                      // image side (less surprising than a sticky toggle).
                      setDetailsForId((curr) => (curr === id ? null : curr));
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      if (selectOnDoubleClick && isSelectable && onSelectCard) onSelectCard(id);
                    }}
                    onClick={(e) => {
                      // Ne pas laisser le panneau refermer l'aperçu que ce tap
                      // vient d'ouvrir.
                      e.stopPropagation();
                      if (isSelectable && onSelectCard && !selectOnDoubleClick) {
                        onSelectCard(id);
                        return;
                      }
                      // En mode double-clic, le simple clic ne fait rien de plus
                      // que l'aperçu ci-dessous : il ne doit surtout pas jouer.
                      if (isSelectable && selectOnDoubleClick) return;
                      // Touch: no hover/right-click, so tap cycles through
                      // image preview → description → closed for this card.
                      if (coarse && !isSelectionMode) {
                        if (previewInstanceId !== id) {
                          setPreviewInstanceId(id);
                          setDetailsForId(null);
                        } else if (detailsForId !== id) {
                          setDetailsForId(id);
                        } else {
                          setPreviewInstanceId(null);
                          setDetailsForId(null);
                        }
                      }
                    }}
                    style={{
                      cursor: isSelectable ? "pointer" : "default",
                      opacity: isSelectionMode && !isSelectable ? 0.35 : 1,
                      position: "relative",
                      borderRadius: 10,
                      // Retenue → ambre plein ; candidate libre → vert ; le
                      // reste, transparent. Sans ce contraste, un choix à 4
                      // cartes ne montre pas où on en est.
                      border: isPicked ? "2px solid #e8b923" : isSelectable ? "2px solid #2ecc71" : "2px solid transparent",
                      boxShadow: isPicked ? "0 0 16px #e8b923aa" : isSelectable ? "0 0 12px #2ecc7155" : "none",
                      transition: "all 0.2s",
                    }}
                  >
                    <MaledictionMarker instanceId={id} radius={8} />
                    <GameCard
                      card={graveyardDisplayCard(cardInstance)}
                      size="sm"
                      // The in-grid scale-1.5 hover would be clipped by the
                      // modal's overflow — we use a fixed-position preview
                      // instead.
                      disableHoverZoom
                      effectiveManaCost={getTokenManaCost(cardInstance.card)}
                      showDetails={detailsForId === id}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setDetailsForId((curr) => (curr === id ? null : id));
                      }}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Floating preview — fixed at viewport scope so it ignores the modal's
          overflow-y-auto. Sits above the modal (z-index 51 > modal's z-50). */}
      {previewCard && (
        <div
          style={{
            position: "fixed",
            right: 32,
            top: "50%",
            transform: "translateY(-50%)",
            zIndex: 51,
            pointerEvents: "none",
            filter: "drop-shadow(0 12px 32px rgba(0,0,0,0.6))",
          }}
        >
          <GameCard
            card={graveyardDisplayCard(previewCard)}
            size="lg"
            disableHoverZoom
            forceRarityFrame
            effectiveManaCost={getTokenManaCost(previewCard.card)}
            showDetails={detailsForId === previewCard.instanceId}
          />
        </div>
      )}
    </div>
  );
}
