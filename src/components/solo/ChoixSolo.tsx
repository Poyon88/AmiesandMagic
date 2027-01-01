"use client";

// Choix d'une partie CONTRE L'ORDINATEUR : mon deck, puis l'adversaire (un deck
// prédéfini, ou au hasard). Une partie déjà en cours dans ce navigateur est
// proposée à la reprise.
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useVocab } from "@/i18n/useVocab";
import AmAtmosphere from "@/components/ui/AmAtmosphere";
import AmHeading from "@/components/ui/AmHeading";
import AmPanel from "@/components/ui/AmPanel";
import { AmButton } from "@/components/ui/AmButton";
import type { DeckOrdinateur } from "@/lib/solo/server";
import ChoixDeckHasard, { creerDeckHasard, type PorteeHasard } from "@/components/game/ChoixDeckHasard";
import { ecrirePartie, effacerPartie, lirePartie, type PartieSolo } from "@/lib/solo/sauvegarde";

interface Props {
  userId: string;
  decks: { id: number; name: string }[];
  adversaires: DeckOrdinateur[];
  /** Les decks jouables du joueur, que l'ordinateur peut aussi jouer. */
  mesAdversaires: DeckOrdinateur[];
}

const tuile = (choisie: boolean) =>
  `w-full p-3 rounded-md border text-left transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-am-gold/60 focus-visible:ring-offset-2 focus-visible:ring-offset-am-bg-0 ${
    choisie
      ? "border-am-gold/60 bg-am-gold/10 shadow-[0_0_22px_-8px_rgba(216,178,90,0.55)]"
      : "border-am-gold/15 bg-am-bg-1 hover:border-am-gold/40 hover:bg-am-bg-3"
  }`;
const etiquette = "block text-[11px] font-display tracking-[0.22em] uppercase text-am-gold/80 mb-3";

export default function ChoixSolo({ userId, decks, adversaires, mesAdversaires }: Props) {
  const t = useTranslations("game");
  const tDeck = useTranslations("deck");
  const vocab = useVocab();
  const router = useRouter();
  /** "hasard" = deck tiré au hasard dans ma collection. */
  const [deckId, setDeckId] = useState<number | "hasard" | null>(decks[0]?.id ?? "hasard");
  /** `null` = un deck prédéfini au hasard ; "hasard" = deck tiré au hasard. */
  const [botDeckId, setBotDeckId] = useState<number | "hasard" | null>(adversaires.length + mesAdversaires.length > 0 ? null : "hasard");
  const [maPortee, setMaPortee] = useState<PorteeHasard>({ portee: "tout" });
  const [saPortee, setSaPortee] = useState<PorteeHasard>({ portee: "tout" });
  const [monHasardPossible, setMonHasardPossible] = useState(false);
  const [sonHasardPossible, setSonHasardPossible] = useState(false);
  const [lancement, setLancement] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const surMonHasard = useCallback((p: boolean) => setMonHasardPossible(p), []);
  const surSonHasard = useCallback((p: boolean) => setSonHasardPossible(p), []);
  const [enCours, setEnCours] = useState<PartieSolo | null>(null);

  // Lu après le montage : `localStorage` n'existe pas au rendu serveur.
  useEffect(() => { setEnCours(lirePartie(userId)); }, [userId]);

  const pret = deckId != null
    && (deckId !== "hasard" || monHasardPossible)
    && (botDeckId !== "hasard" || sonHasardPossible)
    && (botDeckId !== null || adversaires.length + mesAdversaires.length > 0);

  async function lancer() {
    if (!pret || lancement) return;
    setLancement(true);
    setErreur(null);
    // Decks au hasard : tirés et enregistrés (éphémères) côté serveur, puis
    // lancés par leur id comme n'importe quel deck.
    let mien: number;
    if (deckId === "hasard") {
      const r = await creerDeckHasard("moi", maPortee);
      if ("erreur" in r) { setErreur(t(r.erreur === "erreur" ? "hasard_erreur" : "hasard_aucune_faction")); setLancement(false); return; }
      mien = r.deckId;
    } else mien = deckId as number;
    let adv: { id: number; name: string };
    if (botDeckId === "hasard") {
      const r = await creerDeckHasard("ordinateur", saPortee);
      if ("erreur" in r) { setErreur(t(r.erreur === "erreur" ? "hasard_erreur" : "hasard_aucune_faction")); setLancement(false); return; }
      adv = { id: r.deckId, name: r.nom };
    } else {
      // « Un deck prédéfini au hasard » tire parmi les prédéfinis ; à défaut, parmi les siens.
      const hasard = adversaires.length ? adversaires : mesAdversaires;
      adv = [...adversaires, ...mesAdversaires].find((d) => d.id === botDeckId) ?? hasard[Math.floor(Math.random() * hasard.length)];
    }
    ecrirePartie(userId, { partieId: crypto.randomUUID(), deckId: mien, botDeckId: adv.id, adversaire: adv.name });
    window.location.href = "/solo/partie";
  }

  const tuileAdversaire = (d: DeckOrdinateur) => (
    <button key={d.id} data-solo-adversaire={d.id} onClick={() => setBotDeckId(d.id)} className={tuile(botDeckId === d.id)}>
      <div className="font-display font-semibold text-am-ink tracking-wide">{d.name}</div>
      <div className="text-xs text-am-jade mt-0.5">
        {[d.hero, d.alliance ? vocab.allianceName(d.alliance) : null, d.faction ? vocab.factionName(d.faction) : null].filter(Boolean).join(" · ")}
      </div>
    </button>
  );

  return (
    <div className="relative min-h-screen bg-am-bg-0 flex items-center justify-center px-4 py-12 overflow-hidden">
      <AmAtmosphere />
      <AmPanel corners glow className="am-animate-rise w-full max-w-md p-8 md:p-10">
        <AmHeading as="h1" eyebrow={t("solo_eyebrow")} subtitle={t("solo_sous_titre")}>
          {t("solo_titre")}
        </AmHeading>

        <div className="mt-8">
          {enCours?.etat && (
            <div className="mb-7 rounded-md border border-am-arcane/40 bg-am-bg-1 p-4" data-solo-reprise="">
              <p className="text-sm text-am-ink mb-3">{t("solo_partie_en_cours", { deck: enCours.adversaire })}</p>
              <div className="flex gap-2">
                <AmButton variant="gold" size="md" className="flex-1" onClick={() => { window.location.href = "/solo/partie"; }}>
                  {t("solo_reprendre")}
                </AmButton>
                <button
                  onClick={() => { effacerPartie(userId); setEnCours(null); }}
                  className="am-btn am-btn-ghost flex-1 px-4 py-2 text-sm"
                >
                  {t("solo_abandonner")}
                </button>
              </div>
            </div>
          )}

          {(
            <>
              <label className={etiquette}>{t("queue_select_deck_label")}</label>
              <div className="space-y-2 mb-7 max-h-52 overflow-y-auto pr-1">
                {decks.map((d) => (
                  <button key={d.id} onClick={() => setDeckId(d.id)} className={tuile(deckId === d.id)}>
                    <span className="font-display font-semibold text-am-ink tracking-wide">{d.name}</span>
                  </button>
                ))}
                <ChoixDeckHasard pour="moi" choisi={deckId === "hasard"} onChoisir={() => setDeckId("hasard")}
                  portee={maPortee} onPortee={setMaPortee} onDisponible={surMonHasard} classeTuile={tuile} />
              </div>

              <div className="am-rule mb-6" />

              <label className={etiquette}>{t("solo_choisir_adversaire")}</label>
              <div className="space-y-2 mb-7 max-h-64 overflow-y-auto pr-1">
                <ChoixDeckHasard pour="ordinateur" choisi={botDeckId === "hasard"} onChoisir={() => setBotDeckId("hasard")}
                  portee={saPortee} onPortee={setSaPortee} onDisponible={surSonHasard} classeTuile={tuile} />
                {adversaires.length + mesAdversaires.length > 0 && (
                  <button onClick={() => setBotDeckId(null)} className={tuile(botDeckId === null)}>
                    <span className="font-display font-semibold text-am-ink tracking-wide">{t("solo_au_hasard")}</span>
                  </button>
                )}
                {adversaires.map(tuileAdversaire)}
                {mesAdversaires.length > 0 && (
                  <div className="pt-3 text-[10px] font-display tracking-[0.22em] uppercase text-am-ink-soft" data-solo-mes-decks="">
                    {tDeck("my_decks")}
                  </div>
                )}
                {mesAdversaires.map(tuileAdversaire)}
              </div>

              {erreur && <p className="text-am-ember text-sm mb-4 text-center">{erreur}</p>}
              <AmButton variant="gold" size="lg" onClick={lancer} disabled={!pret || lancement} className="w-full">
                {t(lancement ? "hasard_tirage" : "solo_lancer")}
              </AmButton>
              <p className="mt-3 text-center text-xs text-am-ink-soft">{t("solo_sans_enjeu")}</p>
            </>
          )}

          <button
            onClick={() => router.push("/play")}
            className="am-btn am-btn-ghost w-full mt-3 px-6 py-2.5 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-am-gold/60 focus-visible:ring-offset-2 focus-visible:ring-offset-am-bg-0"
          >
            {t("solo_retour")}
          </button>
        </div>
      </AmPanel>
    </div>
  );
}
