"use client";

// UNE LEÇON DU TUTORIEL — tout se joue dans ce navigateur, comme une partie
// contre l'ordinateur : le serveur ne fait que lire les cartes de la leçon.
import { use, useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { createClient } from "@/lib/supabase/client";
import { useGameStore } from "@/lib/store/gameStore";
import CardTextProvider from "@/components/game/CardTextProvider";
import OrientationLock from "@/components/shared/OrientationLock";
import EcranLecon from "@/components/tutoriel/EcranLecon";
import EcranVisite from "@/components/tutoriel/EcranVisite";
import { useVocab } from "@/i18n/useVocab";
import { etatDeDepart } from "@/lib/tutoriel/etat";
import type { InstallationLecon } from "@/lib/tutoriel/installation";
import { leconParId } from "@/lib/tutoriel/lecons";
import { MENTORS } from "@/lib/tutoriel/mentors";
import { HABILLAGE, traduit } from "@/lib/tutoriel/textes";

type Etape = "chargement" | "mentor" | "lecon" | "indisponible" | "erreur";
const cleAlliance = (userId: string) => `aol-tutoriel-alliance:${userId}`;

export default function LeconPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const lecon = leconParId(id);
  const t = useTranslations();
  const vocab = useVocab();
  const [etape, setEtape] = useState<Etape>("chargement");
  const [inst, setInst] = useState<InstallationLecon | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  // Change à chaque (re)lancement : remonte l'écran de leçon sur un état neuf.
  const [essai, setEssai] = useState(0);

  const charger = useCallback(async (uid: string, alliance: string | null) => {
    setEtape("chargement");
    const res = await fetch("/api/tutoriel/setup", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ leconId: id, alliance }),
    });
    if (res.status === 428) { setEtape("mentor"); return; }
    if (!res.ok) { setEtape(res.status === 409 ? "indisponible" : "erreur"); return; }
    const i = (await res.json()) as InstallationLecon;
    const store = useGameStore.getState();
    store.setLocalPlayerId(uid);
    store.setTokenTemplates(i.viviers.tokenTemplates);
    store.setMachineTemplates(i.viviers.machineTemplates);
    store.setMutationPool(i.viviers.mutationPool);
    store.setLinkedCardPool(i.viviers.linkedCards);
    const b = i.decor.board;
    if (b) {
      store.setBoardImageUrl(b.image_url);
      store.setBoardImageWideUrl(b.image_url_wide);
      store.setBoardImageTallUrl(b.image_url_tall ?? null);
      store.setBoardLayout(b.layout ?? "classic");
      store.setBoardGraveyardImageUrl(b.graveyard_image_url);
      store.setBoardMusicUrls(b.musiques);
    }
    store.setMyCardBackUrl(i.decor.dosJoueur);
    store.setOpponentCardBackUrl(i.decor.dosOrdinateur);
    setInst(i);
    setEtape("lecon");
  }, [id]);

  useEffect(() => {
    if (!lecon) return;
    let annule = false;
    (async () => {
      const { data: { user } } = await createClient().auth.getUser();
      if (!user) { window.location.href = "/login"; return; }
      if (annule) return;
      setUserId(user.id);
      await charger(user.id, localStorage.getItem(cleAlliance(user.id)));
    })().catch((e) => { console.error("[tutoriel] chargement", e); if (!annule) setEtape("erreur"); });
    return () => { annule = true; };
  }, [lecon, charger]);

  // (Re)pose le plateau de départ à chaque essai.
  useEffect(() => {
    if (etape !== "lecon" || !inst || !lecon || lecon.sansPartie) return;
    useGameStore.getState().setGameState(etatDeDepart(lecon, inst, inst.joueurId));
  }, [etape, inst, lecon, essai]);

  const quitter = useCallback(() => { window.location.href = "/tutoriel"; }, []);
  const rejouer = useCallback(() => setEssai((n) => n + 1), []);
  const h = (k: keyof typeof HABILLAGE) => traduit(t, `habillage.${k}`, HABILLAGE[k]);

  if (!lecon) {
    return <Message texte={h("erreur")} lien={h("sommaire")} />;
  }
  if (etape === "mentor" && userId) {
    return (
      <div className="min-h-screen bg-am-bg-0 px-4 py-16 text-center text-am-ink">
        <h1 className="text-2xl font-bold text-am-gold-bright">{h("choisirMentor")}</h1>
        <p className="mx-auto mt-2 max-w-md text-sm text-am-ink/70">{h("choisirMentorTexte")}</p>
        <div className="mx-auto mt-8 grid max-w-2xl grid-cols-2 gap-3 md:grid-cols-3">
          {Object.keys(MENTORS).map((a) => (
            <button
              key={a}
              className="am-btn am-btn-ghost cursor-pointer px-3 py-3 text-sm"
              onClick={() => { localStorage.setItem(cleAlliance(userId), a); void charger(userId, a); }}
            >
              {vocab.allianceName(a)}
            </button>
          ))}
        </div>
      </div>
    );
  }
  if (etape !== "lecon" || !inst) {
    return (
      <>
        <OrientationLock />
        <Message
          texte={etape === "chargement" ? h("chargement") : etape === "indisponible" ? h("indisponible") : h("erreur")}
          lien={etape === "chargement" ? null : h("sommaire")}
        />
      </>
    );
  }
  if (lecon.sansPartie) return <EcranVisite lecon={lecon} inst={inst} />;
  return (
    <>
      <OrientationLock />
      <CardTextProvider>
        <EcranLecon key={essai} lecon={lecon} inst={inst} onRejouer={rejouer} onQuitter={quitter} />
      </CardTextProvider>
    </>
  );
}

function Message({ texte, lien }: { texte: string; lien: string | null }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background">
      <div className="text-center">
        <div className="mb-4 animate-bounce text-4xl">⚔️</div>
        <p className="text-foreground/50">{texte}</p>
        {lien && <a href="/tutoriel" className="mt-4 inline-block text-am-gold-bright underline">{lien}</a>}
      </div>
    </div>
  );
}
