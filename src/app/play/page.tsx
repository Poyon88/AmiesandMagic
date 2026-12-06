import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import MatchmakingQueue from "@/components/game/MatchmakingQueue";
import { objetsParDeck } from "@/lib/decks/objetsParDeck";
import { indisponiblesParDeck } from "@/lib/decks/indisponiblesParDeck";
import { formatEstFerme, formatsProposes } from "@/lib/game/format-access";
import type { GameFormat } from "@/lib/game/types";

export const dynamic = "force-dynamic";

export default async function PlayPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  // Fetch user's valid decks (50 cards) and formats
  const [{ data: decks }, { data: tousFormats }, { data: profile }] = await Promise.all([
    supabase
      .from("decks")
      .select(
        `
        *,
        deck_cards (card_id, quantity)
      `
      )
      .eq("user_id", user.id)
      .order("updated_at", { ascending: false }),
    supabase
      .from("formats")
      .select("*")
      .order("id"),
    supabase.from("profiles").select("role").eq("id", user.id).single(),
  ]);

  // Un format fermé n'existe pas pour un joueur : ni bouton, ni deck à lancer.
  // L'admin les garde tous, pour éprouver un événement avant de l'ouvrir.
  const isAdmin = profile?.role === "admin";
  const formatsConnus = (tousFormats ?? []) as GameFormat[];
  const formats = formatsProposes(formatsConnus, isAdmin);

  // Un deck qui contient encore des objets (enregistré avant la règle) ne se
  // lance pas : la page des decks le signale, le constructeur dit quoi retirer.
  // Idem pour un deck contenant une carte passée Retirée/Exclue.
  const deckRows = (decks ?? []) as { id: number; deck_cards: { card_id: number; quantity: number }[] }[];
  const [objets, indisponibles] = await Promise.all([
    objetsParDeck(supabase, deckRows),
    indisponiblesParDeck(supabase, deckRows),
  ]);

  const validDecks = (decks ?? [])
    .filter((deck) => !objets.has(deck.id as number) && !indisponibles.has(deck.id as number))
    .filter((deck) => !formatEstFerme(deck.format_id as number | null, formatsConnus, isAdmin))
    .map((deck) => ({
      ...deck,
      cardCount: (deck.deck_cards as { quantity: number }[]).reduce(
        (sum: number, dc: { quantity: number }) => sum + dc.quantity,
        0
      ),
    }))
    .filter((deck) => deck.cardCount === 50);

  return <MatchmakingQueue userId={user.id} validDecks={validDecks} formats={formats} />;
}
