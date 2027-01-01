"use client";

// DISCIPLINE — le moment où le rang tient. La capacité ne donne son +X/+Y que
// si tous les coûts du plateau partagent la même parité : sans animation, le
// bonus tombait comme n'importe quel autre et rien ne disait POURQUOI il était
// tombé (ni, les autres fois, pourquoi il ne tombait pas).
//
// Deux temps, dans l'ordre où la règle se lit :
//   1. la revue — chaque unité du rang se met au garde-à-vous, de gauche à
//      droite (un cadre bleu qui claque, un chevron qui monte) ;
//   2. la récompense — l'unité renforcée reçoit l'insigne de la capacité.
// Le chiffre du bonus reste l'affaire du popup « +X/+Y » habituel.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "framer-motion";
import type { DisciplineEvent } from "@/lib/store/gameStore";
import { findInstanceEl, overlayRect, lent } from "@/lib/fx/overlayMotion";
import { KEYWORD_SYMBOLS } from "@/lib/game/keyword-labels";
import KeywordIcon from "@/components/shared/KeywordIcon";

/** Même bleu que le halo de seuil de Discipline (threshold-glow). */
const TEINTE = "96, 165, 250";
const PAS_REVUE = 0.07;   // s entre deux unités du rang
const DUREE_UNITE = 0.55; // s du garde-à-vous d'une unité
const DUREE_INSIGNE = 0.9;

interface Place { id: string; left: number; top: number; width: number; height: number; renforcee: boolean }

function prefereMoinsDeMouvement(): boolean {
  try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; }
}

export default function DisciplineOverlay({ event, onComplete }: { event: DisciplineEvent | null; onComplete: () => void }) {
  const [mounted, setMounted] = useState(false);
  const [scene, setScene] = useState<{ cle: number; places: Place[]; sobre: boolean } | null>(null);
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    // Pas de remise à zéro quand l'événement s'efface : le rendu n'affiche une
    // scène que si elle porte l'horodatage de l'événement courant.
    if (!event) return;
    // Une image de délai : l'événement arrive avec l'état d'impact, et une
    // unité qui vient d'être posée n'est mesurable qu'une fois peinte.
    const raf = requestAnimationFrame(() => {
      const vues = new Map<string, Place>();
      for (const g of event.groupes) {
        for (const id of [...g.unitIds, ...g.beneficiaryIds]) {
          const el = findInstanceEl(id);
          if (!el) continue;
          const r = overlayRect(el);
          const dejaRenforcee = vues.get(id)?.renforcee ?? false;
          vues.set(id, { id, ...r, renforcee: dejaRenforcee || g.beneficiaryIds.includes(id) });
        }
      }
      const places = [...vues.values()].sort((a, b) => a.left - b.left);
      setScene({ cle: event.timestamp, places, sobre: prefereMoinsDeMouvement() });
    });
    return () => cancelAnimationFrame(raf);
  }, [event]);

  useEffect(() => {
    if (!event) return;
    const rang = event.groupes.reduce((n, g) => Math.max(n, g.unitIds.length), 1);
    const total = lent((rang * PAS_REVUE + DUREE_UNITE + DUREE_INSIGNE) * 1000) + 250;
    const timer = setTimeout(onComplete, total);
    return () => clearTimeout(timer);
  }, [event, onComplete]);

  if (!mounted) return null;

  const finRevue = scene ? lent(scene.places.length * PAS_REVUE + DUREE_UNITE * 0.5) : 0;

  return createPortal(
    <AnimatePresence>
      {event && scene && scene.cle === event.timestamp && (
        <motion.div
          key={scene.cle}
          style={{ position: "fixed", inset: 0, pointerEvents: "none", zIndex: 92 }}
          initial={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: lent(0.2) }}
        >
          {scene.places.map((p, i) => {
            const delai = scene.sobre ? 0 : lent(i * PAS_REVUE);
            const rayon = Math.max(6, p.width * 0.06);
            const chevron = Math.max(14, p.width * 0.2);
            return (
              <div key={p.id} style={{ position: "absolute", left: p.left, top: p.top, width: p.width, height: p.height }}>
                {/* Garde-à-vous : le cadre claque, un peu plus large que la carte. */}
                <motion.div
                  style={{
                    position: "absolute", inset: -3, borderRadius: rayon,
                    border: `2px solid rgba(${TEINTE}, 0.95)`,
                    boxShadow: `0 0 14px rgba(${TEINTE}, 0.75), inset 0 0 12px rgba(${TEINTE}, 0.35)`,
                  }}
                  initial={{ opacity: 0, scale: scene.sobre ? 1 : 1.08 }}
                  animate={{ opacity: [0, 1, 0.85, 0], scale: 1 }}
                  transition={{ duration: lent(DUREE_UNITE), times: [0, 0.2, 0.6, 1], ease: "easeOut", delay: delai }}
                />
                {/* Chevron de grade qui monte le long de la carte. */}
                {!scene.sobre && (
                  <motion.svg
                    width={chevron} height={chevron} viewBox="0 0 24 24"
                    style={{
                      position: "absolute", left: (p.width - chevron) / 2, bottom: p.height * 0.18,
                      filter: `drop-shadow(0 0 6px rgba(${TEINTE}, 1)) drop-shadow(0 1px 2px rgba(0,0,0,0.9))`,
                    }}
                    initial={{ opacity: 0, y: p.height * 0.12 }}
                    animate={{ opacity: [0, 1, 1, 0], y: [p.height * 0.12, 0, -p.height * 0.08, -p.height * 0.22] }}
                    transition={{ duration: lent(DUREE_UNITE), times: [0, 0.25, 0.65, 1], ease: "easeOut", delay: delai }}
                  >
                    <path d="M4 14 L12 6 L20 14" fill="none" stroke={`rgb(${TEINTE})`} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                    <path d="M4 20 L12 12 L20 20" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                  </motion.svg>
                )}
                {/* Récompense : lueur et insigne sur l'unité renforcée, une fois la revue passée. */}
                {p.renforcee && (
                  <>
                    <motion.div
                      style={{
                        position: "absolute", inset: -6, borderRadius: rayon + 3,
                        border: `3px solid rgba(255, 255, 255, 0.95)`,
                        boxShadow: `0 0 26px rgba(${TEINTE}, 1), 0 0 52px rgba(${TEINTE}, 0.55), inset 0 0 22px rgba(${TEINTE}, 0.6)`,
                      }}
                      initial={{ opacity: 0, scale: scene.sobre ? 1 : 1.14 }}
                      animate={{ opacity: [0, 1, 0.9, 0], scale: 1 }}
                      transition={{ duration: lent(DUREE_INSIGNE), times: [0, 0.18, 0.65, 1], ease: "easeOut", delay: finRevue }}
                    />
                    <motion.div
                      style={{
                        position: "absolute", left: "50%", top: p.height * 0.3, marginLeft: -p.width * 0.19,
                        width: p.width * 0.38, height: p.width * 0.38,
                        display: "flex", alignItems: "center", justifyContent: "center",
                        filter: `drop-shadow(0 0 10px rgba(${TEINTE}, 1)) drop-shadow(0 2px 4px rgba(0,0,0,0.9))`,
                      }}
                      initial={{ opacity: 0, scale: scene.sobre ? 1 : 0.3 }}
                      animate={scene.sobre
                        ? { opacity: [0, 1, 1, 0] }
                        : { opacity: [0, 1, 1, 0], scale: [0.3, 1.25, 1, 0.9], y: [0, 0, 0, -p.height * 0.1] }}
                      transition={{ duration: lent(DUREE_INSIGNE), times: [0, 0.22, 0.7, 1], ease: "easeOut", delay: finRevue }}
                    >
                      <KeywordIcon symbol={KEYWORD_SYMBOLS.discipline} keyword="discipline" size={Math.round(p.width * 0.38)} />
                    </motion.div>
                  </>
                )}
              </div>
            );
          })}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
