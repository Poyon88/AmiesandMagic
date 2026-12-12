-- Heroes — coûts additionnels du pouvoir héroïque
--
-- En plus du mana, un pouvoir peut réclamer à chaque activation un ou plusieurs
-- des six coûts additionnels des cartes : PV, défausse, sacrifice, exil, repli,
-- retraite. Rangés dans un seul objet JSON, clés anglophones comme les colonnes
-- des cartes : { "life": 2, "discard": 1, "sacrifice": 0, "exile": 0,
-- "topdeck": 0, "retreat": 0 } — seules les clés > 0 sont écrites.
--
-- Additive : NULL = aucun coût additionnel, la valeur de tous les héros
-- existants. Bornes (entiers 0..10) contrôlées par l'API (/api/heroes).

alter table public.heroes
  add column if not exists power_extra_costs jsonb;

alter table public.heroes
  drop constraint if exists heroes_power_extra_costs_object;
alter table public.heroes
  add constraint heroes_power_extra_costs_object
  check (power_extra_costs is null or jsonb_typeof(power_extra_costs) = 'object');

comment on column public.heroes.power_extra_costs is
  'Coûts additionnels du pouvoir (life, discard, sacrifice, exile, topdeck, retreat) ; NULL = aucun.';
