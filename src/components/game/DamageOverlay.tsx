"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { motion, useReducedMotion } from "framer-motion";
import type { DamageEvent } from "@/lib/game/types";
import { isBigHit, isHugeHit } from "@/lib/fx/impactFx";
import { lent, getInstanceCenter } from "@/lib/fx/overlayMotion";

/** Évènement prêt à peindre. Le store relève la position de la cible AU DÉPART
 *  de l'action ; une cible apparue PENDANT l'action (jeton invoqué par un effet,
 *  puis frappé à son tour) n'était pas encore montée et recevait la sentinelle
 *  « hors écran » — ses dégâts n'étaient jamais affichés. On retente donc ici,
 *  au moment où le popup se monte (après son délai) : la cible est alors là. */
function useEvenementPlace(event: DamageEvent): DamageEvent {
  const [place] = useState(() => {
    if (event.x >= -9000) return event;
    const centre = typeof document === "undefined" ? null : getInstanceCenter(event.targetId);
    return centre ? { ...event, x: centre.x, y: centre.y } : event;
  });
  return place;
}

interface DamageOverlayProps {
  events: DamageEvent[];
}

function DelayedPopup({ delay, children }: { delay: number; children: React.ReactNode }) {
  const [show, setShow] = useState(delay <= 0);
  useEffect(() => {
    if (delay <= 0) return;
    const timer = setTimeout(() => setShow(true), delay);
    return () => clearTimeout(timer);
  }, [delay]);
  return show ? <>{children}</> : null;
}

// Reduced-motion popup: number + a plain opacity fade, no particle sprays, no
// multi-keyframe scale/position arcs. Mirrors the Canvas layer, which already
// suppresses its bursts under prefers-reduced-motion.
function ReducedPopup({ event: brut }: { event: DamageEvent }) {
  const event = useEvenementPlace(brut);
  if (event.x < -9000) return null;
  const type = event.type ?? "damage";
  const { format } = config[type];
  const textColor = event.color ?? config[type].textColor;
  const big = type === "damage" && isBigHit(event.amount);
  return (
    <motion.div
      style={{
        position: "absolute",
        left: event.x,
        top: event.y,
        transform: "translate(-50%, -50%)",
        pointerEvents: "none",
      }}
      initial={{ opacity: 0 }}
      animate={{ opacity: [0, 1, 1, 0] }}
      transition={{ duration: lent(1.6), times: [0, 0.1, 0.7, 1] }}
    >
      <span
        style={{
          position: "absolute",
          left: "50%",
          top: "50%",
          transform: "translate(-50%, -50%)",
          fontSize: big ? "2.6rem" : "2rem",
          fontWeight: 900,
          color: textColor,
          fontFamily: "'Cinzel', serif",
          whiteSpace: "nowrap",
          textShadow: "0 0 10px #000, 0 2px 4px #000",
        }}
      >
        {format(event)}
      </span>
    </motion.div>
  );
}

/** Durée de vie d'un popup après son délai : la plus longue de ses
 *  animations (3,5 s pour les variantes lentes), ×1,7 pour les boosts — cf.
 *  `slowMul` dans EventPopup. Un peu de marge pour finir le fondu. */
function dureeDeVie(evt: DamageEvent): number {
  const type = evt.type ?? "damage";
  const slowMul = type === "buff" || type === "empower" ? 1.7 : 1;
  return lent(3600 * slowMul);
}

export default function DamageOverlay({ events }: DamageOverlayProps) {
  const [mounted, setMounted] = useState(false);
  const reduced = useReducedMotion();
  useEffect(() => setMounted(true), []);

  // POPUPS ACCUMULÉS PAR VAGUE. Le store REMPLACE `damageEvents` à chaque vague
  // d'animation ; rendre la prop telle quelle avait deux défauts :
  //   • un popup de la vague 1 disparaissait net quand la vague 2 commençait
  //     (≈1,2 s), en plein fondu — ce qui se lisait comme un ordre cassé ;
  //   • deux vagues identiques (deux râles « 2 au héros ») donnaient la même
  //     clé React : le second popup ne se montait jamais.
  // Chaque lot reçu devient donc une vague numérotée (clé unique), et chaque
  // popup vit sa propre durée, indépendamment du nettoyage du store.
  const [actifs, setActifs] = useState<Array<{ key: string; evt: DamageEvent }>>([]);
  const vagueRef = useRef(0);
  const dernierLotRef = useRef<DamageEvent[] | null>(null);
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => {
    // Même RÉFÉRENCE re-posée par le store (deux phases qui partagent le lot) :
    // ce n'est pas une nouvelle vague.
    if (events === dernierLotRef.current) return;
    dernierLotRef.current = events;
    if (events.length === 0) return;
    const vague = ++vagueRef.current;
    const nouveaux = events.map((evt, i) => ({ key: `${vague}-${i}-${evt.targetId}-${evt.type ?? "damage"}`, evt }));
    setActifs((prev) => [...prev, ...nouveaux]);
    for (const n of nouveaux) {
      timersRef.current.push(setTimeout(
        () => setActifs((prev) => prev.filter((a) => a.key !== n.key)),
        (n.evt.delayMs ?? 0) + dureeDeVie(n.evt),
      ));
    }
  }, [events]);
  useEffect(() => () => { for (const t of timersRef.current) clearTimeout(t); }, []);

  if (!mounted) return null;

  return createPortal(
    <div
      style={{
        position: "fixed",
        inset: 0,
        pointerEvents: "none",
        zIndex: 100,
      }}
    >
      {/* Clé = vague + rang : stable tant que le popup vit, jamais réutilisée
          par la vague suivante. Pas d'AnimatePresence : un popup n'est retiré
          qu'une fois son animation finie, il n'a pas de sortie à jouer. */}
      {actifs.map(({ key, evt }) => (
        <DelayedPopup key={key} delay={evt.delayMs ?? 0}>
          {reduced ? <ReducedPopup event={evt} /> : <EventPopup event={evt} />}
        </DelayedPopup>
      ))}
    </div>,
    document.body
  );
}

const config = {
  damage: {
    flashColor: "rgba(239, 68, 68, 0.4)",
    particleColor: "#fb923c",
    textColor: "#ef4444",
    format: (evt: DamageEvent) => `-${evt.amount}`,
  },
  heal: {
    flashColor: "rgba(34, 197, 94, 0.4)",
    particleColor: "#4ade80",
    textColor: "#22c55e",
    format: (evt: DamageEvent) => `+${evt.amount}`,
  },
  buff: {
    flashColor: "rgba(250, 204, 21, 0.4)",
    particleColor: "#fbbf24",
    textColor: "#eab308",
    format: (evt: DamageEvent) => evt.label ?? `+${evt.amount}`,
  },
  // Stat reduction (-X/-Y). Default reddish tint; overridden by evt.color when
  // the triggering effect has a mode colour (keywordModeColor).
  debuff: {
    flashColor: "rgba(224, 85, 85, 0.35)",
    particleColor: "#e05555",
    textColor: "#e05555",
    format: (evt: DamageEvent) => evt.label ?? String(evt.amount),
  },
  shield: {
    flashColor: "rgba(250, 204, 21, 0.3)",
    particleColor: "#facc15",
    textColor: "#facc15",
    format: () => "🛡",
  },
  poison: {
    flashColor: "rgba(34, 197, 94, 0.4)",
    particleColor: "#22c55e",
    textColor: "#22c55e",
    format: (evt: DamageEvent) => evt.label ?? `☠ -${evt.amount}`,
  },
  dodge: {
    flashColor: "rgba(147, 197, 253, 0.3)",
    particleColor: "#93c5fd",
    textColor: "#93c5fd",
    format: (evt: DamageEvent) => evt.label ?? "💨 Esquive !",
  },
  paralyze: {
    flashColor: "rgba(139, 92, 246, 0.4)",
    particleColor: "#a78bfa",
    textColor: "#8b5cf6",
    format: (evt: DamageEvent) => evt.label ?? "⛓️ Paralysie",
  },
  resurrect: {
    flashColor: "rgba(250, 204, 21, 0.4)",
    particleColor: "#fde68a",
    textColor: "#fbbf24",
    format: (evt: DamageEvent) => evt.label ?? "✨ Résurrection",
  },
  transform: {
    flashColor: "rgba(168, 85, 247, 0.4)",
    particleColor: "#c084fc",
    textColor: "#a855f7",
    format: (evt: DamageEvent) => evt.label ?? "🔮 Transformation",
  },
  // Capability acquired (keyword granted at runtime) — arcane amethyst/gold.
  empower: {
    flashColor: "rgba(168, 85, 247, 0.38)",
    particleColor: "#c084fc",
    textColor: "#d8b4fe",
    format: (evt: DamageEvent) => evt.label ?? "✦ Capacité",
  },
};

function ShieldPopup({ event }: { event: DamageEvent }) {
  const { particleColor } = config.shield;

  return (
    <motion.div
      style={{
        position: "absolute",
        left: event.x,
        top: event.y,
        transform: "translate(-50%, -50%)",
        pointerEvents: "none",
      }}
      initial={{ opacity: 1 }}
      animate={{ opacity: 0 }}
      transition={{ duration: lent(2.5), ease: "easeOut" }}
    >
      {/* Shield glow ring */}
      <motion.div
        style={{
          position: "absolute",
          left: -40,
          top: -40,
          width: 80,
          height: 80,
          borderRadius: "50%",
          border: "3px solid rgba(250, 204, 21, 0.8)",
          boxShadow: "0 0 20px rgba(250, 204, 21, 0.5), inset 0 0 20px rgba(250, 204, 21, 0.2)",
          pointerEvents: "none",
        }}
        initial={{ scale: 0.3, opacity: 1 }}
        animate={{ scale: 1.8, opacity: 0 }}
        transition={{ duration: lent(1.2), ease: "easeOut" }}
      />

      {/* Inner shield flash */}
      <motion.div
        style={{
          position: "absolute",
          left: -30,
          top: -30,
          width: 60,
          height: 60,
          borderRadius: "50%",
          background: "radial-gradient(circle, rgba(250, 204, 21, 0.6) 0%, rgba(250, 204, 21, 0) 70%)",
          pointerEvents: "none",
        }}
        initial={{ scale: 0.5, opacity: 1 }}
        animate={{ scale: 2, opacity: 0 }}
        transition={{ duration: lent(0.8) }}
      />

      {/* Rising sparkle particles */}
      {[...Array(10)].map((_, i) => {
        const angle = (i / 10) * Math.PI * 2;
        const radius = 20 + Math.random() * 15;
        const dx = Math.cos(angle) * radius;
        const dy = Math.sin(angle) * radius - 10;
        return (
          <motion.div
            key={i}
            style={{
              position: "absolute",
              width: 4,
              height: 4,
              borderRadius: "50%",
              background: particleColor,
              left: -2,
              top: -2,
              boxShadow: `0 0 8px ${particleColor}`,
              pointerEvents: "none",
            }}
            initial={{ x: 0, y: 0, opacity: 1, scale: 1 }}
            animate={{ x: dx, y: dy, opacity: 0, scale: 0 }}
            transition={{ duration: lent(0.8 + Math.random() * 0.4), ease: "easeOut", delay: lent(i * 0.03) }}
          />
        );
      })}

      {/* Shield icon */}
      <motion.span
        style={{
          position: "absolute",
          left: "50%",
          top: "50%",
          transform: "translate(-50%, -50%)",
          fontSize: "2.5rem",
          pointerEvents: "none",
          filter: "drop-shadow(0 0 12px rgba(250, 204, 21, 0.8))",
        }}
        initial={{ scale: 2, opacity: 1 }}
        animate={{ scale: 1, opacity: 0 }}
        transition={{ duration: lent(2.2), ease: "easeOut" }}
      >
        🛡️
      </motion.span>

      {/* Label */}
      <motion.span
        style={{
          position: "absolute",
          left: "50%",
          top: "50%",
          transform: "translate(-50%, -50%)",
          fontSize: "0.75rem",
          fontWeight: 800,
          color: "#facc15",
          textShadow: "0 0 8px rgba(250, 204, 21, 0.8), 0 1px 2px #000",
          whiteSpace: "nowrap",
          pointerEvents: "none",
        }}
        initial={{ y: 20, opacity: 1 }}
        animate={{ y: -40, opacity: 0 }}
        transition={{ duration: lent(2.0), ease: "easeOut", delay: lent(0.2) }}
      >
        {event.label ?? "Divine Shield"}
      </motion.span>
    </motion.div>
  );
}

function PoisonPopup({ event }: { event: DamageEvent }) {
  const { particleColor, textColor, format } = config.poison;

  return (
    <motion.div
      style={{
        position: "absolute",
        left: event.x,
        top: event.y,
        transform: "translate(-50%, -50%)",
        pointerEvents: "none",
      }}
      initial={{ opacity: 1 }}
      animate={{ opacity: 0 }}
      transition={{ duration: lent(2.5), ease: "easeOut" }}
    >
      {/* Poison cloud */}
      <motion.div
        style={{
          position: "absolute",
          left: -35,
          top: -35,
          width: 70,
          height: 70,
          borderRadius: "50%",
          background: "radial-gradient(circle, rgba(34, 197, 94, 0.5) 0%, rgba(34, 197, 94, 0) 70%)",
          pointerEvents: "none",
        }}
        initial={{ scale: 0.5, opacity: 1 }}
        animate={{ scale: 2, opacity: 0 }}
        transition={{ duration: lent(1.2), ease: "easeOut" }}
      />

      {/* Dripping particles */}
      {[...Array(8)].map((_, i) => {
        const xSpread = (Math.random() - 0.5) * 30;
        const yEnd = 20 + Math.random() * 30;
        return (
          <motion.div
            key={i}
            style={{
              position: "absolute",
              width: 5,
              height: 8,
              borderRadius: "50%",
              background: particleColor,
              left: -2.5,
              top: -4,
              boxShadow: `0 0 6px ${particleColor}`,
              pointerEvents: "none",
            }}
            initial={{ x: 0, y: 0, opacity: 1, scale: 1 }}
            animate={{ x: xSpread, y: yEnd, opacity: 0, scale: 0.5 }}
            transition={{ duration: lent(0.8 + Math.random() * 0.4), ease: "easeIn", delay: lent(i * 0.05) }}
          />
        );
      })}

      {/* Text */}
      <motion.span
        style={{
          position: "absolute",
          left: "50%",
          top: "50%",
          transform: "translate(-50%, -50%)",
          fontSize: "1.5rem",
          fontWeight: 900,
          color: textColor,
          textShadow: `0 0 8px ${textColor}, 0 1px 2px #000`,
          whiteSpace: "nowrap",
          pointerEvents: "none",
        }}
        initial={{ y: 0, scale: 1.5, opacity: 1 }}
        animate={{ y: -32, scale: 1, opacity: 0 }}
        transition={{ duration: lent(2.4), ease: "easeOut" }}
      >
        {format(event)}
      </motion.span>
    </motion.div>
  );
}

function DamagePopup({ event }: { event: DamageEvent }) {
  const { textColor, format } = config.damage;
  // The shockwave ring, impact cross, debris AND the impact glow all live on the
  // additive Canvas layer (ImpactFxLayer) — far denser/glowier than DOM. The DOM
  // popup owns ONLY the NUMBER (with a "crit" treatment on big hits). It used to
  // also draw a radial flash here, but that stacked a second, flatter glow on
  // top of the Canvas shockwave at the same point — muddy. Canvas owns the glow.
  const big = isBigHit(event.amount);
  // Palier « énorme » (≥ 6) : chiffre encore plus gros, tenu plus longtemps à
  // sa taille de pointe, et un éclair plein écran centré sur l'impact.
  const huge = isHugeHit(event.amount);

  return (
    <>
    {huge && (
      <motion.div
        style={{
          position: "fixed",
          inset: 0,
          pointerEvents: "none",
          background: `radial-gradient(circle at ${event.x}px ${event.y}px, rgba(255,244,214,0.85) 0%, rgba(255,120,60,0.4) 22%, rgba(180,20,20,0.16) 50%, transparent 75%)`,
        }}
        initial={{ opacity: 0 }}
        animate={{ opacity: [0, 1, 0] }}
        transition={{ duration: lent(0.55), times: [0, 0.14, 1], ease: "easeOut" }}
      />
    )}
    <motion.div
      style={{
        position: "absolute",
        left: event.x,
        top: event.y,
        transform: "translate(-50%, -50%)",
        pointerEvents: "none",
      }}
      initial={{ opacity: 1 }}
      animate={{ opacity: 0 }}
      transition={{ duration: lent(3.5), ease: "easeOut" }}
    >
      {/* Damage number — punchy impact-frame, crit styling on big hits */}
      <motion.span
        style={{
          position: "absolute",
          left: "50%",
          top: "50%",
          transform: "translate(-50%, -50%)",
          fontSize: huge ? "4.6rem" : big ? "3.4rem" : "2.4rem",
          fontWeight: 900,
          color: big ? "#fff3d6" : textColor,
          // Dual-offset chromatic shadows give a punchy, slightly aberrated
          // edge; big hits add a gold rim + heavier red bloom.
          textShadow: big
            ? `0 0 4px #fff, 0 0 18px ${textColor}, 0 0 34px ${textColor}, 2px 0 0 #ff3b3b, -2px 0 0 #36d6ff, 0 3px 4px #000`
            : `0 0 14px ${textColor}, 0 0 24px ${textColor}aa, 1px 0 0 #ff6b6b88, -1px 0 0 #36d6ff66, 0 2px 3px #000`,
          WebkitTextStroke: big ? "1px rgba(255,210,120,0.9)" : "0",
          fontFamily: "'Cinzel', serif",
          whiteSpace: "nowrap",
          pointerEvents: "none",
          letterSpacing: "0.02em",
        }}
        initial={{ y: 10, scale: 0.2, opacity: 0, rotate: -12 }}
        animate={{
          y: [10, -6, -6, -52],
          scale: huge ? [0.2, 2.9, 2, 1.4] : big ? [0.2, 2.4, 1.8, 1.3] : [0.2, 1.9, 1.6, 1.2],
          opacity: [0, 1, 1, 0],
          rotate: [-12, huge ? 8 : big ? 5 : 4, 0, 0],
        }}
        transition={{
          duration: lent(3.5),
          times: [0, 0.12, 0.75, 1],
          ease: ["backOut", "easeOut", "easeIn"],
        }}
      >
        {big ? `${format(event)}!` : format(event)}
      </motion.span>
    </motion.div>
    </>
  );
}

function EventPopup({ event: brut }: { event: DamageEvent }) {
  const event = useEvenementPlace(brut);
  if (event.x < -9000) return null;

  const type = event.type ?? "damage";

  if (type === "shield") {
    return <ShieldPopup event={event} />;
  }

  if (type === "poison") {
    return <PoisonPopup event={event} />;
  }

  if (type === "damage") {
    return <DamagePopup event={event} />;
  }

  const { flashColor, particleColor, format } = config[type];
  const textColor = event.color ?? config[type].textColor;
  const isPositive = type === "heal" || type === "buff" || type === "dodge" || type === "paralyze" || type === "resurrect" || type === "transform" || type === "empower";
  // buff/empower already get their rising motes / arcane converge from the
  // Canvas layer (ImpactFxLayer). Rendering the DOM sparkle spray on top —
  // same colour family, same point — is literal duplication, so for those two
  // the DOM popup shows the number + flash only. Other types are Canvas-blind
  // and keep their DOM particles.
  const canvasOwnsParticles = type === "buff" || type === "empower";
  // Buff/empower popups (Commandement aura, Renforcement, granted keywords…)
  // often fire in batches when several allies are touched at once. Slow them
  // down so each `+1/+1` or capability label is readable, not strobing past.
  const slowMul = type === "buff" || type === "empower" ? 1.7 : 1;

  return (
    <motion.div
      style={{
        position: "absolute",
        left: event.x,
        top: event.y,
        transform: "translate(-50%, -50%)",
        pointerEvents: "none",
      }}
      initial={{ opacity: 1 }}
      animate={{ opacity: 0 }}
      transition={{ duration: lent(2.9 * slowMul), ease: "easeOut" }}
    >
      {/* Flash circle */}
      <motion.div
        style={{
          position: "absolute",
          left: -30,
          top: -30,
          width: 60,
          height: 60,
          borderRadius: "50%",
          background: flashColor,
          pointerEvents: "none",
        }}
        initial={{ scale: 0.5, opacity: 1 }}
        animate={{ scale: 1.5, opacity: 0 }}
        transition={{ duration: lent(0.6) }}
      />

      {/* Particles — skipped for buff/empower (Canvas owns those). */}
      {canvasOwnsParticles ? null : isPositive ? (
        // Rising sparkles for heal/buff
        [...Array(8)].map((_, i) => {
          const xSpread = (Math.random() - 0.5) * 40;
          const yEnd = -(20 + Math.random() * 30);
          return (
            <motion.div
              key={i}
              style={{
                position: "absolute",
                width: 5,
                height: 5,
                borderRadius: "50%",
                background: particleColor,
                left: -2.5,
                top: -2.5,
                boxShadow: `0 0 6px ${particleColor}`,
                pointerEvents: "none",
              }}
              initial={{ x: 0, y: 0, opacity: 1, scale: 1 }}
              animate={{ x: xSpread, y: yEnd, opacity: 0, scale: 0 }}
              transition={{ duration: lent((0.8 + Math.random() * 0.4) * slowMul), ease: "easeOut", delay: lent(i * 0.05 * slowMul) }}
            />
          );
        })
      ) : (
        // Burst particles for damage
        [...Array(6)].map((_, i) => {
          const angle = (i / 6) * Math.PI * 2;
          const dx = Math.cos(angle) * 24;
          const dy = Math.sin(angle) * 24;
          return (
            <motion.div
              key={i}
              style={{
                position: "absolute",
                width: 6,
                height: 6,
                borderRadius: "50%",
                background: particleColor,
                left: -3,
                top: -3,
                pointerEvents: "none",
              }}
              initial={{ x: 0, y: 0, opacity: 1, scale: 1 }}
              animate={{ x: dx, y: dy, opacity: 0, scale: 0 }}
              transition={{ duration: lent(0.8), ease: "easeOut" }}
            />
          );
        })
      )}

      {/* Number */}
      <motion.span
        style={{
          position: "absolute",
          left: "50%",
          top: "50%",
          transform: "translate(-50%, -50%)",
          fontSize: "1.5rem",
          fontWeight: 900,
          color: textColor,
          textShadow: `0 0 8px ${textColor}, 0 1px 2px #000`,
          whiteSpace: "nowrap",
          pointerEvents: "none",
        }}
        initial={{ y: 0, scale: 1.5, opacity: 1 }}
        animate={{ y: isPositive ? -36 : -32, scale: 1, opacity: 0 }}
        transition={{ duration: lent(2.8 * slowMul), ease: "easeOut" }}
      >
        {format(event)}
      </motion.span>
    </motion.div>
  );
}
