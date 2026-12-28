-- La race « Wargs » devient « Vargs » (2026-12-28, decision de Fab).
--
-- Colonnes de race (race, race2, entraide_race) de toutes les tables, et les
-- references de race dans le JSON des capacites et des briefs. Les NOMS de
-- cartes ou de jetons et les textes qui disent « Warg » ne sont pas touches.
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
     where n.nspname = 'public' and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped
       and a.attname in ('race', 'race2', 'entraide_race')
       and c.relname not in ('match_state', 'match_setups', 'match_actions', 'match_mulligans')
  loop
    execute format('update public.%1$I set %2$I = ''Vargs'' where %2$I = ''Wargs''', r.relname, r.attname);
  end loop;

  -- JSON : le nom exact entre guillemets (valeur, element de liste ou cle d'une
  -- table par race) ; une phrase qui cite la race n'est pas touchee.
  for r in
    select c.relname, a.attname
      from pg_attribute a
      join pg_class c on c.oid = a.attrelid
      join pg_namespace n on n.oid = c.relnamespace
      join pg_type t on t.oid = a.atttypid
     where n.nspname = 'public' and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped
       and t.typname = 'jsonb'
       and (c.relname, a.attname) in (
         ('cards', 'capabilities'), ('cards', 'keyword_instances'), ('cards', 'spell_keywords'),
         ('cards', 'spell_effects'), ('token_templates', 'capabilities'), ('heroes', 'power_effect'),
         ('card_briefs', 'brief'))
  loop
    execute format(
      'update public.%1$I set %2$I = replace(%2$I::text, ''"Wargs"'', ''"Vargs"'')::jsonb
        where %2$I::text like ''%%"Wargs"%%''', r.relname, r.attname);
  end loop;
end $$;

commit;

-- Controle : doit renvoyer 0.
select count(*) as cartes_ancienne_race from public.cards where race = 'Wargs';
