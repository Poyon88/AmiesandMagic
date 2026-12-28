-- Renommage technique, temps B : « clan » devient « faction » (2026-12).
--
-- Le niveau du milieu (Le Royaume du Nord) s'affiche « faction » depuis le
-- 2026-12-28 ; ses identifiants suivent ici. Le temps A (faction -> alliance)
-- DOIT avoir ete applique avant : ce script suppose qu'aucun objet ne s'appelle
-- encore « faction ».
--
-- A appliquer AU MOMENT de la mise en ligne du code correspondant.
--
-- Generique et idempotent (chaque etape ne renomme que ce qui porte encore
-- l'ancien nom) ; valable aussi sur le schema reduit des bancs d'essai. Retour
-- arriere : supabase-migration-renommage-faction-retour.sql.
--
-- Les VALEURS de niveau ne changent pas (« Le Royaume du Nord », « Clan des
-- Mille Tunnels »... restent tels quels). Deux identifiants de capacite
-- changent, parce qu'ils contenaient le mot :
--   appel_du_clan  -> appel_de_la_faction
--   fierte_du_clan -> fierte_de_la_faction
-- L'historique des parties (match_state, match_setups, match_actions,
-- match_mulligans) n'est pas reecrit : le code le convertit a la lecture.
-- ASCII uniquement.

begin;

-- 1. Tables ------------------------------------------------------------------
do $$
declare r record;
begin
  for r in
    select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r' and c.relname like '%clan%'
  loop
    execute format('alter table public.%I rename to %I', r.relname, replace(r.relname, 'clan', 'faction'));
  end loop;
end $$;

-- 2. Colonnes (les vues, index, politiques et declencheurs suivent seuls) ------
do $$
declare r record;
begin
  for r in
    select c.relname, a.attname
      from pg_attribute a
      join pg_class c on c.oid = a.attrelid
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped
       and a.attname like '%clan%'
  loop
    execute format('alter table public.%I rename column %I to %I', r.relname, r.attname, replace(r.attname, 'clan', 'faction'));
  end loop;
end $$;

-- 3. Noms d'index, de contraintes, de declencheurs et de politiques -----------
do $$
declare r record;
begin
  -- Contraintes d'abord : renommer une contrainte PK/UNIQUE renomme son index.
  for r in
    select c.conname, c.conrelid::regclass::text as tbl
      from pg_constraint c join pg_namespace n on n.oid = c.connamespace
     where n.nspname = 'public' and c.conrelid <> 0 and c.conname like '%clan%'
  loop
    execute format('alter table %s rename constraint %I to %I', r.tbl, r.conname, replace(r.conname, 'clan', 'faction'));
  end loop;
  for r in
    select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'i' and c.relname like '%clan%'
  loop
    execute format('alter index public.%I rename to %I', r.relname, replace(r.relname, 'clan', 'faction'));
  end loop;
  for r in
    select t.tgname, t.tgrelid::regclass::text as tbl
      from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and not t.tgisinternal and t.tgname like '%clan%'
  loop
    execute format('alter trigger %I on %s rename to %I', r.tgname, r.tbl, replace(r.tgname, 'clan', 'faction'));
  end loop;
  for r in
    select policyname, tablename from pg_policies
     where schemaname = 'public' and policyname like '%clan%'
  loop
    execute format('alter policy %I on public.%I rename to %I', r.policyname, r.tablename, replace(r.policyname, 'clan', 'faction'));
  end loop;
end $$;

-- 4. Fonctions ---------------------------------------------------------------
-- Le corps d'une fonction est du texte : Postgres ne le suit pas. On reprend
-- chaque definition, on y remplace le mot, et on la recree. Une fonction dont
-- un parametre change de nom est supprimee puis recreee ; ses droits (EXECUTE)
-- sont alors reposes a l'identique.
do $$
declare
  r record;
  g record;
  v_def text;
  v_new_name text;
  v_new_sig text;
  v_recreer boolean;
begin
  for r in
    select p.oid, p.proname, p.proacl,
           pg_get_functiondef(p.oid) as def,
           pg_get_function_identity_arguments(p.oid) as args,
           p.oid::regprocedure::text as sig
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prokind = 'f'
       and (p.proname like '%clan%' or p.prosrc ~* 'clan'
            or pg_get_function_identity_arguments(p.oid) like '%clan%')
     order by p.proname
  loop
    v_def := replace(replace(replace(r.def, 'clan', 'faction'), 'Clan', 'Faction'), 'CLAN', 'FACTION');
    v_new_name := replace(r.proname, 'clan', 'faction');
    -- Un parametre renomme impose de supprimer puis recreer (CREATE OR REPLACE
    -- le refuse). Un simple changement de nom passe par RENAME, qui garde les
    -- droits et les declencheurs attaches.
    v_recreer := r.args like '%clan%';

    if v_recreer then
      execute format('drop function %s', r.sig);
    elsif v_new_name <> r.proname then
      execute format('alter function %s rename to %I', r.sig, v_new_name);
    end if;
    execute v_def;

    if v_recreer and r.proacl is not null then
      v_new_sig := format('public.%I(%s)', v_new_name, replace(r.args, 'clan', 'faction'));
      execute format('revoke all on function %s from public', v_new_sig);
      for g in
        select rolname from pg_roles
         where rolname in ('anon', 'authenticated', 'service_role')
      loop
        execute format('revoke all on function %s from %I', v_new_sig, g.rolname);
      end loop;
      for g in
        select a.grantee, (select rolname from pg_roles where oid = a.grantee) as rolname
          from aclexplode(r.proacl) a
         where a.privilege_type = 'EXECUTE'
      loop
        if g.grantee = 0 then
          execute format('grant execute on function %s to public', v_new_sig);
        elsif g.rolname is not null then
          execute format('grant execute on function %s to %I', v_new_sig, g.rolname);
        end if;
      end loop;
    end if;
  end loop;
end $$;

-- 5. JSON : cles contenant le mot, et les deux identifiants de capacite --------
-- Toutes les colonnes jsonb du schema, sauf l'historique des parties. Une cle
-- n'est renommee que si elle est faite de lettres et de soulignes : un NOM de
-- niveau utilise comme cle (« Clan des Mille Tunnels ») contient des espaces
-- et n'est donc pas touche.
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
       and t.typname = 'jsonb'
       and c.relname not in ('match_state', 'match_setups', 'match_actions', 'match_mulligans')
  loop
    -- Les identifiants d'abord : une fois les cles renommees ils ne seraient
    -- plus reconnus.
    execute format(
      'update public.%1$I set %2$I =
           regexp_replace(regexp_replace(
             replace(replace(%2$I::text,
               ''"appel_du_clan"'', ''"appel_de_la_faction"''),
               ''"fierte_du_clan"'', ''"fierte_de_la_faction"''),
             ''"([A-Za-z_]*)clan([A-Za-z_]*)"(\s*):'', ''"\1faction\2"\3:'', ''g''),
             ''"([A-Za-z_]*)Clan([A-Za-z_]*)"(\s*):'', ''"\1Faction\2"\3:'', ''g'')::jsonb
        where %2$I::text ~ ''"[A-Za-z_]*[Cc]lan[A-Za-z_]*"''', r.relname, r.attname);
  end loop;
end $$;

-- 6. Les deux identifiants de capacite dans les colonnes texte ------------------
-- cards.keywords (tableau), et les tables d'icones et de bruitages rangees par
-- capacite. Generique : toute colonne texte ou tableau de texte, hors historique.
do $$
declare r record;
begin
  for r in
    select c.relname, a.attname, t.typname
      from pg_attribute a
      join pg_class c on c.oid = a.attrelid
      join pg_namespace n on n.oid = c.relnamespace
      join pg_type t on t.oid = a.atttypid
     where n.nspname = 'public' and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped
       and t.typname in ('text', 'varchar', '_text')
       and a.attgenerated = ''
       and c.relname not in ('match_state', 'match_setups', 'match_actions', 'match_mulligans')
  loop
    if r.typname = '_text' then
      execute format(
        'update public.%1$I set %2$I = array_replace(array_replace(%2$I, ''appel_du_clan'', ''appel_de_la_faction''), ''fierte_du_clan'', ''fierte_de_la_faction'')
          where %2$I && array[''appel_du_clan'', ''fierte_du_clan'']', r.relname, r.attname);
    else
      execute format(
        'update public.%1$I set %2$I = case %2$I when ''appel_du_clan'' then ''appel_de_la_faction'' else ''fierte_de_la_faction'' end
          where %2$I in (''appel_du_clan'', ''fierte_du_clan'')', r.relname, r.attname);
    end if;
  end loop;
end $$;

commit;

notify pgrst, 'reload schema';

-- Controle : doit renvoyer 0 ligne.
select 'colonne' as quoi, c.relname || '.' || a.attname as nom
  from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped and a.attname like '%clan%'
union all
select 'fonction', p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and (p.proname like '%clan%' or p.prosrc ~* 'clan');
