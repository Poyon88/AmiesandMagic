-- CARTES « HORS DECK » — cards.deckable = false.
--
-- Une carte hors deck ne se met jamais dans un deck, ne figure pas dans la
-- collection et ne sort d'aucun tirage : elle n'arrive en partie que DÉSIGNÉE
-- par une autre carte (Invocation désignée, Tuteur, Transformation, Compagnons).
-- Case par carte, indépendante du statut ; aucune exception admin/testeur.
--
-- Sans effet tant qu'aucune carte n'est décochée : le défaut est `true`.
-- À appliquer AVANT de déployer le code, qui lit la colonne dans ses requêtes.

-- 1. La colonne ---------------------------------------------------------------
ALTER TABLE public.cards
  ADD COLUMN IF NOT EXISTS deckable BOOLEAN NOT NULL DEFAULT true;

COMMENT ON COLUMN public.cards.deckable IS
  'false = carte hors deck : ni deck, ni collection, ni tirage ; elle n''arrive en partie que désignée par une autre carte.';

-- 2. Déclencheur deck_cards : pas d'ajout d'une carte hors deck ---------------
-- Calqué sur deck_cards_refuse_objets. L'enregistrement d'un deck se fait
-- depuis le navigateur : la règle de l'interface est contournable sans lui.
-- Les lignes EXISTANTES ne sont pas touchées : un deck qui contenait la carte
-- avant qu'elle passe hors deck reste intact, signalé invalide par l'interface.
CREATE OR REPLACE FUNCTION public.deck_cards_refuse_hors_deck()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.cards c WHERE c.id = NEW.card_id AND NOT c.deckable) THEN
    RAISE EXCEPTION 'Carte hors deck : % ne se met pas dans un deck', NEW.card_id
      USING errcode = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS deck_cards_refuse_hors_deck ON public.deck_cards;
CREATE TRIGGER deck_cards_refuse_hors_deck
  BEFORE INSERT OR UPDATE OF card_id ON public.deck_cards
  FOR EACH ROW EXECUTE FUNCTION public.deck_cards_refuse_hors_deck();

-- 3. Appariement : un deck qui contient une carte hors deck est indisponible --
-- find_match_or_enqueue refuse déjà (pour l'appelant comme pour l'adversaire en
-- file) tout deck dont une carte est retirée ou exclue, par cette fonction. On
-- y rattache les cartes hors deck plutôt que de réécrire le RPC : même verdict,
-- même message côté client (« carte devenue indisponible »). Le contrôle des
-- BROUILLONS, qui appelle la même fonction avec ARRAY['draft'], n'est pas
-- concerné.
CREATE OR REPLACE FUNCTION public.deck_has_card_status(p_deck_id integer, p_statuses text[])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.deck_cards dc
    JOIN public.cards c ON c.id = dc.card_id
    WHERE dc.deck_id = p_deck_id
      AND (c.status = ANY (p_statuses)
           OR ('excluded' = ANY (p_statuses) AND NOT c.deckable))
  );
$$;

-- 4. Forge d'essence : une carte hors deck ne se forge pas --------------------
-- Définition reprise telle quelle de supabase-migration-essence-deux-tirages.sql
-- (identique à celle en production le 2026-12-08), avec « AND c.deckable » sur
-- les trois filtres de pool des cartes. Signature inchangée : les droits
-- d'exécution existants sont conservés.
CREATE OR REPLACE FUNCTION craft_with_essence(
  p_user_id   UUID,
  p_roll      DOUBLE PRECISION DEFAULT NULL,   -- tirage de RARETÉ (tests)
  p_kind_roll DOUBLE PRECISION DEFAULT NULL    -- tirage de NATURE (tests)
)
RETURNS JSONB AS $$
DECLARE
  c_cost     CONSTANT INTEGER := 2000;
  -- Du plus bas au plus haut : l'indice sert aux replis.
  v_rarities CONSTANT TEXT[] := ARRAY['Peu Commune', 'Rare', 'Épique', 'Légendaire'];
  v_essence  INTEGER;
  v_roll     DOUBLE PRECISION;
  v_hero     BOOLEAN;
  v_drawn    INTEGER;      -- indice de la rareté tirée
  v_plan     TEXT[] := ARRAY[]::TEXT[];   -- essais dans l'ordre : 'hero:<i>' / 'card:<i>'
  v_try      TEXT;
  v_kind     TEXT;
  v_idx      INTEGER;
  v_rarity   TEXT;
  v_faction  TEXT;
  v_clan     TEXT;
  v_item     INTEGER;
  v_print    BIGINT;
  v_num      INTEGER;
  v_max      INTEGER;
  v_new      INTEGER;
  v_found    BOOLEAN := false;
  v_fallback BOOLEAN := false;
  v_i        INTEGER;
BEGIN
  SELECT essence INTO v_essence FROM wallets WHERE user_id = p_user_id FOR UPDATE;
  v_essence := COALESCE(v_essence, 0);
  IF v_essence < c_cost THEN
    RETURN jsonb_build_object('error', 'insufficient_essence', 'cost', c_cost, 'essence', v_essence);
  END IF;

  -- 1er tirage : la nature.
  v_hero := COALESCE(p_kind_roll, random()) < 0.01;

  -- 2e tirage : la rareté.
  v_roll := COALESCE(p_roll, random());
  v_drawn := CASE
    WHEN v_roll < 0.001 THEN 4
    WHEN v_roll < 0.011 THEN 3
    WHEN v_roll < 0.111 THEN 2
    ELSE 1 END;

  -- Ordre des essais.
  IF v_hero THEN
    FOR v_i IN v_drawn..4 LOOP v_plan := v_plan || ('hero:' || v_i); END LOOP;
    FOR v_i IN REVERSE (v_drawn - 1)..1 LOOP v_plan := v_plan || ('hero:' || v_i); END LOOP;
  END IF;
  FOR v_i IN REVERSE v_drawn..1 LOOP v_plan := v_plan || ('card:' || v_i); END LOOP;

  FOREACH v_try IN ARRAY v_plan LOOP
    v_kind := split_part(v_try, ':', 1);
    v_idx := split_part(v_try, ':', 2)::INTEGER;
    v_rarity := v_rarities[v_idx];

    IF v_kind = 'hero' THEN
      SELECT f INTO v_faction FROM (
        SELECT DISTINCT h.faction AS f
          FROM hero_prints p JOIN heroes h ON h.id = p.hero_id
         WHERE p.owner_id IS NULL AND h.rarity = v_rarity AND h.is_active
           AND NOT EXISTS (SELECT 1 FROM user_hero_prints u WHERE u.hero_id = h.id AND u.user_id = p_user_id)
      ) s ORDER BY random() LIMIT 1;
      CONTINUE WHEN NOT FOUND;
      SELECT c INTO v_clan FROM (
        SELECT DISTINCT h.clan AS c
          FROM hero_prints p JOIN heroes h ON h.id = p.hero_id
         WHERE p.owner_id IS NULL AND h.rarity = v_rarity AND h.is_active
           AND NOT EXISTS (SELECT 1 FROM user_hero_prints u WHERE u.hero_id = h.id AND u.user_id = p_user_id)
           AND h.faction IS NOT DISTINCT FROM v_faction
      ) s ORDER BY random() LIMIT 1;
      SELECT i INTO v_item FROM (
        SELECT DISTINCT h.id AS i
          FROM hero_prints p JOIN heroes h ON h.id = p.hero_id
         WHERE p.owner_id IS NULL AND h.rarity = v_rarity AND h.is_active
           AND NOT EXISTS (SELECT 1 FROM user_hero_prints u WHERE u.hero_id = h.id AND u.user_id = p_user_id)
           AND h.faction IS NOT DISTINCT FROM v_faction
           AND h.clan IS NOT DISTINCT FROM v_clan
      ) s ORDER BY random() LIMIT 1;
      SELECT id, print_number, max_prints INTO v_print, v_num, v_max
        FROM hero_prints WHERE hero_id = v_item AND owner_id IS NULL
       ORDER BY print_number LIMIT 1 FOR UPDATE SKIP LOCKED;
      CONTINUE WHEN NOT FOUND;
    ELSE
      SELECT f INTO v_faction FROM (
        SELECT DISTINCT c.faction AS f
          FROM card_prints p JOIN cards c ON c.id = p.card_id
          LEFT JOIN sets s ON s.id = c.set_id
         WHERE p.owner_id IS NULL AND c.rarity = v_rarity AND c.status = 'playable' AND c.deckable
           AND (s.type IS NULL OR s.type <> 'special')
           AND NOT EXISTS (SELECT 1 FROM card_prints o WHERE o.card_id = c.id AND o.owner_id = p_user_id)
      ) s ORDER BY random() LIMIT 1;
      CONTINUE WHEN NOT FOUND;
      SELECT cl INTO v_clan FROM (
        SELECT DISTINCT c.clan AS cl
          FROM card_prints p JOIN cards c ON c.id = p.card_id
          LEFT JOIN sets s ON s.id = c.set_id
         WHERE p.owner_id IS NULL AND c.rarity = v_rarity AND c.status = 'playable' AND c.deckable
           AND (s.type IS NULL OR s.type <> 'special')
           AND NOT EXISTS (SELECT 1 FROM card_prints o WHERE o.card_id = c.id AND o.owner_id = p_user_id)
           AND c.faction IS NOT DISTINCT FROM v_faction
      ) s ORDER BY random() LIMIT 1;
      SELECT i INTO v_item FROM (
        SELECT DISTINCT c.id AS i
          FROM card_prints p JOIN cards c ON c.id = p.card_id
          LEFT JOIN sets s ON s.id = c.set_id
         WHERE p.owner_id IS NULL AND c.rarity = v_rarity AND c.status = 'playable' AND c.deckable
           AND (s.type IS NULL OR s.type <> 'special')
           AND NOT EXISTS (SELECT 1 FROM card_prints o WHERE o.card_id = c.id AND o.owner_id = p_user_id)
           AND c.faction IS NOT DISTINCT FROM v_faction
           AND c.clan IS NOT DISTINCT FROM v_clan
      ) s ORDER BY random() LIMIT 1;
      SELECT id, print_number, max_prints INTO v_print, v_num, v_max
        FROM card_prints WHERE card_id = v_item AND owner_id IS NULL
       ORDER BY print_number LIMIT 1 FOR UPDATE SKIP LOCKED;
      CONTINUE WHEN NOT FOUND;
    END IF;

    v_found := true;
    -- Repli défavorable : rareté plus basse que la tirée, ou héros devenu carte.
    v_fallback := v_idx < v_drawn OR (v_hero AND v_kind = 'card');
    EXIT;
  END LOOP;

  IF NOT v_found THEN
    RETURN jsonb_build_object('error', 'pool_empty');
  END IF;

  v_new := adjust_essence(
    p_user_id, -c_cost, 'craft', 'Forge d''essence',
    jsonb_build_object(
      'kind', v_kind, 'rarity', v_rarity,
      'drawn_kind', CASE WHEN v_hero THEN 'hero' ELSE 'card' END,
      'drawn_rarity', v_rarities[v_drawn],
      'faction', v_faction, 'clan', v_clan, 'id', v_item,
      'print_number', v_num, 'max_prints', v_max,
      'fallback', v_fallback),
    NULL);

  IF v_kind = 'hero' THEN
    UPDATE hero_prints SET owner_id = p_user_id, assigned_at = now() WHERE id = v_print;
    INSERT INTO user_hero_prints (user_id, hero_id) VALUES (p_user_id, v_item)
    ON CONFLICT (user_id, hero_id) DO NOTHING;
  ELSE
    UPDATE card_prints SET owner_id = p_user_id, assigned_at = now() WHERE id = v_print;
  END IF;

  RETURN jsonb_build_object(
    'kind', v_kind,
    'rarity', v_rarity,
    'faction', v_faction,
    'clan', v_clan,
    'id', v_item,
    'print_number', v_num,
    'max_prints', v_max,
    'fallback', v_fallback,
    'essence', v_new);
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;
