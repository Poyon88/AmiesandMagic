-- ============================================================================
-- Armies of Legends — ENCHÈRES À BUDGET MAXIMUM (2026-12-29)
-- ============================================================================
--
-- Jusqu'ici, miser X faisait monter le prix à X. Désormais tout montant déposé
-- est un PLAFOND : le joueur dit jusqu'où il accepte d'aller, et le prix
-- affiché ne monte que du strict nécessaire pour qu'il garde ou prenne la tête.
--
-- RÈGLES (arbitrées avec l'auteur ; jumelle TypeScript : src/lib/auction/budget.ts)
--
--  1. Le plafond ENTIER est mis sous séquestre au dépôt (crédits d'abord aux
--     ventes de la plateforme, l'or complète). Une surenchère automatique ne
--     peut donc jamais échouer faute de fonds.
--  2. Dépôt recevable : ≥ mise de départ sans meneur, ≥ prix affiché +
--     incrément sinon, et toujours STRICTEMENT sous le prix d'achat immédiat.
--  3. Duel, meneur A (plafond MA) contre rival B (plafond MB), incrément i :
--       · MB ≥ MA + i  → B mène à MA + i ; A est remboursé en entier ;
--       · sinon        → A reste meneur à min(MA, MB + i) ; B est remboursé
--                        en entier aussitôt.
--     À égalité, ou si B dépasse A de moins d'un incrément, le premier arrivé
--     garde la tête.
--  4. Le meneur peut RELEVER son plafond (complément débité, prix inchangé,
--     aucune prolongation). Il ne peut ni le baisser ni le retirer.
--  5. Anti-sniping : tout dépôt recevable d'un RIVAL dans la fenêtre prolonge,
--     qu'il prenne la tête ou non.
--  6. Achat immédiat : inchangé, il clôt la vente et rembourse le meneur. Il
--     reste possible tant que la vente est ouverte (le prix affiché lui est
--     toujours inférieur, règle 2).
--  7. À la clôture le gagnant paie le PRIX AFFICHÉ ; le reste de son plafond
--     lui est rendu, l'or d'abord, puis des crédits s'il en reste à rendre.
--  8. Un plafond n'est JAMAIS lisible par un autre joueur. `auctions` et
--     `auction_bids` sont lisibles par tous : il vit donc dans une table à
--     part, `auction_budgets`.
--  9. Sonder le plafond d'un rival par petits dépôts est accepté (c'est le lot
--     de toute enchère à plafond caché), mais TRACÉ : chaque dépôt battu
--     laisse une ligne `beaten` dans `auction_budgets` et `auction_bids`.
--
-- Idempotente. Les fonctions qui déplacent de l'argent sont redéfinies d'un
-- seul tenant, comme dans les migrations précédentes.
-- ============================================================================

-- 1. Le séquestre des plafonds ------------------------------------------------
CREATE TABLE IF NOT EXISTS auction_budgets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auction_id UUID NOT NULL REFERENCES auctions(id) ON DELETE CASCADE,
  bidder_id UUID NOT NULL REFERENCES auth.users(id),
  -- Le plafond, entièrement sous séquestre : max_amount = credits + gold.
  max_amount INTEGER NOT NULL CHECK (max_amount > 0),
  credits_amount INTEGER NOT NULL DEFAULT 0 CHECK (credits_amount >= 0),
  gold_amount INTEGER NOT NULL DEFAULT 0 CHECK (gold_amount >= 0),
  -- Lots de crédits consommés, dans l'ordre de dépense (échéance la plus
  -- proche d'abord) : [{grant_id, amount}, …].
  credit_allocations JSONB,
  wallet_tx_id UUID,
  -- active   : plafond du meneur, argent sous séquestre ;
  -- beaten   : déposé et battu d'emblée par le plafond du meneur ;
  -- refunded : a mené, puis a été dépassé ou la vente a été annulée ;
  -- settled  : a remporté la vente.
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'beaten', 'refunded', 'settled')),
  -- Renseigné quand l'argent est sorti du séquestre (rendu et/ou payé).
  closed_at TIMESTAMPTZ,
  kept_amount INTEGER,          -- prix payé (settled), 0 sinon
  refunded_gold INTEGER,
  refunded_credits INTEGER,
  expired_credits INTEGER,      -- crédits échus pendant le séquestre, perdus
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT auction_budgets_split CHECK (max_amount = credits_amount + gold_amount)
);

-- Un seul plafond actif par vente : celui du meneur.
CREATE UNIQUE INDEX IF NOT EXISTS auction_budgets_one_active
  ON auction_budgets (auction_id) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS auction_budgets_bidder ON auction_budgets (bidder_id, created_at DESC);
CREATE INDEX IF NOT EXISTS auction_budgets_auction ON auction_budgets (auction_id, created_at);

-- 2. L'historique public des prix ----------------------------------------------
-- bid    : dépôt qui a pris la tête (montant = prix affiché obtenu) ;
-- auto   : surenchère automatique du meneur, son plafond ayant tenu ;
-- beaten : dépôt d'un rival battu d'emblée (montant = son plafond, désormais
--          sans secret puisqu'il a perdu) ;
-- buyout : achat immédiat.
-- Depuis cette migration ces lignes ne portent plus d'argent (gold_amount =
-- credits_amount = 0) : `refund_bid` est sans effet sur elles.
ALTER TABLE auction_bids ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'bid';
DO $$ BEGIN
  ALTER TABLE auction_bids
    ADD CONSTRAINT auction_bids_kind_check CHECK (kind IN ('bid', 'auto', 'beaten', 'buyout'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
UPDATE auction_bids SET kind = 'buyout' WHERE is_buyout AND kind <> 'buyout';

-- 3. Reprise des ventes en cours ------------------------------------------------
-- Le meneur d'une vente ouverte reçoit un plafond égal à sa mise : rien ne
-- change pour lui, aucun solde n'est touché. L'argent de sa mise passe sous la
-- garde de `auction_budgets` ; la ligne d'historique est vidée de ses montants
-- pour qu'un `refund_bid` tardif ne puisse pas le rendre une seconde fois.
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT a.id AS auction_id, a.current_bidder_id, a.current_bid, b.id AS bid_id,
           COALESCE(b.credits_amount, 0) AS credits,
           COALESCE(b.gold_amount, b.amount - COALESCE(b.credits_amount, 0)) AS gold,
           b.credit_allocations, b.wallet_tx_id, b.created_at
      FROM auctions a
      JOIN LATERAL (
        SELECT * FROM auction_bids
         WHERE auction_id = a.id AND bidder_id = a.current_bidder_id
           AND refund_tx_id IS NULL AND refunded_at IS NULL
         ORDER BY created_at DESC LIMIT 1
      ) b ON true
     WHERE a.status = 'active' AND a.current_bidder_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM auction_budgets g
                        WHERE g.auction_id = a.id AND g.status = 'active')
     FOR UPDATE OF a
  LOOP
    INSERT INTO auction_budgets (auction_id, bidder_id, max_amount, credits_amount, gold_amount,
                                 credit_allocations, wallet_tx_id, created_at)
    VALUES (r.auction_id, r.current_bidder_id, r.credits + r.gold, r.credits, r.gold,
            r.credit_allocations, r.wallet_tx_id, r.created_at);
    UPDATE auction_bids SET gold_amount = 0, credits_amount = 0, credit_allocations = NULL
     WHERE id = r.bid_id;
  END LOOP;
END $$;

-- 4. Sortie de séquestre ---------------------------------------------------------
-- Rend un plafond, en gardant `p_keep` (le prix payé par un gagnant ; 0 pour un
-- perdant ou une annulation). Le montant gardé est pris sur les CRÉDITS
-- d'abord : on rend donc l'or en premier, puis les crédits des lots à
-- l'échéance la plus lointaine. Idempotente : NULL si le plafond est déjà clos.
-- Renvoie {gold, credits, credits_expired}.
CREATE OR REPLACE FUNCTION refund_budget(
  p_budget_id UUID,
  p_keep INTEGER DEFAULT 0,
  p_description TEXT DEFAULT 'Remboursement de budget'
) RETURNS JSONB
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  g RECORD;
  v_due INTEGER;
  v_gold INTEGER;
  v_credits INTEGER;
  v_rest INTEGER;
  v_take INTEGER;
  v_part JSONB := '[]'::jsonb;
  v_res JSONB := jsonb_build_object('restored', 0, 'expired', 0);
  a JSONB;
BEGIN
  SELECT * INTO g FROM auction_budgets WHERE id = p_budget_id FOR UPDATE;
  IF g IS NULL OR g.closed_at IS NOT NULL THEN
    RETURN NULL;
  END IF;
  IF p_keep IS NULL OR p_keep < 0 OR p_keep > g.max_amount THEN
    RAISE EXCEPTION 'Montant gardé invalide (% sur un plafond de %)', p_keep, g.max_amount;
  END IF;

  v_due := g.max_amount - p_keep;
  v_gold := LEAST(g.gold_amount, v_due);
  v_credits := v_due - v_gold;

  IF v_gold > 0 THEN
    PERFORM adjust_wallet_balance(
      g.bidder_id, v_gold, 'auction_refund', p_description,
      jsonb_build_object('auction_id', g.auction_id, 'budget_id', g.id), NULL);
  END IF;

  IF v_credits > 0 THEN
    -- Part des lots à rendre, en remontant depuis le dernier dépensé.
    v_rest := v_credits;
    FOR a IN
      SELECT e.value FROM jsonb_array_elements(COALESCE(g.credit_allocations, '[]'::jsonb))
        WITH ORDINALITY AS e(value, ord) ORDER BY e.ord DESC
    LOOP
      EXIT WHEN v_rest = 0;
      v_take := LEAST(v_rest, (a->>'amount')::int);
      v_part := v_part || jsonb_build_object('grant_id', a->>'grant_id', 'amount', v_take);
      v_rest := v_rest - v_take;
    END LOOP;
    IF v_rest > 0 THEN
      RAISE EXCEPTION 'Lots de crédits incohérents pour le plafond %', g.id;
    END IF;
    v_res := restore_credits(g.bidder_id, v_part, 'auction_refund', p_description,
      jsonb_build_object('auction_id', g.auction_id, 'budget_id', g.id));
  END IF;

  UPDATE auction_budgets SET
    status = CASE WHEN status = 'beaten' THEN 'beaten'
                  WHEN p_keep > 0 THEN 'settled' ELSE 'refunded' END,
    closed_at = now(),
    updated_at = now(),
    kept_amount = p_keep,
    refunded_gold = v_gold,
    refunded_credits = (v_res->>'restored')::int,
    expired_credits = (v_res->>'expired')::int
  WHERE id = g.id;

  RETURN jsonb_build_object('gold', v_gold, 'credits', (v_res->>'restored')::int,
                            'credits_expired', (v_res->>'expired')::int);
END;
$$;

-- 5. Déposer un budget ------------------------------------------------------------
-- Même signature qu'avant : `p_amount` est maintenant le PLAFOND (ou le prix
-- d'achat immédiat si `p_is_buyout`).
--
-- Refus : {error, code, minimum | maximum} — aucun argent n'a bougé.
-- Succès : {success, kind, leading, price, your_max, …} où kind vaut
--   first | raised | leads | beaten | buyout.
CREATE OR REPLACE FUNCTION place_bid(
  p_auction_id UUID,
  p_bidder_id UUID,
  p_amount INTEGER,
  p_is_buyout BOOLEAN DEFAULT false
) RETURNS JSONB
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auction RECORD;
  v_settings RECORD;
  v_leader RECORD;
  v_has_leader BOOLEAN := false;
  v_inc INTEGER;
  v_min INTEGER;
  v_kind TEXT;
  v_price INTEGER;
  v_escrow INTEGER;
  v_credits INTEGER := 0;
  v_gold INTEGER;
  v_alloc JSONB;
  v_wallet_tx UUID;
  v_budget_id UUID;
  v_bid_id UUID;
  v_refund JSONB;
  v_msg TEXT;
  v_rows INTEGER := 0;
  v_extended BOOLEAN := false;
  v_new_ends_at TIMESTAMPTZ;
BEGIN
  -- Le verrou de la vente sérialise tous les dépôts qui la concernent.
  SELECT * INTO v_auction FROM auctions
    WHERE id = p_auction_id AND status = 'active'
    FOR UPDATE;

  IF v_auction IS NULL THEN
    RETURN jsonb_build_object('error', 'Auction not found or not active', 'code', 'not_active');
  END IF;
  IF v_auction.ends_at <= now() THEN
    RETURN jsonb_build_object('error', 'Auction has expired', 'code', 'expired');
  END IF;
  IF v_auction.seller_id = p_bidder_id THEN
    RETURN jsonb_build_object('error', 'Cannot bid on your own auction', 'code', 'own_auction');
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RETURN jsonb_build_object('error', 'Invalid amount', 'code', 'invalid_amount');
  END IF;

  SELECT * INTO v_settings FROM auction_settings WHERE id = 1;
  v_inc := GREATEST(COALESCE(v_settings.min_bid_increment, 1), 1);

  IF v_auction.current_bidder_id IS NOT NULL THEN
    SELECT * INTO v_leader FROM auction_budgets
      WHERE auction_id = p_auction_id AND status = 'active'
      FOR UPDATE;
    IF v_leader IS NULL OR v_leader.bidder_id <> v_auction.current_bidder_id THEN
      -- Ne doit pas arriver : la reprise (section 3) a doté chaque meneur.
      RAISE EXCEPTION 'Vente % : meneur sans plafond sous séquestre', p_auction_id;
    END IF;
    v_has_leader := true;
  END IF;

  -- ─── Recevabilité, puis issue du duel (aucun argent n'a encore bougé) ──────
  IF p_is_buyout THEN
    IF v_auction.buyout_price IS NULL THEN
      RETURN jsonb_build_object('error', 'This auction has no buyout price', 'code', 'no_buyout');
    END IF;
    IF p_amount <> v_auction.buyout_price THEN
      RETURN jsonb_build_object('error', 'Buyout amount must match the buyout price', 'code', 'buyout_mismatch');
    END IF;
    v_kind := 'buyout';
    v_price := p_amount;
    v_escrow := p_amount;
  ELSE
    IF NOT v_has_leader THEN
      v_min := v_auction.starting_bid;
      IF p_amount < v_min THEN
        RETURN jsonb_build_object('error', 'Budget must be at least the starting bid',
                                  'code', 'below_start', 'minimum', v_min);
      END IF;
    ELSIF v_leader.bidder_id = p_bidder_id THEN
      v_min := v_leader.max_amount + 1;
      IF p_amount < v_min THEN
        RETURN jsonb_build_object('error', 'A budget can only be raised',
                                  'code', 'not_raised', 'minimum', v_min);
      END IF;
    ELSE
      v_min := v_auction.current_bid + v_inc;
      IF p_amount < v_min THEN
        RETURN jsonb_build_object('error', 'Budget must be at least ' || v_min,
                                  'code', 'too_low', 'minimum', v_min);
      END IF;
    END IF;

    IF v_auction.buyout_price IS NOT NULL AND p_amount >= v_auction.buyout_price THEN
      RETURN jsonb_build_object('error', 'Budget must stay below the buyout price',
                                'code', 'reaches_buyout', 'maximum', v_auction.buyout_price - 1);
    END IF;

    IF NOT v_has_leader THEN
      v_kind := 'first';
      v_price := v_auction.starting_bid;
      v_escrow := p_amount;
    ELSIF v_leader.bidder_id = p_bidder_id THEN
      v_kind := 'raised';
      v_price := v_auction.current_bid;
      v_escrow := p_amount - v_leader.max_amount;
    ELSIF p_amount >= v_leader.max_amount + v_inc THEN
      v_kind := 'leads';
      v_price := v_leader.max_amount + v_inc;
      v_escrow := p_amount;
    ELSE
      v_kind := 'beaten';
      v_price := LEAST(v_leader.max_amount, p_amount + v_inc);
      v_escrow := p_amount;
    END IF;
  END IF;

  -- ─── Le meneur dépassé récupère tout son plafond ───────────────────────────
  -- AVANT le séquestre du nouveau dépôt : un meneur qui achète immédiatement
  -- paie ainsi avec l'argent de son propre plafond.
  IF v_has_leader AND v_kind IN ('leads', 'buyout') THEN
    v_refund := refund_budget(v_leader.id, 0, 'Outbid refund');

    IF v_leader.bidder_id <> p_bidder_id THEN
      v_msg := 'Vous avez été surenchéri. Votre budget de ' || v_leader.max_amount || ' a été remboursé';
      IF COALESCE((v_refund->>'credits')::int, 0) > 0 OR COALESCE((v_refund->>'credits_expired')::int, 0) > 0 THEN
        v_msg := v_msg || ' (' || COALESCE((v_refund->>'gold')::int, 0) || ' or + '
          || COALESCE((v_refund->>'credits')::int, 0) || ' crédits'
          || CASE WHEN COALESCE((v_refund->>'credits_expired')::int, 0) > 0
                  THEN ', ' || (v_refund->>'credits_expired') || ' crédits expirés entre-temps' ELSE '' END
          || ')';
      ELSE
        v_msg := v_msg || ' en or';
      END IF;

      INSERT INTO notifications (user_id, type, title, message, metadata)
      VALUES (
        v_leader.bidder_id,
        'auction_outbid',
        'Surenchéri !',
        v_msg || '.',
        jsonb_build_object('auction_id', p_auction_id, 'new_bid', v_price, 'refund', v_refund)
      );
    END IF;
  END IF;

  -- ─── Séquestre : crédits d'abord (ventes de la plateforme), l'or complète ──
  -- Un dépôt battu d'emblée est séquestré lui aussi, puis rendu : on ne sonde
  -- pas le plafond d'un rival avec de l'argent qu'on n'a pas. Une erreur sur
  -- l'or annule tout l'appel, dépense de crédits comprise.
  IF v_auction.seller_type = 'admin' THEN
    v_credits := LEAST(credit_balance(p_bidder_id), v_escrow);
  END IF;
  v_gold := v_escrow - v_credits;

  IF v_credits > 0 THEN
    v_alloc := spend_credits(p_bidder_id, v_credits, 'auction_escrow', 'Budget aux enchères',
      jsonb_build_object('auction_id', p_auction_id), NULL);
  END IF;
  IF v_gold > 0 THEN
    SELECT transaction_id INTO v_wallet_tx FROM adjust_wallet_balance(
      p_bidder_id, -v_gold, 'auction_escrow',
      'Bid escrow for auction',
      jsonb_build_object('auction_id', p_auction_id),
      NULL
    );
  END IF;

  IF v_kind = 'raised' THEN
    UPDATE auction_budgets SET
      max_amount = p_amount,
      credits_amount = credits_amount + v_credits,
      gold_amount = gold_amount + v_gold,
      credit_allocations = COALESCE(credit_allocations, '[]'::jsonb) || COALESCE(v_alloc, '[]'::jsonb),
      updated_at = now()
    WHERE id = v_leader.id;
    v_budget_id := v_leader.id;
  ELSE
    INSERT INTO auction_budgets (auction_id, bidder_id, max_amount, credits_amount, gold_amount,
                                 credit_allocations, wallet_tx_id, status)
    VALUES (p_auction_id, p_bidder_id, p_amount, v_credits, v_gold, v_alloc, v_wallet_tx,
            CASE WHEN v_kind = 'beaten' THEN 'beaten' ELSE 'active' END)
    RETURNING id INTO v_budget_id;
  END IF;

  IF v_kind = 'beaten' THEN
    v_refund := refund_budget(v_budget_id, 0, 'Budget battu');
  END IF;

  -- ─── Historique public ─────────────────────────────────────────────────────
  -- `clock_timestamp()` et non `now()` : les deux lignes d'un dépôt battu
  -- naissent dans la même transaction et doivent garder leur ordre.
  IF v_kind = 'beaten' THEN
    INSERT INTO auction_bids (auction_id, bidder_id, amount, is_buyout, kind, gold_amount, created_at)
    VALUES (p_auction_id, p_bidder_id, p_amount, false, 'beaten', 0, clock_timestamp())
    RETURNING id INTO v_bid_id;
    INSERT INTO auction_bids (auction_id, bidder_id, amount, is_buyout, kind, gold_amount, created_at)
    VALUES (p_auction_id, v_leader.bidder_id, v_price, false, 'auto', 0, clock_timestamp());
    v_rows := 2;
  ELSIF v_kind <> 'raised' THEN
    INSERT INTO auction_bids (auction_id, bidder_id, amount, is_buyout, kind, gold_amount, created_at)
    VALUES (p_auction_id, p_bidder_id, v_price, p_is_buyout,
            CASE WHEN p_is_buyout THEN 'buyout' ELSE 'bid' END, 0, clock_timestamp())
    RETURNING id INTO v_bid_id;
    v_rows := 1;
  END IF;

  UPDATE auctions SET
    current_bid = v_price,
    current_bidder_id = CASE WHEN v_kind = 'beaten' THEN current_bidder_id ELSE p_bidder_id END,
    bid_count = bid_count + v_rows
  WHERE id = p_auction_id;

  -- ─── PROLONGATION ANTI-SNIPING ─────────────────────────────────────────────
  -- Tout dépôt d'un rival compte, même battu : celui qui découvre à dix
  -- secondes de la fin qu'un plafond l'attendait garde le temps de répondre.
  -- Le meneur qui relève son plafond ne prolonge rien, l'achat immédiat non
  -- plus (il clôt la vente juste après). Comparaison sur l'échéance LUE SOUS
  -- VERROU, comme avant.
  IF v_kind IN ('first', 'leads', 'beaten')
     AND COALESCE(v_settings.anti_snipe_seconds, 0) > 0
     AND v_auction.ends_at - now() < (v_settings.anti_snipe_seconds || ' seconds')::interval
  THEN
    v_new_ends_at := now() + (v_settings.anti_snipe_seconds || ' seconds')::interval;
    UPDATE auctions SET ends_at = v_new_ends_at WHERE id = p_auction_id;
    v_extended := true;
  END IF;

  IF p_is_buyout THEN
    UPDATE auctions SET ends_at = now() WHERE id = p_auction_id;
    PERFORM settle_auction(p_auction_id);
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'kind', v_kind,
    'leading', v_kind <> 'beaten',
    'price', v_price,
    'your_max', CASE WHEN v_kind IN ('beaten', 'buyout') THEN NULL ELSE p_amount END,
    'bid_id', v_bid_id,
    'amount', p_amount,
    'is_buyout', p_is_buyout,
    -- Ce qui reste réellement sous séquestre après l'appel.
    'credits_used', CASE WHEN v_kind = 'beaten' THEN 0 ELSE v_credits END,
    'gold_used', CASE WHEN v_kind = 'beaten' THEN 0 ELSE v_gold END,
    'extended', v_extended,
    'ends_at', COALESCE(v_new_ends_at, v_auction.ends_at)
  );
END;
$$;

-- 6. Clôture ------------------------------------------------------------------------
-- Corps repris de supabase-migration-encheres-invendus-plateforme.sql. Seul
-- ajout, dans la branche « vendue » : le gagnant paie le prix affiché et
-- récupère le reste de son plafond.
CREATE OR REPLACE FUNCTION public.settle_auction(p_auction_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_auction RECORD;
  v_commission INTEGER;
  v_seller_payout INTEGER;
  v_item RECORD;
  v_rendu UUID;
  v_budget_id UUID;
  v_reliquat JSONB;
  v_rendu_total INTEGER := 0;
BEGIN
  SELECT * INTO v_auction FROM auctions
    WHERE id = p_auction_id AND status = 'active' AND ends_at <= now()
    FOR UPDATE;

  IF v_auction IS NULL THEN
    RETURN jsonb_build_object('error', 'Auction not found or already settled');
  END IF;

  IF v_auction.current_bidder_id IS NOT NULL THEN
    -- === SOLD ===
    -- Le gagnant ne paie que le prix affiché : le reste de son plafond sort
    -- du séquestre (l'or d'abord). Une vente antérieure aux budgets n'a pas de
    -- plafond : sa mise valait déjà le prix, rien à rendre.
    SELECT id INTO v_budget_id FROM auction_budgets
      WHERE auction_id = p_auction_id AND bidder_id = v_auction.current_bidder_id
        AND status = 'active';
    IF v_budget_id IS NOT NULL THEN
      v_reliquat := refund_budget(v_budget_id, v_auction.current_bid, 'Reliquat de budget');
      v_rendu_total := COALESCE((v_reliquat->>'gold')::int, 0) + COALESCE((v_reliquat->>'credits')::int, 0);
    END IF;

    IF v_auction.current_bid >= 10 AND v_auction.current_bid <= 20 THEN
      v_commission := 1;
    ELSE
      v_commission := FLOOR(v_auction.current_bid * v_auction.commission_rate / 100);
    END IF;
    v_seller_payout := v_auction.current_bid - v_commission;

    IF v_auction.seller_type = 'player' AND v_seller_payout > 0 THEN
      PERFORM adjust_wallet_balance(
        v_auction.seller_id, v_seller_payout,
        'auction_sale', 'Vente aux enchères',
        jsonb_build_object('auction_id', p_auction_id, 'commission', v_commission),
        NULL
      );
    END IF;

    FOR v_item IN SELECT * FROM auction_items WHERE auction_id = p_auction_id LOOP
      IF v_item.source_type = 'print' THEN
        UPDATE card_prints SET owner_id = v_auction.current_bidder_id,
          assigned_at = now() WHERE id = v_item.source_id;
      ELSIF v_item.source_type = 'board_print' THEN
        UPDATE user_board_prints SET owner_id = v_auction.current_bidder_id,
          assigned_at = now() WHERE id = v_item.source_id;
      ELSIF v_item.source_type = 'card_back_print' THEN
        UPDATE user_card_back_prints SET owner_id = v_auction.current_bidder_id,
          assigned_at = now() WHERE id = v_item.source_id;
      ELSIF v_item.source_type IN ('collection', 'admin') THEN
        INSERT INTO user_collections (user_id, card_id)
        VALUES (v_auction.current_bidder_id, v_item.card_id)
        ON CONFLICT (user_id, card_id) DO NOTHING;
      END IF;
    END LOOP;

    UPDATE auctions SET status = 'ended_sold', settled_at = now()
      WHERE id = p_auction_id;

    INSERT INTO notifications (user_id, type, title, message, metadata)
    VALUES (
      v_auction.current_bidder_id,
      'auction_won',
      'Enchère remportée !',
      'Vous avez remporté une enchère pour ' || v_auction.current_bid || ' or.'
        || CASE WHEN v_rendu_total > 0
                THEN ' Le reste de votre budget (' || v_rendu_total || ') vous a été rendu.' ELSE '' END,
      jsonb_build_object('auction_id', p_auction_id, 'price', v_auction.current_bid, 'refund', v_reliquat)
    );

    IF v_auction.seller_type = 'player' THEN
      INSERT INTO notifications (user_id, type, title, message, metadata)
      VALUES (
        v_auction.seller_id,
        'auction_sold',
        'Carte vendue !',
        'Votre enchère a été vendue pour ' || v_auction.current_bid || ' or (commission: ' || v_commission || ').',
        jsonb_build_object('auction_id', p_auction_id, 'amount', v_auction.current_bid, 'commission', v_commission)
      );
    END IF;
  ELSE
    -- === UNSOLD ===
    -- Vente d'un joueur : les objets lui reviennent. Vente de la plateforme :
    -- ils redeviennent libres (aucun propriétaire).
    v_rendu := CASE WHEN v_auction.seller_type = 'player' THEN v_auction.seller_id ELSE NULL END;
    FOR v_item IN SELECT * FROM auction_items WHERE auction_id = p_auction_id LOOP
      IF v_item.source_type = 'print' THEN
        UPDATE card_prints SET owner_id = v_rendu,
          assigned_at = CASE WHEN v_rendu IS NULL THEN NULL ELSE now() END WHERE id = v_item.source_id;
      ELSIF v_item.source_type = 'board_print' THEN
        UPDATE user_board_prints SET owner_id = v_rendu,
          assigned_at = CASE WHEN v_rendu IS NULL THEN NULL ELSE now() END WHERE id = v_item.source_id;
      ELSIF v_item.source_type = 'card_back_print' THEN
        UPDATE user_card_back_prints SET owner_id = v_rendu,
          assigned_at = CASE WHEN v_rendu IS NULL THEN NULL ELSE now() END WHERE id = v_item.source_id;
      ELSIF v_item.source_type = 'collection' AND v_rendu IS NOT NULL THEN
        INSERT INTO user_collections (user_id, card_id)
        VALUES (v_rendu, v_item.card_id)
        ON CONFLICT (user_id, card_id) DO NOTHING;
      END IF;
    END LOOP;

    UPDATE auctions SET status = 'ended_unsold', settled_at = now()
      WHERE id = p_auction_id;

    IF v_auction.seller_type = 'player' THEN
      INSERT INTO notifications (user_id, type, title, message, metadata)
      VALUES (
        v_auction.seller_id,
        'auction_ended_unsold',
        'Enchère terminée sans acheteur',
        'Votre enchère est terminée sans enchérisseur. Vos cartes vous ont été restituées.',
        jsonb_build_object('auction_id', p_auction_id)
      );
    END IF;
  END IF;

  -- `sold` : présent dans la version d'origine, perdu depuis ; rétabli.
  RETURN jsonb_build_object('success', true, 'sold', v_auction.current_bidder_id IS NOT NULL);
END;
$function$;

-- 7. Droits ---------------------------------------------------------------------------
-- Un plafond ne se lit que par son propriétaire. Toute écriture passe par les
-- fonctions ci-dessus, appelées par les routes serveur (clé service).
ALTER TABLE auction_budgets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Read own auction budgets" ON auction_budgets;
CREATE POLICY "Read own auction budgets" ON auction_budgets
  FOR SELECT USING ((SELECT auth.uid()) = bidder_id);

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    REVOKE ALL ON auction_budgets FROM PUBLIC, anon, authenticated;
    GRANT ALL ON auction_budgets TO service_role;
    GRANT SELECT ON auction_budgets TO authenticated;

    REVOKE EXECUTE ON FUNCTION
      refund_budget(uuid, integer, text),
      place_bid(uuid, uuid, integer, boolean),
      settle_auction(uuid)
    FROM PUBLIC, anon, authenticated;
    GRANT EXECUTE ON FUNCTION
      refund_budget(uuid, integer, text),
      place_bid(uuid, uuid, integer, boolean),
      settle_auction(uuid)
    TO service_role;
  END IF;
END $$;
