# Armies of Legends — Project Guidelines

## Debugging

When debugging issues, check the simplest root causes first (missing env vars, wrong API keys, missing fields in API calls) before exploring complex hypotheses. Avoid spending multiple rounds on prompt-engineering or architectural changes when the bug might be a missing parameter.

## Database (Supabase)

This project uses Supabase with RLS policies. When writing queries:
1. Use service role key for admin operations
2. Check FK join syntax carefully — `profiles` is NOT FK-linked to `auctions` or `auction_bids`, use separate lookups instead of join syntax like `profiles!fk_name`
3. Verify column names exist before querying
4. Always handle RLS permission errors explicitly
5. All mutations go through `service_role` API routes, bypassing RLS

## Browser Compatibility

This project targets Chrome as the primary browser, but must also fonctionner sur Safari. When making CSS/visual changes:
1. Avoid complex stacking contexts — keep related z-index elements in the same context
2. Test transparency/backdrop-filter assumptions
3. `position: fixed` can solve stacking issues Safari handles differently
4. `overflow: hidden` can clip hover zoom effects — be careful with scaled elements

## Quality Checks

After implementing features, verify the happy path works before committing. For card game features: test that new players see correct cards, that keywords/effects resolve properly, and that UI state syncs with game engine state.

## Livret de règles

`src/lib/regles/` est la référence des règles du jeu : l'agent qui répond aux joueurs s'appuie dessus, et sur rien d'autre. Sa version lisible est `docs/livret-de-regles.md` (générée).

1. Avant de modifier une règle ou une capacité, lis le chapitre concerné du livret : il dit ce que le joueur est censé observer.
2. Tout changement qu'un joueur peut constater en partie (nouvelle capacité, cas particulier, arbitrage, exception, valeur d'équilibrage non tirée d'une constante) se reporte dans le livret DANS LE MÊME COMMIT : règle générale → `chapitres/`, cas particulier d'une capacité → une entrée dans `precisions.ts`.
3. N'y écris que ce que le code fait réellement, vérifié dans le moteur ou par un test — pas l'intention. Vocabulaire de l'écran : « unité », « action », noms affichés des capacités ; aucun détail d'implémentation.
4. Puis `npm run livret` : le test `src/lib/regles/livret.test.ts` échoue tant que le document n'est pas régénéré.

## Vocabulaire : alliance, faction, clan

Trois niveaux. Les mots de l'écran et les identifiants du code coïncident depuis 2026-12.

| Niveau | Exemple | Identifiant dans le code et la base |
|---|---|---|
| **alliance** | Les Royaumes Libres | `alliance` (`cards.alliance`, `ALLIANCES`, `vocab.alliances`, `/alliances`) |
| **faction** | Le Royaume du Nord | `faction` (`cards.faction`, `factionProfiles`, `vocab.factions`) |
| **clan** | Tianheng (dans La Dynastie du Lotus) | `cards.clan`, `heroes.clan`, registre `src/lib/card-engine/clans.ts` — narratif, AUCUNE règle ne le lit |

1. Le clan est le troisième niveau : dix clans par faction (`docs/CLANS-PAR-FACTION.md`), qui servent au nom des cartes et à l'univers. N'y accroche aucune règle de jeu, aucun filtre de capacité, aucune contrainte de deck sans décision explicite. « Armée » désigne le deck du joueur, jamais une alliance.
2. Historique du mot : jusqu'en 2026-12, `faction` désignait le niveau du HAUT et `clan` celui du milieu. Un vieux commentaire, un ancien fichier SQL ou un titre de test peut encore le dire ainsi.
3. Les capacités `fierte_de_la_faction` et `appel_de_la_faction` s'affichent « Fierté de la faction X » et « Appel de la faction X ». Les anciens libellés « … du clan » restent lus : alias d'entrée de la forge (`keyword-instances.ts`) et texte stocké des cartes (`ANCIENS_LIBELLES_TEXTE` dans `keyword-labels.ts`).
4. Pour afficher un nom de faction, passe par `getFactionName` ou `vocab.factionName`, jamais par la valeur brute : `FACTION_DISPLAY_FR` (`constants.ts`, vide aujourd'hui) permet de rebaptiser une faction à l'écran sans migration. Les deux factions jadis nommées « Clan des… » s'appellent « Les Mille Tunnels » et « Les Premiers Géants », en base comme à l'écran (`supabase-migration-factions-mille-tunnels.sql`).
5. L'historique des parties (`match_state`, `match_setups`, `match_actions`) garde ses anciennes clés en base : toute lecture passe par `lireHistorique` (`src/lib/game/historique-vocabulaire.ts`), à qui l'on donne le document ENTIER.
6. Les anciens fichiers `supabase-migration-*.sql` gardent les noms de leur époque ; `supabase-migration-renommage-alliance.sql` puis `supabase-migration-renommage-faction.sql` les renomment, dans cet ordre. Un banc d'essai qui rejoue une ancienne migration charge ces deux-là à la fin.
7. Le clan est officiel depuis 2026-12-28 : seuls les unités et les héros en portent un (jamais une action, un objet ou un jeton), et il doit appartenir à leur faction (`validateClan`, contrôlé par les routes d'enregistrement). Il s'affiche sur la carte détaillée (ligne « Alliance · Faction · Clan »), se filtre dans la collection et le constructeur de deck, et structure la page d'alliance. Nom à l'écran : `vocab.clanName` (jamais traduit, transcrit hors alphabet latin) ; présentation : `vocab.clanPresentation` (`vocab.clans.<nom>`, générée depuis `clans.generated.json`).
8. Traductions : `node scripts/translate-messages.mjs --keys=fichier.json` retraduit les seules clés listées ; le trio de mots par langue est dans le glossaire du script.

## Noms de cartes

Méthode validée le 2026-12-28 (pilote : `docs/pilote-noms-dynastie-du-lotus.md`), appliquée faction par faction avec l'accord de Fab sur chaque tableau avant/après.

1. Commune : « rôle + clan » en apposition (« Stratège Tianheng »), trois mots au plus. Le clan remplace le complément inventé.
2. Créature (dragon, phénix…) : un qualificatif simple plutôt que le clan (« Dragon de Pluie »).
3. Un nom déjà simple et concret se garde (« Moine Errant »).
4. Action : nommée par le geste ; le clan seulement sur une action signature.
5. Les noms propres sont réservés aux cartes Uniques.
6. Un nom de clan ne se traduit pas ; hors alphabet latin (ja, zh, zh-TW, ko, ar) il suit la transcription fixée dans `docs/CLANS-TRANSCRIPTIONS.md`.
