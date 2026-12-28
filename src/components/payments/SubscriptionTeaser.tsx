"use client";

// Bandeau d'abonnement de la boutique : une ligne d'accroche (édition du mois,
// prix) qui mène à la page /abonnement. Le détail du lot et la souscription
// n'y sont pas — ils ont leur page.
import { useLocale, useTranslations } from "next-intl";
import AmPanel from "@/components/ui/AmPanel";
import { AmLinkButton } from "@/components/ui/AmButton";
import { useGeo } from "@/components/shared/GeoProvider";
import { useVocab } from "@/i18n/useVocab";
import type { SubscriptionOfferData } from "@/lib/payments/subscription-offer";

export default function SubscriptionTeaser({ offer, subscribed }: { offer: SubscriptionOfferData; subscribed: boolean }) {
  const t = useTranslations("shop");
  const locale = useLocale();
  const vocab = useVocab();
  const geo = useGeo();
  // Même condition que le bouton de l'en-tête : pas d'accroche là où
  // l'abonnement ne se vend pas.
  if (!geo.features.gold_purchases || !geo.features.tickets) return null;

  const euros = new Intl.NumberFormat(locale, { style: "currency", currency: "EUR", numberingSystem: "latn" })
    .format(offer.priceCents / 100);
  const mois = offer.month && new Date(`${offer.month}T12:00:00Z`)
    .toLocaleDateString(locale, { month: "long", year: "numeric", timeZone: "UTC", numberingSystem: "latn" });

  return (
    <section className="mx-auto max-w-5xl px-4 pt-12">
      <AmPanel className="flex flex-col items-center gap-4 p-5 text-center md:flex-row md:justify-between md:text-left">
        <div>
          <p className="font-display text-xs uppercase tracking-[0.28em] text-am-arcane-bright/80">{t("sub_eyebrow")}</p>
          <p className="mt-1 font-display text-lg font-bold text-am-ink">
            {mois ? t("sub_edition", { month: mois }) : t("sub_title")}
            {offer.alliance && (
              <>
                <span className="text-am-ink-faint"> · </span>
                <span className="text-am-ember">{vocab.allianceName(offer.alliance)}</span>
              </>
            )}
          </p>
          <p className="mt-1 text-sm text-am-ink-2">{t("sub_price", { price: euros })}</p>
        </div>
        <AmLinkButton href="/abonnement" variant="ghost" size="sm">
          {subscribed ? t("sub_manage") : t("sub_teaser_cta")}
        </AmLinkButton>
      </AmPanel>
    </section>
  );
}
