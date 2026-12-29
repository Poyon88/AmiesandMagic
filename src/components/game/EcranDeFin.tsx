"use client";

// ÉCRAN DE FIN — le verdict de la partie, à la hauteur de ce qui précède (le
// coup fatal) : victoire en or, rayons tournants et gerbes ; défaite en rouge
// sourd, sous une pluie de cendre. Le titre s'abat, puis les ornements et le
// bouton viennent à leur tour.

import { useEffect } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { useTranslations } from "next-intl";
import EssenceIcon from "@/components/shared/EssenceIcon";
import { emitImpact } from "@/lib/fx/impactFx";

const CINZEL = "var(--font-cinzel), 'Cinzel', serif";

/** Filet doré terminé par un losange, de part et d'autre du titre. */
function Filet({ couleur, sens }: { couleur: string; sens: 1 | -1 }) {
  return (
    <motion.span
      aria-hidden
      style={{
        display: "flex", alignItems: "center", gap: 10, flex: "none",
        flexDirection: sens === 1 ? "row" : "row-reverse",
        transformOrigin: sens === 1 ? "100% 50%" : "0% 50%",
      }}
      initial={{ scaleX: 0, opacity: 0 }}
      animate={{ scaleX: 1, opacity: 1 }}
      transition={{ duration: 0.6, delay: 0.55, ease: [0.16, 1, 0.3, 1] }}
    >
      <span style={{ width: "min(18vw, 220px)", height: 2, background: `linear-gradient(${sens === 1 ? 90 : 270}deg, transparent, ${couleur})` }} />
      <span style={{ width: 11, height: 11, transform: "rotate(45deg)", background: couleur, boxShadow: `0 0 12px ${couleur}` }} />
    </motion.span>
  );
}

/** Bouton en plaque dorée, dans la matière des bandeaux du plateau. */
function Plaque({ libelle, onClick, delai = 1.15 }: { libelle: string; onClick: () => void; delai?: number }) {
  return (
    <motion.button
      onClick={onClick}
      className="cursor-pointer"
      style={{
        marginTop: 40, padding: 3, borderRadius: 6, border: "none",
        background: "linear-gradient(180deg, var(--am-gold-bright) 0%, var(--am-gold) 35%, var(--am-gold-deep) 100%)",
        boxShadow: "0 10px 30px rgba(0,0,0,0.65), 0 0 22px rgba(216, 178, 90, 0.3)",
      }}
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      whileHover={{ scale: 1.05, filter: "brightness(1.15)" }}
      whileTap={{ scale: 0.97 }}
      transition={{ opacity: { duration: 0.5, delay: delai }, y: { duration: 0.5, delay: delai } }}
    >
      <span
        style={{
          display: "block", padding: "12px 38px", borderRadius: 4,
          background: "linear-gradient(180deg, var(--am-bg-3) 0%, var(--am-bg-1) 60%, var(--am-bg-0) 100%)",
          boxShadow: "inset 0 0 0 1px rgba(244, 224, 154, 0.22)",
          fontFamily: CINZEL, fontWeight: 700, fontSize: "clamp(0.95rem, 1.4vw, 1.15rem)",
          letterSpacing: "0.12em", textTransform: "uppercase", color: "var(--am-ink)",
        }}
      >
        {libelle}
      </span>
    </motion.button>
  );
}

interface Props {
  victoire: boolean;
  /** Essence gagnée par la première victoire du jour, s'il y en a. */
  essenceDuJour: number | null;
  /** Partie contre l'ordinateur : rejouer, revenir au choix de l'adversaire,
   *  ou retourner au menu principal. */
  solo?: { onRejouer: () => void; onQuitter: () => void } | null;
  /** La partie s'est terminée par la défaite par inactivité d'un joueur. */
  parInactivite?: boolean;
}

export default function EcranDeFin({ victoire, essenceDuJour, solo = null, parInactivite = false }: Props) {
  const t = useTranslations("game");
  const reduced = useReducedMotion();
  const couleur = victoire ? "#f4e09a" : "#c0392b";
  const lueur = victoire ? "244, 200, 90" : "170, 30, 30";

  // Particules : gerbes d'or échelonnées autour du titre pour une victoire,
  // cendre qui tombe du haut de l'écran pour une défaite. Cosmétique.
  useEffect(() => {
    if (reduced) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const L = window.innerWidth;
    const H = window.innerHeight;
    if (victoire) {
      for (let i = 0; i < 9; i++) {
        timers.push(setTimeout(() => {
          // Sur un anneau autour du centre : jamais sur le titre lui-même.
          const angle = Math.random() * Math.PI * 2;
          const rayon = 0.24 + Math.random() * 0.2;
          emitImpact({
            x: L / 2 + Math.cos(angle) * L * rayon,
            y: H / 2 + Math.sin(angle) * H * rayon * 0.9,
            amount: 0, type: "summon_unique", palier: 4, dirX: 0, dirY: 0, big: true,
          });
        }, 350 + i * 330));
      }
    } else {
      for (let i = 0; i < 8; i++) {
        timers.push(setTimeout(() => {
          emitImpact({
            x: L * (0.15 + Math.random() * 0.7), y: H * (0.1 + Math.random() * 0.25),
            amount: 0, type: "death", dirX: 0, dirY: 0, big: false,
          });
        }, 300 + i * 380));
      }
    }
    return () => { for (const x of timers) clearTimeout(x); };
  }, [victoire, reduced]);

  return (
    <motion.div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden"
      style={{
        background: `radial-gradient(ellipse at 50% 46%, rgba(${lueur}, 0.24) 0%, rgba(8,7,15,0.9) 46%, rgba(4,3,9,0.97) 100%)`,
      }}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.45, ease: "easeOut" }}
    >
      {/* Rayons tournants derrière le titre — la victoire seulement. */}
      {victoire && (
        <motion.div
          aria-hidden
          style={{
            position: "absolute", left: "50%", top: "46%", width: "150vmax", height: "150vmax",
            marginLeft: "-75vmax", marginTop: "-75vmax", borderRadius: "50%",
            background: `repeating-conic-gradient(from 0deg, rgba(${lueur}, 0.2) 0deg 5deg, transparent 5deg 18deg)`,
            WebkitMaskImage: "radial-gradient(circle, #000 0%, rgba(0,0,0,0.55) 22%, transparent 48%)",
            maskImage: "radial-gradient(circle, #000 0%, rgba(0,0,0,0.55) 22%, transparent 48%)",
          }}
          initial={{ opacity: 0, rotate: 0, scale: 0.6 }}
          animate={reduced ? { opacity: 1, scale: 1 } : { opacity: 1, scale: 1, rotate: 360 }}
          transition={{
            opacity: { duration: 0.9, delay: 0.2 },
            scale: { duration: 0.9, delay: 0.2, ease: "easeOut" },
            rotate: { duration: 70, ease: "linear", repeat: Infinity },
          }}
        />
      )}

      <div className="relative flex flex-col items-center px-6 text-center">
        <div style={{ display: "flex", alignItems: "center", gap: "clamp(12px, 2.4vw, 34px)" }}>
          <Filet couleur={couleur} sens={1} />
          {/* Le verdict s'abat : immense, puis se pose. */}
          <motion.h1
            style={{
              fontFamily: CINZEL, fontWeight: 900, lineHeight: 1,
              fontSize: "clamp(3.2rem, 10vw, 8.5rem)", textTransform: "uppercase",
              color: couleur,
              WebkitTextStroke: victoire ? "1.5px rgba(120, 78, 12, 0.85)" : "1.5px rgba(40, 4, 4, 0.9)",
              textShadow: victoire
                ? `0 0 26px rgba(${lueur}, 0.9), 0 0 70px rgba(255, 150, 40, 0.55), 0 5px 0 rgba(70, 44, 6, 0.9), 0 12px 24px rgba(0,0,0,0.8)`
                : `0 0 30px rgba(${lueur}, 0.75), 0 5px 0 rgba(30, 2, 2, 0.95), 0 12px 24px rgba(0,0,0,0.85)`,
            }}
            initial={{ opacity: 0, scale: 3, letterSpacing: "0.4em" }}
            animate={{ opacity: 1, scale: [3, 0.94, 1.03, 1], letterSpacing: "0.08em" }}
            transition={{ duration: 0.7, delay: 0.1, times: [0, 0.55, 0.8, 1], ease: "easeOut" }}
          >
            {victoire ? t("end_victory") : t("end_defeat")}
          </motion.h1>
          <Filet couleur={couleur} sens={-1} />
        </div>

        {parInactivite && (
          <motion.p
            role="status"
            style={{ marginTop: 18, maxWidth: 520, fontFamily: CINZEL, fontSize: "clamp(0.9rem, 1.4vw, 1.1rem)", fontWeight: 600, color: "rgba(255,255,255,0.82)" }}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.7 }}
          >
            {victoire ? t("end_inactivity_win") : t("end_inactivity_loss")}
          </motion.p>
        )}

        {victoire && essenceDuJour != null && (
          <motion.p
            role="status"
            className="flex items-center justify-center gap-2"
            style={{ marginTop: 26, fontFamily: CINZEL, fontSize: "clamp(1rem, 1.7vw, 1.35rem)", fontWeight: 700, color: "#ddd6fe", textShadow: "0 0 14px rgba(167, 139, 250, 0.7)" }}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.95 }}
          >
            {t("daily_win_essence", { amount: essenceDuJour })}
            <EssenceIcon size={22} />
          </motion.p>
        )}

        {solo ? (
          <div className="flex flex-wrap items-center justify-center" style={{ gap: 18 }}>
            <Plaque libelle={t("solo_rejouer")} onClick={solo.onRejouer} />
            <Plaque libelle={t("solo_changer")} onClick={solo.onQuitter} delai={1.3} />
            {/* La sauvegarde locale est déjà effacée à la fin de la partie :
                rien à nettoyer avant de partir. */}
            <Plaque libelle={t("return_to_menu")} onClick={() => (window.location.href = "/")} delai={1.45} />
          </div>
        ) : (
          <Plaque libelle={t("return_to_menu")} onClick={() => (window.location.href = "/")} />
        )}
      </div>
    </motion.div>
  );
}
