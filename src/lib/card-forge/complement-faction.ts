// COMPLÉTER UN FACTION — lecture des cartes de la faction (serveur) et briefs calculés.
import type { SupabaseClient } from "@supabase/supabase-js";
import { ALLIANCES, getAllFactionNames } from "@/lib/card-engine/constants";
import { briefDeComplement, briefDeRemplissage, type CarteDuFaction, type ResumeComplement } from "@/lib/card-engine/completer-faction";
import type { BriefType, CardBrief } from "@/lib/card-engine/brief";

export const allianceDuFaction = (faction: string): string | null =>
  Object.keys(ALLIANCES).find((f) => getAllFactionNames(f).includes(faction)) ?? null;

export interface ComplementDeFaction { alliance: string; faction: string; lots: { brief: CardBrief; resume: ResumeComplement }[] }

/** Briefs (Unités, Actions) qui comblent les cases vides de la faction dans le Set de Base. */
export async function complementDuFaction(admin: SupabaseClient, faction: string): Promise<ComplementDeFaction | { error: string }> {
  const alliance = allianceDuFaction(faction);
  if (!alliance) return { error: `Faction inconnue : ${faction}` };
  const { data: sets, error: eSets } = await admin.from("sets").select("id, type");
  if (eSets) return { error: eSets.message };
  const base = (sets ?? []).find((s) => s.type === "base");
  if (!base) return { error: "Set de base introuvable" };
  const typeDuSet = new Map((sets ?? []).map((s) => [s.id as number, s.type as string]));
  // Une faction tient en quelques centaines de cartes : bien sous le plafond de 1 000 lignes.
  const { data, error } = await admin.from("cards")
    .select("card_type, mana_cost, rarity, status, race, gender, set_id, capabilities, life_cost, discard_cost, sacrifice_cost, exile_cost, topdeck_cost")
    .eq("alliance", alliance).eq("faction", faction).limit(1000);
  if (error) return { error: error.message };
  const cartes: CarteDuFaction[] = (data ?? []).map((c) => ({ ...c, set_type: c.set_id == null ? null : typeDuSet.get(c.set_id) ?? null }));
  const lots = (["Unité", "Action"] as BriefType[])
    .map((type) => briefDeComplement({ alliance, faction, setId: base.id, type, cartes }))
    .filter((x): x is NonNullable<typeof x> => !!x);
  return { alliance, faction, lots };
}

/** Ce qu'on lit d'un brouillon vide pour lui choisir des capacités — et rien d'autre n'en sera modifié. */
export interface BrouillonVide extends CarteDuFaction {
  id: number; name: string; attack: number | null; health: number | null;
  flavor_text: string | null; illustration_prompt: string | null; effect_text: string | null;
}
export interface RemplissageDeFaction { alliance: string; faction: string; lots: { brief: CardBrief; resume: ResumeComplement; vides: BrouillonVide[] }[] }

/** Briefs (Unités, Actions) qui donnent des capacités aux brouillons vides de la faction. */
export async function remplissageDuFaction(admin: SupabaseClient, faction: string): Promise<RemplissageDeFaction | { error: string }> {
  const alliance = allianceDuFaction(faction);
  if (!alliance) return { error: `Faction inconnue : ${faction}` };
  const { data: sets, error: eSets } = await admin.from("sets").select("id, type");
  if (eSets) return { error: eSets.message };
  const typeDuSet = new Map((sets ?? []).map((s) => [s.id as number, s.type as string]));
  const { data, error } = await admin.from("cards")
    .select("id, name, attack, health, flavor_text, illustration_prompt, effect_text, card_type, mana_cost, rarity, status, race, gender, set_id, capabilities, life_cost, discard_cost, sacrifice_cost, exile_cost, topdeck_cost")
    .eq("alliance", alliance).eq("faction", faction).order("id").limit(1000);
  if (error) return { error: error.message };
  const cartes: BrouillonVide[] = (data ?? []).map((c) => ({ ...c, set_type: c.set_id == null ? null : typeDuSet.get(c.set_id) ?? null }));
  const lots = (["Unité", "Action"] as BriefType[])
    .map((type) => briefDeRemplissage({ alliance, faction, type, cartes }))
    .filter((x): x is NonNullable<typeof x> => !!x)
    .map((l) => ({ ...l, vides: l.vides as BrouillonVide[] }));
  return { alliance, faction, lots };
}
