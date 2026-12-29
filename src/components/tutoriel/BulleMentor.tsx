"use client";

// LA BULLE DU MENTOR — portrait, réplique, et un cadre lumineux autour de ce
// qu'il montre. Posée en `position: fixed` par-dessus le plateau, sans jamais
// recouvrir sa cible : cible en bas de l'écran → bulle en haut, et inversement.
import { useEffect, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { useBandeauVisible } from "@/components/game/bandeau-presence";
import { useGameStore } from "@/lib/store/gameStore";
import type { Card } from "@/lib/game/types";
import type { Etape } from "@/lib/tutoriel/types";
import { cadreDe, type Cadre } from "./ancres";

const CINZEL = "var(--font-cinzel), 'Cinzel', serif";
const MARGE = 8;
// Sous la fiche de carte du plateau (z 80) : ouverte, elle passe devant le
// voile et la bulle, et se lit sans gêne.

interface Props {
  etape: Etape;
  texte: string;
  indice?: string | null;
  rang: number;
  total: number;
  mentor: { nom: string; portrait: string | null };
  joueurId: string;
  cartes: Record<string, Card>;
  refus: number;
  onSuivant: () => void;
  onIndice?: () => void;
  onQuitter: () => void;
  libelles: { suivant: string; indice: string; quitter: string; aideMemoire: string };
  onAide: () => void;
}

function useCadre(etape: Etape, joueurId: string, cartes: Record<string, Card>): Cadre | null {
  const [cadre, setCadre] = useState<Cadre | null>(null);
  useEffect(() => {
    let image = 0;
    const mesurer = () => {
      const c = cadreDe(etape.ancre, useGameStore.getState().gameState, joueurId, cartes);
      setCadre((avant) => (avant && c && avant.x === c.x && avant.y === c.y && avant.l === c.l && avant.h === c.h ? avant : c));
      image = requestAnimationFrame(mesurer);
    };
    image = requestAnimationFrame(mesurer);
    return () => cancelAnimationFrame(image);
  }, [etape, joueurId, cartes]);
  return cadre;
}

export default function BulleMentor({ etape, texte, indice, rang, total, mentor, joueurId, cartes, refus, onSuivant, onIndice, onQuitter, onAide, libelles }: Props) {
  const cadre = useCadre(etape, joueurId, cartes);
  const sobre = useReducedMotion();
  // Le plateau n'est JAMAIS recouvert : même pendant que le mentor parle, le
  // joueur peut lire une carte (clic droit, appui long, survol). Ce sont les
  // actions de jeu que la leçon refuse alors (cf. `gardeAction`), pas les clics.
  // `libre` : le joueur a quelque chose à jouer — la bulle lui laisse sa main.
  // Exception : un choix que le jeu pose au joueur (cible d'une capacité qui se
  // déclenche) doit toujours pouvoir être fait, sans quoi la partie se fige.
  const choixEnAttente = useGameStore((s) => s.gameState?.pendingTriggers?.[0]?.controllerId === joueurId);
  const libre = etape.type === "geste" || etape.type === "exercice" || choixEnAttente;
  // Place de la bulle. Quand le joueur a la main (geste, exercice), elle se
  // tient en HAUT pour ne jamais cacher ses cartes — sauf si ce qu'elle montre
  // s'y trouve justement. Quand le mentor parle, elle se met à l'opposé de sa cible.
  const largeur = typeof window === "undefined" ? 0 : Math.min(window.innerWidth * 0.92, Math.max(560, window.innerWidth * 0.36));
  const milieu = typeof window === "undefined" ? 0 : window.innerWidth / 2;
  const cibleSousLaBulle = !!cadre && cadre.y < 170 && cadre.x < milieu + largeur / 2 && cadre.x + cadre.l > milieu - largeur / 2;
  // Le joueur a la main ET la cible est en haut : ni le haut ni le bas ne
  // conviennent, la bulle se range sur le bord gauche, à mi-hauteur.
  // Même repli quand un bandeau du plateau (coût à désigner, cible à choisir)
  // occupe le haut de l'écran : la bulle cacherait ses boutons OK / Annuler.
  const bandeau = useBandeauVisible();
  const enHaut = libre ? true : cadre ? cadre.y + cadre.h / 2 > window.innerHeight / 2 : false;
  const surLeCote = (libre && cibleSousLaBulle) || (bandeau && enHaut);

  return (
    <>
      {cadre && (
        <>
          {/* Voile troué autour de la cible. Un `clip-path` plutôt qu'une ombre
              portée géante, que Chrome ne dessine pas au-delà d'une certaine taille. */}
          <div
            aria-hidden
            className="pointer-events-none fixed inset-0"
            style={{
              zIndex: 70, background: `rgba(4, 6, 12, ${libre ? 0.3 : 0.55})`,
              clipPath: `path(evenodd, "M0 0H${window.innerWidth}V${window.innerHeight}H0Z M${cadre.x - MARGE} ${cadre.y - MARGE}h${cadre.l + 2 * MARGE}v${cadre.h + 2 * MARGE}h${-(cadre.l + 2 * MARGE)}Z")`,
            }}
          />
          <motion.div
            aria-hidden
            className="pointer-events-none fixed rounded-lg"
            style={{
              zIndex: 70, left: cadre.x - MARGE, top: cadre.y - MARGE, width: cadre.l + 2 * MARGE, height: cadre.h + 2 * MARGE,
              border: "2px solid var(--am-gold-bright)",
              boxShadow: "0 0 22px var(--am-gold-bright), inset 0 0 16px rgba(244, 224, 154, 0.3)",
            }}
            animate={sobre ? undefined : { opacity: [1, 0.6, 1] }}
            transition={{ duration: 1.6, repeat: Infinity, ease: "easeInOut" }}
          />
        </>
      )}
      <motion.div
        key={`${etape.id}-${surLeCote}`}
        role="dialog"
        aria-live="polite"
        className="fixed flex items-start gap-3 rounded-xl"
        style={{
          zIndex: 75, padding: "12px 14px",
          ...(surLeCote
            ? { left: "max(12px, env(safe-area-inset-left))", top: "36%", width: "min(30vw, 400px)" }
            : { left: "50%", width: "min(92vw, max(560px, 36vw))", ...(enHaut ? { top: "max(12px, env(safe-area-inset-top))" } : { bottom: "max(12px, env(safe-area-inset-bottom))" }) }),
          background: "linear-gradient(180deg, var(--am-bg-3) 0%, var(--am-bg-1) 70%, var(--am-bg-0) 100%)",
          border: "1px solid var(--am-gold)", boxShadow: "0 12px 34px rgba(0,0,0,0.7), inset 0 0 0 1px rgba(244, 224, 154, 0.15)",
        }}
        initial={{ opacity: 0, x: surLeCote ? 0 : "-50%", y: enHaut ? -10 : 10 }}
        animate={{ opacity: 1, x: surLeCote ? 0 : "-50%", y: 0 }}
        transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
      >
        <motion.div
          key={refus}
          className="flex w-full items-start gap-3"
          animate={refus > 0 && !sobre ? { x: [0, -6, 6, -4, 4, 0] } : undefined}
          transition={{ duration: 0.35 }}
        >
          <div
            className="shrink-0 overflow-hidden rounded-full"
            style={{ width: 56, height: 56, border: "2px solid var(--am-gold)", background: "var(--am-bg-0)" }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {mentor.portrait && <img src={mentor.portrait} alt="" className="h-full w-full object-cover" />}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-2">
              <span style={{ fontFamily: CINZEL, fontWeight: 700, fontSize: 13, letterSpacing: "0.06em", color: "var(--am-gold-bright)" }}>{mentor.nom}</span>
              <span className="text-[11px] text-am-ink/50">{rang + 1} / {total}</span>
            </div>
            <p className="mt-1 leading-snug text-am-ink" style={{ fontSize: "clamp(14px, 1vw, 19px)" }}>{texte}</p>
            {indice && <p className="mt-2 border-l-2 border-am-gold/60 pl-2 leading-snug text-am-ink/80" style={{ fontSize: "clamp(13px, 0.92vw, 17px)" }}>{indice}</p>}
            <div className="mt-2 flex items-center justify-between gap-2">
              <button onClick={onQuitter} className="cursor-pointer text-[12px] text-am-ink/50 underline-offset-2 hover:text-am-ink hover:underline">
                {libelles.quitter}
              </button>
              <div className="flex gap-2">
                <button onClick={onAide} className="am-btn am-btn-ghost cursor-pointer px-3 py-1 text-[13px]">{libelles.aideMemoire}</button>
                {onIndice && (
                  <button onClick={onIndice} className="am-btn am-btn-ghost cursor-pointer px-3 py-1 text-[13px]">{libelles.indice}</button>
                )}
                {etape.type === "bulle" && (
                  <button autoFocus onClick={onSuivant} className="am-btn am-btn-gold cursor-pointer px-4 py-1 text-[13px]">{libelles.suivant}</button>
                )}
              </div>
            </div>
          </div>
        </motion.div>
      </motion.div>
    </>
  );
}
