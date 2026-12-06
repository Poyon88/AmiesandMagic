// POST /api/account/subscription/portal — ouvre le portail client Stripe.
//
// C'est là que le joueur résilie son abonnement ou change de moyen de
// paiement : aucune donnée de carte ni aucune résiliation ne passe par nous.
// L'état qui en résulte nous revient par le webhook (`customer.subscription.*`).
import { NextResponse } from "next/server";
import { getStripe, getAuthUser, getAdminClient, siteUrl } from "@/lib/payments/stripe";

export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: "Non authentifié" }, { status: 401 });

  const supabase = getAdminClient();
  const { data } = await supabase
    .from("stripe_customers")
    .select("stripe_customer_id")
    .eq("user_id", user.id)
    .maybeSingle();
  if (!data?.stripe_customer_id) {
    return NextResponse.json({ error: "Aucun abonnement à gérer.", code: "no_customer" }, { status: 404 });
  }

  try {
    const session = await getStripe().billingPortal.sessions.create({
      customer: data.stripe_customer_id,
      return_url: `${siteUrl(request)}/compte/abonnement`,
    });
    return NextResponse.json({ url: session.url });
  } catch (e) {
    console.error("[account/subscription/portal] ouverture du portail", e);
    return NextResponse.json({ error: "Portail indisponible" }, { status: 503 });
  }
}
