-- Abonnement mensuel.
--
-- Chaque paiement réussi d'un abonné livre un LOT : de l'or (50, +10 par
-- trimestre ininterrompu), des tickets de tournoi, et l'ÉDITION du mois — un
-- héros, un plateau et un dos de carte de la faction du mois, réservés aux
-- abonnés de ce mois-là et jamais redistribués.
--
-- Règles portées ici :
--   * un lot par FACTURE Stripe, rejouable sans effet (clé : stripe_invoice_id) ;
--   * l'ancienneté est le rang du paiement dans l'abonnement en cours : un
--     nouvel abonnement repart à 1 ;
--   * une seule édition par joueur et par mois calendaire (heure de Paris) ;
--   * édition pas encore publiée : or et tickets sont crédités, l'édition est
--     DUE et livrée à la publication ;
--   * tirage illimité, numéroté dans l'ordre d'arrivée (max_prints = 0) ;
--   * remboursement : tout le lot est repris, l'abonnement est terminé.
--
-- Les montants (tickets, or de base, pas trimestriel) ne sont PAS ici : ils
-- viennent de src/lib/payments/config.ts et sont figés sur le paiement.
--
-- Additive, sauf trois redéfinitions : sync_hero_prints (ignore les héros
-- d'abonnement), apply_charge_refunded (branche abonnement) et les CHECK de
-- type de wallet_transactions et notifications (élargis).

-- 1. Éléments réservés à l'abonnement ---------------------------------------
-- Un élément `subscription_only` ne s'obtient que par une édition : ni forge
-- (aucun exemplaire libre n'est jamais généré), ni enchères (exemplaires non
-- échangeables).
ALTER TABLE heroes      ADD COLUMN IF NOT EXISTS subscription_only BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE game_boards ADD COLUMN IF NOT EXISTS subscription_only BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE card_backs  ADD COLUMN IF NOT EXISTS subscription_only BOOLEAN NOT NULL DEFAULT false;

-- La forge tire parmi les exemplaires LIBRES de hero_prints : n'en générer
-- aucun pour un héros d'abonnement suffit à l'en exclure.
CREATE OR REPLACE FUNCTION sync_hero_prints(p_hero_id INTEGER) RETURNS VOID AS $$
  DELETE FROM hero_prints p USING heroes h
   WHERE p.hero_id = h.id AND h.id = p_hero_id AND h.subscription_only AND p.owner_id IS NULL;
  INSERT INTO hero_prints (hero_id, print_number, max_prints)
  SELECT h.id, n, h.max_prints
    FROM heroes h, generate_series(1, COALESCE(h.max_prints, 0)) AS n
   WHERE h.id = p_hero_id AND h.rarity <> 'Commune' AND NOT h.subscription_only
  ON CONFLICT (hero_id, print_number) DO NOTHING;
  UPDATE hero_prints p SET max_prints = h.max_prints
    FROM heroes h
   WHERE p.hero_id = h.id AND h.id = p_hero_id AND h.max_prints IS NOT NULL
     AND NOT h.subscription_only
     AND p.max_prints <> h.max_prints;
$$ LANGUAGE sql SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS trg_heroes_sync_prints ON heroes;
CREATE TRIGGER trg_heroes_sync_prints
  AFTER INSERT OR UPDATE OF rarity, max_prints, subscription_only ON heroes
  FOR EACH ROW EXECUTE FUNCTION trg_heroes_sync_prints();

-- 2. Tables ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS subscription_editions (
  month         DATE PRIMARY KEY CHECK (month = date_trunc('month', month)::date),
  faction       TEXT,
  hero_id       INTEGER REFERENCES heroes(id),
  board_id      INTEGER REFERENCES game_boards(id),
  card_back_id  INTEGER REFERENCES card_backs(id),
  published_at  TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Un élément ne sert qu'à UNE édition : c'est ce qui la rend non rattrapable.
  UNIQUE (hero_id), UNIQUE (board_id), UNIQUE (card_back_id)
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                 UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  stripe_subscription_id  TEXT NOT NULL UNIQUE,
  -- Statut Stripe tel quel (active, past_due, canceled, unpaid…).
  status                  TEXT NOT NULL,
  started_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  current_period_end      TIMESTAMPTZ,
  cancel_at_period_end    BOOLEAN NOT NULL DEFAULT false,
  ended_at                TIMESTAMPTZ,
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_subscriptions_user ON subscriptions(user_id);

CREATE TABLE IF NOT EXISTS subscription_deliveries (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id     UUID NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
  user_id             UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  payment_id          UUID NOT NULL UNIQUE REFERENCES payments(id) ON DELETE CASCADE,
  -- Rang du paiement dans l'abonnement : 1 au premier mois.
  month_index         INTEGER NOT NULL CHECK (month_index >= 1),
  gold                INTEGER NOT NULL DEFAULT 0,
  tickets             INTEGER NOT NULL DEFAULT 0,
  -- NULL : ce paiement ne donne pas d'édition (le joueur a déjà celle du mois).
  edition_month       DATE,
  edition_delivered_at TIMESTAMPTZ,
  hero_print_id       BIGINT,
  board_print_id      BIGINT,
  card_back_print_id  BIGINT,
  revoked_at          TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_subscription_deliveries_user ON subscription_deliveries(user_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_subscription_edition_per_user
  ON subscription_deliveries(user_id, edition_month)
  WHERE edition_month IS NOT NULL AND revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_subscription_deliveries_due
  ON subscription_deliveries(edition_month)
  WHERE edition_month IS NOT NULL AND edition_delivered_at IS NULL AND revoked_at IS NULL;

ALTER TABLE subscription_editions   ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscriptions           ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscription_deliveries ENABLE ROW LEVEL SECURITY;

-- Lecture seule côté joueur ; toute écriture passe par service_role.
DROP POLICY IF EXISTS subscription_editions_select_published ON subscription_editions;
CREATE POLICY subscription_editions_select_published ON subscription_editions
  FOR SELECT USING (published_at IS NOT NULL);
DROP POLICY IF EXISTS subscriptions_select_own ON subscriptions;
CREATE POLICY subscriptions_select_own ON subscriptions
  FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS subscription_deliveries_select_own ON subscription_deliveries;
CREATE POLICY subscription_deliveries_select_own ON subscription_deliveries
  FOR SELECT USING (auth.uid() = user_id);

-- 3. Paiements ---------------------------------------------------------------
-- Un renouvellement n'a pas de session Checkout : sa clé est la FACTURE.
ALTER TYPE payment_type ADD VALUE IF NOT EXISTS 'subscription';
ALTER TABLE payments ADD COLUMN IF NOT EXISTS stripe_invoice_id TEXT UNIQUE;
ALTER TABLE payments ALTER COLUMN stripe_session_id DROP NOT NULL;
ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_session_or_invoice;
ALTER TABLE payments ADD CONSTRAINT payments_session_or_invoice
  CHECK (stripe_session_id IS NOT NULL OR stripe_invoice_id IS NOT NULL);

ALTER TABLE wallet_transactions DROP CONSTRAINT IF EXISTS wallet_transactions_type_check;
ALTER TABLE wallet_transactions ADD CONSTRAINT wallet_transactions_type_check CHECK (type IN (
  'admin_credit', 'admin_debit', 'purchase', 'reward_victory', 'reward_quest',
  'shop_booster', 'shop_card', 'shop_cosmetic', 'refund',
  'auction_escrow', 'auction_refund', 'auction_sale', 'auction_commission',
  'subscription'
));

DO $$
BEGIN
  IF to_regclass('public.notifications') IS NOT NULL THEN
    ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
    ALTER TABLE notifications ADD CONSTRAINT notifications_type_check CHECK (type IN (
      'auction_outbid', 'auction_won', 'auction_sold', 'auction_ended_unsold', 'auction_cancelled',
      'credits_expiring', 'feedback_reply', 'feedback_shipped',
      'subscription_delivered', 'subscription_payment_failed', 'subscription_edition_missing'
    ));
  END IF;
END $$;

-- 4. Or du lot selon l'ancienneté --------------------------------------------
-- Mois 1-3 : base ; 4-6 : base + pas ; 7-9 : base + 2 × pas… sans plafond.
CREATE OR REPLACE FUNCTION subscription_gold_for(p_month_index INTEGER, p_base INTEGER, p_step INTEGER)
RETURNS INTEGER AS $$
  SELECT p_base + p_step * ((GREATEST(p_month_index, 1) - 1) / 3);
$$ LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp;

-- 5. Livraison d'une édition --------------------------------------------------
/** Livre l'édition due par une livraison, si elle est publiée. Rend true si
 *  elle vient d'être livrée. Sans effet si rien n'est dû, si c'est déjà fait
 *  ou si l'édition n'est pas publiée (elle reste due). */
CREATE OR REPLACE FUNCTION deliver_subscription_edition(p_delivery_id UUID)
RETURNS BOOLEAN AS $$
DECLARE
  v_d  subscription_deliveries%ROWTYPE;
  v_e  subscription_editions%ROWTYPE;
  v_hero_print  BIGINT;
  v_board_print BIGINT;
  v_back_print  BIGINT;
BEGIN
  SELECT * INTO v_d FROM subscription_deliveries WHERE id = p_delivery_id FOR UPDATE;
  IF NOT FOUND OR v_d.edition_month IS NULL OR v_d.edition_delivered_at IS NOT NULL
     OR v_d.revoked_at IS NOT NULL THEN
    RETURN false;
  END IF;

  SELECT * INTO v_e FROM subscription_editions
   WHERE month = v_d.edition_month AND published_at IS NOT NULL;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  -- Un verrou par édition : les numéros se suivent sans trou ni doublon, même
  -- si deux abonnés sont prélevés au même instant.
  PERFORM pg_advisory_xact_lock(hashtext('subscription_edition:' || v_d.edition_month::text));

  IF v_e.hero_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM user_hero_prints WHERE user_id = v_d.user_id AND hero_id = v_e.hero_id) THEN
    INSERT INTO hero_prints (hero_id, print_number, max_prints, owner_id, assigned_at)
    SELECT v_e.hero_id, COALESCE(max(print_number), 0) + 1, 0, v_d.user_id, now()
      FROM hero_prints WHERE hero_id = v_e.hero_id
    RETURNING id INTO v_hero_print;
    INSERT INTO user_hero_prints (user_id, hero_id) VALUES (v_d.user_id, v_e.hero_id)
    ON CONFLICT (user_id, hero_id) DO NOTHING;
  END IF;

  IF v_e.board_id IS NOT NULL THEN
    INSERT INTO user_board_prints (board_id, print_number, max_prints, owner_id, is_tradeable, assigned_at)
    SELECT v_e.board_id, COALESCE(max(print_number), 0) + 1, 0, v_d.user_id, false, now()
      FROM user_board_prints WHERE board_id = v_e.board_id
    RETURNING id INTO v_board_print;
  END IF;

  IF v_e.card_back_id IS NOT NULL THEN
    INSERT INTO user_card_back_prints (card_back_id, print_number, max_prints, owner_id, is_tradeable, assigned_at)
    SELECT v_e.card_back_id, COALESCE(max(print_number), 0) + 1, 0, v_d.user_id, false, now()
      FROM user_card_back_prints WHERE card_back_id = v_e.card_back_id
    RETURNING id INTO v_back_print;
  END IF;

  UPDATE subscription_deliveries
     SET edition_delivered_at = now(),
         hero_print_id = v_hero_print,
         board_print_id = v_board_print,
         card_back_print_id = v_back_print
   WHERE id = p_delivery_id;
  RETURN true;
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

/** Publie l'édition d'un mois et la livre à tous ceux à qui elle est due.
 *  Refuse une édition incomplète. Rejouable : ne livre que ce qui manque. */
CREATE OR REPLACE FUNCTION publish_subscription_edition(p_month DATE)
RETURNS JSONB AS $$
DECLARE
  v_e      subscription_editions%ROWTYPE;
  v_users  UUID[] := ARRAY[]::UUID[];
  r        RECORD;
BEGIN
  SELECT * INTO v_e FROM subscription_editions WHERE month = p_month FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'unknown_edition');
  END IF;
  IF v_e.hero_id IS NULL OR v_e.board_id IS NULL OR v_e.card_back_id IS NULL THEN
    RETURN jsonb_build_object('status', 'incomplete');
  END IF;

  UPDATE subscription_editions SET published_at = COALESCE(published_at, now()) WHERE month = p_month;

  FOR r IN
    SELECT id, user_id FROM subscription_deliveries
     WHERE edition_month = p_month AND edition_delivered_at IS NULL AND revoked_at IS NULL
     ORDER BY created_at, id
  LOOP
    IF deliver_subscription_edition(r.id) THEN
      v_users := v_users || r.user_id;
    END IF;
  END LOOP;

  RETURN jsonb_build_object('status', 'published', 'delivered', COALESCE(array_length(v_users, 1), 0),
                            'user_ids', to_jsonb(v_users));
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

-- 6. État de l'abonnement ------------------------------------------------------
/** Recopie l'état Stripe d'un abonnement. Le joueur est retrouvé par son
 *  client Stripe : aucune donnée venue du navigateur. */
CREATE OR REPLACE FUNCTION sync_subscription_status(
  p_stripe_subscription_id TEXT,
  p_stripe_customer_id     TEXT,
  p_status                 TEXT,
  p_current_period_end     TIMESTAMPTZ,
  p_cancel_at_period_end   BOOLEAN,
  p_ended_at               TIMESTAMPTZ
) RETURNS JSONB AS $$
DECLARE
  v_user UUID;
  v_id   UUID;
BEGIN
  SELECT user_id INTO v_user FROM stripe_customers WHERE stripe_customer_id = p_stripe_customer_id;
  IF v_user IS NULL THEN
    RETURN jsonb_build_object('status', 'unknown_customer');
  END IF;

  INSERT INTO subscriptions (user_id, stripe_subscription_id, status, current_period_end, cancel_at_period_end, ended_at)
  VALUES (v_user, p_stripe_subscription_id, p_status, p_current_period_end, COALESCE(p_cancel_at_period_end, false), p_ended_at)
  ON CONFLICT (stripe_subscription_id) DO UPDATE
    SET status = EXCLUDED.status,
        current_period_end = COALESCE(EXCLUDED.current_period_end, subscriptions.current_period_end),
        cancel_at_period_end = EXCLUDED.cancel_at_period_end,
        -- Une fin constatée ne se défait pas : un abonnement terminé (ou repris
        -- après remboursement) ne redevient pas actif par un événement tardif.
        ended_at = COALESCE(subscriptions.ended_at, EXCLUDED.ended_at),
        updated_at = now()
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('status', 'synced', 'subscription_id', v_id, 'user_id', v_user);
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

-- 7. Facture payée : le lot du mois --------------------------------------------
CREATE OR REPLACE FUNCTION apply_subscription_invoice_paid(
  p_invoice_id             TEXT,
  p_stripe_subscription_id TEXT,
  p_stripe_customer_id     TEXT,
  p_payment_intent_id      TEXT,
  p_amount_cents           INTEGER,
  p_currency               TEXT,
  p_country                TEXT,
  p_tickets                INTEGER,
  p_gold_base              INTEGER,
  p_gold_step              INTEGER,
  p_ticket_valid_days      INTEGER DEFAULT 365,
  p_now                    TIMESTAMPTZ DEFAULT now()
) RETURNS JSONB AS $$
DECLARE
  v_user       UUID;
  v_sub        UUID;
  v_index      INTEGER;
  v_gold       INTEGER;
  v_payment    UUID;
  v_delivery   UUID;
  v_month      DATE;
  v_gold_out   JSONB;
  v_ticket_out JSONB;
  v_edition    TEXT;
BEGIN
  SELECT user_id INTO v_user FROM stripe_customers WHERE stripe_customer_id = p_stripe_customer_id;
  IF v_user IS NULL THEN
    RETURN jsonb_build_object('status', 'unknown_customer');
  END IF;

  -- L'abonnement peut ne pas avoir encore été vu (l'ordre des événements
  -- Stripe n'est pas garanti) : on le crée au besoin, sans toucher à un état
  -- déjà connu.
  INSERT INTO subscriptions (user_id, stripe_subscription_id, status, started_at)
  VALUES (v_user, p_stripe_subscription_id, 'active', p_now)
  ON CONFLICT (stripe_subscription_id) DO UPDATE SET updated_at = now()
  RETURNING id INTO v_sub;

  -- Sérialise les factures d'un même abonnement : le rang ne se calcule pas
  -- deux fois en parallèle.
  PERFORM 1 FROM subscriptions WHERE id = v_sub FOR UPDATE;

  SELECT count(*) + 1 INTO v_index
    FROM subscription_deliveries WHERE subscription_id = v_sub AND revoked_at IS NULL;
  v_gold := subscription_gold_for(v_index, p_gold_base, p_gold_step);

  INSERT INTO payments (user_id, stripe_invoice_id, stripe_payment_intent_id, type, reference,
                        amount_cents, currency, status, gold_amount, ticket_amount, customer_country)
  VALUES (v_user, p_invoice_id, p_payment_intent_id, 'subscription', p_stripe_subscription_id,
          GREATEST(COALESCE(p_amount_cents, 0), 0), COALESCE(p_currency, 'eur'), 'completed',
          v_gold, p_tickets, p_country)
  ON CONFLICT (stripe_invoice_id) DO NOTHING
  RETURNING id INTO v_payment;

  IF v_payment IS NULL THEN
    RETURN jsonb_build_object('status', 'duplicate');
  END IF;

  v_gold_out := credit_gold_absorbing_debt(
    v_user, v_gold, 'subscription', 'Abonnement — lot du mois',
    jsonb_build_object('payment_id', v_payment, 'month_index', v_index));
  v_ticket_out := grant_tournament_tickets(v_user, p_tickets, v_payment, p_ticket_valid_days);

  -- Édition du mois calendaire du paiement, à l'heure de Paris. Une seule par
  -- joueur et par mois : un second paiement le même mois n'en redonne pas.
  v_month := date_trunc('month', p_now AT TIME ZONE 'Europe/Paris')::date;
  IF EXISTS (SELECT 1 FROM subscription_deliveries
              WHERE user_id = v_user AND edition_month = v_month AND revoked_at IS NULL) THEN
    v_month := NULL;
  END IF;

  INSERT INTO subscription_deliveries (subscription_id, user_id, payment_id, month_index, gold, tickets, edition_month)
  VALUES (v_sub, v_user, v_payment, v_index, v_gold, p_tickets, v_month)
  RETURNING id INTO v_delivery;

  v_edition := CASE
    WHEN v_month IS NULL THEN 'none'
    WHEN deliver_subscription_edition(v_delivery) THEN 'delivered'
    ELSE 'pending' END;

  RETURN jsonb_build_object(
    'status', 'delivered', 'payment_id', v_payment, 'user_id', v_user,
    'month_index', v_index, 'gold_amount', v_gold,
    'gold', v_gold_out, 'tickets', v_ticket_out,
    'edition', v_edition, 'edition_month', v_month);
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

-- 8. Reprise d'un lot ----------------------------------------------------------
/** Retire l'édition livrée par un paiement et marque sa livraison reprise.
 *  Les exemplaires sont SUPPRIMÉS (un exemplaire libre serait forgeable) ; les
 *  decks qui utilisaient le héros, le plateau ou le dos les perdent. */
CREATE OR REPLACE FUNCTION revoke_subscription_delivery(p_payment_id UUID)
RETURNS JSONB AS $$
DECLARE
  v_d       subscription_deliveries%ROWTYPE;
  v_hero    INTEGER;
  v_board   INTEGER;
  v_back    INTEGER;
BEGIN
  SELECT * INTO v_d FROM subscription_deliveries
   WHERE payment_id = p_payment_id AND revoked_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('edition_removed', false);
  END IF;

  IF v_d.hero_print_id IS NOT NULL THEN
    DELETE FROM hero_prints WHERE id = v_d.hero_print_id RETURNING hero_id INTO v_hero;
    IF v_hero IS NOT NULL THEN
      DELETE FROM user_hero_prints WHERE user_id = v_d.user_id AND hero_id = v_hero;
      UPDATE decks SET hero_id = NULL WHERE user_id = v_d.user_id AND hero_id = v_hero;
    END IF;
  END IF;
  IF v_d.board_print_id IS NOT NULL THEN
    DELETE FROM user_board_prints WHERE id = v_d.board_print_id RETURNING board_id INTO v_board;
    IF v_board IS NOT NULL THEN
      UPDATE decks SET board_id = NULL WHERE user_id = v_d.user_id AND board_id = v_board;
    END IF;
  END IF;
  IF v_d.card_back_print_id IS NOT NULL THEN
    DELETE FROM user_card_back_prints WHERE id = v_d.card_back_print_id RETURNING card_back_id INTO v_back;
    IF v_back IS NOT NULL THEN
      UPDATE decks SET card_back_id = NULL WHERE user_id = v_d.user_id AND card_back_id = v_back;
    END IF;
  END IF;

  UPDATE subscription_deliveries SET revoked_at = now() WHERE id = v_d.id;
  -- L'abonnement est terminé de notre côté tout de suite ; la route résilie
  -- ensuite l'abonnement chez Stripe.
  UPDATE subscriptions SET status = 'canceled', ended_at = COALESCE(ended_at, now()), updated_at = now()
   WHERE id = v_d.subscription_id;

  RETURN jsonb_build_object('edition_removed', v_d.edition_delivered_at IS NOT NULL,
                            'subscription_id', v_d.subscription_id);
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

-- Reprise à l'identique de la définition en base (2026-12-06), plus la branche
-- `subscription` : or (même mécanique de dette que gold_pack), tickets, édition.
CREATE OR REPLACE FUNCTION apply_charge_refunded(p_payment_intent_id TEXT)
RETURNS JSONB AS $$
DECLARE
  v_payment payments%ROWTYPE;
  v_balance INTEGER;
  v_debited INTEGER := 0;
  v_debt    INTEGER := 0;
  v_status  tournament_status;
  v_removed BOOLEAN := false;
  v_tickets JSONB;
  v_factions JSONB := NULL;
  v_edition JSONB;
BEGIN
  UPDATE payments SET status = 'refunded', updated_at = now()
  WHERE stripe_payment_intent_id = p_payment_intent_id
    AND status = 'completed'
  RETURNING * INTO v_payment;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'duplicate');
  END IF;

  IF v_payment.type IN ('gold_pack', 'subscription') AND v_payment.gold_amount > 0 THEN
    SELECT balance INTO v_balance FROM wallets WHERE user_id = v_payment.user_id FOR UPDATE;
    v_balance := COALESCE(v_balance, 0);
    v_debited := LEAST(v_balance, v_payment.gold_amount);
    v_debt    := v_payment.gold_amount - v_debited;

    IF v_debited > 0 THEN
      PERFORM adjust_wallet_balance(
        v_payment.user_id, -v_debited, 'refund',
        'Reprise après remboursement Stripe',
        jsonb_build_object('payment_id', v_payment.id), NULL
      );
    END IF;
    IF v_debt > 0 THEN
      UPDATE wallets SET gold_debt = gold_debt + v_debt WHERE user_id = v_payment.user_id;
      -- L'or manquant a pu être converti en factions : on reprend ce qu'il a
      -- acheté, au prix payé (cf. revoke_faction_unlocks_for_debt).
      v_factions := revoke_faction_unlocks_for_debt(v_payment.user_id);
    END IF;
    UPDATE payments SET gold_clawed_back = v_debited WHERE id = v_payment.id;

    IF v_payment.type = 'gold_pack' THEN
      RETURN jsonb_build_object('status', 'refunded', 'payment_id', v_payment.id,
                                'gold_debited', v_debited, 'gold_debt_added', v_debt,
                                'factions', v_factions);
    END IF;
  END IF;

  IF v_payment.type = 'subscription' THEN
    v_tickets := revoke_tickets_for_payment(v_payment.id);
    v_edition := revoke_subscription_delivery(v_payment.id);
    RETURN jsonb_build_object('status', 'refunded', 'payment_id', v_payment.id,
                              'gold_debited', v_debited, 'gold_debt_added', v_debt,
                              'factions', v_factions, 'tickets', v_tickets,
                              'edition', v_edition,
                              'stripe_subscription_id', v_payment.reference);
  END IF;

  IF v_payment.type = 'ticket_pack' THEN
    v_tickets := revoke_tickets_for_payment(v_payment.id);
    RETURN jsonb_build_object('status', 'refunded', 'payment_id', v_payment.id, 'tickets', v_tickets);
  END IF;

  IF v_payment.type = 'tournament_entry' THEN
    SELECT status INTO v_status FROM tournaments WHERE id = v_payment.reference::uuid;
    IF v_status IS NULL OR v_status IN ('draft', 'open', 'cancelled') THEN
      DELETE FROM tournament_entries WHERE payment_id = v_payment.id;
      v_removed := true;
    END IF;
    RETURN jsonb_build_object('status', 'refunded', 'payment_id', v_payment.id,
                              'entry_removed', v_removed);
  END IF;

  RETURN jsonb_build_object('status', 'refunded', 'payment_id', v_payment.id);
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

-- 9. Droits ------------------------------------------------------------------
-- Ces fonctions distribuent de l'or, des tickets et des exemplaires : seules
-- les routes serveur (service_role) les appellent.
DO $$
DECLARE
  f TEXT;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    FOREACH f IN ARRAY ARRAY[
      'deliver_subscription_edition(uuid)',
      'publish_subscription_edition(date)',
      'sync_subscription_status(text, text, text, timestamptz, boolean, timestamptz)',
      'apply_subscription_invoice_paid(text, text, text, text, integer, text, text, integer, integer, integer, integer, timestamptz)',
      'revoke_subscription_delivery(uuid)'
    ] LOOP
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
    END LOOP;
  END IF;
END $$;

-- Retour arrière : rejouer apply_charge_refunded depuis
-- supabase-migration-faction-shop.sql et sync_hero_prints depuis
-- supabase-migration-essence.sql, puis DROP des cinq fonctions ci-dessus, de
-- subscription_gold_for et des trois tables. Les colonnes subscription_only et
-- payments.stripe_invoice_id peuvent rester : sans effet seules.
