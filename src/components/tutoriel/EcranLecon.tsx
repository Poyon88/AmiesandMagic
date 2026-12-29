"use client";

// Une leçon en cours : le vrai plateau, l'ordinateur, et le mentor par-dessus.
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { motion } from "framer-motion";
import GameBoard, { type SoloBoard } from "@/components/game/GameBoard";
import { useCardText } from "@/components/game/CardTextProvider";
import { BOT_ID } from "@/lib/solo/acces";
import { useAdversaireOrdinateur } from "@/lib/solo/useAdversaireOrdinateur";
import type { InstallationLecon } from "@/lib/tutoriel/installation";
import EssenceIcon from "@/components/shared/EssenceIcon";
import { SOMMAIRE, estEcrite } from "@/lib/tutoriel/sommaire";
import { avec, remplir, traduit } from "@/lib/tutoriel/textes";
import type { Lecon } from "@/lib/tutoriel/types";
import { useLecon } from "@/lib/tutoriel/useLecon";
import AideMemoire from "./AideMemoire";
import BulleMentor from "./BulleMentor";
import { useHabillage } from "./useHabillage";

const CINZEL = "var(--font-cinzel), 'Cinzel', serif";

interface Props {
  lecon: Lecon;
  inst: InstallationLecon;
  onRejouer: () => void;
  onQuitter: () => void;
}

export default function EcranLecon({ lecon, inst, onRejouer, onQuitter }: Props) {
  const t = useTranslations();
  const { localizeName } = useCardText();
  const cours = useLecon(lecon, inst.cartes, inst.joueurId, BOT_ID);
  useAdversaireOrdinateur(BOT_ID, 1, cours.dictes);
  // Indices déjà demandés, pour l'étape où ils l'ont été.
  const [vus, setVus] = useState({ rang: 0, n: 0 });
  const indices = vus.rang === cours.rang ? vus.n : 0;
  const h = useHabillage();
  // Objectif atteint : on le déclare au serveur, qui inscrit la leçon et verse
  // la récompense si c'est la première fois. Un échec réseau ne gâche pas
  // l'écran de fin : la leçon pourra être rejouée.
  const [essence, setEssence] = useState<number | null>(null);
  const reussie = cours.issue === "reussie";
  useEffect(() => {
    if (!reussie) return;
    let annule = false;
    fetch("/api/tutoriel/terminer", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ leconId: lecon.id }) })
      .then((r) => (r.ok ? r.json() : null))
      .then((r: { essence?: number } | null) => { if (!annule && r?.essence) setEssence(r.essence); })
      .catch(() => {});
    return () => { annule = true; };
  }, [reussie, lecon.id]);
  const [aide, setAide] = useState(false);
  const suivante = SOMMAIRE[SOMMAIRE.findIndex((e) => e.id === lecon.id) + 1];
  const pouvoir = inst.heros.joueur;
  // Le texte du pouvoir vient de la fiche du héros : on lui assure un point final.
  const pouvoirTexte = (pouvoir?.powerDescription ?? "").trim().replace(/([^.!?…])$/, "$1.");
  const valeurs = {
    salut: traduit(t, `saluts.${inst.alliance}`, inst.mentor.salut), mentor: inst.mentor.nom,
    pouvoir: pouvoir?.powerName ?? "", pouvoirCout: String(pouvoir?.powerCost ?? 0), pouvoirTexte,
  };
  const dire = (cle: string, fr: string) => remplir(traduit(t, `${lecon.id}.${cle}`, fr), valeurs, inst.cartes, localizeName);

  const solo: SoloBoard = { adversaire: "", onRejouer, onQuitter, lecon: true };
  const { etape } = cours;
  const listeIndices = etape?.type === "exercice" ? etape.indices ?? [] : [];

  return (
    <>
      <GameBoard opponentMulliganRevealDone solo={solo} />
      {cours.issue === "en-cours" && etape && (
        <BulleMentor
          etape={etape}
          texte={dire(etape.id, etape.texte)}
          indice={indices > 0 ? dire(`${etape.id}_indice${indices}`, listeIndices[indices - 1]) : null}
          rang={cours.rang}
          total={lecon.etapes.length}
          mentor={inst.mentor}
          joueurId={inst.joueurId}
          cartes={inst.cartes}
          refus={cours.refus}
          onSuivant={cours.suivant}
          onIndice={indices < listeIndices.length ? () => setVus({ rang: cours.rang, n: indices + 1 }) : undefined}
          onQuitter={onQuitter}
          onAide={() => setAide(true)}
          libelles={h}
        />
      )}
      {aide && <AideMemoire onFermer={() => setAide(false)} />}
      {cours.issue !== "en-cours" && (
        <motion.div
          role="dialog"
          className="fixed inset-0 flex items-center justify-center px-4"
          style={{ zIndex: 90, background: "rgba(4, 6, 12, 0.78)" }}
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.4 }}
        >
          <div
            className="flex w-full max-w-xl flex-col items-center rounded-xl px-6 py-7 text-center"
            style={{ background: "linear-gradient(180deg, var(--am-bg-3), var(--am-bg-0))", border: "1px solid var(--am-gold)", boxShadow: "0 18px 50px rgba(0,0,0,0.75)" }}
          >
            <div className="overflow-hidden rounded-full" style={{ width: 84, height: 84, border: "2px solid var(--am-gold)" }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {inst.mentor.portrait && <img src={inst.mentor.portrait} alt="" className="h-full w-full object-cover" />}
            </div>
            <h2 className="mt-4" style={{ fontFamily: CINZEL, fontWeight: 700, fontSize: "clamp(1.3rem, 3vw, 1.9rem)", letterSpacing: "0.08em", color: "var(--am-gold-bright)" }}>
              {reussie ? h.reussie : h.perdue}
            </h2>
            <p className="mt-1 text-[13px] uppercase tracking-widest text-am-ink/60">{traduit(t, `${lecon.id}.titre`, lecon.titre)}</p>
            <p className="mt-4 text-[15px] leading-relaxed text-am-ink">
              {reussie ? dire("conclusion", lecon.conclusion) : h.perdueTexte}
            </p>
            {reussie && essence != null && (
              <p className="mt-4 inline-flex items-center gap-2 rounded-full border border-am-gold/50 px-4 py-1.5 text-[15px] font-semibold text-am-gold-bright">
                <EssenceIcon size={18} />{avec(h.essenceGagnee, { n: essence })}
              </p>
            )}
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <button onClick={onRejouer} className={`am-btn cursor-pointer px-4 py-2 text-sm ${reussie ? "am-btn-ghost" : "am-btn-gold"}`}>{h.rejouer}</button>
              {reussie && suivante && estEcrite(suivante.id) ? (
                <>
                  <button onClick={onQuitter} className="am-btn am-btn-ghost cursor-pointer px-4 py-2 text-sm">{h.sommaire}</button>
                  <a href={`/tutoriel/lecon/${suivante.id}`} className="am-btn am-btn-gold px-4 py-2 text-sm">{h.suivante}</a>
                </>
              ) : (
                <button onClick={onQuitter} className={`am-btn cursor-pointer px-4 py-2 text-sm ${reussie ? "am-btn-gold" : "am-btn-ghost"}`}>{h.sommaire}</button>
              )}
            </div>
          </div>
        </motion.div>
      )}
    </>
  );
}
