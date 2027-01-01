import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import DeckList from "@/components/deck/DeckList";
import { entitlementsFromProfile } from "@/lib/game/collection";
import { readAllianceUnlocks } from "@/lib/game/allianceUnlocks";
import { deckPlayability } from "@/lib/game/deckPlayability";
import { objetsParDeck } from "@/lib/decks/objetsParDeck";
import { indisponiblesParDeck } from "@/lib/decks/indisponiblesParDeck";
import { herosHorsFactionParDeck } from "@/lib/decks/herosHorsFactionParDeck";
import { formatEstFerme } from "@/lib/game/format-access";

export const dynamic = "force-dynamic";

export default async function DecksPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const { data: decks } = await supabase
    .from("decks")
    .select(
      `
      *,
      deck_cards (
        card_id,
        quantity
      )
    `
    )
    .eq("user_id", user.id)
    // Les decks au hasard sont éphémères : jamais listés.
    .eq("is_random", false)
    .order("updated_at", { ascending: false });

  // JOUABILITÉ — un deck n'est construit qu'avec des cartes possédées, mais une
  // alliance reprise après remboursement peut le rendre injouable APRÈS coup. On
  // le garde, on le signale, et on dit quoi racheter.
  //
  // Le rôle spécial (testeur/admin) possède tout par construction : inutile de
  // charger quoi que ce soit pour lui, et le calcul l'aurait de toute façon
  // déclaré jouable.
  const { data: profile } = await supabase
    .from("profiles")
    // select("*") comme les autres écrans : nommer les colonnes ferait échouer
    // la requête entière tant que la migration des droits n'est pas appliquée.
    .select("*")
    .eq("id", user.id)
    .single();

  const role = profile?.role ?? "player";
  const ownsEverything = role === "testeur" || role === "admin";

  const playabilityByDeck = new Map<number, ReturnType<typeof deckPlayability>>();

  if (!ownsEverything) {
    const deckCardIds = [
      ...new Set(
        (decks ?? []).flatMap((d) =>
          (d.deck_cards as { card_id: number }[]).map((dc) => dc.card_id),
        ),
      ),
    ];

    if (deckCardIds.length > 0) {
      const [{ data: deckCards }, { data: userCollection }, { data: ownedPrints }, allianceUnlocks] =
        await Promise.all([
          supabase.from("cards").select("id, alliance, rarity, set_id").in("id", deckCardIds),
          supabase.from("user_collections").select("card_id").eq("user_id", user.id),
          supabase.from("card_prints").select("card_id").eq("owner_id", user.id),
          readAllianceUnlocks(supabase, user.id),
        ]);

      const cardById = new Map(
        (deckCards ?? []).map((c) => [c.id as number, c as Parameters<typeof deckPlayability>[0][number]]),
      );
      const ctx = {
        ownsEverything: false,
        collectedCardIds: new Set([
          ...(userCollection ?? []).map((r) => r.card_id as number),
          ...(ownedPrints ?? []).map((r) => r.card_id as number),
        ]),
        ...entitlementsFromProfile(profile, allianceUnlocks),
      };

      for (const deck of decks ?? []) {
        const cards = (deck.deck_cards as { card_id: number }[])
          .map((dc) => cardById.get(dc.card_id))
          .filter((c): c is NonNullable<typeof c> => c != null);
        playabilityByDeck.set(deck.id as number, deckPlayability(cards, ctx));
      }
    }
  }

  // Format names for the per-deck badge + the format filter. Separate lookup
  // (not an embedded FK join) per the project's Supabase guidelines. `code` is
  // the stable key used to localise the format label client-side (vocab.formats).
  const formatById = new Map<number, { code: string; name: string }>();
  const { data: formats } = await supabase
    .from("formats")
    .select("id, code, name, is_active")
    .order("id");
  const tousFormats = (formats ?? []) as { id: number; code: string; name: string; is_active: boolean }[];
  for (const f of tousFormats) {
    formatById.set(f.id, { code: f.code, name: f.name });
  }
  // Format fermé : le deck reste modifiable, mais ne se joue pas — on le dit,
  // à tout le monde, admin compris.

  // Hero thumbnails fetched via a separate lookup (decks.hero_id → heroes.id),
  // not an embedded FK join, per the project's Supabase guidelines.
  const heroIds = [
    ...new Set(
      (decks ?? [])
        .map((d) => d.hero_id as number | null)
        .filter((id): id is number => id != null)
    ),
  ];
  const heroThumbById = new Map<number, string | null>();
  if (heroIds.length > 0) {
    const { data: heroes } = await supabase
      .from("heroes")
      .select("id, thumbnail_url")
      .in("id", heroIds);
    for (const h of (heroes ?? []) as { id: number; thumbnail_url: string | null }[]) {
      heroThumbById.set(h.id, h.thumbnail_url ?? null);
    }
  }

  // Decks enregistrés avant la règle « pas d'objets » : signalés, pas modifiés.
  // Et ceux qui contiennent une carte passée Retirée/Exclue depuis.
  // Et ceux dont le héros n'est pas de la faction de leurs cartes.
  const deckRows = (decks ?? []) as { id: number; hero_id: number | null; deck_cards: { card_id: number; quantity: number }[] }[];
  const [objetsDesDecks, indisponiblesDesDecks, herosHorsFaction] = await Promise.all([
    objetsParDeck(supabase, deckRows),
    indisponiblesParDeck(supabase, deckRows),
    herosHorsFactionParDeck(supabase, deckRows),
  ]);

  const decksWithCount = (decks ?? []).map((deck) => {
    const formatId = (deck.format_id as number | null) ?? null;
    return {
      ...deck,
      cardCount: (deck.deck_cards as { quantity: number }[]).reduce(
        (sum: number, dc: { quantity: number }) => sum + dc.quantity,
        0
      ),
      heroThumbnail:
        deck.hero_id != null ? heroThumbById.get(deck.hero_id) ?? null : null,
      formatId,
      formatCode: formatId != null ? formatById.get(formatId)?.code ?? null : null,
      formatName: formatId != null ? formatById.get(formatId)?.name ?? null : null,
      formatFerme: formatEstFerme(formatId, tousFormats, false),
      // Absent de la table ⇒ jouable : c'est le cas de l'immense majorité, et
      // le défaut ne doit jamais être « injouable ».
      missingAlliances: playabilityByDeck.get(deck.id as number)?.missingAlliances ?? [],
      missingCount: playabilityByDeck.get(deck.id as number)?.missingCount ?? 0,
      itemCount: objetsDesDecks.get(deck.id as number) ?? 0,
      unavailableCount: indisponiblesDesDecks.get(deck.id as number) ?? 0,
      heroOffFaction: herosHorsFaction.has(deck.id as number),
    };
  });

  return <DeckList decks={decksWithCount} />;
}
