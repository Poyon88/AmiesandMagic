import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import GoldShop from "@/components/payments/GoldShop";
import FactionShop from "@/components/payments/FactionShop";
import SubscriptionOffer, { type SubscriptionOfferData } from "@/components/payments/SubscriptionOffer";
import { publicGoldPacks, SUBSCRIPTION, subscriptionGoldFor } from "@/lib/payments/config";
import { editionMonth, liveSubscription, publishedEdition } from "@/lib/payments/subscription";
import { mapHeroRow, type HeroRow } from "@/lib/game/match-setup";
import type { SupabaseClient } from "@supabase/supabase-js";
import PageChrome from "@/components/shared/PageChrome";

export const metadata = { title: "Boutique — Armies of Legends" };

/** L'offre d'abonnement, ou null si elle n'est pas en vente : prix Stripe non
 *  configuré, ou édition du mois pas encore publiée (y compris tant que la
 *  migration n'est pas appliquée — la lecture échoue et rend null). */
async function offreAbonnement(supabase: SupabaseClient): Promise<SubscriptionOfferData | null> {
  if (!process.env[SUBSCRIPTION.priceEnvVar]) return null;
  const edition = await publishedEdition(supabase, editionMonth());
  if (!edition) return null;

  const [hero, board, back] = await Promise.all([
    edition.hero_id == null ? null
      : supabase.from("heroes").select("*").eq("id", edition.hero_id).maybeSingle(),
    edition.board_id == null ? null
      : supabase.from("game_boards").select("name, image_url").eq("id", edition.board_id).maybeSingle(),
    edition.card_back_id == null ? null
      : supabase.from("card_backs").select("name, image_url").eq("id", edition.card_back_id).maybeSingle(),
  ]);
  const items: SubscriptionOfferData["items"] = [];
  if (hero?.data) items.push({ kind: "hero", name: hero.data.name, image: hero.data.thumbnail_url ?? null, hero: mapHeroRow(hero.data as HeroRow) ?? undefined });
  if (board?.data) items.push({ kind: "board", name: board.data.name, image: board.data.image_url ?? null });
  if (back?.data) items.push({ kind: "card_back", name: back.data.name, image: back.data.image_url ?? null });

  return {
    priceCents: SUBSCRIPTION.displayPriceCents,
    tickets: SUBSCRIPTION.tickets,
    gold: subscriptionGoldFor(1),
    goldStep: SUBSCRIPTION.goldStep,
    month: edition.month,
    faction: edition.faction,
    items,
  };
}

export default async function BoutiquePage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // Le catalogue d'or est servi SANS `price_id` ni nom de variable
  // d'environnement : le navigateur voit ce qu'il y a à vendre, jamais la
  // configuration de facturation.
  //
  // L'or D'ABORD (bourses et coffre), les factions ensuite : les factions se
  // paient en or, on présente donc la monnaie avant ce qu'elle achète. La
  // section des factions se charge côté client et disparaît d'elle-même tant
  // que la migration n'est pas appliquée.
  //
  // Ne sont PAS ici, chacun ayant sa propre page : la forge d'essence
  // (/essence, l'essence ne s'achète pas) et les tickets de tournoi (/tickets).
  // L'abonnement en tête, quand il est en vente : c'est l'offre qui réunit
  // tout le reste (or, tickets, édition du mois).
  const [offre, abonnement] = await Promise.all([
    offreAbonnement(supabase),
    liveSubscription(supabase, user.id),
  ]);

  return (
    <PageChrome>
      {offre && <SubscriptionOffer offer={offre} subscribed={!!abonnement} />}
      <GoldShop packs={publicGoldPacks()} />
      <div className="mx-auto max-w-5xl px-4">
        <div className="am-rule-diamond mx-auto w-40" aria-hidden="true" />
      </div>
      <FactionShop />
    </PageChrome>
  );
}
