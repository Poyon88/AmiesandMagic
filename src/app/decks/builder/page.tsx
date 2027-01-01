import { createClient } from "@/lib/supabase/server";
import { entitlementsFromProfile } from "@/lib/game/collection";
import { readAllianceUnlocks } from "@/lib/game/allianceUnlocks";
import { redirect } from "next/navigation";
import { getLocale } from "next-intl/server";
import DeckBuilder from "@/components/deck/DeckBuilder";
import { localizeCardsInPlace } from "@/lib/cards/localizeCard";
import { normalizeLocale } from "@/i18n/config";
import { fetchAllRows } from "@/lib/supabase/fetchAllRows";
import type { Card, GameFormat } from "@/lib/game/types";
import { formatsConstructibles } from "@/lib/game/format-access";

export const dynamic = "force-dynamic";

export default async function DeckBuilderPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string }>;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  // Fetch all cards, heroes, sets, formats, profile, collection, and boards
  const [{ data: cards }, { data: heroes }, { data: sets }, { data: formats }, { data: profile }, { data: userCollection }, { data: ownedPrints }, { data: allBoards }, { data: ownedBoardPrints }, { data: allCardBacks }, { data: ownedCardBackPrints }] = await Promise.all([
    // Catalogue PAGINÉ : au-delà de 1 000 cartes, un `select` nu en perd une
    // partie au hasard et le joueur voit sa collection amputée sans erreur.
    // L'`id` final donne l'ordre TOTAL qu'exige la pagination (`mana_cost` et
    // `name` ne départagent pas les ex æquo).
    fetchAllRows<Card>(
      (from, to) =>
        supabase.from("cards").select("*").order("mana_cost").order("name").order("id").range(from, to),
      { label: "Lecture du catalogue" },
    ).then((data) => ({ data })),
    supabase
      .from("heroes")
      .select("*")
      .order("id"),
    supabase
      .from("sets")
      .select("*")
      .order("name"),
    supabase
      .from("formats")
      .select("*")
      .order("id"),
    supabase
      .from("profiles")
      // select("*") volontaire : tant que la migration du modèle de droits
      // n'est pas appliquée, nommer les colonnes ferait ÉCHOUER la requête
      // entière — et le joueur perdrait aussi son `role` au passage.
      .select("*")
      .eq("id", user.id)
      .single(),
    supabase
      .from("user_collections")
      .select("card_id")
      .eq("user_id", user.id),
    supabase
      .from("card_prints")
      .select("card_id")
      .eq("owner_id", user.id),
    supabase
      .from("game_boards")
      .select("id, name, image_url, rarity, max_prints, is_default, alliance, faction")
      .eq("is_active", true),
    supabase
      .from("user_board_prints")
      .select("id, board_id, print_number, max_prints")
      .eq("owner_id", user.id),
    supabase
      .from("card_backs")
      .select("id, name, image_url, rarity, max_prints, is_default, alliance, faction")
      .eq("is_active", true),
    supabase
      .from("user_card_back_prints")
      .select("id, card_back_id, print_number, max_prints")
      .eq("owner_id", user.id),
  ]);

  // i18n : traduit nom + ambiance en place (surface d'affichage ; effect_text
  // reste FR canonique pour la reconstruction d'effet).
  const locale = normalizeLocale(await getLocale());
  const localizedCards = await localizeCardsInPlace(supabase, cards ?? [], locale);

  // Les alliances achetées en boutique, en plus de celle offerte. Même lecture
  // que la collection : les deux écrans doivent voir exactement les mêmes
  // cartes possédées, sinon une carte visible ici serait refusée à la sauvegarde.
  const allianceUnlocks = await readAllianceUnlocks(supabase, user.id);

  // Même règle que la collection et la liste des decks : admin et testeur
  // disposent de tout le catalogue pour monter des decks de test.
  const isTester = profile?.role === "testeur" || profile?.role === "admin";
  const printCardIds = (ownedPrints ?? []).map(r => r.card_id);
  const collectedCardIds = [...new Set([
    ...(userCollection ?? []).map(r => r.card_id),
    ...printCardIds,
  ])];

  // If editing, fetch existing deck
  const params = await searchParams;
  const deckId = params.id ? parseInt(params.id) : null;
  let existingDeck = null;
  let existingDeckCards: { card_id: number; quantity: number }[] = [];

  if (deckId) {
    const { data: deck } = await supabase
      .from("decks")
      .select("*")
      .eq("id", deckId)
      .eq("user_id", user.id)
      // Un deck au hasard est éphémère : il ne s'ouvre pas dans le constructeur.
      .eq("is_random", false)
      .single();

    if (deck) {
      existingDeck = { id: deck.id, name: deck.name, hero_id: deck.hero_id, format_id: deck.format_id ?? null, board_id: deck.board_id ?? null, card_back_id: deck.card_back_id ?? null };
      const { data: deckCards } = await supabase
        .from("deck_cards")
        .select("card_id, quantity")
        .eq("deck_id", deckId);
      existingDeckCards = deckCards ?? [];
    }
  }

  // Formats constructibles : les ouverts et le format de compétition (signalé
  // « non disponible actuellement » quand il est fermé) ; tous pour un admin.
  // Le format d'un deck existant est toujours joint : on ne perd pas la main
  // sur un deck parce que son format n'est plus proposé.
  const isAdmin = profile?.role === "admin";
  const tousFormats = (formats ?? []) as GameFormat[];
  const constructibles = formatsConstructibles(tousFormats, isAdmin);
  const formatsDuBuilder = [
    ...constructibles,
    ...tousFormats.filter(
      (f) => f.id === existingDeck?.format_id && !constructibles.some((c) => c.id === f.id),
    ),
  ];

  return (
    <DeckBuilder
      cards={localizedCards}
      heroes={heroes ?? []}
      userId={user.id}
      existingDeck={existingDeck}
      existingDeckCards={existingDeckCards}
      sets={sets ?? []}
      formats={formatsDuBuilder}
      collectedCardIds={collectedCardIds}
      isTester={isTester}
      canUseDrafts={profile?.role === "admin" || profile?.role === "testeur"}
      entitlements={entitlementsFromProfile(profile, allianceUnlocks)}
      boards={allBoards ?? []}
      ownedBoardPrints={ownedBoardPrints ?? []}
      cardBacks={allCardBacks ?? []}
      ownedCardBackPrints={ownedCardBackPrints ?? []}
    />
  );
}
