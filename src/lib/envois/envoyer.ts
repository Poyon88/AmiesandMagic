// Exécution d'un envoi : résoudre les destinataires, puis remettre joueur par
// joueur (`deliver_reward_send`, une transaction chacun).
//
// Un envoi ne part qu'UNE fois : il est « pris » par une mise à jour
// conditionnelle de son statut. Deux lancements simultanés (double clic, cron
// et admin au même instant) ne peuvent pas le prendre tous les deux.
import type { SupabaseClient } from "@supabase/supabase-js";
import { assainirSelection, resoudreSelection } from "./criteres";
import { sourceSupabase } from "./source-supabase";

const LOT = 8;

export interface BilanEnvoi {
  status: "sent" | "failed" | "not_sendable";
  destinataires: number;
  remis: number;
  echecs: number;
  erreur?: string;
}

async function remettreLot(db: SupabaseClient, sendId: string, userIds: string[]): Promise<{ remis: number; echecs: number }> {
  let remis = 0;
  let echecs = 0;
  for (let i = 0; i < userIds.length; i += LOT) {
    await Promise.all(userIds.slice(i, i + LOT).map(async (userId) => {
      const { data, error } = await db.rpc("deliver_reward_send", { p_send_id: sendId, p_user_id: userId });
      const statut = (data as { status?: string } | null)?.status;
      if (!error && (statut === "delivered" || statut === "already_delivered")) { remis++; return; }
      echecs++;
      await db.from("reward_send_recipients")
        .update({ status: "failed", error: (error?.message ?? statut ?? "Erreur inconnue").slice(0, 500) })
        .eq("send_id", sendId).eq("user_id", userId).neq("status", "delivered");
    }));
  }
  return { remis, echecs };
}

/** Fait partir un envoi `draft` ou `scheduled`. Les destinataires sont
 *  résolus MAINTENANT : c'est ce qui fait qu'un envoi programmé touche ceux
 *  qui remplissent les critères le jour de l'envoi. */
export async function lancerEnvoi(db: SupabaseClient, sendId: string): Promise<BilanEnvoi> {
  const { data: pris } = await db.from("reward_sends")
    .update({ status: "sending", updated_at: new Date().toISOString() })
    .eq("id", sendId).in("status", ["draft", "scheduled"])
    .select("id, selection").maybeSingle();
  if (!pris) return { status: "not_sendable", destinataires: 0, remis: 0, echecs: 0 };

  const echouer = async (erreur: string): Promise<BilanEnvoi> => {
    await db.from("reward_sends").update({ status: "failed", error: erreur.slice(0, 500), updated_at: new Date().toISOString() }).eq("id", sendId);
    return { status: "failed", destinataires: 0, remis: 0, echecs: 0, erreur };
  };

  let ids: string[];
  try {
    const { joueurs } = await resoudreSelection(assainirSelection(pris.selection), sourceSupabase(db));
    ids = joueurs.map((j) => j.id);
  } catch (e) {
    return echouer(e instanceof Error ? e.message : "Sélection impossible");
  }
  if (ids.length === 0) return echouer("Aucun destinataire");

  const { error: insErr } = await db.from("reward_send_recipients")
    .upsert(ids.map((user_id) => ({ send_id: sendId, user_id })), { onConflict: "send_id,user_id", ignoreDuplicates: true });
  if (insErr) return echouer(`Inscription des destinataires : ${insErr.message}`);
  await db.from("reward_sends").update({ recipient_count: ids.length }).eq("id", sendId);

  const { remis, echecs } = await remettreLot(db, sendId, ids);
  await db.from("reward_sends")
    .update({ status: "sent", sent_at: new Date().toISOString(), updated_at: new Date().toISOString(), error: null })
    .eq("id", sendId);
  return { status: "sent", destinataires: ids.length, remis, echecs };
}

/** Retente la remise aux destinataires d'un envoi parti qui ne l'ont pas reçue. */
export async function relancerEchecs(db: SupabaseClient, sendId: string): Promise<BilanEnvoi> {
  const { data: envoi } = await db.from("reward_sends").select("status").eq("id", sendId).maybeSingle();
  if (!envoi || !["sent", "sending"].includes(envoi.status)) return { status: "not_sendable", destinataires: 0, remis: 0, echecs: 0 };
  const { data } = await db.from("reward_send_recipients").select("user_id").eq("send_id", sendId).neq("status", "delivered");
  const ids = (data ?? []).map((l) => l.user_id as string);
  const { remis, echecs } = await remettreLot(db, sendId, ids);
  // Un envoi interrompu en route (délai dépassé) était resté « en cours » :
  // la relance le termine.
  if (envoi.status === "sending") {
    await db.from("reward_sends").update({ status: "sent", sent_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", sendId);
  }
  return { status: "sent", destinataires: ids.length, remis, echecs };
}
