-- RETOUR ARRIERE du temps A : « alliance » redevient « faction ».
--
-- Inverse exact de supabase-migration-renommage-alliance.sql, a appliquer avec
-- le retour au deploiement precedent du code. Genere a partir de ce script :
-- memes etapes, sens inverse. Idempotent. ASCII uniquement.
--
-- Attention : l'etape 4 reecrit toute fonction dont le corps contient le mot
-- « alliance ». Au 2026-12 seules les fonctions renommees par le temps A sont
-- dans ce cas.

begin;

-- 1. Tables ------------------------------------------------------------------
do $$
declare r record;
begin
  for r in
    select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r' and c.relname like '%alliance%'
  loop
    execute format('alter table public.%I rename to %I', r.relname, replace(r.relname, 'alliance', 'faction'));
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
       and a.attname like '%alliance%'
  loop
    execute format('alter table public.%I rename column %I to %I', r.relname, r.attname, replace(r.attname, 'alliance', 'faction'));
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
     where n.nspname = 'public' and c.conrelid <> 0 and c.conname like '%alliance%'
  loop
    execute format('alter table %s rename constraint %I to %I', r.tbl, r.conname, replace(r.conname, 'alliance', 'faction'));
  end loop;
  for r in
    select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'i' and c.relname like '%alliance%'
  loop
    execute format('alter index public.%I rename to %I', r.relname, replace(r.relname, 'alliance', 'faction'));
  end loop;
  for r in
    select t.tgname, t.tgrelid::regclass::text as tbl
      from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and not t.tgisinternal and t.tgname like '%alliance%'
  loop
    execute format('alter trigger %I on %s rename to %I', r.tgname, r.tbl, replace(r.tgname, 'alliance', 'faction'));
  end loop;
  for r in
    select policyname, tablename from pg_policies
     where schemaname = 'public' and policyname like '%alliance%'
  loop
    execute format('alter policy %I on public.%I rename to %I', r.policyname, r.tablename, replace(r.policyname, 'alliance', 'faction'));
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
       and (p.proname like '%alliance%' or p.prosrc ~* 'alliance'
            or pg_get_function_identity_arguments(p.oid) like '%alliance%')
     order by p.proname
  loop
    -- Libelle montre au joueur : defaire l'elision avant le remplacement.
    v_def := replace(r.def, 'blocage d''''alliance', 'blocage de alliance');
    v_def := replace(replace(replace(v_def, 'alliance', 'faction'), 'Alliance', 'Faction'), 'ALLIANCE', 'FACTION');
    v_new_name := replace(r.proname, 'alliance', 'faction');
    -- Un parametre renomme impose de supprimer puis recreer (CREATE OR REPLACE
    -- le refuse). Un simple changement de nom passe par RENAME, qui garde les
    -- droits et les declencheurs attaches.
    v_recreer := r.args like '%alliance%';

    if v_recreer then
      execute format('drop function %s', r.sig);
    elsif v_new_name <> r.proname then
      execute format('alter function %s rename to %I', r.sig, v_new_name);
    end if;
    execute v_def;

    if v_recreer and r.proacl is not null then
      v_new_sig := format('public.%I(%s)', v_new_name, replace(r.args, 'alliance', 'faction'));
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

-- 5. Cles « alliance » enfermees dans du JSON ----------------------------------
-- Filtres des capacites (pool, appartenance), pouvoir de heros, decks de
-- simulation, et la trace laissee par la forge d'essence et la boutique.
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
       and (c.relname, a.attname) in (
         ('cards', 'capabilities'), ('cards', 'spell_keywords'), ('cards', 'keyword_instances'),
         ('cards', 'convocation_tokens'), ('cards', 'spell_effects'),
         ('token_templates', 'capabilities'), ('heroes', 'power_effect'), ('sim_tests', 'decks'),
         ('essence_transactions', 'metadata'), ('wallet_transactions', 'metadata'),
         ('card_briefs', 'brief'))
  loop
    execute format(
      'update public.%1$I set %2$I = regexp_replace(%2$I::text, ''"alliance"(\s*):'', ''"faction"\1:'', ''g'')::jsonb
        where %2$I::text ~ ''"alliance"\s*:''', r.relname, r.attname);
  end loop;
end $$;

-- 6. Valeurs de configuration de la vitrine -----------------------------------
do $$
begin
  if to_regclass('public.vitrine_cards') is not null then
    alter table public.vitrine_cards drop constraint if exists vitrine_cards_section_check;
    update public.vitrine_cards set section = 'faction' where section = 'alliance';
    alter table public.vitrine_cards add constraint vitrine_cards_section_check
      check (section = any (array['mur'::text, 'faction'::text, 'tirages'::text, 'frise'::text]));
  end if;
  if to_regclass('public.vitrine_textes') is not null then
    update public.vitrine_textes set key = replace(key, 'alliance', 'faction') where key like '%alliance%';
  end if;
end $$;

commit;

-- PostgREST garde le schema en cache : sans ceci l'API repond encore avec les
-- anciens noms de colonnes.
notify pgrst, 'reload schema';

-- Controle : doit renvoyer 0 ligne.
select 'colonne' as quoi, c.relname || '.' || a.attname as nom
  from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped and a.attname like '%alliance%'
union all
select 'table', c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relkind = 'r' and c.relname like '%alliance%'
union all
select 'fonction', p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and (p.proname like '%alliance%' or p.prosrc ~* 'alliance');
