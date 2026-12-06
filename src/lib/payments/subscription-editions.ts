// Éditions de l'abonnement — règles de composition, côté administration.
//
// Une édition réunit un héros, un plateau et un dos de la faction du mois.
// Le plateau est celui d'un CLAN de cette faction (il n'est utilisable que
// dans un deck de ce clan) ; le héros, s'il a un clan, est du même.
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

const MOIS = /^\d{4}-(0[1-9]|1[0-2])-01$/;
type Item = (typeof EDITION_ITEMS)[number];
const itemDe = (key: EditionItemKey): Item => EDITION_ITEMS.find((i) => i.key === key)!;

/** Affecte un élément à l'édition d'un mois — depuis sa propre fiche (héros,
 *  plateau, dos), sans passer par l'écran des éditions.
 *
 *  Rend un motif de refus, ou null si c'est fait. L'élément devient réservé à
 *  l'abonnement ; celui qu'il remplace, et l'édition qu'il quitte le cas
 *  échéant, sont libérés. Une édition publiée ne se touche plus. */
export async function affecterEdition(
  supabase: SupabaseClient, key: EditionItemKey, id: number, month: string,
): Promise<string | null> {
  if (!MOIS.test(month)) return "mois invalide (AAAA-MM-01)";
  const item = itemDe(key);

  const { data: row } = await supabase.from(item.table).select("faction").eq("id", id).maybeSingle();
  if (!row?.faction) return `le ${item.nom} doit avoir une faction`;

  const { data: cible } = await supabase.from("subscription_editions").select("*").eq("month", month).maybeSingle();
  if (cible?.published_at) return "cette édition est publiée : elle ne se modifie plus";
  if (cible?.[key] === id) return null;

  // Une édition est thématique : ses trois éléments sont de la même faction.
  const autres = EDITION_ITEMS.filter((i) => i.key !== key && cible?.[i.key] != null);
  if (cible && autres.length > 0 && cible.faction !== row.faction) {
    return `l'édition de ${month.slice(0, 7)} est à la faction ${cible.faction}`;
  }

  // Le plateau du mois est celui d'un clan, et le héros du mois doit pouvoir
  // le jouer : s'il a lui-même un clan, c'est le même.
  const refusClan = await refusDeClan(supabase, key, id, cible);
  if (refusClan) return refusClan;

  // L'élément vient peut-être d'une autre édition, pas encore publiée : il la quitte.
  const { data: ancienne } = await supabase
    .from("subscription_editions").select("month, published_at").eq(key, id).neq("month", month).maybeSingle();
  if (ancienne?.published_at) return `le ${item.nom} appartient à une édition déjà publiée`;
  if (ancienne) await supabase.from("subscription_editions").update({ [key]: null }).eq("month", ancienne.month);

  const refus = await refusElement(supabase, item, id, row.faction, month);
  if (refus) return refus;

  const remplace = (cible?.[key] as number | null | undefined) ?? null;
  const { error } = await supabase
    .from("subscription_editions")
    .upsert({ month, faction: row.faction, [key]: id }, { onConflict: "month" });
  if (error) return error.message;

  if (remplace != null) await liberer(supabase, item, remplace);
  await reserver(supabase, item, id);
  return null;
}

/** Clan d'un héros ou d'un plateau (les dos n'en ont pas). */
async function clanDe(supabase: SupabaseClient, table: "heroes" | "game_boards", id: number): Promise<string | null> {
  const { data } = await supabase.from(table).select("clan").eq("id", id).maybeSingle();
  return (data?.clan as string | null | undefined) ?? null;
}

/** Même règle, pour une édition composée d'un bloc (écran des éditions) :
 *  le plateau a un clan, et le héros, s'il en a un, est du même. */
export async function refusClanEdition(
  supabase: SupabaseClient, heroId: number | null, boardId: number | null,
): Promise<string | null> {
  if (boardId == null) return null;
  const clan = await clanDe(supabase, "game_boards", boardId);
  if (!clan) return "le plateau du mois doit avoir un clan";
  if (heroId == null) return null;
  const clanHeros = await clanDe(supabase, "heroes", heroId);
  return clanHeros && clanHeros !== clan
    ? `le héros est du clan ${clanHeros}, le plateau du clan ${clan}`
    : null;
}

async function refusDeClan(
  supabase: SupabaseClient, key: EditionItemKey, id: number, cible: Record<string, unknown> | null,
): Promise<string | null> {
  if (key === "card_back_id") return null;
  const clan = await clanDe(supabase, key === "board_id" ? "game_boards" : "heroes", id);
  if (key === "board_id" && !clan) return "le plateau du mois doit avoir un clan";

  const autreCle = key === "board_id" ? "hero_id" : "board_id";
  const autreId = cible?.[autreCle] as number | null | undefined;
  if (autreId == null || !clan) return null;
  const autreClan = await clanDe(supabase, autreCle === "board_id" ? "game_boards" : "heroes", autreId);
  if (autreClan && autreClan !== clan) {
    return key === "board_id"
      ? `le héros de cette édition est du clan ${autreClan}`
      : `le plateau de cette édition est du clan ${autreClan}`;
  }
  return null;
}

/** Retire un élément de son édition (non publiée) et le rend au catalogue
 *  normal. Rend un motif de refus, ou null (y compris s'il n'était dans aucune). */
export async function desaffecterEdition(
  supabase: SupabaseClient, key: EditionItemKey, id: number,
): Promise<string | null> {
  const item = itemDe(key);
  const { data: edition } = await supabase
    .from("subscription_editions").select("month, published_at").eq(key, id).maybeSingle();
  if (edition?.published_at) return `le ${item.nom} appartient à une édition publiée : il ne peut plus en sortir`;
  if (edition) await supabase.from("subscription_editions").update({ [key]: null }).eq("month", edition.month);
  await liberer(supabase, item, id);
  return null;
}

/** Champs imposés à un élément « du mois » : Peu Commun, sans tirage (ses
 *  exemplaires ne naissent qu'à la livraison), jamais élément par défaut. */
export const CHAMPS_DU_MOIS = { rarity: "Peu Commune", max_prints: null, is_default: false } as const;

/** L'élément appartient-il à une édition ? (Sa faction ne doit alors plus
 *  changer : l'édition est thématique.) */
export async function dansUneEdition(supabase: SupabaseClient, key: EditionItemKey, id: number): Promise<boolean> {
  const { data } = await supabase.from("subscription_editions").select("month").eq(key, id).limit(1);
  return !!data && data.length > 0;
}

/** Applique le `subscription_month` reçu par une route d'administration :
 *  une chaîne rattache l'élément à l'édition de ce mois, `null` l'en retire,
 *  toute autre valeur (champ absent) ne fait rien. Rend un motif de refus ou null. */
export async function appliquerMoisEdition(
  supabase: SupabaseClient, key: EditionItemKey, id: number, valeur: unknown,
): Promise<string | null> {
  if (typeof valeur === "string") return affecterEdition(supabase, key, id, valeur);
  if (valeur === null) return desaffecterEdition(supabase, key, id);
  return null;
}
