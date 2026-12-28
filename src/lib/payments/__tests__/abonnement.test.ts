// Abonnement mensuel — le VRAI SQL de supabase-migration-abonnement.sql, dans
// la chaîne complète des paiements (PGlite).
//
// Ce que le lot doit tenir : un lot par facture, l'or qui monte avec
// l'ancienneté, une édition par mois, l'édition due livrée à la publication,
// des numéros qui se suivent, et une reprise complète au remboursement.
import { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it } from "vitest";
import { loadPaymentsSqlChain } from "./sql-chain";

const TICKETS = 4;
const BASE = 50;
const STEP = 10;

type Lot = {
  status: string; payment_id?: string; month_index?: number; gold_amount?: number;
  gold?: { credited: number; debt_absorbed: number };
  tickets?: { granted: number; debt_absorbed: number };
  edition?: "delivered" | "pending" | "none"; edition_month?: string | null;
};

let db: PGlite;
let n = 0;

const one = async <T>(sql: string, params: unknown[] = []): Promise<T> =>
  (await db.query<T>(sql, params)).rows[0];
const count = async (sql: string, params: unknown[] = []) =>
  (await one<{ n: number }>(`SELECT count(*)::int AS n FROM ${sql}`, params)).n;

/** Joueur avec portefeuille et client Stripe. */
async function joueur(balance = 0) {
  const { id } = await one<{ id: string }>("INSERT INTO auth.users DEFAULT VALUES RETURNING id");
  await db.query("INSERT INTO wallets (user_id, balance) VALUES ($1, $2)", [id, balance]);
  const cus = `cus_${++n}`;
  await db.query("INSERT INTO stripe_customers (user_id, stripe_customer_id) VALUES ($1, $2)", [id, cus]);
  return { id, cus };
}

/** Édition d'un mois : un héros, un plateau et un dos réservés à l'abonnement. */
async function edition(mois: string, publier = true) {
  const { id: hero } = await one<{ id: number }>(
    "INSERT INTO heroes (name, rarity, subscription_only, alliance) VALUES ('H', 'Peu Commune', true, 'Elfes') RETURNING id");
  const { id: board } = await one<{ id: number }>(
    "INSERT INTO game_boards (name, rarity, subscription_only, alliance) VALUES ('P', 'Peu Commune', true, 'Elfes') RETURNING id");
  const { id: back } = await one<{ id: number }>(
    "INSERT INTO card_backs (name, rarity, subscription_only, alliance) VALUES ('D', 'Peu Commune', true, 'Elfes') RETURNING id");
  await db.query(
    "INSERT INTO subscription_editions (month, alliance, hero_id, board_id, card_back_id) VALUES ($1, 'Elfes', $2, $3, $4)",
    [mois, hero, board, back]);
  if (publier) await db.query("SELECT publish_subscription_edition($1)", [mois]);
  return { hero, board, back };
}

/** Facture payée. `quand` = instant du paiement (détermine le mois d'édition). */
async function facture(cus: string, sub: string, quand: string, facture = `in_${++n}`): Promise<Lot & { pi: string; facture: string }> {
  const pi = `pi_${facture}`;
  const { r } = await one<{ r: Lot }>(
    "SELECT apply_subscription_invoice_paid($1, $2, $3, $4, 1499, 'eur', 'FR', $5, $6, $7, 365, $8) AS r",
    [facture, sub, cus, pi, TICKETS, BASE, STEP, quand]);
  return { ...r, pi, facture };
}

const solde = async (id: string) => (await one<{ balance: number }>("SELECT balance FROM wallets WHERE user_id = $1", [id])).balance;
const tickets = (id: string) =>
  count("tournament_tickets WHERE user_id = $1 AND revoked_at IS NULL AND spent_at IS NULL", [id]);

beforeEach(async () => {
  db = new PGlite();
  n = 0;
  await loadPaymentsSqlChain(db);
});

describe("lot du mois", () => {
  it("premier paiement : 50 pièces d'or, 4 tickets, l'édition du mois", async () => {
    const j = await joueur();
    const e = await edition("2027-01-01");
    const lot = await facture(j.cus, "sub_a", "2027-01-15T10:00:00Z");

    expect(lot).toMatchObject({ status: "delivered", month_index: 1, gold_amount: 50, edition: "delivered" });
    expect(await solde(j.id)).toBe(50);
    expect(await tickets(j.id)).toBe(4);
    expect(await count("user_hero_prints WHERE user_id = $1 AND hero_id = $2", [j.id, e.hero])).toBe(1);
    expect(await count("user_board_prints WHERE owner_id = $1 AND board_id = $2", [j.id, e.board])).toBe(1);
    expect(await count("user_card_back_prints WHERE owner_id = $1 AND card_back_id = $2", [j.id, e.back])).toBe(1);
  });

  it("rejouer la même facture ne redonne rien", async () => {
    const j = await joueur();
    await edition("2027-01-01");
    const lot = await facture(j.cus, "sub_a", "2027-01-15T10:00:00Z");
    const rejeu = await facture(j.cus, "sub_a", "2027-01-15T10:00:00Z", lot.facture);

    expect(rejeu.status).toBe("duplicate");
    expect(await solde(j.id)).toBe(50);
    expect(await tickets(j.id)).toBe(4);
  });

  it("client Stripe inconnu : rien n'est distribué", async () => {
    const lot = await facture("cus_inconnu", "sub_x", "2027-01-15T10:00:00Z");
    expect(lot.status).toBe("unknown_customer");
    expect(await count("payments")).toBe(0);
  });

  it("l'or du lot éponge d'abord une dette d'or", async () => {
    const j = await joueur();
    await db.query("UPDATE wallets SET gold_debt = 30 WHERE user_id = $1", [j.id]);
    const lot = await facture(j.cus, "sub_a", "2027-01-15T10:00:00Z");
    expect(lot.gold).toEqual({ credited: 20, debt_absorbed: 30 });
    expect(await solde(j.id)).toBe(20);
  });
});

describe("prime de fidélité", () => {
  it("+10 pièces par trimestre ininterrompu, sans plafond", async () => {
    const j = await joueur();
    const or: number[] = [];
    for (let m = 0; m < 13; m++) {
      const quand = new Date(Date.UTC(2027, m, 15, 10)).toISOString();
      or.push((await facture(j.cus, "sub_a", quand)).gold_amount!);
    }
    expect(or).toEqual([50, 50, 50, 60, 60, 60, 70, 70, 70, 80, 80, 80, 90]);
  });

  it("un NOUVEL abonnement repart du premier mois", async () => {
    const j = await joueur();
    for (const mois of ["01", "02", "03", "04"]) await facture(j.cus, "sub_a", `2027-${mois}-15T10:00:00Z`);
    const reprise = await facture(j.cus, "sub_b", "2027-06-15T10:00:00Z");
    expect(reprise).toMatchObject({ month_index: 1, gold_amount: 50 });
  });
});

describe("édition", () => {
  it("le mois est celui de Paris, pas celui de l'UTC", async () => {
    // 31 janvier 23:30 UTC = 1er février 00:30 à Paris.
    const j = await joueur();
    const lot = await facture(j.cus, "sub_a", "2027-01-31T23:30:00Z");
    expect(lot.edition_month).toBe("2027-02-01");
  });

  it("une seule par joueur et par mois : le second paiement donne or et tickets seulement", async () => {
    const j = await joueur();
    await edition("2027-01-01");
    await facture(j.cus, "sub_a", "2027-01-05T10:00:00Z");
    const second = await facture(j.cus, "sub_b", "2027-01-25T10:00:00Z");

    expect(second.edition).toBe("none");
    expect(await solde(j.id)).toBe(100);
    expect(await tickets(j.id)).toBe(8);
    expect(await count("hero_prints WHERE owner_id = $1", [j.id])).toBe(1);
  });

  it("pas encore publiée : or et tickets tout de suite, édition DUE puis livrée à la publication", async () => {
    const j = await joueur();
    const e = await edition("2027-01-01", false);
    const lot = await facture(j.cus, "sub_a", "2027-01-02T10:00:00Z");

    expect(lot.edition).toBe("pending");
    expect(await solde(j.id)).toBe(50);
    expect(await count("user_hero_prints WHERE user_id = $1", [j.id])).toBe(0);

    const { r } = await one<{ r: { status: string; delivered: number; user_ids: string[] } }>(
      "SELECT publish_subscription_edition('2027-01-01') AS r");
    expect(r).toMatchObject({ status: "published", delivered: 1, user_ids: [j.id] });
    expect(await count("user_hero_prints WHERE user_id = $1 AND hero_id = $2", [j.id, e.hero])).toBe(1);

    // Republier ne livre pas deux fois.
    const { r: encore } = await one<{ r: { delivered: number } }>("SELECT publish_subscription_edition('2027-01-01') AS r");
    expect(encore.delivered).toBe(0);
    expect(await count("hero_prints WHERE owner_id = $1", [j.id])).toBe(1);
  });

  it("une édition incomplète ne se publie pas", async () => {
    await db.query("INSERT INTO subscription_editions (month, alliance) VALUES ('2027-03-01', 'Nains')");
    const { r } = await one<{ r: { status: string } }>("SELECT publish_subscription_edition('2027-03-01') AS r");
    expect(r.status).toBe("incomplete");
  });

  it("exemplaires numérotés dans l'ordre d'arrivée, sans plafond, non échangeables", async () => {
    const e = await edition("2027-01-01");
    for (let i = 0; i < 3; i++) {
      const j = await joueur();
      await facture(j.cus, `sub_${i}`, "2027-01-10T10:00:00Z");
    }
    const heros = await db.query<{ print_number: number; max_prints: number }>(
      "SELECT print_number, max_prints FROM hero_prints WHERE hero_id = $1 ORDER BY print_number", [e.hero]);
    expect(heros.rows).toEqual([1, 2, 3].map((print_number) => ({ print_number, max_prints: 0 })));
    expect(await count("user_board_prints WHERE board_id = $1 AND is_tradeable", [e.board])).toBe(0);
  });

  it("un héros d'abonnement n'a jamais d'exemplaire libre : la forge ne peut pas le tirer", async () => {
    const e = await edition("2027-01-01");
    expect(await count("hero_prints WHERE hero_id = $1 AND owner_id IS NULL", [e.hero])).toBe(0);
  });
});

describe("remboursement", () => {
  it("reprend tout le lot et termine l'abonnement", async () => {
    const j = await joueur();
    const e = await edition("2027-01-01");
    const lot = await facture(j.cus, "sub_a", "2027-01-15T10:00:00Z");
    await db.query("INSERT INTO decks (user_id, name, hero_id, board_id, card_back_id) VALUES ($1, 'd', $2, $3, $4)",
      [j.id, e.hero, e.board, e.back]);

    const { r } = await one<{ r: Record<string, unknown> }>("SELECT apply_charge_refunded($1) AS r", [lot.pi]);
    expect(r).toMatchObject({ status: "refunded", gold_debited: 50, gold_debt_added: 0, stripe_subscription_id: "sub_a" });

    expect(await solde(j.id)).toBe(0);
    expect(await tickets(j.id)).toBe(0);
    expect(await count("user_hero_prints WHERE user_id = $1", [j.id])).toBe(0);
    expect(await count("hero_prints WHERE hero_id = $1", [e.hero])).toBe(0);
    expect(await count("user_board_prints WHERE owner_id = $1", [j.id])).toBe(0);
    expect(await count("user_card_back_prints WHERE owner_id = $1", [j.id])).toBe(0);
    expect(await one("SELECT hero_id, board_id, card_back_id FROM decks WHERE user_id = $1", [j.id]))
      .toEqual({ hero_id: null, board_id: null, card_back_id: null });
    expect(await one("SELECT status, ended_at IS NOT NULL AS fini FROM subscriptions WHERE stripe_subscription_id = 'sub_a'"))
      .toEqual({ status: "canceled", fini: true });
  });

  it("or déjà dépensé : dette d'or ; ticket déjà joué : dette de tickets", async () => {
    const j = await joueur();
    const lot = await facture(j.cus, "sub_a", "2027-01-15T10:00:00Z");
    await db.query("UPDATE wallets SET balance = 10 WHERE user_id = $1", [j.id]);
    const { id: tournoi } = await one<{ id: string }>(
      "INSERT INTO tournaments (name, status, capacity) VALUES ('T', 'running', 32) RETURNING id");
    await db.query(
      `UPDATE tournament_tickets SET spent_at = now(), spent_on = $2
        WHERE id = (SELECT id FROM tournament_tickets WHERE user_id = $1 LIMIT 1)`, [j.id, tournoi]);

    const { r } = await one<{ r: Record<string, unknown> }>("SELECT apply_charge_refunded($1) AS r", [lot.pi]);
    expect(r).toMatchObject({ gold_debited: 10, gold_debt_added: 40 });
    expect(await one("SELECT gold_debt, ticket_debt FROM wallets WHERE user_id = $1", [j.id]))
      .toEqual({ gold_debt: 40, ticket_debt: 1 });
  });

  it("rejouer le remboursement ne reprend pas deux fois", async () => {
    const j = await joueur(100);
    const lot = await facture(j.cus, "sub_a", "2027-01-15T10:00:00Z");
    await db.query("SELECT apply_charge_refunded($1)", [lot.pi]);
    const { r } = await one<{ r: { status: string } }>("SELECT apply_charge_refunded($1) AS r", [lot.pi]);
    expect(r.status).toBe("duplicate");
    expect(await solde(j.id)).toBe(100);
  });

  it("l'édition reprise peut être redonnée par un nouveau paiement du même mois", async () => {
    const j = await joueur();
    const e = await edition("2027-01-01");
    const lot = await facture(j.cus, "sub_a", "2027-01-05T10:00:00Z");
    await db.query("SELECT apply_charge_refunded($1)", [lot.pi]);
    const retour = await facture(j.cus, "sub_b", "2027-01-20T10:00:00Z");
    expect(retour.edition).toBe("delivered");
    expect(await count("user_hero_prints WHERE user_id = $1 AND hero_id = $2", [j.id, e.hero])).toBe(1);
  });
});

describe("état de l'abonnement", () => {
  const sync = (cus: string, statut: string, fin: string | null) =>
    one<{ r: { status: string } }>(
      "SELECT sync_subscription_status('sub_a', $1, $2, '2027-02-15T10:00:00Z', false, $3) AS r", [cus, statut, fin]);

  it("suit le statut Stripe, et une fin constatée ne se défait pas", async () => {
    const j = await joueur();
    await sync(j.cus, "active", null);
    await sync(j.cus, "past_due", null);
    expect((await one<{ status: string }>("SELECT status FROM subscriptions")).status).toBe("past_due");

    await sync(j.cus, "canceled", "2027-02-20T10:00:00Z");
    await sync(j.cus, "active", null); // événement arrivé en retard
    expect(await one("SELECT ended_at IS NOT NULL AS fini FROM subscriptions")).toEqual({ fini: true });
  });

  it("un impayé régularisé ne fait pas perdre l'ancienneté", async () => {
    const j = await joueur();
    for (const mois of ["01", "02", "03"]) await facture(j.cus, "sub_a", `2027-${mois}-15T10:00:00Z`);
    await sync(j.cus, "past_due", null);
    await sync(j.cus, "active", null);
    expect((await facture(j.cus, "sub_a", "2027-04-20T10:00:00Z")).gold_amount).toBe(60);
  });
});
