// L'offre d'abonnement telle qu'on la MONTRE : page /abonnement et bandeau de
// la boutique. Lecture seule, côté serveur.
import type { SupabaseClient } from "@supabase/supabase-js";
import { SUBSCRIPTION, subscriptionGoldFor } from "@/lib/payments/config";
import { editionMonth, publishedEdition } from "@/lib/payments/subscription";
import { mapHeroRow, type HeroRow } from "@/lib/game/match-setup";
import type { HeroDefinition } from "@/lib/game/types";

export interface SubscriptionOfferData {
  priceCents: number;
  tickets: number;
  gold: number;
  goldStep: number;
  /** En vente : prix Stripe configuré ET édition du mois publiée. Faux, l'offre
   *  se présente sans bouton de souscription. */
  forSale: boolean;
  /** Clé du mois (AAAA-MM-01) de l'édition publiée ; null si elle n'est pas
   *  encore sortie (y compris tant que la migration n'est pas appliquée — la
   *  lecture échoue et rend null). */
  month: string | null;
  alliance: string | null;
  /** `hero` : la définition complète du héros de l'édition, pour montrer son
   *  pouvoir au clic droit (ou au toucher) sur sa vignette. */
  items: { kind: "hero" | "board" | "card_back"; name: string; image: string | null; hero?: HeroDefinition }[];
}

export async function offreAbonnement(supabase: SupabaseClient): Promise<SubscriptionOfferData> {
  const edition = await publishedEdition(supabase, editionMonth());
  const items: SubscriptionOfferData["items"] = [];
  if (edition) {
    const [hero, board, back] = await Promise.all([
      edition.hero_id == null ? null
        : supabase.from("heroes").select("*").eq("id", edition.hero_id).maybeSingle(),
      edition.board_id == null ? null
        : supabase.from("game_boards").select("name, image_url").eq("id", edition.board_id).maybeSingle(),
      edition.card_back_id == null ? null
        : supabase.from("card_backs").select("name, image_url").eq("id", edition.card_back_id).maybeSingle(),
    ]);
    if (hero?.data) items.push({ kind: "hero", name: hero.data.name, image: hero.data.thumbnail_url ?? null, hero: mapHeroRow(hero.data as HeroRow) ?? undefined });
    if (board?.data) items.push({ kind: "board", name: board.data.name, image: board.data.image_url ?? null });
    if (back?.data) items.push({ kind: "card_back", name: back.data.name, image: back.data.image_url ?? null });
  }

  return {
    priceCents: SUBSCRIPTION.displayPriceCents,
    tickets: SUBSCRIPTION.tickets,
    gold: subscriptionGoldFor(1),
    goldStep: SUBSCRIPTION.goldStep,
    forSale: !!edition && !!process.env[SUBSCRIPTION.priceEnvVar],
    month: edition?.month ?? null,
    alliance: edition?.alliance ?? null,
    items,
  };
}
