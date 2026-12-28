-- L'alliance d'identifiant « Elfes Noirs » devient « LegionsDechues »
-- (2026-12-28, decision de Fab). Elle s'affiche « Les Legions Dechues » ; son
-- ancien identifiant datait d'avant la fusion avec les Orcs et pretait a
-- confusion avec la race « Elfes Corrompus ».
--
-- Toute colonne texte dont le nom contient « alliance » (cartes, heros,
-- plateaux, dos, jetons, editions, deblocages, alliance de depart, instantanes
-- de decks), et les valeurs d'alliance du JSON (filtres des capacites, briefs,
-- decks de simulation). Les textes qui CITENT l'ancien nom (nom d'un deck,
-- d'un dos, conversation d'un brief) ne sont pas touches.
--
-- A appliquer au moment de la mise en ligne du code correspondant.
-- Idempotent. ASCII uniquement.

begin;

do $$
declare r record;
begin
  for r in
    select c.relname, a.attname
      from pg_attribute a
      join pg_class c on c.oid = a.attrelid
      join pg_namespace n on n.oid = c.relnamespace
      join pg_type t on t.oid = a.atttypid
     where n.nspname = 'public' and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped
       and t.typname in ('text', 'varchar') and a.attgenerated = ''
       and a.attname like '%alliance%'
       and c.relname not in ('match_state', 'match_setups', 'match_actions', 'match_mulligans')
  loop
    execute format('update public.%1$I set %2$I = ''LegionsDechues'' where %2$I = ''Elfes Noirs''', r.relname, r.attname);
  end loop;

  -- JSON : la valeur d'une cle « ...alliance... », seule ou dans un tableau.
  for r in
    select c.relname, a.attname
      from pg_attribute a
      join pg_class c on c.oid = a.attrelid
      join pg_namespace n on n.oid = c.relnamespace
      join pg_type t on t.oid = a.atttypid
     where n.nspname = 'public' and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped
       and t.typname = 'jsonb'
       and c.relname not in ('match_state', 'match_setups', 'match_actions', 'match_mulligans')
  loop
    execute format(
      'update public.%1$I set %2$I = regexp_replace(%2$I::text,
           ''("[A-Za-z_]*[Aa]lliances?[A-Za-z_]*"\s*:\s*(\[[^\]]*)?)"Elfes Noirs"'', ''\1"LegionsDechues"'', ''g'')::jsonb
        where %2$I::text ~ ''"[A-Za-z_]*[Aa]lliances?[A-Za-z_]*"\s*:\s*(\[[^\]]*)?"Elfes Noirs"''', r.relname, r.attname);
  end loop;

  -- Cles de la vitrine (alliances.<id>.tagline)
  if to_regclass('public.vitrine_textes') is not null then
    update public.vitrine_textes set key = replace(key, 'Elfes Noirs', 'LegionsDechues') where key like '%Elfes Noirs%';
  end if;
end $$;

commit;

-- Controle : doit renvoyer 0.
select count(*) as cartes_ancien_id from public.cards where alliance = 'Elfes Noirs';
