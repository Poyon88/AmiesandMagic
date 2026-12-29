// Les cartes d'une enchère sortent de la base avec leur nom FRANÇAIS. Sans ce
// passage, l'hôtel des ventes affichait des noms français dans toutes les
// langues, sur la tuile comme sur la carte elle-même.
import type { SupabaseClient } from "@supabase/supabase-js";
import { getLocale } from "next-intl/server";
import { normalizeLocale } from "@/i18n/config";
import { localizeCardsInPlace } from "@/lib/cards/localizeCard";

interface AvecObjets { items?: { card?: { id: number; name?: string | null; flavor_text?: string | null } | null }[] | null }

/** Remplace, EN PLACE, le nom et le texte d'ambiance des cartes des enchères
 *  par leur traduction dans la langue du visiteur (repli sur le français).
 *  Affichage seulement : rien d'autre de la carte n'est touché. */
export async function localiserCartesDesEncheres(supabase: SupabaseClient, encheres: AvecObjets[]): Promise<void> {
  const objets = encheres.flatMap((e) => e.items ?? []).filter((i) => i.card);
  if (objets.length === 0) return;
  const locale = normalizeLocale(await getLocale());
  const uniques = [...new Map(objets.map((i) => [i.card!.id, i.card!])).values()];
  const traduites = new Map((await localizeCardsInPlace(supabase, uniques, locale)).map((c) => [c.id, c]));
  for (const i of objets) {
    const t = traduites.get(i.card!.id);
    if (t) { i.card!.name = t.name; i.card!.flavor_text = t.flavor_text; }
  }
}
