export type AuctionStatus = 'active' | 'ended_sold' | 'ended_unsold' | 'cancelled';
export type SellerType = 'player' | 'admin';
export type ItemSourceType = 'collection' | 'print' | 'admin' | 'board_print' | 'card_back_print';
export type NotificationType =
  | 'auction_outbid'
  | 'auction_won'
  | 'auction_sold'
  | 'auction_ended_unsold'
  | 'auction_cancelled'
  | 'credits_expiring'
  | 'feedback_reply'
  | 'feedback_shipped'
  | 'subscription_delivered'
  | 'subscription_payment_failed'
  | 'subscription_edition_missing'
  | 'reward_gift';

export interface AuctionSettings {
  id: number;
  commission_rate: number;
  min_bid_increment: number;
  allowed_durations: number[];
  max_items_per_lot: number;
  is_marketplace_open: boolean;
  updated_at: string;
  updated_by: string | null;
}

export interface Auction {
  id: string;
  seller_id: string;
  seller_type: SellerType;
  status: AuctionStatus;
  starting_bid: number;
  buyout_price: number | null;
  current_bid: number | null;
  current_bidder_id: string | null;
  bid_count: number;
  commission_rate: number;
  duration_minutes: number;
  starts_at: string;
  ends_at: string;
  settled_at: string | null;
  created_at: string;
}

export interface AuctionWithDetails extends Auction {
  items: AuctionItemWithCard[];
  seller_username?: string;
  /** Détail seulement : pourquoi le visiteur ne peut pas miser, sinon null. */
  viewer_bid_block?: "already_owned" | "already_bidding" | null;
  current_bidder_username?: string;
}

export interface AuctionItem {
  id: string;
  auction_id: string;
  card_id: number | null;
  board_id: number | null;
  card_back_id: number | null;
  source_type: ItemSourceType;
  source_id: number | null;
  quantity: number;
  created_at: string;
}

export interface AuctionBoardSummary {
  id: number;
  name: string;
  image_url: string;
  rarity: string | null;
  max_prints: number | null;
}

export interface AuctionCardBackSummary {
  id: number;
  name: string;
  image_url: string;
  rarity: string | null;
  max_prints: number | null;
}

export interface AuctionItemWithCard extends AuctionItem {
  card: import("@/lib/game/types").Card | null;
  board?: AuctionBoardSummary | null;
  card_back?: AuctionCardBackSummary | null;
  /** Numéro d'exemplaire dans la série limitée, et taille de la série.
   *  Renseignés par `attachPrintNumbers` ; absents pour une enchère système,
   *  qui ne porte pas encore de tirage attribué. */
  print_number?: number | null;
  max_prints?: number | null;
}

export interface AuctionBid {
  id: string;
  auction_id: string;
  bidder_id: string;
  amount: number;
  is_buyout: boolean;
  wallet_tx_id: string | null;
  refund_tx_id: string | null;
  /** Part payée en crédits marché (ventes de la plateforme seulement). */
  credits_amount?: number;
  /** Part payée en or ; null pour les mises antérieures aux crédits (tout en or). */
  gold_amount?: number | null;
  created_at: string;
  bidder_username?: string;
}

export interface Notification {
  id: string;
  user_id: string;
  type: NotificationType;
  title: string;
  message: string;
  metadata: Record<string, unknown>;
  is_read: boolean;
  created_at: string;
}

export interface AuctionFilters {
  search?: string;
  alliance?: string;
  rarity?: string;
  card_type?: string;
  min_price?: number;
  max_price?: number;
  sort?: 'ending_soon' | 'price_asc' | 'price_desc' | 'newest';
  page?: number;
  limit?: number;
}

export interface CreateAuctionPayload {
  items: {
    card_id?: number | null;
    board_id?: number | null;
    card_back_id?: number | null;
    source_type: ItemSourceType;
    source_id?: number;
    quantity: number;
  }[];
  starting_bid: number;
  buyout_price?: number;
  duration_minutes: number;
}

export interface PlaceBidPayload {
  amount: number;
  is_buyout?: boolean;
}
