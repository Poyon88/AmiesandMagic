-- ENVOIS — remise d'or, d'essence, de tickets, de cartes, de héros, de plateaux
-- ou de dos de carte à un ou plusieurs joueurs, accompagnée d'un mot.
--
-- Un ENVOI porte le mot (une version par langue), la récompense et la manière
-- dont ses destinataires ont été choisis. Chaque DESTINATAIRE a sa ligne, et
-- c'est elle qui fait foi : ce qui a été remis, quand, et si le mot a été lu.
--
-- La remise est faite joueur par joueur, chacune dans sa transaction : un échec
-- (plus d'exemplaire libre, par exemple) n'emporte que ce joueur-là, sans rien
-- lui laisser de partiel, et se relance sans jamais créditer deux fois.
--
-- Dépend de : supabase-economy.sql (wallets, adjust_wallet_balance),
-- supabase-migration-essence.sql (adjust_essence, hero_prints),
-- supabase-migration-tournament-tickets.sql (grant_tournament_tickets),
-- supabase-migration-auction.sql (notifications).
-- Idempotente : peut être rejouée.

-- 1. Tables -------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS reward_sends (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by      UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  -- draft : en cours de composition · scheduled : partira à `scheduled_for` ·
  -- sending : remise en cours · sent : terminée (des échecs isolés sont
  -- possibles, lus sur les destinataires) · cancelled · failed : rien n'est parti.
  status          TEXT NOT NULL DEFAULT 'draft'
                  CHECK (status IN ('draft', 'scheduled', 'sending', 'sent', 'cancelled', 'failed')),
  scheduled_for   DATE,
  sent_at         TIMESTAMPTZ,
  -- { "fr": "…", "en": "…", … } — le français est la source, toujours présent.
  message         JSONB NOT NULL DEFAULT '{}',
  -- { "gold": n, "essence": n, "tickets": n,
  --   "items": [ { "kind": "card"|"hero"|"board"|"card_back", "id": n,
  --                "mode": "extra"|"print" } ] }
  rewards         JSONB NOT NULL DEFAULT '{}',
  -- Comment les destinataires ont été choisis : critères, joueurs ajoutés ou
  -- retirés à la main, phrase d'origine. Rejoué tel quel par un envoi programmé.
  selection       JSONB NOT NULL DEFAULT '{}',
  recipient_count INTEGER NOT NULL DEFAULT 0,
  error           TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_reward_sends_scheduled
  ON reward_sends(scheduled_for) WHERE status = 'scheduled';

CREATE TABLE IF NOT EXISTS reward_send_recipients (
  id           BIGSERIAL PRIMARY KEY,
  send_id      UUID NOT NULL REFERENCES reward_sends(id) ON DELETE CASCADE,
  user_id      UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status       TEXT NOT NULL DEFAULT 'pending'
               CHECK (status IN ('pending', 'delivered', 'failed')),
  delivered_at TIMESTAMPTZ,
  -- Le joueur a fermé la fenêtre qui lui présentait le mot.
  seen_at      TIMESTAMPTZ,
  -- Ce qui a RÉELLEMENT été remis (un objet déjà possédé n'est pas redonné).
  detail       JSONB NOT NULL DEFAULT '{}',
  error        TEXT,
  UNIQUE (send_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_reward_send_recipients_unseen
  ON reward_send_recipients(user_id) WHERE status = 'delivered' AND seen_at IS NULL;

CREATE TABLE IF NOT EXISTS saved_player_selections (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name       TEXT NOT NULL,
  phrase     TEXT,
  selection  JSONB NOT NULL,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Tout passe par les routes serveur (service_role). Aucune policy : ni le mot
-- ni la liste des destinataires ne se lisent directement depuis le navigateur.
ALTER TABLE reward_sends ENABLE ROW LEVEL SECURITY;
ALTER TABLE reward_send_recipients ENABLE ROW LEVEL SECURITY;
ALTER TABLE saved_player_selections ENABLE ROW LEVEL SECURITY;

-- 2. Notification ---------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.notifications') IS NOT NULL THEN
    ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
    ALTER TABLE notifications ADD CONSTRAINT notifications_type_check CHECK (type IN (
      'auction_outbid', 'auction_won', 'auction_sold', 'auction_ended_unsold', 'auction_cancelled',
      'credits_expiring', 'feedback_reply', 'feedback_shipped',
      'subscription_delivered', 'subscription_payment_failed', 'subscription_edition_missing',
      'reward_gift'
    ));
  END IF;
END $$;

-- 3. Remise à un destinataire -------------------------------------------------
/** Remet l'envoi à UN joueur. Tout ou rien : la moindre erreur annule la remise
 *  entière de ce joueur (la fonction lève, l'appelant note l'échec).
 *
 *  Rejouable : un destinataire déjà servi n'est jamais recrédité.
 *
 *  Objets (héros, plateau, dos) :
 *    - `extra` : un exemplaire HORS SÉRIE est créé, numéroté après le dernier,
 *      `max_prints = 0`, non revendable — comme l'édition d'abonnement ;
 *    - `print` : le premier exemplaire LIBRE du tirage ; lève `no_free_print`
 *      s'il n'en reste pas.
 *  Un objet déjà possédé, ou Commun (tout le monde l'a), n'est pas redonné :
 *  il est noté `owned` / `common` dans le détail, sans faire échouer la remise. */
CREATE OR REPLACE FUNCTION deliver_reward_send(p_send_id UUID, p_user_id UUID)
RETURNS JSONB AS $$
DECLARE
  v_r        reward_send_recipients%ROWTYPE;
  v_s        reward_sends%ROWTYPE;
  v_gold     INTEGER;
  v_essence  INTEGER;
  v_tickets  INTEGER;
  v_item     JSONB;
  v_kind     TEXT;
  v_id       INTEGER;
  v_mode     TEXT;
  v_rarity   TEXT;
  v_print    BIGINT;
  v_rows     INTEGER;
  v_outcome  TEXT;
  v_items    JSONB := '[]'::jsonb;
  v_tk       JSONB := NULL;
  v_detail   JSONB;
BEGIN
  SELECT * INTO v_r FROM reward_send_recipients
   WHERE send_id = p_send_id AND user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'unknown_recipient');
  END IF;
  IF v_r.status = 'delivered' THEN
    RETURN jsonb_build_object('status', 'already_delivered');
  END IF;

  SELECT * INTO v_s FROM reward_sends WHERE id = p_send_id;
  IF v_s.status NOT IN ('sending', 'sent') THEN
    RETURN jsonb_build_object('status', 'not_sendable');
  END IF;

  v_gold    := COALESCE((v_s.rewards->>'gold')::int, 0);
  v_essence := COALESCE((v_s.rewards->>'essence')::int, 0);
  v_tickets := COALESCE((v_s.rewards->>'tickets')::int, 0);

  IF v_gold > 0 THEN
    PERFORM adjust_wallet_balance(p_user_id, v_gold, 'admin_credit', 'Envoi',
      jsonb_build_object('send_id', p_send_id), v_s.created_by);
  END IF;
  IF v_essence > 0 THEN
    PERFORM adjust_essence(p_user_id, v_essence, 'admin_credit', 'Envoi',
      jsonb_build_object('send_id', p_send_id), v_s.created_by);
  END IF;
  IF v_tickets > 0 THEN
    v_tk := grant_tournament_tickets(p_user_id, v_tickets);
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(v_s.rewards->'items', '[]'::jsonb)) LOOP
    v_kind := v_item->>'kind';
    v_id   := (v_item->>'id')::int;
    v_mode := COALESCE(v_item->>'mode', 'extra');
    v_outcome := 'given';
    v_print := NULL;

    IF v_kind = 'card' THEN
      INSERT INTO user_collections (user_id, card_id) VALUES (p_user_id, v_id)
      ON CONFLICT (user_id, card_id) DO NOTHING;
      GET DIAGNOSTICS v_rows = ROW_COUNT;
      IF v_rows = 0 THEN v_outcome := 'owned'; END IF;

    ELSIF v_kind = 'hero' THEN
      SELECT rarity INTO v_rarity FROM heroes WHERE id = v_id;
      IF NOT FOUND THEN RAISE EXCEPTION 'unknown_item: hero %', v_id; END IF;
      IF v_rarity = 'Commune' THEN
        v_outcome := 'common';
      ELSIF EXISTS (SELECT 1 FROM user_hero_prints WHERE user_id = p_user_id AND hero_id = v_id) THEN
        v_outcome := 'owned';
      ELSIF v_mode = 'print' THEN
        SELECT id INTO v_print FROM hero_prints
         WHERE hero_id = v_id AND owner_id IS NULL AND max_prints > 0
         ORDER BY print_number LIMIT 1 FOR UPDATE SKIP LOCKED;
        IF v_print IS NULL THEN RAISE EXCEPTION 'no_free_print: hero %', v_id; END IF;
        UPDATE hero_prints SET owner_id = p_user_id, assigned_at = now() WHERE id = v_print;
        INSERT INTO user_hero_prints (user_id, hero_id) VALUES (p_user_id, v_id)
        ON CONFLICT (user_id, hero_id) DO NOTHING;
      ELSE
        -- Un verrou par objet : les numéros hors série se suivent sans doublon.
        PERFORM pg_advisory_xact_lock(hashtext('reward_gift:hero:' || v_id));
        INSERT INTO hero_prints (hero_id, print_number, max_prints, owner_id, assigned_at)
        SELECT v_id, COALESCE(max(print_number), 0) + 1, 0, p_user_id, now()
          FROM hero_prints WHERE hero_id = v_id
        RETURNING id INTO v_print;
        INSERT INTO user_hero_prints (user_id, hero_id) VALUES (p_user_id, v_id)
        ON CONFLICT (user_id, hero_id) DO NOTHING;
      END IF;

    ELSIF v_kind = 'board' THEN
      SELECT rarity INTO v_rarity FROM game_boards WHERE id = v_id;
      IF NOT FOUND THEN RAISE EXCEPTION 'unknown_item: board %', v_id; END IF;
      IF v_rarity = 'Commune' THEN
        v_outcome := 'common';
      ELSIF EXISTS (SELECT 1 FROM user_board_prints WHERE owner_id = p_user_id AND board_id = v_id) THEN
        v_outcome := 'owned';
      ELSIF v_mode = 'print' THEN
        SELECT id INTO v_print FROM user_board_prints
         WHERE board_id = v_id AND owner_id IS NULL AND max_prints > 0
         ORDER BY print_number LIMIT 1 FOR UPDATE SKIP LOCKED;
        IF v_print IS NULL THEN RAISE EXCEPTION 'no_free_print: board %', v_id; END IF;
        UPDATE user_board_prints SET owner_id = p_user_id, assigned_at = now() WHERE id = v_print;
      ELSE
        PERFORM pg_advisory_xact_lock(hashtext('reward_gift:board:' || v_id));
        INSERT INTO user_board_prints (board_id, print_number, max_prints, owner_id, is_tradeable, assigned_at)
        SELECT v_id, COALESCE(max(print_number), 0) + 1, 0, p_user_id, false, now()
          FROM user_board_prints WHERE board_id = v_id
        RETURNING id INTO v_print;
      END IF;

    ELSIF v_kind = 'card_back' THEN
      SELECT rarity INTO v_rarity FROM card_backs WHERE id = v_id;
      IF NOT FOUND THEN RAISE EXCEPTION 'unknown_item: card_back %', v_id; END IF;
      IF v_rarity = 'Commune' THEN
        v_outcome := 'common';
      ELSIF EXISTS (SELECT 1 FROM user_card_back_prints WHERE owner_id = p_user_id AND card_back_id = v_id) THEN
        v_outcome := 'owned';
      ELSIF v_mode = 'print' THEN
        SELECT id INTO v_print FROM user_card_back_prints
         WHERE card_back_id = v_id AND owner_id IS NULL AND max_prints > 0
         ORDER BY print_number LIMIT 1 FOR UPDATE SKIP LOCKED;
        IF v_print IS NULL THEN RAISE EXCEPTION 'no_free_print: card_back %', v_id; END IF;
        UPDATE user_card_back_prints SET owner_id = p_user_id, assigned_at = now() WHERE id = v_print;
      ELSE
        PERFORM pg_advisory_xact_lock(hashtext('reward_gift:card_back:' || v_id));
        INSERT INTO user_card_back_prints (card_back_id, print_number, max_prints, owner_id, is_tradeable, assigned_at)
        SELECT v_id, COALESCE(max(print_number), 0) + 1, 0, p_user_id, false, now()
          FROM user_card_back_prints WHERE card_back_id = v_id
        RETURNING id INTO v_print;
      END IF;

    ELSE
      RAISE EXCEPTION 'unknown_item: kind %', v_kind;
    END IF;

    v_items := v_items || jsonb_build_object('kind', v_kind, 'id', v_id, 'outcome', v_outcome, 'print_id', v_print);
  END LOOP;

  v_detail := jsonb_build_object(
    'gold', v_gold, 'essence', v_essence,
    'tickets', COALESCE((v_tk->>'granted')::int, 0),
    'ticket_debt_absorbed', COALESCE((v_tk->>'debt_absorbed')::int, 0),
    'items', v_items);

  UPDATE reward_send_recipients
     SET status = 'delivered', delivered_at = now(), detail = v_detail, error = NULL
   WHERE id = v_r.id;

  -- Le titre et le texte ne servent que de repli : la cloche affiche ce type
  -- dans la langue du joueur, et le mot lui-même se lit dans la fenêtre.
  INSERT INTO notifications (user_id, type, title, message, metadata)
  VALUES (p_user_id, 'reward_gift', 'Un mot pour vous', 'Ouvrez-le pour le lire.',
          jsonb_build_object('send_id', p_send_id));

  RETURN jsonb_build_object('status', 'delivered', 'detail', v_detail);
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

-- 4. Droits ---------------------------------------------------------------------
-- Fonction d'argent : jamais appelable depuis le navigateur.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    REVOKE ALL ON FUNCTION deliver_reward_send(UUID, UUID) FROM PUBLIC;
    REVOKE ALL ON FUNCTION deliver_reward_send(UUID, UUID) FROM anon, authenticated;
    GRANT EXECUTE ON FUNCTION deliver_reward_send(UUID, UUID) TO service_role;
    GRANT ALL ON reward_sends, reward_send_recipients, saved_player_selections TO service_role;
    GRANT USAGE, SELECT ON SEQUENCE reward_send_recipients_id_seq TO service_role;
  END IF;
END $$;
