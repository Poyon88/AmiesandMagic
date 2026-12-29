// Côté serveur du tutoriel : lit dans le catalogue ce qu'une leçon demande.
// Lectures en service role, AUCUNE écriture. Ouvert à tout joueur connecté.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Card, TokenTemplate } from "@/lib/game/types";
import { INVENTION_SET_NAME } from "@/lib/game/constants";
import { excludeSpecialSets } from "@/lib/game/deck-rules";
import { MANA_SPARK_NAMES } from "@/lib/game/mana-spark";
import {
  GAME_CARD_COLUMNS, LINKED_CARD_COLUMNS, buildMutationPool, buildPools, fetchMutationPoolRows, mapHeroRow,
  missingLinkedCardIds, selectionAlliancesFor, type HeroRow,
} from "@/lib/game/match-setup";
import { decorParDefaut } from "@/lib/solo/decor-plateau";
import { fetchAllRows } from "@/lib/supabase/fetchAllRows";
import type { InstallationLecon } from "./installation";
import { ADVERSAIRE, MENTORS } from "./mentors";
import { choisirCartes } from "./selection";
import type { Lecon } from "./types";

/** Charge une leçon pour un joueur de l'alliance donnée. Lève `CarteIntrouvable`
 *  si le catalogue n'a plus de quoi la jouer. */
export async function chargerLecon(
  db: SupabaseClient, lecon: Lecon, joueurId: string, alliance: string,
  /** Pour le vérificateur : viviers fournis (mis en cache par l'appelant), pas de décor. */
  options: { viviers?: (alliances: string[]) => Promise<ViviersDeBase>; sansDecor?: boolean } = {},
): Promise<InstallationLecon> {
  const adverse = ADVERSAIRE[alliance];
  const ids = Object.values(lecon.cartes).flatMap((c) => ("id" in c ? [c.id] : []));
  const communes = (a: string) => fetchAllRows<Card>(
    (from, to) => db.from("cards").select(GAME_CARD_COLUMNS).eq("alliance", a).eq("rarity", "Commune").eq("status", "playable").order("id").range(from, to).returns<Card[]>(),
    { label: `Communes ${a} (tutoriel)` },
  );
  const [miennesBrutes, siennesBrutes, speciaux, designees, herosRes] = await Promise.all([
    communes(alliance),
    communes(adverse),
    db.from("sets").select("id").eq("type", "special").returns<{ id: number }[]>(),
    ids.length ? db.from("cards").select(GAME_CARD_COLUMNS).in("id", ids).returns<Card[]>() : Promise.resolve({ data: [] as Card[], error: null }),
    db.from("heroes").select("*").in("id", [MENTORS[alliance].heroId, MENTORS[adverse].heroId]),
  ]);
  if (designees.error) throw new Error(`[tutoriel] cartes désignées : ${designees.error.message}`);
  if (herosRes.error) throw new Error(`[tutoriel] héros : ${herosRes.error.message}`);

  // Les sets spéciaux (factions cachées, Inventions…) ne se montrent pas à un débutant.
  const idsSpeciaux = new Set((speciaux.data ?? []).map((r) => r.id));
  const miennes = excludeSpecialSets(miennesBrutes, idsSpeciaux);
  const siennes = excludeSpecialSets(siennesBrutes, idsSpeciaux);
  const cartes = choisirCartes(
    lecon, { joueur: alliance, ordinateur: adverse },
    { [alliance]: miennes, [adverse]: siennes },
    new Map((designees.data ?? []).map((c) => [c.id, c])),
  );
  const heros = (id: number) => mapHeroRow(((herosRes.data ?? []) as HeroRow[]).find((h) => h.id === id) ?? null);
  const mentor = heros(MENTORS[alliance].heroId);
  const adversaire = heros(MENTORS[adverse].heroId);

  const [viviers, decor] = await Promise.all([
    options.viviers ? options.viviers(selectionAlliancesFor(Object.values(cartes).map((card) => ({ card, quantity: 1 })))) : null,
    options.sansDecor ? Promise.resolve({ board: null, dosJoueur: null, dosOrdinateur: null }) : decorParDefaut(db),
  ]);
  // Leçon sans plateau : aucun moteur ne tournera, inutile de charger des viviers.
  const base = lecon.sansPartie ? VIVIERS_VIDES : viviers ?? await chargerViviers(db, selectionAlliancesFor(Object.values(cartes).map((card) => ({ card, quantity: 1 }))));
  const jouees = Object.values(cartes).map((card) => ({ card, quantity: 1 }));
  const manquantes = missingLinkedCardIds(jouees, base.allianceCards, base.allSpells, [mentor, adversaire]);
  let linkedCards: Card[] = [];
  if (manquantes.length > 0) {
    const { data, error } = await db.from("cards").select(LINKED_CARD_COLUMNS).in("id", manquantes).order("id").returns<Card[]>();
    if (error) throw new Error(`[tutoriel] cartes liées : ${error.message}`);
    linkedCards = data ?? [];
  }

  return {
    leconId: lecon.id, joueurId, alliance, cartes,
    heros: { joueur: mentor, ordinateur: adversaire },
    mentor: { nom: mentor?.name ?? "", portrait: mentor?.thumbnailUrl ?? null, salut: MENTORS[alliance].salut },
    viviers: { ...base, linkedCards },
    decor,
  };
}

export type ViviersDeBase = Omit<InstallationLecon["viviers"], "linkedCards">;
const VIVIERS_VIDES: ViviersDeBase = { allianceCards: [], allSpells: [], mutationPool: [], tokenTemplates: [], machineTemplates: [] };

/** Viviers d'une partie entre ces alliances : construits comme pour une vraie
 *  partie (cf. loadMatchSetup), les capacités de tirage (Sélection,
 *  Invocation…) en dépendent. */
export async function chargerViviers(db: SupabaseClient, alliancesVivier: string[]): Promise<ViviersDeBase> {
  const [allianceCardsData, manaSparkRes, allSpellsData, specialSetsRes, machineTemplates, mutationRows, tokenRes] = await Promise.all([
    fetchAllRows<Card>(
      (from, to) => db.from("cards").select(GAME_CARD_COLUMNS).in("alliance", alliancesVivier).order("id").range(from, to).returns<Card[]>(),
      { label: "Vivier des alliances (tutoriel)" },
    ),
    db.from("cards").select(GAME_CARD_COLUMNS).in("name", MANA_SPARK_NAMES as unknown as string[]).eq("card_type", "spell").limit(1).returns<Card[]>(),
    fetchAllRows<Card>(
      (from, to) => db.from("cards").select(GAME_CARD_COLUMNS).eq("card_type", "spell").order("id").range(from, to).returns<Card[]>(),
      { label: "Vivier des actions (tutoriel)" },
    ),
    db.from("sets").select("id").eq("type", "special").returns<{ id: number }[]>(),
    (async (): Promise<Card[]> => {
      const { data: set } = await db.from("sets").select("id").eq("name", INVENTION_SET_NAME).order("id").limit(1).maybeSingle<{ id: number }>();
      if (!set) return [];
      const { data } = await db.from("cards").select(GAME_CARD_COLUMNS).eq("set_id", set.id).eq("card_type", "creature").order("id").returns<Card[]>();
      return data ?? [];
    })(),
    fetchMutationPoolRows(db),
    db.from("token_templates").select("*").order("race"),
  ]);
  const specialSetIds = new Set((specialSetsRes.data ?? []).map((r) => r.id));
  const { allianceCards, allSpells } = buildPools(allianceCardsData, allSpellsData, manaSparkRes.data?.[0], specialSetIds);
  return {
    allianceCards, allSpells,
    mutationPool: buildMutationPool(mutationRows, specialSetIds),
    tokenTemplates: (tokenRes.data ?? []) as TokenTemplate[],
    machineTemplates,
  };
}
