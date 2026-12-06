// Abonnement mensuel — traitement des événements Stripe.
//
// Appelé par le webhook, APRÈS vérification de la signature. Trois principes :
//
//   1. On ne se fie pas à la FORME de l'objet reçu : elle dépend de la version
//      d'API réglée sur l'endpoint. On relit la facture ou l'abonnement chez
//      Stripe par son identifiant, avec la version du SDK.
//   2. Le joueur est retrouvé par son CLIENT Stripe (table stripe_customers),
//      jamais par une donnée venue du navigateur.
//   3. Tout effet de bord vit dans les fonctions PL/pgSQL idempotentes de
//      supabase-migration-abonnement.sql : rejouer un événement ne redonne rien.
import type Stripe from "stripe";
import type { SupabaseClient } from "@supabase/supabase-js";
import { SUBSCRIPTION, TICKET_VALIDITY_DAYS } from "./config";
import { sendPurchaseConfirmation } from "./confirmation-email";

/** Factures qui valent un lot : la souscription et chaque échéance mensuelle.
 *  Une facture de régularisation ou manuelle n'en donne pas. */
const BILLING_REASONS = ["subscription_create", "subscription_cycle"];

const idOf = (v: string | { id: string } | null | undefined): string | null =>
  typeof v === "string" ? v : v?.id ?? null;
const toIso = (unix: number | null | undefined): string | null =>
  unix ? new Date(unix * 1000).toISOString() : null;

interface LotOutcome {
  status: string;
  user_id?: string;
  payment_id?: string;
  month_index?: number;
  gold_amount?: number;
  edition?: "delivered" | "pending" | "none";
  edition_month?: string | null;
}

/** `invoice.paid` : livre le lot du mois. */
export async function handleInvoicePaid(stripe: Stripe, supabase: SupabaseClient, invoiceId: string): Promise<string> {
  const invoice = await stripe.invoices.retrieve(invoiceId, { expand: ["payments"] });

  const details = invoice.parent?.subscription_details;
  const subscriptionId = idOf(details?.subscription);
  if (!subscriptionId || !BILLING_REASONS.includes(invoice.billing_reason ?? "")) return "ignored";

  const customerId = idOf(invoice.customer);
  if (!customerId) return "ignored";

  // Le PaymentIntent relie le paiement à un futur `charge.refunded`.
  const intent = invoice.payments?.data
    .map((p) => idOf(p.payment.payment_intent))
    .find((id): id is string => !!id) ?? null;

  const { data, error } = await supabase.rpc("apply_subscription_invoice_paid", {
    p_invoice_id: invoice.id,
    p_stripe_subscription_id: subscriptionId,
    p_stripe_customer_id: customerId,
    p_payment_intent_id: intent,
    p_amount_cents: invoice.amount_paid ?? 0,
    p_currency: invoice.currency ?? "eur",
    p_country: invoice.customer_address?.country ?? null,
    p_tickets: SUBSCRIPTION.tickets,
    p_gold_base: SUBSCRIPTION.goldBase,
    p_gold_step: SUBSCRIPTION.goldStep,
    p_ticket_valid_days: TICKET_VALIDITY_DAYS,
  });
  if (error) throw error;

  const lot = data as LotOutcome;
  if (lot.status !== "delivered" || !lot.user_id) return lot.status;

  // Seulement au PREMIER passage : un rejeu rend `duplicate`.
  await notify(supabase, lot.user_id, "subscription_delivered", "Votre lot du mois est arrivé",
    lot.edition === "pending"
      ? `${lot.gold_amount} pièces d'or et ${SUBSCRIPTION.tickets} tickets de tournoi ont été crédités. L'édition du mois vous sera livrée dès sa sortie.`
      : `${lot.gold_amount} pièces d'or et ${SUBSCRIPTION.tickets} tickets de tournoi ont été crédités${lot.edition === "delivered" ? ", et l'édition du mois a rejoint votre collection" : ""}.`,
    { payment_id: lot.payment_id, month_index: lot.month_index, edition: lot.edition, edition_month: lot.edition_month });

  await sendPurchaseConfirmation({
    to: invoice.customer_email,
    locale: details?.metadata?.locale,
    waiverAt: details?.metadata?.withdrawal_waiver_at,
    amountCents: invoice.amount_paid ?? 0,
    currency: invoice.currency ?? "eur",
    subscription: { gold: lot.gold_amount ?? 0, tickets: SUBSCRIPTION.tickets },
    sessionId: invoice.id,
  });
  return "delivered";
}

/** `customer.subscription.updated|deleted` : recopie l'état de l'abonnement. */
export async function handleSubscriptionChange(stripe: Stripe, supabase: SupabaseClient, subscriptionId: string): Promise<string> {
  const sub = await stripe.subscriptions.retrieve(subscriptionId);
  const customerId = idOf(sub.customer);
  if (!customerId) return "ignored";

  const { data, error } = await supabase.rpc("sync_subscription_status", {
    p_stripe_subscription_id: sub.id,
    p_stripe_customer_id: customerId,
    p_status: sub.status,
    p_current_period_end: toIso(sub.items.data[0]?.current_period_end),
    p_cancel_at_period_end: sub.cancel_at_period_end,
    p_ended_at: toIso(sub.ended_at),
  });
  if (error) throw error;
  return (data as { status: string }).status;
}

/** `invoice.payment_failed` : prévient le joueur, une fois par facture. Stripe
 *  relance de lui-même ; l'abonnement et l'ancienneté tiennent pendant ce temps. */
export async function handleInvoicePaymentFailed(supabase: SupabaseClient, invoiceId: string, customerId: string | null): Promise<string> {
  if (!customerId) return "ignored";
  const { data: customer } = await supabase
    .from("stripe_customers").select("user_id").eq("stripe_customer_id", customerId).maybeSingle();
  if (!customer?.user_id) return "unknown_customer";

  const { data: deja } = await supabase
    .from("notifications").select("id")
    .eq("user_id", customer.user_id).eq("type", "subscription_payment_failed")
    .contains("metadata", { invoice_id: invoiceId }).limit(1);
  if (deja && deja.length > 0) return "duplicate";

  await notify(supabase, customer.user_id, "subscription_payment_failed", "Paiement de l'abonnement refusé",
    "Le prélèvement de votre abonnement a été refusé. Mettez à jour votre moyen de paiement depuis « Mon abonnement » : une nouvelle tentative sera faite automatiquement, et votre ancienneté est conservée d'ici là.",
    { invoice_id: invoiceId });
  return "notified";
}

/** Après la reprise d'un lot (remboursement ou litige perdu) : l'abonnement est
 *  déjà terminé en base, on le résilie chez Stripe pour qu'il ne prélève plus. */
export async function cancelAfterRefund(stripe: Stripe, subscriptionId: string | null | undefined): Promise<void> {
  if (!subscriptionId) return;
  try {
    await stripe.subscriptions.cancel(subscriptionId);
  } catch (e) {
    // Déjà résilié, le plus souvent. La base fait foi sur l'ancienneté ; on
    // journalise pour pouvoir résilier à la main si le prélèvement continuait.
    console.error("[stripe/webhook] résiliation après reprise impossible", subscriptionId, e);
  }
}

async function notify(
  supabase: SupabaseClient, userId: string, type: string, title: string, message: string, metadata: Record<string, unknown>,
) {
  const { error } = await supabase.from("notifications").insert({ user_id: userId, type, title, message, metadata });
  // Une notification manquée ne doit ni annuler un lot livré ni faire rejouer
  // l'événement.
  if (error) console.error("[abonnement] notification non enregistrée", type, error.message);
}
