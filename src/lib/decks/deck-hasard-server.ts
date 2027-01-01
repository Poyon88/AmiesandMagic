// DECK AU HASARD — côté serveur : lit ce que le joueur (ou l'ordinateur) peut
// utiliser, tire le deck (`game/deck-hasard.ts`) et l'enregistre comme deck
// ÉPHÉMÈRE (`decks.is_random`). Tout se fait ici, avec le client de service :
// le navigateur ne peut pas forger la collection qui borne son tirage.
import type { SupabaseClient } from "@supabase/supabase-js";
import { ALLIANCES, estAllianceTransverse } from "@/lib/card-engine/constants";
import { readAllianceUnlocks } from "@/lib/game/allianceUnlocks";
import { decorsPermis } from "@/lib/game/board-faction";
import { entitlementsFromProfile, isCardOwned, type OwnershipContext } from "@/lib/game/collection";
import { factionsTirables, genererDeckAuHasard, type HerosTirable } from "@/lib/game/deck-hasard";
import { onlyPlayable } from "@/lib/game/deck-rules";
import { getFormatFilterByCode } from "@/lib/game/format-legality";
import { FEATURED_FORMAT_CODE } from "@/lib/game/format-order";
import type { Card, FormatCode } from "@/lib/game/types";
import { fetchAllRows } from "@/lib/supabase/fetchAllRows";

/** Pour qui l'on tire : le joueur (sa collection) ou l'ordinateur (tout le
 *  catalogue jouable). */
export type Tireur = "moi" | "ordinateur";
export type Portee = { portee: "tout" } | { portee: "alliance"; valeur: string } | { portee: "faction"; valeur: string };
export interface FactionTirable { faction: string; alliance: string }

// Ce que lisent le tirage, la possession et le décompte des capacités.
const COLONNES_CARTE = "id, name, mana_cost, card_type, rarity, alliance, faction, set_id, status, deckable, card_year, card_month, effect_text, keywords, keyword_instances, spell_keywords, spell_effects, capabilities";
const JOURS_DE_GARDE = 7;

interface Vivier { cartes: Card[]; heros: (HerosTirable & { alliance: string | null })[] }

async function lireVivier(db: SupabaseClient, userId: string, pour: Tireur): Promise<Vivier> {
  const [toutes, herosActifs] = await Promise.all([
    fetchAllRows<Card>((from, to) =>
      db.from("cards").select(COLONNES_CARTE).not("faction", "is", null).in("card_type", ["creature", "spell"]).order("id").range(from, to) as never,
      { label: "catalogue du deck au hasard" }),
    db.from("heroes").select("id, faction, alliance, rarity").eq("is_active", true).not("faction", "is", null),
  ]);
  if (herosActifs.error) throw new Error(`héros : ${herosActifs.error.message}`);
  const dansLeFormat = getFormatFilterByCode(FEATURED_FORMAT_CODE as FormatCode);
  const jouables = onlyPlayable(toutes).filter((c) => !estAllianceTransverse(c.alliance) && dansLeFormat(c));
  const tousHeros = (herosActifs.data ?? []) as { id: number; faction: string; alliance: string | null; rarity: string | null }[];
  if (pour === "ordinateur") return { cartes: jouables, heros: tousHeros };

  const [{ data: profil }, collection, exemplaires, alliances, herosAcquis] = await Promise.all([
    db.from("profiles").select("*").eq("id", userId).maybeSingle(),
    fetchAllRows<{ card_id: number }>((from, to) =>
      db.from("user_collections").select("card_id").eq("user_id", userId).order("card_id").range(from, to),
      { label: "collection" }),
    fetchAllRows<{ card_id: number }>((from, to) =>
      db.from("card_prints").select("card_id").eq("owner_id", userId).order("card_id").range(from, to),
      { label: "exemplaires" }),
    readAllianceUnlocks(db, userId),
    db.from("user_hero_prints").select("hero_id").eq("user_id", userId),
  ]);
  // Même règle que la collection et le constructeur de deck.
  const toutLeCatalogue = profil?.role === "testeur" || profil?.role === "admin";
  const ctx: OwnershipContext = {
    ownsEverything: toutLeCatalogue,
    collectedCardIds: new Set([...collection, ...exemplaires].map((r) => r.card_id)),
    ...entitlementsFromProfile(profil, alliances),
  };
  // Héros : les Communs sont à tout le monde, les autres s'acquièrent
  // (règle de /api/heroes/owned).
  const acquis = new Set(((herosAcquis.data ?? []) as { hero_id: number }[]).map((r) => r.hero_id));
  return {
    cartes: jouables.filter((c) => isCardOwned(c, ctx)),
    heros: tousHeros.filter((h) => toutLeCatalogue || (h.rarity ?? "Commune") === "Commune" || acquis.has(h.id)),
  };
}

function enFactions(v: Vivier): FactionTirable[] {
  const alliance = new Map(v.heros.map((h) => [h.faction as string, h.alliance]));
  return factionsTirables(v.cartes, v.heros)
    .map((faction) => ({ faction, alliance: alliance.get(faction) ?? "" }))
    .filter((f) => !!ALLIANCES[f.alliance]);
}

/** Factions où un deck au hasard est possible pour ce tireur. */
export async function factionsTirablesPour(db: SupabaseClient, userId: string, pour: Tireur): Promise<FactionTirable[]> {
  return enFactions(await lireVivier(db, userId, pour));
}

export type DeckHasardCree =
  | { ok: true; deckId: number; nom: string; faction: string; alliance: string }
  | { ok: false; code: "aucune_faction" | "portee_invalide" };

/** Tire et enregistre un deck éphémère. `rng` : Math.random — le deck est figé
 *  en base, rien n'est à rejouer. */
export async function creerDeckAuHasard(
  db: SupabaseClient, userId: string, pour: Tireur, portee: Portee, rng: () => number = Math.random,
): Promise<DeckHasardCree> {
  const vivier = await lireVivier(db, userId, pour);
  const candidates = enFactions(vivier).filter((f) =>
    portee.portee === "tout" || (portee.portee === "alliance" ? f.alliance === portee.valeur : f.faction === portee.valeur));
  if (candidates.length === 0) return { ok: false, code: portee.portee === "tout" ? "aucune_faction" : "portee_invalide" };
  const choisie = candidates[Math.min(candidates.length - 1, Math.floor(rng() * candidates.length))];
  const deck = genererDeckAuHasard({ cartes: vivier.cartes, heros: vivier.heros, faction: choisie.faction, rng });
  // `enFactions` a vérifié la faisabilité avec une autre suite de tirages : un
  // échec ici reste possible sur un vivier tout juste suffisant.
  if (!deck) return { ok: false, code: "aucune_faction" };

  const [{ data: format }, { data: plateaux }, { data: dos }] = await Promise.all([
    db.from("formats").select("id").eq("code", FEATURED_FORMAT_CODE).maybeSingle(),
    db.from("game_boards").select("id, alliance, faction, rarity").eq("is_active", true).order("id"),
    db.from("card_backs").select("id, alliance, faction, rarity").eq("is_active", true).order("id"),
  ]);
  const commun = <T extends { rarity: string | null }>(l: T[] | null) => (l ?? []).filter((d) => (d.rarity ?? "Commune") === "Commune");
  const nom = `Hasard · ${choisie.faction}`;
  const { data: cree, error } = await db.from("decks").insert({
    user_id: userId, name: nom, hero_id: deck.heroId, format_id: format?.id ?? null, is_random: true,
    board_id: decorsPermis(commun(plateaux), choisie.faction)[0]?.id ?? null,
    card_back_id: decorsPermis(commun(dos), choisie.faction)[0]?.id ?? null,
  }).select("id").single();
  if (error) throw new Error(`deck au hasard : ${error.message}`);
  const deckId = cree.id as number;
  const { error: errCartes } = await db.from("deck_cards").insert(deck.cards.map((c) => ({ deck_id: deckId, ...c })));
  if (errCartes) {
    await db.from("decks").delete().eq("id", deckId);
    throw new Error(`cartes du deck au hasard : ${errCartes.message}`);
  }
  await purgerAnciens(db, userId, deckId).catch((e) => console.warn("[deck au hasard] ménage :", (e as Error).message));
  return { ok: true, deckId, nom, faction: choisie.faction, alliance: choisie.alliance };
}

/** Supprime les decks éphémères de `userId` vieux de plus d'une semaine, sauf
 *  ceux qu'un match référence : c'est par eux que l'équilibrage reconnaît une
 *  partie jouée au hasard. */
async function purgerAnciens(db: SupabaseClient, userId: string, saufId: number): Promise<void> {
  const limite = new Date(Date.now() - JOURS_DE_GARDE * 86_400_000).toISOString();
  const { data } = await db.from("decks").select("id").eq("user_id", userId).eq("is_random", true).lt("created_at", limite).neq("id", saufId);
  const ids = ((data ?? []) as { id: number }[]).map((d) => d.id);
  if (ids.length === 0) return;
  const liste = ids.join(",");
  const { data: matchs } = await db.from("matches").select("player1_deck_id, player2_deck_id")
    .or(`player1_deck_id.in.(${liste}),player2_deck_id.in.(${liste})`);
  const gardes = new Set(((matchs ?? []) as { player1_deck_id: number | null; player2_deck_id: number | null }[])
    .flatMap((m) => [m.player1_deck_id, m.player2_deck_id]));
  const aSupprimer = ids.filter((id) => !gardes.has(id));
  if (aSupprimer.length > 0) await db.from("decks").delete().in("id", aSupprimer);
}
