export type TransactionType =
  | 'admin_credit'
  | 'admin_debit'
  | 'purchase'
  | 'reward_victory'
  | 'reward_quest'
  | 'shop_booster'
  | 'shop_card'
  | 'shop_cosmetic'
  | 'refund'
  | 'subscription'
  | 'auction_escrow'
  | 'auction_refund'
  | 'auction_sale'
  | 'auction_commission';

export interface Wallet {
  user_id: string;
  balance: number;
  created_at: string;
  updated_at: string;
}

export interface WalletTransaction {
  id: string;
  user_id: string;
  type: TransactionType;
  amount: number;
  balance_after: number;
  description: string | null;
  metadata: Record<string, unknown>;
  created_by: string | null;
  created_at: string;
}

export interface AdjustBalanceResult {
  new_balance: number;
  transaction_id: string;
}

// ─── Essence ──────────────────────────────────────────────────────────────────
export type EssenceTransactionType = 'admin_credit' | 'admin_debit' | 'craft' | 'reward_tournament' | 'reward_daily_win' | 'reward_tutorial';

export interface EssenceTransaction {
  id: string;
  type: EssenceTransactionType;
  amount: number;
  essence_after: number;
  description: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

/** Résultat de `craft_with_essence`, enrichi par la route de l'objet tiré. */
export interface CraftResult {
  kind: 'card' | 'hero';
  rarity: string;
  alliance: string | null;
  faction: string | null;
  id: number;
  print_number: number;
  max_prints: number;
  /** Vrai si la rareté tirée était épuisée et qu'on est descendu d'un cran. */
  fallback: boolean;
  /** Vrai pour la première forge d'un joueur : carte de son alliance de
   *  départ, Rare au plus. Absent sur une base antérieure à cette règle. */
  first_craft?: boolean;
  /** Solde d'essence après la forge. */
  essence: number;
  /** Ligne `cards` complète (kind = 'card') ou héros (kind = 'hero'). */
  card?: Record<string, unknown>;
  hero?: { id: number; name: string; thumbnail_url: string | null; race: string | null };
}

// ─── Crédits marché ───────────────────────────────────────────────────────────
export type CreditTransactionType =
  | 'admin_credit' | 'admin_debit' | 'reward_tournament' | 'auction_escrow' | 'auction_refund';

/** Un lot de crédits : il expire en bloc à `expires_at`. */
export interface CreditGrant {
  id: string;
  amount: number;
  spent: number;
  expires_at: string;
  source: string;
  created_at: string;
}

export interface CreditTransaction {
  id: string;
  type: CreditTransactionType;
  amount: number;
  balance_after: number;
  description: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

/** Réponse de GET /api/credits. */
export interface CreditsSummary {
  balance: number;
  /** Prochaine échéance d'un lot actif, et le reliquat qui expire alors. */
  nextExpiry: { at: string; amount: number } | null;
  grants: CreditGrant[];
  transactions: CreditTransaction[];
}
