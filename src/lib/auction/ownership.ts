import type { SupabaseClient } from "@supabase/supabase-js";

/** Pourquoi le joueur ne peut pas miser sur une enchère. Sert aussi de code
 *  d'erreur à la route, reconnu par l'interface. */
export type BlocageMise = "already_owned" | "already_bidding";

/**
 * Le joueur peut-il miser sur cette enchère ?
 *
 * RÈGLE (2026-12-06) : un joueur ne détient qu'un exemplaire d'une carte
 * limitée. Il ne peut donc ni enchérir ni acheter immédiatement un lot qui
 * contient une carte :
 *   • dont il possède déjà un exemplaire (`already_owned`) ;
 *   • sur laquelle il est déjà le MEILLEUR enchérisseur d'une autre enchère en
 *     cours (`already_bidding`) — sinon il pourrait en gagner deux. Une fois
 *     surenchéri ailleurs, il redevient libre de miser ici.
 * La forge d'essence applique la même règle de son côté (`craft_with_essence`).
 *
 * « Posséder » = être `owner_id` d'un `card_prints` de cette carte. Les
 * plateaux et dos de carte d'un lot ne sont pas concernés. Une enchère échue
 * mais pas encore réglée compte toujours : son meilleur enchérisseur va la
 * remporter.
 */
export async function blocageMise(
  supabase: SupabaseClient,
  userId: string,
  auctionId: string,
): Promise<BlocageMise | null> {
  const { data: items } = await supabase
    .from("auction_items")
    .select("card_id")
    .eq("auction_id", auctionId)
    .not("card_id", "is", null);
  const cardIds = [...new Set((items ?? []).map((i) => i.card_id as number))];
  if (cardIds.length === 0) return null;

  const { data: prints } = await supabase
    .from("card_prints")
    .select("card_id")
    .eq("owner_id", userId)
    .in("card_id", cardIds)
    .limit(1);
  if (prints?.length) return "already_owned";

  const { data: enTete } = await supabase
    .from("auctions")
    .select("id")
    .eq("status", "active")
    .eq("current_bidder_id", userId)
    .neq("id", auctionId);
  const autres = (enTete ?? []).map((a) => a.id as string);
  if (autres.length === 0) return null;

  const { data: memes } = await supabase
    .from("auction_items")
    .select("auction_id")
    .in("auction_id", autres)
    .in("card_id", cardIds)
    .limit(1);
  return memes?.length ? "already_bidding" : null;
}
