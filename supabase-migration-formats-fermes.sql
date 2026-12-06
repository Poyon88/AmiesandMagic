-- Formats fermés : un format inactif (`formats.is_active = false`) ne se JOUE
-- plus.
--
-- Pourquoi : en bêta seul Expert · Standard est proposé ; Classique · Standard
-- est réservé à des compétitions ad hoc, ouvertes à la main depuis
-- /admin/formats. Jusqu'ici `is_active` ne retirait que des boutons : la file
-- d'attente ne regardait ni l'état du format ni le format du deck.
--
-- Règle, pour TOUT format inactif :
--   * pas d'entrée en file d'attente (les admins sont exemptés, pour éprouver
--     un événement avant de l'ouvrir) ;
--   * les decks, eux, ne sont PAS verrouillés : un joueur peut préparer un deck
--     Classique en dehors d'une compétition, il ne peut simplement pas le
--     lancer. Aucun déclencheur sur `decks` ni `deck_cards`.
--
-- Additive : aucune donnée modifiée. Retour arrière en fin de fichier.

-- 1. Le format est-il fermé POUR L'APPELANT ? --------------------------------
-- SECURITY DEFINER : lit `profiles.role` sans dépendre de sa RLS. Ne prend que
-- l'identifiant du format : ne renseigne sur le rôle de personne d'autre.
CREATE OR REPLACE FUNCTION public.format_est_ferme(p_format_id integer)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT p_format_id IS NOT NULL
    AND auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.formats WHERE id = p_format_id AND NOT is_active
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'
    );
$$;

-- 2. Matchmaking -------------------------------------------------------------
-- Reprise à l'identique de la définition en base (2026-12-06), plus l'étape
-- 1a : le deck est celui de l'appelant ET du format demandé, et ce format est
-- ouvert pour lui. Placée APRÈS la reconnexion : fermer un format ne coupe pas
-- le retour dans une partie déjà lancée.
CREATE OR REPLACE FUNCTION public.find_match_or_enqueue(p_user_id uuid, p_deck_id integer, p_format_id integer DEFAULT NULL::integer, p_stale_seconds integer DEFAULT 45)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_opponent_user_id uuid;
  v_opponent_deck_id integer;
  v_match_id uuid;
  v_existing uuid;
  v_cutoff timestamptz := now() - make_interval(secs => p_stale_seconds);
  v_me_tester boolean;
  v_my_draft boolean;
BEGIN
  -- Guard: a caller can only enqueue themselves.
  IF p_user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'cannot operate on another user';
  END IF;

  -- 1. Reconnection path.
  SELECT id INTO v_existing
  FROM matches
  WHERE status = 'active'
    AND (player1_id = p_user_id OR player2_id = p_user_id)
    AND created_at >= now() - interval '2 minutes'
  ORDER BY created_at DESC
  LIMIT 1;
  IF v_existing IS NOT NULL THEN
    DELETE FROM matchmaking_queue WHERE user_id = p_user_id;
    RETURN v_existing;
  END IF;

  -- 1a. Format : deck de l'appelant, du format demandé, format ouvert.
  IF p_format_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM decks
    WHERE id = p_deck_id AND user_id = p_user_id AND format_id = p_format_id
  ) THEN
    RAISE EXCEPTION 'deck does not match the format'
      USING errcode = 'check_violation';
  END IF;
  IF public.format_est_ferme(p_format_id) THEN
    RAISE EXCEPTION 'format is closed'
      USING errcode = 'check_violation';
  END IF;

  -- 1b. Statut des cartes du deck.
  IF public.deck_has_card_status(p_deck_id, ARRAY['retired', 'excluded']) THEN
    DELETE FROM matchmaking_queue WHERE user_id = p_user_id;
    RAISE EXCEPTION 'deck contains an unavailable card'
      USING errcode = 'check_violation';
  END IF;
  v_me_tester := public.user_is_admin_or_tester(p_user_id);
  v_my_draft := public.deck_has_card_status(p_deck_id, ARRAY['draft']);
  IF v_my_draft AND NOT v_me_tester THEN
    DELETE FROM matchmaking_queue WHERE user_id = p_user_id;
    RAISE EXCEPTION 'deck contains a draft card'
      USING errcode = 'check_violation';
  END IF;

  -- 2. Sniff for a fresh opponent.
  SELECT q.user_id, q.deck_id INTO v_opponent_user_id, v_opponent_deck_id
  FROM matchmaking_queue q
  WHERE q.user_id <> p_user_id
    AND q.last_seen_at >= v_cutoff
    AND q.format_id IS NOT DISTINCT FROM p_format_id
    AND NOT public.deck_has_card_status(q.deck_id, ARRAY['retired', 'excluded'])
    AND (
      (NOT v_my_draft AND NOT public.deck_has_card_status(q.deck_id, ARRAY['draft']))
      OR (v_me_tester AND public.user_is_admin_or_tester(q.user_id))
    )
  ORDER BY q.joined_at
  LIMIT 1;

  IF v_opponent_user_id IS NOT NULL THEN
    PERFORM 1 FROM matchmaking_queue
    WHERE user_id IN (p_user_id, v_opponent_user_id)
    ORDER BY user_id
    FOR UPDATE;

    PERFORM 1 FROM matchmaking_queue
    WHERE user_id = v_opponent_user_id
      AND last_seen_at >= v_cutoff;

    IF FOUND THEN
      INSERT INTO matches (player1_id, player2_id, player1_deck_id, player2_deck_id, status)
      VALUES (p_user_id, v_opponent_user_id, p_deck_id, v_opponent_deck_id, 'active')
      RETURNING id INTO v_match_id;

      DELETE FROM matchmaking_queue
      WHERE user_id IN (p_user_id, v_opponent_user_id);

      RETURN v_match_id;
    END IF;
  END IF;

  -- 3. No match: upsert me into the queue.
  INSERT INTO matchmaking_queue (user_id, deck_id, format_id, last_seen_at)
  VALUES (p_user_id, p_deck_id, p_format_id, now())
  ON CONFLICT (user_id) DO UPDATE
    SET deck_id = EXCLUDED.deck_id,
        format_id = EXCLUDED.format_id,
        last_seen_at = now();

  RETURN NULL;
END;
$function$;

-- Retour arrière :
--   rejouer la section 7 de supabase-migration-card-status.sql
--   (find_match_or_enqueue), puis DROP FUNCTION public.format_est_ferme(integer);
