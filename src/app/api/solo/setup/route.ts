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
import type { SupabaseClient } from "@supabase/supabase-js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Piste = { file_url: string } | null;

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
  let board: DecorSolo["board"] = null;
  if (boardId != null) {
    const { data } = await db
      .from("game_boards")
      .select("image_url, image_url_wide, image_url_tall, layout, graveyard_image_url, single_music_track:music_track_id(file_url), tense_track:tense_track_id(file_url), victory_track:victory_track_id(file_url), defeat_track:defeat_track_id(file_url), game_board_music_tracks(track_id, music_tracks(file_url))")
      .eq("id", boardId)
      .maybeSingle();
    if (data) {
      const b = data as Record<string, unknown>;
      const liste = (b.game_board_music_tracks as { music_tracks: { file_url: string } | { file_url: string }[] | null }[] | null) ?? [];
      const musiques = liste.flatMap((r) => (!r.music_tracks ? [] : Array.isArray(r.music_tracks) ? r.music_tracks.map((m) => m.file_url) : [r.music_tracks.file_url])).filter(Boolean);
      const seule = (b.single_music_track as Piste)?.file_url;
      if (seule && !musiques.includes(seule)) musiques.push(seule);
      board = {
        image_url: (b.image_url as string | null) ?? null,
        image_url_wide: (b.image_url_wide as string | null) ?? null,
        image_url_tall: (b.image_url_tall as string | null) ?? null,
        layout: (b.layout as string | null) ?? null,
        graveyard_image_url: (b.graveyard_image_url as string | null) ?? null,
        musiques,
        tendue: (b.tense_track as Piste)?.file_url ?? null,
        victoire: (b.victory_track as Piste)?.file_url ?? null,
        defaite: (b.defeat_track as Piste)?.file_url ?? null,
      };
    }
  }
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
      regles: reglesDeCetteBuild(),
      decor: await decor(db, deckId, botDeckId),
    };
    return NextResponse.json(reponse);
  } catch (e) {
    console.error("[solo] installation", e);
    return NextResponse.json({ error: "erreur" }, { status: 500 });
  }
}
