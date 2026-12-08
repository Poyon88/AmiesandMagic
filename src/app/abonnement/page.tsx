import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import AmHeading from "@/components/ui/AmHeading";
import PageChrome from "@/components/shared/PageChrome";
import SubscriptionOffer from "@/components/payments/SubscriptionOffer";
import SubscriptionStatus, { type DeliveryView, type SubscriptionView } from "@/components/payments/SubscriptionStatus";
import { subscriptionGoldFor } from "@/lib/payments/config";
import { liveSubscription } from "@/lib/payments/subscription";
import { offreAbonnement } from "@/lib/payments/subscription-offer";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  const t = await getTranslations("shop");
  return { title: `${t("sub_eyebrow")} — Armies of Legends` };
}

// L'abonnement a SA page : l'offre du mois ET le suivi de l'abonné (état,
// ancienneté, lots reçus), auparavant répartis entre la tête de la boutique et
// /compte/abonnement. On y arrive par le bouton de l'en-tête, le bandeau de la
// boutique, les notifications et le retour de Stripe.
//
// L'abonné voit d'abord son suivi, puis l'édition du mois ; les autres voient
// l'offre, puis leurs anciens lots s'ils en ont. Hors vente (édition du mois
// pas encore publiée), l'offre se présente sans bouton de souscription.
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
  // la migration, les requêtes rendent une erreur et la page montre l'offre
  // hors vente, sans suivi.
  const [offre, sub, { data: lots }, params] = await Promise.all([
    offreAbonnement(supabase),
    liveSubscription(supabase, user.id),
    supabase
      .from("subscription_deliveries")
      .select("id, subscription_id, created_at, month_index, gold, tickets, edition_month, edition_delivered_at, revoked_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(36),
    searchParams,
  ]);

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

  // Le retour de Stripe précède parfois le webhook : le mot de bienvenue
  // s'affiche alors sans abonnement encore enregistré.
  const welcome = params.bienvenue === "1";
  const aSuivre = !!subscription || deliveries.length > 0 || welcome;
  const suivi = aSuivre && (
    <section className="mx-auto max-w-3xl px-4 pt-12">
      <AmHeading as={subscription ? "h1" : "h2"} eyebrow={t("eyebrow")} subtitle={t("sub_subtitle")}>
        {t("sub_title")}
      </AmHeading>
      <div className="mt-10">
        <SubscriptionStatus subscription={subscription} deliveries={deliveries} welcome={welcome} />
      </div>
    </section>
  );
  const offreVue = <SubscriptionOffer offer={offre} subscribed={!!subscription} titre={subscription ? "h2" : "h1"} />;

  return (
    <PageChrome>
      <div className="pb-16">
        {subscription ? <>{suivi}{offreVue}</> : <>{offreVue}{suivi}</>}
      </div>
    </PageChrome>
  );
}
