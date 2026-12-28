-- Deux factions changent d'identifiant (2026-12) :
--   « Clan des Mille Tunnels »   -> « Les Mille Tunnels »
--   « Clan des Premiers Geants » -> « Les Premiers Geants »
--
-- Depuis que « clan » est reserve a un futur troisieme niveau, un nom de
-- faction commencant par ce mot etait trompeur. L'ecran affichait deja les
-- nouveaux noms ; ici ce sont les VALEURS stockees qui suivent (cartes, heros,
-- plateaux, dos, jetons, chartes, voix, et le JSON des capacites et des briefs).
--
-- A appliquer au moment de la mise en ligne du code correspondant. Generique
-- (toute colonne texte, tableau de texte ou jsonb, hors historique des parties)
-- et idempotent. L'historique (match_state, match_setups, match_actions,
-- match_mulligans) n'est pas reecrit : le code le convertit a la lecture.
-- ASCII uniquement : les accents sont produits par chr().

begin;

do $$
declare
  r record;
  v_old text[] := array['Clan des Mille Tunnels', 'Clan des Premiers G' || chr(233) || 'ants'];
  v_new text[] := array['Les Mille Tunnels', 'Les Premiers G' || chr(233) || 'ants'];
  i int;
begin
  for r in
    select c.relname, a.attname, t.typname
      from pg_attribute a
      join pg_class c on c.oid = a.attrelid
      join pg_namespace n on n.oid = c.relnamespace
      join pg_type t on t.oid = a.atttypid
     where n.nspname = 'public' and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped
       and t.typname in ('text', 'varchar', '_text', 'jsonb')
       and a.attgenerated = ''
       and c.relname not in ('match_state', 'match_setups', 'match_actions', 'match_mulligans')
  loop
    for i in 1..2 loop
      if r.typname = '_text' then
        execute format('update public.%1$I set %2$I = array_replace(%2$I, $1, $2) where %2$I && array[$1]', r.relname, r.attname)
          using v_old[i], v_new[i];
      elsif r.typname = 'jsonb' then
        -- Le nom entre guillemets : valeur ou cle, jamais un morceau de phrase.
        execute format('update public.%1$I set %2$I = replace(%2$I::text, $1, $2)::jsonb where %2$I::text like $3', r.relname, r.attname)
          using to_json(v_old[i])::text, to_json(v_new[i])::text, '%' || to_json(v_old[i])::text || '%';
      else
        execute format('update public.%1$I set %2$I = $2 where %2$I = $1', r.relname, r.attname)
          using v_old[i], v_new[i];
      end if;
    end loop;
  end loop;
end $$;

commit;

-- Controle : doit renvoyer 0.
select count(*) as cartes_ancien_nom from public.cards where faction like 'Clan des %';
