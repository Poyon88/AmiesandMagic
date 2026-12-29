// POST /api/tutoriel/setup — installation d'une LEÇON du tutoriel.
//
// Corps : { leconId, alliance? }. L'alliance est celle que le joueur a choisie
// à l'inscription ; `alliance` ne sert qu'aux comptes qui n'en ont pas (comptes
// anciens), pour choisir leur mentor. La leçon se joue ensuite entièrement dans
// le navigateur : cette route NE FAIT QUE LIRE.
import { NextResponse } from "next/server";
import { getAdminClient, getAuthUser } from "@/lib/admin/requireAdmin";
import { leconParId } from "@/lib/tutoriel/lecons";
import { estAllianceDeLecon } from "@/lib/tutoriel/mentors";
import { CarteIntrouvable } from "@/lib/tutoriel/selection";
import { chargerLecon } from "@/lib/tutoriel/server";

export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  const corps = (await request.json().catch(() => null)) as { leconId?: unknown; alliance?: unknown } | null;
  const lecon = typeof corps?.leconId === "string" ? leconParId(corps.leconId) : undefined;
  if (!lecon) return NextResponse.json({ error: "lecon_inconnue" }, { status: 404 });

  const db = getAdminClient();
  const { data: profil } = await db.from("profiles").select("starter_alliance").eq("id", user.id).maybeSingle();
  const alliance = [profil?.starter_alliance, corps?.alliance].find(estAllianceDeLecon);
  // Compte sans alliance de départ : il choisit d'abord son mentor.
  if (!alliance) return NextResponse.json({ error: "choisir_mentor" }, { status: 428 });

  try {
    return NextResponse.json(await chargerLecon(db, lecon, user.id, alliance));
  } catch (e) {
    // Catalogue modifié depuis l'écriture de la leçon : elle est indisponible,
    // ce n'est pas une panne.
    if (e instanceof CarteIntrouvable) {
      console.error("[tutoriel]", lecon.id, alliance, e.message);
      return NextResponse.json({ error: "lecon_indisponible", role: e.role }, { status: 409 });
    }
    console.error("[tutoriel] installation", e);
    return NextResponse.json({ error: "erreur" }, { status: 500 });
  }
}
