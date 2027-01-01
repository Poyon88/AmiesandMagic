-- UNE FACTION, ET ELLE SEULE — rattachements (PROPOSITION, à valider par Fab)
--
-- Donne une faction aux 6 héros, 29 dos et 35 plateaux qui n'avaient qu'une
-- alliance. Déduite du nom, de la race et des decks qui les utilisent. Les
-- lignes marquées « ? » sont des suppositions à confirmer.
-- À appliquer AVANT supabase-migration-faction-seule.sql.

-- ── Héros ──
update heroes set faction = 'La Combe Verte'            where id = 37; -- Sylvaran (Hommes-Arbres)
update heroes set faction = 'Les Enfants de la Lune'    where id = 41; -- ? Karvok (Hommes-Ours)
update heroes set faction = 'Les Enfants de la Lune'    where id = 46; -- Ragnar Hurle-Lune (Hommes-Loups)
update heroes set faction = 'Les Cohortes Sanglantes'   where id = 28; -- Gorash le Stratège (Orcs)
update heroes set faction = 'La Cour Écarlate'          where id = 31; -- Maldrak (Vampires)
update heroes set is_active = false                     where id = 19; -- ? Test Portrait 2 : désactivé

-- ── Dos de carte ──
update card_backs set faction = 'La Colère des Flammes'   where id = 14;            -- Elem feu 1 (inactif)
update card_backs set faction = 'Le Socle du Monde'       where id = 15;            -- Elem Terre 1 (inactif)
update card_backs set faction = 'La Vague Sans Fin'       where id = 26;            -- Élémentaires eau
update card_backs set faction = 'Les Sylvains'            where id in (31, 5);      -- Elfes Sylvains ; ? Elfes 1 (inactif)
update card_backs set faction = 'Les Elfes de Lumière'    where id in (12, 16, 20, 30); -- Hauts Elfes
update card_backs set faction = 'La Combe Verte', alliance = 'Elfes' where id in (9, 17, 25); -- Hobbits (le 9 portait l'ancienne alliance « Hobbits »)
update card_backs set faction = 'Les Enfants de la Lune'  where id = 19;            -- WereWolf
update card_backs set faction = 'Les Seigneurs Fauves'    where id = 36;            -- Tigres du Bengal
update card_backs set faction = 'Les Seigneurs Fauves', alliance = 'Hommes-Bêtes' where id = 37; -- Dos Tigre 2 (n'avait aucune alliance)
update card_backs set faction = 'L''Ordre de l''Aube'     where id in (7, 13, 24);  -- Templiers
update card_backs set faction = 'La Sublime Porte'        where id = 8;             -- ? Orientaux 1 (Humains, inactif)
update card_backs set faction = 'La Forêt Maudite'        where id in (11, 29);     -- Elfes Noirs / Dark Elf
update card_backs set faction = 'Les Princes des Abîmes'  where id = 22;            -- Demon
update card_backs set faction = 'Les Cohortes Sanglantes' where id = 27;            -- Orcs
update card_backs set faction = 'Les Rangs Silencieux'    where id = 28;            -- ? Undead
update card_backs set faction = 'La Cour Écarlate'        where id = 21;            -- Vampires
update card_backs set faction = 'La Forge Ardente'        where id in (6, 23);      -- Nains
update card_backs set faction = 'Les Seigneurs des Dunes' where id in (32, 33);     -- ? Orientaux, Orientaux 2

-- ── Plateaux ──
update game_boards set faction = 'Le Socle du Monde'        where id = 31;          -- Caverne cristalline
update game_boards set faction = 'Le Souffle des Cimes'     where id in (30, 37);   -- Cité céleste, Élémentaires des Airs
update game_boards set faction = 'Les Elfes de Lumière'     where id = 77;          -- ? Elvish Forest Up
update game_boards set faction = 'La Combe Verte'           where id = 26;          -- Forêt des Ents
update game_boards set faction = 'La Forêt d''Émeraude'     where id = 21;          -- Forêt enchantée
update game_boards set faction = 'Les Sylvains'             where id = 71;          -- Forêt Sylvains
update game_boards set faction = 'La Dynastie du Lotus'     where id = 51;          -- Chine Antique
update game_boards set faction = 'Les Seigneurs Fauves'     where id = 36;          -- Palais Félin
update game_boards set faction = 'La Harde Sauvage'         where id in (45, 47);   -- Terres des Hardes ; ? Plaine Vide
update game_boards set faction = 'Les Guerrières du Vent'   where id = 67;          -- Guerrières du vent
update game_boards set faction = 'L''Ordre de l''Aube'      where id in (75, 76);   -- Ordre de l'Aube Base / Plaine
update game_boards set faction = 'Le Royaume du Nord'       where id in (65, 4);    -- Royaume du Nord Base ; ? Plains
update game_boards set faction = 'La Sublime Porte'         where id = 66;          -- Sublime porte Défaut
update game_boards set faction = 'La Garde Damnée'          where id in (2, 23);    -- ? Base amélioré (inactif) ; ? Champ de bataille 1
update game_boards set faction = 'Les Princes des Abîmes'   where id = 40;          -- Le Royaume de Cendres (Démons)
update game_boards set faction = 'Les Cohortes Sanglantes'  where id = 61;          -- Orcs 2
update game_boards set faction = 'Le Cénacle Nécromant'     where id = 69;          -- Cénacle Base
update game_boards set faction = 'La Cour Écarlate'         where id in (68, 28);   -- Vampire Base ; ? Cimetière hanté
update game_boards set faction = 'Les Rangs Silencieux'     where id = 72;          -- Rangs silencieux
update game_boards set faction = 'Le Voile Hurlant'         where id = 70;          -- Voile Hurlant Base
update game_boards set faction = 'Les Premiers Géants'      where id = 59;          -- Géants
update game_boards set faction = 'Les Mille Tunnels'        where id = 53;          -- Kobolds
update game_boards set faction = 'La Forge Ardente'         where id in (29, 50);   -- Montagne naine (×2)
update game_boards set faction = 'Les Seigneurs des Dunes'  where id = 3;           -- Desert
update game_boards set faction = 'Le Royaume des Masques'   where id = 54;          -- Masques
update game_boards set faction = 'Les Enfants du Soleil'    where id = 22;          -- ? Ruines Arides
update game_boards set faction = 'Les Fils du Volcan'       where id = 55;          -- Volcan

-- ── Décor neutre de secours ──
-- Le plateau « Base » (id 1, sans alliance ni faction) est réactivé comme
-- plateau neutre. Il n'existe pas encore de dos neutre : à créer dans
-- l'administration (alliance « Aucune (neutre) »).
update game_boards set is_active = true where id = 1;

-- ── Plateaux portant un ANCIEN nom de faction ──
-- Découverts à l'application : neuf plateaux gardaient le nom d'avant la
-- refonte des factions, qui ne correspond plus à aucune faction — ils
-- n'étaient donc proposés à aucun deck. Renommés vers la faction actuelle.
-- Le plateau 33 « Jungle oubliée » (ancienne faction « Amazones ») n'a pas
-- d'équivalent évident : laissé tel quel, à rattacher dans l'administration.
update game_boards set faction = 'L''Ordre de l''Aube'     where id in (27, 46); -- ex-« Templiers »
update game_boards set faction = 'Le Royaume du Nord'      where id = 32;        -- ex-« Nordiques » (Banquise)
update game_boards set faction = 'Les Enfants du Soleil'   where id = 34;        -- ex-« Incas » (Ruines Incas)
update game_boards set faction = 'Les Enfants de la Lune'  where id = 35;        -- ex-« Forêt » (Forêt maudite, Hommes-Loups)
update game_boards set faction = 'La Forêt Enchantée'      where id = 38;        -- ex-« Mignons » (Plateau Cutes, Mimis)
update game_boards set faction = 'Les Seigneurs des Dunes' where id = 39;        -- ex-« Touaregs » (Taverne)
update game_boards set faction = 'Les Sylvains'            where id = 41;        -- ex-« Sylvains »
update game_boards set faction = 'Les Lames de l''Ombre'   where id = 44;        -- ex-« Orientaux » (Sanctuaire du Dragon Noir)
