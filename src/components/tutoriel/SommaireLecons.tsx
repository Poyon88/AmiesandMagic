"use client";

// SOMMAIRE DES LEÇONS — les chapitres, ce qui est fait, ce qui est ouvert.
import { useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import AmPanel from "@/components/ui/AmPanel";
import EssenceIcon from "@/components/shared/EssenceIcon";
import { cinzel, crimson } from "@/components/tutorial/TutorialParts";
import { CHAPITRE_ORDONNE, ETAPE_PASSE, SOMMAIRE, essenceChapitre, essenceLecon, estEcrite, estOuverte, etapeChapitre } from "@/lib/tutoriel/sommaire";
import { avec, traduit } from "@/lib/tutoriel/textes";
import { CHAPITRES } from "@/lib/tutoriel/types";
import AideMemoire from "./AideMemoire";
import { useHabillage } from "./useHabillage";

export default function SommaireLecons({ faites: initiales }: { faites: string[] }) {
  const t = useTranslations();
  const h = useHabillage();
  const [faites, setFaites] = useState(() => new Set(initiales));
  const [envoi, setEnvoi] = useState(false);
  const [aide, setAide] = useState(false);
  const nbFaites = SOMMAIRE.filter((e) => faites.has(e.id)).length;
  const ouvertureFinie = faites.has(ETAPE_PASSE) || SOMMAIRE.filter((e) => e.chapitre === CHAPITRE_ORDONNE).every((e) => faites.has(e.id));

  const passer = async () => {
    setEnvoi(true);
    const res = await fetch("/api/tutoriel/passer", { method: "POST" }).catch(() => null);
    if (res?.ok) setFaites((avant) => new Set(avant).add(ETAPE_PASSE));
    setEnvoi(false);
  };

  return (
    <div className="space-y-8">
      <div className="text-center">
        <p className={`${crimson} mx-auto max-w-2xl text-am-ink/85 leading-relaxed`} style={{ fontSize: 17 }}>{h.sommaireIntro}</p>
        <p className={`${cinzel} mt-3 text-sm tracking-wider text-am-gold-bright`}>{avec(h.progression, { faites: nbFaites, total: SOMMAIRE.length })}</p>
        <div className="mx-auto mt-2 h-1.5 max-w-sm overflow-hidden rounded-full bg-am-ink/10">
          <div className="h-full rounded-full bg-am-gold" style={{ width: `${(nbFaites / SOMMAIRE.length) * 100}%` }} />
        </div>
        <button onClick={() => setAide(true)} className="am-btn am-btn-ghost mt-4 cursor-pointer px-3 py-1.5 text-sm">{h.aideMemoire}</button>
        {aide && <AideMemoire onFermer={() => setAide(false)} />}
      </div>

      {CHAPITRES.map((chapitre, i) => {
        const lecons = SOMMAIRE.filter((e) => e.chapitre === chapitre.id);
        const acheve = faites.has(etapeChapitre(chapitre.id));
        return (
          <AmPanel key={chapitre.id} corners className="p-5 md:p-7">
            <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className={`${cinzel} text-xl font-bold tracking-wide text-am-gold-bright md:text-2xl`}>
                <span className="mr-2 text-am-ink/40">{i + 1}.</span>{traduit(t, `chapitres.${chapitre.id}`, chapitre.titre)}
              </h2>
              <span className={`inline-flex items-center gap-1 text-sm ${acheve ? "text-am-gold-bright" : "text-am-ink/50"}`}>
                {acheve ? `✓ ${h.chapitreAcheve}` : essenceChapitre(chapitre.id) > 0 && <><EssenceIcon size={14} />{avec(h.essenceGagnee, { n: essenceChapitre(chapitre.id) })}</>}
              </span>
            </div>
            <ol className="space-y-2">
              {lecons.map((e) => {
                const faite = faites.has(e.id);
                const ecrite = estEcrite(e.id);
                const ouverte = estOuverte(e.id, faites);
                const titre = traduit(t, `${e.id}.titre`, e.titre);
                return (
                  <li key={e.id} className={`flex items-center gap-3 rounded-lg border px-3 py-2.5 ${ouverte ? "border-am-gold/30 bg-am-ink/[0.03]" : "border-am-ink/10 opacity-60"}`}>
                    <span aria-hidden className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-sm ${faite ? "border-am-gold bg-am-gold/20 text-am-gold-bright" : "border-am-ink/25 text-am-ink/40"}`}>
                      {faite ? "✓" : SOMMAIRE.indexOf(e) + 1}
                    </span>
                    <span className={`${crimson} min-w-0 flex-1 text-am-ink`} style={{ fontSize: 17 }}>{titre}</span>
                    {!faite && ecrite && essenceLecon(e.chapitre) > 0 && (
                      <span className="hidden items-center gap-1 text-xs text-am-ink/55 sm:inline-flex"><EssenceIcon size={12} />{avec(h.essenceGagnee, { n: essenceLecon(e.chapitre) })}</span>
                    )}
                    {ouverte ? (
                      <Link href={`/tutoriel/lecon/${e.id}`} className={`am-btn ${faite ? "am-btn-ghost" : "am-btn-gold"} px-3 py-1 text-sm`}>
                        {faite ? h.rejouerCourt : h.jouer}
                      </Link>
                    ) : (
                      <span className="text-xs italic text-am-ink/50">
                        {!ecrite ? h.aVenir : e.chapitre === CHAPITRE_ORDONNE ? h.fermee : h.fermeeChapitre}
                      </span>
                    )}
                  </li>
                );
              })}
            </ol>
            {chapitre.id === CHAPITRE_ORDONNE && !ouvertureFinie && (
              <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-am-ink/10 pt-4">
                <button onClick={passer} disabled={envoi} className="am-btn am-btn-ghost cursor-pointer px-3 py-1.5 text-sm disabled:opacity-50">{h.passer}</button>
                <span className="text-xs text-am-ink/55">{h.passerTexte}</span>
              </div>
            )}
          </AmPanel>
        );
      })}
    </div>
  );
}
