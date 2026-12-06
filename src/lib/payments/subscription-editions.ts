// Éditions de l'abonnement — règles de composition, côté administration.
//
// Une édition réunit un héros, un plateau et un dos de la faction du mois.
// Ces trois éléments deviennent RÉSERVÉS à l'abonnement dès qu'ils sont
// retenus : la forge ne les tire pas, on n'en génère aucun exemplaire libre,
// ils ne se vendent pas aux enchères. Une édition PUBLIÉE ne se modifie plus —
// des abonnés l'ont déjà reçue.
import type { SupabaseClient } from "@supabase/supabase-js";

export const EDITION_ITEMS = [
  { key: "hero_id", table: "heroes", prints: "hero_prints", fk: "hero_id", nom: "héros" },
  { key: "board_id", table: "game_boards", prints: "user_board_prints", fk: "board_id", nom: "plateau" },
  { key: "card_back_id", table: "card_backs", prints: "user_card_back_prints", fk: "card_back_id", nom: "dos de carte" },
] as const;

export type EditionItemKey = (typeof EDITION_ITEMS)[number]["key"];
export type EditionChoice = Partial<Record<EditionItemKey, number | null>>;

/** Motif de refus d'un élément pour une édition, ou null s'il convient. */
export async function refusElement(
  supabase: SupabaseClient,
  item: (typeof EDITION_ITEMS)[number],
  id: number,
  faction: string,
  month: string,
): Promise<string | null> {
  const { data: row } = await supabase
    .from(item.table).select("id, rarity, faction").eq("id", id).maybeSingle();
  if (!row) return `${item.nom} introuvable`;
  // Un élément Commun est accessible à tous : il ne peut pas être réservé.
  if (!row.rarity || row.rarity === "Commune") return `le ${item.nom} doit être au-dessus de Commune`;
  if (item.key === "hero_id" && row.rarity !== "Peu Commune") return "le héros doit être Peu Commun";
  if (row.faction !== faction) return `le ${item.nom} n'est pas de la faction ${faction}`;

  const { data: ailleurs } = await supabase
    .from("subscription_editions").select("month").eq(item.key, id).neq("month", month).limit(1);
  if (ailleurs && ailleurs.length > 0) return `le ${item.nom} appartient déjà à une autre édition`;

  // Déjà distribué par une autre voie (forge, enchère, attribution) : il ne
  // serait plus réservé aux abonnés du mois.
  const { data: detenus } = await supabase
    .from(item.prints).select("id").eq(item.fk, id).not("owner_id", "is", null).limit(1);
  if (detenus && detenus.length > 0) return `le ${item.nom} est déjà détenu par un joueur`;
  return null;
}

/** Réserve un élément à l'abonnement et retire ses exemplaires libres. */
export async function reserver(supabase: SupabaseClient, item: (typeof EDITION_ITEMS)[number], id: number) {
  // Pour un héros, le déclencheur de `heroes` retire lui-même les exemplaires
  // libres ; pour un plateau ou un dos, on le fait ici.
  await supabase.from(item.table).update({ subscription_only: true }).eq("id", id);
  if (item.key !== "hero_id") {
    await supabase.from(item.prints).delete().eq(item.fk, id).is("owner_id", null);
  }
}

/** Rend un élément au catalogue normal (il a été remplacé dans une édition
 *  pas encore publiée). */
export async function liberer(supabase: SupabaseClient, item: (typeof EDITION_ITEMS)[number], id: number) {
  await supabase.from(item.table).update({ subscription_only: false }).eq("id", id);
}
