// GET /api/cron/subscription-edition-check — veille sur les éditions de
// l'abonnement (voir vercel.json). Vercel envoie `Authorization: Bearer CRON_SECRET`.
//
// Les abonnés sont prélevés à leur date anniversaire : dès le 1er du mois, des
// lots partent. Si l'édition n'est pas publiée, elle leur reste due. Cette
// route prévient les admins, une fois par jour :
//   * tant que l'édition du mois EN COURS n'est pas publiée ;
//   * à partir de J-7, tant que celle du mois SUIVANT ne l'est pas.
import { NextResponse } from "next/server";
import { getAdminClient } from "@/lib/admin/requireAdmin";
import { editionMonth, nextEditionMonth } from "@/lib/payments/subscription";

/** Jours d'avance à partir desquels l'édition du mois suivant est réclamée. */
const PREAVIS_JOURS = 7;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const db = getAdminClient();
  const now = new Date();
  const courant = editionMonth(now);
  const suivant = nextEditionMonth(courant);
  const joursRestants = Math.ceil((Date.parse(`${suivant}T00:00:00+01:00`) - now.getTime()) / 86_400_000);

  const aVerifier = [courant, ...(joursRestants <= PREAVIS_JOURS ? [suivant] : [])];
  const { data: publiees, error } = await db
    .from("subscription_editions").select("month").in("month", aVerifier).not("published_at", "is", null);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const manquantes = aVerifier.filter((m) => !(publiees ?? []).some((p) => p.month === m));
  if (manquantes.length === 0) return NextResponse.json({ manquantes: [] });

  const { data: admins } = await db.from("profiles").select("id").eq("role", "admin");
  const jour = now.toISOString().slice(0, 10);
  let prevenus = 0;
  for (const month of manquantes) {
    for (const admin of admins ?? []) {
      // Une alerte par admin, par édition et par jour : un second passage du
      // cron le même jour ne double rien.
      const { data: deja } = await db.from("notifications").select("id")
        .eq("user_id", admin.id).eq("type", "subscription_edition_missing")
        .contains("metadata", { month, jour }).limit(1);
      if (deja && deja.length > 0) continue;
      const { error: notif } = await db.from("notifications").insert({
        user_id: admin.id,
        type: "subscription_edition_missing",
        title: "Édition d'abonnement à publier",
        message: month === courant
          ? `L'édition de l'abonnement de ce mois (${month.slice(0, 7)}) n'est pas publiée : les abonnés prélevés l'attendent, et l'abonnement n'est plus proposé à la vente.`
          : `L'édition de l'abonnement du mois prochain (${month.slice(0, 7)}) n'est pas publiée, à ${joursRestants} jour${joursRestants > 1 ? "s" : ""} de l'échéance.`,
        metadata: { month, jour },
      });
      if (!notif) prevenus++;
    }
  }
  return NextResponse.json({ manquantes, prevenus });
}
