// Abonnement mensuel — lectures partagées par les routes et les pages.
//
// Aucune écriture ici : le lot n'est distribué que par le webhook Stripe
// (src/lib/payments/subscription-webhook.ts).
import type { SupabaseClient } from "@supabase/supabase-js";
import { SUBSCRIPTION_LIVE_STATUSES } from "./config";

/** Premier jour du mois en cours À PARIS, au format AAAA-MM-01 : la clé d'une
 *  édition. Même règle que la base (`AT TIME ZONE 'Europe/Paris'`). */
export function editionMonth(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Paris", year: "numeric", month: "2-digit",
  }).formatToParts(now);
  const year = parts.find((p) => p.type === "year")!.value;
  const month = parts.find((p) => p.type === "month")!.value;
  return `${year}-${month}-01`;
}

/** Mois suivant celui d'une clé d'édition. */
export function nextEditionMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
}

export interface SubscriptionRow {
  id: string;
  status: string;
  started_at: string;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  ended_at: string | null;
}

/** Abonnement EN COURS du joueur, ou null. */
export async function liveSubscription(supabase: SupabaseClient, userId: string): Promise<SubscriptionRow | null> {
  const { data } = await supabase
    .from("subscriptions")
    .select("id, status, started_at, current_period_end, cancel_at_period_end, ended_at")
    .eq("user_id", userId)
    .is("ended_at", null)
    .in("status", SUBSCRIPTION_LIVE_STATUSES as string[])
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data as SubscriptionRow | null) ?? null;
}

export interface EditionRow {
  month: string;
  alliance: string | null;
  hero_id: number | null;
  board_id: number | null;
  card_back_id: number | null;
  published_at: string | null;
}

/** Édition PUBLIÉE d'un mois, ou null. */
export async function publishedEdition(supabase: SupabaseClient, month: string): Promise<EditionRow | null> {
  const { data } = await supabase
    .from("subscription_editions")
    .select("month, alliance, hero_id, board_id, card_back_id, published_at")
    .eq("month", month)
    .not("published_at", "is", null)
    .maybeSingle();
  return (data as EditionRow | null) ?? null;
}
