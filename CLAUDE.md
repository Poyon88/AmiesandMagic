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

Trois niveaux. Le renommage se fait en deux temps ; le temps A (2026-12) est fait, le temps B reste à faire.

| Mot affiché | Exemple | Identifiant dans le code et la base |
|---|---|---|
| **alliance** | Les Royaumes Libres | `alliance` (`cards.alliance`, `ALLIANCES`, `vocab.alliances`, `/alliances`) |
| **faction** | Le Royaume du Nord | encore `clan` (`cards.clan`, `clanProfiles`, `vocab.clans`) — deviendra `faction` au temps B |
| **clan** | à venir : sous-groupe narratif, sans règle | aucun pour l'instant |

1. Tant que le temps B n'est pas fait, l'identifiant `faction` N'EXISTE PAS dans le code ni dans la base : n'en crée pas. Le niveau du milieu s'écrit `clan` dans le code et « faction » à l'écran.
2. N'écris plus « clan » à l'écran tant que le troisième niveau n'existe pas. « Armée » désigne le deck du joueur, jamais une alliance.
3. Les capacités `fierte_du_clan` et `appel_du_clan` s'affichent « Fierté de la faction X » et « Appel de la faction X ». Les anciens libellés restent lus : alias d'entrée de la forge (`keyword-instances.ts`) et texte stocké des cartes (`ANCIENS_LIBELLES_TEXTE` dans `keyword-labels.ts`).
4. Deux factions ont un nom affiché différent de leur id : `CLAN_DISPLAY_FR` dans `constants.ts`. Pour afficher un nom de ce niveau, passe par `getClanName` ou `vocab.clanName`, jamais par la valeur brute.
5. L'historique des parties (`match_state`, `match_setups`, `match_actions`) garde ses anciennes clés en base : toute lecture passe par `lireHistorique` (`src/lib/game/historique-vocabulaire.ts`).
6. Les anciens fichiers `supabase-migration-*.sql` gardent les noms de leur époque (`faction`) ; `supabase-migration-renommage-alliance.sql` les renomme. Un banc d'essai qui rejoue une ancienne migration doit charger celle-ci à la fin.
7. Traductions : `node scripts/translate-messages.mjs --keys=fichier.json` retraduit les seules clés listées ; le trio de mots par langue est dans le glossaire du script.
