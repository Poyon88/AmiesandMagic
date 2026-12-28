"use client";

// Révélation d'une forge d'essence, en CINQ temps, dans l'ordre des tirages :
// type (carte ou héros) → rareté → alliance → faction → l'objet. Inspiré du reveal Sorare, sans indices.
//
// Le résultat est déjà acquis côté serveur quand ce composant s'ouvre : il ne
// fait que DÉVOILER. Chaque étape avance seule (~1,6 s) ou au clic ; « Passer »
// saute directement à la carte. Fermer n'est possible qu'à la dernière étape,
// pour qu'un clic impatient n'escamote pas la carte.
import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useTranslations } from "next-intl";
import { useVocab } from "@/i18n/useVocab";
import GameCard from "@/components/cards/GameCard";
import PremiumAura from "@/components/heroes/PremiumAura";
import { HaloBloom, ExpandingRing, OrbitingSparkles, RadialFlash } from "@/components/game/OverlayPrimitives";
import { RARITY_MAP } from "@/lib/card-engine/constants";
import type { Card } from "@/lib/game/types";
import type { CraftResult } from "@/lib/economy/types";
import SfxEngine from "@/lib/audio/SfxEngine";
import AudioEngine from "@/lib/audio/AudioEngine";
import { useAudioStore } from "@/lib/store/audioStore";
import { sonDeRarete, sonDuType } from "@/lib/essence/sons";

const STEP_MS = 1600;
const DERNIERE = 4;
/** Le héros est l'évènement rare : son annonce a droit à tout son jingle. */
const PREMIERE_MS = { card: STEP_MS + 600, hero: 3200 } as const;
// Teinte de la 1re étape : NEUTRE vis-à-vis de la rareté, qui n'est pas encore
// tirée — la colorer la dévoilerait une étape trop tôt.
const TEINTE_TYPE = { card: "#c4b5fd", hero: "#ffd54f" } as const;

// Habillage sonore. Un jingle pour le type tiré (carte ou héros), une frappe
// d'enclume par indice suivant, montée d'un ton à chaque étape, puis un jingle
// propre à la rareté quand l'objet paraît — le même pour une carte et un héros.
// Les jingles s'importent depuis l'admin (cf. src/lib/essence/sons.ts) ;
// l'ouverture et la frappe sont des fichiers fixes de `public/sfx/essence/`. Volume et sourdine : ceux des bruitages.
const SON = "/sfx/essence";
const SON_OUVERTURE = `${SON}/ouverture.mp3`;
const SON_FRAPPE = `${SON}/frappe.mp3`;
/** Hauteur de la frappe aux étapes rareté / alliance / faction (≈ +2 demi-tons). */
const TON_FRAPPE = [1, 1.12, 1.26];

/** Garde-fou de la reprise : un jingle dont `ended` ne part jamais ne doit pas
 *  laisser le joueur sans musique. */
const REPRISE_MAX_MS = 12000;
/** Reprise de la musique encore en attente (fin du jingle final). Au niveau du
 *  module : une nouvelle forge lancée entre-temps doit pouvoir l'annuler, sinon
 *  la musique repartirait au milieu de la révélation suivante. */
let annulerReprise: (() => void) | null = null;

function rgb(hex: string): string {
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h, 16);
  return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
}

export default function EssenceReveal({
  result,
  onClose,
}: {
  result: CraftResult;
  onClose: () => void;
}) {
  const [etape, setEtape] = useState(0);
  const t = useTranslations("shop");
  const vocab = useVocab();
  const rar = RARITY_MAP[result.rarity] ?? RARITY_MAP["Peu Commune"];
  const estHeros = result.kind === "hero";
  // Teinte de l'étape en cours (cf. TEINTE_TYPE).
  const teinte = etape === 0 ? TEINTE_TYPE[result.kind] : rar.color;
  const couleur = rgb(teinte);
  // Plus la rareté est haute, plus l'effet est appuyé — une fois connue.
  const intensite = etape === 0 ? (estHeros ? 4 : 1) : 1 + (rar.tier ?? 1) + (estHeros ? 1 : 0);

  const avancer = useCallback(() => setEtape((e) => Math.min(DERNIERE, e + 1)), []);

  // Sons importés depuis l'admin, chargés au démarrage par AudioProvider.
  const sonsImportes = useAudioStore((s) => s.abilitySfxUrls);
  const sonType = sonDuType(result.kind, sonsImportes);
  const jingle = sonDeRarete(result.rarity, sonsImportes);

  // Tout en cache dès l'ouverture : le jingle ne doit pas arriver en retard.
  useEffect(() => {
    SfxEngine.getInstance().preload([SON_OUVERTURE, sonType, SON_FRAPPE, jingle]);
  }, [jingle, sonType]);

  // La musique se tait pendant toute la révélation, pour laisser la place aux
  // jingles. Elle reprend à la fermeture — ou à la fin du jingle final s'il
  // sonne encore, puisque lui va au bout.
  const jingleFinal = useRef<{ el: HTMLAudioElement; src: string } | null>(null);
  useEffect(() => {
    annulerReprise?.();
    AudioEngine.getInstance().pause();
    return () => {
      const j = jingleFinal.current;
      const enCours = !!j && j.el.src === j.src && !j.el.paused && !j.el.ended;
      if (!j || !enCours) { AudioEngine.getInstance().resume(); return; }
      const reprendre = () => {
        annulerReprise?.();
        AudioEngine.getInstance().resume();
      };
      const reste = Number.isFinite(j.el.duration) ? (j.el.duration - j.el.currentTime) * 1000 + 200 : REPRISE_MAX_MS;
      const chrono = setTimeout(reprendre, Math.min(Math.max(reste, 0), REPRISE_MAX_MS));
      j.el.addEventListener("ended", reprendre);
      annulerReprise = () => {
        clearTimeout(chrono);
        j.el.removeEventListener("ended", reprendre);
        annulerReprise = null;
      };
    };
  }, []);

  // Le son de l'étape. Une étape passée au clic coupe le sien : le suivant part
  // net, sans traîne de l'ancien dessous.
  useEffect(() => {
    const moteur = SfxEngine.getInstance();
    const lances = (etape >= DERNIERE
      ? [moteur.play(jingle)]
      : etape === 0
        ? [moteur.play(SON_OUVERTURE), moteur.play(sonType)]
        : [moteur.play(SON_FRAPPE, { rate: TON_FRAPPE[etape - 1] ?? 1 })]
    ).filter((el): el is HTMLAudioElement => !!el).map((el) => ({ el, src: el.src }));
    if (etape >= DERNIERE) jingleFinal.current = lances[0] ?? null;
    return () => {
      // Le jingle final, lui, va au bout même si on ferme la fenêtre.
      if (etape >= DERNIERE) return;
      for (const { el, src } of lances) moteur.stop(el, src);
    };
  }, [etape, jingle, sonType]);

  useEffect(() => {
    if (etape >= DERNIERE) return;
    // La première étape dure un peu plus : c'est le moment du suspense.
    const t = setTimeout(avancer, etape === 0 ? PREMIERE_MS[result.kind] : STEP_MS);
    return () => clearTimeout(t);
  }, [etape, avancer, result.kind]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && etape >= DERNIERE) onClose();
      if (e.key === " " || e.key === "Enter") { e.preventDefault(); avancer(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [etape, avancer, onClose]);

  const indices: { label: string; valeur: string }[] = [
    { label: t("reveal_kind"), valeur: estHeros ? t("kind_hero") : t("kind_card") },
    { label: t("reveal_rarity"), valeur: vocab.rarityLabel(result.rarity) },
    { label: t("reveal_alliance"), valeur: result.alliance ? vocab.allianceName(result.alliance) : t("reveal_no_alliance") },
    { label: t("reveal_faction"), valeur: result.faction ? vocab.factionName(result.faction) : t("reveal_no_faction") },
  ];

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label={t("reveal_aria")}
      className="fixed inset-0 z-[200] flex flex-col items-center justify-center overflow-hidden bg-black/90 px-4"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={() => (etape < DERNIERE ? avancer() : undefined)}
    >
      {/* Effets d'ambiance, rejoués à chaque étape (clé = étape). */}
      <div key={`fx-${etape}`} className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <RadialFlash color={couleur} duration={1.6} />
        <HaloBloom color={couleur} size={260 + intensite * 40} duration={1.8} />
        <ExpandingRing color={couleur} size={160} duration={1.2} />
        {etape <= 1 && intensite >= 3 && (
          <OrbitingSparkles
            count={6 + intensite * 3}
            lightColor="#fff"
            hexColor={teinte}
            baseRadius={140}
            spread={80}
          />
        )}
      </div>

      {/* Bandeau des indices déjà révélés */}
      <div className="relative z-10 mb-8 flex flex-wrap justify-center gap-3">
        {indices.slice(0, Math.min(etape + 1, DERNIERE)).map((it, i) => (
          <motion.div
            key={it.label}
            initial={{ opacity: 0, y: -14, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.45, ease: "backOut" }}
            className="rounded-lg border px-4 py-2 text-center"
            style={{
              // À la 1re étape, tout reste à la teinte neutre du type.
              borderColor: `rgba(${couleur}, 0.6)`,
              background: `rgba(${couleur}, 0.08)`,
              boxShadow: i === etape ? `0 0 24px rgba(${couleur}, 0.45)` : undefined,
            }}
          >
            <div className="text-[10px] uppercase tracking-[0.22em] text-am-ink-3">{it.label}</div>
            <div className="font-display text-sm md:text-base" style={{ color: i === 0 ? TEINTE_TYPE[result.kind] : i === 1 ? rar.color : undefined }}>
              {it.valeur}
            </div>
          </motion.div>
        ))}
      </div>

      {/* Scène centrale */}
      <div className="relative z-10 flex min-h-[360px] items-center justify-center">
        <AnimatePresence mode="wait">
          {etape < DERNIERE ? (
            <motion.div
              key={`etape-${etape}`}
              initial={{ opacity: 0, scale: 0.6 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 1.15 }}
              transition={{ duration: 0.5, ease: "backOut" }}
              className="text-center"
            >
              <div className="mb-3 text-xs uppercase tracking-[0.3em] text-am-ink-3">{indices[etape].label}</div>
              <div
                className="font-display text-4xl md:text-6xl"
                style={{ color: teinte, textShadow: `0 0 30px rgba(${couleur}, 0.8)` }}
              >
                {indices[etape].valeur}
              </div>
            </motion.div>
          ) : (
            <motion.div
              key="objet"
              initial={{ opacity: 0, rotateY: 90, scale: 0.7 }}
              animate={{ opacity: 1, rotateY: 0, scale: 1 }}
              transition={{ duration: 0.7, ease: "backOut" }}
              className="flex flex-col items-center gap-4"
              style={{ perspective: 1000 }}
            >
              {result.kind === "card" && result.card ? (
                <GameCard
                  card={result.card as unknown as Card}
                  size="lg"
                  printNumber={result.print_number}
                  maxPrints={result.max_prints}
                  forceRarityFrame
                  disableHoverZoom
                />
              ) : result.kind === "hero" && result.hero ? (
                <PremiumAura rarete={result.rarity}>
                  <div className="flex h-72 w-56 flex-col items-center justify-end overflow-hidden rounded-2xl border border-amber-300/60 bg-am-bg-1">
                    {result.hero.thumbnail_url && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={result.hero.thumbnail_url} alt="" className="h-full w-full object-cover" />
                    )}
                  </div>
                </PremiumAura>
              ) : null}
              <div className="text-center">
                <div className="font-display text-xl text-am-ink-1">
                  {result.kind === "hero" ? result.hero?.name : (result.card as { name?: string } | undefined)?.name}
                </div>
                <div className="text-sm text-am-ink-3">
                  {t("reveal_print", { n: result.print_number, max: result.max_prints })}
                </div>
                {result.fallback && (
                  <div className="mt-1 text-xs text-am-ink-3">
                    {t("reveal_fallback")}
                  </div>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <div className="relative z-10 mt-10 flex gap-3">
        {etape < DERNIERE ? (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); setEtape(DERNIERE); }}
            className="am-btn am-btn-ghost px-4 py-2 text-xs"
          >
            {t("reveal_skip")}
          </button>
        ) : (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onClose(); }}
            className="am-btn am-btn-gold px-6 py-2 text-sm"
            autoFocus
          >
            {t("reveal_continue")}
          </button>
        )}
      </div>
    </motion.div>
  );
}
