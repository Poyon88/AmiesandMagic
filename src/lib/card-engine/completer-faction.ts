// COMPLÉTER UN FACTION — le brief de création assistée calculé depuis les cartes
// EXISTANTES de la faction, sans passer par le chat. Fonctions PURES.
//
// Règles de l'auteur (2026-12-24) :
//   - cases à combler : Communes du Set de Base, par type et par coût, jusqu'à
//     la cible de la faction (50 Unités, 30 Actions) ; un brouillon occupe sa case ;
//   - capacités : la moitié reprend celles de la faction, dans ses proportions ;
//     l'autre moitié est tirée par le générateur (profil faction > race > alliance) ;
//   - effets composés : même part des cartes que dans la faction, ses contenus ;
//   - races, déclencheurs, coûts additionnels : proportions de la faction ;
//   - genre : 70 % masculin / 30 % féminin, sauf race jouée au féminin dans le
//     faction (≥ 90 % de femmes) ; la part « neutre » d'une race est conservée ;
//   - faction trop peu doté (moins de 30 cartes à capacités) : pas de modèle de
//     capacités, le profil de faction de la forge décide seul.
//
// REMPLIR LES BROUILLONS VIDES (`briefDeRemplissage`) : mêmes règles de
// capacités, mais une carte du lot par brouillon existant — type, coût et race
// sont ceux du brouillon ; nom, image et ambiance ne passent pas par ici.
import { CURATED_KEYWORD_MODES } from "./constants";
import { capaciteCompatible, labelUnite } from "./brief-generator";
import { RECETTES } from "./composed-generator";
import { BRIEF_COSTS, emptyBrief, signatureMecanique, type BriefCost, type BriefModele, type BriefTrigger, type BriefType, type CardBrief } from "./brief";

/** Communes visées par faction et par coût (1 → 10), set de base. */
export const CIBLE_COMMUNES: Record<BriefType, readonly number[]> = {
  "Unité": [7, 8, 8, 6, 5, 4, 4, 3, 3, 2],
  "Action": [4, 4, 4, 3, 3, 3, 3, 2, 2, 2],
};
/** Part des capacités nommées reprises de la faction. */
export const PART_EXISTANT = 50;
/** En deçà, les proportions de la faction ne veulent rien dire : profil de la forge. */
export const SEUIL_CARTES_DOTEES = 30;
const SEUIL_PAR_TYPE = 8;
export const GENRE_PAR_DEFAUT = { M: 70, F: 30 };

export interface CarteDuFaction {
  id?: number;
  card_type: string;
  mana_cost: number;
  rarity: string | null;
  status: string | null;
  race: string | null;
  gender: string | null;
  /** Type du set de la carte (« base », « special ») ; null = aucun set. */
  set_type: string | null;
  capabilities: { abilityId?: string; trigger?: string; composed?: { content?: string } | null }[] | null;
  life_cost?: number | null; discard_cost?: number | null; sacrifice_cost?: number | null;
  exile_cost?: number | null; topdeck_cost?: number | null;
}

const TYPE_DE: Record<string, BriefType> = { creature: "Unité", spell: "Action" };
const DECLENCHEUR: Record<string, BriefTrigger> = {
  on_play: "entry", on_death: "death", on_activation: "tap", on_return: "return", on_attack: "attack",
  on_end_of_turn: "end_of_turn", on_start_of_turn: "start_of_turn", on_draw: "draw", on_low_hp: "low_hp", on_wound: "wound",
};
const CHAMP_COUT: Record<BriefCost, keyof CarteDuFaction> = {
  life: "life_cost", discard: "discard_cost", sacrifice: "sacrifice_cost", exile: "exile_cost", topdeck: "topdeck_cost",
};
const CONTENUS_TIRABLES = new Set<string>(RECETTES.map((r) => r.content));
const vivante = (c: CarteDuFaction) => c.status === "draft" || c.status === "playable";
const dotee = (c: CarteDuFaction) => (c.capabilities?.length ?? 0) > 0;
const plus = (o: Record<string, number>, k: string, n = 1) => { o[k] = (o[k] ?? 0) + n; };

/** Cases encore vides, par coût (clé « 1 » … « 10 »), pour un type. */
export function casesManquantes(cartes: readonly CarteDuFaction[], type: BriefType): Record<string, number> {
  const out: Record<string, number> = {};
  CIBLE_COMMUNES[type].forEach((cible, i) => {
    const mana = i + 1;
    const la = cartes.filter((c) => TYPE_DE[c.card_type] === type && c.mana_cost === mana && c.rarity === "Commune" && c.set_type === "base" && vivante(c)).length;
    if (cible > la) out[String(mana)] = cible - la;
  });
  return out;
}

export interface ResumeComplement {
  type: BriefType;
  aCreer: number;
  /** Cartes à capacités de la faction, tous types / de ce type. */
  dotees: number;
  doteesDuType: number;
  /** false = faction trop peu doté : le profil de la forge décide des capacités. */
  modeleCapacites: boolean;
  /** Capacités de la faction que le générateur ne sait pas poser (jeton, carte liée…). */
  nonGenerables: string[];
}

/** Ce que la faction joue déjà pour un type : proportions à reprendre et signatures à éviter. */
function modeleDuFaction(cartes: readonly CarteDuFaction[], type: BriefType) {
  const vivantes = cartes.filter(vivante);
  const duType = vivantes.filter((c) => TYPE_DE[c.card_type] === type);
  const doteesDuType = duType.filter(dotee);
  const dotees = vivantes.filter(dotee).length;
  const modeleCapacites = dotees >= SEUIL_CARTES_DOTEES && doteesDuType.length >= SEUIL_PAR_TYPE;
  const modele: BriefModele = {};

  // Races et genre : toutes les Unités de la faction comptent, dotées ou non. Une
  // Action prend la race d'une unité de la faction, dans les mêmes proportions.
  const unites = vivantes.filter((c) => TYPE_DE[c.card_type] === "Unité");
  {
    const races: Record<string, Record<string, number>> = {};
    const genres: Record<string, { M: number; F: number; O: number }> = {};
    for (const c of unites) {
      if (!c.race || c.mana_cost < 1 || c.mana_cost > 10) continue;
      plus((races[c.race] ??= {}), String(c.mana_cost));
    }
    for (const race of Object.keys(races)) {
      const connus = unites.filter((c) => c.race === race && c.gender);
      const f = connus.filter((c) => c.gender === "femme").length;
      const h = connus.filter((c) => c.gender === "homme").length;
      const neutre = connus.length >= 4 ? (connus.length - f - h) / connus.length : 0;
      const feminin = f + h >= 8 && f / (f + h) >= 0.9;
      const sexue = 1 - neutre;
      genres[race] = { M: (feminin ? 0 : GENRE_PAR_DEFAUT.M) * sexue, F: (feminin ? 100 : GENRE_PAR_DEFAUT.F) * sexue, O: 100 * neutre };
    }
    if (Object.keys(races).length) { modele.races = races; if (type === "Unité") modele.genres = genres; }
  }

  // Anti-doublon : ce que la faction joue déjà, à chaque coût.
  modele.signatures = [...new Set(duType.filter(dotee).map((c) => {
    const caps = c.capabilities ?? [];
    return signatureMecanique(type, c.mana_cost,
      caps.map((k) => k.abilityId).filter((id): id is string => !!id && id !== "_composed"),
      caps.filter((k) => k.abilityId === "_composed").map((k) => ({ content: k.composed?.content, trigger: k.trigger })));
  }))];

  const abilities: CardBrief["abilities"] = [];
  const nonGenerables = new Set<string>();
  if (modeleCapacites) {
    // Capacités nommées : part de chacune parmi celles que le générateur sait poser.
    const nommees: Record<string, number> = {};
    const triggers: Partial<Record<BriefTrigger, number>> = {};
    const contenus: Record<string, number> = {};
    const declencheurs: Record<string, number> = {};
    let avecCompose = 0;
    for (const c of doteesDuType) {
      let compose = false;
      for (const cap of c.capabilities ?? []) {
        const id = cap.abilityId;
        if (!id) continue;
        if (id === "_composed") {
          compose = true;
          const contenu = cap.composed?.content;
          if (contenu && CONTENUS_TIRABLES.has(contenu)) plus(contenus, contenu);
          if (cap.trigger) plus(declencheurs, cap.trigger);
          continue;
        }
        if (!capaciteCompatible(id, type)) { nonGenerables.add(id); continue; }
        plus(nommees, id);
        const label = type === "Unité" ? labelUnite(id) : null;
        const t = cap.trigger ? DECLENCHEUR[cap.trigger] : undefined;
        if (label && t && CURATED_KEYWORD_MODES[label]) plus(triggers as Record<string, number>, t);
      }
      if (compose) avecCompose++;
    }
    const total = Object.values(nommees).reduce((s, v) => s + v, 0);
    for (const [id, n] of Object.entries(nommees).sort((a, b) => b[1] - a[1])) abilities.push({ id, pct: (PART_EXISTANT * n) / total });
    if (Object.keys(triggers).length) modele.triggers = triggers;
    modele.composed = { part: avecCompose / doteesDuType.length, contenus, declencheurs };
    // Coûts additionnels : part des cartes dotées qui en portent un.
    const costs: Partial<Record<BriefCost, number>> = {};
    for (const k of BRIEF_COSTS) {
      const n = doteesDuType.filter((c) => Number(c[CHAMP_COUT[k]] ?? 0) > 0).length;
      if (n) costs[k] = n / doteesDuType.length;
    }
    modele.costs = costs;
  }

  return { modele, abilities, dotees, doteesDuType: doteesDuType.length, modeleCapacites, nonGenerables: [...nonGenerables].sort() };
}

/** Brief qui comble les cases manquantes d'un type, ou null s'il n'en manque pas. */
export function briefDeComplement(
  p: { alliance: string; faction: string; setId: number; type: BriefType; cartes: readonly CarteDuFaction[] },
): { brief: CardBrief; resume: ResumeComplement } | null {
  const { cartes, type } = p;
  const manaCurve = casesManquantes(cartes, type);
  const aCreer = Object.values(manaCurve).reduce((s, v) => s + v, 0);
  if (!aCreer) return null;
  const { modele, abilities, ...compte } = modeleDuFaction(cartes, type);

  const brief: CardBrief = {
    ...emptyBrief(),
    title: `Compléter ${p.faction} — ${type === "Unité" ? "Unités" : "Actions"}`,
    count: aCreer,
    alliance: p.alliance,
    factions: [p.faction],
    races: Object.keys(modele.races ?? {}),
    types: { [type]: 1 },
    rarities: { Commune: 1 },
    manaCurve,
    edition: { kind: "set", setId: p.setId },
    abilities,
    gender: { M: GENRE_PAR_DEFAUT.M, F: GENRE_PAR_DEFAUT.F, O: 0 },
    ...(Object.keys(modele).length ? { modele } : {}),
  };
  return { brief, resume: { type, aCreer, ...compte } };
}

/** Brouillon VIDE : en Brouillon, sans aucune capacité, Commune d'un coût de 1 à 10. */
export const estBrouillonVide = (c: CarteDuFaction) =>
  c.status === "draft" && !dotee(c) && c.rarity === "Commune" && !!TYPE_DE[c.card_type] && c.mana_cost >= 1 && c.mana_cost <= 10;

/** Brief qui donne des capacités aux brouillons vides d'un type : la carte i
 *  du lot est le brouillon `vides[i]`. Null s'il n'y en a aucun. */
export function briefDeRemplissage(
  p: { alliance: string; faction: string; type: BriefType; cartes: readonly CarteDuFaction[] },
): { brief: CardBrief; resume: ResumeComplement; vides: CarteDuFaction[] } | null {
  const { cartes, type } = p;
  const vides = cartes.filter((c) => estBrouillonVide(c) && TYPE_DE[c.card_type] === type)
    .sort((a, b) => a.mana_cost - b.mana_cost || (a.id ?? 0) - (b.id ?? 0));
  if (!vides.length) return null;
  const { modele, abilities, ...compte } = modeleDuFaction(cartes, type);
  // Race et genre sont ceux des brouillons : les proportions de la faction n'y jouent pas.
  delete modele.races; delete modele.genres;
  modele.emplacements = vides.map((c) => ({ type, mana: c.mana_cost, race: c.race }));
  const manaCurve: Record<string, number> = {};
  for (const c of vides) plus(manaCurve, String(c.mana_cost));
  const brief: CardBrief = {
    ...emptyBrief(),
    title: `Remplir ${p.faction} — ${type === "Unité" ? "Unités" : "Actions"}`,
    count: vides.length,
    alliance: p.alliance,
    factions: [p.faction],
    types: { [type]: 1 },
    rarities: { Commune: 1 },
    manaCurve,
    abilities,
    modele,
  };
  return { brief, resume: { type, aCreer: vides.length, ...compte }, vides };
}
