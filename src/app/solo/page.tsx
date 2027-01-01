import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getAdminClient } from "@/lib/admin/requireAdmin";
import { objetsParDeck } from "@/lib/decks/objetsParDeck";
import { indisponiblesParDeck } from "@/lib/decks/indisponiblesParDeck";
import { herosHorsFactionParDeck } from "@/lib/decks/herosHorsFactionParDeck";
import { formatEstFerme } from "@/lib/game/format-access";
import { DECK_SIZE } from "@/lib/game/constants";
import type { GameFormat } from "@/lib/game/types";
import { accesSolo } from "@/lib/solo/acces";
import { decksDuJoueur, decksOrdinateur } from "@/lib/solo/server";
import ChoixSolo from "@/components/solo/ChoixSolo";

export const dynamic = "force-dynamic";

/** Jouer contre l'ordinateur : choix de son deck et de l'adversaire. */
export default async function SoloPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: profil } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (!accesSolo(profil?.role as string | null)) redirect("/play");

  // Mêmes règles de lancement que /play : 50 cartes, un héros, ni objet ni
  // carte retirée, format ouvert.
  const admin = getAdminClient();
  const [{ data: decks }, { data: formats }, adversaires, mesAdversaires] = await Promise.all([
    supabase.from("decks").select("id, name, hero_id, format_id, deck_cards (card_id, quantity)").eq("user_id", user.id).eq("is_random", false).order("updated_at", { ascending: false }),
    supabase.from("formats").select("*").order("id"),
    decksOrdinateur(admin),
    // Ses propres decks, que l'ordinateur peut aussi jouer.
    decksDuJoueur(admin, user.id),
  ]);
  const lignes = (decks ?? []) as { id: number; name: string; hero_id: number | null; format_id: number | null; deck_cards: { card_id: number; quantity: number }[] }[];
  const [objets, indisponibles, herosHorsFaction] = await Promise.all([objetsParDeck(supabase, lignes), indisponiblesParDeck(supabase, lignes), herosHorsFactionParDeck(supabase, lignes)]);
  const mesDecks = lignes
    .filter((d) => d.hero_id != null && !objets.has(d.id) && !indisponibles.has(d.id) && !herosHorsFaction.has(d.id))
    .filter((d) => !formatEstFerme(d.format_id, (formats ?? []) as GameFormat[], false))
    .filter((d) => d.deck_cards.reduce((s, c) => s + c.quantity, 0) === DECK_SIZE)
    .map((d) => ({ id: d.id, name: d.name }));

  return <ChoixSolo userId={user.id} decks={mesDecks} adversaires={adversaires} mesAdversaires={mesAdversaires} />;
}
