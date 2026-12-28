// ENVOIS — le VRAI SQL de supabase-migration-envois.sql sous PGlite, à la suite
// de la chaîne des paiements (or, tickets) et de l'essence.
//
// Ce que la remise doit tenir : chaque récompense arrive, un rejeu ne crédite
// jamais deux fois, un objet déjà possédé n'est pas redonné, et un échec
// n'entame rien chez le joueur concerné.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { loadPaymentsSqlChain } from "@/lib/payments/__tests__/sql-chain";

const sql = (f: string) => readFileSync(join(process.cwd(), f), "utf8");

const SUPPLEMENT = `
  CREATE TABLE cards (id serial PRIMARY KEY, name text NOT NULL DEFAULT 'c', rarity text, alliance text, faction text,
                      status text NOT NULL DEFAULT 'playable', set_id int);
  CREATE TABLE sets (id serial PRIMARY KEY, type text NOT NULL DEFAULT 'base');
  CREATE TABLE card_prints (id bigserial PRIMARY KEY, card_id int NOT NULL, print_number int NOT NULL,
                            max_prints int NOT NULL, owner_id uuid, is_tradeable boolean NOT NULL DEFAULT true,
                            assigned_at timestamptz);
  CREATE TABLE user_collections (id bigserial PRIMARY KEY, user_id uuid NOT NULL, card_id int NOT NULL,
                                 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (user_id, card_id));
  CREATE TABLE notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, type text NOT NULL,
                              title text NOT NULL, message text NOT NULL, metadata jsonb DEFAULT '{}',
                              is_read boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now());
`;

type Item = { kind: "card" | "hero" | "board" | "card_back"; id: number; mode?: "extra" | "print" };
type Rewards = { gold?: number; essence?: number; tickets?: number; items?: Item[] };
type Result = { status: string; detail?: { gold: number; essence: number; tickets: number; ticket_debt_absorbed: number; items: { kind: string; id: number; outcome: string }[] } };

let db: PGlite;

const one = async <T>(q: string, p: unknown[] = []): Promise<T> => (await db.query<T>(q, p)).rows[0];
const count = async (q: string, p: unknown[] = []) => (await one<{ n: number }>(`SELECT count(*)::int AS n FROM ${q}`, p)).n;

async function joueur(): Promise<string> {
  return (await one<{ id: string }>("INSERT INTO auth.users DEFAULT VALUES RETURNING id")).id;
}

async function envoi(rewards: Rewards, destinataires: string[], status = "sending"): Promise<string> {
  const { id } = await one<{ id: string }>(
    "INSERT INTO reward_sends (status, rewards, message) VALUES ($1, $2, $3) RETURNING id",
    [status, JSON.stringify(rewards), JSON.stringify({ fr: "Merci !" })]);
  for (const u of destinataires) {
    await db.query("INSERT INTO reward_send_recipients (send_id, user_id) VALUES ($1, $2)", [id, u]);
  }
  return id;
}

const remettre = async (s: string, u: string) =>
  (await one<{ r: Result }>("SELECT deliver_reward_send($1, $2) AS r", [s, u])).r;

const solde = async (u: string) =>
  (await one<{ balance: number; essence: number } | undefined>("SELECT balance, essence FROM wallets WHERE user_id = $1", [u]))
  ?? { balance: 0, essence: 0 };

async function objet(table: "heroes" | "game_boards" | "card_backs", rarity = "Rare"): Promise<number> {
  return (await one<{ id: number }>(`INSERT INTO ${table} (name, rarity) VALUES ('o', $1) RETURNING id`, [rarity])).id;
}

beforeEach(async () => {
  db = new PGlite();
  await loadPaymentsSqlChain(db);
  await db.exec(SUPPLEMENT);
  await db.exec(sql("supabase-migration-essence.sql"));
  await db.exec(sql("supabase-migration-envois.sql"));
});

describe("remise d'un envoi", () => {
  it("crédite or, essence et tickets, et laisse une notification", async () => {
    const u = await joueur();
    const s = await envoi({ gold: 120, essence: 300, tickets: 2 }, [u]);
    const r = await remettre(s, u);
    expect(r.status).toBe("delivered");
    expect(await solde(u)).toEqual({ balance: 120, essence: 300 });
    expect(await count("tournament_tickets WHERE user_id = $1", [u])).toBe(2);
    expect(await count("notifications WHERE user_id = $1 AND type = 'reward_gift'", [u])).toBe(1);
    expect(await count("wallet_transactions WHERE user_id = $1 AND type = 'admin_credit' AND metadata->>'send_id' = $2", [u, s])).toBe(1);
  });

  it("un rejeu ne crédite pas deux fois", async () => {
    const u = await joueur();
    const s = await envoi({ gold: 50, tickets: 1 }, [u]);
    await remettre(s, u);
    expect((await remettre(s, u)).status).toBe("already_delivered");
    expect((await solde(u)).balance).toBe(50);
    expect(await count("tournament_tickets WHERE user_id = $1", [u])).toBe(1);
    expect(await count("notifications WHERE user_id = $1", [u])).toBe(1);
  });

  it("un mot seul se remet sans rien créditer", async () => {
    const u = await joueur();
    const s = await envoi({}, [u]);
    expect((await remettre(s, u)).status).toBe("delivered");
    expect(await count("wallet_transactions WHERE user_id = $1", [u])).toBe(0);
    expect(await count("notifications WHERE user_id = $1", [u])).toBe(1);
  });

  it("refuse un joueur qui n'est pas destinataire, et un envoi pas encore parti", async () => {
    const u = await joueur();
    const autre = await joueur();
    const s = await envoi({ gold: 10 }, [u]);
    expect((await remettre(s, autre)).status).toBe("unknown_recipient");
    const brouillon = await envoi({ gold: 10 }, [u], "scheduled");
    expect((await remettre(brouillon, u)).status).toBe("not_sendable");
    expect((await solde(u)).balance).toBe(0);
  });

  it("une carte entre dans la collection ; déjà possédée, elle est notée sans erreur", async () => {
    const u = await joueur();
    const { id: carte } = await one<{ id: number }>("INSERT INTO cards DEFAULT VALUES RETURNING id");
    const s1 = await envoi({ items: [{ kind: "card", id: carte }] }, [u]);
    expect((await remettre(s1, u)).detail?.items[0].outcome).toBe("given");
    const s2 = await envoi({ items: [{ kind: "card", id: carte }] }, [u]);
    expect((await remettre(s2, u)).detail?.items[0].outcome).toBe("owned");
    expect(await count("user_collections WHERE user_id = $1", [u])).toBe(1);
  });

  it("hors série : chaque joueur reçoit un exemplaire numéroté après le tirage, non revendable", async () => {
    const [a, b] = [await joueur(), await joueur()];
    const plateau = await objet("game_boards");
    await db.query("INSERT INTO user_board_prints (board_id, print_number, max_prints) VALUES ($1, 1, 2), ($1, 2, 2)", [plateau]);
    const heros = await objet("heroes");
    const s = await envoi({ items: [{ kind: "board", id: plateau, mode: "extra" }, { kind: "hero", id: heros, mode: "extra" }] }, [a, b]);
    await remettre(s, a);
    await remettre(s, b);
    const siens = await db.query<{ print_number: number; max_prints: number; is_tradeable: boolean }>(
      "SELECT print_number, max_prints, is_tradeable FROM user_board_prints WHERE board_id = $1 AND owner_id IS NOT NULL ORDER BY print_number", [plateau]);
    expect(siens.rows).toEqual([
      { print_number: 3, max_prints: 0, is_tradeable: false },
      { print_number: 4, max_prints: 0, is_tradeable: false },
    ]);
    // Le tirage en vente n'est pas entamé.
    expect(await count("user_board_prints WHERE board_id = $1 AND owner_id IS NULL", [plateau])).toBe(2);
    expect(await count("user_hero_prints WHERE hero_id = $1", [heros])).toBe(2);
  });

  it("tirage : prend un exemplaire libre ; épuisé, la remise échoue SANS rien créditer", async () => {
    const [a, b] = [await joueur(), await joueur()];
    const dos = await objet("card_backs");
    await db.query("INSERT INTO user_card_back_prints (card_back_id, print_number, max_prints) VALUES ($1, 1, 1)", [dos]);
    const s = await envoi({ gold: 40, items: [{ kind: "card_back", id: dos, mode: "print" }] }, [a, b]);
    expect((await remettre(s, a)).status).toBe("delivered");
    await expect(remettre(s, b)).rejects.toThrow(/no_free_print/);
    expect((await solde(b)).balance).toBe(0);
    expect(await count("notifications WHERE user_id = $1", [b])).toBe(0);
    expect((await one<{ status: string }>("SELECT status FROM reward_send_recipients WHERE send_id = $1 AND user_id = $2", [s, b])).status).toBe("pending");
  });

  it("un objet Commun ou déjà possédé n'est pas redonné", async () => {
    const u = await joueur();
    const commun = await objet("heroes", "Commune");
    const rare = await objet("heroes");
    await db.query("INSERT INTO user_hero_prints (user_id, hero_id) VALUES ($1, $2)", [u, rare]);
    const s = await envoi({ items: [{ kind: "hero", id: commun }, { kind: "hero", id: rare }] }, [u]);
    const r = await remettre(s, u);
    expect(r.detail?.items.map((i) => i.outcome)).toEqual(["common", "owned"]);
    expect(await count("hero_prints WHERE owner_id = $1", [u])).toBe(0);
  });

  it("les tickets épongent d'abord une dette de tickets", async () => {
    const u = await joueur();
    await db.query("INSERT INTO wallets (user_id, balance, ticket_debt) VALUES ($1, 0, 1)", [u]);
    const s = await envoi({ tickets: 3 }, [u]);
    const r = await remettre(s, u);
    expect(r.detail).toMatchObject({ tickets: 2, ticket_debt_absorbed: 1 });
  });
});
