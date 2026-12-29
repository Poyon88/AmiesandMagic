-- ============================================================================
-- Enchère de la PLATEFORME restée invendue : ses exemplaires retournent au
-- stock libre. (2026-12-29)
--
-- `settle_auction` rendait les objets d'une enchère invendue à son « vendeur ».
-- Juste pour un joueur ; pour une vente de la plateforme, le vendeur est le
-- compte administrateur qui a saisi l'annonce : les exemplaires numérotés lui
-- étaient attribués, donc retirés des enchères et de la forge d'essence. Même
-- correction que l'annulation (api/auctions/admin, DELETE).
--
-- Seule la branche « invendue » change. Le reste de la fonction est recopié
-- tel quel de la base. Idempotente.
-- ============================================================================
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
BEGIN
  SELECT * INTO v_auction FROM auctions
    WHERE id = p_auction_id AND status = 'active' AND ends_at <= now()
    FOR UPDATE;

  IF v_auction IS NULL THEN
    RETURN jsonb_build_object('error', 'Auction not found or already settled');
  END IF;

  IF v_auction.current_bidder_id IS NOT NULL THEN
    -- === SOLD ===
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
      'Vous avez remporté une enchère pour ' || v_auction.current_bid || ' or.',
      jsonb_build_object('auction_id', p_auction_id)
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

  RETURN jsonb_build_object('success', true);
END;
$function$;
