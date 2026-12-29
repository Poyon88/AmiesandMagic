-- ============================================================================
-- FORGE D'ESSENCE — LA PREMIÈRE FORGE DONNE UNE CARTE DE SON ALLIANCE
-- (2026-12-29)
-- ============================================================================
--
-- La première forge d'un joueur lui donne une CARTE de l'alliance qu'il a
-- choisie à l'inscription (`profiles.starter_alliance`), de rareté RARE AU
-- PLUS. Décision de l'auteur :
--
--   · l'alliance est garantie, pour que le premier objet limité du joueur aille
--     dans le deck qu'il construit ;
--   · le plafond à Rare empêche de créer des comptes à la chaîne pour tenter
--     une Épique ou une Unique avec l'essence gagnée au tutoriel.
--
-- CE QUI CHANGE POUR CETTE PREMIÈRE FORGE, ET ELLE SEULE
--
--   1. Pas de tirage de nature : c'est toujours une carte, jamais un héros.
--   2. Le tirage de rareté est plafonné : Rare 1 chance sur 9 environ (toute la
--      tranche qui aurait donné Rare, Épique ou Unique), sinon Peu Commune.
--   3. On cherche dans l'alliance du joueur : la rareté tirée, puis en dessous,
--      puis au-dessus — sans jamais dépasser Rare.
--   4. Si son alliance n'a plus ni Peu Commune ni Rare libre (stock à
--      approvisionner, à la charge de l'auteur), on retombe sur le tirage
--      toutes alliances, toujours plafonné à Rare. `fallback` le signale.
--
-- « Première forge » = aucune ligne `craft` au journal d'essence du joueur. Un
-- joueur qui a déjà forgé n'est donc pas concerné. Un compte sans alliance de
-- départ (comptes d'avant le choix) forge comme avant, sans plafond.
--
-- Le reste — débit, faction tirée à chances égales, exemplaire au plus petit
-- numéro, carte déjà possédée exclue — est inchangé. Corps repris de la
-- fonction en service (alliance → faction → carte, `deckable` compris).
--
-- Les chances affichées (ESSENCE_CRAFT_ODDS, src/lib/economy/constants.ts) ne
-- décrivent que les forges suivantes ; l'écran annonce la règle de la première.
--
-- Idempotent.
-- ============================================================================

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
  -- Première forge : indice de rareté à ne pas dépasser (2 = Rare).
  c_first_cap CONSTANT INTEGER := 2;
  v_essence  INTEGER;
  v_roll     DOUBLE PRECISION;
  v_hero     BOOLEAN;
  v_drawn    INTEGER;      -- indice de la rareté tirée
  -- Essais dans l'ordre : 'hero:<i>' / 'card:<i>' / 'ally:<i>' (carte de
  -- l'alliance de départ, première forge seulement).
  v_plan     TEXT[] := ARRAY[]::TEXT[];
  v_try      TEXT;
  v_kind     TEXT;
  v_idx      INTEGER;
  v_rarity   TEXT;
  v_alliance  TEXT;
  v_faction     TEXT;
  v_item     INTEGER;
  v_print    BIGINT;
  v_num      INTEGER;
  v_max      INTEGER;
  v_new      INTEGER;
  v_found    BOOLEAN := false;
  v_fallback BOOLEAN := false;
  v_i        INTEGER;
  v_starter  TEXT;                -- alliance de départ du joueur
  v_first    BOOLEAN := false;    -- première forge, avec alliance de départ
  v_only     TEXT;                -- alliance imposée à l'essai en cours
BEGIN
  -- Ce verrou sérialise les forges d'un même joueur : deux forges simultanées
  -- ne peuvent pas se croire toutes les deux « la première ».
  SELECT essence INTO v_essence FROM wallets WHERE user_id = p_user_id FOR UPDATE;
  v_essence := COALESCE(v_essence, 0);
  IF v_essence < c_cost THEN
    RETURN jsonb_build_object('error', 'insufficient_essence', 'cost', c_cost, 'essence', v_essence);
  END IF;

  SELECT starter_alliance INTO v_starter FROM profiles WHERE id = p_user_id;
  v_first := v_starter IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM essence_transactions
                     WHERE user_id = p_user_id AND type = 'craft');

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
  IF v_first THEN
    v_hero := false;
    v_drawn := LEAST(v_drawn, c_first_cap);
    -- Son alliance : la rareté tirée, puis en dessous, puis au-dessus.
    FOR v_i IN REVERSE v_drawn..1 LOOP v_plan := v_plan || ('ally:' || v_i); END LOOP;
    FOR v_i IN (v_drawn + 1)..c_first_cap LOOP v_plan := v_plan || ('ally:' || v_i); END LOOP;
    -- Alliance sans stock : toutes alliances, même ordre, même plafond.
    FOR v_i IN REVERSE v_drawn..1 LOOP v_plan := v_plan || ('card:' || v_i); END LOOP;
    FOR v_i IN (v_drawn + 1)..c_first_cap LOOP v_plan := v_plan || ('card:' || v_i); END LOOP;
  ELSE
    IF v_hero THEN
      FOR v_i IN v_drawn..4 LOOP v_plan := v_plan || ('hero:' || v_i); END LOOP;
      FOR v_i IN REVERSE (v_drawn - 1)..1 LOOP v_plan := v_plan || ('hero:' || v_i); END LOOP;
    END IF;
    FOR v_i IN REVERSE v_drawn..1 LOOP v_plan := v_plan || ('card:' || v_i); END LOOP;
  END IF;

  FOREACH v_try IN ARRAY v_plan LOOP
    v_kind := split_part(v_try, ':', 1);
    v_idx := split_part(v_try, ':', 2)::INTEGER;
    v_rarity := v_rarities[v_idx];

    IF v_kind = 'hero' THEN
      SELECT f INTO v_alliance FROM (
        SELECT DISTINCT h.alliance AS f
          FROM hero_prints p JOIN heroes h ON h.id = p.hero_id
         WHERE p.owner_id IS NULL AND h.rarity = v_rarity AND h.is_active
           AND NOT EXISTS (SELECT 1 FROM user_hero_prints u WHERE u.hero_id = h.id AND u.user_id = p_user_id)
      ) s ORDER BY random() LIMIT 1;
      CONTINUE WHEN NOT FOUND;
      SELECT c INTO v_faction FROM (
        SELECT DISTINCT h.faction AS c
          FROM hero_prints p JOIN heroes h ON h.id = p.hero_id
         WHERE p.owner_id IS NULL AND h.rarity = v_rarity AND h.is_active
           AND NOT EXISTS (SELECT 1 FROM user_hero_prints u WHERE u.hero_id = h.id AND u.user_id = p_user_id)
           AND h.alliance IS NOT DISTINCT FROM v_alliance
      ) s ORDER BY random() LIMIT 1;
      SELECT i INTO v_item FROM (
        SELECT DISTINCT h.id AS i
          FROM hero_prints p JOIN heroes h ON h.id = p.hero_id
         WHERE p.owner_id IS NULL AND h.rarity = v_rarity AND h.is_active
           AND NOT EXISTS (SELECT 1 FROM user_hero_prints u WHERE u.hero_id = h.id AND u.user_id = p_user_id)
           AND h.alliance IS NOT DISTINCT FROM v_alliance
           AND h.faction IS NOT DISTINCT FROM v_faction
      ) s ORDER BY random() LIMIT 1;
      SELECT id, print_number, max_prints INTO v_print, v_num, v_max
        FROM hero_prints WHERE hero_id = v_item AND owner_id IS NULL
       ORDER BY print_number LIMIT 1 FOR UPDATE SKIP LOCKED;
      CONTINUE WHEN NOT FOUND;
    ELSE
      -- 'ally' : même tirage qu'une carte, restreint à l'alliance de départ.
      v_only := CASE WHEN v_kind = 'ally' THEN v_starter ELSE NULL END;
      SELECT f INTO v_alliance FROM (
        SELECT DISTINCT c.alliance AS f
          FROM card_prints p JOIN cards c ON c.id = p.card_id
          LEFT JOIN sets s ON s.id = c.set_id
         WHERE p.owner_id IS NULL AND c.rarity = v_rarity AND c.status = 'playable' AND c.deckable
           AND (s.type IS NULL OR s.type <> 'special')
           AND NOT EXISTS (SELECT 1 FROM card_prints o WHERE o.card_id = c.id AND o.owner_id = p_user_id)
           AND (v_only IS NULL OR c.alliance = v_only)
      ) s ORDER BY random() LIMIT 1;
      CONTINUE WHEN NOT FOUND;
      SELECT cl INTO v_faction FROM (
        SELECT DISTINCT c.faction AS cl
          FROM card_prints p JOIN cards c ON c.id = p.card_id
          LEFT JOIN sets s ON s.id = c.set_id
         WHERE p.owner_id IS NULL AND c.rarity = v_rarity AND c.status = 'playable' AND c.deckable
           AND (s.type IS NULL OR s.type <> 'special')
           AND NOT EXISTS (SELECT 1 FROM card_prints o WHERE o.card_id = c.id AND o.owner_id = p_user_id)
           AND c.alliance IS NOT DISTINCT FROM v_alliance
      ) s ORDER BY random() LIMIT 1;
      SELECT i INTO v_item FROM (
        SELECT DISTINCT c.id AS i
          FROM card_prints p JOIN cards c ON c.id = p.card_id
          LEFT JOIN sets s ON s.id = c.set_id
         WHERE p.owner_id IS NULL AND c.rarity = v_rarity AND c.status = 'playable' AND c.deckable
           AND (s.type IS NULL OR s.type <> 'special')
           AND NOT EXISTS (SELECT 1 FROM card_prints o WHERE o.card_id = c.id AND o.owner_id = p_user_id)
           AND c.alliance IS NOT DISTINCT FROM v_alliance
           AND c.faction IS NOT DISTINCT FROM v_faction
      ) s ORDER BY random() LIMIT 1;
      SELECT id, print_number, max_prints INTO v_print, v_num, v_max
        FROM card_prints WHERE card_id = v_item AND owner_id IS NULL
       ORDER BY print_number LIMIT 1 FOR UPDATE SKIP LOCKED;
      CONTINUE WHEN NOT FOUND;
    END IF;

    v_found := true;
    -- Repli défavorable : rareté plus basse que la tirée, héros devenu carte,
    -- ou première forge sortie de l'alliance de départ faute de stock.
    v_fallback := v_idx < v_drawn OR (v_hero AND v_kind = 'card') OR (v_first AND v_kind <> 'ally');
    IF v_kind = 'ally' THEN v_kind := 'card'; END IF;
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
      'alliance', v_alliance, 'faction', v_faction, 'id', v_item,
      'print_number', v_num, 'max_prints', v_max,
      'fallback', v_fallback,
      'first_craft', v_first),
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
    'alliance', v_alliance,
    'faction', v_faction,
    'id', v_item,
    'print_number', v_num,
    'max_prints', v_max,
    'fallback', v_fallback,
    'first_craft', v_first,
    'essence', v_new);
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

-- Droits : service_role uniquement, comme la version précédente.
REVOKE ALL ON FUNCTION craft_with_essence(UUID, DOUBLE PRECISION, DOUBLE PRECISION) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE EXECUTE ON FUNCTION craft_with_essence(UUID, DOUBLE PRECISION, DOUBLE PRECISION)
      FROM anon, authenticated;
    GRANT EXECUTE ON FUNCTION craft_with_essence(UUID, DOUBLE PRECISION, DOUBLE PRECISION)
      TO service_role;
  END IF;
END $$;
