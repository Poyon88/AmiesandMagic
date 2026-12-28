// CHAÎNE SQL des paiements, telle qu'elle est appliquée en production — une
// seule liste, partagée par tous les bancs d'essai PGlite qui touchent aux
// paiements (webhook Stripe, tickets de tournoi, boutique d'alliances).
//
// Pourquoi une liste unique : `apply_checkout_completed` et
// `apply_charge_refunded` sont définies par la migration Stripe, puis
// REDÉFINIES par les tickets, puis `apply_charge_refunded` une troisième fois
// par la boutique. Un banc qui s'arrête en chemin éprouve une version qui ne
// tourne plus nulle part — c'est ce que faisait celui du webhook.
//
// Ordre = ordre d'application (dépendances + date d'ajout au dépôt) :
//   2026-04-09  supabase-economy.sql
//   2026-08-15  supabase-migration-stripe-payments.sql
//   2026-08-16  supabase-migration-tournament-tickets.sql   (09:44)
//   2026-08-16  supabase-migration-faction-shop.sql         (18:20)
//   2026-12-06  supabase-migration-abonnement.sql
//   2026-12-28  supabase-migration-renommage-alliance.sql
//
// Volontairement HORS de la chaîne — ces fichiers retouchent les mêmes objets
// sans en changer le comportement, et ne se chargent pas hors Supabase :
//   - supabase-migration-faction-shop-durcissement.sql : rattrapage déjà
//     intégré à alliance-shop.sql ; REVOKE sur des rôles absents de PGlite.
//   - supabase-migration-or-divise-par-10.sql : données seules (tarifs de la
//     boutique, pas d'enchère) ; réclame `auction_settings`.
//   - supabase-migration-security-advisors-2026-10-b.sql : `SET search_path`
//     sur des fonctions de tout le schéma, dont la plupart n'existent pas ici.
// Toute migration qui REDÉFINIT une fonction de paiement doit être ajoutée ici.

import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { join } from "node:path";

export const PAYMENTS_SQL_CHAIN = [
  "supabase-economy.sql",
  "supabase-migration-stripe-payments.sql",
  "supabase-migration-tournament-tickets.sql",
  "supabase-migration-faction-shop.sql",
  "supabase-migration-abonnement.sql",
  // Renommage faction → alliance (colonnes, tables, fonctions). En dernier :
  // les migrations ci-dessus créent le schéma sous ses anciens noms.
  "supabase-migration-renommage-alliance.sql",
  // Puis clan → faction : dans cet ordre, le second réutilise le mot libéré par le premier.
  "supabase-migration-renommage-faction.sql",
] as const;

// Objets Supabase attendus par les migrations mais définis ailleurs. `profiles`
// est réclamée par la boutique d'alliances (déclencheur d'alliance de départ).
export const PAYMENTS_SQL_PREAMBLE = `
  CREATE SCHEMA IF NOT EXISTS auth;
  CREATE TABLE auth.users (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text);
  CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid
    LANGUAGE sql STABLE AS $$ SELECT NULL::uuid $$;
  CREATE TABLE profiles (
    id uuid PRIMARY KEY,
    starter_faction text,
    all_commons_unlocked boolean NOT NULL DEFAULT false,
    legacy_full_access boolean NOT NULL DEFAULT false
  );

  -- Collection : héros, plateaux, dos et leurs exemplaires. Réclamés par
  -- l'abonnement, qui livre une édition et la reprend au remboursement. Mêmes
  -- colonnes et contraintes qu'en production, sans ce qui ne sert pas ici.
  CREATE TABLE heroes (
    id serial PRIMARY KEY, name text, rarity text NOT NULL DEFAULT 'Commune',
    max_prints integer, is_active boolean NOT NULL DEFAULT true, faction text, clan text
  );
  CREATE TABLE hero_prints (
    id bigserial PRIMARY KEY, hero_id integer NOT NULL REFERENCES heroes(id) ON DELETE CASCADE,
    print_number integer NOT NULL, max_prints integer NOT NULL,
    owner_id uuid REFERENCES auth.users(id) ON DELETE SET NULL, assigned_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (hero_id, print_number)
  );
  CREATE TABLE user_hero_prints (
    id bigserial PRIMARY KEY, user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    hero_id bigint NOT NULL REFERENCES heroes(id) ON DELETE CASCADE,
    acquired_at timestamptz NOT NULL DEFAULT now(), UNIQUE (user_id, hero_id)
  );
  CREATE FUNCTION sync_hero_prints(p_hero_id integer) RETURNS void LANGUAGE sql AS $$ SELECT $$;
  CREATE FUNCTION trg_heroes_sync_prints() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN PERFORM sync_hero_prints(NEW.id); RETURN NEW; END $$;
  CREATE TABLE game_boards (id serial PRIMARY KEY, name text, rarity text NOT NULL DEFAULT 'Commune', faction text);
  CREATE TABLE card_backs (id serial PRIMARY KEY, name text, rarity text NOT NULL DEFAULT 'Commune', faction text);
  CREATE TABLE user_board_prints (
    id bigserial PRIMARY KEY, board_id integer NOT NULL REFERENCES game_boards(id) ON DELETE CASCADE,
    print_number integer NOT NULL, max_prints integer NOT NULL,
    owner_id uuid REFERENCES auth.users(id) ON DELETE SET NULL, is_tradeable boolean DEFAULT true,
    assigned_at timestamptz, created_at timestamptz DEFAULT now(), UNIQUE (board_id, print_number)
  );
  CREATE TABLE user_card_back_prints (
    id bigserial PRIMARY KEY, card_back_id integer NOT NULL REFERENCES card_backs(id) ON DELETE CASCADE,
    print_number integer NOT NULL, max_prints integer NOT NULL,
    owner_id uuid REFERENCES auth.users(id) ON DELETE SET NULL, is_tradeable boolean DEFAULT true,
    assigned_at timestamptz, created_at timestamptz DEFAULT now(), UNIQUE (card_back_id, print_number)
  );
  CREATE TABLE decks (
    id serial PRIMARY KEY, user_id uuid NOT NULL, name text,
    hero_id integer, board_id integer, card_back_id integer
  );
`;

/** Préambule + chaîne complète, dans l'ordre de production. */
export async function loadPaymentsSqlChain(db: PGlite): Promise<void> {
  await db.exec(PAYMENTS_SQL_PREAMBLE);
  for (const file of PAYMENTS_SQL_CHAIN) {
    await db.exec(readFileSync(join(process.cwd(), file), "utf8"));
  }
}
