"use client";

import { createPortal } from "react-dom";
import type { Card } from "@/lib/game/types";
import GameCard from "@/components/cards/GameCard";
import { useGameStore } from "@/lib/store/gameStore";
import useOverlayFit from "@/hooks/useOverlayFit";

interface CardPeekProps {
  card: Card;
  /** Ligne d'information sous la carte (porteur d'un objet, délai d'un sort…). */
  caption?: string;
  onClose: () => void;
}

/**
 * Lecture d'une carte en GRAND, en pixels réels, par-dessus le plateau.
 *
 * Sert aux éléments du plateau trop petits pour porter un descriptif — objets
 * posés, sorts différés — dont le texte ne se lisait qu'au survol (`title`),
 * donc jamais sur un écran tactile. Un tap n'importe où referme.
 *
 * Rendue dans un portail : le canevas du plateau est transformé (mise à
 * l'échelle), ce qui en ferait le bloc conteneur d'un `position: fixed`.
 */
export default function CardPeek({ card, caption, onClose }: CardPeekProps) {
  const tokenTemplates = useGameStore((s) => s.tokenTemplates);
  const { compact, zoom } = useOverlayFit({ cardW: 264, cardH: 368, count: 1, reservedH: caption ? 56 : 16 });
  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex overflow-y-auto bg-black/70"
      onClick={(e) => { e.stopPropagation(); onClose(); }}
      onContextMenu={(e) => { e.preventDefault(); onClose(); }}
    >
      <div style={{ margin: "auto", padding: compact ? 8 : 16, display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
        <div style={{ zoom }}>
          <GameCard card={card} size="md" tokens={tokenTemplates} showDetails disableHoverZoom />
        </div>
        {caption && (
          <div style={{
            maxWidth: 320, textAlign: "center", fontSize: 13, lineHeight: 1.35, color: "#f0e6cc",
            fontFamily: "'Crimson Text', serif", textShadow: "0 1px 4px #000",
          }}>
            {caption}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
