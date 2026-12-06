import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import AmHeading from "@/components/ui/AmHeading";
import PageChrome from "@/components/shared/PageChrome";
import SubscriptionStatus, { type DeliveryView, type SubscriptionView } from "@/components/payments/SubscriptionStatus";
import { subscriptionGoldFor } from "@/lib/payments/config";
import { liveSubscription } from "@/lib/payments/subscription";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  const t = await getTranslations("account");
  return { title: `${t("sub_title")} — Armies of Legends` };
}

export default async function AbonnementPage({
  searchParams,
}: {
  searchParams: Promise<{ bienvenue?: string }>;
}) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const t = await getTranslations("account");

  // Lecture sous RLS : le joueur ne voit que son abonnement et ses lots. Avant
  // la migration, les deux requêtes rendent une erreur et la page affiche
  // simplement « pas d'abonnement ».
  const sub = await liveSubscription(supabase, user.id);
  const { data: lots } = await supabase
    .from("subscription_deliveries")
    .select("id, subscription_id, created_at, month_index, gold, tickets, edition_month, edition_delivered_at, revoked_at")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(36);

  const deliveries: DeliveryView[] = (lots ?? []).map((l) => ({
    id: l.id as string,
    createdAt: l.created_at as string,
    monthIndex: l.month_index as number,
    gold: l.gold as number,
    tickets: l.tickets as number,
    edition: l.revoked_at ? "revoked" : !l.edition_month ? "none" : l.edition_delivered_at ? "delivered" : "pending",
  }));

  let subscription: SubscriptionView | null = null;
  if (sub) {
    const months = (lots ?? []).filter((l) => l.subscription_id === sub.id && !l.revoked_at).length;
    subscription = {
      status: sub.status,
      currentPeriodEnd: sub.current_period_end,
      cancelAtPeriodEnd: sub.cancel_at_period_end,
      months,
      nextGold: subscriptionGoldFor(months + 1),
    };
  }

  return (
    <PageChrome>
      <div className="mx-auto max-w-3xl px-4 pb-16">
        <AmHeading eyebrow={t("eyebrow")} subtitle={t("sub_subtitle")}>
          {t("sub_title")}
        </AmHeading>
        <div className="mt-10">
          <SubscriptionStatus
            subscription={subscription}
            deliveries={deliveries}
            welcome={(await searchParams).bienvenue === "1"}
          />
        </div>
      </div>
    </PageChrome>
  );
}
