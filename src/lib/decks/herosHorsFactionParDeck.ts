import type { SupabaseClient } from "@supabase/supabase-js";
import { estAllianceTransverse } from "@/lib/card-engine/constants";
import { herosPermis } from "@/lib/game/board-faction";
import { fetchAllRows } from "@/lib/supabase/fetchAllRows";

/** Ids des decks dont le HÉROS n'est pas de la faction de TOUTES leurs cartes (ou
 *  n'a pas de faction) — règle « une faction, et elle seule » de
 *  `board-faction.ts`.
 *
 *  Même contrat que `indisponiblesParDeck` : le deck reste intact en base, il
 *  est signalé (liste des decks) et écarté du lancement tant que le joueur n'a
 *  pas choisi un héros de sa faction. Plateau et dos ne sont pas contrôlés ici :
 *  purement décoratifs, ils ont été remis en conformité en base et le
 *  constructeur les vérifie à l'enregistrement.
 *
 *  Un deck sans héros n'est pas listé (il est déjà écarté à ce titre). Une
 *  lecture en échec ne déclare rien d'invalide. */
export async function herosHorsFactionParDeck(
  supabase: SupabaseClient,
  decks: { id: number; hero_id?: number | null; deck_cards: { card_id: number; quantity: number }[] }[],
): Promise<Set<number>> {
  const horsFaction = new Set<number>();
  const avecHeros = decks.filter((d) => d.hero_id != null);
  if (avecHeros.length === 0) return horsFaction;
  const heroIds = [...new Set(avecHeros.map((d) => d.hero_id as number))];
  const cardIds = [...new Set(avecHeros.flatMap((d) => d.deck_cards.map((dc) => dc.card_id)))];
  try {
    const [heros, cartes] = await Promise.all([
      fetchAllRows<{ id: number; faction: string | null }>((from, to) =>
        supabase.from("heroes").select("id, faction").in("id", heroIds).order("id").range(from, to),
        { label: "faction des héros" }),
      cardIds.length === 0 ? Promise.resolve([]) : fetchAllRows<{ id: number; faction: string | null; alliance: string | null }>((from, to) =>
        supabase.from("cards").select("id, faction, alliance").in("id", cardIds).order("id").range(from, to),
        { label: "faction des cartes" }),
    ]);
    const factionHeros = new Map(heros.map((h) => [h.id, h.faction]));
    const factionCarte = new Map(cartes.filter((c) => c.faction && !estAllianceTransverse(c.alliance)).map((c) => [c.id, c.faction as string]));
    for (const d of avecHeros) {
      // Héros illisible (RLS, supprimé) : on ne tranche pas.
      if (!factionHeros.has(d.hero_id as number)) continue;
      const factions = new Set(d.deck_cards.map((dc) => factionCarte.get(dc.card_id)).filter((f): f is string => !!f));
      const desCartes = factions.size === 1 ? [...factions][0] : null;
      if (factions.size > 1 || !herosPermis(factionHeros.get(d.hero_id as number), desCartes)) horsFaction.add(d.id);
    }
  } catch (e) {
    console.warn("[decks] faction des héros illisible :", (e as Error).message);
  }
  return horsFaction;
}
