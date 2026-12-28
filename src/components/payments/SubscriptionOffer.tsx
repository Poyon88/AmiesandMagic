"use client";

// Offre d'abonnement mensuel, sur la page /abonnement.
//
// Comme les autres boutiques, ce composant n'envoie AUCUN montant : il demande
// l'ouverture d'une souscription et suit l'URL que le serveur lui rend. Le lot
// n'arrive qu'après le paiement, par le webhook Stripe.
import { useState } from "react";
import Image from "next/image";
import { useLocale, useTranslations } from "next-intl";
import AmPanel from "@/components/ui/AmPanel";
import AmHeading from "@/components/ui/AmHeading";
import GoldCoin from "@/components/shared/GoldCoin";
import { AmButton } from "@/components/ui/AmButton";
import { GeoNotice, useGeo } from "@/components/shared/GeoProvider";
import AdultConfirm from "@/components/shared/AdultConfirm";
import WithdrawalWaiverConfirm from "@/components/shared/WithdrawalWaiverConfirm";
import { useVocab } from "@/i18n/useVocab";
import HeroPowerDescriptionOverlay from "@/components/game/HeroPowerDescriptionOverlay";
import type { HeroDefinition } from "@/lib/game/types";
import type { SubscriptionOfferData } from "@/lib/payments/subscription-offer";

export default function SubscriptionOffer({
  offer, subscribed, titre = "h1",
}: {
  offer: SubscriptionOfferData;
  /** Abonné : l'offre reste visible (c'est l'édition qu'il reçoit), sans bouton. */
  subscribed: boolean;
  /** `h2` quand le suivi de l'abonné ouvre la page à sa place. */
  titre?: "h1" | "h2";
}) {
  const t = useTranslations("shop");
  const locale = useLocale();
  const vocab = useVocab();
  const geo = useGeo();
  // Le lot contient de l'or ET des tickets : il faut les deux ouverts.
  const ouvert = geo.features.gold_purchases && geo.features.tickets;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [accord, setAccord] = useState(false);
  const [majorite, setMajorite] = useState<number | null>(null);
  const [pouvoir, setPouvoir] = useState<HeroDefinition | null>(null);

  const euros = new Intl.NumberFormat(locale, { style: "currency", currency: "EUR", numberingSystem: "latn" })
    .format(offer.priceCents / 100);
  const mois = offer.month && new Date(`${offer.month}T12:00:00Z`)
    .toLocaleDateString(locale, { month: "long", year: "numeric", timeZone: "UTC", numberingSystem: "latn" });

  async function subscribe() {
    setPending(true);
    setError(null);
    try {
      const res = await fetch("/api/checkout/subscription", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ withdrawal_waiver: true }),
      });
      const data = await res.json();
      if (data.code === "age_required") {
        setMajorite(data.minAge ?? geo.minAge);
        setPending(false);
        return;
      }
      if (!res.ok || !data.url) {
        setError(data.code === "already_subscribed" ? t("sub_already") : data.error ?? t("payment_error"));
        setPending(false);
        return;
      }
      window.location.assign(data.url);
    } catch {
      setError(t("payment_error"));
      setPending(false);
    }
  }

  return (
    <section className="mx-auto max-w-5xl px-4 pt-12">
      <AmHeading as={titre} eyebrow={t("sub_eyebrow")} subtitle={t("sub_subtitle")}>
        {t("sub_title")}
      </AmHeading>

      <AmPanel corners className="mt-10 p-6 md:p-8">
        <p className="text-center font-display text-lg font-bold uppercase tracking-[0.12em] text-am-ink md:text-xl">
          {mois ? t("sub_edition", { month: mois }) : t("sub_soon_title")}
          {offer.alliance && (
            <>
              <span className="text-am-ink-faint"> · </span>
              <span className="text-am-ember">{vocab.allianceName(offer.alliance)}</span>
            </>
          )}
        </p>

        {!mois && <p className="mx-auto mt-4 max-w-xl text-center text-sm text-am-ink-2">{t("sub_soon")}</p>}

        {offer.items.length > 0 && <div className="mt-6 grid gap-4 sm:grid-cols-3">
          {offer.items.map((item) => (
            <div key={item.kind} className="flex flex-col items-center gap-3 text-center">
              <div
                className={`relative aspect-[4/3] w-full overflow-hidden rounded-lg border border-am-gold/25 bg-am-bg-2${item.hero ? " cursor-help" : ""}`}
                // Clic droit à la souris ; simple toucher sur tablette, où il n'existe pas.
                onContextMenu={item.hero ? (e) => { e.preventDefault(); setPouvoir(item.hero ?? null); } : undefined}
                onClick={item.hero ? () => setPouvoir(item.hero ?? null) : undefined}
              >
                {item.image && (
                  <Image src={item.image} alt="" fill unoptimized sizes="(min-width: 640px) 300px, 100vw" className="object-cover" />
                )}
              </div>
              <span className="text-xs uppercase tracking-[0.18em] text-am-ink-3">{t(`sub_item_${item.kind}`)}</span>
              <span className="text-sm font-semibold text-am-ink">{item.name}</span>
            </div>
          ))}
        </div>}

        <ul className="mx-auto mt-8 max-w-xl space-y-2 text-sm text-am-ink-2">
          <li>{t("sub_line_edition")}</li>
          <li>{t("sub_line_tickets", { count: offer.tickets })}</li>
          <li className="flex flex-wrap items-center gap-1">
            {t.rich("sub_line_gold", { gold: offer.gold, step: offer.goldStep, coin: () => <GoldCoin size={14} /> })}
          </li>
        </ul>

        <div className="mt-8 flex flex-col items-center gap-3">
          <span className="text-2xl font-bold text-am-gold">{t("sub_price", { price: euros })}</span>
          {subscribed ? (
            <p className="text-sm text-am-jade">{t("sub_already")}</p>
          ) : !offer.forSale ? (
            // Hors vente : la page présente l'offre, sans moyen de souscrire.
            mois && <p className="max-w-xl text-center text-sm text-am-ink-2">{t("sub_unavailable")}</p>
          ) : ouvert ? (
            <AmButton onClick={() => setAccord(true)} disabled={pending} className="w-full max-w-xs">
              {pending ? t("redirecting") : t("sub_cta")}
            </AmButton>
          ) : (
            <GeoNotice className="max-w-xl" />
          )}
          {error && <p className="text-center text-sm text-red-300" role="alert">{error}</p>}
        </div>

        <p className="mt-8 text-center text-xs text-am-ink-3">{t("sub_note")}</p>
      </AmPanel>

      {pouvoir && <HeroPowerDescriptionOverlay heroDef={pouvoir} onClose={() => setPouvoir(null)} />}
      {accord && (
        <WithdrawalWaiverConfirm
          onCancel={() => setAccord(false)}
          onConfirmed={() => { setAccord(false); void subscribe(); }}
        />
      )}
      {majorite != null && (
        <AdultConfirm
          minAge={majorite}
          onCancel={() => setMajorite(null)}
          onConfirmed={() => { setMajorite(null); void subscribe(); }}
        />
      )}
    </section>
  );
}
