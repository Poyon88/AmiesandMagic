-- Vocabulaire d'affichage : faction -> alliance, clan -> faction (2026-12-28).
--
-- TEXTE SEUL : quatre descriptions de pouvoir de heros. Aucune colonne, aucun
-- identifiant, aucune regle ne change. A appliquer AU MOMENT du deploiement du
-- code (pas avant : la production afficherait deux vocabulaires a la fois).
-- Puis : node scripts/generate-hero-translations.mjs  (traductions des heros).
--
-- Idempotent : chaque ligne n'agit que si l'ancien mot est encore present.
-- ASCII uniquement (l'editeur SQL corrompt les accents au collage).

begin;

-- 35 : "Les unites de meme faction ont +1/+1"
update heroes
   set power_description = replace(power_description, 'de m' || chr(234) || 'me faction', 'de m' || chr(234) || 'me alliance')
 where id = 35 and power_description like '%me faction%';

-- 46 : "Les unites de la faction "La Meute" en jeu ont +1/+1"
update heroes
   set power_description = replace(power_description, 'de la faction "La Meute"', 'de l''alliance "La Meute"')
 where id = 46 and power_description like '%de la faction "La Meute"%';

-- 50 : "... issues des factions du meme alignement ..."
update heroes
   set power_description = replace(power_description, 'issues des factions du', 'issues des alliances du')
 where id = 50 and power_description like '%issues des factions du%';

-- 61 : "Revele 3 cartes de la faction Les Royaumes Libres du clan Les Guerrieres du Vent ..."
-- (l'ordre compte : "faction" d'abord, "clan" ensuite)
update heroes
   set power_description = replace(
         replace(power_description, 'de la faction Les Royaumes Libres', 'de l''alliance Les Royaumes Libres'),
         'du clan Les Guerri', 'de la faction Les Guerri')
 where id = 61 and power_description like '%du clan Les Guerri%';

commit;

-- Controle : doit renvoyer 0 ligne.
select id, power_description
  from heroes
 where id in (35, 46, 50, 61)
   and (power_description ~* '\mclans?\M'
        or (id <> 61 and power_description ~* '\mfactions?\M'));
