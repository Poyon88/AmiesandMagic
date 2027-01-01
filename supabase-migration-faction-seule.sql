-- UNE FACTION, ET ELLE SEULE (2027-01-01)
--
-- Héros, plateaux et dos de carte appartiennent à une faction et ne servent
-- qu'aux decks de cette faction. Avant, un plateau ou un dos sans faction
-- restait ouvert à toute son alliance. Seule exception : le décor NEUTRE
-- (plateau ou dos sans alliance NI faction), secours des factions qui n'ont
-- encore rien à elles. Règle côté application : src/lib/game/board-faction.ts.
--
-- ORDRE D'APPLICATION
--   1. supabase-migration-faction-seule-rattachements.sql (une faction pour
--      chaque héros / plateau / dos qui n'en avait pas) ;
--   2. ce fichier : verrou en base, puis remise en conformité des decks.
-- Idempotent.

-- ── 1. Verrou ──────────────────────────────────────────────────────────────
-- Le plateau et le dos d'un deck sont de la faction de son héros, ou neutres.
-- Contrôlé quand le héros, le plateau ou le dos change (une simple mise à jour
-- du nom ne rejoue pas le contrôle). « Neutre seulement si la faction n'a
-- rien » reste une règle d'interface : la base accepte le neutre partout.
create or replace function public.decks_refuse_autre_faction()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_faction_heros text;
  v_faction text;
  v_alliance text;
  v_heros_change boolean := tg_op = 'INSERT' or new.hero_id is distinct from old.hero_id;
begin
  if new.hero_id is null then
    return new;
  end if;
  select faction into v_faction_heros from heroes where id = new.hero_id;
  if v_faction_heros is null then
    return new;
  end if;

  if new.board_id is not null
     and (v_heros_change or new.board_id is distinct from old.board_id) then
    select faction, alliance into v_faction, v_alliance from game_boards where id = new.board_id;
    if not (v_faction = v_faction_heros or (v_faction is null and v_alliance is null)) then
      raise exception 'board is reserved to another faction'
        using errcode = 'check_violation';
    end if;
  end if;

  if new.card_back_id is not null
     and (v_heros_change or new.card_back_id is distinct from old.card_back_id) then
    select faction, alliance into v_faction, v_alliance from card_backs where id = new.card_back_id;
    if not (v_faction = v_faction_heros or (v_faction is null and v_alliance is null)) then
      raise exception 'card back is reserved to another faction'
        using errcode = 'check_violation';
    end if;
  end if;

  return new;
end;
$function$;

-- ── 2. Remise en conformité des decks ──────────────────────────────────────
-- Plateau ou dos qui n'est pas de la faction du héros : remplacé par le
-- premier plateau / dos COMMUN et actif de cette faction ; à défaut par le
-- neutre commun et actif ; à défaut retiré (le jeu affiche alors son plateau
-- par défaut). Un décor déjà conforme — y compris rare — n'est pas touché.
-- Les héros ne sont jamais changés : un deck dont le héros n'est pas de la
-- faction de ses cartes reste à corriger par son propriétaire.
update decks d
set board_id = coalesce(
  (select b.id from game_boards b
    where b.is_active and coalesce(b.rarity, 'Commune') = 'Commune' and b.faction = h.faction
    order by b.id limit 1),
  (select b.id from game_boards b
    where b.is_active and coalesce(b.rarity, 'Commune') = 'Commune' and b.faction is null and b.alliance is null
    order by b.id limit 1))
from heroes h
where h.id = d.hero_id and h.faction is not null and d.board_id is not null
  and not exists (select 1 from game_boards b where b.id = d.board_id and b.faction = h.faction);

update decks d
set card_back_id = coalesce(
  (select c.id from card_backs c
    where c.is_active and coalesce(c.rarity, 'Commune') = 'Commune' and c.faction = h.faction
    order by c.id limit 1),
  (select c.id from card_backs c
    where c.is_active and coalesce(c.rarity, 'Commune') = 'Commune' and c.faction is null and c.alliance is null
    order by c.id limit 1))
from heroes h
where h.id = d.hero_id and h.faction is not null and d.card_back_id is not null
  and not exists (select 1 from card_backs c where c.id = d.card_back_id and c.faction = h.faction);
