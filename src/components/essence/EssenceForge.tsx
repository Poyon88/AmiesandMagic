"use client";

// Forge d'ESSENCE — contenu de la page /essence.
//
// Le coût affiché vient des constantes, mais c'est `craft_with_essence` qui
// tranche : un solde insuffisant est refusé côté serveur quoi qu'affiche le
// bouton. Les chances sont publiées telles qu'appliquées par le SQL.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AnimatePresence } from "framer-motion";
import { useLocale, useTranslations } from "next-intl";
import { useVocab } from "@/i18n/useVocab";
import AmPanel from "@/components/ui/AmPanel";
import AmHeading from "@/components/ui/AmHeading";
import { AmButton } from "@/components/ui/AmButton";
import EssenceIcon from "@/components/shared/EssenceIcon";
import { announceEssence } from "@/components/shared/EssenceBadge";
import EssenceReveal from "@/components/essence/EssenceReveal";
import { ESSENCE_CRAFT_COST, ESSENCE_CRAFT_HERO_ONE_IN, ESSENCE_CRAFT_ODDS } from "@/lib/economy/constants";
import { RARITY_MAP } from "@/lib/card-engine/constants";
import type { CraftResult } from "@/lib/economy/types";

export default function EssenceForge() {
  const [essence, setEssence] = useState<number | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CraftResult | null>(null);
  // Alliance de départ tant que la première forge n'a pas eu lieu, sinon null.
  const [premiereForge, setPremiereForge] = useState<string | null>(null);
  const t = useTranslations("shop");
  const vocab = useVocab();
  // Chiffres latins partout : l'arabe garde 0-9 dans tout le jeu.
  const nombre = new Intl.NumberFormat(useLocale(), { numberingSystem: "latn" });

  const charger = useCallback(async () => {
    try {
      const res = await fetch("/api/essence");
      if (res.ok) {
        const d = await res.json();
        setEssence(d.essence ?? 0);
        setPremiereForge(typeof d.first_craft_alliance === "string" ? d.first_craft_alliance : null);
      }
    } catch {
      /* section masquée */
    }
  }, []);

  useEffect(() => { void charger(); }, [charger]);

  async function forger() {
    setPending(true);
    setError(null);
    try {
      const res = await fetch("/api/essence/craft", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setError(data.message ?? t("forge_error"));
        if (typeof data.essence === "number") setEssence(data.essence);
        return;
      }
      const r = data as CraftResult;
      setEssence(r.essence);
      announceEssence(r.essence);
      setResult(r);
      setPremiereForge(null);
    } catch {
      setError(t("forge_error"));
    } finally {
      setPending(false);
    }
  }

  // Migration absente : rien à proposer.
  if (essence === null) return null;

  const pret = essence >= ESSENCE_CRAFT_COST;
  const progression = Math.min(1, essence / ESSENCE_CRAFT_COST);

  return (
    <section id="forge" className="mx-auto max-w-5xl scroll-mt-28 px-4 py-12">
      <AmHeading
        eyebrow={t("forge_eyebrow")}
        subtitle={t("forge_subtitle")}
      >
        {t("forge_title")}
      </AmHeading>

      <AmPanel corners className="mx-auto mt-10 flex max-w-xl flex-col items-center gap-4 p-8 text-center">
        <span className="flex items-center gap-2 text-4xl font-bold text-violet-200">
          {nombre.format(essence)}
          <EssenceIcon size={30} />
        </span>

        <div
          className="h-2 w-full max-w-xs overflow-hidden rounded-full bg-white/10"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={ESSENCE_CRAFT_COST}
          aria-valuenow={Math.min(essence, ESSENCE_CRAFT_COST)}
          aria-label={t("forge_progress_aria")}
        >
          <div className="h-full rounded-full bg-violet-400 transition-all" style={{ width: `${progression * 100}%` }} />
        </div>

        <AmButton variant="arcane" onClick={forger} disabled={pending || !pret} className="w-full max-w-xs">
          {pending ? t("forge_pending") : pret ? (
            <span className="inline-flex items-center gap-2">
              {t("forge_button", { cost: nombre.format(ESSENCE_CRAFT_COST) })} <EssenceIcon size={16} />
            </span>
          ) : t("forge_need", { cost: nombre.format(ESSENCE_CRAFT_COST) })}
        </AmButton>

        {error && <p className="text-sm text-red-300" role="alert">{error}</p>}

        <table className="mt-4 w-full max-w-xs text-sm">
          <caption className="mb-2 text-xs uppercase tracking-[0.2em] text-am-ink-3">{t("odds_kind_caption")}</caption>
          <tbody>
            <tr className="border-t border-white/5">
              <td className="py-1 text-left text-amber-200">{t("kind_hero")}</td>
              <td className="py-1 text-right text-am-ink-2">{t("odds_one_in", { n: nombre.format(ESSENCE_CRAFT_HERO_ONE_IN) })}</td>
            </tr>
            <tr className="border-t border-white/5">
              <td className="py-1 text-left">{t("kind_card")}</td>
              <td className="py-1 text-right text-am-ink-2">{t("odds_rest")}</td>
            </tr>
          </tbody>
        </table>

        <table className="mt-2 w-full max-w-xs text-sm">
          <caption className="mb-2 text-xs uppercase tracking-[0.2em] text-am-ink-3">{t("odds_rarity_caption")}</caption>
          <tbody>
            {ESSENCE_CRAFT_ODDS.map((o) => (
              <tr key={o.key} className="border-t border-white/5">
                <td className="py-1 text-left" style={{ color: RARITY_MAP[o.rarity]?.color }}>{vocab.rarityLabel(o.rarity)}</td>
                <td className="py-1 text-right text-am-ink-2">{o.oneIn ? t("odds_one_in", { n: nombre.format(o.oneIn) }) : t("odds_rest")}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Les chances ci-dessus ne valent pas pour la première forge : on le
            dit AVANT qu'il dépense, pas après. */}
        {premiereForge && (
          <p role="note" className="rounded-md border border-violet-400/40 bg-violet-400/10 px-3 py-2 text-sm text-am-ink-1">
            {t("forge_first_note", { alliance: vocab.allianceName(premiereForge), rarity: vocab.rarityLabel("Rare") })}
          </p>
        )}
        <p className="text-xs text-am-ink-3">
          {t("forge_note")}
        </p>
        <Link href="/compte/essence" className="text-xs text-violet-300 underline-offset-2 hover:underline">
          {t("forge_history")}
        </Link>
      </AmPanel>

      <AnimatePresence>
        {result && <EssenceReveal key="reveal" result={result} onClose={() => setResult(null)} />}
      </AnimatePresence>
    </section>
  );
}
