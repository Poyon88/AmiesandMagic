// Côté serveur du mode « contre l'ordinateur » : qui y a droit, et quels decks
// l'ordinateur peut jouer. Lectures en service role, AUCUNE écriture.
import type { SupabaseClient } from "@supabase/supabase-js";
import { getAdminClient, getAuthUser } from "@/lib/admin/requireAdmin";
import { indisponiblesParDeck } from "@/lib/decks/indisponiblesParDeck";
import { herosHorsFactionParDeck } from "@/lib/decks/herosHorsFactionParDeck";
import { objetsParDeck } from "@/lib/decks/objetsParDeck";
import { DECK_SIZE } from "@/lib/game/constants";
import { accesSolo } from "./acces";

export interface ContexteSolo { userId: string; role: string | null; db: SupabaseClient }

/** L'appelant, s'il est connecté et a accès au mode. */
export async function contexteSolo(): Promise<ContexteSolo | { error: string; status: number }> {
  const user = await getAuthUser();
  if (!user) return { error: "unauthenticated", status: 401 };
  const db = getAdminClient();
  const { data: profil } = await db.from("profiles").select("role").eq("id", user.id).maybeSingle();
  const role = (profil?.role as string | null) ?? null;
  if (!accesSolo(role)) return { error: "forbidden", status: 403 };
  return { userId: user.id, role, db };
}

type LigneDeck = {
  id: number; name: string; user_id: string; hero_id: number | null; is_bot_deck?: boolean;
  deck_cards: { card_id: number; quantity: number }[];
  heroes: { name: string; alliance: string | null; faction: string | null; race: string | null } | null;
};

export interface DeckOrdinateur { id: number; name: string; hero: string | null; alliance: string | null; faction: string | null }

const COLONNES = "id, name, user_id, hero_id, is_bot_deck, deck_cards(card_id, quantity), heroes(name, alliance, faction, race)";

/** Ids des decks JOUABLES parmi `decks` : 50 cartes, un héros, ni objet ni
 *  carte retirée — les règles de lancement de /play. */
export async function decksJouables(db: SupabaseClient, decks: LigneDeck[]): Promise<Set<number>> {
  const [objets, indisponibles, herosHorsFaction] = await Promise.all([objetsParDeck(db, decks), indisponiblesParDeck(db, decks), herosHorsFactionParDeck(db, decks)]);
  return new Set(decks
    .filter((d) => d.hero_id != null && !objets.has(d.id) && !indisponibles.has(d.id) && !herosHorsFaction.has(d.id))
    .filter((d) => d.deck_cards.reduce((s, c) => s + c.quantity, 0) === DECK_SIZE)
    .map((d) => d.id));
}

/** Decks marqués « ordinateur » ET jouables, triés par nom. */
export async function decksOrdinateur(db: SupabaseClient): Promise<DeckOrdinateur[]> {
  const { data, error } = await db.from("decks").select(COLONNES).eq("is_bot_deck", true).eq("is_random", false).order("name");
  if (error) throw new Error(`[solo] decks de l'ordinateur : ${error.message}`);
  const lignes = (data ?? []) as unknown as LigneDeck[];
  const jouables = await decksJouables(db, lignes);
  return lignes.filter((d) => jouables.has(d.id)).map((d) => ({
    id: d.id, name: d.name, hero: d.heroes?.name ?? null, alliance: d.heroes?.alliance ?? null, faction: d.heroes?.faction ?? null,
  }));
}

const enAdversaire = (d: LigneDeck): DeckOrdinateur => ({
  id: d.id, name: d.name, hero: d.heroes?.name ?? null, alliance: d.heroes?.alliance ?? null, faction: d.heroes?.faction ?? null,
});

/** Les decks JOUABLES de `userId` : il peut aussi les confier à l'ordinateur,
 *  pour éprouver un de ses decks contre un autre. Récents d'abord. */
export async function decksDuJoueur(db: SupabaseClient, userId: string): Promise<DeckOrdinateur[]> {
  const { data, error } = await db.from("decks").select(COLONNES).eq("user_id", userId).eq("is_random", false).order("updated_at", { ascending: false });
  if (error) throw new Error(`[solo] decks du joueur : ${error.message}`);
  const lignes = (data ?? []) as unknown as LigneDeck[];
  const jouables = await decksJouables(db, lignes);
  return lignes.filter((d) => jouables.has(d.id)).map(enAdversaire);
}

/** Le deck que l'ordinateur jouera, s'il y a droit : un deck prédéfini, ou un
 *  deck jouable de `userId` lui-même. Jamais le deck d'un autre joueur. */
export async function deckAdverse(db: SupabaseClient, userId: string, botDeckId: number): Promise<DeckOrdinateur | null> {
  const predefini = (await decksOrdinateur(db)).find((d) => d.id === botDeckId);
  if (predefini) return predefini;
  const mien = await deckDuJoueur(db, userId, botDeckId);
  return mien ? enAdversaire(mien) : null;
}

/** Un deck de `userId`, s'il est jouable. */
export async function deckDuJoueur(db: SupabaseClient, userId: string, deckId: number): Promise<LigneDeck | null> {
  const { data } = await db.from("decks").select(COLONNES).eq("id", deckId).eq("user_id", userId).maybeSingle();
  const deck = data as unknown as LigneDeck | null;
  if (!deck) return null;
  return (await decksJouables(db, [deck])).has(deck.id) ? deck : null;
}

/** Decks des comptes du personnel, pour la page d'admin (marqués ou non). */
export async function decksDuPersonnel(db: SupabaseClient): Promise<(DeckOrdinateur & { owner: string; marque: boolean; jouable: boolean })[]> {
  const { data: profils } = await db.from("profiles").select("id, username").in("role", ["admin", "testeur"]);
  const noms = new Map((profils ?? []).map((p) => [p.id as string, (p.username as string | null) ?? "?"]));
  if (noms.size === 0) return [];
  const { data, error } = await db.from("decks").select(COLONNES).in("user_id", [...noms.keys()]).eq("is_random", false).order("name");
  if (error) throw new Error(`[solo] decks du personnel : ${error.message}`);
  const lignes = (data ?? []) as unknown as LigneDeck[];
  const jouables = await decksJouables(db, lignes);
  return lignes.map((d) => ({
    id: d.id, name: d.name, hero: d.heroes?.name ?? null, alliance: d.heroes?.alliance ?? null, faction: d.heroes?.faction ?? null,
    owner: noms.get(d.user_id) ?? "?", marque: d.is_bot_deck === true, jouable: jouables.has(d.id),
  }));
}
