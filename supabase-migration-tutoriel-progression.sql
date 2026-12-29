-- ============================================================================
-- Armies of Legends — TUTORIEL : progression et récompenses des leçons
-- ============================================================================
--
-- Une ligne par étape franchie : une leçon (`tour-et-mana`), un chapitre achevé
-- (`chapitre:premiers-pas`), ou le chapitre d'ouverture passé d'un bloc par un
-- joueur qui connaît déjà les jeux de cartes (`passe:premiers-pas`).
--
-- Les leçons se jouent dans le navigateur : la réussite est DÉCLARÉE par le
-- client. Ce que le serveur garantit, ici : une étape n'est récompensée qu'UNE
-- fois par compte (clé primaire), et l'inscription de l'étape et le crédit
-- d'essence tiennent dans la même transaction. Les montants sont passés par la
-- route (src/lib/tutoriel/sommaire.ts), qui vérifie que l'étape existe.
--
-- Idempotente : rejouable sans effet de bord. Dépend de
-- supabase-migration-essence.sql.
-- ============================================================================

-- 1. Table -----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tutorial_progress (
  user_id      UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  step         TEXT        NOT NULL CHECK (char_length(step) BETWEEN 1 AND 80),
  essence      INTEGER     NOT NULL DEFAULT 0 CHECK (essence >= 0),
  completed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, step)
);

ALTER TABLE tutorial_progress ENABLE ROW LEVEL SECURITY;

-- Le joueur lit SA progression ; personne n'écrit depuis le navigateur.
DROP POLICY IF EXISTS tutorial_progress_select_own ON tutorial_progress;
CREATE POLICY tutorial_progress_select_own ON tutorial_progress
  FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON tutorial_progress FROM anon, authenticated;
    GRANT SELECT ON tutorial_progress TO authenticated;
    GRANT ALL ON tutorial_progress TO service_role;
  END IF;
END $$;

-- 2. Nouveau type de mouvement d'essence -------------------------------------
ALTER TABLE essence_transactions DROP CONSTRAINT IF EXISTS essence_transactions_type_check;
ALTER TABLE essence_transactions ADD CONSTRAINT essence_transactions_type_check
  CHECK (type IN ('admin_credit', 'admin_debit', 'craft', 'reward_tournament', 'reward_daily_win', 'reward_tutorial'));

-- 3. Franchir une étape ------------------------------------------------------
/** Inscrit l'étape et crédite sa récompense. Renvoie le montant crédité : 0 si
 *  l'étape était déjà franchie (ou ne rapporte rien). */
CREATE OR REPLACE FUNCTION complete_tutorial_step(
  p_user_id UUID,
  p_step    TEXT,
  p_amount  INTEGER
) RETURNS INTEGER AS $$
DECLARE
  v_rows INTEGER;
BEGIN
  IF p_amount IS NULL OR p_amount < 0 THEN
    RAISE EXCEPTION 'invalid_amount';
  END IF;

  INSERT INTO tutorial_progress (user_id, step, essence)
  VALUES (p_user_id, p_step, p_amount)
  ON CONFLICT (user_id, step) DO NOTHING;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows = 0 THEN
    RETURN 0;
  END IF;

  IF p_amount > 0 THEN
    PERFORM adjust_essence(
      p_user_id, p_amount, 'reward_tutorial',
      'Tutoriel',
      jsonb_build_object('step', p_step));
  END IF;
  RETURN p_amount;
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

-- 4. Droits : service_role uniquement ----------------------------------------
REVOKE EXECUTE ON FUNCTION complete_tutorial_step(UUID, TEXT, INTEGER) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE EXECUTE ON FUNCTION complete_tutorial_step(UUID, TEXT, INTEGER) FROM anon, authenticated;
    GRANT EXECUTE ON FUNCTION complete_tutorial_step(UUID, TEXT, INTEGER) TO service_role;
  END IF;
END $$;
