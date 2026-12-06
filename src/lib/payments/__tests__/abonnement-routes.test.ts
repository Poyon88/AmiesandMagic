// Abonnement mensuel — routes exécutées pour de bon, Stripe et Supabase
// doublés. Ce qu'on éprouve : qui peut ouvrir une souscription, ce que porte la
// session, et quel événement Stripe appelle quelle fonction de la base. Le
// PL/pgSQL lui-même est couvert par abonnement.test.ts.
import { beforeEach, describe, expect, it, vi } from "vitest";

const sessionsCreate = vi.fn();
const invoicesRetrieve = vi.fn();
const subscriptionsRetrieve = vi.fn();
const subscriptionsCancel = vi.fn();
const rpc = vi.fn();
const inserts: { table: string; row: Record<string, unknown> }[] = [];

let rules: Record<string, unknown>[] = [];
let profile: Record<string, unknown> | null = null;
let abonnementEnCours: Record<string, unknown> | null = null;
let editionPubliee: Record<string, unknown> | null = null;
let nextEvent: unknown;

/** Requête Supabase chaînable : chaque filtre se rend lui-même, la lecture
 *  finale rend la ligne prévue pour la table. */
function requete(table: string) {
  const ligne = () =>
    table === "profiles" ? profile
    : table === "subscriptions" ? abonnementEnCours
    : table === "subscription_editions" ? editionPubliee
    : table === "stripe_customers" ? { user_id: "user-1", stripe_customer_id: "cus_1" }
    : null;
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "is", "in", "not", "order", "limit", "contains"]) q[m] = () => q;
  q.maybeSingle = async () => ({ data: ligne() });
  q.then = (ok: (v: { data: unknown[] }) => unknown) => ok({ data: [] });
  q.insert = async (row: Record<string, unknown>) => { inserts.push({ table, row }); return { error: null }; };
  return q;
}
const supabase = { from: requete, rpc };

vi.mock("@/lib/payments/stripe", () => ({
  getStripe: () => ({
    checkout: { sessions: { create: sessionsCreate } },
    webhooks: { constructEvent: () => nextEvent },
    invoices: { retrieve: invoicesRetrieve },
    subscriptions: { retrieve: subscriptionsRetrieve, cancel: subscriptionsCancel },
  }),
  getAuthUser: async () => ({ id: "user-1", email: "joueur@example.test" }),
  getAdminClient: () => supabase,
  ensureStripeCustomer: async () => "cus_1",
  siteUrl: () => "http://localhost",
}));
vi.mock("@/lib/admin/requireAdmin", () => ({
  getAdminClient: () => ({ from: () => ({ select: async () => ({ data: rules, error: null }) }) }),
}));
vi.mock("@/lib/payments/confirmation-email", () => ({ sendPurchaseConfirmation: vi.fn() }));

import { POST as souscrire } from "@/app/api/checkout/subscription/route";
import { POST as webhook } from "@/app/api/stripe/webhook/route";
import { clearCountryRulesCache } from "@/lib/geo/rules";
import { sendPurchaseConfirmation } from "@/lib/payments/confirmation-email";

const regle = (code: string, over = {}) => ({
  country_code: code, gold_purchases: true, tickets: true, auctions: true, cash_prizes: true, min_age: 18, ...over,
});

const demander = (pays: string, accord = true) =>
  souscrire(new Request("http://localhost/api/checkout/subscription", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-vercel-ip-country": pays },
    body: JSON.stringify(accord ? { withdrawal_waiver: true } : {}),
  }));

function recevoir(type: string, object: Record<string, unknown>) {
  nextEvent = { type, data: { object } };
  return webhook(new Request("http://localhost/api/stripe/webhook", {
    method: "POST", headers: { "stripe-signature": "t=1,v1=x" }, body: "{}",
  }));
}

const facture = (over: Record<string, unknown> = {}) => ({
  id: "in_1",
  billing_reason: "subscription_cycle",
  customer: "cus_1",
  customer_email: "joueur@example.test",
  customer_address: { country: "FR" },
  amount_paid: 1499,
  currency: "eur",
  parent: { subscription_details: { subscription: "sub_1", metadata: { locale: "fr", withdrawal_waiver_at: "2027-01-01T10:00:00Z" } } },
  payments: { data: [{ payment: { type: "payment_intent", payment_intent: "pi_1" } }] },
  ...over,
});

beforeEach(() => {
  process.env.STRIPE_PRICE_SUBSCRIPTION = "price_sub";
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_test";
  clearCountryRulesCache();
  rules = [
    regle("ZZ", { gold_purchases: false, tickets: false, cash_prizes: false }),
    regle("LU"),
    regle("BE", { tickets: false, cash_prizes: false }),
  ];
  profile = { adult_declared_at: "2026-11-13T10:00:00Z", adult_declared_min_age: 18 };
  abonnementEnCours = null;
  editionPubliee = { month: "2027-01-01", published_at: "2026-12-20T10:00:00Z" };
  inserts.length = 0;
  for (const f of [sessionsCreate, invoicesRetrieve, subscriptionsRetrieve, subscriptionsCancel, rpc]) f.mockReset();
  sessionsCreate.mockResolvedValue({ id: "cs_1", url: "https://checkout.stripe.test/cs_1" });
  vi.mocked(sendPurchaseConfirmation).mockReset();
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("souscription", () => {
  it("ouvre une session en mode abonnement, au prix serveur, avec la conformité sur l'abonnement", async () => {
    const res = await demander("LU");
    expect(res.status).toBe(200);
    const params = sessionsCreate.mock.calls[0][0];
    expect(params.mode).toBe("subscription");
    expect(params.line_items).toEqual([{ price: "price_sub", quantity: 1 }]);
    expect(params.subscription_data.metadata).toMatchObject({
      user_id: "user-1", request_country: "LU", min_age: "18", locale: expect.any(String),
      withdrawal_waiver_at: expect.any(String),
    });
    expect(params.billing_address_collection).toBe("required");
  });

  it("n'enregistre AUCUN paiement : le lot ne vient que du webhook", async () => {
    await demander("LU");
    expect(inserts).toEqual([]);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("Belgique (tickets fermés) et pays hors liste ⇒ 403, aucune session", async () => {
    for (const pays of ["BE", "US"]) {
      const res = await demander(pays);
      expect(res.status).toBe(403);
      expect((await res.json()).code).toBe("country_restricted");
    }
    expect(sessionsCreate).not.toHaveBeenCalled();
  });

  it("majorité non déclarée ⇒ 403 ; sans accord de rétractation ⇒ 400", async () => {
    expect((await demander("LU", false)).status).toBe(400);
    profile = { adult_declared_at: null, adult_declared_min_age: null };
    expect((await demander("LU")).status).toBe(403);
    expect(sessionsCreate).not.toHaveBeenCalled();
  });

  it("déjà abonné ⇒ 409, pas de second abonnement", async () => {
    abonnementEnCours = { id: "s1", status: "active" };
    const res = await demander("LU");
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("already_subscribed");
    expect(sessionsCreate).not.toHaveBeenCalled();
  });

  it("édition du mois non publiée ⇒ 503, on ne vend pas un lot incomplet", async () => {
    editionPubliee = null;
    const res = await demander("LU");
    expect(res.status).toBe(503);
    expect((await res.json()).code).toBe("no_edition");
    expect(sessionsCreate).not.toHaveBeenCalled();
  });
});

describe("webhook — facture payée", () => {
  it("livre le lot avec le contenu de la configuration serveur", async () => {
    invoicesRetrieve.mockResolvedValue(facture());
    rpc.mockResolvedValue({ data: { status: "delivered", user_id: "user-1", gold_amount: 50, edition: "delivered" }, error: null });

    expect((await recevoir("invoice.paid", { id: "in_1" })).status).toBe(200);
    expect(invoicesRetrieve).toHaveBeenCalledWith("in_1", { expand: ["payments"] });
    expect(rpc).toHaveBeenCalledWith("apply_subscription_invoice_paid", {
      p_invoice_id: "in_1", p_stripe_subscription_id: "sub_1", p_stripe_customer_id: "cus_1",
      p_payment_intent_id: "pi_1", p_amount_cents: 1499, p_currency: "eur", p_country: "FR",
      p_tickets: 4, p_gold_base: 50, p_gold_step: 10, p_ticket_valid_days: 365,
    });
    expect(inserts.map((i) => i.row.type)).toEqual(["subscription_delivered"]);
    expect(sendPurchaseConfirmation).toHaveBeenCalledWith(expect.objectContaining({
      subscription: { gold: 50, tickets: 4 }, sessionId: "in_1", locale: "fr",
    }));
  });

  it("REJEU : ni notification ni e-mail en double", async () => {
    invoicesRetrieve.mockResolvedValue(facture());
    rpc.mockResolvedValue({ data: { status: "duplicate" }, error: null });
    await recevoir("invoice.paid", { id: "in_1" });
    expect(inserts).toEqual([]);
    expect(sendPurchaseConfirmation).not.toHaveBeenCalled();
  });

  it.each([
    ["sans abonnement", { parent: null }],
    ["de régularisation", { billing_reason: "subscription_update" }],
  ])("une facture %s ne donne aucun lot", async (_nom, over) => {
    invoicesRetrieve.mockResolvedValue(facture(over));
    expect((await recevoir("invoice.paid", { id: "in_1" })).status).toBe(200);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("échec en base ⇒ 500, pour que Stripe retente", async () => {
    invoicesRetrieve.mockResolvedValue(facture());
    rpc.mockResolvedValue({ data: null, error: new Error("boom") });
    expect((await recevoir("invoice.paid", { id: "in_1" })).status).toBe(500);
  });
});

describe("webhook — vie de l'abonnement", () => {
  it("recopie l'état Stripe, fin de période lue sur la ligne d'abonnement", async () => {
    subscriptionsRetrieve.mockResolvedValue({
      id: "sub_1", customer: "cus_1", status: "past_due", cancel_at_period_end: true, ended_at: null,
      items: { data: [{ current_period_end: 1800000000 }] },
    });
    rpc.mockResolvedValue({ data: { status: "synced" }, error: null });
    await recevoir("customer.subscription.updated", { id: "sub_1" });
    expect(rpc).toHaveBeenCalledWith("sync_subscription_status", {
      p_stripe_subscription_id: "sub_1", p_stripe_customer_id: "cus_1", p_status: "past_due",
      p_current_period_end: new Date(1800000000 * 1000).toISOString(),
      p_cancel_at_period_end: true, p_ended_at: null,
    });
  });

  it("prélèvement refusé ⇒ le joueur est prévenu, rien n'est repris", async () => {
    await recevoir("invoice.payment_failed", { id: "in_2", customer: "cus_1" });
    expect(inserts.map((i) => i.row.type)).toEqual(["subscription_payment_failed"]);
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["charge.refunded", { id: "ch_1", payment_intent: "pi_1" }],
    ["charge.dispute.funds_withdrawn", { id: "dp_1", payment_intent: "pi_1" }],
  ])("%s sur un mois d'abonnement ⇒ reprise, puis résiliation chez Stripe", async (type, object) => {
    rpc.mockResolvedValue({ data: { status: "refunded", stripe_subscription_id: "sub_1" }, error: null });
    expect((await recevoir(type, object)).status).toBe(200);
    expect(rpc).toHaveBeenCalledWith("apply_charge_refunded", { p_payment_intent_id: "pi_1" });
    expect(subscriptionsCancel).toHaveBeenCalledWith("sub_1");
  });

  it("remboursement d'un autre achat, ou rejeu : aucune résiliation", async () => {
    rpc.mockResolvedValue({ data: { status: "refunded" }, error: null });
    await recevoir("charge.refunded", { id: "ch_1", payment_intent: "pi_1" });
    rpc.mockResolvedValue({ data: { status: "duplicate", stripe_subscription_id: "sub_1" }, error: null });
    await recevoir("charge.refunded", { id: "ch_1", payment_intent: "pi_1" });
    expect(subscriptionsCancel).not.toHaveBeenCalled();
  });
});
