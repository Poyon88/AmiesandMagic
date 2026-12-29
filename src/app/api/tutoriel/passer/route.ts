// POST /api/tutoriel/passer — le joueur connaît déjà les jeux de cartes : le
// chapitre d'ouverture n'a plus à être suivi dans l'ordre, et les autres
// s'ouvrent. Ne rapporte rien ; ses leçons restent jouables et récompensées.
import { NextResponse } from "next/server";
import { getAdminClient, getAuthUser } from "@/lib/admin/requireAdmin";
import { franchir } from "@/lib/tutoriel/progression";
import { ETAPE_PASSE } from "@/lib/tutoriel/sommaire";

export async function POST() {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  try {
    await franchir(getAdminClient(), user.id, ETAPE_PASSE, 0);
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "erreur" }, { status: 500 });
  }
}
