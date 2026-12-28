-- La race « Guerriers du Chaos » disparait : ses cartes, heros et jetons
-- deviennent « Humains » (2026-12-28, decision de Fab). L'alliance d'id
-- `Elfes Noirs` s'affiche desormais « Les Legions Dechues » : c'est un nom
-- d'affichage, porte par le code, rien a changer en base pour lui.
--
-- Colonnes de race (race, race2, entraide_race) de toutes les tables, et les
-- references de race dans le JSON des capacites et des briefs. Les NOMS de
-- jetons ou de cartes qui disent « Guerrier du Chaos » ne sont pas touches.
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
    execute format('update public.%1$I set %2$I = ''Humains'' where %2$I = ''Guerriers du Chaos''', r.relname, r.attname);
  end loop;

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
      'update public.%1$I set %2$I = replace(%2$I::text, ''"Guerriers du Chaos"'', ''"Humains"'')::jsonb
        where %2$I::text like ''%%"Guerriers du Chaos"%%''', r.relname, r.attname);
  end loop;
end $$;

commit;

-- Controle : doit renvoyer 0.
select count(*) as cartes_ancienne_race from public.cards where race = 'Guerriers du Chaos';
