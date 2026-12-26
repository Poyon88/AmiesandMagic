"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "framer-motion";
import { useTranslations } from "next-intl";
import type { CycleEternelEvent } from "@/lib/store/gameStore";
import { useCardText } from "./CardTextProvider";
import { lent } from "@/lib/fx/overlayMotion";

interface CycleEternelOverlayProps {
  event: CycleEternelEvent | null;
  onComplete: () => void;
  /** Habillage. Défaut `cycle` — le comportement historique est inchangé. */
  variant?: DeckReturnVariant;
}

/** Deux capacités envoient des cartes REJOINDRE LE DECK, avec la même mise en
 *  scène : un anneau au point d'apparition, la carte qui file vers la pile, des
 *  particules. Seuls la teinte et le libellé changent — d'où une palette
 *  paramétrée plutôt qu'un second fichier qui dupliquerait l'animation.
 *
 *  `cycle` : vert recyclage (Cycle éternel, la dépouille qui repart dans le deck).
 *  `compagnons` : ambre fauve (les cartes liées qu'on mélange au deck). */
export type DeckReturnVariant = "cycle" | "compagnons" | "infestation" | "forge" | "enterrement" | "eclosion" | "destruction";

const PALETTES: Record<DeckReturnVariant, {
  vif: string; profond: string; clair: string; fond: string;
  teinteParticule: number; captionKey: string;
}> = {
  cycle: {
    vif: "120, 220, 160",
    profond: "80, 200, 140",
    clair: "160, 240, 180",
    fond: "linear-gradient(135deg, #1a2a1f 0%, #2d4435 60%, #15281d 100%)",
    teinteParticule: 130,
    captionKey: "cycle_eternel_caption",
  },
  compagnons: {
    vif: "230, 180, 90",
    profond: "200, 140, 60",
    clair: "245, 210, 150",
    fond: "linear-gradient(135deg, #2a2016 0%, #443318 60%, #1d160c 100%)",
    teinteParticule: 35,
    captionKey: "compagnons_caption",
  },
  // Infestation : violet-vert maladif (copies d'une créature qui pullulent).
  infestation: {
    vif: "170, 210, 90",
    profond: "120, 160, 60",
    clair: "210, 235, 160",
    fond: "linear-gradient(135deg, #1c2412 0%, #33401c 60%, #141a0c 100%)",
    teinteParticule: 80,
    captionKey: "infestation_caption",
  },
  // Forge : braise et acier (l'objet forgé qu'on mélange au deck).
  forge: {
    vif: "245, 140, 60",
    profond: "190, 90, 40",
    clair: "255, 200, 140",
    fond: "linear-gradient(135deg, #261610 0%, #45261a 60%, #180e0a 100%)",
    teinteParticule: 22,
    captionKey: "forge_caption",
  },
  // Enterrement : gris cendre (cartes qui partent au cimetière). Seule
  // variante qui vise le CIMETIÈRE et non le deck.
  enterrement: {
    vif: "190, 180, 200",
    profond: "120, 110, 130",
    clair: "225, 220, 235",
    fond: "linear-gradient(135deg, #1a181e 0%, #2e2a33 60%, #121015 100%)",
    teinteParticule: 270,
    captionKey: "enterrement_caption",
  },
  // Destruction : cartes détruites DANS LE DECK (Exécution visant le deck).
  // Même trajet que l'Enterrement, vers le cimetière, en rouge sombre.
  destruction: {
    vif: "235, 90, 80",
    profond: "170, 50, 45",
    clair: "250, 170, 160",
    fond: "linear-gradient(135deg, #241012 0%, #401a1c 60%, #17090a 100%)",
    teinteParticule: 5,
    captionKey: "deck_destroyed_caption",
  },
  // Éclosion : une copie d'Infestation piochée, invoquée d'office. Même teinte
  // qu'Infestation, mais c'est la seule variante qui joue À L'ENVERS : la carte
  // SORT de la pile, se montre, puis descend vers le plateau de son camp.
  eclosion: {
    vif: "170, 210, 90",
    profond: "120, 160, 60",
    clair: "210, 235, 160",
    fond: "linear-gradient(135deg, #1c2412 0%, #33401c 60%, #141a0c 100%)",
    teinteParticule: 80,
    captionKey: "infestation_eclosion_caption",
  },
};

const ENTRY_DURATION_MS = lent(1800);
const ENTRY_STAGGER_MS = lent(350);

type Resolved = {
  card: CycleEternelEvent["entries"][number]["card"];
  ownerIsLocal: boolean;
  faceCachee?: true;
  deckPos: { x: number; y: number };
  index: number;
};

export default function CycleEternelOverlay({ event, onComplete, variant = "cycle" }: CycleEternelOverlayProps) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  // Resolve each entry's deck destination at event-receive time so we don't
  // re-query the DOM on every render (the card visual itself stays mounted
  // for the duration of the animation and we don't want it jumping around).
  const resolved: Resolved[] = useMemo(() => {
    if (!event) return [];
    const out: Resolved[] = [];
    for (let i = 0; i < event.entries.length; i++) {
      const entry = event.entries[i];
      const camp = entry.ownerIsLocal ? "my" : "opponent";
      const sel = variant === "enterrement" || variant === "destruction" ? `[data-graveyard-pile="${camp}"]` : `[data-cycle-deck="${camp}"]`;
      const el = typeof document !== "undefined"
        ? document.querySelector(sel) ?? document.querySelector(`[data-cycle-deck="${camp}"]`)
        : null;
      let pos = { x: window.innerWidth / 2, y: window.innerHeight - 80 };
      if (el) {
        const rect = (el as HTMLElement).getBoundingClientRect();
        pos = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      }
      out.push({ card: entry.card, ownerIsLocal: entry.ownerIsLocal, faceCachee: entry.faceCachee, deckPos: pos, index: i });
    }
    return out;
  }, [event, variant]);

  useEffect(() => {
    if (!event) return;
    const total = ENTRY_DURATION_MS + (event.entries.length - 1) * ENTRY_STAGGER_MS + 200;
    const timer = setTimeout(onComplete, total);
    return () => clearTimeout(timer);
  }, [event, onComplete]);

  if (!mounted) return null;

  return createPortal(
    <AnimatePresence>
      {event && resolved.length > 0 && (
        <motion.div
          key={event.timestamp}
          style={{
            position: "fixed",
            inset: 0,
            pointerEvents: "none",
            zIndex: 92,
          }}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: lent(0.2) }}
        >
          {resolved.map((entry) => (
            <CycleEntry key={`${event.timestamp}-${entry.index}`} entry={entry} variant={variant} />
          ))}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

function CycleEntry({ entry, variant }: { entry: Resolved; variant: DeckReturnVariant }) {
  const pal = PALETTES[variant];
  const t = useTranslations("game");
  const { localizeName } = useCardText();
  const startX = window.innerWidth / 2;
  const startY = window.innerHeight / 2;
  const { deckPos } = entry;
  const delay = entry.index * (ENTRY_STAGGER_MS / 1000);
  // Éclosion : trajet inversé (pile → centre → plateau du camp).
  const sortDuDeck = variant === "eclosion";
  const versPlateau = (entry.ownerIsLocal ? 1 : -1) * window.innerHeight * 0.16;

  // Randomised per-particle offsets — computed once per mount so React's
  // pure-render rule isn't violated by Math.random() during render.
  const particles = useMemo(
    () =>
      Array.from({ length: 10 }).map(() => ({
        dx: (Math.random() - 0.5) * 30,
        dy: (Math.random() - 0.5) * 30,
        size: 4 + Math.random() * 4,
        hue: pal.teinteParticule + Math.random() * 30,
        lightness: 60 + Math.random() * 20,
      })),
    [],
  );

  return (
    <>
      {/* Recycle swirl ring at the spawn point */}
      <motion.div
        style={{
          position: "absolute",
          left: startX - 80,
          top: startY - 80,
          width: 160,
          height: 160,
          borderRadius: "50%",
          border: `3px solid rgba(${pal.vif}, 0.7)`,
          boxShadow: `0 0 30px rgba(${pal.vif}, 0.6), inset 0 0 20px rgba(${pal.vif}, 0.3)`,
          pointerEvents: "none",
        }}
        initial={{ scale: 0.3, opacity: 0, rotate: 0 }}
        animate={{
          scale: [0.3, 1.2, 1, 0.5],
          opacity: [0, 1, 0.8, 0],
          rotate: 360,
        }}
        transition={{
          duration: lent(1.2),
          times: [0, 0.25, 0.55, 1],
          ease: "easeOut",
          delay,
        }}
      />

      {/* The card itself flies to the deck */}
      <motion.div
        style={{
          position: "absolute",
          left: startX,
          top: startY,
          width: 110,
          height: 154,
          marginLeft: -55,
          marginTop: -77,
          borderRadius: 8,
          overflow: "hidden",
          boxShadow:
            `0 0 24px rgba(${pal.vif}, 0.8), 0 0 48px rgba(${pal.profond}, 0.4), 0 8px 24px rgba(0,0,0,0.6)`,
          border: `2px solid rgba(${pal.clair}, 0.9)`,
          // De dos : ni illustration ni nom (cf. `faceCachee`).
          background: entry.card.image_url && !entry.faceCachee
            ? `url(${entry.card.image_url}) center/cover`
            : pal.fond,
        }}
        initial={sortDuDeck
          ? { x: deckPos.x - startX, y: deckPos.y - startY, scale: 0.18, opacity: 0, rotate: 12 }
          : { x: 0, y: 0, scale: 0.4, opacity: 0, rotate: -8 }}
        animate={sortDuDeck
          ? {
            x: [deckPos.x - startX, 0, 0, 0],
            y: [deckPos.y - startY, -20, -20, versPlateau],
            scale: [0.18, 1.1, 1.1, 0.55],
            opacity: [0.7, 1, 1, 0],
            rotate: [12, 0, 0, 0],
          }
          : {
            x: [0, 0, deckPos.x - startX],
            y: [0, -30, deckPos.y - startY],
            scale: [0.4, 1, 0.18],
            opacity: [0, 1, 1, 0.6],
            rotate: [-8, 0, 12],
          }}
        transition={{
          duration: ENTRY_DURATION_MS / 1000,
          times: sortDuDeck ? [0, 0.4, 0.75, 1] : [0, 0.35, 1],
          ease: [0.45, 0.1, 0.6, 1],
          delay,
        }}
      >
        {/* Name banner — only visible while the card is large */}
        <motion.div
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            bottom: 0,
            padding: "4px 6px",
            background:
              "linear-gradient(to top, rgba(0,0,0,0.85) 0%, rgba(0,0,0,0.45) 75%, transparent 100%)",
            color: "#e8ffe8",
            fontSize: 11,
            fontWeight: 700,
            fontFamily: "'Cinzel', serif",
            letterSpacing: 0.5,
            textAlign: "center",
            textShadow: `0 0 6px rgba(${pal.vif}, 0.9), 0 1px 2px rgba(0,0,0,0.9)`,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
          initial={{ opacity: 0 }}
          animate={{ opacity: [0, 1, 1, 0] }}
          transition={{
            duration: ENTRY_DURATION_MS / 1000,
            times: [0, 0.2, 0.55, 0.8],
            delay,
          }}
        >
          {entry.faceCachee ? "?" : <>{sortDuDeck ? "🪳" : variant === "forge" ? "⚒️" : "♻️"} {localizeName(entry.card)}</>}
        </motion.div>
      </motion.div>

      {/* "Cycle éternel" caption above the card */}
      <motion.div
        style={{
          position: "absolute",
          left: startX,
          top: startY - 110,
          transform: "translateX(-50%)",
          fontSize: 14,
          fontWeight: 800,
          color: "#9ff0c0",
          fontFamily: "'Cinzel', serif",
          letterSpacing: 2,
          textShadow:
            `0 0 12px rgba(${pal.vif}, 0.9), 0 0 24px rgba(${pal.profond}, 0.6), 0 2px 4px rgba(0,0,0,0.8)`,
          pointerEvents: "none",
          whiteSpace: "nowrap",
        }}
        initial={{ opacity: 0, y: 10, scale: 0.7 }}
        animate={{
          opacity: [0, 1, 1, 0],
          y: [10, -10, -10, -30],
          scale: [0.7, 1, 1, 0.8],
        }}
        transition={{
          duration: lent(1.4),
          times: [0, 0.2, 0.65, 1],
          ease: "easeOut",
          delay,
        }}
      >
        {t(pal.captionKey)}
      </motion.div>

      {/* Particle trail toward the deck */}
      {particles.map((p, i) => {
        const t = (i + 1) / 11;
        const px = startX + (deckPos.x - startX) * t + p.dx;
        const py = startY + (deckPos.y - startY) * t - 40 + p.dy;
        return (
          <motion.div
            key={`particle-${entry.index}-${i}`}
            style={{
              position: "absolute",
              left: px - p.size / 2,
              top: py - p.size / 2,
              width: p.size,
              height: p.size,
              borderRadius: "50%",
              background: `hsl(${p.hue}, 80%, ${p.lightness}%)`,
              boxShadow: `0 0 8px rgba(${pal.vif}, 0.9)`,
            }}
            initial={{ opacity: 0, scale: 0 }}
            animate={{ opacity: [0, 1, 0], scale: [0.5, 1.2, 0.4] }}
            transition={{
              duration: lent(0.9),
              delay: delay + lent(0.5 + i * 0.04),
              ease: "easeOut",
            }}
          />
        );
      })}
    </>
  );
}
