// Verrou des formats fermés — on exécute le VRAI SQL de
// `supabase-migration-formats-fermes.sql` dans un Postgres in-process (PGlite),
// comme les bancs des paiements et des enchères.
//
// Ce que le verrou doit tenir, pour un format inactif : ni création ni
// modification de deck, pas de file d'attente, suppression permise, admins et
// maintenance (sans utilisateur connecté) exemptés.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

const JOUEUR = "00000000-0000-0000-0000-000000000001";
const ADMIN = "00000000-0000-0000-0000-000000000002";
const TESTEUR = "00000000-0000-0000-0000-000000000003";
const AUTRE = "00000000-0000-0000-0000-000000000004";

const EXPERT = 1; // ouvert
const CLASSIQUE = 4; // fermé

// Schéma minimal attendu par la migration (défini ailleurs en production).
// `auth.uid()` lit un réglage de session : c'est ainsi qu'on « se connecte ».
const PREAMBULE = `
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT NULLIF(current_setting('test.uid', true), '')::uuid
  $$;
  CREATE TABLE profiles (id uuid PRIMARY KEY, role text NOT NULL DEFAULT 'player');
  CREATE TABLE formats (id integer PRIMARY KEY, code text UNIQUE, is_active boolean NOT NULL DEFAULT true);
  CREATE TABLE cards (id integer PRIMARY KEY, status text NOT NULL DEFAULT 'playable');
  CREATE TABLE decks (
    id serial PRIMARY KEY, user_id uuid NOT NULL REFERENCES profiles(id),
    name text, format_id integer REFERENCES formats(id)
  );
  CREATE TABLE deck_cards (
    id serial PRIMARY KEY, deck_id integer NOT NULL REFERENCES decks(id) ON DELETE CASCADE,
    card_id integer NOT NULL REFERENCES cards(id), quantity integer NOT NULL DEFAULT 1
  );
  CREATE TABLE matches (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), player1_id uuid, player2_id uuid,
    player1_deck_id integer, player2_deck_id integer, status text,
    created_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE TABLE matchmaking_queue (
    id serial PRIMARY KEY, user_id uuid UNIQUE NOT NULL, deck_id integer REFERENCES decks(id) ON DELETE CASCADE,
    format_id integer REFERENCES formats(id),
    joined_at timestamptz NOT NULL DEFAULT now(), last_seen_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE FUNCTION user_is_admin_or_tester(p_user_id uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT EXISTS (SELECT 1 FROM profiles WHERE id = p_user_id AND role IN ('admin', 'testeur'))
  $$;
  CREATE FUNCTION deck_has_card_status(p_deck_id integer, p_statuses text[]) RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
      SELECT 1 FROM deck_cards dc JOIN cards c ON c.id = dc.card_id
      WHERE dc.deck_id = p_deck_id AND c.status = ANY (p_statuses)
    )
  $$;
`;

let db: PGlite;

/** Exécute `sql` en tant que `uid` (null = maintenance, sans utilisateur). */
async function en<T = Record<string, unknown>>(uid: string | null, sql: string): Promise<T[]> {
  await db.exec(`SELECT set_config('test.uid', '${uid ?? ""}', false)`);
  return (await db.query<T>(sql)).rows;
}

/** Deck posé SANS passer par le verrou (maintenance), pour préparer un cas. */
async function deckExistant(userId: string, formatId: number): Promise<number> {
  const [row] = await en<{ id: number }>(
    null,
    `INSERT INTO decks (user_id, name, format_id) VALUES ('${userId}', 'deck', ${formatId}) RETURNING id`,
  );
  await en(null, `INSERT INTO deck_cards (deck_id, card_id) VALUES (${row.id}, 1)`);
  return row.id;
}

const file = (uid: string, deckId: number, formatId: number | null) =>
  en(uid, `SELECT find_match_or_enqueue('${uid}', ${deckId}, ${formatId ?? "NULL"}) AS m`);

beforeEach(async () => {
  db = new PGlite();
  await db.exec(PREAMBULE);
  await db.exec(readFileSync(join(process.cwd(), "supabase-migration-formats-fermes.sql"), "utf8"));
  await db.exec(`
    INSERT INTO profiles (id, role) VALUES
      ('${JOUEUR}', 'player'), ('${ADMIN}', 'admin'), ('${TESTEUR}', 'testeur'), ('${AUTRE}', 'player');
    INSERT INTO formats (id, code, is_active) VALUES
      (${EXPERT}, 'expert-standard', true), (${CLASSIQUE}, 'classique-standard', false);
    INSERT INTO cards (id) VALUES (1), (2);
  `);
});

describe("decks d'un format fermé", () => {
  it("un joueur ne peut pas en CRÉER", async () => {
    await expect(
      en(JOUEUR, `INSERT INTO decks (user_id, name, format_id) VALUES ('${JOUEUR}', 'x', ${CLASSIQUE})`),
    ).rejects.toThrow(/format is closed/);
  });

  it("un joueur crée librement dans un format ouvert", async () => {
    await en(JOUEUR, `INSERT INTO decks (user_id, name, format_id) VALUES ('${JOUEUR}', 'x', ${EXPERT})`);
    const [{ n }] = await en<{ n: number }>(null, `SELECT count(*)::int AS n FROM decks`);
    expect(n).toBe(1);
  });

  it("un deck figé ne se modifie pas, même pour le renommer", async () => {
    const id = await deckExistant(JOUEUR, CLASSIQUE);
    await expect(en(JOUEUR, `UPDATE decks SET name = 'y' WHERE id = ${id}`)).rejects.toThrow(/format is closed/);
  });

  it("un deck figé ne SORT pas de son format", async () => {
    const id = await deckExistant(JOUEUR, CLASSIQUE);
    await expect(
      en(JOUEUR, `UPDATE decks SET format_id = ${EXPERT} WHERE id = ${id}`),
    ).rejects.toThrow(/format is closed/);
  });

  it("un deck ouvert n'ENTRE pas dans un format fermé", async () => {
    const id = await deckExistant(JOUEUR, EXPERT);
    await expect(
      en(JOUEUR, `UPDATE decks SET format_id = ${CLASSIQUE} WHERE id = ${id}`),
    ).rejects.toThrow(/format is closed/);
  });

  it("on n'ajoute ni ne change de carte dans un deck figé", async () => {
    const id = await deckExistant(JOUEUR, CLASSIQUE);
    await expect(
      en(JOUEUR, `INSERT INTO deck_cards (deck_id, card_id) VALUES (${id}, 2)`),
    ).rejects.toThrow(/format is closed/);
    await expect(
      en(JOUEUR, `UPDATE deck_cards SET quantity = 2 WHERE deck_id = ${id}`),
    ).rejects.toThrow(/format is closed/);
  });

  it("un deck figé se SUPPRIME, cartes comprises", async () => {
    const id = await deckExistant(JOUEUR, CLASSIQUE);
    await en(JOUEUR, `DELETE FROM decks WHERE id = ${id}`);
    const [{ n }] = await en<{ n: number }>(null, `SELECT count(*)::int AS n FROM deck_cards`);
    expect(n).toBe(0);
  });

  it("un testeur est logé à la même enseigne qu'un joueur", async () => {
    await expect(
      en(TESTEUR, `INSERT INTO decks (user_id, name, format_id) VALUES ('${TESTEUR}', 'x', ${CLASSIQUE})`),
    ).rejects.toThrow(/format is closed/);
  });

  it("un admin crée et modifie malgré la fermeture", async () => {
    const [{ id }] = await en<{ id: number }>(
      ADMIN,
      `INSERT INTO decks (user_id, name, format_id) VALUES ('${ADMIN}', 'x', ${CLASSIQUE}) RETURNING id`,
    );
    await en(ADMIN, `INSERT INTO deck_cards (deck_id, card_id) VALUES (${id}, 1)`);
    await en(ADMIN, `UPDATE decks SET name = 'y' WHERE id = ${id}`);
  });

  it("la maintenance (sans utilisateur connecté) n'est pas concernée", async () => {
    const id = await deckExistant(JOUEUR, CLASSIQUE);
    await en(null, `UPDATE deck_cards SET quantity = 3 WHERE deck_id = ${id}`);
  });

  it("format ROUVERT : tout repasse pour le joueur", async () => {
    const id = await deckExistant(JOUEUR, CLASSIQUE);
    await en(null, `UPDATE formats SET is_active = true WHERE id = ${CLASSIQUE}`);
    await en(JOUEUR, `UPDATE decks SET name = 'y' WHERE id = ${id}`);
    await en(JOUEUR, `INSERT INTO deck_cards (deck_id, card_id) VALUES (${id}, 2)`);
  });
});

describe("file d'attente", () => {
  it("refuse un format fermé", async () => {
    const id = await deckExistant(JOUEUR, CLASSIQUE);
    await expect(file(JOUEUR, id, CLASSIQUE)).rejects.toThrow(/format is closed/);
  });

  it("refuse un deck d'un AUTRE format que celui demandé", async () => {
    // La parade évidente : présenter un deck classique dans la file expert.
    const id = await deckExistant(JOUEUR, CLASSIQUE);
    await expect(file(JOUEUR, id, EXPERT)).rejects.toThrow(/deck does not match the format/);
  });

  it("refuse le deck de quelqu'un d'autre et l'absence de format", async () => {
    const id = await deckExistant(AUTRE, EXPERT);
    await expect(file(JOUEUR, id, EXPERT)).rejects.toThrow(/deck does not match the format/);
    const mien = await deckExistant(JOUEUR, EXPERT);
    await expect(file(JOUEUR, mien, null)).rejects.toThrow(/deck does not match the format/);
  });

  it("apparie deux joueurs dans un format ouvert", async () => {
    const a = await deckExistant(JOUEUR, EXPERT);
    const b = await deckExistant(AUTRE, EXPERT);
    expect((await file(JOUEUR, a, EXPERT))[0].m).toBeNull();
    expect((await file(AUTRE, b, EXPERT))[0].m).toEqual(expect.any(String));
  });

  it("un admin entre en file dans un format fermé", async () => {
    const id = await deckExistant(ADMIN, CLASSIQUE);
    expect((await file(ADMIN, id, CLASSIQUE))[0].m).toBeNull();
  });

  it("fermer un format ne coupe pas le retour dans une partie en cours", async () => {
    const id = await deckExistant(JOUEUR, CLASSIQUE);
    const [{ id: matchId }] = await en<{ id: string }>(
      null,
      `INSERT INTO matches (player1_id, player2_id, status) VALUES ('${JOUEUR}', '${AUTRE}', 'active') RETURNING id`,
    );
    expect((await file(JOUEUR, id, CLASSIQUE))[0].m).toBe(matchId);
  });
});
