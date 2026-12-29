"use client";

// ALERTE D'INACTIVITÉ — le joueur actif n'a rien joué depuis deux tours : s'il
// laisse encore filer celui-ci jusqu'au chrono, il perd la partie (règle
// d'inactivité, cf. engine `forfaitPourInactivite`). Affichée dès le DÉBUT de ce
// tour, pas à l'échéance : quelqu'un qui revient devant son écran doit avoir le
// temps de lire et de jouer. Elle se durcit dans les dernières secondes.
//
// L'adversaire voit le pendant : il sait pourquoi la partie va peut-être
// s'arrêter. Purement informatif, ne capte aucun clic.
import { useEffect, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { useTranslations } from "next-intl";
import { TURN_TIMER_SECONDS } from "@/lib/game/constants";

/** Dernières secondes du tour : l'alerte passe au rouge et bat. */
const SEUIL_URGENT_S = 20;

export default function AlerteInactivite({ pourMoi, debutDuTour, duree = TURN_TIMER_SECONDS }: { pourMoi: boolean; debutDuTour: number; duree?: number }) {
  const t = useTranslations("game");
  const sobre = useReducedMotion();
  const [reste, setReste] = useState(duree);
  useEffect(() => {
    const lire = () => setReste(Math.max(0, duree - Math.floor((Date.now() - debutDuTour) / 1000)));
    lire();
    const id = setInterval(lire, 1000);
    return () => clearInterval(id);
  }, [debutDuTour, duree]);
  const urgent = pourMoi && reste <= SEUIL_URGENT_S;
  const lueur = urgent ? "220, 38, 38" : pourMoi ? "245, 158, 11" : "148, 163, 184";

  return (
    <div className="pointer-events-none fixed inset-x-0 z-[49] flex justify-center px-4" style={{ top: "22%" }}>
      <motion.div
        role={pourMoi ? "alert" : "status"}
        initial={{ opacity: 0, y: -10 }}
        animate={urgent && !sobre ? { opacity: 1, y: 0, scale: [1, 1.03, 1] } : { opacity: 1, y: 0, scale: 1 }}
        transition={urgent && !sobre ? { scale: { duration: 0.9, repeat: Infinity }, opacity: { duration: 0.25 } } : { duration: 0.25 }}
        style={{
          maxWidth: 560, padding: "12px 18px", borderRadius: 10, textAlign: "center",
          fontFamily: "var(--font-cinzel), 'Cinzel', serif", fontWeight: 700, lineHeight: 1.35,
          fontSize: pourMoi ? 15 : 13, color: "#fff",
          background: "rgba(10, 9, 18, 0.92)",
          border: `1px solid rgba(${lueur}, 0.85)`,
          boxShadow: `0 0 22px rgba(${lueur}, 0.55), 0 8px 22px rgba(0,0,0,0.7)`,
        }}
      >
        {pourMoi ? (urgent ? t("inactivity_warning_urgent") : t("inactivity_warning")) : t("inactivity_opponent")}
      </motion.div>
    </div>
  );
}
