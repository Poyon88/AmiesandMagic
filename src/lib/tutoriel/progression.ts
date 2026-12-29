// Progression d'un joueur dans le tutoriel, côté serveur.
import type { SupabaseClient } from "@supabase/supabase-js";

/** Étapes déjà franchies (leçons, chapitres, chapitre passé). */
export async function etapesFaites(db: SupabaseClient, userId: string): Promise<Set<string>> {
  const { data, error } = await db.from("tutorial_progress").select("step").eq("user_id", userId);
  if (error) throw new Error(`[tutoriel] progression : ${error.message}`);
  return new Set((data ?? []).map((r) => r.step as string));
}

/** Inscrit une étape et crédite sa récompense. Rend l'essence gagnée (0 si déjà franchie). */
export async function franchir(db: SupabaseClient, userId: string, etape: string, essence: number): Promise<number> {
  const { data, error } = await db.rpc("complete_tutorial_step", { p_user_id: userId, p_step: etape, p_amount: essence });
  if (error) throw new Error(`[tutoriel] étape ${etape} : ${error.message}`);
  return (data as number | null) ?? 0;
}
