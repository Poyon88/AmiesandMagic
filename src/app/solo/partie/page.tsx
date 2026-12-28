"use client";

// PARTIE CONTRE L'ORDINATEUR — tout se joue dans ce navigateur.
//
// La page lit la partie en cours (choisie sur /solo, gardée dans le navigateur),
// demande son installation au serveur (lecture seule), pose le tout dans le
// store, puis laisse faire `GameBoard` et `useAdversaireOrdinateur`. Aucune
// action ne part sur le réseau ; l'état est sauvegardé localement à chaque
// action pour pouvoir reprendre après un rechargement.
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { createClient } from "@/lib/supabase/client";
import { useGameStore } from "@/lib/store/gameStore";
import GameBoard, { type SoloBoard } from "@/components/game/GameBoard";
import CardTextProvider from "@/components/game/CardTextProvider";
import OrientationLock from "@/components/shared/OrientationLock";
import { firstPlayerIndexForMatch, seedForMatch } from "@/lib/game/first-player";
import { BOT_ID } from "@/lib/solo/acces";
import { alleger } from "@/lib/solo/etat-allege";
import type { InstallationSolo } from "@/lib/solo/installation";
import { ecrirePartie, effacerPartie, lirePartie, type PartieSolo } from "@/lib/solo/sauvegarde";
import { useAdversaireOrdinateur } from "@/lib/solo/useAdversaireOrdinateur";

export default function PartieSoloPage() {
  const t = useTranslations("game");
  const [etape, setEtape] = useState<"chargement" | "partie" | "erreur">("chargement");
  const [adversaire, setAdversaire] = useState("");
  const [graine, setGraine] = useState(0);
  const partieRef = useRef<{ userId: string; partie: PartieSolo } | null>(null);

  useEffect(() => {
    let annule = false;
    (async () => {
      const { data: { user } } = await createClient().auth.getUser();
      if (!user) { window.location.href = "/login"; return; }
      const partie = lirePartie(user.id);
      if (!partie) { window.location.href = "/solo"; return; }
      const res = await fetch("/api/solo/setup", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deckId: partie.deckId, botDeckId: partie.botDeckId, partieId: partie.partieId }),
      });
      if (annule) return;
      if (!res.ok) {
        // Deck supprimé ou démarqué depuis : la partie sauvegardée ne peut plus reprendre.
        if (res.status === 400) effacerPartie(user.id);
        setEtape("erreur");
        return;
      }
      const inst = (await res.json()) as InstallationSolo;
      const { setup, decor } = inst;
      const store = useGameStore.getState();
      store.setLocalPlayerId(user.id);
      store.setTokenTemplates(setup.tokenTemplates);
      store.setMachineTemplates(setup.machineTemplates);
      store.setMutationPool(setup.mutationPool);
      store.setLinkedCardPool(setup.linkedCards);
      if (decor.board) {
        store.setBoardImageUrl(decor.board.image_url);
        store.setBoardImageWideUrl(decor.board.image_url_wide);
        store.setBoardImageTallUrl(decor.board.image_url_tall ?? null);
        store.setBoardLayout(decor.board.layout ?? "classic");
        store.setBoardGraveyardImageUrl(decor.board.graveyard_image_url);
        store.setBoardMusicUrls(decor.board.musiques);
        if (decor.board.tendue) store.setBoardTenseMusicUrl(decor.board.tendue);
        if (decor.board.victoire) store.setBoardVictoryMusicUrl(decor.board.victoire);
        if (decor.board.defaite) store.setBoardDefeatMusicUrl(decor.board.defaite);
      }
      store.setMyCardBackUrl(decor.dosJoueur);
      store.setOpponentCardBackUrl(decor.dosOrdinateur);

      const viviers = {
        allianceCardPool: setup.allianceCards, allSpellsPool: setup.allSpells, tokenTemplates: setup.tokenTemplates,
        machineTemplates: setup.machineTemplates, mutationPool: setup.mutationPool, linkedCardPool: setup.linkedCards,
      };
      if (partie.etat && partie.etat.phase !== "finished") {
        // REPRISE : l'état sauvegardé, auquel on rend ses viviers.
        store.setGameState({ ...partie.etat, ...viviers });
      } else {
        store.initGame(
          user.id, BOT_ID, setup.p1Cards, setup.p2Cards,
          firstPlayerIndexForMatch(inst.partieId), seedForMatch(inst.partieId),
          setup.p1Hero, setup.p2Hero, setup.allianceCards, setup.allSpells, setup.formatCode, inst.regles,
        );
        store.setOwnedLimitedCardIds(setup.p1OwnedLimitedIds, setup.p2OwnedLimitedIds);
      }
      partieRef.current = { userId: user.id, partie: { ...partie, adversaire: inst.adversaire.nom } };
      setAdversaire(inst.adversaire.nom);
      setGraine(seedForMatch(inst.partieId));
      setEtape("partie");
    })().catch((e) => { console.error("[solo] chargement", e); if (!annule) setEtape("erreur"); });
    return () => { annule = true; };
  }, []);

  // SAUVEGARDE locale : après chaque action, une fois les animations finies.
  // Partie terminée → plus rien à reprendre.
  useEffect(() => {
    if (etape !== "partie") return;
    let dernier: unknown = null;
    return useGameStore.subscribe((s) => {
      const ref = partieRef.current;
      if (!ref || !s.gameState || s.isAnimating || s.gameState === dernier) return;
      dernier = s.gameState;
      if (s.gameState.phase === "finished") { effacerPartie(ref.userId); return; }
      ecrirePartie(ref.userId, { ...ref.partie, etat: alleger(s.gameState) });
    });
  }, [etape]);

  useAdversaireOrdinateur(etape === "partie" ? BOT_ID : null, graine);

  const rejouer = useCallback(() => {
    const ref = partieRef.current;
    if (!ref) return;
    const { etat: _etat, ...reste } = ref.partie;
    void _etat;
    ecrirePartie(ref.userId, { ...reste, partieId: crypto.randomUUID() });
    // Rechargement complet : le store repart d'un état vierge.
    window.location.reload();
  }, []);
  const quitter = useCallback(() => {
    const ref = partieRef.current;
    if (ref) effacerPartie(ref.userId);
    window.location.href = "/solo";
  }, []);

  if (etape !== "partie") {
    return (
      <>
        <OrientationLock />
        <div className="min-h-screen bg-background flex items-center justify-center">
          <div className="text-center">
            <div className="text-4xl mb-4 animate-bounce">⚔️</div>
            <p className="text-foreground/50">{etape === "chargement" ? t("loading") : t("solo_erreur")}</p>
            {etape === "erreur" && (
              <a href="/solo" className="mt-4 inline-block text-am-gold-bright underline">{t("solo_changer")}</a>
            )}
          </div>
        </div>
      </>
    );
  }

  const solo: SoloBoard = { adversaire, onRejouer: rejouer, onQuitter: quitter };
  return (
    <>
      <OrientationLock />
      <CardTextProvider>
        <GameBoard opponentMulliganRevealDone solo={solo} />
      </CardTextProvider>
    </>
  );
}
