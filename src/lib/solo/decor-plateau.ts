// Habillage d'un plateau (illustrations, disposition, musiques), tel que les
// parties jouées dans le navigateur — solo, leçons du tutoriel — le posent dans
// le store. Cosmétique : une lecture en échec donne `null`, jamais une erreur.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { DecorSolo } from "./installation";

type Piste = { file_url: string } | null;

export async function lirePlateau(db: SupabaseClient, boardId: number): Promise<DecorSolo["board"]> {
  const { data } = await db
    .from("game_boards")
    .select("image_url, image_url_wide, image_url_tall, layout, graveyard_image_url, single_music_track:music_track_id(file_url), tense_track:tense_track_id(file_url), victory_track:victory_track_id(file_url), defeat_track:defeat_track_id(file_url), game_board_music_tracks(track_id, music_tracks(file_url))")
    .eq("id", boardId)
    .maybeSingle();
  if (!data) return null;
  const b = data as Record<string, unknown>;
  const liste = (b.game_board_music_tracks as { music_tracks: { file_url: string } | { file_url: string }[] | null }[] | null) ?? [];
  const musiques = liste.flatMap((r) => (!r.music_tracks ? [] : Array.isArray(r.music_tracks) ? r.music_tracks.map((m) => m.file_url) : [r.music_tracks.file_url])).filter(Boolean);
  const seule = (b.single_music_track as Piste)?.file_url;
  if (seule && !musiques.includes(seule)) musiques.push(seule);
  return {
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

/** Plateau et dos de cartes PAR DÉFAUT : le décor d'une partie sans deck. */
export async function decorParDefaut(db: SupabaseClient): Promise<DecorSolo> {
  const [plateau, dos] = await Promise.all([
    db.from("game_boards").select("id").eq("is_default", true).eq("is_active", true).maybeSingle(),
    db.from("card_backs").select("image_url").eq("is_default", true).eq("is_active", true).maybeSingle(),
  ]);
  const image = (dos.data?.image_url as string | null) ?? null;
  return {
    board: plateau.data?.id != null ? await lirePlateau(db, plateau.data.id as number) : null,
    dosJoueur: image, dosOrdinateur: image,
  };
}
