"use client";

// « Mon abonnement » : état, ancienneté, prochain lot, lots reçus. La
// résiliation et le moyen de paiement se gèrent dans le portail Stripe.
import { useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import AmPanel from "@/components/ui/AmPanel";
import GoldCoin from "@/components/shared/GoldCoin";
import { AmButton } from "@/components/ui/AmButton";

export interface SubscriptionView {
  status: string;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  /** Mois ininterrompus déjà payés. */
  months: number;
  nextGold: number;
}
export interface DeliveryView {
  id: string;
  createdAt: string;
  monthIndex: number;
  gold: number;
  tickets: number;
  /** delivered | pending | none | revoked */
  edition: string;
}

export default function SubscriptionStatus({
  subscription, deliveries, welcome,
}: { subscription: SubscriptionView | null; deliveries: DeliveryView[]; welcome: boolean }) {
  const t = useTranslations("account");
  const locale = useLocale();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const date = (iso: string) => new Date(iso).toLocaleDateString(locale, { dateStyle: "long", numberingSystem: "latn" });

  async function openPortal() {
    setPending(true);
    setError(null);
    try {
      const res = await fetch("/api/account/subscription/portal", { method: "POST" });
      const data = await res.json();
      if (!res.ok || !data.url) {
        setError(data.error ?? t("sub_portal_error"));
        setPending(false);
        return;
      }
      window.location.assign(data.url);
    } catch {
      setError(t("sub_portal_error"));
      setPending(false);
    }
  }

  return (
    <div className="space-y-6">
      {welcome && (
        <AmPanel className="border border-am-jade/40 p-5">
          <p className="text-sm text-am-ink-2">{t("sub_welcome")}</p>
        </AmPanel>
      )}

      <AmPanel corners className="p-6">
        {subscription ? (
          <div className="space-y-3 text-sm text-am-ink-2">
            <p className="text-lg font-semibold text-am-ink">
              {subscription.status === "past_due" ? t("sub_state_past_due") : t("sub_state_active")}
            </p>
            {subscription.status === "past_due" && <p className="text-red-300">{t("sub_past_due_hint")}</p>}
            <p>{t("sub_months", { count: subscription.months })}</p>
            {subscription.currentPeriodEnd && (
              <p>
                {subscription.cancelAtPeriodEnd
                  ? t("sub_ends_on", { date: date(subscription.currentPeriodEnd) })
                  : t("sub_renews_on", { date: date(subscription.currentPeriodEnd) })}
              </p>
            )}
            {!subscription.cancelAtPeriodEnd && (
              <p className="flex flex-wrap items-center gap-1">
                {t.rich("sub_next_gold", { gold: subscription.nextGold, coin: () => <GoldCoin size={14} /> })}
              </p>
            )}
            <AmButton onClick={openPortal} disabled={pending} variant="ghost" size="sm" className="mt-2">
              {pending ? t("loading") : t("sub_manage")}
            </AmButton>
            {error && <p className="text-red-300" role="alert">{error}</p>}
          </div>
        ) : (
          <div className="space-y-3 text-sm text-am-ink-2">
            <p className="text-lg font-semibold text-am-ink">{t("sub_state_none")}</p>
            <Link href="/boutique" className="text-am-gold underline-offset-2 hover:underline">{t("sub_see_offer")}</Link>
          </div>
        )}
      </AmPanel>

      {deliveries.length > 0 && (
        <AmPanel className="overflow-x-auto p-0">
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase tracking-wider text-am-ink-3">
              <tr>
                <th className="px-4 py-3">{t("col_date")}</th>
                <th className="px-4 py-3">{t("sub_col_month")}</th>
                <th className="px-4 py-3">{t("sub_col_lot")}</th>
                <th className="px-4 py-3">{t("sub_col_edition")}</th>
              </tr>
            </thead>
            <tbody>
              {deliveries.map((d) => (
                <tr key={d.id} className="border-t border-white/5 text-am-ink-2">
                  <td className="px-4 py-3">{new Date(d.createdAt).toLocaleDateString(locale, { numberingSystem: "latn" })}</td>
                  <td className="px-4 py-3 tabular-nums">{d.monthIndex}</td>
                  <td className="px-4 py-3">
                    <span className="inline-flex items-center gap-1">
                      {t.rich("sub_lot", { gold: d.gold, tickets: d.tickets, coin: () => <GoldCoin size={13} /> })}
                    </span>
                  </td>
                  <td className="px-4 py-3">{t(`sub_edition_${d.edition}`)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </AmPanel>
      )}
    </div>
  );
}
