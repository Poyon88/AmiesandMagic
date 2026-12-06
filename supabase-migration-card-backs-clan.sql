-- Dos de carte de clan : comme les plateaux, un dos rattaché à un clan ne
-- s'utilise que dans un deck de ce clan. NULL = ouvert à toute la faction.
--
-- Additive : une colonne facultative, aucune donnée modifiée — les 50 dos
-- existants restent sans clan, donc utilisables comme aujourd'hui.
ALTER TABLE public.card_backs ADD COLUMN IF NOT EXISTS clan text;

-- Retour arrière : ALTER TABLE public.card_backs DROP COLUMN clan;
