// COMPLÉTER UN CLAN — lecture des cartes du clan (serveur) et briefs calculés.
import type { SupabaseClient } from "@supabase/supabase-js";
import { ALLIANCES, getAllClanNames } from "@/lib/card-engine/constants";
import { briefDeComplement, briefDeRemplissage, type CarteDuClan, type ResumeComplement } from "@/lib/card-engine/completer-clan";
import type { BriefType, CardBrief } from "@/lib/card-engine/brief";

export const allianceDuClan = (clan: string): string | null =>
  Object.keys(ALLIANCES).find((f) => getAllClanNames(f).includes(clan)) ?? null;

export interface ComplementDeClan { alliance: string; clan: string; lots: { brief: CardBrief; resume: ResumeComplement }[] }

/** Briefs (Unités, Actions) qui comblent les cases vides du clan dans le Set de Base. */
export async function complementDuClan(admin: SupabaseClient, clan: string): Promise<ComplementDeClan | { error: string }> {
  const alliance = allianceDuClan(clan);
  if (!alliance) return { error: `Faction inconnue : ${clan}` };
  const { data: sets, error: eSets } = await admin.from("sets").select("id, type");
  if (eSets) return { error: eSets.message };
  const base = (sets ?? []).find((s) => s.type === "base");
  if (!base) return { error: "Set de base introuvable" };
  const typeDuSet = new Map((sets ?? []).map((s) => [s.id as number, s.type as string]));
  // Un clan tient en quelques centaines de cartes : bien sous le plafond de 1 000 lignes.
  const { data, error } = await admin.from("cards")
    .select("card_type, mana_cost, rarity, status, race, gender, set_id, capabilities, life_cost, discard_cost, sacrifice_cost, exile_cost, topdeck_cost")
    .eq("alliance", alliance).eq("clan", clan).limit(1000);
  if (error) return { error: error.message };
  const cartes: CarteDuClan[] = (data ?? []).map((c) => ({ ...c, set_type: c.set_id == null ? null : typeDuSet.get(c.set_id) ?? null }));
  const lots = (["Unité", "Action"] as BriefType[])
    .map((type) => briefDeComplement({ alliance, clan, setId: base.id, type, cartes }))
    .filter((x): x is NonNullable<typeof x> => !!x);
  return { alliance, clan, lots };
}

/** Ce qu'on lit d'un brouillon vide pour lui choisir des capacités — et rien d'autre n'en sera modifié. */
export interface BrouillonVide extends CarteDuClan {
  id: number; name: string; attack: number | null; health: number | null;
  flavor_text: string | null; illustration_prompt: string | null; effect_text: string | null;
}
export interface RemplissageDeClan { alliance: string; clan: string; lots: { brief: CardBrief; resume: ResumeComplement; vides: BrouillonVide[] }[] }

/** Briefs (Unités, Actions) qui donnent des capacités aux brouillons vides du clan. */
export async function remplissageDuClan(admin: SupabaseClient, clan: string): Promise<RemplissageDeClan | { error: string }> {
  const alliance = allianceDuClan(clan);
  if (!alliance) return { error: `Faction inconnue : ${clan}` };
  const { data: sets, error: eSets } = await admin.from("sets").select("id, type");
  if (eSets) return { error: eSets.message };
  const typeDuSet = new Map((sets ?? []).map((s) => [s.id as number, s.type as string]));
  const { data, error } = await admin.from("cards")
    .select("id, name, attack, health, flavor_text, illustration_prompt, effect_text, card_type, mana_cost, rarity, status, race, gender, set_id, capabilities, life_cost, discard_cost, sacrifice_cost, exile_cost, topdeck_cost")
    .eq("alliance", alliance).eq("clan", clan).order("id").limit(1000);
  if (error) return { error: error.message };
  const cartes: BrouillonVide[] = (data ?? []).map((c) => ({ ...c, set_type: c.set_id == null ? null : typeDuSet.get(c.set_id) ?? null }));
  const lots = (["Unité", "Action"] as BriefType[])
    .map((type) => briefDeRemplissage({ alliance, clan, type, cartes }))
    .filter((x): x is NonNullable<typeof x> => !!x)
    .map((l) => ({ ...l, vides: l.vides as BrouillonVide[] }));
  return { alliance, clan, lots };
}
