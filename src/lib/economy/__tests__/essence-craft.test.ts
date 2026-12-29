// FORGE D'ESSENCE — 2000 essence = une carte limitée LIBRE tirée au hasard.
//
// Le vrai PL/pgSQL de production sous PGlite. Ce qui compte :
//   1. ATOMICITÉ : jamais de débit sans attribution, ni l'inverse ; un refus ne
//      débite rien.
//   2. CASCADE sans branche vide : alliance et faction sont tirés parmi ceux qui ont
//      encore un exemplaire libre dans la rareté tirée.
//   3. REPLI : rareté épuisée → on descend d'un cran.
//   4. Le pool exclut les cartes non jouables et les sets spéciaux.
import { beforeEach, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const sql = (f: string) => readFileSync(join(ROOT, f), "utf8");

// Schéma minimal des tables de catalogue que la forge lit (colonnes réelles).
const PREAMBLE = `
  CREATE SCHEMA IF NOT EXISTS auth;
  CREATE TABLE auth.users (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text);
  CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULL::uuid $$;
  CREATE TABLE sets (id serial PRIMARY KEY, name text NOT NULL DEFAULT 's', code text NOT NULL DEFAULT 's',
                     type text NOT NULL DEFAULT 'base');
  CREATE TABLE cards (id serial PRIMARY KEY, name text NOT NULL, rarity text, faction text, clan text,
                      status text NOT NULL DEFAULT 'playable', set_id int REFERENCES sets(id));
  CREATE TABLE card_prints (id bigserial PRIMARY KEY, card_id int NOT NULL REFERENCES cards(id),
                            print_number int NOT NULL, max_prints int NOT NULL, owner_id uuid,
                            is_tradeable boolean NOT NULL DEFAULT true, assigned_at timestamptz);
  CREATE TABLE heroes (id serial PRIMARY KEY, name text NOT NULL, rarity text NOT NULL DEFAULT 'Commune',
                       max_prints int, faction text, clan text, is_active boolean NOT NULL DEFAULT true);
  CREATE TABLE user_hero_prints (id bigserial PRIMARY KEY, user_id uuid NOT NULL, hero_id bigint NOT NULL,
                                 acquired_at timestamptz NOT NULL DEFAULT now(), UNIQUE (user_id, hero_id));
`;

type Craft = Record<string, unknown>;

let db: PGlite;

async function un<T>(q: string, p: unknown[] = []): Promise<T> {
  return (await db.query<T>(q, p)).rows[0];
}

async function joueur(essence = 0): Promise<string> {
  const { id } = await un<{ id: string }>("INSERT INTO auth.users DEFAULT VALUES RETURNING id");
  await db.query("INSERT INTO wallets (user_id, balance, essence) VALUES ($1, 0, $2)", [id, essence]);
  return id;
}

/** Joueur qui a choisi `alliance` à l'inscription. */
async function joueurDe(alliance: string, essence = 0): Promise<string> {
  const u = await joueur(essence);
  await db.query("INSERT INTO profiles (id, starter_alliance) VALUES ($1, $2)", [u, alliance]);
  return u;
}

async function essence(u: string): Promise<number> {
  return (await un<{ e: number }>("SELECT essence AS e FROM wallets WHERE user_id = $1", [u])).e;
}

/** Carte limitée avec `n` exemplaires libres. */
async function carte(rarity: string, alliance: string, faction: string | null, n = 1,
                     opts: { status?: string; setType?: string } = {}): Promise<number> {
  let setId: number | null = null;
  if (opts.setType) {
    setId = (await un<{ id: number }>("INSERT INTO sets (type) VALUES ($1) RETURNING id", [opts.setType])).id;
  }
  const { id } = await un<{ id: number }>(
    "INSERT INTO cards (name, rarity, alliance, faction, status, set_id) VALUES ('c',$1,$2,$3,$4,$5) RETURNING id",
    [rarity, alliance, faction, opts.status ?? "playable", setId]);
  await db.query(
    "INSERT INTO card_prints (card_id, print_number, max_prints) SELECT $1, g, $2 FROM generate_series(1,$2) g",
    [id, n]);
  return id;
}

/** `roll` = tirage de RARETÉ ; `heros` force le tirage de NATURE (défaut : carte). */
async function forger(u: string, roll?: number, heros = false): Promise<Craft> {
  return (await un<{ r: Craft }>("SELECT craft_with_essence($1, $2, $3) AS r",
    [u, roll ?? null, heros ? 0.005 : 0.5])).r;
}

async function heros(rarity: string, n = 1, alliance = "Humains", faction = "Aube"): Promise<number> {
  return (await un<{ id: number }>(
    "INSERT INTO heroes (name, rarity, max_prints, alliance, faction) VALUES ('h',$1,$2,$3,$4) RETURNING id",
    [rarity, n, alliance, faction])).id;
}

beforeEach(async () => {
  db = new PGlite();
  await db.exec(PREAMBLE);
  await db.exec(sql("supabase-economy.sql"));
  await db.exec(sql("supabase-migration-essence.sql"));
  await db.exec(sql("supabase-migration-essence-deux-tirages.sql"));
  // Renommage faction → alliance : en dernier, sur le schéma et la fonction ci-dessus.
  await db.exec(sql("supabase-migration-renommage-alliance.sql"));
  await db.exec(sql("supabase-migration-renommage-faction.sql"));
  // Première forge dans l'alliance de départ : la version en service. Elle lit
  // `cards.deckable` (cartes hors deck) et `profiles.starter_alliance`.
  await db.exec(`
    ALTER TABLE cards ADD COLUMN IF NOT EXISTS deckable boolean NOT NULL DEFAULT true;
    CREATE TABLE profiles (id uuid PRIMARY KEY, starter_alliance text);
  `);
  await db.exec(sql("supabase-migration-essence-premiere-forge.sql"));
});

// Tirage de rareté, bandes cumulées : < 0.001 L, < 0.011 É, < 0.111 R, sinon PC.
const ROLL = { leg: 0.0005, epi: 0.005, rare: 0.05, pc: 0.5 };

describe("solde", () => {
  it("refuse sous 2000 sans rien débiter ni attribuer", async () => {
    await carte("Peu Commune", "Elfes", "A", 5);
    const u = await joueur(1999);
    expect(await forger(u)).toMatchObject({ error: "insufficient_essence", essence: 1999 });
    expect(await essence(u)).toBe(1999);
    expect((await un<{ n: number }>("SELECT count(*)::int n FROM card_prints WHERE owner_id IS NOT NULL")).n).toBe(0);
  });

  it("débite 2000, attribue un exemplaire et journalise", async () => {
    const c = await carte("Peu Commune", "Elfes", "A", 5);
    const u = await joueur(3500);
    const r = await forger(u, ROLL.pc);
    expect(r).toMatchObject({ kind: "card", rarity: "Peu Commune", alliance: "Elfes", faction: "A",
                              id: c, print_number: 1, max_prints: 5, essence: 1500, fallback: false });
    expect(await essence(u)).toBe(1500);
    const p = await un<{ owner_id: string }>("SELECT owner_id FROM card_prints WHERE card_id=$1 AND print_number=1", [c]);
    expect(p.owner_id).toBe(u);
    const tx = await un<{ type: string; amount: number; essence_after: number }>(
      "SELECT type, amount, essence_after FROM essence_transactions WHERE user_id=$1", [u]);
    expect(tx).toEqual({ type: "craft", amount: -2000, essence_after: 1500 });
  });

  it("adjust_essence refuse un débit à découvert", async () => {
    const u = await joueur(100);
    await expect(db.query("SELECT adjust_essence($1, -200, 'admin_debit')", [u])).rejects.toThrow();
    expect(await essence(u)).toBe(100);
  });
});

describe("tirage", () => {
  it("la rareté tirée est respectée quand son pool existe", async () => {
    await carte("Peu Commune", "Elfes", "A", 5);
    await carte("Rare", "Nains", "B", 5);
    await carte("Épique", "Humains", "C", 5);
    await carte("Légendaire", "Orcs", "D", 1);
    const u = await joueur(10_000);
    expect((await forger(u, ROLL.rare)).rarity).toBe("Rare");
    expect((await forger(u, ROLL.epi)).rarity).toBe("Épique");
    expect((await forger(u, ROLL.leg)).rarity).toBe("Légendaire");
    expect((await forger(u, ROLL.pc)).rarity).toBe("Peu Commune");
  });

  it("rareté épuisée → repli d'un cran", async () => {
    const leg = await carte("Légendaire", "Orcs", "D", 1);
    await carte("Épique", "Humains", "C", 3);
    const u = await joueur(5000);
    expect(await forger(u, ROLL.leg)).toMatchObject({ rarity: "Légendaire", id: leg, fallback: false });
    // L'unique légendaire est parti : le même tirage retombe sur Épique.
    expect(await forger(u, ROLL.leg)).toMatchObject({ rarity: "Épique", fallback: true });
  });

  it("alliance et faction ne tombent jamais sur une branche vide", async () => {
    // Elfes n'a que des exemplaires DÉJÀ possédés ; Nains a une faction vide.
    const pris = await carte("Rare", "Elfes", "X", 2);
    await db.query("UPDATE card_prints SET owner_id = gen_random_uuid() WHERE card_id = $1", [pris]);
    const plein = await carte("Rare", "Nains", "Y", 50);
    // Un joueur par forge : une carte déjà possédée sort du tirage de son détenteur.
    for (let i = 0; i < 20; i++) {
      expect(await forger(await joueur(2000), ROLL.rare)).toMatchObject({ rarity: "Rare", alliance: "Nains", faction: "Y", id: plein });
    }
  });

  it("exclut les cartes non jouables et les sets spéciaux", async () => {
    await carte("Rare", "Elfes", "A", 50, { status: "draft" });
    await carte("Rare", "Elfes", "B", 50, { setType: "special" });
    const ok = await carte("Peu Commune", "Nains", "C", 50);
    for (let i = 0; i < 5; i++) {
      expect(await forger(await joueur(2000), ROLL.rare)).toMatchObject({ id: ok, fallback: true });
    }
  });

  it("cartes sans faction : un groupe à part entière", async () => {
    const c = await carte("Rare", "Bâtisseurs", null, 3);
    const u = await joueur(2000);
    expect(await forger(u, ROLL.rare)).toMatchObject({ id: c, faction: null });
  });

  it("pool entièrement vide → refus sans débit", async () => {
    const u = await joueur(5000);
    expect(await forger(u, ROLL.pc)).toEqual({ error: "pool_empty" });
    expect(await essence(u)).toBe(5000);
  });

  it("deux forges n'attribuent jamais le même exemplaire", async () => {
    const c = await carte("Peu Commune", "Elfes", "A", 3);
    const a = await joueur(6000);
    const b = await joueur(6000);
    const d = await joueur(6000);
    await forger(a, ROLL.pc);
    await forger(b, ROLL.pc);
    await forger(d, ROLL.pc);
    const { rows } = await db.query<{ print_number: number }>(
      "SELECT print_number FROM card_prints WHERE card_id=$1 AND owner_id IS NOT NULL ORDER BY 1", [c]);
    expect(rows.map((r) => r.print_number)).toEqual([1, 2, 3]);
    expect(await forger(await joueur(2000), ROLL.pc)).toEqual({ error: "pool_empty" });
  });
});

describe("déjà possédé", () => {
  it("une carte déjà possédée ne se reforge pas, même s'il reste des exemplaires", async () => {
    const a = await carte("Rare", "Elfes", "A", 5);
    const b = await carte("Rare", "Nains", "B", 5);
    const u = await joueur(4000);
    const premiere = await forger(u, ROLL.rare);
    const seconde = await forger(u, ROLL.rare);
    expect(new Set([premiere.id, seconde.id])).toEqual(new Set([a, b]));
  });

  it("toute la rareté tirée est possédée → repli d'un cran", async () => {
    await carte("Rare", "Elfes", "A", 5);
    const pc = await carte("Peu Commune", "Nains", "B", 5);
    const u = await joueur(4000);
    await forger(u, ROLL.rare);
    expect(await forger(u, ROLL.rare)).toMatchObject({ id: pc, rarity: "Peu Commune", fallback: true });
  });

  it("tout est possédé → refus sans débit, mais un autre joueur peut forger", async () => {
    const seule = await carte("Peu Commune", "Elfes", "A", 5);
    const u = await joueur(4000);
    await forger(u, ROLL.pc);
    expect(await forger(u, ROLL.pc)).toMatchObject({ error: "pool_empty" });
    expect(await essence(u)).toBe(2000);
    const autre = await joueur(2000);
    expect(await forger(autre, ROLL.pc)).toMatchObject({ id: seule });
  });

  it("un héros déjà possédé ne se reforge pas", async () => {
    const h1 = await heros("Épique", 3);
    const h2 = await heros("Épique", 3, "Orcs", "Crocs");
    const u = await joueur(4000);
    const premier = await forger(u, ROLL.epi, true);
    const second = await forger(u, ROLL.epi, true);
    expect(new Set([premier.id, second.id])).toEqual(new Set([h1, h2]));
  });
});

describe("héros — premier tirage", () => {
  it("les exemplaires naissent avec le héros (trigger) et se forgent", async () => {
    const h = await heros("Légendaire", 2);
    await un("INSERT INTO heroes (name) VALUES ('commun')"); // Commune : aucun exemplaire
    expect((await un<{ n: number }>("SELECT count(*)::int n FROM hero_prints")).n).toBe(2);

    const u = await joueur(2000);
    expect(await forger(u, ROLL.leg, true)).toMatchObject({
      kind: "hero", rarity: "Légendaire", alliance: "Humains", faction: "Aube", id: h, print_number: 1, max_prints: 2,
      fallback: false });
    expect((await un<{ n: number }>("SELECT count(*)::int n FROM user_hero_prints WHERE user_id=$1 AND hero_id=$2", [u, h])).n).toBe(1);
  });

  it("le tirage de nature « carte » ne donne jamais de héros", async () => {
    await heros("Légendaire");
    const leg = await carte("Légendaire", "Orcs", "D", 1);
    const u = await joueur(2000);
    expect(await forger(u, ROLL.leg)).toMatchObject({ kind: "card", id: leg, fallback: false });
  });

  it("le héros porte la rareté tirée au second tirage", async () => {
    const pc = await heros("Peu Commune");
    const rare = await heros("Rare");
    const epi = await heros("Épique");
    const u = await joueur(10_000);
    expect(await forger(u, ROLL.rare, true)).toMatchObject({ kind: "hero", id: rare, rarity: "Rare" });
    expect(await forger(u, ROLL.epi, true)).toMatchObject({ kind: "hero", id: epi, rarity: "Épique" });
    expect(await forger(u, ROLL.pc, true)).toMatchObject({ kind: "hero", id: pc, rarity: "Peu Commune" });
  });

  it("pas de héros de la rareté tirée → la plus proche AU-DESSUS", async () => {
    const epi = await heros("Épique");
    await heros("Légendaire");
    const u = await joueur(2000);
    // Tiré Peu Commune : ni PC ni Rare, on monte à Épique (pas jusqu'à Légendaire).
    expect(await forger(u, ROLL.pc, true)).toMatchObject({ kind: "hero", id: epi, rarity: "Épique", fallback: false });
  });

  it("rien au-dessus → la plus proche en dessous", async () => {
    await heros("Peu Commune");
    const rare = await heros("Rare");
    const u = await joueur(2000);
    expect(await forger(u, ROLL.leg, true)).toMatchObject({ kind: "hero", id: rare, rarity: "Rare", fallback: true });
  });

  it("plus aucun héros libre → une carte de la rareté tirée", async () => {
    await heros("Légendaire");
    const autre = await joueur(0);
    await db.query("UPDATE hero_prints SET owner_id = $1", [autre]);
    const leg = await carte("Légendaire", "Orcs", "D", 1);
    const u = await joueur(2000);
    expect(await forger(u, ROLL.leg, true)).toMatchObject({ kind: "card", id: leg, fallback: true });
  });

  it("le journal garde ce qui avait été tiré", async () => {
    await heros("Épique");
    const u = await joueur(2000);
    await forger(u, ROLL.pc, true);
    const { m } = await un<{ m: Record<string, unknown> }>(
      "SELECT metadata AS m FROM essence_transactions WHERE user_id = $1 AND type = 'craft'", [u]);
    expect(m).toMatchObject({ kind: "hero", rarity: "Épique", drawn_kind: "hero", drawn_rarity: "Peu Commune" });
  });

  it("augmenter max_prints ajoute les numéros manquants", async () => {
    const { id: h } = await un<{ id: number }>(
      "INSERT INTO heroes (name, rarity, max_prints) VALUES ('h','Épique',2) RETURNING id");
    await db.query("UPDATE heroes SET max_prints = 5 WHERE id = $1", [h]);
    const { rows } = await db.query<{ print_number: number; max_prints: number }>(
      "SELECT print_number, max_prints FROM hero_prints WHERE hero_id=$1 ORDER BY 1", [h]);
    expect(rows.map((r) => r.print_number)).toEqual([1, 2, 3, 4, 5]);
    expect(rows.every((r) => r.max_prints === 5)).toBe(true);
  });
});

// PREMIÈRE FORGE — une carte de l'alliance choisie à l'inscription, Rare au
// plus (supabase-migration-essence-premiere-forge.sql). Ce que ces tests
// gardent : le PLAFOND ne cède jamais (c'est lui qui rend inutile la création
// de comptes à la chaîne), et la règle ne vaut QUE pour la première forge.
describe("première forge", () => {
  it("donne une carte de l'alliance de départ, à la rareté tirée", async () => {
    await carte("Peu Commune", "Elfes", "A", 5);
    const c = await carte("Peu Commune", "Nains", "B", 8);
    await carte("Peu Commune", "Humains", "C", 5);
    // Huit joueurs : sans la règle, le hasard en enverrait vers les Elfes ou
    // les Humains (une chance sur trois de tomber juste à chaque fois).
    for (let i = 0; i < 8; i++) {
      const u = await joueurDe("Nains", 2000);
      expect(await forger(u, ROLL.pc)).toMatchObject({
        kind: "card", rarity: "Peu Commune", alliance: "Nains", id: c, first_craft: true, fallback: false });
    }
  });

  it("une rareté tirée au-dessus de Rare est ramenée à Rare", async () => {
    await carte("Peu Commune", "Nains", "B", 5);
    const rare = await carte("Rare", "Nains", "B", 5);
    await carte("Épique", "Nains", "B", 5);
    await carte("Légendaire", "Nains", "B", 5);
    for (const roll of [ROLL.rare, ROLL.epi, ROLL.leg]) {
      const u = await joueurDe("Nains", 2000);
      expect(await forger(u, roll)).toMatchObject({ rarity: "Rare", id: rare, fallback: false });
    }
  });

  it("jamais de héros, même si le tirage de nature en désigne un", async () => {
    await heros("Légendaire", 3, "Nains", "B");
    const c = await carte("Peu Commune", "Nains", "B", 5);
    const u = await joueurDe("Nains", 2000);
    expect(await forger(u, ROLL.leg, true)).toMatchObject({ kind: "card", id: c });
  });

  it("alliance sans Peu Commune : on monte à Rare plutôt que d'en sortir", async () => {
    await carte("Peu Commune", "Elfes", "A", 5);
    const rare = await carte("Rare", "Nains", "B", 5);
    const u = await joueurDe("Nains", 2000);
    expect(await forger(u, ROLL.pc)).toMatchObject({ rarity: "Rare", alliance: "Nains", id: rare, fallback: false });
  });

  it("alliance sans Rare : on descend à Peu Commune, signalé comme repli", async () => {
    const pc = await carte("Peu Commune", "Nains", "B", 5);
    await carte("Rare", "Elfes", "A", 5);
    const u = await joueurDe("Nains", 2000);
    expect(await forger(u, ROLL.rare)).toMatchObject({ rarity: "Peu Commune", alliance: "Nains", id: pc, fallback: true });
  });

  it("alliance qui n'a que de l'Épique ou de l'Unique : autre alliance, toujours Rare au plus", async () => {
    await carte("Épique", "Nains", "B", 5);
    await carte("Légendaire", "Nains", "B", 5);
    await carte("Légendaire", "Elfes", "A", 5);
    const rare = await carte("Rare", "Elfes", "A", 5);
    const u = await joueurDe("Nains", 2000);
    expect(await forger(u, ROLL.leg)).toMatchObject({ rarity: "Rare", alliance: "Elfes", id: rare, fallback: true });
  });

  it("rien sous l'Épique nulle part : refus sans débit, le plafond ne cède pas", async () => {
    await carte("Épique", "Nains", "B", 5);
    await carte("Légendaire", "Elfes", "A", 5);
    const u = await joueurDe("Nains", 2000);
    expect(await forger(u, ROLL.leg)).toMatchObject({ error: "pool_empty" });
    expect(await essence(u)).toBe(2000);
  });

  it("ne vaut que pour la première : la deuxième forge tire normalement", async () => {
    await carte("Peu Commune", "Nains", "B", 5);
    const leg = await carte("Légendaire", "Elfes", "A", 5);
    const u = await joueurDe("Nains", 4000);
    expect(await forger(u, ROLL.leg)).toMatchObject({ first_craft: true, alliance: "Nains", rarity: "Peu Commune" });
    expect(await forger(u, ROLL.leg)).toMatchObject({ first_craft: false, alliance: "Elfes", rarity: "Légendaire", id: leg });
  });

  it("une forge refusée ne consomme pas la première forge", async () => {
    const u = await joueurDe("Nains", 2000);
    expect(await forger(u, ROLL.pc)).toMatchObject({ error: "pool_empty" });
    const c = await carte("Peu Commune", "Nains", "B", 5);
    await carte("Peu Commune", "Elfes", "A", 5);
    expect(await forger(u, ROLL.pc)).toMatchObject({ first_craft: true, id: c });
  });

  it("compte sans alliance de départ : forge normale, sans plafond", async () => {
    const leg = await carte("Légendaire", "Elfes", "A", 5);
    const u = await joueur(2000);
    expect(await forger(u, ROLL.leg)).toMatchObject({ first_craft: false, rarity: "Légendaire", id: leg });
  });

  it("le journal garde la trace de la première forge", async () => {
    await carte("Peu Commune", "Nains", "B", 5);
    const u = await joueurDe("Nains", 2000);
    await forger(u, ROLL.epi);
    const { m } = await un<{ m: Record<string, unknown> }>(
      "SELECT metadata AS m FROM essence_transactions WHERE user_id = $1 AND type = 'craft'", [u]);
    expect(m).toMatchObject({ first_craft: true, drawn_rarity: "Rare", rarity: "Peu Commune", alliance: "Nains" });
  });
});
