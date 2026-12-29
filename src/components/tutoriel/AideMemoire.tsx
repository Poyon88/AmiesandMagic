"use client";

// AIDE-MÉMOIRE « Icônes et signes » — ouvrable depuis une leçon et depuis le
// sommaire. Passe DEVANT la fiche de carte du plateau (z 80).
import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { keywordModeColor } from "@/lib/game/keyword-labels";
import { DECLENCHEURS, SIGNES } from "@/lib/tutoriel/aide-memoire";
import { traduit } from "@/lib/tutoriel/textes";
import { useHabillage } from "./useHabillage";

const CINZEL = "var(--font-cinzel), 'Cinzel', serif";

export default function AideMemoire({ onFermer }: { onFermer: () => void }) {
  const t = useTranslations();
  const h = useHabillage();
  useEffect(() => {
    const touche = (e: KeyboardEvent) => { if (e.key === "Escape") onFermer(); };
    window.addEventListener("keydown", touche);
    return () => window.removeEventListener("keydown", touche);
  }, [onFermer]);

  return (
    <div role="dialog" aria-modal="true" aria-label={h.aideMemoire} className="fixed inset-0 flex items-center justify-center p-4" style={{ zIndex: 95, background: "rgba(4, 6, 12, 0.8)" }} onClick={onFermer}>
      <div
        className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-xl px-5 py-5 md:px-7"
        style={{ background: "linear-gradient(180deg, var(--am-bg-3), var(--am-bg-0))", border: "1px solid var(--am-gold)", boxShadow: "0 18px 50px rgba(0,0,0,0.75)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <h2 style={{ fontFamily: CINZEL, fontWeight: 700, fontSize: "1.35rem", letterSpacing: "0.06em", color: "var(--am-gold-bright)" }}>{h.aideMemoire}</h2>
          <button onClick={onFermer} className="am-btn am-btn-ghost cursor-pointer px-3 py-1 text-sm">{h.fermer}</button>
        </div>
        <div className="mt-4 grid gap-6 md:grid-cols-2">
          <section>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-widest text-am-ink/60">{h.aideCouleurs}</h3>
            <ul className="space-y-2">
              {DECLENCHEURS.map((d) => (
                <li key={d.id} className="flex items-start gap-3 text-[14px] leading-snug text-am-ink">
                  <span aria-hidden className="mt-0.5 h-4 w-4 shrink-0 rounded-full border border-white/30" style={{ background: keywordModeColor(d.mode) ?? "#ffffff" }} />
                  <span><strong>{traduit(t, `aide.couleur.${d.id}`, d.couleur)}</strong> — {traduit(t, `aide.quand.${d.id}`, d.quand)}</span>
                </li>
              ))}
            </ul>
          </section>
          <section>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-widest text-am-ink/60">{h.aideSignes}</h3>
            <ul className="space-y-2">
              {SIGNES.map((s) => (
                <li key={s.id} className="flex items-start gap-3 text-[14px] leading-snug text-am-ink">
                  <span aria-hidden className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-am-gold/50 text-[13px] font-bold text-am-gold-bright">{s.signe}</span>
                  <span>{traduit(t, `aide.signe.${s.id}`, s.sens)}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
