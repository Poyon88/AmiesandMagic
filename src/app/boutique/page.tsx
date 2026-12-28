import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import GoldShop from "@/components/payments/GoldShop";
import AllianceShop from "@/components/payments/AllianceShop";
import SubscriptionTeaser from "@/components/payments/SubscriptionTeaser";
import { publicGoldPacks } from "@/lib/payments/config";
import { liveSubscription } from "@/lib/payments/subscription";
import { offreAbonnement } from "@/lib/payments/subscription-offer";
import PageChrome from "@/components/shared/PageChrome";

export const metadata = { title: "Boutique — Armies of Legends" };

export default async function BoutiquePage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // Le catalogue d'or est servi SANS `price_id` ni nom de variable
  // d'environnement : le navigateur voit ce qu'il y a à vendre, jamais la
  // configuration de facturation.
  //
  // L'or D'ABORD (bourses et coffre), les alliances ensuite : les alliances se
  // paient en or, on présente donc la monnaie avant ce qu'elle achète. La
  // section des alliances se charge côté client et disparaît d'elle-même tant
  // que la migration n'est pas appliquée.
  //
  // Ne sont PAS ici, chacun ayant sa propre page : la forge d'essence
  // (/essence, l'essence ne s'achète pas), les tickets de tournoi (/tickets) et
  // l'abonnement (/abonnement), dont il ne reste ici qu'un bandeau d'accroche
  // en tête : c'est l'offre qui réunit tout le reste (or, tickets, édition du
  // mois).
  const [offre, abonnement] = await Promise.all([
    offreAbonnement(supabase),
    liveSubscription(supabase, user.id),
  ]);

  return (
    <PageChrome>
      <SubscriptionTeaser offer={offre} subscribed={!!abonnement} />
      <GoldShop packs={publicGoldPacks()} />
      <div className="mx-auto max-w-5xl px-4">
        <div className="am-rule-diamond mx-auto w-40" aria-hidden="true" />
      </div>
      <AllianceShop />
    </PageChrome>
  );
}
