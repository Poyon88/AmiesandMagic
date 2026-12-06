// POST /api/checkout/subscription — souscription à l'abonnement mensuel.
//
// Ouvre une session Checkout en mode abonnement. Le client n'envoie AUCUN
// montant ni contenu : le prix vient du `price_id` serveur, le lot de
// src/lib/payments/config.ts.
//
// ⚠️ Cette route ne distribue rien et n'enregistre aucun paiement. Le lot du
// mois n'arrive qu'à la réception du webhook `invoice.paid`, pour le premier
// mois comme pour les renouvellements (cf. subscription-webhook.ts).
import { NextResponse } from "next/server";
import { SUBSCRIPTION, requirePriceId, CHECKOUT_EXPIRY_MINUTES } from "@/lib/payments/config";
import { getStripe, getAuthUser, getAdminClient, ensureStripeCustomer, siteUrl } from "@/lib/payments/stripe";
import { gateFeature, requireAdult } from "@/lib/geo/rules";
import { requireWithdrawalWaiver } from "@/lib/payments/retractation";
import { editionMonth, liveSubscription, publishedEdition } from "@/lib/payments/subscription";

export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: "Non authentifié" }, { status: 401 });

  const body = await request.json().catch(() => ({}));

  // Le lot contient de l'or ET des tickets : l'abonnement n'est vendu que là
  // où les deux sont ouverts. Les deux gardes AVANT tout appel à Stripe.
  const geo = await gateFeature(request, "gold_purchases");
  if (geo.error) return geo.error;
  if (!geo.rules.tickets) {
    return NextResponse.json(
      { error: "Cette fonction n'est pas encore disponible dans votre pays.", code: "country_restricted", country: geo.country },
      { status: 403 },
    );
  }

  const supabase = getAdminClient();
  const adult = await requireAdult(supabase, user.id, geo.rules);
  if (adult.error) return adult.error;

  // Accord exprès sur la livraison immédiate de chaque lot, donné à la
  // souscription. Sans lui, aucune session Stripe ne s'ouvre.
  const waiver = requireWithdrawalWaiver(request, body, geo.country);
  if (waiver.error) return waiver.error;

  // Un seul abonnement en cours par joueur.
  if (await liveSubscription(supabase, user.id)) {
    return NextResponse.json({ error: "Vous êtes déjà abonné.", code: "already_subscribed" }, { status: 409 });
  }

  // Pas de vente sans édition publiée pour le mois : on ne fait pas payer un
  // lot dont une partie n'existe pas encore.
  if (!(await publishedEdition(supabase, editionMonth()))) {
    return NextResponse.json({ error: "L'abonnement n'est pas disponible pour le moment.", code: "no_edition" }, { status: 503 });
  }

  let priceId: string;
  try {
    priceId = requirePriceId(SUBSCRIPTION.priceEnvVar);
  } catch (e) {
    console.error("[checkout/subscription] configuration", e);
    return NextResponse.json({ error: "Boutique indisponible" }, { status: 503 });
  }

  const stripe = getStripe();
  const customerId = await ensureStripeCustomer(supabase, user.id, user.email);
  const base = siteUrl(request);

  const conformite = {
    request_country: geo.country,
    min_age: String(geo.rules.min_age),
    adult_declared_at: adult.declaredAt,
    ...waiver.metadata,
  };

  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer: customerId,
    line_items: [{ price: priceId, quantity: 1 }],
    client_reference_id: user.id,
    metadata: { user_id: user.id, type: "subscription", ...conformite },
    // Mêmes informations sur l'ABONNEMENT lui-même : chaque facture mensuelle
    // les retrouve (langue de l'e-mail, date de l'accord).
    subscription_data: { metadata: { user_id: user.id, type: "subscription", ...conformite } },
    billing_address_collection: "required",
    customer_update: { address: "auto" },
    expires_at: Math.floor(Date.now() / 1000) + CHECKOUT_EXPIRY_MINUTES * 60,
    success_url: `${base}/compte/abonnement?bienvenue=1`,
    cancel_url: `${base}/boutique`,
  });

  return NextResponse.json({ url: session.url, session_id: session.id });
}
