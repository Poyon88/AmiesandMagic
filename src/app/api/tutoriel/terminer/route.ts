// POST /api/tutoriel/terminer — { leconId } : le joueur a atteint l'objectif.
//
// La leçon s'est jouée dans le navigateur : sa réussite est DÉCLARÉE, le
// serveur ne peut pas la rejouer. Il garantit le reste : la leçon existe, elle
// était ouverte à ce joueur, et chaque étape n'est récompensée qu'une fois.
import { NextResponse } from "next/server";
import { getAdminClient, getAuthUser } from "@/lib/admin/requireAdmin";
import { etapesFaites, franchir } from "@/lib/tutoriel/progression";
import { estOuverte, etapesGagnees } from "@/lib/tutoriel/sommaire";

export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  const corps = (await request.json().catch(() => null)) as { leconId?: unknown } | null;
  const id = typeof corps?.leconId === "string" ? corps.leconId : "";
  const db = getAdminClient();
  try {
    const faites = await etapesFaites(db, user.id);
    if (!estOuverte(id, faites)) return NextResponse.json({ error: "lecon_fermee" }, { status: 403 });
    let essence = 0;
    const etapes: string[] = [];
    for (const g of etapesGagnees(id, faites)) {
      const gagne = await franchir(db, user.id, g.etape, g.essence);
      essence += gagne;
      etapes.push(g.etape);
    }
    return NextResponse.json({ essence, etapes });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "erreur" }, { status: 500 });
  }
}
