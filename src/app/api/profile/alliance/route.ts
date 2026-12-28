import { NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getAdminClient } from "@/lib/admin/requireAdmin";
import { isValidStarterAlliance } from "@/lib/auth/starterAlliance";

// POST /api/profile/alliance — { alliance }
//
// Enregistre l'alliance offerte au joueur. Comme /api/profile/username, la
// route passe par `service_role` : rls-hardening retire `UPDATE` sur `profiles`
// aux clients, et cette colonne conditionne l'accès à des cartes — un joueur
// capable de l'écrire changerait d'alliance à volonté et obtiendrait tout le
// catalogue commun gratuitement.
//
// Le choix est DÉFINITIF : la route refuse si `starter_alliance` est déjà
// renseignée. Sans cette garde, elle serait un changement d'alliance gratuit et
// illimité, ce qui viderait l'option payante de son sens.

async function getAuthUser() {
  const cookieStore = await cookies();
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() { return cookieStore.getAll(); },
        setAll() { /* read-only */ },
      },
    },
  );
  const { data: { user } } = await supabase.auth.getUser();
  return user;
}

export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  }

  let body: { alliance?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
  if (!isValidStarterAlliance(body.alliance)) {
    return NextResponse.json({ error: "invalid_alliance" }, { status: 422 });
  }
  const alliance = body.alliance;

  const supabase = getAdminClient();

  const { data: profile } = await supabase
    .from("profiles")
    .select("starter_alliance")
    .eq("id", user.id)
    .single();

  // Aucun profil : le trigger a échoué à l'inscription. Sans cette réparation,
  // l'update plus bas ne toucherait aucune ligne et serait interprété comme
  // « alliance déjà choisie » — le joueur repartirait vers l'accueil convaincu
  // d'avoir choisi, sans que rien n'ait été enregistré.
  if (!profile) {
    const { ensureProfile } = await import("@/lib/auth/ensureProfile");
    await ensureProfile(user);
  }

  if (profile?.starter_alliance) {
    // Déjà choisie. 409 plutôt que 403 : ce n'est pas un défaut de droit, c'est
    // un état qui rend l'opération sans objet.
    return NextResponse.json({ error: "already_chosen" }, { status: 409 });
  }

  // Le filtre `is null` referme la fenêtre de course entre la lecture ci-dessus
  // et l'écriture : deux requêtes simultanées ne peuvent pas toutes deux
  // enregistrer une alliance.
  const { data: updated, error } = await supabase
    .from("profiles")
    .update({ starter_alliance: alliance })
    .eq("id", user.id)
    .is("starter_alliance", null)
    .select("starter_alliance");

  if (error) {
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
  if (!updated || updated.length === 0) {
    return NextResponse.json({ error: "already_chosen" }, { status: 409 });
  }

  return NextResponse.json({ alliance });
}
