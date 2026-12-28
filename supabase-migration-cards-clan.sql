-- Troisieme niveau : le CLAN d'une carte (2026-12-28).
--
-- Purement narratif : aucune regle ne le lit. Il sert au nom de la carte et a
-- l'univers. La liste des clans par faction est dans docs/CLANS-PAR-FACTION.md.
-- La colonne reste vide tant qu'une faction n'a pas ete reprise.
--
-- Le code qui lit l'historique des parties doit etre en ligne AVANT cette
-- colonne (lireHistorique reconnait une carte qui porte alliance + faction +
-- clan). ASCII uniquement.

alter table public.cards add column if not exists clan text;

comment on column public.cards.clan is
  'Clan (troisieme niveau, narratif, sans regle). Voir docs/CLANS-PAR-FACTION.md.';

create index if not exists cards_faction_clan_idx on public.cards (faction, clan) where clan is not null;

notify pgrst, 'reload schema';
