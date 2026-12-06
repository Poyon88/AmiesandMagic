-- Verrou des plateaux et dos de carte de clan.
--
-- Règle (déjà tenue par le deck builder, `src/lib/game/board-clan.ts`) : un
-- plateau ou un dos rattaché à un clan ne s'utilise que dans un deck de ce
-- clan. Les decks s'écrivent directement depuis le navigateur : sans verrou,
-- contourner l'interface suffisait.
--
-- Ce que le déclencheur tient :
--   * le clan du deck est celui de son HÉROS. Si le héros n'a pas de clan (ou
--     si le deck n'a pas de héros), le deck builder se rabat sur le clan des
--     cartes ; la base ne peut pas le faire — le deck est enregistré AVANT ses
--     cartes — et laisse donc passer. Seuls ces decks-là restent tenus par
--     l'interface seule.
--   * un élément n'est contrôlé que s'il change, ou si le héros change : un
--     deck enregistré avant la règle garde son plateau et son dos tant qu'on
--     n'y touche pas.
--
-- Additive : aucune donnée modifiée. Retour arrière en fin de fichier.

CREATE OR REPLACE FUNCTION public.decks_refuse_autre_clan()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_clan_heros text;
  v_clan text;
  v_heros_change boolean := TG_OP = 'INSERT' OR NEW.hero_id IS DISTINCT FROM OLD.hero_id;
BEGIN
  IF NEW.hero_id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT clan INTO v_clan_heros FROM heroes WHERE id = NEW.hero_id;
  IF v_clan_heros IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.board_id IS NOT NULL
     AND (v_heros_change OR NEW.board_id IS DISTINCT FROM OLD.board_id) THEN
    SELECT clan INTO v_clan FROM game_boards WHERE id = NEW.board_id;
    IF v_clan IS NOT NULL AND v_clan <> v_clan_heros THEN
      RAISE EXCEPTION 'board is reserved to another clan'
        USING errcode = 'check_violation';
    END IF;
  END IF;

  IF NEW.card_back_id IS NOT NULL
     AND (v_heros_change OR NEW.card_back_id IS DISTINCT FROM OLD.card_back_id) THEN
    SELECT clan INTO v_clan FROM card_backs WHERE id = NEW.card_back_id;
    IF v_clan IS NOT NULL AND v_clan <> v_clan_heros THEN
      RAISE EXCEPTION 'card back is reserved to another clan'
        USING errcode = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS decks_refuse_autre_clan ON public.decks;
CREATE TRIGGER decks_refuse_autre_clan
  BEFORE INSERT OR UPDATE OF hero_id, board_id, card_back_id ON public.decks
  FOR EACH ROW EXECUTE FUNCTION public.decks_refuse_autre_clan();

-- Retour arrière :
--   DROP TRIGGER decks_refuse_autre_clan ON public.decks;
--   DROP FUNCTION public.decks_refuse_autre_clan();
