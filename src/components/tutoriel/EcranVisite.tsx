"use client";

// Une leçon SANS plateau : le mentor énonce, étape par étape, puis renvoie
// vers une page du jeu (le constructeur de deck).
import { useEffect, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import EssenceIcon from "@/components/shared/EssenceIcon";
import type { InstallationLecon } from "@/lib/tutoriel/installation";
import { avec, remplir, traduit } from "@/lib/tutoriel/textes";
import type { Lecon } from "@/lib/tutoriel/types";
import { useHabillage } from "./useHabillage";

const CINZEL = "var(--font-cinzel), 'Cinzel', serif";

export default function EcranVisite({ lecon, inst }: { lecon: Lecon; inst: InstallationLecon }) {
  const t = useTranslations();
  const h = useHabillage();
  const [rang, setRang] = useState(0);
  const [essence, setEssence] = useState<number | null>(null);
  const total = lecon.etapes.length;
  const fini = rang >= total;
  const valeurs = { salut: traduit(t, `saluts.${inst.alliance}`, inst.mentor.salut), mentor: inst.mentor.nom };
  const dire = (cle: string, fr: string) => remplir(traduit(t, `${lecon.id}.${cle}`, fr), valeurs, {}, () => "");

  // Arrivé au bout : la leçon est lue, on l'inscrit (récompense à la première fois).
  useEffect(() => {
    if (!fini) return;
    let annule = false;
    fetch("/api/tutoriel/terminer", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ leconId: lecon.id }) })
      .then((r) => (r.ok ? r.json() : null))
      .then((r: { essence?: number } | null) => { if (!annule && r?.essence) setEssence(r.essence); })
      .catch(() => {});
    return () => { annule = true; };
  }, [fini, lecon.id]);

  const etape = lecon.etapes[Math.min(rang, total - 1)];
  return (
    <main className="flex min-h-screen items-center justify-center bg-am-bg-0 px-4 py-10 text-am-ink">
      <div className="am-glass w-full max-w-2xl rounded-xl px-6 py-8 md:px-9">
        <p className="text-center text-xs uppercase tracking-widest text-am-ink/55">{traduit(t, `${lecon.id}.titre`, lecon.titre)}</p>
        <div className="mt-5 flex items-start gap-4">
          <div className="h-20 w-20 shrink-0 overflow-hidden rounded-full border-2 border-am-gold bg-am-bg-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {inst.mentor.portrait && <img src={inst.mentor.portrait} alt="" className="h-full w-full object-cover" />}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-2">
              <span style={{ fontFamily: CINZEL, fontWeight: 700, letterSpacing: "0.06em", color: "var(--am-gold-bright)" }}>{inst.mentor.nom}</span>
              {!fini && <span className="text-xs text-am-ink/50">{rang + 1} / {total}</span>}
            </div>
            <p className="mt-2 min-h-[6.5rem] text-[17px] leading-relaxed" aria-live="polite">
              {fini ? dire("conclusion", lecon.conclusion) : dire(etape.id, etape.texte)}
            </p>
          </div>
        </div>
        {fini && essence != null && (
          <p className="mt-2 text-center">
            <span className="inline-flex items-center gap-2 rounded-full border border-am-gold/50 px-4 py-1.5 text-[15px] font-semibold text-am-gold-bright">
              <EssenceIcon size={18} />{avec(h.essenceGagnee, { n: essence })}
            </span>
          </p>
        )}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <Link href="/tutoriel" className="text-sm text-am-ink/55 underline-offset-2 hover:text-am-ink hover:underline">{fini ? h.sommaire : h.quitter}</Link>
          <div className="flex gap-2">
            {rang > 0 && !fini && <button onClick={() => setRang((n) => n - 1)} className="am-btn am-btn-ghost cursor-pointer px-4 py-2 text-sm">{h.precedent}</button>}
            {!fini && <button autoFocus onClick={() => setRang((n) => n + 1)} className="am-btn am-btn-gold cursor-pointer px-5 py-2 text-sm">{rang === total - 1 ? h.terminer : h.suivant}</button>}
            {fini && lecon.sansPartie && <Link href={lecon.sansPartie.lien} className="am-btn am-btn-gold px-5 py-2 text-sm">{traduit(t, `${lecon.id}.lien`, lecon.sansPartie.libelle)}</Link>}
          </div>
        </div>
      </div>
    </main>
  );
}
