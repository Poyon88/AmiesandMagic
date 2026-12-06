// POST /api/stripe/webhook — LA SOURCE DE VÉRITÉ DES PAIEMENTS.
//
// Rien n'est crédité ni inscrit ailleurs qu'ici. La redirection de succès
// (/paiement/succes) ne fait qu'AFFICHER un état : elle peut ne jamais arriver
// (onglet fermé, réseau coupé) et elle peut être forgée par n'importe qui.
//
// Trois exigences, dans l'ordre :
//
//   1. SIGNATURE. Le corps est vérifié par `stripe.webhooks.constructEvent`
//      avant toute lecture. Sans cela, n'importe qui crédite n'importe qui.
//   2. CORPS BRUT. La signature porte sur les octets exacts. `request.json()`
//      les reformaterait et invaliderait la vérification — d'où `request.text()`.
//   3. IDEMPOTENCE. Stripe redélivre. Tout l'effet de bord vit dans des
//      fonctions PL/pgSQL gardées par le statut du paiement : un rejeu ne
//      touche aucune ligne. Voir supabase-migration-stripe-payments.sql.
//
// Code de retour : 200 dès que l'événement est traité OU sans objet pour nous.
// 500 uniquement sur échec réel, pour que Stripe retente. Un 500 sur un
// événement déjà traité déclencherait des retentatives sans fin.
import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { getStripe, getAdminClient } from "@/lib/payments/stripe";
import { sendPurchaseConfirmation } from "@/lib/payments/confirmation-email";
import {
  cancelAfterRefund, handleInvoicePaid, handleInvoicePaymentFailed, handleSubscriptionChange,
} from "@/lib/payments/subscription-webhook";

// Corps brut obligatoire : ce handler ne doit jamais être servi depuis un cache.
export const dynamic = "force-dynamic";

interface WebhookOutcome {
  status: string;
  reason?: string;
  payment_id?: string;
  // Ce que la base a fait de l'achat : une partie a pu éponger une dette.
  gold?: { credited: number; debt_absorbed: number };
  tickets?: { granted: number; debt_absorbed: number };
  /** Reprise d'un paiement d'abonnement : l'abonnement à résilier chez Stripe. */
  stripe_subscription_id?: string | null;
}

const idOf = (v: string | { id: string } | null | undefined): string | null =>
  typeof v === "string" ? v : v?.id ?? null;

/** Reprise d'un paiement remboursé ou perdu en litige — même chemin pour les
 *  deux. Pour un abonnement, la base termine l'abonnement ; on le résilie
 *  ensuite chez Stripe. */
async function reprendre(stripe: Stripe, supabase: ReturnType<typeof getAdminClient>, intentId: string): Promise<string> {
  const { data, error } = await supabase.rpc("apply_charge_refunded", { p_payment_intent_id: intentId });
  if (error) throw error;
  const outcome = data as WebhookOutcome;
  if (outcome.status === "refunded") await cancelAfterRefund(stripe, outcome.stripe_subscription_id);
  return outcome.status;
}

export async function POST(request: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) {
    console.error("[stripe/webhook] STRIPE_WEBHOOK_SECRET absent");
    return NextResponse.json({ error: "Webhook non configuré" }, { status: 500 });
  }

  const signature = request.headers.get("stripe-signature");
  if (!signature) return NextResponse.json({ error: "Signature absente" }, { status: 400 });

  // ⚠️ `.text()` et non `.json()` — cf. point 2 de l'en-tête.
  const raw = await request.text();

  const stripe = getStripe();
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(raw, signature, secret);
  } catch (err) {
    // Signature invalide : 400, et surtout AUCUN effet en base. On ne logue pas
    // le corps — il vient d'un émetteur non authentifié.
    console.warn("[stripe/webhook] signature invalide :", (err as Error).message);
    return NextResponse.json({ error: "Signature invalide" }, { status: 400 });
  }

  const supabase = getAdminClient();

  try {
    switch (event.type) {
      // `async_payment_succeeded` : moyen de paiement différé (virement,
      // prélèvement…) dont les fonds viennent d'arriver. Même chemin de crédit
      // que `completed` — l'idempotence est portée par la fonction PL/pgSQL.
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded": {
        const session = event.data.object as Stripe.Checkout.Session;

        // « Complétée » ne veut pas dire « payée » : avec un moyen de paiement
        // différé, la session se termine en `unpaid` et l'argent n'arrive
        // (ou pas) que plus tard. On ne crédite que sur `paid` ; le paiement
        // reste `pending` et sera crédité par `async_payment_succeeded`.
        if (session.payment_status !== "paid") {
          console.info("[stripe/webhook] session non payée, aucun crédit", session.id, event.type, session.payment_status);
          break;
        }

        const { data, error } = await supabase.rpc("apply_checkout_completed", {
          p_session_id: session.id,
          p_payment_intent_id: typeof session.payment_intent === "string"
            ? session.payment_intent : session.payment_intent?.id ?? null,
          p_amount_cents: session.amount_total ?? 0,
          p_currency: session.currency ?? "eur",
          // Pays fourni par Stripe. Conservé pour le futur chantier TVA/OSS ;
          // aucune règle métier ne s'y adosse aujourd'hui.
          p_country: session.customer_details?.address?.country ?? null,
        });
        if (error) throw error;

        const outcome = data as WebhookOutcome;
        console.info("[stripe/webhook] completed", session.id, outcome.status, outcome.reason ?? "");

        // Place perdue pendant le paiement : l'argent a bien été pris, on le
        // rend. Le `charge.refunded` qui suivra passera le paiement en
        // `refunded` — on ne le fait pas ici, pour garder une seule écriture
        // par événement.
        if (outcome.status === "refund_needed") {
          await refundSession(stripe, session, outcome.reason ?? "unavailable");
        }

        // Confirmation par email, avec le rappel de l'accord sur le crédit
        // immédiat. Seulement au PREMIER crédit : un rejeu rend `duplicate`.
        // Ne lève jamais — le crédit est fait, l'email ne doit pas le défaire.
        if (outcome.status === "credited") {
          await sendPurchaseConfirmation({
            to: session.customer_details?.email,
            locale: session.metadata?.locale,
            waiverAt: session.metadata?.withdrawal_waiver_at,
            amountCents: session.amount_total ?? 0,
            currency: session.currency ?? "eur",
            // Ce que le joueur a ACHETÉ, dette épongée comprise.
            gold: outcome.gold ? outcome.gold.credited + outcome.gold.debt_absorbed : undefined,
            tickets: outcome.tickets ? outcome.tickets.granted + outcome.tickets.debt_absorbed : undefined,
            sessionId: session.id,
          });
        }
        break;
      }

      case "checkout.session.expired": {
        const session = event.data.object as Stripe.Checkout.Session;
        const { data, error } = await supabase.rpc("apply_checkout_expired", {
          p_session_id: session.id,
        });
        if (error) throw error;
        console.info("[stripe/webhook] expired", session.id, (data as WebhookOutcome).status);
        break;
      }

      case "charge.refunded": {
        const charge = event.data.object as Stripe.Charge;
        const intentId = typeof charge.payment_intent === "string"
          ? charge.payment_intent : charge.payment_intent?.id ?? null;
        if (!intentId) {
          console.warn("[stripe/webhook] charge.refunded sans payment_intent", charge.id);
          break;
        }
        console.info("[stripe/webhook] refunded", intentId, await reprendre(stripe, supabase, intentId));
        break;
      }

      // Litige perdu : les fonds sont repris par la banque sans `charge.refunded`.
      // Même reprise qu'un remboursement.
      case "charge.dispute.funds_withdrawn": {
        const dispute = event.data.object as Stripe.Dispute;
        const intentId = idOf(dispute.payment_intent);
        if (!intentId) {
          console.warn("[stripe/webhook] litige sans payment_intent", dispute.id);
          break;
        }
        console.info("[stripe/webhook] litige", intentId, await reprendre(stripe, supabase, intentId));
        break;
      }

      // ── Abonnement mensuel ────────────────────────────────────────────────
      // Le lot du mois, à la souscription comme à chaque échéance.
      case "invoice.paid": {
        const invoice = event.data.object as Stripe.Invoice;
        console.info("[stripe/webhook] invoice.paid", invoice.id, await handleInvoicePaid(stripe, supabase, invoice.id));
        break;
      }

      case "invoice.payment_failed": {
        const invoice = event.data.object as Stripe.Invoice;
        console.info("[stripe/webhook] invoice.payment_failed", invoice.id,
          await handleInvoicePaymentFailed(supabase, invoice.id, idOf(invoice.customer)));
        break;
      }

      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted": {
        const sub = event.data.object as Stripe.Subscription;
        console.info("[stripe/webhook]", event.type, sub.id, await handleSubscriptionChange(stripe, supabase, sub.id));
        break;
      }

      default:
        // Tout le reste : accusé de réception sans action. On journalise le type
        // pour savoir ce que Stripe nous envoie réellement, sans jamais rien
        // écrire à l'aveugle.
        console.info("[stripe/webhook] type ignoré :", event.type);
    }
  } catch (err) {
    // Échec RÉEL du traitement → 500, pour que Stripe retente. Les fonctions
    // étant idempotentes, une retentative est sans danger.
    console.error("[stripe/webhook] échec du traitement", event.type, err);
    return NextResponse.json({ error: "Traitement en échec" }, { status: 500 });
  }

  return NextResponse.json({ received: true });
}

/** Remboursement automatique d'une session dont la contrepartie n'est plus
 *  disponible (tournoi rempli ou fermé pendant le paiement). */
async function refundSession(stripe: Stripe, session: Stripe.Checkout.Session, reason: string) {
  const intentId = typeof session.payment_intent === "string"
    ? session.payment_intent : session.payment_intent?.id;
  if (!intentId) {
    console.error("[stripe/webhook] remboursement impossible, aucun payment_intent", session.id, reason);
    return;
  }
  await stripe.refunds.create({
    payment_intent: intentId,
    // `metadata` et non `reason` : les motifs Stripe sont une énumération
    // fermée (duplicate / fraudulent / requested_by_customer) où aucun ne
    // décrit « la place a été prise pendant le paiement ».
    metadata: { auto_refund_reason: reason, checkout_session: session.id },
  });
  console.warn("[stripe/webhook] remboursement automatique", session.id, reason);
}
