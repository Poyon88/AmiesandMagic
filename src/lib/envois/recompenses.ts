// La RÉCOMPENSE d'un envoi : assainissement, objets offrables, lecture en clair.
import type { SupabaseClient } from "@supabase/supabase-js";
import { PLAFONDS, type ItemKind, type RewardItem, type Rewards } from "./types";

const KINDS: ItemKind[] = ["card", "hero", "board", "card_back"];

/** Où vit chaque nature d'objet : sa table de catalogue, son image, et — pour
 *  les objets à exemplaires — la table des exemplaires et leur colonne. */
export const OBJETS: Record<ItemKind, { table: string; image: string; prints: string | null; fk: string | null; nom: string }> = {
  card: { table: "cards", image: "image_url", prints: null, fk: null, nom: "Carte" },
  hero: { table: "heroes", image: "thumbnail_url", prints: "hero_prints", fk: "hero_id", nom: "Héros" },
  board: { table: "game_boards", image: "image_url", prints: "user_board_prints", fk: "board_id", nom: "Plateau" },
  card_back: { table: "card_backs", image: "image_url", prints: "user_card_back_prints", fk: "card_back_id", nom: "Dos de carte" },
};

const entier = (v: unknown, max: number): number =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(0, Math.floor(v))) : 0;

/** Récompense reçue du navigateur → récompense sûre. Les montants sont bornés
 *  (PLAFONDS), les objets dédoublonnés ; l'existence des objets est vérifiée
 *  à part, en base (`detaillerObjets`). */
export function assainirRecompense(brut: unknown): Rewards {
  const o = (brut && typeof brut === "object" ? brut : {}) as Record<string, unknown>;
  const vus = new Set<string>();
  const items: RewardItem[] = [];
  for (const it of Array.isArray(o.items) ? o.items : []) {
    const x = (it && typeof it === "object" ? it : {}) as Record<string, unknown>;
    const kind = x.kind as ItemKind;
    const id = typeof x.id === "number" && Number.isInteger(x.id) && x.id > 0 ? x.id : null;
    if (!KINDS.includes(kind) || id == null || vus.has(`${kind}:${id}`)) continue;
    vus.add(`${kind}:${id}`);
    // Une carte n'a pas d'exemplaire : son mode est sans objet.
    items.push({ kind, id, mode: kind !== "card" && x.mode === "print" ? "print" : "extra" });
    if (items.length >= PLAFONDS.items) break;
  }
  return {
    gold: entier(o.gold, PLAFONDS.gold),
    essence: entier(o.essence, PLAFONDS.essence),
    tickets: entier(o.tickets, PLAFONDS.tickets),
    items,
  };
}

export const recompenseVide = (r: Rewards) => r.gold === 0 && r.essence === 0 && r.tickets === 0 && r.items.length === 0;

export interface ObjetDetaille extends RewardItem {
  name: string;
  rarity: string | null;
  image: string | null;
  /** Exemplaires du tirage encore libres (objets à exemplaires seulement). */
  libres: number | null;
}

/** Complète les objets d'une récompense (nom, rareté, image, exemplaires
 *  libres). Rend aussi ceux qui n'existent pas, pour refuser l'envoi. */
export async function detaillerObjets(db: SupabaseClient, items: RewardItem[]): Promise<{ objets: ObjetDetaille[]; inconnus: RewardItem[] }> {
  const objets: ObjetDetaille[] = [];
  const inconnus: RewardItem[] = [];
  for (const kind of KINDS) {
    const lot = items.filter((i) => i.kind === kind);
    if (lot.length === 0) continue;
    const def = OBJETS[kind];
    const { data, error } = await db.from(def.table).select(`id, name, rarity, ${def.image}`).in("id", lot.map((i) => i.id));
    if (error) throw new Error(`Lecture des objets (${def.table}) : ${error.message}`);
    const parId = new Map((data as unknown as Record<string, unknown>[] ?? []).map((l) => [l.id as number, l]));
    for (const it of lot) {
      const l = parId.get(it.id);
      if (!l) { inconnus.push(it); continue; }
      let libres: number | null = null;
      if (def.prints && def.fk) {
        const { count } = await db.from(def.prints).select("id", { count: "exact", head: true })
          .eq(def.fk, it.id).is("owner_id", null).gt("max_prints", 0);
        libres = count ?? 0;
      }
      objets.push({ ...it, name: String(l.name ?? ""), rarity: (l.rarity as string | null) ?? null, image: (l[def.image] as string | null) ?? null, libres });
    }
  }
  // Ordre de saisie conservé.
  const rang = new Map(items.map((i, n) => [`${i.kind}:${i.id}`, n]));
  objets.sort((a, b) => rang.get(`${a.kind}:${a.id}`)! - rang.get(`${b.kind}:${b.id}`)!);
  return { objets, inconnus };
}

/** La récompense en une ligne, pour l'historique et pour l'aide à la rédaction. */
export function libelleRecompense(r: Rewards, noms?: Map<string, string>): string {
  const parts: string[] = [];
  if (r.gold) parts.push(`${r.gold} or`);
  if (r.essence) parts.push(`${r.essence} essence`);
  if (r.tickets) parts.push(`${r.tickets} ticket${r.tickets > 1 ? "s" : ""}`);
  for (const it of r.items) parts.push(`${OBJETS[it.kind].nom.toLowerCase()} « ${noms?.get(`${it.kind}:${it.id}`) ?? `n° ${it.id}`} »`);
  return parts.join(" + ");
}
