// Abonnement — administration des éditions du mois.
//
// GET  : éditions, éléments candidats, chiffres (abonnés, lots dus).
// PUT  : compose l'édition d'un mois { month, alliance, hero_id, board_id, card_back_id }.
// POST : publie l'édition d'un mois { month } et la livre à ceux à qui elle est due.
//
// Une édition publiée ne se modifie plus.
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin/requireAdmin";
import { ALLIANCES } from "@/lib/card-engine/constants";
import { SUBSCRIPTION_LIVE_STATUSES } from "@/lib/payments/config";
import { EDITION_ITEMS, liberer, refusFactionEdition, refusElement, reserver } from "@/lib/payments/subscription-editions";

const MOIS = /^\d{4}-(0[1-9]|1[0-2])-01$/;

export async function GET() {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;
  const db = auth.supabase;

  const [editions, heroes, boards, backs, abonnements, dus] = await Promise.all([
    db.from("subscription_editions").select("*").order("month", { ascending: false }),
    db.from("heroes").select("id, name, alliance, rarity, subscription_only").neq("rarity", "Commune").order("name"),
    db.from("game_boards").select("id, name, alliance, rarity, subscription_only").neq("rarity", "Commune").order("name"),
    db.from("card_backs").select("id, name, alliance, rarity, subscription_only").neq("rarity", "Commune").order("name"),
    db.from("subscriptions").select("status").is("ended_at", null),
    db.from("subscription_deliveries").select("edition_month")
      .not("edition_month", "is", null).is("edition_delivered_at", null).is("revoked_at", null),
  ]);
  const erreur = [editions, heroes, boards, backs, abonnements, dus].find((r) => r.error)?.error;
  if (erreur) return NextResponse.json({ error: erreur.message }, { status: 500 });

  const duesParMois: Record<string, number> = {};
  for (const d of dus.data ?? []) duesParMois[d.edition_month as string] = (duesParMois[d.edition_month as string] ?? 0) + 1;

  const statuts = (abonnements.data ?? []).map((a) => a.status as string);
  return NextResponse.json({
    editions: editions.data ?? [],
    candidates: { heroes: heroes.data ?? [], boards: boards.data ?? [], card_backs: backs.data ?? [] },
    stats: {
      abonnes: statuts.filter((s) => SUBSCRIPTION_LIVE_STATUSES.includes(s)).length,
      impayes: statuts.filter((s) => s === "past_due").length,
      editionsDues: duesParMois,
    },
  });
}

export async function PUT(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;
  const db = auth.supabase;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const month = typeof body?.month === "string" ? body.month : "";
  const alliance = typeof body?.alliance === "string" ? body.alliance : "";
  if (!MOIS.test(month)) return NextResponse.json({ error: "Mois invalide (AAAA-MM-01)" }, { status: 400 });
  if (!ALLIANCES[alliance]) return NextResponse.json({ error: "Alliance inconnue" }, { status: 400 });

  const { data: actuelle, error: lecture } = await db
    .from("subscription_editions").select("*").eq("month", month).maybeSingle();
  if (lecture) return NextResponse.json({ error: lecture.message }, { status: 500 });
  if (actuelle?.published_at) {
    return NextResponse.json({ error: "Cette édition est publiée : elle ne se modifie plus." }, { status: 409 });
  }

  const choix: Record<string, number | null> = {};
  for (const item of EDITION_ITEMS) {
    const v = body?.[item.key];
    if (v == null || v === "") { choix[item.key] = null; continue; }
    if (typeof v !== "number" || !Number.isInteger(v)) {
      return NextResponse.json({ error: `Identifiant de ${item.nom} invalide` }, { status: 400 });
    }
    const refus = await refusElement(db, item, v, alliance, month);
    if (refus) return NextResponse.json({ error: `Édition refusée : ${refus}.` }, { status: 400 });
    choix[item.key] = v;
  }
  const refusFaction = await refusFactionEdition(db, choix);
  if (refusFaction) return NextResponse.json({ error: `Édition refusée : ${refusFaction}.` }, { status: 400 });

  const { data: saved, error } = await db
    .from("subscription_editions")
    .upsert({ month, alliance, ...choix }, { onConflict: "month" })
    .select("*").single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // L'élément retenu devient réservé ; celui qu'il remplace retourne au
  // catalogue normal.
  for (const item of EDITION_ITEMS) {
    const avant = (actuelle?.[item.key] as number | null | undefined) ?? null;
    const apres = choix[item.key];
    if (avant != null && avant !== apres) await liberer(db, item, avant);
    if (apres != null) await reserver(db, item, apres);
  }

  return NextResponse.json({ edition: saved });
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;
  const db = auth.supabase;

  const body = (await request.json().catch(() => null)) as { month?: unknown } | null;
  const month = typeof body?.month === "string" ? body.month : "";
  if (!MOIS.test(month)) return NextResponse.json({ error: "Mois invalide (AAAA-MM-01)" }, { status: 400 });

  const { data, error } = await db.rpc("publish_subscription_edition", { p_month: month });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const outcome = data as { status: string; delivered?: number; user_ids?: string[] };
  if (outcome.status === "unknown_edition") return NextResponse.json({ error: "Édition introuvable" }, { status: 404 });
  if (outcome.status === "incomplete") {
    return NextResponse.json({ error: "Édition incomplète : il faut un héros, un plateau et un dos." }, { status: 400 });
  }

  // Ceux qui attendaient l'édition sont prévenus de sa livraison.
  const attendaient = outcome.user_ids ?? [];
  if (attendaient.length > 0) {
    const { error: notif } = await db.from("notifications").insert(attendaient.map((user_id) => ({
      user_id,
      type: "subscription_delivered",
      title: "L'édition du mois est arrivée",
      message: "L'édition de votre abonnement a rejoint votre collection : un héros, un plateau et un dos de carte.",
      metadata: { edition_month: month },
    })));
    if (notif) console.error("[admin/subscription] notifications de livraison", notif.message);
  }

  return NextResponse.json({ published: true, delivered: outcome.delivered ?? 0 });
}
