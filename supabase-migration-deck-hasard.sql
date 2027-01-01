-- DECK AU HASARD (2027-01-01)
--
-- Un deck tiré au hasard est une vraie ligne `decks` — les matchs, la file
-- d'attente et le mode solo référencent un id de deck — mais ÉPHÉMÈRE : il
-- n'apparaît dans aucune liste et ne s'ouvre pas dans le constructeur.
-- `is_random` le marque ; il sert aussi à écarter ces parties des statistiques
-- d'équilibrage. Générateur : src/lib/game/deck-hasard.ts.
-- Idempotent.
alter table public.decks
  add column if not exists is_random boolean not null default false;

create index if not exists decks_is_random_idx on public.decks (user_id) where is_random;
