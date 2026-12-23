-- Jouer contre l'ordinateur (2026-12-23) : decks que l'ordinateur peut jouer.
-- Un admin construit le deck comme n'importe quel autre, puis le marque dans
-- /admin/ordinateur. Additif et sans effet sur l'existant : faux par défaut.
ALTER TABLE public.decks
  ADD COLUMN IF NOT EXISTS is_bot_deck boolean NOT NULL DEFAULT false;

-- La liste des adversaires ne lit que les decks marqués.
CREATE INDEX IF NOT EXISTS decks_is_bot_deck_idx ON public.decks (id) WHERE is_bot_deck;
