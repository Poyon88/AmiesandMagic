// Envois de récompenses accompagnées d'un mot.
//
// GET            → historique (les 100 derniers)
// GET ?id=…      → un envoi et ses destinataires
// POST { action: "verifier", rewards }                      → objets détaillés
// POST { action: "creer", selection, rewards, message, scheduledFor } → envoie
//        tout de suite, ou programme si `scheduledFor` (AAAA-MM-JJ) est donné
// POST { action: "annuler", id } · { action: "relancer", id }
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin/requireAdmin";
import { fetchAllRows } from "@/lib/supabase/fetchAllRows";
import { assainirSelection, libelleCondition, resoudreSelection } from "@/lib/envois/criteres";
import { lancerEnvoi, relancerEchecs } from "@/lib/envois/envoyer";
import { assainirMot, pseudoAbime } from "@/lib/envois/message";
import { dateValide } from "@/lib/envois/periodes";
import { assainirRecompense, detaillerObjets, recompenseVide } from "@/lib/envois/recompenses";
import { sourceSupabase } from "@/lib/envois/source-supabase";

export const maxDuration = 300;

const UUID = /^[0-9a-f-]{36}$/i;

export async function GET(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;
  const db = auth.supabase;
  const id = new URL(request.url).searchParams.get("id");

  if (id) {
    if (!UUID.test(id)) return NextResponse.json({ error: "id invalide" }, { status: 400 });
    const { data: envoi, error } = await db.from("reward_sends").select("*").eq("id", id).maybeSingle();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    if (!envoi) return NextResponse.json({ error: "Envoi introuvable" }, { status: 404 });
    const lignes = await fetchAllRows<{ id: number; user_id: string; status: string; delivered_at: string | null; seen_at: string | null; detail: unknown; error: string | null }>(
      (from, to) => db.from("reward_send_recipients")
        .select("id, user_id, status, delivered_at, seen_at, detail, error").eq("send_id", id).order("id").range(from, to),
      { label: "Destinataires" });
    const pseudos = new Map<string, string>();
    for (let i = 0; i < lignes.length; i += 200) {
      const { data } = await db.from("profiles").select("id, username").in("id", lignes.slice(i, i + 200).map((l) => l.user_id));
      for (const p of data ?? []) pseudos.set(p.id, p.username);
    }
    const selection = assainirSelection(envoi.selection);
    const rewards = assainirRecompense(envoi.rewards);
    return NextResponse.json({
      envoi: { ...envoi, selection, rewards, libelles: selection.conditions.map(libelleCondition) },
      objets: (await detaillerObjets(db, rewards.items)).objets,
      destinataires: lignes.map((l) => ({ ...l, username: pseudos.get(l.user_id) ?? "(compte supprimé)" })),
    });
  }

  const { data, error } = await db.from("reward_sends")
    .select("id, status, scheduled_for, sent_at, created_at, message, rewards, selection, recipient_count, error")
    .order("created_at", { ascending: false }).limit(100);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Remis / vus / échecs par envoi, en trois comptes groupés côté base.
  const envois = await Promise.all((data ?? []).map(async (e) => {
    const compter = async (filtre: (q: ReturnType<typeof base>) => ReturnType<typeof base>) => (await filtre(base())).count ?? 0;
    const base = () => db.from("reward_send_recipients").select("id", { count: "exact", head: true }).eq("send_id", e.id);
    const [remis, vus, echecs] = e.status === "sent" || e.status === "sending"
      ? await Promise.all([
        compter((q) => q.eq("status", "delivered")),
        compter((q) => q.not("seen_at", "is", null)),
        compter((q) => q.neq("status", "delivered")),
      ])
      : [0, 0, 0];
    const selection = assainirSelection(e.selection);
    return {
      id: e.id, status: e.status, scheduled_for: e.scheduled_for, sent_at: e.sent_at, created_at: e.created_at,
      mot: (e.message as Record<string, string> | null)?.fr ?? "",
      rewards: assainirRecompense(e.rewards),
      libelles: selection.conditions.map(libelleCondition),
      ajoutes: selection.ajoutes.length,
      recipient_count: e.recipient_count, remis, vus, echecs, error: e.error,
    };
  }));
  return NextResponse.json({ envois });
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;
  const db = auth.supabase;
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;

  try {
    switch (body?.action) {
      case "verifier": {
        const rewards = assainirRecompense(body.rewards);
        const { objets, inconnus } = await detaillerObjets(db, rewards.items);
        return NextResponse.json({ rewards, objets, inconnus });
      }

      case "creer": {
        const selection = assainirSelection(body.selection);
        const rewards = assainirRecompense(body.rewards);
        const message = assainirMot(body.message);
        const programme = body.scheduledFor == null || body.scheduledFor === "" ? null : body.scheduledFor;

        if (!message.fr && recompenseVide(rewards)) {
          return NextResponse.json({ error: "L'envoi est vide : ni mot, ni récompense." }, { status: 400 });
        }
        if (Object.keys(message).length > 0 && !message.fr) {
          return NextResponse.json({ error: "Le mot doit avoir sa version française." }, { status: 400 });
        }
        const abimees = pseudoAbime(message);
        if (abimees.length > 0) {
          return NextResponse.json({ error: `{pseudo} n'apparaît pas le même nombre de fois qu'en français dans : ${abimees.join(", ")}.` }, { status: 400 });
        }
        if (selection.conditions.length === 0 && selection.ajoutes.length === 0) {
          return NextResponse.json({ error: "Aucun destinataire choisi." }, { status: 400 });
        }
        const { inconnus, objets } = await detaillerObjets(db, rewards.items);
        if (inconnus.length > 0) return NextResponse.json({ error: "Un objet de la récompense n'existe plus." }, { status: 400 });

        const aujourdhui = new Date().toISOString().slice(0, 10);
        if (programme !== null && (!dateValide(programme) || programme <= aujourdhui)) {
          return NextResponse.json({ error: "La date d'envoi doit être un jour à venir." }, { status: 400 });
        }

        // Envoi immédiat : on refuse AVANT de créer s'il n'y a personne, ou pas
        // assez d'exemplaires libres pour tous — plutôt qu'un envoi à moitié.
        if (programme === null) {
          const { joueurs } = await resoudreSelection(selection, sourceSupabase(db));
          if (joueurs.length === 0) return NextResponse.json({ error: "La sélection ne retient aucun joueur." }, { status: 400 });
          const court = objets.find((o) => o.mode === "print" && (o.libres ?? 0) < joueurs.length);
          if (court) {
            return NextResponse.json({
              error: `« ${court.name} » : ${court.libres ?? 0} exemplaire(s) libre(s) pour ${joueurs.length} joueur(s). Passe-le en hors série ou réduis la sélection.`,
            }, { status: 400 });
          }
        }

        const { data: cree, error } = await db.from("reward_sends").insert({
          created_by: auth.user.id,
          status: programme ? "scheduled" : "draft",
          scheduled_for: programme,
          message, rewards, selection,
        }).select("id").single();
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });

        if (programme) return NextResponse.json({ id: cree.id, status: "scheduled" });
        return NextResponse.json({ id: cree.id, ...(await lancerEnvoi(db, cree.id)) });
      }

      case "annuler": {
        if (typeof body.id !== "string" || !UUID.test(body.id)) return NextResponse.json({ error: "id invalide" }, { status: 400 });
        // Conditionnel : un envoi déjà pris par le passage quotidien ne s'annule plus.
        const { data } = await db.from("reward_sends")
          .update({ status: "cancelled", updated_at: new Date().toISOString() })
          .eq("id", body.id).eq("status", "scheduled").select("id").maybeSingle();
        if (!data) return NextResponse.json({ error: "Cet envoi n'est plus annulable." }, { status: 409 });
        return NextResponse.json({ ok: true });
      }

      case "relancer": {
        if (typeof body.id !== "string" || !UUID.test(body.id)) return NextResponse.json({ error: "id invalide" }, { status: 400 });
        const bilan = await relancerEchecs(db, body.id);
        if (bilan.status === "not_sendable") return NextResponse.json({ error: "Cet envoi n'est pas parti." }, { status: 409 });
        return NextResponse.json(bilan);
      }

      default:
        return NextResponse.json({ error: "Action inconnue" }, { status: 400 });
    }
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Erreur" }, { status: 500 });
  }
}
