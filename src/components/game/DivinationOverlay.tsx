"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { CardInstance } from "@/lib/game/types";
import GameCard from "@/components/cards/GameCard";
import { useGameStore } from "@/lib/store/gameStore";
import useOverlayFit from "@/hooks/useOverlayFit";

interface DivinationOverlayProps {
  /** Nom et phrase de l'effet RÉEL quand la fenêtre sert un mot-clé de deck
   *  ordinaire (Divination, Creuser, Traque du destin) : ils remplacent le
   *  titre générique « Divination », faux pour Creuser. Sans effet sur les
   *  fenêtres à texte propre (Présage, Apprentissage, Foi, Conquête). */
  titre?: string;
  sousTitre?: string;
  cards: CardInstance[];
  onChoose: (index: number) => void;
  onCancel: () => void;
}

/** Durée d'affichage de la réponse avant que l'action ne parte, en ms. */
const PRESAGE_REVEAL_MS = 1400;

export default function DivinationOverlay({ cards, onChoose, onCancel, titre, sousTitre }: DivinationOverlayProps) {
  const t = useTranslations("game");
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const tokenTemplates = useGameStore((s) => s.tokenTemplates);
  // PRÉSAGE — la table de permutation n'est posée QUE par lui : sa présence est
  // donc le signal fiable qu'on est dans ce picker, sans avoir à retrouver la
  // carte source (qui peut venir de la main, d'un tap ou d'un sort).
  const deckPickerOrder = useGameStore((s) => s.deckPickerOrder);
  const isPresage = deckPickerOrder !== null;
  // APPRENTISSAGE — la même modale sert à choisir un sort de la MAIN à
  // mémoriser. Le drapeau du store la distingue des pickers de deck.
  const isApprentissage = useGameStore((s) => s.learnPickerFor !== null);
  // FOI — découverte d'une carte du deck de coût ≤ compteur. Pas d'annulation :
  // refermer reviendrait à regarder 3 cartes du deck gratuitement.
  const isFoi = useGameStore((s) => s.pendingFoiSelection);
  // CONQUÊTE — 3 cartes du deck ADVERSE. Pas d'annulation non plus : refermer
  // reviendrait à espionner le deck adverse gratuitement.
  const isConquete = useGameStore((s) => s.pendingConqueteSelection);
  // Position AFFICHÉE de la carte qui était réellement au sommet du deck.
  const bonneReponse = deckPickerOrder ? deckPickerOrder.indexOf(0) : -1;
  const [choix, setChoix] = useState<number | null>(null);
  // Téléphone : la rangée est réduite pour tenir dans l'écran.
  const { compact, zoom } = useOverlayFit({ cardW: 264, cardH: 368, count: cards.length, reservedH: 124 });
  // The picker is shared between Divination (chosen card → top of deck) and
  // Traque du destin (chosen card → hand, rest shuffled to bottom). Branch on
  // the keyword of the card currently being summoned so the title/subtitle
  // describe what tapping a card will actually do.
  const isTraqueDuDestin = useGameStore((s) => {
    // Déclencheur de fin/début de tour en attente (pas de carte en cours de pose).
    if (s.pendingTriggerId && s.gameState?.pendingTriggers?.find((t) => t.id === s.pendingTriggerId)?.deckPick === "traque_du_destin") return true;
    // Une fenêtre qui porte son mot-clé (Divination, Creuser, Présage) n'est
    // pas une Traque, même si la carte posée porte AUSSI Traque du destin.
    if (s.deckPickerKeyword) return false;
    const id = s.selectedCardInstanceId;
    if (!id || !s.gameState) return false;
    for (const p of s.gameState.players) {
      const inst = p.hand.find((c) => c.instanceId === id);
      if (inst) return inst.card.keywords.includes("traque_du_destin" as import("@/lib/game/types").Keyword);
    }
    return false;
  });
  const title = isConquete
    ? t('conquete_title')
    : isFoi
    ? t('foi_title')
    : isApprentissage
    ? t('apprentissage_title')
    : isPresage
      ? t('presage_title')
      : titre ?? (isTraqueDuDestin ? t('divination_traque_title') : t('divination_title'));
  const subtitle = isConquete
    ? t('conquete_subtitle')
    : isFoi
    ? t('foi_subtitle')
    : isApprentissage
    ? t('apprentissage_subtitle')
    : isPresage
    ? (choix === null
        ? t('presage_subtitle')
        : choix === bonneReponse ? t('presage_hit') : t('presage_miss'))
    : sousTitre ?? (isTraqueDuDestin ? t('divination_traque_subtitle') : t('divination_subtitle'));

  // Présage annonce la réponse AVANT d'envoyer l'action : sans ce temps mort, le
  // joueur voit sa carte arriver (ou pas) sans jamais savoir laquelle il fallait
  // désigner. L'information ne coûte rien — le deck est remélangé dans la foulée.
  const choisir = (i: number) => {
    if (!isPresage) return onChoose(i);
    if (choix !== null) return; // réponse en cours d'affichage : plus de clic
    setChoix(i);
    setTimeout(() => onChoose(i), PRESAGE_REVEAL_MS);
  };

  /** Bordure d'une carte : la bonne réponse en vert, la désignation ratée en
   *  rouge, le survol en violet. */
  const bordure = (i: number): string => {
    if (choix !== null && i === bonneReponse) return "#22c55e";
    if (choix === i) return "#ef4444";
    return hoveredIndex === i ? "#a855f7" : "transparent";
  };

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex overflow-y-auto" style={{ paddingTop: "var(--am-bandeau-choix, 0px)" }}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: compact ? 8 : 24, margin: "auto", padding: compact ? 8 : 0 }}>
        {/* Title */}
        <div style={{
          fontSize: compact ? 16 : 20, fontWeight: 700, color: "#fff",
          fontFamily: "'Cinzel', serif", textAlign: "center",
          textShadow: "0 2px 8px rgba(0,0,0,0.95), 0 0 3px #000",
        }}>
          {title}
        </div>
        <p style={{ fontSize: 14, color: "#bbb", textAlign: "center", fontFamily: "'Crimson Text', serif", marginTop: compact ? -6 : -12 }}>
          {subtitle}
        </p>

        {/* Cards */}
        <div style={{ display: "flex", gap: 20, justifyContent: "center", flexWrap: compact ? "wrap" : "nowrap", zoom }}>
          {cards.map((cardInstance, i) => (
            <div
              key={cardInstance.instanceId}
              onClick={() => choisir(i)}
              onMouseEnter={() => setHoveredIndex(i)}
              onMouseLeave={() => setHoveredIndex(null)}
              style={{
                cursor: choix !== null ? "default" : "pointer",
                transform: hoveredIndex === i && choix === null ? "translateY(-12px) scale(1.05)" : "none",
                transition: "all 0.2s ease",
                borderRadius: 12,
                border: `2px solid ${bordure(i)}`,
                boxShadow: bordure(i) === "transparent" ? "0 4px 12px rgba(0,0,0,0.3)" : `0 0 20px ${bordure(i)}66`,
              }}
            >
              <GameCard card={cardInstance.card} size="md" tokens={tokenTemplates} disableHoverZoom={compact} />
            </div>
          ))}
        </div>

        {/* Annuler — JAMAIS pour Présage : pouvoir refermer la modale
            reviendrait à regarder les 3 cartes gratuitement puis à rejouer,
            exactement le « scouting » que la règle anti-annulation de Sélection
            interdit déjà. */}
        {!isPresage && !isFoi && !isConquete && <button
          onClick={onCancel}
          style={{
            padding: "8px 24px", borderRadius: 8, minHeight: compact ? 44 : undefined,
            background: "#333", border: "1px solid #555", color: "#aaa",
            fontSize: 13, fontFamily: "'Cinzel', serif", cursor: "pointer",
            transition: "all 0.15s",
          }}
        >
          {t('action_cancel')}
        </button>}
      </div>
    </div>
  );
}
