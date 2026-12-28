-- Deux factions changent de nom (2026-12-28, decision de Fab) :
--   « L'Empire de Jade »         -> « La Dynastie du Lotus »
--   « La Guilde des Ingenieurs » -> « Les Inventeurs du Sous-Monde »
--
-- Le nom d'une faction est aussi son identifiant : ce sont les VALEURS stockees
-- qui changent (cartes, heros, plateaux, dos, jetons, chartes, voix, et le JSON
-- des capacites et des briefs). Les noms de cartes, de plateaux ou de dos qui
-- CITENT l'ancien nom dans une phrase ne sont pas touches.
--
-- A appliquer au moment de la mise en ligne du code correspondant. Generique
-- (toute colonne texte, tableau de texte ou jsonb, hors historique des parties)
-- et idempotent. ASCII uniquement : les accents sont produits par chr().

begin;

do $$
declare
  r record;
  v_old text[] := array['L''Empire de Jade', 'La Guilde des Ing' || chr(233) || 'nieurs'];
  v_new text[] := array['La Dynastie du Lotus', 'Les Inventeurs du Sous-Monde'];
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
select count(*) as cartes_ancien_nom from public.cards where faction in ('L''Empire de Jade', 'La Guilde des Ing' || chr(233) || 'nieurs');
