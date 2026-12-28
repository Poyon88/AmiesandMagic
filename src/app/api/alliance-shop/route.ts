// GET  /api/alliance-shop — l'état de la boutique pour le joueur connecté.
// POST /api/alliance-shop — { alliance } ou { bundle: true } : l'achat.
//
// Toute la règle monétaire vit dans `purchase_alliance` /
// `purchase_alliance_bundle` (PL/pgSQL) : débit et déblocage y sont dans la même
// transaction, donc jamais l'un sans l'autre. Cette route ne fait que porter la
// demande et traduire le refus. Elle ne recalcule RIEN — dupliquer ici le test
// de solde donnerait deux vérités qui finiraient par diverger, et c'est celle du
// serveur SQL qui compte.
import { NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getAdminClient } from "@/lib/admin/requireAdmin";
import { STARTER_ALLIANCE_IDS } from "@/lib/auth/starterAlliance";
import { FREE_RARITY } from "@/lib/game/collection";

async function getAuthUser() {
  const cookieStore = await cookies();
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() { return cookieStore.getAll(); },
        setAll() { /* lecture seule */ },
      },
    },
  );
  const { data: { user } } = await supabase.auth.getUser();
  return user;
}

/** Traduction des refus SQL en messages destinés au joueur.
 *
 *  Volontairement exhaustive et sans repli générique silencieux : un code
 *  inconnu doit ressortir tel quel plutôt que d'être maquillé en « erreur
 *  serveur », sinon un refus légitime passerait pour une panne. */
const REFUS: Readonly<Record<string, { message: string; status: number }>> = {
  gold_debt: {
    message: "Votre dette d'or doit être réglée avant tout nouvel achat.",
    status: 409,
  },
  already_unlocked: { message: "Vous possédez déjà cette alliance.", status: 409 },
  already_owns_bundle: {
    message: "Le forfait vous donne déjà toutes les alliances.",
    status: 409,
  },
  insufficient_gold: { message: "Or insuffisant.", status: 402 },
  no_wallet: { message: "Portefeuille introuvable.", status: 500 },
};

export async function GET() {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });

  const supabase = getAdminClient();

  const [{ data: settings }, { data: unlocks }, { data: profile }, { data: wallet }] =
    await Promise.all([
      supabase.from("alliance_shop_settings").select("alliance_price, bundle_price").eq("id", 1).maybeSingle(),
      supabase.from("user_alliance_unlocks").select("alliance, source, unlocked_at").eq("user_id", user.id),
      supabase.from("profiles").select("starter_alliance, all_commons_unlocked").eq("id", user.id).maybeSingle(),
      supabase.from("wallets").select("balance, gold_debt").eq("user_id", user.id).maybeSingle(),
    ]);

  // Le nombre de communes par alliance : c'est l'information qui décide l'achat.
  // Une alliance à trois cartes et une à cent au même prix, il faut que le joueur
  // le voie AVANT de payer, pas après.
  //
  // COMPTAGE SERVEUR (`count: "exact", head: true`), une requête par alliance :
  // l'ancien `select("alliance")` sur toutes les Communes dépassait le plafond
  // PostgREST de 1 000 lignes et comptait EN SILENCE sur un sous-ensemble
  // arbitraire — les nombres affichés étaient faux. Aucune ligne transférée ici.
  const comptages = await Promise.all(
    STARTER_ALLIANCE_IDS.map(async (id) => {
      const { count, error } = await supabase
        .from("cards")
        .select("id", { count: "exact", head: true })
        .eq("rarity", FREE_RARITY)
        .eq("alliance", id)
        .not("set_id", "is", null)
        // Seules les cartes JOUABLES s'achètent réellement : un brouillon ou une
        // carte retirée/exclue gonflerait le nombre affiché avant paiement.
        .eq("status", "playable")
        // Une carte hors deck ne s'obtient pas avec l'alliance.
        .eq("deckable", true);
      if (error) console.warn(`[alliance-shop] comptage des communes de ${id} en échec :`, error.message);
      return [id, count ?? 0] as const;
    }),
  );
  const compte = new Map<string, number>(comptages);

  const possedees = new Set((unlocks ?? []).map((u) => u.alliance as string));
  const forfait = profile?.all_commons_unlocked === true;

  return NextResponse.json({
    alliancePrice: settings?.alliance_price ?? null,
    bundlePrice: settings?.bundle_price ?? null,
    balance: wallet?.balance ?? 0,
    goldDebt: wallet?.gold_debt ?? 0,
    ownsBundle: forfait,
    starterAlliance: profile?.starter_alliance ?? null,
    alliances: STARTER_ALLIANCE_IDS.map((id) => ({
      id,
      commonCount: compte.get(id) ?? 0,
      // Le forfait rend tout possédé, même les lignes qui n'existent pas en
      // table : c'est un droit, pas une collection de déblocages.
      owned: forfait || possedees.has(id),
      isStarter: (unlocks ?? []).some((u) => u.alliance === id && u.source === "starter"),
    })),
  });
}

export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });

  let body: { alliance?: unknown; bundle?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }

  const supabase = getAdminClient();
  const veutForfait = body.bundle === true;

  if (!veutForfait) {
    // La liste blanche vient du même inventaire que l'onboarding : une alliance
    // inventée ne doit pas pouvoir créer une ligne de déblocage inerte.
    if (typeof body.alliance !== "string" || !STARTER_ALLIANCE_IDS.includes(body.alliance)) {
      return NextResponse.json({ error: "invalid_alliance" }, { status: 422 });
    }
  }

  const { data, error } = veutForfait
    ? await supabase.rpc("purchase_alliance_bundle", { p_user_id: user.id })
    : await supabase.rpc("purchase_alliance", { p_user_id: user.id, p_alliance: body.alliance as string });

  if (error) {
    console.error("[alliance-shop] achat", error);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }

  const resultat = data as { error?: string; unlocked?: string; price?: number; balance?: number };

  if (resultat?.error) {
    const refus = REFUS[resultat.error];
    return NextResponse.json(
      { error: resultat.error, message: refus?.message ?? resultat.error, ...resultat },
      { status: refus?.status ?? 409 },
    );
  }

  return NextResponse.json(resultat);
}
