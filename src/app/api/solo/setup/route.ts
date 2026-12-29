// POST /api/solo/setup — installation d'une partie CONTRE L'ORDINATEUR.
//
// Corps : { deckId, botDeckId, partieId? } — `botDeckId` : un deck prédéfini
// de l'ordinateur, ou un autre deck du joueur. Renvoie tout ce qu'il faut pour
// `initializeGame` (decks, héros, viviers, jetons, règles) et l'habillage du
// plateau. La partie se joue ensuite entièrement dans le navigateur : cette
// route NE FAIT QUE LIRE, elle n'écrit ni partie, ni action, ni statistique.
//
// `partieId` n'est fourni qu'à la REPRISE d'une partie sauvegardée dans le
// navigateur : la graine et le premier joueur en dérivent, on le rend tel quel.
import { NextResponse } from "next/server";
import { loadMatchSetup } from "@/lib/game/match-setup";
import { reglesDeCetteBuild } from "@/lib/game/decouverte";
import { contexteSolo, deckAdverse, deckDuJoueur } from "@/lib/solo/server";
import type { DecorSolo, InstallationSolo } from "@/lib/solo/installation";
import { lirePlateau } from "@/lib/solo/decor-plateau";
import type { SupabaseClient } from "@supabase/supabase-js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Habillage : le plateau du deck du joueur (à défaut, le plateau par défaut)
 *  et le dos de cartes de chaque deck. Cosmétique : une lecture en échec donne
 *  un décor vide, jamais une erreur. */
async function decor(db: SupabaseClient, deckId: number, botDeckId: number): Promise<DecorSolo> {
  const [mien, sien, plateauDefaut, dosDefaut] = await Promise.all([
    db.from("decks").select("board_id, card_back:card_back_id(image_url)").eq("id", deckId).maybeSingle(),
    db.from("decks").select("card_back:card_back_id(image_url)").eq("id", botDeckId).maybeSingle(),
    db.from("game_boards").select("id").eq("is_default", true).eq("is_active", true).maybeSingle(),
    db.from("card_backs").select("image_url").eq("is_default", true).eq("is_active", true).maybeSingle(),
  ]);
  const dos = (d: unknown) => (d as { card_back?: { image_url: string } | null } | null)?.card_back?.image_url ?? null;
  const repli = (dosDefaut.data?.image_url as string | null) ?? null;
  const boardId = (mien.data as { board_id?: number | null } | null)?.board_id ?? plateauDefaut.data?.id ?? null;
  const board = boardId != null ? await lirePlateau(db, boardId as number) : null;
  return { board, dosJoueur: dos(mien.data) ?? repli, dosOrdinateur: dos(sien.data) ?? repli };
}

export async function POST(request: Request) {
  const ctx = await contexteSolo();
  if ("error" in ctx) return NextResponse.json({ error: ctx.error }, { status: ctx.status });
  const { db, userId } = ctx;

  const corps = (await request.json().catch(() => null)) as { deckId?: unknown; botDeckId?: unknown; partieId?: unknown } | null;
  const deckId = Number(corps?.deckId);
  const botDeckId = Number(corps?.botDeckId);
  if (!Number.isInteger(deckId) || !Number.isInteger(botDeckId)) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const partieId = typeof corps?.partieId === "string" && UUID.test(corps.partieId) ? corps.partieId : crypto.randomUUID();

  try {
    // L'ordinateur joue un deck prédéfini, ou un autre deck du joueur lui-même.
    const [mien, sien] = await Promise.all([deckDuJoueur(db, userId, deckId), deckAdverse(db, userId, botDeckId)]);
    if (!mien) return NextResponse.json({ error: "deck_invalide" }, { status: 400 });
    if (!sien) return NextResponse.json({ error: "adversaire_invalide" }, { status: 400 });

    // Les exemplaires limités de l'ordinateur sont ceux du PROPRIÉTAIRE du deck
    // (celui du deck prédéfini, ou le joueur lui-même) : le deck se comporte
    // comme il a été construit.
    const { data: proprio } = await db.from("decks").select("user_id").eq("id", botDeckId).single();
    const { match: _match, ...setup } = await loadMatchSetup(db, {
      id: partieId, player1_id: userId, player2_id: proprio!.user_id as string,
      player1_deck_id: deckId, player2_deck_id: botDeckId,
    });
    void _match;

    const reponse: InstallationSolo = {
      partieId, joueurId: userId, deckId,
      adversaire: { deckId: sien.id, nom: sien.name, heros: sien.hero },
      setup,
      // Contre l'ordinateur, pas de chrono : pas de défaite par inactivité non plus.
      regles: { ...reglesDeCetteBuild(), forfaitInactivite: undefined, chronoDebutCourt: undefined },
      decor: await decor(db, deckId, botDeckId),
    };
    return NextResponse.json(reponse);
  } catch (e) {
    console.error("[solo] installation", e);
    return NextResponse.json({ error: "erreur" }, { status: 500 });
  }
}
