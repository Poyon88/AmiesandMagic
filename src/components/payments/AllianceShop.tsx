"use client";

// Boutique de ALLIANCES — la seule section de cette page qui se paie en or et
// non en euros.
//
// Le composant n'énonce aucun prix de lui-même : tarifs, alliances possédées et
// solde viennent tous de `/api/alliance-shop`. Un tarif codé ici deviendrait faux
// le jour où l'administrateur relève le prix du forfait — ce qui est prévu, le
// prix de lancement étant temporaire.
import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { useVocab } from "@/i18n/useVocab";
import AmPanel from "@/components/ui/AmPanel";
import AmHeading from "@/components/ui/AmHeading";
import GoldCoin from "@/components/shared/GoldCoin";
import { AmButton } from "@/components/ui/AmButton";

interface AllianceRow {
  id: string;
  commonCount: number;
  owned: boolean;
  isStarter: boolean;
}

interface ShopState {
  alliancePrice: number | null;
  bundlePrice: number | null;
  balance: number;
  goldDebt: number;
  ownsBundle: boolean;
  starterAlliance: string | null;
  alliances: AllianceRow[];
}

export default function AllianceShop() {
  const [state, setState] = useState<ShopState | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const t = useTranslations("shop");
  const vocab = useVocab();
  const riche = {
    b: (chunks: React.ReactNode) => <strong className="text-am-gold">{chunks}</strong>,
    coin: () => <GoldCoin size={14} />,
  };

  const charger = useCallback(async () => {
    try {
      const res = await fetch("/api/alliance-shop");
      if (res.ok) setState(await res.json());
    } catch {
      /* la section reste simplement absente */
    }
  }, []);

  useEffect(() => { void charger(); }, [charger]);

  async function acheter(cible: { alliance: string } | { bundle: true }, cle: string) {
    setPending(cle);
    setError(null);
    setFlash(null);
    try {
      const res = await fetch("/api/alliance-shop", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cible),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.message ?? t("purchase_error"));
        return;
      }
      setFlash(
        data.unlocked === "*"
          ? t("unlocked_all")
          : t("unlocked_one", { alliance: vocab.allianceName(data.unlocked) }),
      );
      // On relit l'état plutôt que de le rafistoler localement : le solde, la
      // dette et les droits changent tous en même temps côté serveur, et une
      // mise à jour partielle afficherait un solde faux jusqu'au rechargement.
      await charger();
    } catch {
      setError(t("purchase_error"));
    } finally {
      setPending(null);
    }
  }

  // Tant que la migration n'est pas appliquée, la route ne renvoie aucun tarif :
  // afficher une boutique sans prix ne servirait qu'à produire des refus.
  if (!state || state.alliancePrice == null) return null;

  const { alliancePrice, bundlePrice, balance, goldDebt, ownsBundle } = state;
  const manquantes = state.alliances.filter((f) => !f.owned);
  const tout = manquantes.length === 0;

  return (
    <section className="mx-auto max-w-5xl px-4 py-12">
      <AmHeading
        eyebrow={t("alliances_eyebrow")}
        subtitle={t("alliances_subtitle")}
      >
        {t("alliances_title")}
      </AmHeading>

      <p className="mt-6 text-center text-sm text-am-ink-2">
        {t.rich("balance", { ...riche, balance })}
      </p>

      {goldDebt > 0 && (
        <AmPanel className="mt-6 p-5 border border-red-500/40">
          <p className="text-sm text-red-300">
            {t.rich("alliance_debt", { ...riche, b: (chunks) => <strong>{chunks}</strong>, debt: goldDebt })}
          </p>
        </AmPanel>
      )}

      {error && <p className="mt-6 text-center text-sm text-red-300" role="alert">{error}</p>}
      {flash && <p className="mt-6 text-center text-sm text-am-gold" role="status">{flash}</p>}

      {/* Le forfait d'abord : c'est l'offre à comparer, et le joueur doit voir
          qu'elle vaut moins que deux alliances AVANT d'en acheter une seule. */}
      {!ownsBundle && bundlePrice != null && manquantes.length > 1 && (
        <AmPanel corners className="mt-10 flex flex-col items-center gap-3 p-8 text-center">
          <span className="font-display text-sm uppercase tracking-[0.24em] text-am-arcane-bright/80">
            {t("bundle_label")}
          </span>
          <span className="flex items-center gap-2 text-4xl font-bold text-am-gold">
            {bundlePrice}
            <GoldCoin size={30} />
          </span>
          <span className="text-sm text-am-ink-2">
            {t("bundle_desc", { count: manquantes.length })}
          </span>
          <span className="text-xs text-am-ink-3">
            {t("bundle_launch")}
          </span>
          <AmButton
            onClick={() => acheter({ bundle: true }, "*")}
            disabled={pending !== null || goldDebt > 0 || balance < bundlePrice}
            className="mt-2 w-full max-w-xs"
          >
            {pending === "*" ? t("buying") : balance < bundlePrice ? t("not_enough_gold") : t("take_bundle")}
          </AmButton>
        </AmPanel>
      )}

      {ownsBundle && (
        <p className="mt-10 text-center text-sm text-am-gold">
          {t("owns_bundle")}
        </p>
      )}

      {tout && !ownsBundle && (
        <p className="mt-10 text-center text-sm text-am-gold">
          {t("owns_all")}
        </p>
      )}

      {!ownsBundle && manquantes.length > 0 && (
        <div className="mt-10 grid gap-6 sm:grid-cols-2 md:grid-cols-3">
          {manquantes.map((f) => (
            <AmPanel key={f.id} corners className="flex h-full flex-col items-center gap-3 p-6 text-center">
              <span className="font-display text-base text-am-ink-1">{vocab.allianceName(f.id)}</span>
              <span className="text-xs text-am-ink-3">
                {t("common_count", { count: f.commonCount })}
              </span>
              <span className="mt-auto flex items-center gap-2 text-2xl font-bold text-am-gold">
                {alliancePrice}
                <GoldCoin size={20} />
              </span>
              <AmButton
                onClick={() => acheter({ alliance: f.id }, f.id)}
                disabled={pending !== null || goldDebt > 0 || balance < alliancePrice}
                className="mt-2 w-full"
              >
                {pending === f.id ? t("buying") : balance < alliancePrice ? t("not_enough_gold") : t("unlock")}
              </AmButton>
            </AmPanel>
          ))}
        </div>
      )}

      <p className="mt-10 text-center text-xs text-am-ink-3">
        {t("alliances_note")}
      </p>
    </section>
  );
}
