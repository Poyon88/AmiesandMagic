// Admin — decks que l'ordinateur peut jouer.
//   GET  : decks des comptes admin et testeur, marqués ou non.
//   POST : { deckId, marque } — marque ou démarque un deck.
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin/requireAdmin";
import { decksDuPersonnel } from "@/lib/solo/server";

export async function GET() {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;
  try {
    return NextResponse.json({ decks: await decksDuPersonnel(auth.supabase) });
  } catch (e) {
    console.error("[admin/solo] decks", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "erreur" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;
  const corps = (await request.json().catch(() => null)) as { deckId?: unknown; marque?: unknown } | null;
  const deckId = Number(corps?.deckId);
  if (!Number.isInteger(deckId) || typeof corps?.marque !== "boolean") {
    return NextResponse.json({ error: "Requête invalide" }, { status: 400 });
  }
  const { error } = await auth.supabase.from("decks").update({ is_bot_deck: corps.marque }).eq("id", deckId);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
