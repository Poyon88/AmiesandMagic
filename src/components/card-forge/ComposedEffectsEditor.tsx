"use client";

// Éditeur d'effets composés (modèle hybride), partagé par l'onglet Capacités
// (création) et l'onglet Édition (cartes existantes). Produit/édite un tableau de
// Capability portant un `composed`. Le serveur reçoit ces entrées via
// composed_capabilities et les persiste dans la colonne capabilities.

import { useLocale, useTranslations } from "next-intl";
import PositionButtons from "./PositionButtons";
import { positionValide } from "@/lib/game/position";
import PlancherAleatoireInput from "@/components/card-forge/PlancherAleatoireInput";
import BoutonCoutLibre from "@/components/card-forge/BoutonCoutLibre";
import TokenCascadePicker from "@/components/admin/TokenCascadePicker";
import RaceFactionPicker from "@/components/admin/RaceFactionPicker";
import { composedDisplayOrder, positionAfterExisting, spellKeywordDisplayOrder, POWER_ORDER_LAST } from "@/lib/game/composed-position";
import { movePowerUnified, unifiedPowerList } from "@/lib/card-forge/power-order";
import KeywordIcon from "@/components/shared/KeywordIcon";
import CostListEditor from "./CostListEditor";
import LinkedCardsPicker from "./LinkedCardsPicker";
import { ACTION_TARGET_CONTENTS, basculerType, cibleDesTypes, typesCoches, type TypeCible } from "./composed-target-types";
import { designatedCardIds, tuteurCardIds } from "@/lib/game/tuteur";
import SpellEffectPicker from "./SpellEffectPicker";
import { neutraliseTantQuEnJeu } from "@/lib/game/composed-display";
import { ABILITIES, COUT_OPTIONNEL, creatureEngineId, GRANT_COMPOSED_ID, grantTriggersFor, RANDOM_X_ABILITY_IDS, XY_ABILITY_IDS } from "@/lib/game/abilities";
import { OCCURRENCE_CONTENTS, MAX_OCCURRENCES } from "@/lib/game/composed-occurrences";
import { DEFAULT_EMBLEM_CADENCE, isEmblemCadence, isItemFiringTrigger, isTokenFiringTrigger } from "@/lib/game/capability-adapter";
import { KEYWORD_LABELS } from "@/lib/game/keyword-labels";
import { ALL_SPELL_KEYWORDS, SPELL_KEYWORDS, SPELL_KEYWORD_LABELS, SPELL_KEYWORD_SYMBOLS } from "@/lib/game/spell-keywords";
import { buildSpellEffectCatalog, instantiatePreset } from "@/lib/card-forge/spell-effect-catalog";
import { getAllRaces, ALLIANCES, getAllianceDisplayName } from "@/lib/card-engine/constants";
import { MAX_MANA } from "@/lib/game/constants";
import type { CardType, Capability, ComposedEffect, ComposedEffectContent, ComposedPoolFilter, CapabilityTrigger, DiscardVictim, SpellKeywordId, SpellKeywordInstance, TargetSpec, TokenTemplate } from "@/lib/game/types";
import { BENEFICIAIRE_REGLABLE, invocationDeZone, porteeValide, spellScopes, zonesDeCible } from "@/lib/game/target-scope";
import type { TargetScope } from "@/lib/game/types";
import MachinePartEditor from "./MachinePartEditor";
import RetardSelect from "./RetardSelect";
import DureeEmblemeInput from "./DureeEmblemeInput";

const COMPOSED_CONTENTS: { v: ComposedEffectContent; l: string; target: "none" | "unit" | "unit_or_hero"; xy?: boolean }[] = [
  { v: "deal_damage", l: "Infliger des dégâts", target: "unit_or_hero" },
  { v: "siphon", l: "Siphon X (dégâts + soin du héros)", target: "unit_or_hero" },
  { v: "heal", l: "Soigner", target: "unit_or_hero" },
  { v: "buff", l: "Buff +X/+Y", target: "unit", xy: true },
  // Usurpation : le buff, multiplié par les cartes adverses jouées.
  { v: "usurpation", l: "Usurpation +X/+Y (par carte adverse jouée)", target: "unit", xy: true },
  { v: "debuff", l: "Debuff -X/-Y", target: "unit", xy: true },
  { v: "destroy", l: "Détruire", target: "unit" },
  // Domination : le camp est verrouillé sur l'ennemi et la zone sur le plateau.
  { v: "domination", l: "Domination (prendre le contrôle)", target: "unit" },
  { v: "bounce", l: "Renvoyer en main", target: "unit" },
  { v: "paralyze", l: "Paralyser", target: "unit" },
  // État empoisonné subi (−1 PV/fin de tour) ≠ don du mot-clé Poison.
  { v: "poison", l: "Empoisonner", target: "unit" },
  // Malédiction : exil différé. Plafond de coût par le filtre « coût max ».
  { v: "malediction", l: "Maudire (exil à la fin du prochain tour adverse)", target: "unit" },
  // Neutralisation : X = nombre de tours.
  { v: "neutralise", l: "Neutraliser (paralysée, capacités sans effet)", target: "unit" },
  { v: "grant_keyword", l: "Conférer une capacité", target: "unit" },
  // Aucune cible en jeu : l'appelée se cherche dans le DECK, via le filtre de
  // pool ci-dessous (POOL_CONTENTS).
  { v: "appel", l: "Appel depuis le deck", target: "none" },
  // Appel Suprême filtrable : la carte la plus chère du deck qui satisfait le
  // pool (race / alliance / faction / mot-clé) et le plafond X (0 = sans) → main.
  { v: "appel_supreme", l: "Appel Suprême (deck → main, la plus chère, filtres)", target: "none" },
  { v: "draw_cards", l: "Piocher", target: "none" },
  { v: "discard", l: "Défausser (Pillage)", target: "none" },
  { v: "summon_token", l: "Invoquer un token", target: "none" },
  { v: "gain_mana", l: "Gagner du mana", target: "none" },
  { v: "exhumation", l: "Ressusciter (cimetière)", target: "unit" },
  // Rappel : cimetière allié → main ; `target.cardKind` restreint aux unités ou
  // aux sorts. X sans rôle.
  { v: "rappel", l: "Rappel (cimetière → main)", target: "unit" },
  // Sélections : pas de cible en jeu (on filtre un pool de cartes hors jeu),
  // d'où target "none" — le bloc « Pool » ci-dessous les paramètre.
  { v: "invocation", l: "Invocation (aléatoire, ou cartes désignées)", target: "none" },
  // Tuteur : la carte désignée (créature ou sort) rejoint la main. Ni cible,
  // ni amplitude, ni filtre de pool.
  { v: "tuteur", l: "Tuteur (cartes désignées → main)", target: "none" },
  // Profanation : la SOURCE exile son propre cimetière et grossit. Ni cible ni
  // filtre ; réservée de fait aux unités (muette sur une action), y compris
  // depuis le cimetière ou la main.
  { v: "profanation", l: "Profanation (exiler son cimetière, +1/+1 par carte)", target: "none" },
  { v: "epargne", l: "Épargne (compteur)", target: "none" },
  { v: "foi", l: "Foi (compteur)", target: "none" },
  // Gardes armées chez le JOUEUR (comme une action Contresort X / Exclusion X) :
  // la forme composée leur ouvre tous les déclencheurs et la case « OU ».
  { v: "contresort", l: "Contresort X (annuler les X prochaines actions adverses)", target: "none" },
  { v: "exclusion", l: "Exclusion X (annuler les X prochaines unités adverses jouées)", target: "none" },
  { v: "conquete", l: "Conquête (compteur)", target: "none" },
  // Entrainement : +X/+X aux unités en main de l'alliance de la carte. Aucune
  // cible à régler — l'alliance vient de la carte porteuse.
  { v: "entrainement", l: "Entrainement X (+X/+X aux unités en main, même alliance)", target: "none" },
  { v: "exploration", l: "Exploration (compteur, pioche à 3)", target: "none" },
  // Divination : 3 cartes du dessus du deck, une gardée dessus. Ni cible ni
  // amplitude. Composée, elle peut vivre en EMBLÈME (début / fin de tour).
  { v: "divination", l: "Divination (3 du dessus, 1 gardée)", target: "none" },
  { v: "incineration", l: "Incinération (recycler un cimetière)", target: "unit_or_hero" },
  { v: "enterrement", l: "Enterrement (deck → cimetière, filtrable)", target: "unit_or_hero" },
  { v: "devoration", l: "Dévoration (détruire et absorber)", target: "unit" },
  // Tactique : la SOURCE partage X de ses capacités permanentes, tirées au
  // hasard. Réservé de fait aux créatures — un sort n'a pas de capacités
  // permanentes à donner, et l'effet reste alors muet (comme Dévoration).
  { v: "tactique", l: "Tactique (capacités au hasard, même coût)", target: "unit" },
  { v: "retour_differe", l: "Retour différé (sous le deck)", target: "unit" },
  // Silence : même corps que la mécanique de sort, mais la cible se déclare —
  // « toutes les unités ennemies », « une au hasard »… deviennent possibles.
  { v: "silence", l: "Silence (retire tout à la cible)", target: "unit" },
  // Transformation : chaque unité visée devient une des cartes désignées (au
  // hasard s'il y en a plusieurs) ; forme d'origine rendue hors du plateau.
  { v: "transformation", l: "Transformer en carte désignée", target: "unit" },
  // Déchainement X/Y : X sorts aléatoires de coût Y (« ? » sur Y = plafond).
  // Aucune cible : les sorts déchainés tirent les leurs au hasard.
  { v: "dechainement", l: "Déchainement X/Y (actions aléatoires)", target: "none", xy: true },
  { v: "selection", l: "Sélection (1 parmi 3)", target: "none" },
  { v: "faveur", l: "Faveur (1 carte au hasard → main)", target: "none" },
  { v: "selection_magique", l: "Sélection magique (1 action parmi 3)", target: "none" },
  { v: "renfort_royal", l: "Sélection Royale (1 parmi 3)", target: "none" },
  { v: "tresor", l: "Trésor (1 objet parmi 3)", target: "none" },
  // Forge : un objet neutre ou de l'alignement de la carte, coût ≤ X (≥ A),
  // mélangé dans le deck, sans révélation.
  { v: "forge", l: "Forge (1 objet mélangé dans le deck)", target: "none" },
];

/** Contenus paramétrés par un filtre de pool (race / alliance / faction / mot-clé).
 *  Pour eux, X est un PLAFOND DE COÛT des cartes révélées (comme exhumation),
 *  pas une amplitude. */
const POOL_CONTENTS = new Set<ComposedEffectContent>(["draw_cards", "invocation", "selection", "selection_magique", "renfort_royal", "appel", "appel_supreme", "faveur", "tresor", "forge", "enterrement", "discard"]);

/** Sous-ensemble dont le pool peut être restreint par type de carte.
 *  Appel depuis le deck ne pose qu'une unité OU un objet (un sort ne se met pas
 *  en jeu) ; Invocation n'invoque que des unités et Sélection magique ne
 *  propose que des sorts : le filtre n'y aurait aucun sens. */
const CARD_TYPE_POOL_CONTENTS = new Set<ComposedEffectContent>(["draw_cards", "selection", "renfort_royal", "faveur", "appel_supreme", "appel", "invocation", "enterrement", "discard"]);

/** Contenus capables de viser un OBJET (types de cible « Objet » et « Unité ou
 *  objet ») : l'objet reçoit le buff, part en main / sous le deck, perd ses
 *  mots-clés, ou revient du cimetière (sur la table ou en main). */
/** Contenus dont le X est un COÛT optionnel : vide ⇒ n'importe quel coût
 *  (Déchainement : c'est son Y, traité à part). */
const CONTENUS_COUT_X = new Set<ComposedEffectContent>(["selection", "selection_magique", "renfort_royal", "tresor", "faveur", "invocation", "exhumation", "appel", "appel_supreme", "forge"]);

const ITEM_TARGET_CONTENTS = new Set<ComposedEffectContent>(["buff", "bounce", "retour_differe", "silence", "exhumation", "rappel", "incineration"]);


/** Contenus où le type de carte n'offre que « Unités » (défaut) ou « Objets » :
 *  ils mettent quelque chose EN JEU, et une action ne s'y pose pas. */
const TYPE_UNITE_OU_OBJET = new Set<ComposedEffectContent>(["appel", "invocation"]);

function poolSansTypeHorsPerimetre(pool: ComposedPoolFilter | undefined, content: ComposedEffectContent): ComposedPoolFilter | undefined {
  if (!pool) return pool;
  const { cardType, minCost, ...communs } = pool;
  const reste: ComposedPoolFilter = communs;
  // Appel n'accepte que « Objets » : un « Sorts » hérité d'une Sélection lui
  // ferait chercher une unité de type sort, c'est-à-dire rien.
  if (cardType && CARD_TYPE_POOL_CONTENTS.has(content) && (!TYPE_UNITE_OU_OBJET.has(content) || cardType === "item")) reste.cardType = cardType;
  // Le coût minimum n'a de case que sur la défausse : ailleurs il filtrerait en silence.
  if (minCost && content === "discard") reste.minCost = minCost;
  return Object.keys(reste).length > 0 ? reste : undefined;
}

/** Contenus incompatibles avec la répartition au hasard, malgré un bloc de
 *  cibles à l'écran : Exhumation puise dans le CIMETIÈRE (le tirage n'accepte
 *  que des unités vivantes, le pool serait toujours vide), Incinération vise
 *  un CAMP entier, pas des unités — son contenu se résout avant même le bloc de
 *  ciblage — et Domination sort sa victime du pool, ce qui revient à « au
 *  hasard ». */
const SCATTER_EXCLUDED = new Set<ComposedEffectContent>(["exhumation", "incineration", "domination", "enterrement", "malediction", "neutralise"]);

/** La répartition au hasard tire des cibles VIVANTES sur le plateau, passe par
 *  passe. Hors plateau, il n'y a rien à répartir. */
/** Contenus proposant plusieurs localisations : ceux dont l'effet garde un sens
 *  sur une carte hors plateau, appliqué à « toutes » les cartes de chaque zone. */
const MULTI_ZONE_CONTENTS = new Set<ComposedEffectContent>(["buff", "debuff", "grant_keyword"]);
const ZONES_CIBLE = ["board", "hand", "deck", "graveyard"] as const;

function multiZonesPossible(content: ComposedEffectContent, t: TargetSpec): boolean {
  return MULTI_ZONE_CONTENTS.has(content) && t.count === "all"
    && (t.entity === "unit" || t.entity === "item" || t.entity === "unit_or_item");
}

/** Zone qui décide des déclencheurs proposés pour un don : dès qu'une zone
 *  d'où l'on rejoue la carte est cochée, « à l'entrée en jeu » a du sens. */
function zoneDuDon(t: TargetSpec | undefined): TargetSpec["location"] | undefined {
  if (!t) return undefined;
  const zones = zonesDeCible(t);
  return zones.find((z) => z === "hand" || z === "deck") ?? t.location;
}

function scatterAllowed(content: ComposedEffectContent, location: TargetSpec["location"]): boolean {
  return location === "board" && !SCATTER_EXCLUDED.has(content);
}

/** Régime « point par point » : seuls les dégâts et le soin découpent leur
 *  amplitude X en passes de 1. Pour tous les autres contenus, X est l'amplitude
 *  de l'effet (ou n'a pas de sens) et c'est NOMBRE qui donne le nombre de passes. */
function scatterIsPointwise(content: ComposedEffectContent): boolean {
  return content === "deal_damage" || content === "siphon" || content === "heal";
}

const ALLIANCE_OPTIONS = Object.keys(ALLIANCES).sort((a, b) => a.localeCompare(b, "fr"));

const RACE_OPTIONS = getAllRaces().sort((a, b) => a.localeCompare(b, "fr"));

// Mots-clés utilisables comme filtre « ne propose que les cartes portant … ».
// Même dérivation d'id que GRANTABLE, mais sans la contrainte `grantable` :
// on ne confère rien ici, on filtre sur la présence de la capacité.
/** Filtre « mot-clé porté » des CIBLES : toutes les capacités nommées, unités
 *  ET actions (une cible peut être une action du cimetière), sous l'id du
 *  registre — le moteur accepte aussi son alias (cf. porteMotCle). */
const TARGET_KEYWORDS = Object.values(ABILITIES)
  .map((a) => ({ id: a.id, label: (a.creature?.label ?? a.label).replace(/\s*[-+]?X.*$/, "").trim() }))
  .sort((a, b) => a.label.localeCompare(b.label, "fr"));

const POOL_KEYWORDS = Object.values(ABILITIES)
  .filter((a) => a.applicable_to.includes("creature"))
  .map((a) => ({ id: creatureEngineId(a), label: a.creature?.label ?? a.label }))
  .sort((a, b) => a.label.localeCompare(b.label, "fr"));

// TOUTES les capacités de créature, et non les seules `grantable`.
//
// `triggers.grantable` vaut `automatic` : il ne retenait que les passives, au
// motif qu'elles seules se confèrent « de façon permanente ». La limite venait en
// réalité du CANAL du don — le mot-clé seul, sans mode — et non des capacités
// elles-mêmes. Depuis que le don transporte un déclencheur (`grantTrigger` →
// `keyword_instances.mode`), une Tempête ou une Divination conférées se
// déclenchent aussi bien qu'une Armure.
//
// `grantable` reste inchangé et continue de servir le don porté par un SORT
// (effectKind "grant"), qui lui n'a pas de déclencheur à transporter.
const GRANTABLE = Object.values(ABILITIES)
  .filter((a) => a.applicable_to.includes("creature"))
  .map((a) => ({ id: creatureEngineId(a), label: a.creature?.label ?? a.label }))
  .sort((a, b) => a.label.localeCompare(b.label, "fr"));

/** Capacités conférées qui demandent de désigner un token (cf. moteur). */
const TOKEN_GRANT_IDS: ReadonlySet<string> = new Set(["convocation", "convocation_simple"]);

/** Déclencheur proposé par défaut pour une capacité fraîchement choisie. */
function defaultGrantTrigger(abilityId: string, location?: TargetSpec["location"]): CapabilityTrigger | undefined {
  return grantTriggersFor(abilityId, location)[0];
}

const DEFAULT_TARGET: TargetSpec = { entity: "unit", count: 1, side: "enemy", location: "board", designation: "choice" };

/** Valeurs proposées au plafond de coût des cibles : jusqu'au mana maximum d'un
 *  tour (`MAX_MANA`), la borne au-delà de laquelle le filtre ne retirerait plus
 *  rien. Dérivé de la constante plutôt que écrit en dur — deux listes qui disent
 *  la même chose finissent toujours par diverger. */
const MAX_COST_OPTIONS = Array.from({ length: MAX_MANA + 1 }, (_, n) => n);

const cardBorder = "1px solid #e3d9c0";
const labelStyle = { fontSize: 8, color: "#999", letterSpacing: 1, fontWeight: 700 } as const;

const SPELL_CATALOG = buildSpellEffectCatalog(ALL_SPELL_KEYWORDS);

/** Sur un OBJET, ces déclencheurs parlent du PORTEUR, pas de l'objet : la
 *  capacité lui est greffée à l'équipement et suit SES événements. Les deux
 *  absents — `on_play` et `on_draw` — sont la vie propre de l'objet (sa pose,
 *  sa pioche) et se résolvent depuis lui. Sans cette distinction à l'écran,
 *  « à la mort » sur un objet se lit naturellement comme la mort de l'objet. */
const DECLENCHEUR_DU_PORTEUR = new Set<CapabilityTrigger>([
  "on_death", "on_return", "on_activation", "on_attack", "on_end_of_turn", "on_start_of_turn", "on_low_hp",
]);

export default function ComposedEffectsEditor({
  value, onChange, isUnit, tokenTemplates, singleEffect = false,
  pourToken = false, pourObjet = false, curated, onCuratedChange, dons, sansDonCompose = false,
}: {
  // Éditeur IMBRIQUÉ (l'effet composé conféré par un don) : n'offre pas à son
  // tour de conférer un effet composé — un seul niveau.
  sansDonCompose?: boolean;
  value: Capability[];
  onChange: (v: Capability[]) => void;
  isUnit: boolean;
  tokenTemplates: TokenTemplate[];
  // Un seul effet composé édité (ex. pouvoir de héros) : masque ajout/suppression
  // pour garantir le contrat « un seul ComposedEffect » sans perte silencieuse.
  singleEffect?: boolean;
  // TOKEN : retire « à l'entrée » des déclencheurs. Un jeton n'entre jamais en
  // jeu par `playCard` — une capacité composée on-play y serait définitivement
  // muette, exactement comme les mots-clés curés que `tokenRequiresMode` force
  // déjà à choisir un mode.
  pourToken?: boolean;
  // OBJET : retire les déclencheurs qui n'y partiraient jamais, et annote ceux
  // qui parlent du PORTEUR plutôt que de l'objet.
  pourObjet?: boolean;
  // SORT : mécaniques curées (spell_keywords) éditées dans la MÊME liste que les
  // effets composés. Absent ⇒ éditeur composé seul (créature, pouvoir de héros).
  curated?: SpellKeywordInstance[];
  onCuratedChange?: (v: SpellKeywordInstance[]) => void;
  // SORT : capacités CONFÉRÉES (keywords[]), dans leur ordre. Elles occupent
  // les créneaux qui suivent les mécaniques (cf. authorSlotCount) : sans elles,
  // la liste ne pouvait pas ranger un composé APRÈS un don — le moteur le
  // jouait toujours avant.
  dons?: string[];
}) {
  const tr = useTranslations("forge");
  const locale = useLocale();
  // Liste unifiée active seulement si l'appelant fournit le couple curated/onCuratedChange.
  const unified = !!curated && !!onCuratedChange && !singleEffect;
  const triggersUnite: { v: CapabilityTrigger; l: string }[] = [{ v: "on_play", l: tr('trigger_on_play') }, { v: "on_death", l: tr('trigger_on_death') }, { v: "on_return", l: tr('trigger_on_return') }, { v: "on_activation", l: tr('trigger_on_activation') }, { v: "on_attack", l: tr('trigger_on_attack') }, { v: "on_end_of_turn", l: tr('trigger_on_end_of_turn') }, { v: "on_end_of_turn_in_hand", l: tr('trigger_on_end_of_turn_in_hand') }, { v: "on_end_of_turn_in_graveyard", l: tr('trigger_on_end_of_turn_in_graveyard') }, { v: "on_start_of_turn", l: tr('trigger_on_start_of_turn') }, { v: "on_start_of_turn_in_hand", l: tr('trigger_on_start_of_turn_in_hand') }, { v: "on_draw", l: tr('trigger_on_draw') }, { v: "on_low_hp", l: tr('trigger_on_low_hp') }, { v: "on_wound", l: tr('trigger_on_wound') }, { v: "on_delay", l: tr('trigger_on_delay') }];
  const triggers: { v: CapabilityTrigger; l: string }[] = isUnit
    // Filtré par la MÊME règle que le moteur (`isTokenFiringTrigger`, dérivée de
    // TOKEN_FIRING_MODES) plutôt que par une liste tenue ici : deux listes qui
    // disent la même chose finissent toujours par diverger.
    // OBJET : un seul déclencheur est retiré (`on_end_of_turn_in_hand`, que la
    // boucle de main écarte), et les autres sont ANNOTÉS — sur un objet, « à la
    // mort » ne parle pas de l'objet mais de son PORTEUR, et rien à l'écran ne
    // le disait. Filtré par le même prédicat que le moteur plutôt que par une
    // liste tenue ici : deux listes qui disent la même chose divergent toujours.
    ? (pourObjet
        ? triggersUnite.filter((t) => isItemFiringTrigger(t.v))
          .map((t) => ({ ...t, l: DECLENCHEUR_DU_PORTEUR.has(t.v) ? `${t.l} ${tr('item_trigger_bearer')}` : t.l }))
        : pourToken ? triggersUnite.filter((t) => isTokenFiringTrigger(t.v)) : triggersUnite)
    // Un SORT n'a que deux moments possibles : sa résolution (quand on le lance)
    // et sa PIOCHE. Le mode « draw » des mots-clés ne lui est pas ouvert — sur un
    // sort, `keyword_instances` décrit les capacités CONFÉRÉES à une cible, un
    // mode y désignerait le déclencheur du don une fois posé sur la créature.
    // Un sort qui agit à la pioche passe donc forcément par un effet composé.
    : [{ v: "spell_resolution", l: tr('trigger_spell_resolution') }, { v: "on_draw", l: tr('trigger_on_draw') }];

  /** Case « ? » d'une amplitude : le nombre saisi devient un PLAFOND, et la
   *  valeur est tirée entre 1 et lui.
   *
   *  Un plafond < 2 n'a rien à tirer — « entre 1 et 1 » est une constante — donc
   *  la case est désactivée plutôt que d'offrir un aléatoire qui n'en est pas. */
  const caseAlea = (
    idx: number,
    eff: ComposedEffect,
    champ: "randomX" | "randomY",
    plafond: number,
  ) => {
    const inerte = plafond < 2;
    // Plancher A : seulement là où X est un COÛT de carte (Sélections, Faveur,
    // Invocation) — le « ? » y reste un plafond, et A en borne le bas. Pour
    // des dégâts ou un soin, « au moins 4 dégâts » serait un autre mot-clé.
    const avecPlancher = champ === "randomX" && !inerte && !!eff.magnitude?.randomX
      && (RANDOM_X_ABILITY_IDS.has(eff.content) || eff.content === "invocation");
    return (
      <>
      <label
        // Les SÉLECTIONS ne tirent pas leur amplitude une fois pour toutes :
        // chaque carte révélée tire son propre coût. L'infobulle doit le dire,
        // sinon la case promet la mauvaise chose.
        //
        // FAVEUR partage le régime mais pas la phrase : elle n'offre qu'UNE
        // carte, et lui promettre que « les trois » valent X serait un
        // contresens pur et simple.
        title={inerte ? tr('random_needs_ceiling')
          : tr(eff.content === "faveur" ? 'random_hint_faveur'
            : RANDOM_X_ABILITY_IDS.has(eff.content) ? 'random_hint_selection'
            : 'random_hint', { max: plafond })}
        style={{
          display: "inline-flex", alignItems: "center", gap: 3, fontSize: 9,
          color: inerte ? "#ccc" : eff.magnitude?.[champ] ? "#b3541e" : "#666",
          cursor: inerte ? "default" : "pointer",
          fontWeight: eff.magnitude?.[champ] ? 700 : 400,
        }}
      >
        <input
          type="checkbox"
          disabled={inerte}
          checked={!!eff.magnitude?.[champ] && !inerte}
          onChange={(e) => patchEffect(idx, { magnitude: {
            ...eff.magnitude, [champ]: e.target.checked,
            // Décocher le « ? » efface aussi son plancher : sinon il ressurgirait
            // au prochain cochage, sans que l'auteur l'ait redemandé.
            ...(champ === "randomX" && !e.target.checked ? { minX: undefined } : {}),
          } })}
        />
        ?
      </label>
      {avecPlancher && (
        <PlancherAleatoireInput
          value={eff.magnitude?.minX} plafond={plafond}
          title={tr('random_min_hint', { min: eff.magnitude?.minX ?? 1, max: plafond })}
          onChange={(v) => patchEffect(idx, { magnitude: { ...eff.magnitude, minX: v } })}
        />
      )}
      </>
    );
  };
  /** Ce que l'auteur doit savoir quand il coche « OU ».
   *
   *  Deux pièges, tous deux silencieux au moment de la saisie : une branche
   *  toute seule (il n'y a plus de choix, l'effet redevient ordinaire) et des
   *  branches déclarées sur des DÉCLENCHEURS différents — le groupe se forme
   *  par moment de jeu, deux branches qui ne se rencontrent jamais ne
   *  s'excluent pas davantage. */
  /** Libellé d'un contenu dans le sélecteur.
   *
   *  next-intl rend la CLÉ quand la traduction manque (« forge.content_appel »
   *  s'affichait tel quel dans la liste). Le libellé français porté par
   *  `COMPOSED_CONTENTS` sert donc de repli : un contenu ajouté sans sa clé
   *  reste lisible, au lieu d'exposer sa plomberie à l'auteur. */
  const libelleContenu = (o: { v: string; l: string }): string => {
    const traduit = tr(`content_${o.v}`);
    return traduit.startsWith("forge.") ? o.l : traduit;
  };

  const avertissementOu = (idx: number) => {
    const branches = value.filter((c) => c.alternative === true);
    const moi = value[idx];
    const message = branches.length < 2
      ? tr('alternative_warn_alone')
      : branches.some((c) => c.trigger !== moi.trigger)
        ? tr('alternative_warn_triggers')
        : null;
    if (!message) return null;
    return <span style={{ fontSize: 9, color: "#8a6d3b", fontStyle: "italic" }}>{message}</span>;
  };

  const aleaX = (idx: number, eff: ComposedEffect) => caseAlea(idx, eff, "randomX", eff.magnitude?.x ?? 0);
  const aleaY = (idx: number, eff: ComposedEffect) => caseAlea(idx, eff, "randomY", eff.magnitude?.y ?? 0);

  // ORDRE D'AUTEUR (composed-position.ts) : un composé ajouté maintenant se
  // place APRÈS les mécaniques déjà saisies et AVANT celles qui viendront —
  // « ajouté en premier ⇒ résolu en premier ». Hors mode unifié (créature), le
  // nombre de mots-clés n'est pas connu ici : c'est l'appelant qui positionne.
  const positionNouveau = unified ? { position: positionAfterExisting((curated ?? []).length + (dons ?? []).length) } : {};
  const addComposed = () => onChange([...value, {
    ...positionNouveau,
    uid: `c_${Math.random().toString(36).slice(2, 9)}`,
    // Un token n'a pas d'entrée en jeu : son premier déclencheur proposé est le
    // premier qui parte réellement chez lui.
    trigger: isUnit ? (pourToken ? triggers[0]?.v ?? "on_death" : "on_play") : "spell_resolution",
    effectKind: "immediate", abilityId: "_composed",
    composed: { content: "deal_damage", magnitude: { x: 1 }, target: { ...DEFAULT_TARGET } },
  }]);
  // RACCOURCI « conférer une capacité à une alliée » : le don le plus courant,
  // prérempli pour se lire sur l'icône seule (cf. donLisible — pas d'étincelle).
  const addDon = () => onChange([...value, {
    ...positionNouveau,
    uid: `c_${Math.random().toString(36).slice(2, 9)}`,
    trigger: pourToken ? triggers[0]?.v ?? "on_death" : "on_play",
    effectKind: "immediate", abilityId: "_composed",
    composed: { content: "grant_keyword", grantAbilityId: GRANTABLE[0]?.id, target: { entity: "unit", count: 1, side: "ally", location: "board", designation: "choice" } },
  }]);
  const removeComposed = (idx: number) => onChange(value.filter((_, i) => i !== idx));
  const patchCap = (idx: number, p: Partial<Capability>) => onChange(value.map((c, i) => i === idx ? { ...c, ...p } : c));
  const patchEffect = (idx: number, p: Partial<ComposedEffect>) => onChange(value.map((c, i) => i === idx ? { ...c, composed: { ...(c.composed as ComposedEffect), ...p } } : c));
  // Filtre de pool : un champ vidé est SUPPRIMÉ (undefined) plutôt que laissé à
  // "" — le moteur traite "" comme « pas de filtre », mais une chaîne vide
  // persistée en base ferait du bruit dans les diffs de carte.
  const patchPool = (idx: number, p: Partial<ComposedPoolFilter>) => onChange(value.map((c, i) => {
    if (i !== idx) return c;
    const eff = c.composed as ComposedEffect;
    const next = { ...(eff.pool ?? {}), ...p };
    for (const k of Object.keys(next) as (keyof ComposedPoolFilter)[]) if (!next[k]) delete next[k];
    return { ...c, composed: { ...eff, pool: Object.keys(next).length > 0 ? next : undefined } };
  }));
  const patchTarget = (idx: number, p: Partial<TargetSpec>) => onChange(value.map((c, i) => {
    if (i !== idx) return c;
    const eff = c.composed as ComposedEffect;
    const target = { ...(eff.target ?? DEFAULT_TARGET), ...p };
    // Plus de « toutes » ou plus d'unités : les zones en plus n'ont plus de case.
    // (Sauf vivier commun d'une Invocation depuis la main ET le deck.)
    if (!multiZonesPossible(eff.content, target) && !target.zonesCumulees) delete target.extraLocations;
    return { ...c, composed: { ...eff, target } };
  }));
  /** Champ de COÛT optionnel : vide ⇒ `undefined` (n'importe quel coût). */
  // Un bouton « ∞ » EXPLICITE en plus du champ vidable : vider un champ
  // numérique au doigt (iPad) n'a rien d'évident, et rien ne signalait que
  // c'était possible tant que le champ affichait 1.
  const numInputCout = (val: number | undefined, on: (n: number | undefined) => void) => {
    const libre = !(val != null && val > 0);
    return (
      <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
        <input type="number" min={1} max={20} value={libre ? "" : val} placeholder="∞" title={tr('cost_optional_hint')}
          onChange={(e) => on(e.target.value === "" ? undefined : Math.max(1, Math.min(20, parseInt(e.target.value) || 1)))}
          style={{ width: 44, padding: "2px 4px", borderRadius: 4, border: cardBorder, fontSize: 11, textAlign: "center", fontFamily: "'Cinzel',serif" }} />
        <BoutonCoutLibre libre={libre} label={tr('cost_any_label')} title={tr('cost_any_toggle')}
          onToggle={() => on(libre ? 1 : undefined)} />
      </span>
    );
  };
  const numInput = (val: number, on: (n: number) => void, min = 0, max = 20) => (
    <input type="number" min={min} max={max} value={val} onChange={(e) => on(Math.max(min, Math.min(max, parseInt(e.target.value) || 0)))}
      style={{ width: 44, padding: "2px 4px", borderRadius: 4, border: cardBorder, fontSize: 11, textAlign: "center", fontFamily: "'Cinzel',serif" }} />
  );
  function sel<T extends string>(val: T, opts: { v: T; l: string }[], on: (v: T) => void) {
    return (
      <select value={val} onChange={(e) => on(e.target.value as T)} style={{ padding: "3px 8px", borderRadius: 5, border: cardBorder, fontSize: 11, fontFamily: "'Cinzel',serif", background: "#fff" }}>
        {opts.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
      </select>
    );
  }

  // ── Lignes curées (mécaniques de sort sans équivalent composé) ──────────────
  const curatedRows = curated ?? [];
  const PREFIXE_DON = "don:";
  const idsDons = unified ? (dons ?? []).map((d) => PREFIXE_DON + d) : [];
  const patchCurated = (idx: number, p: Partial<SpellKeywordInstance>) =>
    onCuratedChange?.(curatedRows.map((k, i) => (i === idx ? { ...k, ...p } : k)));
  // Les dons suivent les mécaniques dans la liste d'auteur : ajouter ou
  // retirer une mécanique décale leurs créneaux. Un composé rangé par rapport
  // à un don suit le mouvement, sinon il changerait de côté en silence.
  const decalerVersDons = (seuil: number, delta: 1 | -1) => {
    if (idsDons.length === 0) return;
    if (value.some((c) => c.position != null && c.position >= seuil))
      onChange(value.map((c) => (c.position != null && c.position >= seuil ? { ...c, position: c.position + delta } : c)));
  };
  const removeCurated = (idx: number) => {
    decalerVersDons(curatedRows.length, -1);
    onCuratedChange?.(curatedRows.filter((_, i) => i !== idx));
  };

  /** Ajoute une ligne depuis le catalogue : preset composé, ou mécanique curée. */
  const addFromCatalog = (entryId: string) => {
    const entry = SPELL_CATALOG.find((e) => e.id === entryId);
    if (!entry) return;
    if (entry.kind === "composed") {
      onChange([...value, {
        ...positionNouveau,
        uid: `c_${Math.random().toString(36).slice(2, 9)}`,
        trigger: "spell_resolution", effectKind: "immediate", abilityId: "_composed",
        composed: instantiatePreset(entry),
      }]);
      return;
    }
    // Curée : mêmes valeurs d'amorçage que l'ancien picker « + Effet du sort ».
    const id = entry.id as SpellKeywordId;
    if (curatedRows.some((k) => k.id === id)) return; // une seule instance par mécanique
    const def = SPELL_KEYWORDS[id];
    const init: SpellKeywordInstance = { id };
    if (def?.params.includes("amount")) init.amount = 1;
    if (def?.params.includes("attack")) init.attack = 1;
    if (def?.params.includes("health")) init.health = 1;
    decalerVersDons(curatedRows.length, 1);
    onCuratedChange?.([...curatedRows, init]);
  };

  // ORDRE D'AUTEUR — liste unifiée (sort) : mécaniques et composés dans un seul
  // ordre, celui de résolution et d'affichage. Les lignes portent un `order`
  // CSS (le conteneur est une colonne flex) et des flèches ▲▼ ; le calcul du
  // déplacement vit dans `movePowerUnified` (pur, testé).
  const idsCurated = curatedRows.map((k) => k.id as string);
  const idsCreneaux = [...idsCurated, ...idsDons];
  const listeUnifiee = unified ? unifiedPowerList(idsCreneaux, idsCreneaux, value) : [];
  const estDon = (p: { kind: string; id?: string } | undefined) => p?.kind === "keyword" && !!p.id?.startsWith(PREFIXE_DON);
  /** Un don ne s'échange pas avec un autre mot-clé (mécaniques d'abord, dons
   *  dans l'ordre de leurs cases) : seul un composé peut le franchir. */
  const deplacable = (rang: number, sens: -1 | 1): boolean => {
    const moi = listeUnifiee[rang], voisin = listeUnifiee[rang + sens];
    if (!moi || !voisin) return false;
    return !(moi.kind === "keyword" && voisin.kind === "keyword" && (estDon(moi) || estDon(voisin)));
  };
  const rangDe = (cible: { kind: "keyword"; id: string } | { kind: "composed"; uid: string }) =>
    listeUnifiee.findIndex((p) => p.kind === cible.kind && (p.kind === "keyword" ? p.id === (cible as { id: string }).id : p.uid === (cible as { uid: string }).uid));
  const deplacer = (cible: { kind: "keyword"; id: string } | { kind: "composed"; uid: string }, sens: -1 | 1) => {
    if (!deplacable(rangDe(cible), sens)) return;
    const r = movePowerUnified(idsCreneaux, idsCreneaux, value, cible, sens);
    const parId = new Map(curatedRows.map((k) => [k.id as string, k] as const));
    onCuratedChange?.(r.keywords.map((id) => parId.get(id)).filter((k): k is SpellKeywordInstance => !!k));
    onChange(r.composed);
  };
  const fleches = (cible: { kind: "keyword"; id: string } | { kind: "composed"; uid: string }) => {
    if (!unified || listeUnifiee.length < 2) return null;
    const rang = rangDe(cible);
    return (
      <span style={{ display: "inline-flex", flexDirection: "column", gap: 1, marginRight: 2 }}>
        {([-1, 1] as const).map((sens) => {
          const possible = deplacable(rang, sens);
          return (
            <button key={sens} type="button" disabled={!possible} onClick={() => deplacer(cible, sens)}
              title={sens === -1 ? tr('move_earlier') : tr('move_later')}
              style={{ width: 18, height: 11, borderRadius: 3, padding: 0, display: "flex", alignItems: "center", justifyContent: "center", border: `1px solid ${possible ? "#d8c48a" : "#eee"}`, background: possible ? "#fff" : "transparent", color: possible ? "#b8860b" : "#ddd", fontSize: 7, lineHeight: 1, cursor: possible ? "pointer" : "not-allowed" }}
            >{sens === -1 ? "▲" : "▼"}</button>
          );
        })}
      </span>
    );
  };
  const numero = (cible: { kind: "keyword"; id: string } | { kind: "composed"; uid: string }) =>
    unified && listeUnifiee.length > 1 ? <span style={{ color: "#b8860b", fontWeight: 700, marginRight: 4 }}>{rangDe(cible) + 1}.</span> : null;

  return (
    <div style={{ display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
        <span style={{ fontFamily: "'Cinzel',serif", fontSize: 12, fontWeight: 700, color: "#8a6d3b" }}>🧩 {tr(unified ? 'effects_heading' : 'composed_effects_heading')}</span>
        <span style={{ fontSize: 9, color: "#aaa" }}>{tr(unified ? 'effects_subtitle' : 'composed_effects_subtitle')}</span>
      </div>

      {/* Mécaniques curées : rendu volontairement resserré (pas de ciblage
          générique — chacune porte ses propres paramètres et son résolveur
          historique). Elles restent persistées dans spell_keywords. */}
      {/* Dons : une ligne repère par capacité conférée, pour ranger les
          composés avant ou après. Le réglage du don lui-même reste dans la
          grille des capacités. */}
      {idsDons.map((id, j) => {
        const kw = id.slice(PREFIXE_DON.length);
        return (
          <div key={id} style={{ border: cardBorder, borderRadius: 8, padding: "6px 10px", marginBottom: 8, background: "#f6fbf6", order: spellKeywordDisplayOrder(curatedRows.length + j), display: "flex", alignItems: "center", gap: 6 }}>
            {fleches({ kind: "keyword", id })}
            <KeywordIcon symbol={ABILITIES[kw]?.symbol || "✦"} size={16} keyword={kw} />
            <span style={{ fontFamily: "'Cinzel',serif", fontSize: 11, fontWeight: 700, color: "#3d7a4a", flex: 1 }}>{numero({ kind: "keyword", id })}{(KEYWORD_LABELS as Record<string, string>)[kw] ?? kw}</span>
            <span style={{ fontSize: 8, color: "#3d7a4a", letterSpacing: 1 }}>{tr('effect_kind_grant')}</span>
          </div>
        );
      })}
      {unified && curatedRows.map((kw, idx) => {
        const def = SPELL_KEYWORDS[kw.id];
        if (!def) return null;
        return (
          <div key={kw.id} style={{ border: cardBorder, borderRadius: 8, padding: 10, marginBottom: 8, background: "#fbf7ff", order: spellKeywordDisplayOrder(idx) }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 8 }}>
              {fleches({ kind: "keyword", id: kw.id })}
              <KeywordIcon symbol={SPELL_KEYWORD_SYMBOLS[kw.id] || def.symbol || "✦"} size={16} keyword={`spell_${kw.id}`} />
              <span style={{ fontFamily: "'Cinzel',serif", fontSize: 11, fontWeight: 700, color: "#9b59b6", flex: 1 }}>{numero({ kind: "keyword", id: kw.id })}{SPELL_KEYWORD_LABELS[kw.id] ?? kw.id}</span>
              <span style={{ fontSize: 8, color: "#9b59b6", letterSpacing: 1 }}>{tr('effect_kind_curated')}</span>
              <button onClick={() => removeCurated(idx)} style={{ border: "none", background: "transparent", color: "#c0392b", cursor: "pointer", fontSize: 14 }} title={tr('remove')}>✕</button>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "6px 12px", alignItems: "center" }}>
              <span style={labelStyle}>{tr('label_content')}</span>
              <span style={{ fontSize: 11, color: "#444", fontFamily: "'Cinzel',serif", display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                {def.desc}
                {def.params.includes("amount") && (COUT_OPTIONNEL[kw.id]
                  // Coût optionnel (Domination X, Exécution X, Malédiction X…) :
                  // champ VIDABLE — vide = aucune limite de coût.
                  ? (
                    <label style={{ fontSize: 9, color: "#9b59b6" }}>X{" "}
                      <input type="number" min={1} max={20} placeholder="∞" title="Vide = n'importe quel coût"
                        value={kw.amount ?? ""}
                        onChange={(e) => patchCurated(idx, { amount: e.target.value === "" ? undefined : Math.max(1, parseInt(e.target.value) || 1) })}
                        style={{ width: 44, padding: "2px 4px", fontSize: 11, border: "1px solid #d5c8e6", borderRadius: 4 }} />
                    </label>
                  )
                  : <label style={{ fontSize: 9, color: "#9b59b6" }}>X {numInput(kw.amount ?? 1, (n) => patchCurated(idx, { amount: Math.max(1, n) }), 1)}</label>
                )}
                {kw.id === "forge" && (
                  <PlancherAleatoireInput value={kw.minX} plafond={kw.amount || 20}
                    title={tr('forge_min_hint')} onChange={(v) => patchCurated(idx, { minX: v })} />
                )}
                {def.params.includes("duration") && (
                  <DureeEmblemeInput value={kw.duration} onChange={(n) => patchCurated(idx, { duration: n })} />
                )}
                {def.params.includes("attack") && (
                  <label style={{ fontSize: 9, color: "#e74c3c" }}>ATK {numInput(kw.attack ?? 1, (n) => patchCurated(idx, { attack: n }))}</label>
                )}
                {def.params.includes("health") && (
                  <label style={{ fontSize: 9, color: "#c79a0a" }}>{kw.id === "dechainement" ? tr('spell_cost_y') : "PV"} {numInput(kw.health ?? 1, (n) => patchCurated(idx, { health: n }))}</label>
                )}
                {/* Déchainement : « ? » sur Y — coût plafond, chaque sort tiré entre 1 et Y. */}
                {kw.id === "dechainement" && <label title={tr('random_hint', { max: kw.health ?? 1 })} style={{ display: "inline-flex", alignItems: "center", gap: 2, fontSize: 9, color: kw.randomY === true ? "#b3541e" : "#666", cursor: "pointer", fontWeight: kw.randomY === true ? 700 : 400 }}><input type="checkbox" checked={kw.randomY === true} onChange={(e) => patchCurated(idx, { randomY: e.target.checked ? true : undefined })} />?</label>}
              </span>
              {/* PORTÉE : une cible, ou toutes les créatures des camps que la
                  capacité accepte (cf. lib/game/target-scope.ts). */}
              {spellScopes(kw.id).length > 0 && (
                <>
                  <span style={labelStyle}>{tr('label_target_scope')}</span>
                  <ScopeButtons
                    value={porteeValide(kw.targetScope, spellScopes(kw.id))}
                    options={spellScopes(kw.id)}
                    onChange={(v) => patchCurated(idx, { targetScope: v })}
                    tr={tr}
                  />
                </>
              )}
              {kw.id === "invention" && (
                <>
                  <span style={labelStyle}>⚙️</span>
                  <MachinePartEditor value={kw} onChange={(p) => patchCurated(idx, p)} />
                </>
              )}
              {kw.id === "invocations_multiples" && (
                <>
                  <span style={labelStyle}>{tr('invocation_costs_label')}</span>
                  <CostListEditor
                    value={kw.costs ?? []} onChange={(costs) => patchCurated(idx, { costs })}
                    race={kw.race ?? ""} alliance={kw.alliance ?? ""} faction={kw.faction ?? ""}
                    onRestrictChange={(r) => patchCurated(idx, { race: r.race, alliance: r.alliance, faction: r.faction })}
                  />
                </>
              )}
              {kw.id === "compagnons" && (
                <>
                  <span style={labelStyle}>🐾</span>
                  <LinkedCardsPicker
                    value={kw.linkedCardIds ?? []}
                    onChange={(linked) => patchCurated(idx, { linkedCardIds: linked })}
                    accent="#9b59b6"
                  />
                </>
              )}
              {/* Tuteur (forme curée, sort) : cartes ajoutées en main, doublons permis. */}
              {kw.id === "tuteur" && (
                <>
                  <span style={labelStyle}>🎓</span>
                  <LinkedCardsPicker
                    value={kw.linkedCardIds ?? []}
                    onChange={(linked) => patchCurated(idx, { linkedCardIds: linked })}
                    accent="#9b59b6"
                  />
                </>
              )}
              <span style={labelStyle}>{tr('label_targets')}</span>
              <span style={{ fontSize: 11, color: "#444", fontFamily: "'Cinzel',serif" }}>
                {def.needsTarget ? `${tr('one_target')}${def.targetType ? ` (${def.targetType})` : ""}` : "—"}
              </span>
            </div>
          </div>
        );
      })}

      {value.map((cap, idx) => {
        const eff = cap.composed as ComposedEffect;
        const meta = COMPOSED_CONTENTS.find((c) => c.v === eff.content)!;
        // « Conférer une capacité » : l'amplitude devient X/Y quand la capacité
        // conférée porte un couple (Gloire +X/+Y), sinon X seul.
        const grantedIsXY = eff.content === "grant_keyword"
          && XY_ABILITY_IDS.has(eff.grantAbilityId ?? GRANTABLE[0]?.id ?? "");
        const showY = meta.xy || grantedIsXY;
        const t = eff.target ?? DEFAULT_TARGET;
        const countMode = t.count === "all" ? "all" : t.count === 1 ? "1" : "N";
        return (
          <div key={cap.uid} style={{ border: cardBorder, borderRadius: 8, padding: 10, marginBottom: 8, background: "#fffdf6", order: composedDisplayOrder(cap, idsCreneaux.length) }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 8 }}>
              {fleches({ kind: "composed", uid: cap.uid })}
              <span style={{ fontFamily: "'Cinzel',serif", fontSize: 11, fontWeight: 700, color: "#8a6d3b", flex: 1 }}>{numero({ kind: "composed", uid: cap.uid })}{tr('composed_effect_n', { n: idx + 1 })}</span>
              {!singleEffect && (
                <button onClick={() => removeComposed(idx)} style={{ border: "none", background: "transparent", color: "#c0392b", cursor: "pointer", fontSize: 14 }} title={tr('remove')}>✕</button>
              )}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "6px 12px", alignItems: "center" }}>
              <span style={labelStyle}>{tr('label_trigger')}</span>
              {/* Pour un EMBLÈME, le déclencheur ne dit pas quand poser (c'est
                  toujours à l'arrivée de la carte) mais à quoi il RÉAGIRA, pour
                  le reste de la partie. La PIOCHE en est écartée : elle n'a pas
                  de sens comme cadence permanente, et le moteur l'ignore. */}
              {sel(
                cap.trigger,
                // Pour un EMBLÈME, la liste ne dépend pas du type de la carte :
                // le déclencheur ne dit pas quand la carte agit, mais à quoi
                // l'emblème réagira chez son porteur — et ce sont des événements
                // de CRÉATURE, qu'il ait été posé par un sort ou par une unité.
                //
                // C'était le défaut : sur un sort, la liste se réduisait au seul
                // `spell_resolution`, auquel aucun emblème ne répond jamais.
                cap.effectKind === "emblem" ? triggersUnite.filter((t) => isEmblemCadence(t.v)) : triggers,
                (v) => {
                  // « La source des dégâts » n'existe que sous Blessure : quitter
                  // ce déclencheur en la gardant laisserait un effet inerte, sans
                  // que rien à l'écran ne le dise.
                  const perdSaCible = v !== "on_wound" && cap.composed?.target?.entity === "damage_source";
                  // Retard X : 1 par défaut en passant à `on_delay` ; effacé sur
                  // tout déclencheur qui ne le lit pas.
                  const retard = v === "on_delay" ? { delay: cap.delay ?? 1 }
                    : v === "spell_resolution" ? {} : { delay: undefined };
                  patchCap(idx, perdSaCible
                    ? { trigger: v, ...retard, composed: { ...cap.composed!, target: { ...cap.composed!.target!, entity: "unit", designation: "choice" } } }
                    : { trigger: v, ...retard });
                },
              )}

              {/* RETARD X — unité : nombre de tours du déclencheur `on_delay` ; sort :
                  effet différé, facultatif (cible choisie au déclenchement). */}
              {cap.effectKind !== "emblem" && (cap.trigger === "on_delay" || (!isUnit && cap.trigger === "spell_resolution")) && (
                <>
                  <span style={labelStyle}>{tr('label_retard')}</span>
                  <span>
                    <RetardSelect
                      allowNone={cap.trigger === "spell_resolution"}
                      value={cap.delay ?? (cap.trigger === "on_delay" ? 1 : undefined)}
                      title={cap.trigger === "on_delay" ? tr('retard_turns_title') : tr('retard_spell_title')}
                      onChange={(n) => patchCap(idx, { delay: n ?? (cap.trigger === "on_delay" ? 1 : undefined) })}
                    />
                  </span>
                </>
              )}

              {/* SINGULIER — condition ajoutée au déclencheur choisi ci-dessus. */}
              <span style={labelStyle}>{tr('singulier_toggle')}</span>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 11, cursor: "pointer" }} title={tr('singulier_toggle_title')}>
                <input type="checkbox" checked={cap.singulier === true}
                  onChange={(e) => patchCap(idx, { singulier: e.target.checked ? true : undefined })} />
                <span style={{ color: "#0D9488", fontWeight: 700, fontFamily: "'Cinzel',serif" }}>{tr('singulier_toggle')}</span>
              </label>

              {/* « OU » — cet effet devient une BRANCHE du choix de la carte.
                  Une carte n'a qu'un groupe : tout ce qui est coché s'exclut
                  mutuellement, et le joueur tranche à la résolution. */}
              <span style={labelStyle}>{tr('alternative_toggle')}</span>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 11, cursor: "pointer" }} title={tr('alternative_toggle_title')}>
                <input type="checkbox" checked={cap.alternative === true}
                  onChange={(e) => patchCap(idx, { alternative: e.target.checked ? true : undefined })} />
                <span style={{ color: "#b3541e", fontWeight: 700, fontFamily: "'Cinzel',serif" }}>{tr('alternative_toggle')}</span>
                {cap.alternative === true && avertissementOu(idx)}
              </label>

              {/* EMBLÈME — l'effet n'est pas joué maintenant : il est DÉPOSÉ sur
                  un joueur et survit à cette carte. Un emblème composé se résout
                  à chaque fin de tour de son porteur.

                  MASQUÉ SUR UN JETON : les emblèmes sont posés par
                  `placeEmblemsForCard`, appelé à l'entrée d'une CRÉATURE et à la
                  résolution d'un SORT. Un jeton ne passe ni par l'un ni par
                  l'autre — l'emblème n'y serait jamais posé, comme « à l'entrée »
                  n'y part jamais. Autant ne pas proposer la case. */}
              {!pourToken && <span style={labelStyle}>{tr('label_emblem')}</span>}
              {!pourToken && <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <label style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 12, cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={cap.effectKind === "emblem"}
                    onChange={(e) => patchCap(idx, {
                      effectKind: e.target.checked ? "emblem" : "immediate",
                      // Devenir un emblème peut rendre le déclencheur courant
                      // invalide — `spell_resolution` sur un sort, typiquement.
                      // Le laisser tel quel produisait un emblème muet.
                      ...(e.target.checked && !isEmblemCadence(cap.trigger)
                        ? { trigger: DEFAULT_EMBLEM_CADENCE }
                        : {}),
                      // DÉCOCHER : la cadence d'emblème (« fin de tour ») n'existe
                      // pas forcément pour cette carte — sur une action, la liste
                      // n'offre que la résolution et la pioche. La garder laissait
                      // un effet qui ne part jamais, alors que la liste AFFICHAIT
                      // « À la résolution » (première option, faute de valeur
                      // reconnue). La durée n'appartient qu'aux emblèmes.
                      ...(!e.target.checked && !triggers.some((t) => t.v === cap.trigger)
                        ? { trigger: triggers[0]?.v ?? cap.trigger }
                        : {}),
                      ...(e.target.checked ? { delay: undefined } : { side: undefined, duration: undefined }),
                    })}
                  />
                  {tr('emblem_permanent')}
                </label>
                {cap.effectKind === "emblem" && (
                  <span style={{ fontSize: 11, color: "#8a6d3b", fontStyle: "italic" }}>
                    {tr('emblem_trigger_note')}
                  </span>
                )}
                {cap.effectKind === "emblem" && (
                  <>
                    <label style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 12 }}>
                      {tr('label_emblem_side')}
                      <select
                        value={cap.side ?? "self"}
                        onChange={(e) => patchCap(idx, { side: e.target.value as "self" | "opponent" })}
                        style={{ fontSize: 12, padding: "2px 4px" }}
                      >
                        <option value="self">{tr('emblem_side_self')}</option>
                        <option value="opponent">{tr('emblem_side_opponent')}</option>
                      </select>
                    </label>
                    {/* Vide ou 0 ⇒ PERMANENT. Le champ n'est pas un compteur
                        obligatoire : la permanence reste le défaut. */}
                    <label style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 12 }}>
                      {tr('label_emblem_duration')}
                      <input
                        type="number"
                        min={0}
                        value={cap.duration ?? ""}
                        placeholder="∞"
                        onChange={(e) => {
                          const n = parseInt(e.target.value, 10);
                          patchCap(idx, { duration: Number.isFinite(n) && n > 0 ? n : undefined });
                        }}
                        style={{ fontSize: 12, padding: "2px 4px", width: 56 }}
                      />
                      <span style={{ fontSize: 11, color: "#8a6d3b" }}>
                        {cap.duration ? tr('emblem_duration_turns') : tr('emblem_duration_permanent')}
                      </span>
                    </label>
                  </>
                )}
              </div>}
              {/* Un déclencheur RÉPÉTITIF empile un emblème de plus à chaque
                  occurrence — et un emblème composé à N piles se résout N fois.
                  C'est jouable, mais il faut l'avoir voulu. */}
              {cap.effectKind === "emblem"
                && (cap.trigger === "on_attack" || cap.trigger === "on_end_of_turn" || cap.trigger === "on_start_of_turn") && (
                <>
                  <span />
                  <span style={{ fontSize: 11, color: "#b9770e", fontStyle: "italic" }}>
                    {tr('emblem_repeat_warning')}
                  </span>
                </>
              )}

              <span style={labelStyle}>{tr('label_content')}</span>
              {/* Ordre ALPHABÉTIQUE du libellé affiché (dans la langue de l'écran),
                  la liste dépassant la trentaine de contenus. */}
              {sel(eff.content, COMPOSED_CONTENTS.map((o) => ({ v: o.v, l: libelleContenu(o) }))
                .sort((a, b) => a.l.localeCompare(b.l, locale, { sensitivity: "base" })), (v) => {
                const m = COMPOSED_CONTENTS.find((c) => c.v === v)!;
                const prevBrut = eff.target ?? { ...DEFAULT_TARGET, entity: "unit" as const };
                const prev = { ...prevBrut };
                // Le vivier commun appartient à l'Invocation depuis une zone.
                delete prev.zonesCumulees;
                if (!multiZonesPossible(v, prev)) delete prev.extraLocations;
                const scatterOk = scatterAllowed(v, prev.location);
                // Exhumation : cible pré-remplie cimetière allié « au choix » (sinon
                // composedSlotType ne produirait pas de picker). Champs éditables ensuite.
                const nextTarget = m.target === "none" ? undefined
                  : v === "exhumation" || v === "rappel"
                    ? { entity: "unit" as const, count: 1 as const, side: "ally" as const, location: "graveyard" as const, designation: "choice" as const }
                    : v === "domination"
                      ? {
                          ...prev, side: "enemy" as const, location: "board" as const,
                          entity: prev.entity === "damage_source" ? prev.entity : "unit" as const,
                          designation: prev.designation === "scatter" ? "random" as const : prev.designation,
                        }
                      : (prev.designation === "scatter" && !scatterOk ? { ...prev, designation: "random" as const } : prev);
                // Un type « Objet » ne survit pas à un contenu qui ne sait pas
                // agir sur un objet : il ciblerait des objets pour ne rien faire.
                const sansObjet = nextTarget && (nextTarget.entity === "item" || nextTarget.entity === "unit_or_item")
                  && !ITEM_TARGET_CONTENTS.has(v)
                  ? { ...nextTarget, entity: "unit" as const }
                  : nextTarget;
                // Idem pour la nature (Unité / Action) : seul le Rappel la lit.
                const cibleAjustee = sansObjet?.cardKind && !ACTION_TARGET_CONTENTS.has(v)
                  ? { ...sansObjet, cardKind: undefined }
                  : sansObjet;
                patchEffect(idx, {
                  content: v, target: cibleAjustee,
                  grantAbilityId: v === "grant_keyword" ? (eff.grantAbilityId ?? GRANTABLE[0]?.id) : undefined,
                  grantTrigger: v === "grant_keyword"
                    ? (eff.grantTrigger ?? (eff.grantAbilityId === GRANT_COMPOSED_ID ? undefined : defaultGrantTrigger(eff.grantAbilityId ?? GRANTABLE[0]?.id ?? "", eff.target?.location)))
                    : undefined,
                  grantCapability: v === "grant_keyword" ? eff.grantCapability : undefined,
                  // Le filtre de pool ne survit pas à un changement vers un
                  // contenu qui n'en a pas (sinon champ fantôme en base).
                  // Le type de carte, lui, ne survit qu'entre contenus qui le
                  // proposent : « Objets » passé à une Invocation viderait son
                  // pool en silence, sans case à l'écran pour s'en apercevoir.
                  pool: POOL_CONTENTS.has(v) ? poolSansTypeHorsPerimetre(eff.pool, v)
                    : undefined,
                  // Le joueur visé n'a de sens que pour la défausse.
                  discardVictim: v === "discard" ? eff.discardVictim : undefined,
                  // Le token ne survit qu'entre contenus qui en portent un.
                  tokenId: v === "summon_token" || (v === "grant_keyword" && TOKEN_GRANT_IDS.has(eff.grantAbilityId ?? "")) ? eff.tokenId : undefined,
                  // Idem pour la carte désignée d'une Invocation.
                  cardId: v === "invocation" || v === "tuteur" || v === "transformation" ? eff.cardId : undefined,
                  cardIds: v === "invocation" || v === "tuteur" || v === "transformation" ? eff.cardIds : undefined,
                });
              })}

              {eff.content === "invocation" && (() => {
                // SOURCE : la collection (tirage, ou cartes désignées), ou de
                // vraies cartes du joueur — sa main, son deck, ou les deux en
                // un seul vivier. Hors collection, la forme se règle par une
                // CIBLE (nombre, désignation, filtres) : ni X, ni pool, ni
                // occurrences.
                const zone = invocationDeZone(eff);
                const zones = zone ? zonesDeCible(zone) : [];
                const source = !zone ? "collection" : zones.length > 1 ? "hand_deck" : zone.location === "deck" ? "deck" : "hand";
                const choisir = (v: string) => {
                  if (v === "collection") { patchEffect(idx, { target: undefined }); return; }
                  const { extraLocations: _z, zonesCumulees: _c, ...garde } = zone
                    ?? { entity: "unit" as const, side: "ally" as const, location: "hand" as const, count: 1 as const, designation: "random" as const };
                  patchEffect(idx, {
                    target: {
                      ...garde, entity: "unit", side: "ally",
                      location: v === "deck" ? "deck" : "hand",
                      ...(v === "hand_deck" ? { extraLocations: ["deck"], zonesCumulees: true } : {}),
                    },
                    cardId: undefined, cardIds: undefined, pool: undefined, magnitude: undefined, occurrences: undefined,
                  });
                };
                return (
                  <>
                    <span style={labelStyle}>{tr('label_invocation_source')}</span>
                    {sel(source, [
                      { v: "collection", l: tr('invocation_source_collection') },
                      { v: "hand", l: tr('invocation_source_hand') },
                      { v: "deck", l: tr('invocation_source_deck') },
                      { v: "hand_deck", l: tr('invocation_source_hand_deck') },
                    ], choisir)}
                    {zone && (
                      <>
                        <span style={labelStyle}>{tr('label_count')}</span>
                        <span style={{ display: "inline-flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                          {/* « Toutes » ne désigne rien : toutes les unités éligibles
                              arrivent, d'où la désignation ramenée à l'automatique. */}
                          {sel(countMode, [{ v: "1", l: "1" }, { v: "N", l: "N" }, { v: "all", l: tr('count_all') }],
                            (v) => patchTarget(idx, v === "all"
                              ? { count: "all", designation: "automatic" }
                              : { count: v === "1" ? 1 : 2 }))}
                          {countMode === "N" && numInput(typeof zone.count === "number" ? zone.count : 2, (n) => patchTarget(idx, { count: Math.max(1, n) }), 1, 8)}
                        </span>
                        {zone.count !== "all" && (
                          <>
                            <span style={labelStyle}>{tr('label_designation')}</span>
                            {sel(zone.designation === "choice" || zone.designation === "automatic" ? zone.designation : "random",
                              [{ v: "random", l: tr('designation_random') }, { v: "choice", l: tr('designation_choice') }, { v: "automatic", l: tr('designation_automatic') }],
                              (v) => patchTarget(idx, { designation: v as TargetSpec["designation"] }))}
                          </>
                        )}
                        <span style={labelStyle}>{tr('label_membership')}</span>
                        <RaceFactionPicker
                          race={zone.membership?.race?.[0] ?? ""}
                          faction={zone.membership?.faction?.[0] ?? ""}
                          onChange={(r, c) => patchTarget(idx, { membership: (r || c) ? { ...(r ? { race: [r] } : {}), ...(c ? { faction: [c] } : {}) } : undefined })}
                        />
                        <span style={labelStyle}>{tr('label_target_keyword')}</span>
                        {sel(zone.keywordId ?? "",
                          [{ v: "", l: tr('max_cost_any') }, ...TARGET_KEYWORDS.map((k) => ({ v: k.id, l: k.label }))],
                          (v) => patchTarget(idx, { keywordId: v || undefined }))}
                        <span style={labelStyle}>{tr('label_max_cost')}</span>
                        {sel(zone.maxCost != null ? String(zone.maxCost) : "",
                          [{ v: "", l: tr('max_cost_any') }, ...MAX_COST_OPTIONS.map((n) => ({ v: String(n), l: `≤ ${n}` }))],
                          (v) => patchTarget(idx, { maxCost: v === "" ? undefined : Number(v) }))}
                        <span />
                        <div style={{ fontSize: 9, color: "#8a6d3b", fontStyle: "italic" }}>{tr('invocation_zone_hint')}</div>
                      </>
                    )}
                  </>
                );
              })()}
              {eff.content === "invocation" && !invocationDeZone(eff) && (
                <>
                  <span style={labelStyle}>{tr('label_designated_card')}</span>
                  <div>
                    {/* Liste ORDONNÉE, doublons permis : plusieurs créatures désignées
                        = Invocations multiples désignées. Vide ⇒ tirage aléatoire. */}
                    <LinkedCardsPicker
                      title={`📣 ${tr('label_designated_card')}`} required={false}
                      // Type « Objets » : on désigne un objet, posé sur la table.
                      types={eff.pool?.cardType === "item" ? ["item"] : ["creature"]}
                      value={designatedCardIds(eff)}
                      onChange={(v) => patchEffect(idx, { cardIds: v, cardId: undefined })}
                    />
                    <div style={{ fontSize: 9, color: "#8a6d3b", fontStyle: "italic", marginTop: 4 }}>{tr('designated_card_hint')}</div>
                  </div>
                </>
              )}
              {eff.content === "tuteur" && (
                <>
                  <span style={labelStyle}>{tr('label_designated_card')}</span>
                  <div>
                    {/* Liste ORDONNÉE, doublons permis (comme les Compagnons) :
                        deux fois la même carte = deux exemplaires en main. */}
                    <LinkedCardsPicker
                      title={`🎓 ${tr('label_designated_card')}`} required
                      value={tuteurCardIds(eff)}
                      onChange={(v) => patchEffect(idx, { cardIds: v, cardId: undefined })}
                    />
                    <div style={{ fontSize: 9, color: "#8a6d3b", fontStyle: "italic", marginTop: 4 }}>{tr('tuteur_card_hint')}</div>
                  </div>
                </>
              )}
              {eff.content === "transformation" && (
                <>
                  <span style={labelStyle}>{tr('label_designated_card')}</span>
                  <div>
                    {/* Une ou plusieurs créatures : avec plusieurs, chaque unité
                        visée tire la sienne au sort. */}
                    <LinkedCardsPicker
                      title={`🦋 ${tr('label_designated_card')}`} required
                      types={["creature"]}
                      value={tuteurCardIds(eff)}
                      onChange={(v) => patchEffect(idx, { cardIds: v, cardId: undefined })}
                    />
                    <div style={{ fontSize: 9, color: "#8a6d3b", fontStyle: "italic", marginTop: 4 }}>{tr('transformation_card_hint')}</div>
                  </div>
                </>
              )}
              {/* Invocation DÉSIGNÉE et Tuteur : ni amplitude ni filtre de pool —
                  la carte est nommée, il n'y a rien à tirer. Divination non
                  plus : toujours 3 cartes, une gardée. */}
              {!(eff.content === "invocation" && (designatedCardIds(eff).length > 0 || !!invocationDeZone(eff))) && eff.content !== "rappel" && eff.content !== "tuteur" && eff.content !== "transformation" && eff.content !== "domination" && eff.content !== "divination"
                // Neutraliser portée par une créature : tant qu'elle est en jeu, pas de X.
                && !(eff.content === "neutralise" && isUnit && !pourObjet && neutraliseTantQuEnJeu(cap)) && (<>
              <span style={labelStyle}>{tr('label_magnitude')}</span>
              <span style={{ display: "inline-flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <label style={{ fontSize: 9, color: "#666" }}>X {CONTENUS_COUT_X.has(eff.content)
                  ? numInputCout(eff.magnitude?.x, (n) => patchEffect(idx, { magnitude: { ...eff.magnitude, x: n, ...(n == null ? { randomX: undefined, minX: undefined } : {}) } }))
                  : numInput(eff.magnitude?.x ?? 0, (n) => patchEffect(idx, { magnitude: { ...eff.magnitude, x: n } }))}</label>
                {/* « ? » — la valeur saisie devient un PLAFOND et le nombre est
                    tiré entre 1 et lui, une seule fois, à la résolution. */}
                {/* Forge : X est toujours un PLAFOND ; pas de « ? », seulement la
                    borne basse A (coût minimum de l'objet forgé). */}
                {eff.content === "forge"
                  ? <PlancherAleatoireInput value={eff.magnitude?.minX} plafond={eff.magnitude?.x || 20}
                      title={tr('forge_min_hint')}
                      onChange={(v) => patchEffect(idx, { magnitude: { ...eff.magnitude, minX: v } })} />
                  : aleaX(idx, eff)}
                {showY && <label style={{ fontSize: 9, color: "#666" }}>Y {eff.content === "dechainement"
                  ? numInputCout(eff.magnitude?.y, (n) => patchEffect(idx, { magnitude: { ...eff.magnitude, y: n, ...(n == null ? { randomY: undefined } : {}) } }))
                  : numInput(eff.magnitude?.y ?? 0, (n) => patchEffect(idx, { magnitude: { ...eff.magnitude, y: n } }))}</label>}
                {showY && aleaY(idx, eff)}
              </span>
              </>)}

              {/* OCCURRENCES — combien de fois le contenu se rejoue. Proposé
                  exactement sur les contenus que le moteur sait répéter
                  (OCCURRENCE_CONTENTS, importée plutôt que recopiée). 1 = une
                  passe, soit le comportement d'avant. */}
              {OCCURRENCE_CONTENTS.has(eff.content) && !invocationDeZone(eff) && (
                <>
                  <span style={labelStyle}>{tr('label_occurrences')}</span>
                  <span style={{ display: "inline-flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    {numInput(eff.occurrences ?? 1, (n) => patchEffect(idx, { occurrences: n > 1 ? n : undefined }), 1, MAX_OCCURRENCES)}
                    <span style={{ fontSize: 9, color: "#8a6d3b", fontStyle: "italic" }}>{tr('occurrences_hint')}</span>
                  </span>
                </>
              )}

              {eff.content === "grant_keyword" && (() => {
                const grantId = eff.grantAbilityId ?? GRANTABLE[0]?.id ?? "";
                const donCompose = grantId === GRANT_COMPOSED_ID;
                const optionsDon = [
                  ...(sansDonCompose ? [] : [{ v: GRANT_COMPOSED_ID, l: tr('grant_composed_option') }]),
                  ...GRANTABLE.map((g) => ({ v: g.id, l: g.label })),
                ];
                // Elle se confère la capacité en quittant le plateau : sa prochaine
                // entrée en jeu est à venir.
                const donAvantRetour = eff.target?.entity === "self"
                  && (cap.trigger === "on_death" || cap.trigger === "on_return") ? true : undefined;
                const optionsDecl = grantTriggersFor(grantId, zoneDuDon(eff.target), donAvantRetour);
                return (
                  <>
                    <span style={labelStyle}>{tr('label_granted_ability')}</span>
                    {sel(grantId, optionsDon, (v) => patchEffect(idx, {
                      grantAbilityId: v,
                      // Effet composé conféré : amorcé sur un effet complet et
                      // valide, que l'auteur règle ensuite ; effacé sinon.
                      grantCapability: v === GRANT_COMPOSED_ID
                        ? (eff.grantCapability ?? {
                            uid: "don", trigger: "on_end_of_turn", effectKind: "immediate", abilityId: GRANT_COMPOSED_ID,
                            composed: { content: "deal_damage", magnitude: { x: 1 }, target: { entity: "unit", count: 1, side: "enemy", location: "board", designation: "random" } },
                          })
                        : undefined,
                      // Le token ne suit que les Convocations.
                      tokenId: TOKEN_GRANT_IDS.has(v) ? eff.tokenId : undefined,
                      // Capacité à couple X/Y : amorcer Y à 1 (repli du moteur)
                      // plutôt que 0, sinon la Gloire conférée n'accorde aucun PV.
                      magnitude: XY_ABILITY_IDS.has(v) && eff.magnitude?.y == null
                        ? { ...eff.magnitude, y: 1 }
                        : eff.magnitude,
                      // Le déclencheur suit la capacité : garder celui de la
                      // précédente le rendrait incohérent en silence (une Armure
                      // « à la mort », un râle « à l'attaque »).
                      grantTrigger: v === GRANT_COMPOSED_ID ? undefined
                        : grantTriggersFor(v, zoneDuDon(eff.target), donAvantRetour).includes(eff.grantTrigger as CapabilityTrigger)
                        ? eff.grantTrigger
                        : defaultGrantTrigger(v, zoneDuDon(eff.target)),
                      grantDelay: v === GRANT_COMPOSED_ID ? undefined : eff.grantDelay,
                    }))}
                    {/* EFFET COMPOSÉ CONFÉRÉ : l'éditeur lui-même, imbriqué — même
                        déclencheurs, contenus et cibles que pour une unité. Sur le
                        plateau la receveuse est déjà entrée en jeu : « à l'entrée »
                        y serait muet, comme sur un token. */}
                    {donCompose && eff.grantCapability && (
                      <div style={{ gridColumn: "1 / -1", marginLeft: 12, paddingLeft: 12, borderLeft: "3px solid #c9a84c" }}>
                        <div style={{ ...labelStyle, marginBottom: 6 }}>{tr('grant_composed_title')}</div>
                        <ComposedEffectsEditor
                          value={[eff.grantCapability]}
                          onChange={(caps) => { if (caps[0]) patchEffect(idx, { grantCapability: caps[0] }); }}
                          isUnit singleEffect sansDonCompose
                          pourToken={zoneDuDon(eff.target) === "board" || zoneDuDon(eff.target) == null}
                          tokenTemplates={tokenTemplates}
                        />
                      </div>
                    )}
                    {/* Convocation conférée : le token qu'elle créera chez sa
                        nouvelle porteuse — sans lui, elle ne crée rien. */}
                    {TOKEN_GRANT_IDS.has(grantId) && (
                      <>
                        <span style={labelStyle}>{tr('label_token')}</span>
                        <TokenCascadePicker value={eff.tokenId ?? null} onChange={(id) => patchEffect(idx, { tokenId: id })} tokens={tokenTemplates} compact />
                      </>
                    )}
                    {!donCompose && optionsDecl.length > 1 && (
                      <>
                        <span style={labelStyle}>{tr('label_grant_trigger')}</span>
                        {sel(
                          eff.grantTrigger ?? optionsDecl[0],
                          // Libellés pris dans la liste des UNITÉS : sur un sort, `triggers` ne
                          // contient que ses deux moments à lui, et le déclencheur du don
                          // — un événement de créature — s'affichait par son id brut.
                          optionsDecl.map((t) => ({ v: t, l: triggersUnite.find((x) => x.v === t)?.l ?? t })),
                          // Retard X : 1 tour par défaut en y passant, effacé sinon.
                          (v) => patchEffect(idx, { grantTrigger: v as CapabilityTrigger, grantDelay: v === "on_delay" ? (eff.grantDelay ?? 1) : undefined }),
                        )}
                      </>
                    )}
                    {/* PASSERELLE vers l'effet composé conféré : c'est ici, sous le
                        déclencheur du don, que l'auteur cherche « ce que visera
                        l'effet ». La capacité du registre n'a pas de cibles
                        réglables ; on la convertit en effet composé de même
                        contenu (quand il existe), déclencheur et X conservés. */}
                    {!donCompose && !sansDonCompose && optionsDecl.length > 1 && (
                      <>
                        <span style={labelStyle}>{tr('label_grant_targets')}</span>
                        <span>
                          <button
                            type="button"
                            onClick={() => {
                              const contenu: ComposedEffectContent = COMPOSED_CONTENTS.find((c) => c.v === grantId)?.v ?? "deal_damage";
                              const x = eff.magnitude?.x;
                              patchEffect(idx, {
                                grantAbilityId: GRANT_COMPOSED_ID,
                                grantTrigger: undefined, grantDelay: undefined, tokenId: undefined,
                                grantCapability: {
                                  uid: "don", effectKind: "immediate", abilityId: GRANT_COMPOSED_ID,
                                  trigger: (eff.grantTrigger ?? optionsDecl[0]) as CapabilityTrigger,
                                  ...(eff.grantTrigger === "on_delay" ? { delay: eff.grantDelay ?? 1 } : {}),
                                  composed: {
                                    content: contenu,
                                    magnitude: { x: x != null && x > 0 ? x : 1 },
                                    target: { entity: "unit", count: 1, side: "enemy", location: "board", designation: "random" },
                                  },
                                },
                              });
                            }}
                            style={{ padding: "6px 12px", borderRadius: 6, border: "1px solid #c9a84c", background: "#fffbea", color: "#7a5c12", cursor: "pointer", fontSize: 12, fontWeight: 700 }}
                          >
                            🎯 {tr('grant_targets_button')}
                          </button>
                        </span>
                      </>
                    )}
                    {grantId === "positionnement" && (
                      <>
                        <span style={labelStyle}>Position</span>
                        <span>
                          <PositionButtons
                            value={positionValide(eff.grantPosition)}
                            onChange={(v) => patchEffect(idx, { grantPosition: v })}
                          />
                        </span>
                      </>
                    )}
                    {eff.grantTrigger === "on_delay" && (
                      <>
                        <span style={labelStyle}>{tr('label_retard')}</span>
                        <span>
                          <RetardSelect
                            value={eff.grantDelay ?? 1}
                            title={tr('retard_turns_title')}
                            onChange={(n) => patchEffect(idx, { grantDelay: n ?? 1 })}
                          />
                        </span>
                      </>
                    )}
                  </>
                );
              })()}
              {/* Piocher : toutes cartes (défaut) ou seulement les objets du deck. */}
              {eff.content === "summon_token" && (
                <>
                  <span style={labelStyle}>{tr('label_token')}</span>
                  <TokenCascadePicker value={eff.tokenId ?? null} onChange={(id) => patchEffect(idx, { tokenId: id })} tokens={tokenTemplates} compact />
                </>
              )}
              {POOL_CONTENTS.has(eff.content) && !(eff.content === "invocation" && (designatedCardIds(eff).length > 0 || !!invocationDeZone(eff))) && (
                <>
                  <span style={labelStyle}>{tr('label_pool_membership')}</span>
                  <RaceFactionPicker
                    race={eff.pool?.race ?? ""}
                    faction={eff.pool?.faction ?? ""}
                    onChange={(r, c) => patchPool(idx, { race: r || undefined, faction: c || undefined })}
                  />

                  <span style={labelStyle}>{tr('label_pool_alliance')}</span>
                  {sel(eff.pool?.alliance ?? "", [{ v: "", l: tr('pool_any') }, ...ALLIANCE_OPTIONS.map((f) => ({ v: f, l: getAllianceDisplayName(f) }))],
                    (v) => patchPool(idx, { alliance: v || undefined }))}

                  {CARD_TYPE_POOL_CONTENTS.has(eff.content) && (
                    <>
                      <span style={labelStyle}>{tr('label_pool_card_type')}</span>
                      {sel(eff.pool?.cardType ?? "", TYPE_UNITE_OU_OBJET.has(eff.content)
                        // Appel : pas d'« Indifférent » — sans filtre, il appelle
                        // une UNITÉ, et c'est ce que la case doit dire.
                        ? [{ v: "", l: tr('pool_type_creature') }, { v: "item", l: tr('pool_type_item') }]
                        : [
                          { v: "", l: tr('pool_any') },
                          { v: "creature", l: tr('pool_type_creature') },
                          { v: "spell", l: tr('pool_type_spell') },
                          { v: "item", l: tr('pool_type_item') },
                        ], (v) => patchPool(idx, { cardType: (v || undefined) as CardType | undefined }))}
                    </>
                  )}

                  {eff.content === "discard" && (
                    <>
                      <span style={labelStyle}>{tr('label_discard_victim')}</span>
                      {sel<DiscardVictim>(eff.discardVictim ?? "opponent", [
                        { v: "opponent", l: tr('discard_victim_opponent') },
                        { v: "self", l: tr('discard_victim_self') },
                        { v: "active", l: tr('discard_victim_active') },
                        { v: "both", l: tr('discard_victim_both') },
                      ], (v) => patchEffect(idx, { discardVictim: v === "opponent" ? undefined : v }))}
                      <span style={labelStyle}>{tr('label_pool_min_cost')}</span>
                      {numInput(eff.pool?.minCost ?? 0, (n) => patchPool(idx, { minCost: n || undefined }))}
                    </>
                  )}

                  <span style={labelStyle}>{tr('label_pool_keyword')}</span>
                  {sel(eff.pool?.keywordId ?? "", [{ v: "", l: tr('pool_any') }, ...POOL_KEYWORDS.map((k) => ({ v: k.id, l: k.label }))],
                    (v) => patchPool(idx, { keywordId: v || undefined }))}

                  <span style={labelStyle} />
                  <span style={{ fontSize: 9, color: "#8a6d3b", fontStyle: "italic" }}>
                    {tr(eff.content === "invocation" ? 'pool_hint_invocation' : eff.content === "draw_cards" ? 'pool_hint_draw' : eff.content === "discard" ? 'pool_hint_discard' : 'pool_hint')}
                  </span>
                </>
              )}
            </div>

            {meta.target !== "none" && (
              <div style={{ marginTop: 8, borderTop: "1px dashed #eadfc4", paddingTop: 8 }}>
                <div style={{ ...labelStyle, marginBottom: 6 }}>{tr('label_targets')}</div>
                <div style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "6px 12px", alignItems: "center" }}>
                  <span style={labelStyle}>{tr('label_type')}</span>
                  {/* TYPES CUMULABLES : cocher Unité + Action + Objet… Le
                      couple (entité, nature) stocké en base est déduit des cases
                      (cf. typesCoches / cibleDesTypes) — aucun champ nouveau. */}
                  {(() => {
                    const offerts: TypeCible[] = [
                      "unit",
                      ...(ACTION_TARGET_CONTENTS.has(eff.content) ? ["spell" as const] : []),
                      ...(ITEM_TARGET_CONTENTS.has(eff.content) ? ["item" as const] : []),
                      ...(meta.target === "unit_or_hero" ? ["hero" as const] : []),
                      ...(eff.content === "domination" ? [] : ["self" as const]),
                      // Propre au déclencheur Blessure : ce qui vient de blesser la porteuse.
                      ...(cap.trigger === "on_wound" ? ["damage_source" as const] : []),
                    ];
                    const coches = typesCoches(t, ACTION_TARGET_CONTENTS.has(eff.content));
                    const libelle: Record<TypeCible, string> = {
                      unit: tr('entity_unit'), spell: tr('entity_spell'), item: tr('entity_item'),
                      hero: tr('entity_hero'), self: tr('entity_self'), damage_source: tr('entity_damage_source'),
                    };
                    return (
                      <span style={{ display: "inline-flex", gap: "4px 12px", alignItems: "center", flexWrap: "wrap" }}>
                        {offerts.map((ty) => (
                          <label key={ty} style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 11, cursor: "pointer" }}>
                            <input type="checkbox" checked={coches.has(ty)}
                              onChange={() => {
                                const suivant = basculerType(coches, ty);
                                if (!suivant) return; // au moins un type reste coché
                                patchTarget(idx, cibleDesTypes(suivant, ACTION_TARGET_CONTENTS.has(eff.content)));
                              }} />
                            {libelle[ty]}
                          </label>
                        ))}
                      </span>
                    );
                  })()}

                  {/* "self" = la source : ni bord, ni nombre, ni choix. */}
                  {t.entity !== "self" && t.entity !== "damage_source" && (<>
                  {eff.content !== "domination" && (<>
                  <span style={labelStyle}>{tr('label_side')}</span>
                  {sel(t.side, [{ v: "ally", l: tr('side_ally') }, { v: "enemy", l: tr('side_enemy') }, { v: "any", l: tr('side_any') }], (v) => patchTarget(idx, { side: v as TargetSpec["side"] }))}
                  </>)}

                  {(t.entity === "unit" || t.entity === "both" || t.entity === "item" || t.entity === "unit_or_item") && (
                    <>
                      {/* En répartition « point par point » (dégâts / soin), c'est
                          X qui porte le nombre de passes : NOMBRE n'a plus de rôle
                          et laisse place au rappel. Pour tout autre contenu réparti,
                          X reste l'amplitude et NOMBRE devient le nombre de tirages
                          — d'où un sélecteur bien visible, doublé de son propre
                          rappel (« au plus N cibles distinctes »). */}
                      {t.designation === "scatter" && scatterIsPointwise(eff.content) ? (
                        <>
                          <span style={labelStyle}>{tr('label_count')}</span>
                          <span style={{ fontSize: 9, color: "#8a6d3b", fontStyle: "italic" }}>
                            {tr('scatter_points_hint', { x: eff.magnitude?.x ?? 0 })}
                          </span>
                        </>
                      ) : (
                        <>
                          <span style={labelStyle}>{tr('label_count')}</span>
                          <span style={{ display: "inline-flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                            {sel(countMode, [{ v: "1", l: "1" }, { v: "N", l: "N" }, ...(t.designation === "scatter" ? [] : [{ v: "all", l: tr('count_all') }])], (v) => patchTarget(idx, { count: v === "all" ? "all" : v === "1" ? 1 : 2 }))}
                            {countMode === "N" && numInput(typeof t.count === "number" ? t.count : 2, (n) => patchTarget(idx, { count: Math.max(1, n) }), 1, 8)}
                            {t.designation === "scatter" && (
                              <span style={{ fontSize: 9, color: "#8a6d3b", fontStyle: "italic" }}>
                                {tr('scatter_passes_hint', { n: typeof t.count === "number" ? t.count : 1 })}
                              </span>
                            )}
                          </span>
                        </>
                      )}

                      {eff.content !== "domination" && (<>
                      <span style={labelStyle}>{tr('label_location')}</span>
                      {(() => {
                        const opts = ZONES_CIBLE.map((z) => ({ v: z, l: tr(`location_${z}`) }));
                        // Quitter le plateau invalide la répartition (elle ne tire
                        // que des unités vivantes en jeu) : on la ramène au tirage
                        // simple plutôt que de laisser une désignation morte en base.
                        // Revenir au plateau invalide de même un don « à l'entrée
                        // en jeu » : il ne partirait jamais, sans rien signaler.
                        const changerZones = (zones: TargetSpec["location"][]) => {
                          const [location, ...autres] = zones;
                          const { extraLocations: _anciennes, ...base } = t;
                          const suivante: TargetSpec = { ...base, location, ...(autres.length > 0 ? { extraLocations: autres } : {}) };
                          const zoneDon = zoneDuDon(suivante) ?? location;
                          const grantId = eff.content === "grant_keyword" ? eff.grantAbilityId : undefined;
                          const grantTrigger = grantId
                            && !grantTriggersFor(grantId, zoneDon).includes(eff.grantTrigger as CapabilityTrigger)
                            ? defaultGrantTrigger(grantId, zoneDon)
                            : eff.grantTrigger;
                          const sansRepartition = t.designation === "scatter" && (autres.length > 0 || !scatterAllowed(eff.content, location));
                          onChange(value.map((c, i) => i !== idx ? c : {
                            ...c,
                            composed: {
                              ...eff,
                              grantTrigger,
                              target: { ...suivante, ...(sansRepartition ? { designation: "random" as const } : {}) },
                            },
                          }));
                        };
                        if (!multiZonesPossible(eff.content, t)) {
                          return sel(t.location, opts, (v) => changerZones([v]));
                        }
                        const cochees = zonesDeCible(t);
                        return (
                          <span style={{ display: "inline-flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
                            {opts.map((o) => (
                              <label key={o.v} style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 11, fontFamily: "'Cinzel',serif" }}>
                                <input type="checkbox" checked={cochees.includes(o.v)}
                                  // La dernière zone cochée reste : une cible sans zone n'existe pas.
                                  disabled={cochees.length === 1 && cochees[0] === o.v}
                                  onChange={(e) => changerZones(ZONES_CIBLE.filter((z) => z === o.v ? e.target.checked : cochees.includes(z)))} />
                                {o.l}
                              </label>
                            ))}
                          </span>
                        );
                      })()}
                      </>)}

                      <span style={labelStyle}>{tr('label_membership')}</span>
                      <RaceFactionPicker
                        race={t.membership?.race?.[0] ?? ""}
                        faction={t.membership?.faction?.[0] ?? ""}
                        onChange={(r, c) => patchTarget(idx, { membership: (r || c) ? { ...(r ? { race: [r] } : {}), ...(c ? { faction: [c] } : {}) } : undefined })}
                      />

                      {/* Mot-clé porté, cumulatif avec l'appartenance et le coût. */}
                      <span style={labelStyle}>{tr('label_target_keyword')}</span>
                      {sel(
                        t.keywordId ?? "",
                        [{ v: "", l: tr('max_cost_any') }, ...TARGET_KEYWORDS.map((k) => ({ v: k.id, l: k.label }))],
                        (v) => patchTarget(idx, { keywordId: v || undefined }),
                      )}

                      {/* Plafond de coût, cumulatif avec l'appartenance. L'option
                          vide vaut « aucun plafond » et se distingue de 0, qui est
                          un filtre réel (les seules cartes à coût nul). */}
                      <span style={labelStyle}>{tr('label_max_cost')}</span>
                      {sel(
                        t.maxCost != null ? String(t.maxCost) : "",
                        [{ v: "", l: tr('max_cost_any') }, ...MAX_COST_OPTIONS.map((n) => ({ v: String(n), l: `≤ ${n}` }))],
                        (v) => patchTarget(idx, { maxCost: v === "" ? undefined : Number(v) }),
                      )}

                      <span style={labelStyle}>{tr('label_designation')}</span>
                      {sel(
                        t.designation,
                        [
                          { v: "choice", l: tr('designation_choice') },
                          { v: "random", l: tr('designation_random') },
                          // Répartition au hasard : toute cible vivante du plateau.
                          ...(scatterAllowed(eff.content, t.location) && zonesDeCible(t).length === 1
                            ? [{ v: "scatter" as const, l: tr('designation_scatter') }]
                            : []),
                          { v: "automatic", l: tr('designation_automatic') },
                        ],
                        (v) => {
                          const designation = v as TargetSpec["designation"];
                          // La répartition tire AVEC REMISE : il lui faut un nombre
                          // de passes fini. « Toutes » n'en est pas un — on retombe
                          // sur 2, la première valeur où la fourchette a du sens.
                          patchTarget(idx, designation === "scatter" && t.count === "all"
                            ? { designation, count: 2 }
                            : { designation });
                        },
                      )}
                    </>
                  )}
                  </>)}
                </div>
              </div>
            )}
          </div>
        );
      })}
      {/* Ajout : une seule porte d'entrée pour toute la carte. Le catalogue
          mélange effets paramétrables (preset composé) et mécaniques curées ;
          l'auteur choisit un EFFET, pas une technologie de stockage. */}
      {unified ? (
        <div style={{ marginTop: 6, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", order: POWER_ORDER_LAST }}>
          <span style={{ fontSize: 11, color: "#666" }}>{tr('add_effect')}</span>
          <SpellEffectPicker
            placeholder={tr('spell_effect_dash')}
            border={cardBorder}
            onPick={addFromCatalog}
            groups={[
              { label: tr('group_composed'), entries: SPELL_CATALOG.filter((e) => e.kind === "composed") },
              { label: tr('group_curated'), entries: SPELL_CATALOG.filter((e) => e.kind === "curated" && !curatedRows.some((k) => k.id === e.id)) },
            ]}
          />
        </div>
      ) : !singleEffect && (
        <button onClick={addComposed} style={{ order: POWER_ORDER_LAST, marginTop: 4, padding: "5px 12px", borderRadius: 6, border: "1px dashed #b8a36a", background: "#fffdf6", color: "#8a6d3b", fontSize: 11, fontFamily: "'Cinzel',serif", cursor: "pointer" }}>{tr('add_composed_effect')}</button>
      )}
      {isUnit && !singleEffect && !unified && (
        <button onClick={addDon} title="Ajoute un don à une unité alliée désignée : choisissez ensuite la capacité, ses valeurs, le déclencheur, ou « toutes les alliées »."
          style={{ order: POWER_ORDER_LAST, marginTop: 4, marginLeft: 6, padding: "5px 12px", borderRadius: 6, border: "1px dashed #6a9bb8", background: "#f6fbff", color: "#3b6d8a", fontSize: 11, fontFamily: "'Cinzel',serif", cursor: "pointer" }}>
          + Conférer une capacité à une alliée
        </button>
      )}
    </div>
  );
}

/** Capacités de créature dont le bénéficiaire est réglable (ids moteur). */
export const BONUS_BENEFICIAIRE_FORGE: ReadonlySet<string> = BENEFICIAIRE_REGLABLE;

/** Bénéficiaire d'une capacité de créature réglable (Renforcement, Discipline,
 *  Silence, Guérison) : une autre unité désignée (défaut, comme la forme sort),
 *  elle-même (« S »), ou l'une des portées « toutes » (« A ») ouvertes à la
 *  capacité. Réglages exclusifs, stockés comme `recipient: "self"` /
 *  `targetScope`. */
export type RenforcementBeneficiaire = "self" | "target" | TargetScope;
export function RecipientButtons({ value, onChange, tr, options = ["all_allies"], sansCible = false }: {
  value: RenforcementBeneficiaire;
  onChange: (v: RenforcementBeneficiaire) => void;
  tr: (key: string) => string;
  /** Portées « toutes » proposées (défaut : alliées, celle de Renforcement). */
  options?: TargetScope[];
  /** Auras conditionnelles : pas d'« autre unité désignée », seulement
   *  elle-même (défaut) ou les portées « toutes ». */
  sansCible?: boolean;
}) {
  const choix: RenforcementBeneficiaire[] = [...(sansCible ? [] : ["target" as const]), "self", ...options];
  return (
    <span style={{ display: "inline-flex", gap: 4, flexWrap: "wrap", maxWidth: "100%" }}>
      {choix.map((c) => {
        const actif = value === c;
        return (
          <button key={c} type="button" onClick={() => onChange(c)}
            title={c === "self" || c === "target" ? undefined : tr(`target_scope_hint_${c}`)}
            style={{
              fontSize: 10, padding: "2px 6px", borderRadius: 4, cursor: "pointer", whiteSpace: "nowrap",
              border: `1px solid ${actif ? "#8a6d3b" : "#ccc"}`,
              background: actif ? "#8a6d3b" : "#fff", color: actif ? "#fff" : "#555",
              fontWeight: actif ? 700 : 400,
            }}>
            {c === "self" ? <><b>S</b> {tr("target_scope_self")}</>
              : c === "target" ? tr("target_scope_target")
              : <><b>A</b> {tr(`target_scope_${c}`)}</>}
          </button>
        );
      })}
    </span>
  );
}

/** Sélecteur de PORTÉE d'une capacité ciblée : « Cible » (défaut) ou l'une des
 *  portées « toutes » ouvertes à cette capacité. Partagé par la ligne de
 *  mécanique d'action et le réglage des capacités de créature. */
export function ScopeButtons({ value, options, onChange, tr }: {
  value: TargetScope | undefined;
  options: TargetScope[];
  onChange: (v: TargetScope | undefined) => void;
  tr: (key: string) => string;
}) {
  const choix: (TargetScope | "target")[] = ["target", ...options];
  return (
    <span style={{ display: "inline-flex", gap: 4, flexWrap: "wrap", maxWidth: "100%" }}>
      {choix.map((c) => {
        const actif = (value ?? "target") === c;
        return (
          <button key={c} type="button" onClick={() => onChange(c === "target" ? undefined : c)}
            title={c === "target" ? undefined : tr(`target_scope_hint_${c}`)}
            style={{
              fontSize: 10, padding: "2px 6px", borderRadius: 4, cursor: "pointer", whiteSpace: "nowrap",
              border: `1px solid ${actif ? "#8a6d3b" : "#ccc"}`,
              background: actif ? "#8a6d3b" : "#fff", color: actif ? "#fff" : "#555",
              fontWeight: actif ? 700 : 400,
            }}>
            {c === "target" ? tr("target_scope_target") : <><b>A</b> {tr(`target_scope_${c}`)}</>}
          </button>
        );
      })}
    </span>
  );
}
