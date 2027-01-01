import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import MatchmakingQueue from "@/components/game/MatchmakingQueue";
import { objetsParDeck } from "@/lib/decks/objetsParDeck";
import { indisponiblesParDeck } from "@/lib/decks/indisponiblesParDeck";
import { herosHorsFactionParDeck } from "@/lib/decks/herosHorsFactionParDeck";
import { formatEstFerme, formatsProposes } from "@/lib/game/format-access";
import type { GameFormat } from "@/lib/game/types";
import { accesSolo } from "@/lib/solo/acces";

export const dynamic = "force-dynamic";

export default async function PlayPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  // Fetch user's valid decks (50 cards) and formats
  const [{ data: decks }, { data: tousFormats }] = await Promise.all([
    supabase
      .from("decks")
      .select(
        `
        *,
        deck_cards (card_id, quantity)
      `
      )
      .eq("user_id", user.id)
      // Les decks au hasard sont éphémères : jamais listés.
      .eq("is_random", false)
      .order("updated_at", { ascending: false }),
    supabase
      .from("formats")
      .select("*")
      .order("id"),
  ]);

  // Un format fermé n'existe pas sur cet écran : ni bouton, ni deck à lancer —
  // pour PERSONNE, admin compris. L'admin garde le droit de construire un deck
  // dans un format fermé ; pour le jouer, il ouvre le format.
  const formatsConnus = (tousFormats ?? []) as GameFormat[];
  const formats = formatsProposes(formatsConnus, false);

  // Un deck qui contient encore des objets (enregistré avant la règle) ne se
  // lance pas : la page des decks le signale, le constructeur dit quoi retirer.
  // Idem pour un deck contenant une carte passée Retirée/Exclue.
  // Idem pour un deck dont le héros n'est pas de la faction de ses cartes.
  const deckRows = (decks ?? []) as { id: number; hero_id: number | null; deck_cards: { card_id: number; quantity: number }[] }[];
  const [objets, indisponibles, herosHorsFaction] = await Promise.all([
    objetsParDeck(supabase, deckRows),
    indisponiblesParDeck(supabase, deckRows),
    herosHorsFactionParDeck(supabase, deckRows),
  ]);

  const validDecks = (decks ?? [])
    .filter((deck) => !objets.has(deck.id as number) && !indisponibles.has(deck.id as number) && !herosHorsFaction.has(deck.id as number))
    .filter((deck) => !formatEstFerme(deck.format_id as number | null, formatsConnus, false))
    // Un deck dont le héros a été repris (lot d'abonnement remboursé) n'a plus
    // de héros : il ne se lance pas tant que le joueur n'en a pas choisi un.
    .filter((deck) => deck.hero_id != null)
    .map((deck) => ({
      ...deck,
      cardCount: (deck.deck_cards as { quantity: number }[]).reduce(
        (sum: number, dc: { quantity: number }) => sum + dc.quantity,
        0
      ),
    }))
    .filter((deck) => deck.cardCount === 50);

  // Mode « contre l'ordinateur » : l'entrée n'apparaît que pour les comptes qui y ont droit.
  const { data: profil } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();

  return <MatchmakingQueue userId={user.id} validDecks={validDecks} formats={formats} solo={accesSolo(profil?.role as string | null)} />;
}
