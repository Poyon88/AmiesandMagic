// GET /api/cron/envois-programmes — fait partir les envois programmés dont le
// jour est arrivé (voir vercel.json). Vercel envoie `Authorization: Bearer CRON_SECRET`.
//
// Les destinataires sont résolus ICI, le jour de l'envoi : un envoi programmé
// sur « ceux qui ont joué cette semaine » touche ceux qui ont joué cette
// semaine-là, pas ceux qui avaient joué le jour où il a été programmé.
//
// Rejouable : un envoi déjà pris (`sending`) ou parti n'est jamais repris.
import { NextResponse } from "next/server";
import { getAdminClient } from "@/lib/admin/requireAdmin";
import { lancerEnvoi } from "@/lib/envois/envoyer";

export const maxDuration = 300;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const db = getAdminClient();
  const aujourdhui = new Date().toISOString().slice(0, 10);
  const { data, error } = await db.from("reward_sends").select("id")
    .eq("status", "scheduled").lte("scheduled_for", aujourdhui).order("scheduled_for").limit(20);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const bilans = [];
  for (const envoi of data ?? []) {
    try {
      bilans.push({ id: envoi.id, ...(await lancerEnvoi(db, envoi.id)) });
    } catch (e) {
      bilans.push({ id: envoi.id, status: "failed", erreur: e instanceof Error ? e.message : "Erreur" });
    }
  }
  return NextResponse.json({ envois: bilans });
}
