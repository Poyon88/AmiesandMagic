// ENCHÈRES À BUDGET MAXIMUM — vrai PL/pgSQL
// (supabase-migration-encheres-budget.sql) sous PGlite.
//
// La règle du duel elle-même est testée cas par cas sur sa jumelle TypeScript
// (src/lib/auction/__tests__/budget.test.ts). Ici on garde ce que seule la
// base peut prouver :
//   · l'ARGENT : plafond séquestré en entier, perdant rendu en entier, gagnant
//     débité du seul prix affiché, rien créé ni perdu en route ;
//   · la jumelle SQL donne les mêmes issues que la fonction TypeScript ;
//   · le plafond n'apparaît jamais dans les tables lisibles par tous ;
//   · la reprise d'une vente en cours ne rend pas l'argent deux fois.
import { beforeEach, describe, expect, it } from "vitest";
import { createAuctionDb, type AuctionDb } from "./db-harness";
import { resoudreBudget, type EtatEnchere } from "@/lib/auction/budget";

let t: AuctionDb;
let vendeur: string;

beforeEach(async () => {
  t = await createAuctionDb();
  vendeur = await t.createUser(0);
  await t.db.query("UPDATE auction_settings SET min_bid_increment = 10 WHERE id = 1");
});

async function grant(user: string, amount: number, days = 30): Promise<string> {
  await t.db.query("SELECT grant_credits($1, $2, 'admin_credit', 'admin', NULL, '{}'::jsonb, NULL, $3)", [user, amount, days]);
  const { rows } = await t.db.query<{ id: string }>(
    "SELECT id FROM credit_grants WHERE user_id = $1 ORDER BY created_at DESC, id LIMIT 1", [user]);
  return rows[0].id;
}
async function credits(user: string): Promise<number> {
  const { rows } = await t.db.query<{ b: number }>("SELECT credit_balance($1) AS b", [user]);
  return rows[0].b;
}
async function secondesRestantes(id: string): Promise<number> {
  const { rows } = await t.db.query<{ s: number }>(
    "SELECT EXTRACT(EPOCH FROM (ends_at - now())) AS s FROM auctions WHERE id = $1", [id]);
  return Number(rows[0].s);
}
async function finDansSecondes(id: string, secondes: number) {
  await t.db.query("UPDATE auctions SET ends_at = now() + ($2 || ' seconds')::interval WHERE id = $1", [id, String(secondes)]);
}
async function notifications(user: string, type: string): Promise<string[]> {
  const { rows } = await t.db.query<{ message: string }>(
    "SELECT message FROM notifications WHERE user_id = $1 AND type = $2 ORDER BY created_at", [user, type]);
  return rows.map((r) => r.message);
}

/** A (1 000 or) a déposé 300 sur une vente à 100 ; B a 1 000 or. */
async function aMene(buyoutPrice: number | null = null) {
  const A = await t.createUser(1000);
  const B = await t.createUser(1000);
  const a = await t.createAuction({ sellerId: vendeur, startingBid: 100, buyoutPrice });
  await t.placeBid(a, A, 300);
  return { A, B, a };
}

describe("premier budget", () => {
  it("séquestre tout le plafond, mène à la mise de départ", async () => {
    const A = await t.createUser(1000);
    const a = await t.createAuction({ sellerId: vendeur, startingBid: 100 });

    const r = await t.placeBid(a, A, 300);

    expect(r).toMatchObject({ success: true, kind: "first", leading: true, price: 100, your_max: 300 });
    expect(await t.balance(A)).toBe(700);
    expect(await t.auction(a)).toMatchObject({ current_bid: 100, current_bidder_id: A, bid_count: 1 });
    expect(await t.budgets(a)).toMatchObject([{ bidder_id: A, max_amount: 300, gold_amount: 300, status: "active" }]);
  });
});

describe("duel de budgets", () => {
  it("le rival bat le meneur d'un incrément : il mène juste au-dessus, l'autre est rendu", async () => {
    const { A, B, a } = await aMene();

    const r = await t.placeBid(a, B, 500);

    expect(r).toMatchObject({ kind: "leads", leading: true, price: 310, your_max: 500 });
    expect(await t.balance(A)).toBe(1000);
    expect(await t.balance(B)).toBe(500);
    expect(await t.auction(a)).toMatchObject({ current_bid: 310, current_bidder_id: B, bid_count: 2 });
    expect((await notifications(A, "auction_outbid"))[0]).toContain("Votre budget de 300 a été remboursé en or");
  });

  it("budget inférieur : le meneur tient, le rival est rendu aussitôt et en entier", async () => {
    const { A, B, a } = await aMene();

    const r = await t.placeBid(a, B, 250);

    expect(r).toMatchObject({ kind: "beaten", leading: false, price: 260, your_max: null, gold_used: 0 });
    expect(await t.balance(B)).toBe(1000);
    expect(await t.balance(A)).toBe(700); // son plafond reste séquestré, rien de plus
    expect(await t.auction(a)).toMatchObject({ current_bid: 260, current_bidder_id: A, bid_count: 3 });
    // Le meneur absent n'est pas dérangé tant que son budget tient.
    expect(await notifications(A, "auction_outbid")).toEqual([]);
  });

  it("égalité, ou dépassement de moins d'un incrément : le premier arrivé garde la tête", async () => {
    const { A, B, a } = await aMene();

    expect(await t.placeBid(a, B, 300)).toMatchObject({ kind: "beaten", price: 300 });
    expect((await t.auction(a)).current_bidder_id).toBe(A);

    // Prix affiché 300 = plafond de A : 305 ne dépasse pas le prix d'un incrément.
    expect(await t.placeBid(a, B, 305)).toMatchObject({ code: "too_low", minimum: 310 });
    expect(await t.placeBid(a, B, 310)).toMatchObject({ kind: "leads", price: 310 });
    expect(await t.balance(A)).toBe(1000);
    expect(await t.balance(B)).toBe(690);
  });

  it("au-dessus du meneur mais de moins d'un incrément : battu, au plafond du meneur", async () => {
    const { A, B, a } = await aMene();

    expect(await t.placeBid(a, B, 305)).toMatchObject({ kind: "beaten", price: 300 });
    expect((await t.auction(a)).current_bidder_id).toBe(A);
    expect(await t.balance(B)).toBe(1000);
  });

  it("un dépôt battu exige quand même les fonds : on ne sonde pas à crédit", async () => {
    const { A, a } = await aMene();
    const pauvre = await t.createUser(50);

    await expect(t.placeBid(a, pauvre, 250)).rejects.toThrow();

    expect(await t.balance(pauvre)).toBe(50);
    expect(await t.auction(a)).toMatchObject({ current_bid: 100, current_bidder_id: A, bid_count: 1 });
  });

  it("chaque dépôt battu est tracé", async () => {
    const { A, B, a } = await aMene();
    await t.placeBid(a, B, 150);
    await t.placeBid(a, B, 200);

    expect(await t.bids(a)).toEqual([
      { bidder_id: A, amount: 100, kind: "bid" },
      { bidder_id: B, amount: 150, kind: "beaten" },
      { bidder_id: A, amount: 160, kind: "auto" },
      { bidder_id: B, amount: 200, kind: "beaten" },
      { bidder_id: A, amount: 210, kind: "auto" },
    ]);
    expect((await t.budgets(a)).filter((b) => b.status === "beaten")).toHaveLength(2);
  });

  it("la jumelle TypeScript donne la même issue que la base", async () => {
    for (const plafondB of [105, 109, 110, 250, 290, 295, 300, 305, 309, 310, 311, 500]) {
      const { B, a } = await aMene();
      const etat: EtatEnchere = {
        startingBid: 100, currentBid: 100, increment: 10, buyoutPrice: null,
        leader: { id: "A", max: 300 },
      };
      const attendu = resoudreBudget(etat, "B", plafondB);
      const r = await t.placeBid(a, B, plafondB);
      if ("refus" in attendu) {
        expect(r, `plafond ${plafondB}`).toMatchObject({ code: attendu.refus.code });
      } else {
        expect(r, `plafond ${plafondB}`).toMatchObject({ kind: attendu.issue.kind, price: attendu.issue.price });
      }
    }
  });
});

describe("le meneur relève son plafond", () => {
  it("seul le complément est débité, le prix ne bouge pas, rien dans l'historique", async () => {
    const { A, a } = await aMene();

    const r = await t.placeBid(a, A, 450);

    expect(r).toMatchObject({ kind: "raised", leading: true, price: 100, your_max: 450, gold_used: 150 });
    expect(await t.balance(A)).toBe(550);
    expect(await t.auction(a)).toMatchObject({ current_bid: 100, bid_count: 1 });
    expect(await t.budgets(a)).toMatchObject([{ max_amount: 450, gold_amount: 450, status: "active" }]);
  });

  it("le nouveau plafond défend bien : un rival à 400 est battu", async () => {
    const { A, B, a } = await aMene();
    await t.placeBid(a, A, 450);

    expect(await t.placeBid(a, B, 400)).toMatchObject({ kind: "beaten", price: 410 });
    expect((await t.auction(a)).current_bidder_id).toBe(A);
  });

  it("ne peut ni baisser ni redéposer le même plafond", async () => {
    const { A, a } = await aMene();

    expect(await t.placeBid(a, A, 300)).toMatchObject({ code: "not_raised", minimum: 301 });
    expect(await t.placeBid(a, A, 200)).toMatchObject({ code: "not_raised", minimum: 301 });
    expect(await t.balance(A)).toBe(700);
  });

  it("ne prolonge pas la vente, même dans les dernières secondes", async () => {
    const { A, a } = await aMene();
    await finDansSecondes(a, 5);

    expect(await t.placeBid(a, A, 450)).toMatchObject({ kind: "raised", extended: false });
    expect(await secondesRestantes(a)).toBeLessThan(6);
  });
});

describe("anti-sniping", () => {
  it("un dépôt battu dans les dernières secondes prolonge quand même", async () => {
    const { B, a } = await aMene();
    await finDansSecondes(a, 5);

    expect(await t.placeBid(a, B, 250)).toMatchObject({ kind: "beaten", extended: true });
    expect(await secondesRestantes(a)).toBeGreaterThan(28);
  });

  it("un dépôt irrecevable ne prolonge rien", async () => {
    const { B, a } = await aMene();
    await finDansSecondes(a, 5);

    expect(await t.placeBid(a, B, 105)).toMatchObject({ code: "too_low" });
    expect(await secondesRestantes(a)).toBeLessThan(6);
  });
});

describe("achat immédiat", () => {
  it("un plafond reste strictement sous le prix d'achat immédiat", async () => {
    const { B, a } = await aMene(400);

    expect(await t.placeBid(a, B, 400)).toMatchObject({ code: "reaches_buyout", maximum: 399 });
    expect(await t.placeBid(a, B, 450)).toMatchObject({ code: "reaches_buyout", maximum: 399 });
    expect(await t.balance(B)).toBe(1000);
    expect(await t.placeBid(a, B, 399)).toMatchObject({ kind: "leads", price: 310 });
  });

  it("un rival achète : le meneur récupère tout son plafond", async () => {
    const { A, B, a } = await aMene(400);

    expect(await t.placeBid(a, B, 400, true)).toMatchObject({ kind: "buyout", price: 400 });

    expect(await t.balance(A)).toBe(1000);
    expect(await t.balance(B)).toBe(600);
    expect(await t.auction(a)).toMatchObject({ status: "ended_sold", current_bid: 400, current_bidder_id: B });
    expect(await t.balance(vendeur)).toBe(380); // 400 − 5 %
  });

  it("le meneur achète lui-même : il paie le prix, pas prix + plafond", async () => {
    const A = await t.createUser(450);
    const a = await t.createAuction({ sellerId: vendeur, startingBid: 100, buyoutPrice: 400 });
    await t.placeBid(a, A, 300); // reste 150 : sans son plafond, il ne pourrait pas payer 400

    expect(await t.placeBid(a, A, 400, true)).toMatchObject({ kind: "buyout" });

    expect(await t.balance(A)).toBe(50);
    expect(await notifications(A, "auction_outbid")).toEqual([]);
    expect((await t.auction(a)).status).toBe("ended_sold");
  });

  it("reste possible quand le prix affiché frôle le prix d'achat", async () => {
    // Prix 390, incrément 10, achat à 400 : plus aucun plafond n'est recevable
    // (il faudrait 400, interdit). L'achat immédiat doit rester la sortie.
    const A = await t.createUser(1000);
    const B = await t.createUser(1000);
    const a = await t.createAuction({ sellerId: vendeur, startingBid: 100, buyoutPrice: 400 });
    await t.placeBid(a, A, 399);
    await t.placeBid(a, B, 380);
    expect((await t.auction(a)).current_bid).toBe(390);

    expect(await t.placeBid(a, B, 400, true)).toMatchObject({ kind: "buyout" });
    expect(await t.balance(A)).toBe(1000);
  });
});

describe("clôture", () => {
  it("le gagnant paie le prix affiché, le reste de son plafond lui revient", async () => {
    const { A, B, a } = await aMene();
    await t.placeBid(a, B, 250); // A tient, prix 260
    await t.expire(a);

    expect(await t.settle(a)).toMatchObject({ success: true, sold: true });

    expect(await t.balance(A)).toBe(740); // 1000 − 260
    expect(await t.balance(B)).toBe(1000);
    expect(await t.balance(vendeur)).toBe(247); // 260 − 5 %
    expect(await t.budgets(a)).toMatchObject([
      { bidder_id: A, status: "settled", kept_amount: 260, refunded_gold: 40 },
      { bidder_id: B, status: "beaten", kept_amount: 0, refunded_gold: 250 },
    ]);
    expect((await notifications(A, "auction_won"))[0]).toContain("Le reste de votre budget (40) vous a été rendu.");
  });

  it("aucun or n'est créé ni perdu sur une vente disputée", async () => {
    const A = await t.createUser(1000);
    const B = await t.createUser(1000);
    const C = await t.createUser(1000);
    const a = await t.createAuction({ sellerId: vendeur, startingBid: 100, commissionRate: 0 });
    await t.placeBid(a, A, 300);
    await t.placeBid(a, B, 250);
    await t.placeBid(a, C, 600);
    await t.placeBid(a, A, 500);
    await t.placeBid(a, C, 800);
    await t.placeBid(a, B, 700);
    await t.expire(a);
    await t.settle(a);

    const prix = (await t.auction(a)).current_bid!;
    expect(prix).toBe(710);
    const total = (await t.balance(A)) + (await t.balance(B)) + (await t.balance(C)) + (await t.balance(vendeur));
    expect(total).toBe(3000);
    expect(await t.balance(C)).toBe(1000 - prix);
    // Plus aucun plafond sous séquestre.
    expect((await t.budgets(a)).every((b) => b.closed_at !== null)).toBe(true);
  });
});

describe("crédits marché (ventes de la plateforme)", () => {
  it("clôture : les crédits paient d'abord, l'or est rendu en premier", async () => {
    const A = await t.createUser(300);
    const B = await t.createUser(1000);
    await grant(A, 200);
    const a = await t.createAuction({ sellerId: vendeur, sellerType: "admin", startingBid: 100 });
    expect(await t.placeBid(a, A, 500)).toMatchObject({ credits_used: 200, gold_used: 300 });
    await t.placeBid(a, B, 300); // A tient, prix 310
    await t.expire(a);
    await t.settle(a);

    // Prix 310 = 200 crédits + 110 or ; 190 or rendus.
    expect(await t.balance(A)).toBe(190);
    expect(await credits(A)).toBe(0);
  });

  it("clôture : s'il reste à rendre après l'or, ce sont des crédits, du dernier lot dépensé", async () => {
    const A = await t.createUser(50);
    const tot = await grant(A, 100, 5);
    const tard = await grant(A, 100, 30);
    const a = await t.createAuction({ sellerId: vendeur, sellerType: "admin", startingBid: 100 });
    await t.placeBid(a, A, 250); // 200 crédits + 50 or
    await t.expire(a);
    await t.settle(a);

    // Prix 100 : 150 à rendre = 50 or + 100 crédits, repris sur le lot tardif.
    expect(await t.balance(A)).toBe(50);
    expect(await credits(A)).toBe(100);
    const { rows } = await t.db.query<{ id: string; spent: number }>("SELECT id, spent FROM credit_grants");
    expect(rows.find((g) => g.id === tot)!.spent).toBe(100);
    expect(rows.find((g) => g.id === tard)!.spent).toBe(0);
  });

  it("relèvement : le complément prend les crédits disponibles d'abord", async () => {
    const A = await t.createUser(500);
    await grant(A, 50);
    const a = await t.createAuction({ sellerId: vendeur, sellerType: "admin", startingBid: 100 });
    await t.placeBid(a, A, 200); // 50 crédits + 150 or
    await grant(A, 30);

    expect(await t.placeBid(a, A, 300)).toMatchObject({ kind: "raised", credits_used: 30, gold_used: 70 });
    expect(await t.budgets(a)).toMatchObject([{ max_amount: 300, credits_amount: 80, gold_amount: 220 }]);

    // Dépassé : tout revient, crédits sur leurs lots.
    const B = await t.createUser(1000);
    await t.placeBid(a, B, 400);
    expect(await t.balance(A)).toBe(500);
    expect(await credits(A)).toBe(80);
  });
});

describe("le plafond reste secret", () => {
  it("n'apparaît ni dans la vente ni dans l'historique tant qu'il tient", async () => {
    const { B, a } = await aMene();
    await t.placeBid(a, B, 150);

    const { rows } = await t.db.query<{ doc: string }>(
      `SELECT (SELECT row_to_json(x)::text FROM auctions x WHERE x.id = $1)
           || (SELECT json_agg(row_to_json(b))::text FROM auction_bids b WHERE b.auction_id = $1) AS doc`, [a]);
    expect(rows[0].doc).not.toContain("300");
  });
});

describe("reprise d'une vente en cours à la migration", () => {
  it("le meneur d'avant reçoit un plafond égal à sa mise, sans double remboursement", async () => {
    const A = await t.createUser(1000);
    const B = await t.createUser(1000);
    const a = await t.createAuction({ sellerId: vendeur, startingBid: 100 });
    // État laissé par l'ancienne place_bid : mise de 200 débitée, portée par
    // la ligne d'historique.
    await t.db.query("SELECT adjust_wallet_balance($1, -200, 'auction_escrow', 'Bid escrow for auction', '{}'::jsonb, NULL)", [A]);
    const { rows } = await t.db.query<{ id: string }>(
      `INSERT INTO auction_bids (auction_id, bidder_id, amount, gold_amount, credits_amount)
       VALUES ($1, $2, 200, 200, 0) RETURNING id`, [a, A]);
    await t.db.query("UPDATE auctions SET current_bid = 200, current_bidder_id = $2, bid_count = 1 WHERE id = $1", [a, A]);

    const { readFileSync } = await import("node:fs");
    const migration = readFileSync("supabase-migration-encheres-budget.sql", "utf8");
    await t.db.exec(migration);
    await t.db.exec(migration); // rejouable

    expect(await t.budgets(a)).toMatchObject([{ bidder_id: A, max_amount: 200, gold_amount: 200, status: "active" }]);

    // Un rival passe : A récupère ses 200, une seule fois.
    expect(await t.placeBid(a, B, 300)).toMatchObject({ kind: "leads", price: 210 });
    await t.db.query("SELECT refund_bid($1)", [rows[0].id]);
    expect(await t.balance(A)).toBe(1000);
  });
});
