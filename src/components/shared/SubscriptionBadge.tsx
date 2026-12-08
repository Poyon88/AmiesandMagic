"use client";

// Entrée « Abonnement » de l'en-tête, à côté des soldes : elle mène à la page
// /abonnement (offre du mois et suivi de l'abonné). Comme les autres badges,
// elle se décide seule, sans passer par les props de HomeHeader.
//
// Masquée là où l'abonnement ne se vend pas : son lot contient de l'or ET des
// tickets, il faut les deux ouverts.
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useGeo } from "@/components/shared/GeoProvider";

export default function SubscriptionBadge() {
  const t = useTranslations("shop");
  const geo = useGeo();
  if (!geo.features.gold_purchases || !geo.features.tickets) return null;

  return (
    <Link
      href="/abonnement"
      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-am-bg-0/60 am-gild-border text-sm font-semibold text-am-gold"
      aria-label={t("sub_eyebrow")}
      title={t("sub_badge_title")}
    >
      <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M3 18h18v2H3zM3 7l4.5 4L12 4l4.5 7L21 7l-1.6 9H4.6z" />
      </svg>
      <span className="hidden lg:inline">{t("sub_eyebrow")}</span>
    </Link>
  );
}
