// La page d'une ALLIANCE : ses factions, et toutes leurs cartes communes.
//
// Atteinte depuis la page de garde, donc PUBLIQUE (cf. `PUBLIC_PATH_PREFIXES`
// dans proxy.ts) : un visiteur qui clique une alliance avant de s'inscrire doit
// arriver sur la page, pas sur l'écran de connexion. C'est aussi ce qui la rend
// indexable — la vitrine du jeu, carte par carte.

import { notFound } from "next/navigation";
import { getLocale } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { localizeCardsInPlace } from "@/lib/cards/localizeCard";
import { normalizeLocale } from "@/i18n/config";
import { ALLIANCES } from "@/lib/card-engine/constants";
import { allianceFromSlug, showcaseAllianceSlugs } from "@/lib/game/alliance-slug";
import { factionsOfAlliance } from "@/lib/game/faction-profile";
import { signatureFromCards, type CarteComptable } from "@/lib/game/faction-signature";
import { additionalCostsFromCards } from "@/lib/game/faction-costs";
import { statProfileFromCards } from "@/lib/game/faction-stat-profile";
import AllianceFactionsPage, { type HeroDeFaction } from "@/components/alliances/AllianceFactionsPage";
import type { Card } from "@/lib/game/types";
import { excludeSpecialSets } from "@/lib/game/deck-rules";
import { getAdminClient } from "@/lib/admin/requireAdmin";

/** Les neuf alliances présentées sont connues à la compilation. */
export function generateStaticParams() {
  return showcaseAllianceSlugs().map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const id = allianceFromSlug(slug);
  const alliance = id ? ALLIANCES[id] : null;
  if (!alliance) return { title: "Armies of Legends" };
  return {
    title: `${alliance.displayName} — Armies of Legends`,
    description: alliance.description,
  };
}

const COLONNES_CARTE =
  "id, name, mana_cost, card_type, attack, health, effect_text, flavor_text, " +
  "keywords, keyword_instances, spell_keywords, spell_effects, capabilities, " +
  "image_url, alliance, race, race2, faction, clan, rarity, card_alignment, convocation_token_id, " +
  "convocation_tokens, lycanthropie_token_id, entraide_race, set_id, card_year, " +
  "card_month, life_cost, discard_cost, sacrifice_cost, exile_cost, topdeck_cost, retreat_cost, eveil_cost";

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const allianceId = allianceFromSlug(slug);
  // Mercenaires a bien un slug mais n'est pas une armée qu'on présente : la
  // page de garde ne le propose pas, son adresse ne doit pas exister non plus.
  if (!allianceId || ALLIANCES[allianceId]?.alignment === "spéciale") notFound();

  const supabase = await createClient();

  // TROIS lectures, et c'est voulu.
  //
  // La page MONTRE les communes ; elle DÉCRIT la faction. Compter les capacités
  // sur les seules communes donnerait une signature amputée du quart le plus
  // caractérisé de la faction — ses cartes rares. La seconde requête ne ramène donc
  // que ce qu'il faut pour compter : deux colonnes, toutes raretés.
  const [{ data }, { data: pourCompter }, { data: herosData }, { data: setsSpeciaux }] = await Promise.all([
    supabase
    .from("cards")
    .select(COLONNES_CARTE)
    .eq("alliance", allianceId)
    .eq("rarity", "Commune")
    // Une carte écartée des tirages ne s'obtient pas : l'annoncer sur la page
    // qui promet « tout le commun de l'alliance » serait mentir.
    .eq("discoverable", true)
    .eq("deckable", true)
    .eq("status", "playable")
    .order("mana_cost")
    .order("name"),
    supabase
      .from("cards")
      // `capabilities` porte les effets COMPOSÉS, invisibles des deux autres
      // colonnes et pourtant bien des capacités de la faction.
      // `attack`/`health` servent au profil de jeu, mesuré sur les créatures.
      .select("faction, keywords, spell_keywords, capabilities, keyword_instances, card_type, attack, health, set_id")
      .eq("alliance", allianceId)
      .not("faction", "is", null),
    // Les héros de l'alliance, pour donner un visage à chaque faction.
    supabase
      .from("heroes")
      .select("id, name, faction, thumbnail_url, power_name, power_cost, power_description, power_effect, power_image_url, power_usage_limit, power_extra_costs, starting_hp, is_default_faction")
      .eq("alliance", allianceId)
      .eq("is_active", true)
      .not("faction", "is", null)
      // Ordre EXPLICITE : plusieurs héros peuvent partager une faction sans qu'aucun
      // ne soit désigné. Sans tri, celui qui s'affiche dépend de la base.
      .order("name"),
    // Sets SPÉCIAUX (Forêt Enchantée, Inventions…) : hors de la vitrine d'une
    // alliance, ni montrés ni comptés dans la signature de la faction. Lus en
    // service_role : la page est publique, et la RLS de `sets` ne laisse rien
    // lire à un visiteur non connecté — la liste revenait vide, et le filtre
    // ne retirait rien. Seuls des identifiants de sets sont lus.
    getAdminClient().from("sets").select("id").eq("type", "special"),
  ]);
  const idsSpeciaux = new Set((setsSpeciaux ?? []).map((s: { id: number }) => s.id));

  const locale = normalizeLocale(await getLocale());
  const cartes = await localizeCardsInPlace(supabase, excludeSpecialSets((data ?? []) as unknown as Card[], idsSpeciaux), locale);

  // Regroupement par faction, dans l'ordre où le moteur déclare les factions — pas
  // dans l'ordre de la base.
  const parFaction = new Map<string, Card[]>();
  // Les cartes SANS faction n'en sont pas moins de l'alliance : le constructeur
  // ne les compte pas dans la limite d'une faction par deck (cf. DeckBuilder,
  // `if (card.faction && …)`), elles rejoignent donc n'importe quel deck.
  const sansFaction: Card[] = [];
  for (const c of cartes) {
    if (!c.faction) { sansFaction.push(c); continue; }
    const liste = parFaction.get(c.faction);
    if (liste) liste.push(c);
    else parFaction.set(c.faction, [c]);
  }

  // Capacités réellement portées, par faction, toutes raretés confondues.
  const aCompter = new Map<string, CarteComptable[]>();
  for (const c of excludeSpecialSets((pourCompter ?? []) as unknown as (CarteComptable & { faction: string | null; set_id: number | null })[], idsSpeciaux)) {
    if (!c.faction) continue;
    const liste = aCompter.get(c.faction);
    if (liste) liste.push(c);
    else aCompter.set(c.faction, [c]);
  }

  // Un visage par faction : le héros DÉSIGNÉ d'abord (case « défaut pour la faction »
  // de l'administration), sinon le premier venu de cette faction. Sans ce repli, la
  // vignette manquerait partout où personne n'a encore coché la case.
  const herosParFaction = new Map<string, HeroDeFaction>();
  for (const prefere of [true, false]) {
    for (const h of (herosData ?? []) as unknown as (HeroDeFaction & { faction: string | null; is_default_faction: boolean })[]) {
      if (!!h.is_default_faction !== prefere || !h.faction || herosParFaction.has(h.faction)) continue;
      herosParFaction.set(h.faction, h);
    }
  }

  const sections = factionsOfAlliance(allianceId)
    .map((profil) => ({
      profil,
      cartes: parFaction.get(profil.nom) ?? [],
      signature: signatureFromCards(aCompter.get(profil.nom) ?? []),
      // Les coûts se comptent sur le pool COMMUN — celui que la page montre —
      // et non sur toutes les raretés comme la signature : c'est une promesse
      // faite au joueur sur les cartes qu'il reçoit.
      couts: additionalCostsFromCards(parFaction.get(profil.nom) ?? []),
      // Le penchant se mesure sur TOUTES les créatures de la faction, comme la
      // signature : il décrit la faction, pas seulement ce que la page montre.
      stats: statProfileFromCards(aCompter.get(profil.nom) ?? []),
      hero: herosParFaction.get(profil.nom) ?? null,
    }))
    // Choix retenu : une faction SANS AUCUNE carte n'apparaît pas. La Sublime Porte
    // et La Garde Damnée n'en ont pas encore — mieux vaut ne rien montrer qu'un
    // trou dans la vitrine. Une faction à une seule carte, lui, reste affiché.
    .filter((s) => s.cartes.length > 0);

  return <AllianceFactionsPage allianceId={allianceId} sections={sections} sansFaction={sansFaction} />;
}
