-- ============================================================================
-- Génération des exemplaires numérotés MANQUANTS, sans jamais en supprimer.
-- (2026-12-29)
--
-- La route /api/card-prints/generate SUPPRIMAIT tous les exemplaires d'une
-- carte avant de les recréer — y compris ceux que des joueurs possédaient
-- (remportés aux enchères, forgés). Le bouton global de la forge, « Générer
-- exemplaires manquants », le faisait pour TOUTES les cartes éligibles.
--
-- Cette fonction ne fait qu'AJOUTER les numéros absents, de 1 au tirage de la
-- rareté. Un exemplaire existant n'est ni supprimé ni modifié, quel que soit
-- son propriétaire. Carte éligible : hors set, datée, d'une rareté à tirage.
--
-- `p_counts` : tirage par rareté, fourni par l'appelant (LIMITED_PRINT_COUNTS,
-- seule source de ces nombres). `p_card_id` : une carte, ou toutes si NULL.
-- Idempotente.
-- ============================================================================
CREATE OR REPLACE FUNCTION generate_missing_card_prints(p_counts JSONB, p_card_id INTEGER DEFAULT NULL)
RETURNS TABLE (cartes INTEGER, exemplaires INTEGER) AS $$
  WITH eligibles AS (
    SELECT c.id, (p_counts->>c.rarity)::int AS n
    FROM public.cards c
    WHERE c.set_id IS NULL AND c.card_year IS NOT NULL AND c.rarity IS NOT NULL
      AND p_counts ? c.rarity
      AND (p_card_id IS NULL OR c.id = p_card_id)
  ), ajouts AS (
    INSERT INTO public.card_prints (card_id, print_number, max_prints)
    SELECT e.id, g, e.n
    FROM eligibles e
    CROSS JOIN LATERAL generate_series(1, e.n) AS g
    WHERE e.n BETWEEN 1 AND 100000
      AND NOT EXISTS (SELECT 1 FROM public.card_prints p WHERE p.card_id = e.id AND p.print_number = g)
    ON CONFLICT (card_id, print_number) DO NOTHING
    RETURNING card_id
  )
  SELECT count(DISTINCT card_id)::int, count(*)::int FROM ajouts;
$$ LANGUAGE sql SECURITY DEFINER SET search_path = '';

REVOKE EXECUTE ON FUNCTION generate_missing_card_prints(JSONB, INTEGER) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE EXECUTE ON FUNCTION generate_missing_card_prints(JSONB, INTEGER) FROM anon, authenticated;
    GRANT EXECUTE ON FUNCTION generate_missing_card_prints(JSONB, INTEGER) TO service_role;
  END IF;
END $$;
