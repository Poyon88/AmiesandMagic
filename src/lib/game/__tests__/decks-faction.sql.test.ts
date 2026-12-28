// NB : ce banc rejoue la migration d'ÉPOQUE, seule, sur son schéma d'époque (colonnes
// `clan`). Les noms actuels (`faction`) viennent de supabase-migration-renommage-faction.sql,
// éprouvée par la chaîne des paiements et par la forge d'essence.
// Verrou des plateaux et dos de clan — on exécute le VRAI SQL de
// `supabase-migration-decks-clan.sql` dans un Postgres in-process (PGlite).
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

const PREAMBULE = `
  CREATE TABLE heroes (id integer PRIMARY KEY, clan text);
  CREATE TABLE game_boards (id integer PRIMARY KEY, clan text);
  CREATE TABLE card_backs (id integer PRIMARY KEY, clan text);
  CREATE TABLE decks (
    id serial PRIMARY KEY, name text,
    hero_id integer REFERENCES heroes(id),
    board_id integer REFERENCES game_boards(id),
    card_back_id integer REFERENCES card_backs(id)
  );
`;

// Héros : 1 = clan A, 2 = clan B, 3 = sans clan.
// Plateaux et dos : 10 = clan A, 11 = clan B, 12 = sans clan.
const DONNEES = `
  INSERT INTO heroes VALUES (1, 'A'), (2, 'B'), (3, NULL);
  INSERT INTO game_boards VALUES (10, 'A'), (11, 'B'), (12, NULL);
  INSERT INTO card_backs VALUES (10, 'A'), (11, 'B'), (12, NULL);
`;

let db: PGlite;
const sql = (q: string) => db.query<{ id: number }>(q).then((r) => r.rows);
const creer = (hero: number | null, board: number | null, dos: number | null) =>
  sql(`INSERT INTO decks (hero_id, board_id, card_back_id) VALUES (${hero}, ${board}, ${dos}) RETURNING id`)
    .then((r) => r[0].id);

beforeEach(async () => {
  db = new PGlite();
  await db.exec(PREAMBULE);
  await db.exec(DONNEES);
});

/** Deck posé AVANT la règle : le déclencheur n'existe pas encore. */
async function deckAncien(hero: number, board: number, dos: number) {
  const id = await creer(hero, board, dos);
  await db.exec(readFileSync(join(process.cwd(), "supabase-migration-decks-clan.sql"), "utf8"));
  return id;
}
const verrou = () => db.exec(readFileSync(join(process.cwd(), "supabase-migration-decks-clan.sql"), "utf8"));

describe("création d'un deck", () => {
  beforeEach(verrou);

  it("accepte plateau et dos de la faction du héros, ou sans faction", async () => {
    await expect(creer(1, 10, 10)).resolves.toEqual(expect.any(Number));
    await expect(creer(1, 12, 12)).resolves.toEqual(expect.any(Number));
    await expect(creer(1, null, null)).resolves.toEqual(expect.any(Number));
  });

  it("refuse un plateau d'une autre faction", async () => {
    await expect(creer(1, 11, 12)).rejects.toThrow(/board is reserved to another clan/);
  });

  it("refuse un dos d'une autre faction", async () => {
    await expect(creer(1, 12, 11)).rejects.toThrow(/card back is reserved to another clan/);
  });

  it("héros sans faction, ou pas de héros : la base laisse passer (faction des cartes, côté interface)", async () => {
    await expect(creer(3, 11, 11)).resolves.toEqual(expect.any(Number));
    await expect(creer(null, 11, 11)).resolves.toEqual(expect.any(Number));
  });
});

describe("modification d'un deck", () => {
  it("refuse de passer à un plateau ou un dos d'une autre faction", async () => {
    await verrou();
    const id = await creer(1, 10, 10);
    await expect(sql(`UPDATE decks SET board_id = 11 WHERE id = ${id}`)).rejects.toThrow(/board is reserved/);
    await expect(sql(`UPDATE decks SET card_back_id = 11 WHERE id = ${id}`)).rejects.toThrow(/card back is reserved/);
  });

  it("changer de héros pour une autre faction exige de changer plateau et dos", async () => {
    await verrou();
    const id = await creer(1, 10, 10);
    await expect(sql(`UPDATE decks SET hero_id = 2 WHERE id = ${id}`)).rejects.toThrow(/board is reserved/);
    await sql(`UPDATE decks SET hero_id = 2, board_id = NULL, card_back_id = 11 WHERE id = ${id}`);
  });

  it("donner un héros de faction à un deck qui n'en avait pas contrôle l'existant", async () => {
    await verrou();
    const id = await creer(null, 11, 12);
    await expect(sql(`UPDATE decks SET hero_id = 1 WHERE id = ${id}`)).rejects.toThrow(/board is reserved/);
  });

  it("un deck d'AVANT la règle garde son plateau et son dos tant qu'on n'y touche pas", async () => {
    const id = await deckAncien(1, 11, 11);
    await sql(`UPDATE decks SET name = 'renommé' WHERE id = ${id}`);
    // Changer le dos seul : le plateau, inchangé, n'est pas recontrôlé.
    await sql(`UPDATE decks SET card_back_id = 10 WHERE id = ${id}`);
    await expect(sql(`UPDATE decks SET board_id = 11, card_back_id = 11 WHERE id = ${id}`))
      .rejects.toThrow(/card back is reserved/);
  });

  it("retirer héros, plateau ou dos passe toujours (reprise d'une édition)", async () => {
    await verrou();
    const id = await creer(1, 10, 10);
    await sql(`UPDATE decks SET hero_id = NULL, board_id = NULL, card_back_id = NULL WHERE id = ${id}`);
  });
});
