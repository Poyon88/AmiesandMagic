// Deck au hasard.
//   GET  ?pour=moi|ordinateur : factions où un tirage est possible.
//   POST { pour, portee: "tout" | "alliance" | "faction", valeur? } : tire un
//        deck éphémère et rend son id, à lancer comme n'importe quel deck.
import { NextResponse } from "next/server";
import { getAdminClient, getAuthUser } from "@/lib/admin/requireAdmin";
import { creerDeckAuHasard, factionsTirablesPour, type Portee, type Tireur } from "@/lib/decks/deck-hasard-server";
import { accesSolo } from "@/lib/solo/acces";

export const dynamic = "force-dynamic";

/** Le tireur demandé, s'il est permis : « ordinateur » suit l'accès au solo. */
async function tireur(valeur: unknown): Promise<{ userId: string; pour: Tireur } | NextResponse> {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  if (valeur !== "moi" && valeur !== "ordinateur") return NextResponse.json({ error: "bad_request" }, { status: 400 });
  if (valeur === "ordinateur") {
    const { data: profil } = await getAdminClient().from("profiles").select("role").eq("id", user.id).maybeSingle();
    if (!accesSolo(profil?.role as string | null)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  return { userId: user.id, pour: valeur };
}

export async function GET(request: Request) {
  const qui = await tireur(new URL(request.url).searchParams.get("pour"));
  if (qui instanceof NextResponse) return qui;
  try {
    return NextResponse.json({ factions: await factionsTirablesPour(getAdminClient(), qui.userId, qui.pour) });
  } catch (e) {
    console.error("[deck au hasard] factions", e);
    return NextResponse.json({ error: "erreur" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const corps = (await request.json().catch(() => null)) as { pour?: unknown; portee?: unknown; valeur?: unknown } | null;
  const qui = await tireur(corps?.pour);
  if (qui instanceof NextResponse) return qui;
  let portee: Portee;
  if (corps?.portee === "tout") portee = { portee: "tout" };
  else if ((corps?.portee === "alliance" || corps?.portee === "faction") && typeof corps.valeur === "string" && corps.valeur) {
    portee = { portee: corps.portee, valeur: corps.valeur };
  } else return NextResponse.json({ error: "bad_request" }, { status: 400 });
  try {
    const r = await creerDeckAuHasard(getAdminClient(), qui.userId, qui.pour, portee);
    if (!r.ok) return NextResponse.json({ error: r.code }, { status: 409 });
    return NextResponse.json(r);
  } catch (e) {
    console.error("[deck au hasard] création", e);
    return NextResponse.json({ error: "erreur" }, { status: 500 });
  }
}
