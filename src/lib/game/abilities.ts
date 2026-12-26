// Unified ability registry. Single source of truth for capabilities that can
// be carried by creatures, spells, or both. Two flat views — `KEYWORDS`
// (creature side, indexed by FR label) and `SPELL_KEYWORDS` (spell side,
// indexed by snake_case id) — are derived from this registry so the
// existing engine and UI imports keep working unchanged.
//
// Why a single registry: today a same concept (e.g. "Rappel", "Sélection X",
// "Exhumation X", "Relancer X", and the convocation/invocation pair) lived
// twice — once in `constants.ts:KEYWORDS` and once in
// `spell-keywords.ts:SPELL_KEYWORDS`. Diverging metadata, two icons, two
// descriptions to maintain. The registry below declares each concept once
// with explicit `applicable_to: ("creature" | "spell")[]`. The five
// duplicates collapse to a single entry that carries both substructures.
//
// Phase 1 scope: data layer + UI consolidation. Engine and DB schema are
// untouched — `card.keywords` still stores FR labels (TEXT[]) and
// `card.spell_keywords` still stores snake_case ids (JSONB).

import type {
  Card,
  CapabilityEffectKind,
  CapabilityTrigger,
  CardInstance,
  CardType,
  SpellKeywordId,
  SpellTargetType,
  TargetSpec,
} from "./types";
import { hasRace } from "./races";

export type KeywordZone = "Terrain" | "Cimetière" | "Main" | "Mixte" | "Deck" | "Race" | "Clan";

export type AbilityHost = "creature" | "spell";

export interface AbilityCreatureMeta {
  /** Override of `AbilityDef.id` for the snake_case used inside
   *  `card.keywords[]` (and therefore the icon lookup key on the creature
   *  side). Needed for polymorphic concepts whose creature- and spell-side
   *  legacy ids differ — e.g. invocation/convocation,
   *  invocation_multiple/convocations_multiples. Defaults to AbilityDef.id. */
  id?: string;
  /** Override of `AbilityDef.label` for the creature side; defaults to it. */
  label?: string;
  /** Override of `AbilityDef.desc` for the creature side; defaults to it. */
  desc?: string;
  cost: number;
  costPerX: number;
  se: number;
  minTier: number;
  scalable: boolean;
  zone: KeywordZone;
  /** true ⇒ proposable sur un token dans la forge, même si minTier > 1
   *  (le picker de tokens n'autorise sinon que les mots-clés minTier ≤ 1). */
}

export interface AbilitySpellMeta {
  /** Override of `AbilityDef.label` for the spell side; defaults to it. */
  label?: string;
  /** Override of `AbilityDef.desc` for the spell side; defaults to it. */
  desc?: string;
  /** `duration` : l'effet pose un emblème dont l'auteur règle la durée en tours
   *  (champ `duration` de l'instance ; vide = permanent). */
  params: ("amount" | "attack" | "health" | "duration")[];
  needsTarget: boolean;
  targetType?: SpellTargetType;
}

/** Métadonnées de la taxonomie « Déclencheur × Type d'effet » (refonte des
 *  capacités). Additif : ne touche pas aux vues KEYWORDS/SPELL_KEYWORDS. Pilote
 *  les listes déroulantes de la forge et la découverte des ids « automatiques »
 *  par le moteur. Dérivé automatiquement depuis les jeux d'ids ci-dessous
 *  (`attachTriggerMeta`), pas saisi à la main entrée par entrée. */
export interface AbilityTriggerMeta {
  /** Déclencheurs autorisés sur une UNITÉ (pour la forge). */
  creatureTriggers?: CapabilityTrigger[];
  /** Déclencheurs autorisés sur un SORT (toujours ["spell_resolution"]). */
  spellTriggers?: CapabilityTrigger[];
  /** Types d'effet autorisés (immediate, et grant si conférable). */
  effectKinds: CapabilityEffectKind[];
  /** true ⇒ passif / aura / réactif-combat câblé en dur dans le moteur
   *  (recalculateAuras / attack / startTurn / coût). Le moteur le découvre via
   *  `hasCapability(id)` quel que soit le déclencheur ; son `trigger` est donc
   *  purement cosmétique/taxonomique. */
  automatic?: boolean;
  /** true ⇒ effet intrinsèque « à la mort » (carnage, héritage…).
   *  Câblé dans processDeathTriggers via `hasKw` (any). */
  deathNature?: boolean;
  /** true ⇒ capacité « multi-mode curée » : peut être authorée en on_play /
   *  on_death / on_activation / on_return, et c'est le SEUL cas où le moteur
   *  route par déclencheur (`capsByTrigger`). Le `trigger` est donc
   *  load-bearing pour ces ids. */
  curatedMultiMode?: boolean;
  /** true ⇒ peut être CONFÉRÉE à une unité (effet « grant » ; comprise par
   *  applyGrantedKeyword). */
  grantable?: boolean;
}

export interface AbilityDef {
  /** snake_case stable identifier. */
  id: string;
  /** Default FR label. Per-host overrides allowed via creature.label / spell.label. */
  label: string;
  /** Default emoji or icon path. */
  symbol: string;
  /** Default FR description. Per-host overrides allowed via creature.desc / spell.desc. */
  desc: string;
  applicable_to: AbilityHost[];
  creature?: AbilityCreatureMeta;
  spell?: AbilitySpellMeta;
  /** Taxonomie déclencheur/effet (dérivée — cf. attachTriggerMeta en bas). */
  triggers?: AbilityTriggerMeta;
}

export const ABILITIES: Record<string, AbilityDef> = {
  // ─── Creature-only — Tier 0 ───────────────────────────────────────────────
  loyaute: {
    id: "loyaute", label: "Loyauté", symbol: "🤝",
    desc: "+1/+1 par allié {race_bare} en jeu.",
    applicable_to: ["creature"],
    creature: { cost: 2, costPerX: 0, se: 0.5, minTier: 0, scalable: false, zone: "Terrain" },
  },
  ancre: {
    id: "ancre", label: "Ancré", symbol: "⚓",
    desc: "Ne peut pas être déplacé ou exilé.",
    applicable_to: ["creature"],
    creature: { cost: 2, costPerX: 0, se: 0.5, minTier: 0, scalable: false, zone: "Terrain" },
  },
  resistance: {
    id: "resistance", label: "Résistance X", symbol: "🛡️",
    desc: "Réduit les dégâts reçus de X (minimum 1 dégât).",
    applicable_to: ["creature"],
    creature: { cost: 5, costPerX: 3, se: 1.0, minTier: 0, scalable: true, zone: "Terrain" },
  },
  taunt: {
    id: "taunt", label: "Provocation", symbol: "🎯",
    desc: "Les ennemis doivent attaquer cette unité en priorité.",
    applicable_to: ["creature"],
    creature: { cost: 5, costPerX: 0, se: 1.0, minTier: 0, scalable: false, zone: "Terrain" },
  },
  raid: {
    id: "raid", label: "Raid", symbol: "⚔️",
    desc: "Peut attaquer une créature ennemie dès son invocation (mais pas le héros).",
    applicable_to: ["creature"],
    creature: { cost: 3, costPerX: 0, se: 0.7, minTier: 0, scalable: false, zone: "Terrain" },
  },
  charge: {
    id: "charge", label: "Traque", symbol: "⚡",
    desc: "Peut attaquer et utiliser son pouvoir activable dès son invocation.",
    applicable_to: ["creature"],
    creature: { cost: 5, costPerX: 0, se: 1.0, minTier: 0, scalable: false, zone: "Terrain" },
  },
  premiere_frappe: {
    id: "premiere_frappe", label: "Première Frappe", symbol: "🗡️",
    desc: "Lorsque cette unité attaque, inflige ses dégâts en premier ; l'unité adverse ne riposte que si elle survit.",
    applicable_to: ["creature"],
    creature: { cost: 7, costPerX: 0, se: 1.5, minTier: 0, scalable: false, zone: "Terrain" },
  },
  gloire: {
    id: "gloire", label: "Gloire +X/+Y", symbol: "🏅",
    desc: "Chaque fois que cette unité survit à des dégâts de combat, elle gagne +X/+Y de façon permanente.",
    applicable_to: ["creature"],
    creature: { cost: 11, costPerX: 4, se: 2.5, minTier: 0, scalable: true, zone: "Terrain" },
  },
  divine_shield: {
    id: "divine_shield", label: "Bouclier", symbol: "🔰",
    desc: "Absorbe une première attaque sans dégâts.",
    applicable_to: ["creature"],
    creature: { cost: 7, costPerX: 0, se: 1.5, minTier: 0, scalable: false, zone: "Terrain" },
  },

  // ─── Creature-only — Tier 1 ───────────────────────────────────────────────
  vol: {
    id: "vol", label: "Vol", symbol: "🦅",
    desc: "Ignore les provocations adverses.",
    applicable_to: ["creature"],
    // `creature.id: "ranged"` : l'id RÉELLEMENT stocké sur les cartes (la forge
    // traduit « Vol » → ranged, cf. FORGE_TO_GAME_KEYWORD) et la clé de l'icône
    // importée. Sans cet alias, « Conférer une capacité » (GRANTABLE) émettait
    // `vol` : la créature recevait un mot-clé jumeau, affiché avec l'emoji de
    // repli au lieu de l'icône de Vol (Serment de la Plume et de la Feuille).
    creature: { id: "ranged", cost: 7, costPerX: 0, se: 1.5, minTier: 1, scalable: false, zone: "Terrain" },
  },
  touche_mortel: {
    id: "touche_mortel", label: "Touché mortel", symbol: "💀⚔️",
    desc: "Toute créature blessée par cette unité meurt, quels que soient ses PV.",
    applicable_to: ["creature", "spell"],
    creature: { cost: 14, costPerX: 0, se: 3.5, minTier: 3, scalable: false, zone: "Terrain" },
    // Forme sort : modificateur GLOBAL, comme Précision. Le sort « a » Touché
    // mortel — toute créature qu'il blesse meurt — il ne le confère pas. Pour
    // donner la capacité à une unité, passer par l'effet composé « Conférer ».
    spell: {
      desc: "Toute créature blessée par cette action meurt, quels que soient ses PV.",
      params: [], needsTarget: false,
    },
  },
  precision: {
    id: "precision", label: "Précision", symbol: "🏹",
    desc: "Ignore la Résistance, l'Armure, le Bouclier et le plafond d'Éthérée.",
    applicable_to: ["creature", "spell"],
    creature: { cost: 7, costPerX: 0, se: 1.5, minTier: 1, scalable: false, zone: "Terrain" },
    // Forme sort : modificateur GLOBAL, pas un don. Le sort « a » Précision —
    // tous les dégâts qu'il inflige aux créatures (Impact, Siphon, Déferlement,
    // Cataclysme, Tempête) ignorent Résistance, Armure et Bouclier, exactement
    // comme la Précision d'une créature perce les défenses de sa cible. Aucune
    // cible propre : c'est un mot-clé à combiner avec un mot-clé de dégâts
    // (ex. Tir de baliste = Impact + Précision). Conférer Précision à une unité
    // par un sort reste possible via l'effet composé « Conférer une capacité ».
    spell: {
      desc: "Les dégâts de cette action ignorent la Résistance, l'Armure et le Bouclier.",
      params: [], needsTarget: false,
    },
  },
  drain_de_vie: {
    id: "drain_de_vie", label: "Drain de vie", symbol: "🩸",
    desc: "Soigne votre héros des dégâts infligés.",
    applicable_to: ["creature"],
    creature: { cost: 9, costPerX: 0, se: 2.0, minTier: 1, scalable: false, zone: "Terrain" },
  },
  esquive: {
    id: "esquive", label: "Esquive", symbol: "💨",
    desc: "Évite automatiquement la première attaque reçue chaque tour.",
    applicable_to: ["creature"],
    creature: { cost: 13, costPerX: 0, se: 3.0, minTier: 1, scalable: false, zone: "Terrain" },
  },
  poison: {
    id: "poison", label: "Poison", symbol: "☠️",
    desc: "Les unités blessées perdent 1 PV par tour.",
    applicable_to: ["creature", "spell"],
    creature: { cost: 9, costPerX: 0, se: 2.0, minTier: 1, scalable: false, zone: "Terrain" },
    // Forme ACTION : une seule unité ennemie, choisie — pas « les unités
    // blessées » par l'action. La perte tombe au début du tour du propriétaire
    // de l'unité empoisonnée (cf. startTurn).
    spell: { desc: "Empoisonne une unité ennemie ciblée : elle perd 1 PV au début de chacun des tours de son propriétaire.", params: [], needsTarget: true, targetType: "enemy_creature" },
  },
  peste: {
    id: "peste", label: "Peste", symbol: "🦠",
    desc: "Pestiférée : perd 1 PV à la fin de son tour. À sa mort, la Peste passe à une autre unité au hasard.",
    applicable_to: ["creature", "spell"],
    // Côté unité, c'est un HANDICAP : la carte entre en jeu malade. D'où le
    // coût négatif (contrepartie), à régler au barème. Le barème n'a qu'UN coût
    // par capacité : pour l'action, qui inflige la maladie, card-points.ts en
    // prend l'opposé (cf. `termesNommes`).
    creature: { cost: -7, costPerX: 0, se: -1.5, minTier: 1, scalable: false, zone: "Terrain" },
    spell: {
      desc: "Rend une unité pestiférée : elle perd 1 PV à la fin de son tour. À sa mort, la Peste passe à une autre unité au hasard.",
      params: [], needsTarget: true, targetType: "any_creature",
    },
  },
  celerite: {
    id: "celerite", label: "Célérité", symbol: "💫",
    desc: "Peut attaquer deux fois par tour.",
    applicable_to: ["creature"],
    creature: { cost: 11, costPerX: 0, se: 2.5, minTier: 1, scalable: false, zone: "Terrain" },
  },
  augure: {
    id: "augure", label: "Augure", symbol: "/icons/augure.png",
    desc: "Quand cette unité inflige des dégâts au héros adverse, vous piochez une carte.",
    applicable_to: ["creature"],
    creature: { cost: 7, costPerX: 0, se: 1.5, minTier: 1, scalable: false, zone: "Terrain" },
  },
  benediction: {
    id: "benediction", label: "Bénédiction", symbol: "✝️",
    desc: "Soigne complètement l'unité ciblée.",
    applicable_to: ["creature", "spell"],
    creature: { cost: 9, costPerX: 0, se: 2.0, minTier: 1, scalable: false, zone: "Terrain" },
    spell: { desc: "Soigne complètement une unité alliée ciblée.", params: [], needsTarget: true, targetType: "friendly_creature" },
  },
  bravoure: {
    id: "bravoure", label: "Bravoure", symbol: "🦁",
    desc: "Double ses dégâts (arrondi au supérieur) contre les unités ayant une ATK supérieure à la sienne.",
    applicable_to: ["creature"],
    creature: { cost: 9, costPerX: 0, se: 2.0, minTier: 1, scalable: false, zone: "Terrain" },
  },
  pillage: {
    id: "pillage", label: "Pillage X", symbol: "💰",
    desc: "L'adversaire défausse X cartes aléatoires de sa main.",
    applicable_to: ["creature", "spell"],
    creature: {
      cost: 8, costPerX: 5, se: 3.0, minTier: 1, scalable: true, zone: "Terrain",
      desc: "L'adversaire défausse X cartes aléatoires de sa main.",
    },
    spell: { params: ["amount"], needsTarget: false },
  },
  riposte: {
    id: "riposte", label: "Riposte X", symbol: "↩️",
    desc: "Quand cette unité subit des dégâts, inflige X dégâts à la source de l'attaque (unité ou héros).",
    applicable_to: ["creature"],
    creature: { cost: 5, costPerX: 4, se: 2.0, minTier: 1, scalable: true, zone: "Terrain" },
  },
  combustion: {
    id: "combustion", label: "Combustion", symbol: "🔥",
    desc: "Défaussez une carte de votre main, puis piochez deux cartes.",
    applicable_to: ["creature"],
    creature: { cost: 7, costPerX: 0, se: 1.5, minTier: 1, scalable: false, zone: "Main" },
  },

  // ─── Creature-only — Tier 2 ───────────────────────────────────────────────
  // TERREUR X — `cost` inchangé : X = 1 garde le prix de l'ancien forfait. Comme
  // Commandement, une aura de plateau est linéaire en X, d'où un escompte faible.
  // `costPerX` est à revoir après essai.
  terreur: {
    id: "terreur", label: "Terreur X", symbol: "👁️",
    desc: "Les unités adverses perdent X ATK en présence de cette carte.",
    applicable_to: ["creature"],
    creature: { cost: 11, costPerX: 9, se: 2.5, minTier: 2, scalable: true, zone: "Terrain" },
  },
  // Drawback dynamique : X n'est PAS choisi à la forge mais calculé en jeu
  // (= taille de la main adverse), d'où costPerX 0 / scalable false. Câblé
  // comme aura dans recalculateAuras (voir AUTOMATIC_ABILITY_IDS). Coût
  // négatif : rend du budget en forge en échange du malus d'ATK.
  pauvrete: {
    id: "pauvrete", label: "Pauvreté X", symbol: "📉",
    desc: "Perd autant d'ATK que de cartes en main adverse (dynamique).",
    applicable_to: ["creature"],
    creature: { cost: -8, costPerX: 0, se: -2.0, minTier: 1, scalable: false, zone: "Terrain" },
  },
  // Réactif scalable : se déclenche à chaque défausse (main → cimetière) de
  // N'IMPORTE quel joueur. Câblé dans le moteur via discardFromHand →
  // triggerRichesse (classé automatic/réactif, comme Nécrophagie).
  richesse: {
    id: "richesse", label: "Richesse X", symbol: "🤑",
    desc: "Chaque fois qu'un joueur défausse une carte de sa main, cette unité gagne +X/+X (permanent).",
    applicable_to: ["creature"],
    creature: { cost: 10, costPerX: 6, se: 3.5, minTier: 2, scalable: true, zone: "Terrain" },
  },
  armure: {
    id: "armure", label: "Armure", symbol: "/icons/armure.png",
    desc: "Réduit de moitié les dégâts de combat reçus (arrondi au supérieur) ; les dégâts des actions ne sont pas réduits.",
    applicable_to: ["creature"],
    creature: { cost: 11, costPerX: 0, se: 2.5, minTier: 2, scalable: false, zone: "Terrain" },
  },
  // COMMANDEMENT X — aura de faction, désormais scalable. `cost` reste à 13 :
  // la formule de la forge est `cost + costPerX * (X - 1)`, donc X = 1 vaut
  // exactement l'ancien forfait et les 50 cartes déjà en base gardent leur prix
  // au point près.
  //
  // `costPerX: 11` est LE nombre à revoir après essai. La maison escompte
  // d'ordinaire la montée (Résistance 5/3, Régénération 13/7, Sélection 9/4 :
  // 45 à 60 % du coût de base), parce que la plupart des capacités rendent de
  // moins en moins par point. Une aura de plateau, elle, est franchement
  // LINÉAIRE : Commandement 2 vaut le double de Commandement 1, multiplié par
  // le nombre d'alliés. D'où un escompte volontairement faible (85 %) plutôt
  // que l'habituel.
  commandement: {
    id: "commandement", label: "Commandement X", symbol: "👑",
    desc: "+X/+X à vos alliés {faction_de}.",
    applicable_to: ["creature"],
    creature: { cost: 13, costPerX: 11, se: 3.0, minTier: 2, scalable: true, zone: "Terrain" },
  },
  fureur: {
    id: "fureur", label: "Fureur", symbol: "💢",
    desc: "Après avoir subi des dégâts, attaque une unité adverse au hasard (le héros à défaut). 1 fois par tour.",
    applicable_to: ["creature"],
    creature: { cost: 13, costPerX: 0, se: 3.0, minTier: 2, scalable: false, zone: "Terrain" },
  },
  double_attaque: {
    id: "double_attaque", label: "Double Attaque", symbol: "⚔️",
    desc: "En phase offensive uniquement : inflige deux fois son ATK lors de l'attaque. L'unité ciblée riposte normalement.",
    applicable_to: ["creature"],
    creature: { cost: 16, costPerX: 0, se: 3.5, minTier: 2, scalable: false, zone: "Terrain" },
  },
  invisible: {
    id: "invisible", label: "Invisible", symbol: "👻",
    desc: "Ne peut pas être ciblé par des actions ni par des capacités d'unités adverses.",
    applicable_to: ["creature"],
    creature: { cost: 16, costPerX: 0, se: 3.5, minTier: 2, scalable: false, zone: "Terrain" },
  },
  canalisation: {
    id: "canalisation", label: "Canalisation", symbol: "🔮",
    desc: "Tant que cette unité est en jeu, vos actions coûtent 1 mana de moins (minimum 1).",
    applicable_to: ["creature"],
    creature: { cost: 13, costPerX: 0, se: 3.0, minTier: 2, scalable: false, zone: "Terrain" },
  },
  catalyse: {
    id: "catalyse", label: "Catalyse", symbol: "⚗️",
    desc: "Vos {race_pl} en main coûtent 1 mana de moins.",
    applicable_to: ["creature"],
    creature: { cost: 11, costPerX: 0, se: 2.5, minTier: 2, scalable: false, zone: "Main" },
  },
  entraide: {
    id: "entraide", label: "Entraide (Race)", symbol: "🤝",
    desc: "Coûte 1 mana de moins par allié {race_bare} en jeu (cumulable, min. 0).",
    applicable_to: ["creature"],
    creature: { cost: 11, costPerX: 0, se: 2.5, minTier: 2, scalable: false, zone: "Main" },
  },
  contresort: {
    id: "contresort", label: "Contresort X", symbol: "🚫",
    desc: "Annule les X prochaines actions adverses.",
    applicable_to: ["creature", "spell"],
    // Coût de X = 1 inchangé (13) : les cartes existantes, passées à
    // Contresort 1, gardent leur budget.
    creature: { cost: 13, costPerX: 7, se: 3.0, minTier: 2, scalable: true, zone: "Terrain" },
    // Forme sort : le sort ARME X contres chez son lanceur (PlayerState.contresort),
    // que les sorts adverses consomment un à un. Ce n'est pas un don : pour poser
    // la garde sur une unité, passer par l'effet composé « Conférer une capacité ».
    spell: {
      desc: "Annule les X prochaines actions adverses.",
      params: ["amount"], needsTarget: false,
    },
  },
  // TRANSFORMATION — selon son déclencheur, la créature DEVIENT la carte
  // désignée (linkedCardIds[0], même sélecteur que Tuteur) : neuve, sans ses
  // effets d'entrée en jeu, objets et état d'attaque conservés. À la mort, elle
  // reste sur le plateau sous sa nouvelle forme. Elle retrouve sa forme
  // d'origine dès qu'elle quitte le plateau.
  transformation: {
    id: "transformation", label: "Transformation", symbol: "🦋",
    desc: "Se transforme en la carte désignée. Retrouve sa forme d'origine si elle quitte le plateau.",
    applicable_to: ["creature"],
    creature: { cost: 6, costPerX: 0, se: 2.0, minTier: 1, scalable: false, zone: "Terrain" },
  },
  // MAÎTRE D'ARME — la créature s'équipe, gratuitement, de TOUS les objets en
  // jeu de son contrôleur, y compris ceux que portent ses autres créatures.
  // S'équipe seule des objets de son contrôleur, 2 au plus (MAX_OBJETS_PAR_UNITE),
  // les plus chers d'abord (cf. equiperMaitreDArme).
  // Objets EN JEU seulement : ceux de la main se jouent toujours (mana, place).
  maitre_darme: {
    id: "maitre_darme", label: "Maître d'arme", symbol: "🤺",
    desc: "S'équipe gratuitement de 2 de vos objets en jeu, les plus chers d'abord, même portés par vos autres créatures.",
    applicable_to: ["creature"],
    creature: { cost: 7, costPerX: 0, se: 2.0, minTier: 1, scalable: false, zone: "Terrain" },
  },
  exclusion: {
    id: "exclusion", label: "Exclusion X", symbol: "⛔",
    desc: "Annule les X prochaines invocations d'unités adverses.",
    applicable_to: ["creature", "spell"],
    // Miroir de Contresort X, un cran plus cher : les unités sont le cœur du
    // jeu, en annuler une coûte à l'adversaire sa carte ET son tour de pose.
    creature: { cost: 15, costPerX: 8, se: 3.5, minTier: 2, scalable: true, zone: "Terrain" },
    // Forme sort : arme X exclusions chez le lanceur (PlayerState.exclusion).
    spell: {
      desc: "Annule les X prochaines invocations d'unités adverses.",
      params: ["amount"], needsTarget: false,
    },
  },
  convocation: {
    id: "convocation", label: "Convocation X", symbol: "📣",
    desc: "Crée {token}.",
    applicable_to: ["creature"],
    creature: { cost: 8, costPerX: 5, se: 3.0, minTier: 2, scalable: true, zone: "Terrain" },
  },
  convocation_simple: {
    id: "convocation_simple", label: "Convocation", symbol: "📯",
    desc: "Crée {token}.",
    applicable_to: ["creature", "spell"],
    creature: {
      cost: 8, costPerX: 0, se: 3.0, minTier: 2, scalable: false, zone: "Terrain",
      desc: "Crée {token}.",
    },
    spell: { params: [], needsTarget: false },
  },
  lycanthropie: {
    id: "lycanthropie", label: "Lycanthropie X", symbol: "🐺",
    desc: "Se transforme en {lycanthrope} avec Traque.",
    applicable_to: ["creature"],
    creature: { cost: 12, costPerX: 5, se: 3.5, minTier: 2, scalable: true, zone: "Terrain" },
  },
  // NOTE: the creature-side "Convocations multiples" is now a polymorphic
  // entry (`invocation_multiple` below) — same effect as the spell version,
  // only the trigger differs (creature on_play vs spell cast). Keeping the
  // registry id `invocation_multiple` because it's the SpellKeywordId and
  // referenced as such in `card.spell_keywords` JSONB; engine still
  // dispatches via that id on the spell path and via the FR label
  // "Convocations multiples" on the creature path.
  malediction: {
    id: "malediction", label: "Malédiction X", symbol: "💀",
    desc: "Ciblez une unité ennemie de coût ≤ X, elle est exilée à la fin du prochain tour adverse.",
    applicable_to: ["creature", "spell"],
    // X = coût maximum de la victime ; vide ⇒ tout coût (cf. COUT_OPTIONNEL),
    // qui vaut X = 10 au barème : 7 + 9 × 1 = 16, l'ancien prix fixe.
    creature: { cost: 7, costPerX: 1, se: 3.5, minTier: 2, scalable: true, zone: "Terrain" },
    // Forme ACTION : l'action maudit elle-même la cible ; c'est le joueur qui
    // porte la malédiction (PlayerState.maledictions), faute de source en jeu.
    spell: {
      desc: "Maudit l'unité ennemie ciblée de coût ≤ X : elle est exilée à la fin du prochain tour adverse",
      params: ["amount"], needsTarget: true, targetType: "enemy_creature",
    },
  },
  necrophagie: {
    id: "necrophagie", label: "Nécrophagie", symbol: "🦴",
    desc: "Gagne +1 ATK et +1 PV chaque fois qu'une unité (alliée ou ennemie) meurt.",
    applicable_to: ["creature"],
    creature: { cost: 18, costPerX: 0, se: 4.0, minTier: 2, scalable: false, zone: "Terrain" },
  },
  // Aura conditionnelle DYNAMIQUE (modèle Sang mêlé) : le bonus s'allume tant
  // que le cimetière du propriétaire compte 7 créatures ou plus, et retombe si
  // la condition se rompt (Exhumation, Résurrection…). Recalculé dans
  // recalculateAuras ; X/Y lus depuis keyword_instances (repli granted, puis 1/1).
  force_des_ancetres: {
    id: "force_des_ancetres", label: "Force des ancêtres +X/+Y", symbol: "🪬",
    desc: "Tant que votre cimetière compte 7 créatures ou plus, gagne +X ATK et +Y PV.",
    applicable_to: ["creature"],
    creature: { cost: 10, costPerX: 4, se: 2.5, minTier: 1, scalable: true, zone: "Cimetière" },
  },
  // Miroir de Force des ancêtres : celle-ci récompense un cimetière PLEIN,
  // Pureté un cimetière intact. Condition volontairement stricte — cimetière
  // littéralement vide, sorts compris : « pur » ne se négocie pas, et un seuil
  // (« moins de N ») en ferait une troisième variante de Force des ancêtres.
  // Se rompt donc à la première perte, ce qui est tout son propos.
  purete: {
    id: "purete", label: "Pureté +X/+Y", symbol: "🕊️",
    desc: "Tant que votre cimetière est vide, gagne +X ATK et +Y PV.",
    applicable_to: ["creature"],
    creature: { cost: 9, costPerX: 4, se: 2.5, minTier: 1, scalable: true, zone: "Cimetière" },
  },
  // Aura conditionnelle adossée à la PLACE de l'unité sur le plateau de son
  // propriétaire (gauche, droite ou centre — KeywordInstance.position, cf.
  // position.ts). Même prix de base que Pureté ; le barème le module ensuite
  // selon la position (Bareme.position) : gauche se tient presque seule, droite
  // saute au moindre jeton. `{position}` est remplacé à l'affichage.
  positionnement: {
    id: "positionnement", label: "Positionnement +X/+Y", symbol: "📍",
    desc: "Tant que cette unité est {position} de votre plateau, gagne +X ATK et +Y PV.",
    applicable_to: ["creature"],
    creature: { cost: 9, costPerX: 4, se: 2.5, minTier: 1, scalable: true, zone: "Terrain" },
  },
  // Jumelle de Force des ancêtres, adossée au DECK plutôt qu'au cimetière. Le
  // libellé doit garder la forme « +X/+Y » : XY_ABILITY_IDS est dérivé d'une
  // regex sur ce marqueur, et c'est lui qui fait apparaître les deux champs
  // dans la forge.
  seuil_sacrificiel: {
    id: "seuil_sacrificiel", label: "Seuil Sacrificiel +X/+Y", symbol: "📉",
    desc: "Tant que votre deck compte 25 cartes ou moins, gagne +X ATK et +Y PV.",
    applicable_to: ["creature"],
    creature: { cost: 10, costPerX: 4, se: 2.5, minTier: 1, scalable: true, zone: "Terrain" },
  },
  // Modificateur GLOBAL de sort, sans cible propre — même famille que Précision
  // et Touché mortel. À combiner avec un mot-clé de dégâts (Impact, Tempête…) :
  // seul, il ne fait rien. Le bonus s'applique UNE fois, au premier paquet de
  // dégâts du sort, et non à chacun.
  seuil_colere: {
    id: "seuil_colere", label: "Seuil de colère X", symbol: "🌋",
    desc: "Si votre deck compte 25 cartes ou moins, cette action inflige X dégâts supplémentaires.",
    applicable_to: ["spell"],
    spell: { params: ["amount"], needsTarget: false },
  },
  // Chant : la seule mécanique qui adosse la puissance d'un SORT à ce que le
  // lanceur tient sur le PLATEAU. Les deux faces sont volontairement
  // asymétriques — côté créature un marqueur inerte (elle n'a aucun effet
  // propre, sa valeur est d'habiliter les sorts), côté sort le X du bonus.
  chant: {
    id: "chant", label: "Chant X", symbol: "🎵",
    // UN SEUL « X » dans la phrase : getSpellKeywordDesc fait un
    // `replace(/X/g, valeur)` GLOBAL. La rédaction « tous les X … augmentés de
    // X » rendait « tous les 2 … augmentés de 2 » — la première occurrence
    // désignait pourtant la lettre, pas la valeur.
    desc: "Si vous contrôlez une créature avec Chant, toutes les valeurs de cette action sont augmentées de X.",
    applicable_to: ["creature", "spell"],
    // Prix de l'HABILITATION : la créature n'a aucun effet propre, mais elle
    // débloque le bonus de tous les sorts Chant de la main. Valeur de départ à
    // réajuster après essai — le budget forge est linéaire et ne sait pas voir
    // que le gain croît avec le nombre d'effets des sorts joués.
    creature: {
      // Libellé SANS « X » : côté créature Chant est un marqueur, il n'y a
      // aucune valeur à afficher (le X vit sur le sort). Sans cet override, la
      // carte annoncerait « Chant X » puis « Chant I » via le repli de badge.
      label: "Chant",
      cost: 6, costPerX: 0, se: 1.0, minTier: 1, scalable: false, zone: "Terrain",
      desc: "Vos actions avec Chant sont renforcées tant que cette unité est en jeu.",
    },
    spell: { params: ["amount"], needsTarget: false },
  },
  // Lune : le second amplificateur du jeu, et le pendant TEMPOREL de Chant.
  // Chant adosse la puissance au PLATEAU (une chanteuse en jeu) ; Lune l'adosse
  // au RYTHME DU TOUR — la carte n'est pas la première jouée.
  //
  // Les deux faces sont ici SYMÉTRIQUES, contrairement à Chant : la créature ne
  // sert pas à habiliter autre chose, c'est elle-même qu'elle renforce. D'où le
  // X des deux côtés, et aucun override de libellé.
  lune: {
    id: "lune", label: "Lune X", symbol: "🌙",
    // UN SEUL « X » dans la phrase : getSpellKeywordDesc fait un
    // `replace(/X/g, valeur)` GLOBAL (leçon de Chant, dont la rédaction
    // « tous les X … augmentés de X » affichait « tous les 2 … augmentés de 2 »).
    desc: "À partir de la deuxième carte jouée dans le tour, toutes les valeurs de cette carte sont augmentées de X.",
    applicable_to: ["creature", "spell"],
    // Calibrage de DÉPART, à réajuster après essai. Repères : Chant coûte 6 sans
    // X côté créature (il habilite toute une main de sorts), Résistance 5/+3
    // pour une seule valeur. Lune est conditionnelle mais touche TOUTES les
    // valeurs de sa carte à la fois — d'où le même socle que Résistance, à
    // condition remplie.
    creature: {
      cost: 5, costPerX: 3, se: 1.0, minTier: 1, scalable: true, zone: "Terrain",
      // ≤ 120 caractères une fois le X substitué (contrat vérifié par
      // keyword-display.test.ts), et un SEUL « X » comme côté sort.
      desc: "À partir de la deuxième carte jouée dans le tour, toutes ses valeurs sont augmentées de X — définitivement.",
    },
    spell: { params: ["amount"], needsTarget: false },
  },
  // Soleil : le MIROIR de Lune, et son complément exact. Là où Lune récompense
  // la mise en place, Soleil récompense l'ouverture franche — le bonus ne tombe
  // que si la carte est la PREMIÈRE jouée du tour.
  //
  // Les deux conditions s'excluant, une carte peut porter les deux sans garde :
  // elle sera renforcée quoi qu'il arrive, mais jamais deux fois, et le montant
  // dépendra du moment où on la joue. C'est une écriture voulue, pas un trou.
  soleil: {
    id: "soleil", label: "Soleil X", symbol: "☀️",
    // UN SEUL « X » dans la phrase (cf. Lune et Chant : replace global).
    desc: "Si c'est la première carte jouée dans le tour, toutes les valeurs de cette carte sont augmentées de X.",
    applicable_to: ["creature", "spell"],
    // Même prix que Lune, décidé avec l'auteur : les deux capacités sont des
    // miroirs, chacune satisfaite par un simple choix d'ordre. L'asymétrie
    // existe mais se compense — Soleil est presque acquis aux tours 1-2, où l'on
    // ne joue qu'une carte ; Lune l'est en fin de partie, où l'on en joue
    // plusieurs. À réajuster ENSEMBLE après essai.
    creature: {
      cost: 5, costPerX: 3, se: 1.0, minTier: 1, scalable: true, zone: "Terrain",
      // ≤ 120 caractères une fois le X substitué (contrat vérifié par
      // keyword-display.test.ts), et un SEUL « X » comme côté sort.
      desc: "Si c'est la première carte jouée dans le tour, toutes ses valeurs sont augmentées de X — définitivement.",
    },
    spell: { params: ["amount"], needsTarget: false },
  },
  paralysie: {
    id: "paralysie", label: "Paralysie", symbol: "⛓️",
    desc: "Les unités qu'elle blesse ne peuvent ni attaquer ni activer de capacité jusqu'à la fin de leur prochain tour.",
    applicable_to: ["creature"],
    creature: { cost: 11, costPerX: 0, se: 2.5, minTier: 2, scalable: false, zone: "Terrain" },
  },
  permutation: {
    id: "permutation", label: "Permutation", symbol: "🔀",
    desc: "Échange les PV actuels de deux unités ciblées (une alliée et une ennemie).",
    applicable_to: ["creature"],
    creature: { cost: 16, costPerX: 0, se: 3.5, minTier: 2, scalable: false, zone: "Terrain" },
  },
  persecution: {
    id: "persecution", label: "Persécution X", symbol: "🩻",
    desc: "Chaque fois que cette unité attaque, inflige X dégâts au héros adverse.",
    applicable_to: ["creature"],
    creature: { cost: 8, costPerX: 5, se: 3.0, minTier: 2, scalable: true, zone: "Terrain" },
  },
  pietinement: {
    id: "pietinement", label: "Piétinement", symbol: "🐾",
    desc: "En attaque, les dégâts excédant les PV de la créature ciblée vont au héros adverse.",
    applicable_to: ["creature", "spell"],
    creature: { cost: 10, costPerX: 0, se: 2.5, minTier: 2, scalable: false, zone: "Terrain" },
    // Forme action : modificateur GLOBAL, comme Touché mortel et Précision.
    // L'action « a » Piétinement — elle ne le confère pas.
    spell: {
      desc: "Les dégâts de cette action excédant les PV d'une unité ennemie vont au héros adverse.",
      params: [], needsTarget: false,
    },
  },
  ombre_du_passe: {
    id: "ombre_du_passe", label: "Ombre du passé", symbol: "👤",
    desc: "+1/+1 par unité {race_bare} dans votre cimetière.",
    applicable_to: ["creature"],
    creature: { cost: 11, costPerX: 0, se: 2.5, minTier: 2, scalable: false, zone: "Cimetière" },
  },
  savant: {
    id: "savant", label: "Savant", symbol: "📚",
    desc: "Gagne +1 ATK et +1 PV par action dans votre cimetière.",
    applicable_to: ["creature", "spell"],
    creature: { cost: 10, costPerX: 0, se: 2.5, minTier: 2, scalable: false, zone: "Cimetière" },
    // Forme action : le MÊME bonus, calculé une fois à la résolution et donné
    // à une alliée ciblée (ou à toutes, par la portée). Définitif, comme un
    // Renforcement. L'action elle-même ne se compte pas : elle n'est pas encore
    // au cimetière quand elle se résout.
    spell: {
      desc: "+1/+1 à une unité alliée ciblée par action dans votre cimetière.",
      params: [], needsTarget: true, targetType: "friendly_creature",
    },
  },
  profanation: {
    id: "profanation", label: "Profanation X", symbol: "⚰️",
    desc: "Exile jusqu'à X cartes de votre cimetière, les plus récentes d'abord : +1/+1 par carte exilée.",
    applicable_to: ["creature"],
    creature: { cost: 7, costPerX: 3, se: 2.5, minTier: 2, scalable: true, zone: "Cimetière" },
  },
  prescience: {
    id: "prescience", label: "Prescience X", symbol: "🃏",
    desc: "Piochez des cartes jusqu'à avoir X cartes en main.",
    applicable_to: ["creature"],
    creature: { cost: 9, costPerX: 4, se: 3.0, minTier: 2, scalable: true, zone: "Main" },
  },
  suprematie: {
    id: "suprematie", label: "Suprématie", symbol: "👊",
    desc: "Gagne +1 ATK et +1 PV par carte dans votre main au moment de l'invocation.",
    applicable_to: ["creature"],
    creature: { cost: 13, costPerX: 0, se: 3.0, minTier: 2, scalable: false, zone: "Main" },
  },
  divination: {
    id: "divination", label: "Divination", symbol: "🔍",
    desc: "Révèle les 3 premières cartes du deck ; replacez-en 1 dessus et 2 dessous, dans l'ordre choisi.",
    applicable_to: ["creature", "spell"],
    creature: { cost: 11, costPerX: 0, se: 2.5, minTier: 2, scalable: false, zone: "Mixte" },
    // Forme sort : même modale de deck que Creuser et Présage, résolue pour le
    // lanceur. Sans fenêtre de choix (sort relancé, déchaîné), la carte gardée
    // sur le dessus est tirée au hasard, comme la forme créature hors invocation.
    spell: {
      desc: "Révèle les 3 premières cartes du deck ; replacez-en 1 dessus et 2 dessous, dans l'ordre choisi.",
      params: [], needsTarget: false,
    },
  },

  // ─── Creature-only — Tier 3 ───────────────────────────────────────────────
  liaison_de_vie: {
    id: "liaison_de_vie", label: "Liaison de vie", symbol: "🔗",
    desc: "Partage les dégâts subis avec le héros adverse.",
    applicable_to: ["creature"],
    creature: { cost: 16, costPerX: 0, se: 3.5, minTier: 3, scalable: false, zone: "Terrain" },
  },
  ombre: {
    id: "ombre", label: "Ombre", symbol: "🌑",
    desc: "Ne peut être ciblée ni attaquée tant qu'elle n'a pas effectué une action (attaque ou capacité).",
    applicable_to: ["creature"],
    creature: { cost: 18, costPerX: 0, se: 4.0, minTier: 3, scalable: false, zone: "Terrain" },
  },
  sacrifice: {
    id: "sacrifice", label: "Sacrifice", symbol: "💔",
    desc: "Détruisez un allié pour gagner ses PV et son ATK de manière permanente.",
    applicable_to: ["creature"],
    creature: { cost: 18, costPerX: 0, se: 4.0, minTier: 3, scalable: false, zone: "Terrain" },
  },
  malefice: {
    id: "malefice", label: "Maléfice", symbol: "🕯️",
    desc: "À la mort, inflige X dégâts à toutes les unités (alliés et ennemis), X = son ATK.",
    applicable_to: ["creature"],
    creature: { cost: 18, costPerX: 0, se: 4.0, minTier: 3, scalable: false, zone: "Terrain" },
  },
  // SYNERGIE X — à son arrivée en jeu, le joueur choisit une capacité ; chaque
  // déclenchement de cette capacité (tout joueur, toute source) lui donne
  // +X/+X permanent, une fois par source et par tour. Cf. noterDeclenchement.
  synergie: {
    id: "synergie", label: "Synergie X", symbol: "🧬",
    desc: "À son arrivée, choisissez une capacité : gagne +X/+X à chacun de ses déclenchements (1 fois par source et par tour).",
    applicable_to: ["creature"],
    creature: { cost: 6, costPerX: 4, se: 2.5, minTier: 2, scalable: true, zone: "Terrain" },
  },
  etheree: {
    id: "etheree", label: "Éthérée", symbol: "🌫️",
    desc: "Subit au plus 1 dégât par coup en combat. Les dégâts des actions qu'elle subit sont doublés.",
    applicable_to: ["creature"],
    creature: { cost: 18, costPerX: 0, se: 4.0, minTier: 3, scalable: false, zone: "Terrain" },
  },
  indestructible: {
    id: "indestructible", label: "Indestructible", symbol: "♾️",
    desc: "Ne subit aucun dégât de combat.",
    applicable_to: ["creature"],
    creature: { cost: 25, costPerX: 0, se: 5.5, minTier: 3, scalable: false, zone: "Terrain" },
  },
  // Régénération X : le soin de début de tour est désormais RÉGLABLE. Barème
  // calé pour que X = 2 coûte exactement les 20 points de l'ancienne forme
  // forfaitaire (13 + 7), afin que les cartes déjà en base gardent leur prix.
  regeneration: {
    id: "regeneration", label: "Régénération X", symbol: "💚",
    desc: "Récupère X PV au début de votre tour.",
    applicable_to: ["creature"],
    creature: { cost: 13, costPerX: 7, se: 4.5, minTier: 3, scalable: true, zone: "Terrain" },
  },
  corruption: {
    id: "corruption", label: "Corruption X", symbol: "🖤",
    desc: "Convertit une unité ennemie de coût ≤ X à votre camp jusqu'à la fin du tour ; elle gagne Traque.",
    applicable_to: ["creature", "spell"],
    // X = coût maximum de la créature convertie ; vide ⇒ tout coût : 9 + 9 × 2 = 27.
    creature: { cost: 9, costPerX: 2, se: 6.0, minTier: 4, scalable: true, zone: "Terrain" },
    // Forme SORT : le sort convertit lui-même, il ne confère rien. Contrôle
    // TEMPORAIRE (l'unité repart chez son propriétaire au début de son tour) —
    // c'est ce qui la distingue de Domination, définitive.
    spell: {
      desc: "Convertit l'unité ennemie ciblée de coût ≤ X à votre camp jusqu'à la fin du tour ; elle gagne Traque.",
      params: ["amount"], needsTarget: true, targetType: "enemy_creature",
    },
  },
  carnage: {
    id: "carnage", label: "Carnage X", symbol: "💥",
    desc: "Inflige X dégâts à toutes les unités en jeu (alliées et ennemies).",
    applicable_to: ["creature"],
    creature: { cost: 12, costPerX: 5, se: 4.0, minTier: 3, scalable: true, zone: "Terrain" },
  },
  heritage: {
    id: "heritage", label: "Héritage X", symbol: "📜",
    desc: "Chaque unité alliée en jeu gagne +X ATK et +X PV de manière permanente.",
    applicable_to: ["creature"],
    creature: { cost: 14, costPerX: 6, se: 4.5, minTier: 3, scalable: true, zone: "Terrain" },
  },
  mimique: {
    id: "mimique", label: "Mimique", symbol: "🪞",
    desc: "Copie toutes les capacités d'une unité ciblée et les attribue à cette unité de manière permanente.",
    applicable_to: ["creature"],
    creature: { cost: 20, costPerX: 0, se: 4.5, minTier: 3, scalable: false, zone: "Terrain" },
  },
  metamorphose: {
    id: "metamorphose", label: "Métamorphose", symbol: "🦎",
    desc: "Cette unité devient une copie exacte (ATK / PV / capacités) d'une unité ciblée.",
    applicable_to: ["creature"],
    creature: { cost: 20, costPerX: 0, se: 4.5, minTier: 3, scalable: false, zone: "Terrain" },
  },
  dedoublement: {
    id: "dedoublement", label: "Dédoublement", symbol: "👯",
    desc: "Crée en jeu une copie exacte de cette créature.",
    applicable_to: ["creature"],
    creature: { cost: 22, costPerX: 0, se: 5.0, minTier: 3, scalable: false, zone: "Terrain" },
  },
  tactique: {
    id: "tactique", label: "Tactique X", symbol: "📋",
    desc: "Donne à une unité alliée ciblée X capacités tirées au hasard parmi celles des créatures de même coût.",
    applicable_to: ["creature"],
    creature: { cost: 11, costPerX: 7, se: 4.0, minTier: 3, scalable: true, zone: "Terrain" },
  },
  heritage_du_cimetiere: {
    id: "heritage_du_cimetiere", label: "Héritage du cimetière", symbol: "🏚️",
    desc: "Attribue à cette unité les capacités d'une unité ciblée dans votre cimetière.",
    applicable_to: ["creature"],
    creature: { cost: 16, costPerX: 0, se: 3.5, minTier: 3, scalable: false, zone: "Cimetière" },
  },

  // ─── Creature-only — Tier 4 ───────────────────────────────────────────────
  pacte_de_sang: {
    id: "pacte_de_sang", label: "Pacte de sang", symbol: "🩸",
    desc: "À sa mort, invoque deux tokens 1/1 de sa race.",
    applicable_to: ["creature"],
    creature: { cost: 25, costPerX: 0, se: 5.5, minTier: 4, scalable: false, zone: "Terrain" },
  },
  // Effet intrinsèque « à la mort » (death-nature, comme Carnage) : se déclenche
  // à la mort de la créature qui le porte, quelle que soit sa race. X réductions
  // de -1 mana réparties aléatoirement parmi les Démons de la main du contrôleur.
  sacrifice_demoniaque: {
    id: "sacrifice_demoniaque", label: "Sacrifice démoniaque X", symbol: "👹",
    desc: "À sa mort, répartit X réductions de -1 mana entre les Démons de votre main (min. 1).",
    applicable_to: ["creature"],
    creature: { cost: 8, costPerX: 5, se: 3.0, minTier: 3, scalable: true, zone: "Terrain" },
  },
  souffle_de_feu: {
    id: "souffle_de_feu", label: "Souffle de feu X", symbol: "🐲",
    desc: "Inflige X dégâts à toutes les unités ennemies lors de l'attaque (ex : Souffle de feu 2 = 2 dégâts).",
    applicable_to: ["creature"],
    creature: { cost: 19, costPerX: 6, se: 5.5, minTier: 4, scalable: true, zone: "Terrain" },
  },
  domination: {
    id: "domination", label: "Domination X", symbol: "👁️‍🗨️",
    desc: "Prend le contrôle d'une unité ennemie au hasard de coût ≤ X.",
    applicable_to: ["creature", "spell"],
    // X = coût maximum de la créature prise ; vide ⇒ tout coût (COUT_OPTIONNEL),
    // compté X = 10 au barème : 9 + 9 × 2 = 27, l'ancien prix fixe.
    creature: { cost: 9, costPerX: 2, se: 6.0, minTier: 4, scalable: true, zone: "Terrain" },
    // Forme SORT : le sort PREND lui-même le contrôle, il ne confère rien — et
    // sur une cible CHOISIE, là où la version créature tire au hasard à son
    // invocation (elle n'a personne à qui demander). Pour donner la capacité à
    // une unité, passer par l'effet composé « Conférer une capacité ».
    spell: {
      desc: "Prend le contrôle de l'unité ennemie ciblée de coût ≤ X.",
      params: ["amount"], needsTarget: true, targetType: "enemy_creature",
    },
  },
  resurrection: {
    id: "resurrection", label: "Résurrection", symbol: "✨",
    desc: "Revient en jeu après sa mort avec 1 PV ; perd la capacité Résurrection à son retour.",
    applicable_to: ["creature"],
    creature: { cost: 29, costPerX: 0, se: 6.5, minTier: 4, scalable: false, zone: "Terrain" },
  },
  transcendance: {
    id: "transcendance", label: "Transcendance", symbol: "🌟",
    desc: "Immunité totale aux actions adverses : ne peut subir aucun dégât ni effet d'action, y compris les actions de zone.",
    applicable_to: ["creature"],
    creature: { cost: 32, costPerX: 0, se: 7.0, minTier: 4, scalable: false, zone: "Terrain" },
  },
  vampirisme: {
    id: "vampirisme", label: "Vampirisme X", symbol: "🧛",
    desc: "Vole jusqu'à X PV à une unité ennemie ciblée et les ajoute aux PV de cette unité.",
    applicable_to: ["creature"],
    creature: { cost: 20, costPerX: 5, se: 5.5, minTier: 4, scalable: true, zone: "Terrain" },
  },

  // ─── Creature-only — Deck / Race / Clan ───────────────────────────────────
  traque_du_destin: {
    id: "traque_du_destin", label: "Traque du destin X", symbol: "🔮",
    desc: "Révèle les X premières cartes du deck ; gardez-en une en main, replacez les autres dessous au hasard.",
    applicable_to: ["creature"],
    creature: { cost: 11, costPerX: 4, se: 3.0, minTier: 2, scalable: true, zone: "Deck" },
  },
  cycle_eternel: {
    id: "cycle_eternel", label: "Cycle éternel", symbol: "♻️",
    desc: "Ajoutez une copie de cette carte dans votre deck ; si elle est piochée, mettez-la directement en jeu.",
    applicable_to: ["creature"],
    creature: { cost: 18, costPerX: 0, se: 4.0, minTier: 3, scalable: false, zone: "Deck" },
  },
  sang_mele: {
    id: "sang_mele", label: "Sang mêlé", symbol: "🧬",
    desc: "Gagne +1 ATK et +1 PV pour chaque type de race différent parmi vos alliés en jeu.",
    applicable_to: ["creature"],
    creature: { cost: 11, costPerX: 0, se: 2.5, minTier: 2, scalable: false, zone: "Race" },
  },
  instinct_de_meute: {
    id: "instinct_de_meute", label: "Instinct de meute X", symbol: "🐺",
    desc: "+X/+X si un allié {faction_de} est mort ce tour.",
    applicable_to: ["creature"],
    creature: { cost: 14, costPerX: 5, se: 4.0, minTier: 3, scalable: true, zone: "Race" },
  },
  totem: {
    id: "totem", label: "Totem", symbol: "🗿",
    desc: "Gagne les capacités de vos {race_pl} en jeu.",
    applicable_to: ["creature"],
    creature: { cost: 25, costPerX: 0, se: 5.5, minTier: 4, scalable: false, zone: "Race" },
  },
  // FIERTÉ DU CLAN X — `cost` inchangé : X = 1 garde le prix de l'ancien forfait
  // (+1/+1). Même escompte faible que Commandement X : le bonus se multiplie par
  // le nombre d'unités du clan posées ensuite. `costPerX` est à revoir après essai.
  fierte_du_clan: {
    id: "fierte_du_clan", label: "Fierté du clan X", symbol: "🏰",
    desc: "Tant qu'elle est en jeu, vos unités {clan_de} invoquées arrivent avec +X/+X.",
    applicable_to: ["creature", "spell"],
    creature: { cost: 13, costPerX: 11, se: 3.0, minTier: 2, scalable: true, zone: "Clan" },
    // Forme action : une action ne reste pas en jeu, elle POSE donc un emblème
    // chez son lanceur (PlayerState.emblems, abilityId + sourceClan). Le clan est
    // celui de l'ACTION ; la durée se règle sur l'instance (`duration`, vide =
    // permanent). Plusieurs emblèmes s'additionnent, entre eux et avec les unités.
    spell: {
      desc: "Pose un emblème permanent : vos unités {clan_de} invoquées arrivent avec +X/+X.",
      params: ["amount", "duration"], needsTarget: false,
    },
  },
  appel_du_clan: {
    id: "appel_du_clan", label: "Appel du clan X", symbol: "📯",
    desc: "Met en jeu gratuitement la 1re unité {clan_de} de coût ≤ X du dessus de votre deck.",
    applicable_to: ["creature", "spell"],
    creature: { cost: 16, costPerX: 5, se: 4.5, minTier: 3, scalable: true, zone: "Clan" },
    spell: {
      desc: "Met en jeu gratuitement la 1re unité {clan_de} de coût ≤ X de votre deck.",
      params: ["amount"], needsTarget: false,
    },
  },
  appel_supreme: {
    id: "appel_supreme", label: "Appel Suprême", symbol: "🎺",
    desc: "Ajoute en main la carte au coût le plus élevé de votre deck (au hasard si égalité).",
    applicable_to: ["creature", "spell"],
    creature: {
      cost: 10, costPerX: 0, se: 3.5, minTier: 2, scalable: false, zone: "Deck",
      desc: "Ajoute en main la carte au coût le plus élevé de votre deck (au hasard si égalité).",
    },
    spell: {
      desc: "Ajoute en main la carte au coût le plus élevé de votre deck (au hasard si égalité).",
      params: [], needsTarget: false,
    },
  },
  solidarite: {
    id: "solidarite", label: "Solidarité X", symbol: "🤜",
    desc: "Piochez X cartes si vous contrôlez 2 autres unités {race_bare}.",
    applicable_to: ["creature"],
    creature: { cost: 9, costPerX: 4, se: 2.5, minTier: 2, scalable: true, zone: "Race" },
  },
  rassemblement: {
    id: "rassemblement", label: "Rassemblement X", symbol: "🏴",
    desc: "Révèle les X premières cartes du deck ; gardez les {race_pl} en main, défaussez le reste.",
    applicable_to: ["creature", "spell"],
    creature: {
      cost: 14, costPerX: 4, se: 4.0, minTier: 3, scalable: true, zone: "Mixte",
      desc: "Révèle les X premières cartes du deck ; gardez les {race_pl} en main, défaussez le reste.",
    },
    spell: {
      desc: "Révèle les X premières cartes du deck ; gardez les {race_pl} en main, défaussez le reste.",
      params: ["amount"], needsTarget: false,
    },
  },

  // ─── Polymorphic — creature + spell ───────────────────────────────────────
  // RAPPEL X — X = coût MAXIMUM de la carte ramenée ; X absent ⇒ n'importe
  // laquelle (le Rappel d'avant). Barème : 2,5 + 0,5 par X, soit 7 — l'ancien
  // prix fixe — pour un Rappel sans coût, compté comme X = 10.
  rappel: {
    id: "rappel", label: "Rappel X", symbol: "🪦",
    desc: "Renvoie une carte alliée de coût ≤ X du cimetière dans la main.",
    applicable_to: ["creature", "spell"],
    creature: {
      cost: 2.5, costPerX: 0.5, se: 1.5, minTier: 1, scalable: true, zone: "Cimetière",
      desc: "Remettez une carte ciblée de coût ≤ X de votre cimetière dans votre main.",
    },
    spell: {
      desc: "Renvoie une carte de coût ≤ X de votre cimetière dans votre main",
      params: ["amount"], needsTarget: true, targetType: "friendly_graveyard",
    },
  },
  exhumation: {
    id: "exhumation", label: "Exhumation X", symbol: "⚰️",
    desc: "Ressuscite une créature de votre cimetière sur le terrain.",
    applicable_to: ["creature", "spell"],
    creature: {
      cost: 14, costPerX: 4, se: 4.0, minTier: 3, scalable: true, zone: "Cimetière",
      desc: "Ressuscite une unité de votre cimetière dont le coût en mana est égal ou inférieur à X.",
    },
    spell: {
      desc: "Ressuscite une créature (coût ≤ X) de votre cimetière sur le terrain",
      params: ["amount"], needsTarget: true, targetType: "friendly_graveyard_to_board",
    },
  },
  selection: {
    id: "selection", label: "Sélection X", symbol: "🎴",
    desc: "Révèle 3 communes {alignment} de coût X ; ajoutez-en une en main.",
    applicable_to: ["creature", "spell"],
    creature: {
      cost: 9, costPerX: 4, se: 2.5, minTier: 2, scalable: true, zone: "Mixte",
      desc: "Révèle 3 communes {alignment} de coût X ; ajoutez-en une en main.",
    },
    spell: {
      desc: "Révèle 3 communes {alignment} de coût X ; ajoutez-en une en main",
      params: ["amount"], needsTarget: false,
    },
  },
  // FAVEUR X — la petite sœur SANS CHOIX des Sélections. Même vivier exactement
  // (communes de l'alignement propre ou neutre, cf. selectionFactionBuckets),
  // même régime de coût (X exact, ou « 1 à X » avec le drapeau randomX), mais
  // UNE carte, tirée au hasard, qui rejoint la main directement.
  //
  // Conséquence de conception, et c'est tout l'intérêt : aucune modale, donc
  // aucun déclencheur différé, donc aucun repli « tour adverse / mode attaque »
  // à écrire. Faveur se résout entièrement sur place, à l'identique sur les
  // quatre chemins (entrée en jeu, déclencheur curé, sort, composé).
  //
  // Calibrage : Sélection X (1 parmi 3) vaut 9 / +4 par point / se 2.5, tier 2.
  // Faveur rend la même carte en retirant le choix — strictement plus faible,
  // d'où 7 / +4 / se 2.0, tier 1. À réajuster après essai en partie.
  // FORGE X : un objet de la collection — neutre ou de l'alignement de la carte,
  // de coût X au plus (et A au moins si la borne basse est posée ; X vide = tout
  // coût) — est MÉLANGÉ dans le deck, au hasard, SANS révélation. Point unique
  // `resolveForge` (engine.ts) pour les quatre chemins (entrée, déclencheur,
  // sort, composé).
  //
  // Calibrage : Trésor X (choisir 1 objet parmi 3, EN MAIN) vaut 9 / +4. Forge
  // tire au hasard et l'objet doit encore être pioché : 5 / +2 (arbitrage
  // auteur, 2026-09-27).
  forge: {
    id: "forge", label: "Forge X", symbol: "🔨",
    desc: "Mélange dans votre deck un objet neutre{forge_align}{forge_cout}, au hasard.",
    applicable_to: ["creature", "spell"],
    creature: {
      cost: 5, costPerX: 2, se: 1.5, minTier: 1, scalable: true, zone: "Mixte",
      desc: "Mélange dans votre deck un objet neutre{forge_align}{forge_cout}, au hasard.",
    },
    spell: {
      desc: "Mélange dans votre deck un objet neutre{forge_align}{forge_cout}, au hasard",
      params: ["amount"], needsTarget: false,
    },
  },
  faveur: {
    id: "faveur", label: "Faveur X", symbol: "🎁",
    desc: "Ajoute en main une commune {alignment} de coût X, au hasard.",
    applicable_to: ["creature", "spell"],
    creature: {
      cost: 7, costPerX: 4, se: 2.0, minTier: 1, scalable: true, zone: "Mixte",
      desc: "Ajoute en main une commune {alignment} de coût X, au hasard.",
    },
    spell: {
      desc: "Ajoute en main une commune {alignment} de coût X, au hasard",
      params: ["amount"], needsTarget: false,
    },
  },
  selection_magique: {
    id: "selection_magique", label: "Sélection magique X", symbol: "🪄",
    desc: "Révèle 3 actions communes {alignment} de coût X ; ajoutez-en une en main.",
    applicable_to: ["creature", "spell"],
    creature: {
      cost: 11, costPerX: 4, se: 3.0, minTier: 2, scalable: true, zone: "Mixte",
      desc: "Révèle 3 actions communes {alignment} de coût X ; ajoutez-en une en main.",
    },
    spell: {
      desc: "Révèle 3 actions communes {alignment} de coût X ; ajoutez-en une en main",
      params: ["amount"], needsTarget: false,
    },
  },
  // TRÉSOR X — Sélection limitée aux OBJETS. Les objets ne se mettent pas dans
  // un deck : Trésor est leur porte d'entrée dédiée (avec Compagnons, Tuteur et
  // les Sélections / Faveurs sans filtre). Même vivier que Sélection (communes
  // de l'alignement, quota de neutres, coût exact / « ? » / plancher A), même
  // modale, même barème.
  tresor: {
    id: "tresor", label: "Trésor X", symbol: "💎",
    desc: "Révèle 3 objets communs {alignment} ou neutres de coût X ; ajoutez-en un en main.",
    applicable_to: ["creature", "spell"],
    creature: {
      cost: 9, costPerX: 4, se: 2.5, minTier: 2, scalable: true, zone: "Mixte",
      desc: "Révèle 3 objets communs {alignment} ou neutres de coût X ; ajoutez-en un en main.",
    },
    spell: {
      desc: "Révèle 3 objets communs {alignment} ou neutres de coût X ; ajoutez-en un en main",
      params: ["amount"], needsTarget: false,
    },
  },
  renfort_royal: {
    id: "renfort_royal", label: "Sélection Royale X", symbol: "👑",
    desc: "Révèle 3 cartes de coût X de sa faction : communes, ou vos éditions limitées (3 fois plus probables) ; gardez-en une.",
    applicable_to: ["creature", "spell"],
    creature: {
      cost: 14, costPerX: 5, se: 3.5, minTier: 3, scalable: true, zone: "Mixte",
      desc: "Révèle 3 cartes de coût X de sa faction : communes, ou vos éditions limitées (3 fois plus probables) ; gardez-en une.",
    },
    spell: {
      desc: "Révèle 3 cartes de coût X de sa faction : communes, ou vos éditions limitées (3 fois plus probables) ; gardez-en une",
      params: ["amount"], needsTarget: false,
    },
  },
  relancer: {
    id: "relancer", label: "Relancer X", symbol: "🔁",
    desc: "Rejoue les X dernières actions jouées avec des cibles aléatoires.",
    applicable_to: ["creature", "spell"],
    creature: {
      cost: 12, costPerX: 8, se: 5.0, minTier: 3, scalable: true, zone: "Terrain",
      desc: "Rejoue les X dernières actions jouées avec des cibles aléatoires.",
    },
    spell: {
      desc: "Rejoue les X dernières actions jouées avec des cibles aléatoires",
      params: ["amount"], needsTarget: false,
    },
  },
  // Déchainement X/Y : X sorts aléatoires de coût EXACTEMENT Y tirés de la
  // collection (mêmes règles de pool qu'Invocation X : communes + limitées
  // possédées, alignement de la source, format du match), lancés avec des
  // cibles aléatoires (machinerie de Relancer X). Côté sort, le couple est
  // porté par amount (X) / health (Y) — même plomberie d'affichage que les
  // autres sorts à deux valeurs.
  dechainement: {
    id: "dechainement", label: "Déchainement X/Y", symbol: "🌋",
    desc: "Joue X actions aléatoires de coût Y de votre collection ({alignment}), avec des cibles aléatoires.",
    applicable_to: ["creature", "spell"],
    creature: {
      cost: 12, costPerX: 7, se: 4.5, minTier: 3, scalable: true, zone: "Terrain",
      desc: "Joue X actions aléatoires de coût Y de votre collection ({alignment}), avec des cibles aléatoires.",
    },
    spell: { params: ["amount", "health"], needsTarget: false },
  },
  invocation: {
    id: "invocation", label: "Invocation X", symbol: "📣",
    desc: "Invoque une créature aléatoire de coût X de votre collection ({alignment}, format en cours).",
    applicable_to: ["creature", "spell"],
    creature: {
      cost: 10, costPerX: 5, se: 3.0, minTier: 2, scalable: true, zone: "Terrain",
      desc: "Invoque une créature aléatoire de coût X de votre collection ({alignment}, format en cours).",
    },
    spell: { params: ["amount"], needsTarget: false },
  },

  // ─── Spell-only ───────────────────────────────────────────────────────────
  impact: {
    id: "impact", label: "Impact X", symbol: "💥",
    desc: "Inflige X dégâts à une cible ennemie (unité ou héros).",
    applicable_to: ["creature", "spell"],
    creature: {
      cost: 6, costPerX: 4, se: 3.0, minTier: 1, scalable: true, zone: "Terrain",
      desc: "Inflige X dégâts à une cible ennemie (unité ou héros).",
    },
    // Viser ses alliés passe par un effet composé.
    spell: { params: ["amount"], needsTarget: true, targetType: "enemy_any" },
  },
  deferlement: {
    id: "deferlement", label: "Déferlement X", symbol: "🌊",
    desc: "Inflige X dégâts à toutes les créatures ennemies",
    applicable_to: ["creature", "spell"],
    // Forme unité (2026-12-26) : même effet que l'action, sur les 7 déclencheurs,
    // calquée sur Cataclysme. Plus chère par X : elle épargne le camp du porteur.
    creature: {
      cost: 9, costPerX: 9, se: 3.5, minTier: 2, scalable: true, zone: "Terrain",
      desc: "Inflige X dégâts à toutes les unités ennemies.",
    },
    spell: { params: ["amount"], needsTarget: false },
  },
  // Modificateur GLOBAL du sort, sans cible ni valeur propre — même famille que
  // Précision et Touché mortel : il ne fait rien seul, il change ce qu'il advient
  // du sort une fois RÉSOLU. Le sort est remélangé dans le deck au lieu de partir
  // au cimetière ; il n'y transite donc jamais, ce qui le rend invisible aux
  // effets qui comptent ou fouillent le cimetière (Nécrophagie, Exhumation,
  // Force des ancêtres…).
  boomerang: {
    id: "boomerang", label: "Boomerang", symbol: "🪃",
    desc: "Après sa résolution, cette action est mélangée dans votre deck au lieu d'aller au cimetière.",
    applicable_to: ["spell"],
    spell: { params: [], needsTarget: false },
  },
  siphon: {
    id: "siphon", label: "Siphon X", symbol: "🩸",
    desc: "Inflige X dégâts à une cible et soigne votre héros du même montant",
    applicable_to: ["spell"],
    spell: { params: ["amount"], needsTarget: true, targetType: "enemy_creature" },
  },
  entrave: {
    id: "entrave", label: "Entrave X", symbol: "⛓️",
    desc: "Paralyse une créature ennemie ciblée pendant X tour(s)",
    applicable_to: ["spell"],
    spell: { params: ["amount"], needsTarget: true, targetType: "enemy_creature" },
  },
  execution: {
    id: "execution", label: "Exécution X", symbol: "☠️",
    desc: "Détruit une créature ou un objet ciblé de coût ≤ X",
    applicable_to: ["creature", "spell"],
    // Forme créature : une unité ENNEMIE désignée (« A » : toutes les unités et
    // tous les objets ennemis). Capacité d'unité ⇒ Transcendance ne protège pas.
    creature: {
      // X = coût maximum de la cible ; vide ⇒ tout coût : 12,8 + 9 × 0,8 = 20.
      cost: 12.8, costPerX: 0.8, se: 4.5, minTier: 3, scalable: true, zone: "Terrain",
      desc: "Détruit une unité ennemie ciblée de coût ≤ X.",
    },
    spell: { params: ["amount"], needsTarget: true, targetType: "any_creature_or_item" },
  },
  silence: {
    id: "silence", label: "Silence", symbol: "🤫",
    desc: "Retire tous les mots-clés d'une créature ciblée et ramène ses stats à leur valeur d'origine ; sur un objet, retire ses mots-clés et laisse ses caractéristiques",
    applicable_to: ["creature", "spell"],
    // Forme créature : une autre unité désignée, de n'importe quel camp ;
    // « elle-même » (« S ») pour effacer ses propres malus ; « A » : toutes les
    // unités et tous les objets du camp choisi. Coût de l'auteur : celui
    // d'Impact 2 (cf. CAPACITES_LIEES, barème).
    creature: {
      cost: 14, costPerX: 0, se: 3.0, minTier: 2, scalable: false, zone: "Terrain",
      desc: "Retire tous les mots-clés d'une autre unité ciblée et ramène ses stats à leur valeur d'origine.",
    },
    spell: { params: [], needsTarget: true, targetType: "any_creature_or_item" },
  },
  renforcement: {
    id: "renforcement", label: "Renforcement +X/+Y", symbol: "⬆️",
    desc: "+X/+Y permanent à une autre unité alliée ciblée (une créature peut aussi se le donner à elle-même, ou à toutes les autres).",
    applicable_to: ["creature", "spell"],
    creature: {
      cost: 8, costPerX: 4, se: 3.0, minTier: 1, scalable: true, zone: "Terrain",
      desc: "Donne +X ATK et +Y PV de façon permanente à une autre unité alliée ciblée.",
    },
    spell: { desc: "+X/+Y à une créature alliée ciblée.", params: ["attack", "health"], needsTarget: true, targetType: "friendly_creature" },
  },
  // Renforcement SOUS CONDITION : mêmes deux faces (créature → elle-même,
  // sort → une alliée ciblée), mais le bonus ne tombe que si le plateau du
  // déclencheur est « discipliné » — tous ses coûts de même parité que celui de
  // la carte qui déclenche.
  //
  // Contrairement aux quatre capacités conditionnelles existantes (Pureté,
  // Force des ancêtres, Seuil Sacrificiel, Seuil de colère) ce n'est PAS une
  // aura : la condition est lue une seule fois, au déclenchement, et le gain
  // obtenu est définitif. Elle n'a donc rien à faire dans recalculateAuras, et
  // sa place est dans CURATED_MULTIMODE_IDS auprès de Renforcement.
  //
  // Le coût lu est le coût RÉEL du moment (effectiveManaCost : Concentration,
  // Canalisation, Entraide), pas le coût imprimé — arbitré avec l'auteur. La
  // parité d'une créature en jeu peut donc bouger quand le plateau change,
  // puisqu'Entraide se recalcule sur le plateau courant.
  discipline: {
    id: "discipline", label: "Discipline +X/+Y", symbol: "🎖️",
    desc: "+X/+Y permanent à une autre unité alliée ciblée (une créature peut aussi se le donner à elle-même, ou à toutes les autres). Uniquement si tous les coûts de votre plateau ont la même parité que le sien.",
    applicable_to: ["creature", "spell"],
    creature: {
      // ~⅔ de Renforcement (8 / +4) : même effet, mais sous une condition que
      // le plateau peut rompre à tout moment. À réajuster après essai.
      cost: 5, costPerX: 3, se: 2.5, minTier: 1, scalable: true, zone: "Terrain",
      // Tournure resserrée : la phrase complète dépassait 120 caractères. La
      // variante « elle-même » (target-scope.ts) garde le texte d'origine.
      desc: "Si tous les coûts de votre plateau ont la parité du sien, donne +X/+Y permanent à une autre unité alliée ciblée.",
    },
    spell: {
      desc: "Si toutes vos créatures en jeu ont un coût de même parité que celui de cette action, +X/+Y à une créature alliée ciblée.",
      params: ["attack", "health"], needsTarget: true, targetType: "friendly_creature",
    },
  },
  // SERMENT DU SANG X — +X/+X permanent à chaque BLESSURE que son contrôleur
  // inflige à son propre héros, quel que soit le nombre de points (cf.
  // noterBlessureDeSoi). Réactive pure, sur le plateau seulement. Chiffrée
  // comme Gloire, l'autre gain permanent piloté par un événement : à revoir
  // après essai, sa valeur dépend entièrement du deck qui l'entoure.
  serment_du_sang: {
    id: "serment_du_sang", label: "Serment du sang X", symbol: "🩸",
    desc: "Chaque fois que vous blessez votre propre héros, gagne +X/+X de façon permanente.",
    applicable_to: ["creature"],
    creature: { cost: 11, costPerX: 4, se: 2.5, minTier: 1, scalable: true, zone: "Terrain" },
  },
  // Usurpation : Renforcement MULTIPLIÉ par le nombre de cartes ADVERSES que le
  // contrôleur a jouées depuis la main pendant la partie (Conquête en tête,
  // mais aussi toute carte dont le vrai propriétaire est l'adversaire). Mêmes
  // deux faces et même bénéficiaire réglable que Renforcement / Discipline.
  //
  // Arbitrages de l'auteur (2026-10-30) : uniquement les cartes JOUÉES (une
  // unité prise sur le plateau ne compte pas), tous types, historique de partie
  // (PlayerState.usurpationPlayed, ne redescend jamais), la carte porteuse ne se
  // compte pas elle-même, gain FIGÉ au déclenchement et CUMULATIF d'un
  // déclenchement à l'autre, sans plafond. Pas une aura : sa place est dans
  // CURATED_MULTIMODE_IDS, pas dans recalculateAuras.
  // Lien du sang X : +X/+X permanent à la créature contre X PV de son
  // propriétaire, si le héros reste à 1 PV minimum (sinon rien). Perte directe,
  // automatique, tous déclencheurs. Arbitrages de l'auteur (2026-11-07).
  lien_du_sang: {
    id: "lien_du_sang", label: "Lien du sang X", symbol: "🫀",
    desc: "Gagne +X/+X et vous perdez X PV, si vos PV le permettent.",
    applicable_to: ["creature"],
    creature: {
      cost: 3, costPerX: 3, se: 2.5, minTier: 1, scalable: true, zone: "Terrain",
      desc: "Gagne +X/+X et vous perdez X PV, si vos PV le permettent.",
    },
  },
  // Pacte du Démon X : +X/+X à l'entrée en jeu si un Démon est en main ; ce
  // Démon, tiré au hasard, encaisse ensuite tous les dégâts que subit la
  // porteuse, et le bonus tombe dès qu'il quitte la main. Arbitrages de
  // l'auteur (2026-12-01). Pensée pour l'entrée en jeu ; les autres
  // déclencheurs restent ouverts à l'auteur (un jeton n'a pas d'entrée en jeu),
  // un pacte déjà noué ne se renoue pas.
  pacte_du_demon: {
    id: "pacte_du_demon", label: "Pacte du Démon X", symbol: "⛓️",
    desc: "Si vous avez un Démon en main : +X/+X tant qu'il y reste. Il perd autant de PV que cette unité subit de dégâts.",
    applicable_to: ["creature"],
    creature: {
      cost: 3, costPerX: 3, se: 2.5, minTier: 1, scalable: true, zone: "Terrain",
      desc: "Si vous avez un Démon en main : +X/+X tant qu'il y reste. Il perd autant de PV que cette unité subit de dégâts.",
    },
  },
  usurpation: {
    id: "usurpation", label: "Usurpation +X/+Y", symbol: "⚜️",
    desc: "+X/+Y permanent à une autre unité alliée ciblée par carte adverse que vous avez jouée (ou à elle-même, ou à toutes les autres).",
    applicable_to: ["creature", "spell"],
    creature: {
      // Plus bas que Discipline (5 / +3) : le compteur dépend de cartes
      // adverses jouées, donc de Conquête, et reste à 0 dans un deck qui n'en
      // prend pas. À réajuster après essai en partie.
      cost: 4, costPerX: 3, se: 2.0, minTier: 1, scalable: true, zone: "Terrain",
      desc: "Donne +X/+Y permanent à une autre unité alliée ciblée par carte adverse que vous avez jouée.",
    },
    spell: {
      desc: "+X/+Y à une créature alliée ciblée par carte adverse que vous avez jouée.",
      params: ["attack", "health"], needsTarget: true, targetType: "friendly_creature",
    },
  },
  // Esprit de corps : récompense la répétition. À chaque déclenchement, la
  // créature gagne un point par Esprit de corps que son contrôleur a DÉJÀ
  // déclenché pendant la partie (toutes porteuses, tous déclencheurs) — chaque
  // point tiré au hasard entre +1 ATK et +1 PV.
  //
  // Loyauté, Fierté du clan, Commandement lisent le PLATEAU COURANT. Esprit de
  // corps lit un HISTORIQUE de partie (PlayerState.espritDeCorpsDeclenchements) :
  // le compteur ne redescend jamais, et tuer les porteurs ne le réduit pas.
  //
  // Pas de X paramétrable (arbitré avec l'auteur) : le pas est figé à +1, la
  // montée en puissance vient du NOMBRE de porteurs joués. Le libellé ne
  // contient donc pas « X/Y » et la capacité n'entre ni dans XY_ABILITY_IDS ni
  // dans STAT_PAIR_KEYWORDS — rien à ajouter dans CardEditor.
  //
  // Comme Discipline, ce n'est PAS une aura : le gain est lu et figé au
  // déclenchement. Sa place est donc dans CURATED_MULTIMODE_IDS, pas dans
  // AUTOMATIC_ABILITY_IDS ni dans recalculateAuras.
  //
  // Créature uniquement : le gain se pose sur la porteuse ; un sort n'a ni
  // instance sur le plateau ni déclencheur autre que sa résolution.
  esprit_de_corps: {
    id: "esprit_de_corps", label: "Esprit de corps", symbol: "🫂",
    desc: "Gagne +1 ATK ou +1 PV au hasard par Esprit de corps que vous avez déjà déclenché.",
    applicable_to: ["creature"],
    creature: {
      // Non scalable : la valeur vient du nombre de déclenchements, pas d'un X.
      // Le coût de base reste modeste — le premier déclenchement ne rapporte
      // rien, et la capacité n'a de valeur que répétée.
      // À réajuster après essai en partie.
      cost: 4, costPerX: 0, se: 2.0, minTier: 1, scalable: false, zone: "Terrain",
      desc: "Gagne +1 ATK ou +1 PV au hasard par Esprit de corps que vous avez déjà déclenché.",
    },
  },
  // MUTATION X — activée EN MAIN, à son tour, gratuitement (cf.
  // lib/game/mutation.ts). Deux Découvertes de créatures communes de coût X,
  // toutes factions, puis une capacité choisie sur chacune : la carte garde son
  // identité et ses autres capacités, prend l'ATK et les PV les plus hauts des
  // deux élues, et ajoute les deux capacités. Une seule mutation par carte.
  //
  // Coût FORT par X : la mutante vaut une créature de coût X, quel que soit le
  // coût de la carte. Avec 6/X, une Mutation très au-dessus du coût de la carte
  // dépasse son budget et la forge la refuse. À recalibrer après simulation.
  //
  // Pas de déclencheur en jeu : elle n'agit que par l'action `mutate_card`.
  mutation: {
    id: "mutation", label: "Mutation X", symbol: "🧬",
    desc: "En main : découvrez 2 créatures communes de coût X. Prend leurs meilleures ATK et PV et 1 capacité de chacune.",
    applicable_to: ["creature"],
    creature: {
      cost: 6, costPerX: 6, se: 3.0, minTier: 2, scalable: true, zone: "Main",
      desc: "En main : découvrez 2 créatures communes de coût X. Prend leurs meilleures ATK et PV et 1 capacité de chacune.",
    },
  },
  // INFESTATION X — à son déclenchement, X copies de la porteuse (état actuel)
  // sont mélangées au deck du contrôleur. Une copie PIOCHÉE est invoquée
  // d'office (détruite si le plateau est plein) et remplacée par une autre
  // pioche, comme Cycle éternel. Les copies gardent Infestation : boule de
  // neige voulue, bornée par INFESTATION_DECK_CAP. Coût à recalibrer.
  infestation: {
    id: "infestation", label: "Infestation X", symbol: "🪳",
    desc: "Mélange X copies de cette unité dans votre deck. Piochée, une copie est invoquée et vous piochez une autre carte.",
    applicable_to: ["creature"],
    creature: {
      cost: 3, costPerX: 4, se: 2.5, minTier: 1, scalable: true, zone: "Mixte",
      desc: "Mélange X copies de cette unité dans votre deck. Piochée, une copie est invoquée et vous piochez une autre carte.",
    },
  },
  affaiblissement: {
    id: "affaiblissement", label: "Affaiblissement -X/-Y", symbol: "🔻",
    desc: "Donne -X ATK et -Y PV à une créature ennemie ciblée",
    applicable_to: ["creature", "spell"],
    creature: {
      cost: 14, costPerX: 5, se: 3.5, minTier: 2, scalable: true, zone: "Terrain",
      desc: "Donne -X ATK et -Y PV à une créature ennemie ciblée.",
    },
    spell: {
      desc: "Donne -X ATK et -Y PV à une créature ennemie ciblée.",
      params: ["attack", "health"], needsTarget: true, targetType: "enemy_creature",
    },
  },
  guerison: {
    id: "guerison", label: "Guérison X", symbol: "💚",
    desc: "Restaure X PV à une unité alliée ou à votre héros",
    applicable_to: ["creature", "spell"],
    // Camp ALLIÉ seulement, sous ses deux formes (arbitrage 2026-10-27) : une
    // unité alliée ou le héros allié ; « A » = toutes les unités alliées ET le
    // héros allié. Forme créature : « S » pour se soigner elle-même.
    creature: {
      cost: 3, costPerX: 2, se: 1.5, minTier: 1, scalable: true, zone: "Terrain",
      desc: "Restaure X PV à une autre unité alliée ciblée ou à votre héros.",
    },
    spell: { params: ["amount"], needsTarget: true, targetType: "friendly_any" },
  },
  seconde_vie: {
    id: "seconde_vie", label: "Seconde vie X", symbol: "🕰️",
    desc: "Peut être jouée depuis votre cimetière pour X mana. Elle perd alors Seconde vie.",
    applicable_to: ["creature", "spell"],
    creature: { cost: 14, costPerX: -2, se: 3.5, minTier: 2, scalable: true, zone: "Cimetière" },
    // Côté sort, même règle : une fois résolu, le sort retourne au cimetière
    // SANS Seconde vie — il ne se relance qu'une fois. Marqueur inerte à la
    // résolution : la capacité vit dans playCard (zone source + coût), pas dans
    // resolveSpellKeywords, qui n'a aucun `case` pour elle.
    spell: {
      params: ["amount"], needsTarget: false,
      desc: "Peut être jouée depuis votre cimetière pour X mana. Elle perd alors Seconde vie.",
    },
  },
  incineration: {
    id: "incineration", label: "Incinération X", symbol: "🧨",
    desc: "Remet X cartes au hasard du cimetière ciblé sous le deck de son propriétaire, dans un ordre aléatoire.",
    applicable_to: ["creature", "spell"],
    creature: {
      cost: 8, costPerX: 3, se: 2.5, minTier: 1, scalable: true, zone: "Cimetière",
      desc: "Remet X cartes au hasard du cimetière ciblé sous le deck de son propriétaire.",
    },
    spell: {
      desc: "Remet X cartes au hasard du cimetière ciblé sous le deck de son propriétaire",
      params: ["amount"], needsTarget: true, targetType: "any",
    },
  },
  // ENTERREMENT X — miroir d'Incinération : les X premières cartes du deck du
  // joueur VISÉ (héros cliqué ; adversaire sans choix possible) partent dans son
  // cimetière. Chaque carte manquante inflige la fatigue au héros visé. Aucun
  // effet à l'arrivée (pas de râle). Coût à recalibrer.
  enterrement: {
    id: "enterrement", label: "Enterrement X", symbol: "⚰️",
    desc: "Place les X premières cartes du deck du joueur ciblé dans son cimetière (fatigue par carte manquante).",
    applicable_to: ["creature", "spell"],
    creature: {
      cost: 3, costPerX: 2, se: 2.0, minTier: 1, scalable: true, zone: "Cimetière",
      desc: "Place les X premières cartes du deck du joueur ciblé dans son cimetière (fatigue par carte manquante).",
    },
    spell: {
      desc: "Place les X premières cartes du deck du joueur ciblé dans son cimetière",
      params: ["amount"], needsTarget: true, targetType: "any",
    },
  },
  devoration: {
    id: "devoration", label: "Dévoration X", symbol: "🦷",
    desc: "Détruit une unité ciblée de coût ≤ X ; cette créature gagne définitivement son ATK et ses PV.",
    applicable_to: ["creature"],
    // X = coût maximum de CHAQUE unité dévorée (2026-12-20) ; vide ⇒ tout coût
    // (cf. COUT_OPTIONNEL), compté X = 10 au barème : 13 + 9 × 1 = 22, l'ancien
    // prix fixe. Les cartes d'avant le X restent donc sans plafond, au même prix.
    creature: { cost: 13, costPerX: 1, se: 5.0, minTier: 3, scalable: true, zone: "Terrain" },
  },
  creuser: {
    id: "creuser", label: "Creuser X", symbol: "⛏️",
    desc: "Regardez les X cartes du DESSOUS de votre deck ; placez-en une sur le dessus.",
    applicable_to: ["creature", "spell"],
    creature: {
      cost: 9, costPerX: 2, se: 2.5, minTier: 1, scalable: true, zone: "Mixte",
      desc: "Regardez les X cartes du dessous de votre deck ; placez-en une sur le dessus.",
    },
    spell: {
      desc: "Regardez les X cartes du dessous de votre deck ; placez-en une sur le dessus",
      params: ["amount"], needsTarget: false,
    },
  },
  // PRÉSAGE : révèle les 3 premières cartes du deck DANS LE DÉSORDRE ; le joueur
  // désigne celle qu'il croit être réellement au sommet. S'il vise juste, elle
  // part dans sa main. Puis tout retourne au deck, qui est remélangé en entier.
  //
  // Ce n'est PAS une loterie, et c'est tout le dessein : l'affichage mélangé ne
  // dit rien, mais le joueur sait ce qu'il a préparé. Une Divination jouée juste
  // avant a remonté une carte CHOISIE sur le dessus, un Creuser en a ramené une
  // du fond — il la reconnaît alors parmi les trois et gagne à coup sûr. Présage
  // est la carte de récompense des decks qui manipulent leur pioche : 1 chance
  // sur 3 sans préparation, une certitude avec.
  //
  // Le remélange final ne contredit pas cet objectif : il a lieu APRÈS que
  // Présage ait pris sa carte. Ce qu'il empêche, c'est d'enchaîner une seconde
  // préparation derrière — et il efface une Divination posée pour le tour
  // suivant. C'est le prix du pouvoir, assumé par l'auteur.
  //
  // Pas de paramètre X : « 3 » est figé, le libellé ne porte donc pas de suffixe
  // et la capacité n'entre pas dans XY_ABILITY_IDS.
  presage: {
    id: "presage", label: "Présage", symbol: "🌙",
    desc: "Révèle 3 cartes du dessus dans le désordre ; désignez celle du sommet pour la prendre en main, puis mélangez le deck.",
    applicable_to: ["creature", "spell"],
    creature: {
      // Repère de calibrage : Traque du destin, qui donne une carte À COUP SÛR,
      // coûte 11 / se 3.0. Présage ne la donne qu'une fois sur trois sans
      // préparation — mais à coup sûr avec. À réajuster après essai en partie.
      cost: 7, costPerX: 0, se: 2.0, minTier: 1, scalable: false, zone: "Deck",
    },
    spell: {
      desc: "Révèle 3 cartes du dessus dans le désordre ; désignez celle du sommet pour la prendre en main, puis mélangez le deck.",
      params: [], needsTarget: false,
    },
  },
  // APPRENTISSAGE X : la créature retire un sort de coût imprimé ≤ X de la main
  // et le MÉMORISE. Le sort devient un pouvoir activable — elle peut le relancer
  // autant de fois qu'elle peut s'engager, SANS MANA (2026-10-20) ; les coûts
  // additionnels restent dus, sinon X, qui ne borne que le mana, ne bornerait
  // plus rien. Coûts impayables ⇒ activation refusée. X vide ⇒ tout coût.
  //
  // C'est la première capacité du jeu qui rend une carte RÉPÉTABLE, d'où trois
  // garde-fous arbitrés avec l'auteur :
  //   · un seul sort, définitif — les déclenchements suivants ne demandent rien ;
  //   · le sort n'existe QUE tant que la créature est sur le plateau (mort,
  //     retour en main, Silence ⇒ oubli). La tuer détruit donc DEUX cartes ;
  //   · la pastille est publique : l'adversaire sait quoi tuer en priorité, ce
  //     qui donne son sens au garde-fou précédent.
  //
  // Déclencheurs restreints aux modes « sur plateau » (CURATED_ONBOARD_ONLY_IDS) :
  // apprendre en mourant ou depuis la main donnerait un pouvoir que la créature
  // ne pourra jamais activer.
  apprentissage: {
    id: "apprentissage", label: "Apprentissage X", symbol: "📖",
    desc: "Retire une action de coût ≤ X de votre main et la mémorise : la créature peut la jouer sans payer de mana.",
    applicable_to: ["creature"],
    creature: {
      // Un sort de coût ≤ X OFFERT à chaque engagement : ~X mana par tour, d'où
      // une pente forte. 8 + 4/X (X = 3 → 16, X vide ≈ X 10 → 44) ; l'ancien
      // forfait de 12 valait pour un sort PAYÉ. À réajuster après essai.
      cost: 8, costPerX: 4, se: 3.0, minTier: 2, scalable: true, zone: "Mixte",
    },
  },
  retour_differe: {
    id: "retour_differe", label: "Retour différé X", symbol: "🌀",
    desc: "Place l'unité ciblée de coût ≤ X sous le deck de son propriétaire.",
    applicable_to: ["creature", "spell"],
    creature: {
      // X = coût maximum de la cible ; vide ⇒ tout coût : 7 + 9 × 1 = 16.
      cost: 7, costPerX: 1, se: 4.0, minTier: 2, scalable: true, zone: "Terrain",
      desc: "Place l'unité ciblée de coût ≤ X sous le deck de son propriétaire.",
    },
    spell: {
      desc: "Place l'unité ou l'objet ciblé de coût ≤ X sous le deck de son propriétaire",
      params: ["amount"], needsTarget: true, targetType: "any_creature_or_item",
    },
  },
  epargne: {
    id: "epargne", label: "Épargne X", symbol: "🪙",
    desc: "Ajoute X à votre compteur d'Épargne (maximum 8).",
    applicable_to: ["creature", "spell"],
    creature: {
      cost: 7, costPerX: 4, se: 2.0, minTier: 1, scalable: true, zone: "Terrain",
      desc: "Ajoute X à votre compteur d'Épargne (maximum 8).",
    },
    spell: {
      desc: "Ajoute X à votre compteur d'Épargne (maximum 8)",
      params: ["amount"], needsTarget: false,
    },
  },
  foi: {
    id: "foi", label: "Foi X", symbol: "✨",
    desc: "Ajoute X à votre Foi (max. 10). Dépense : découvrez 1 carte parmi 3 du deck de coût ≤ Foi, seul ce coût est retiré.",
    applicable_to: ["creature", "spell"],
    creature: {
      cost: 7, costPerX: 4, se: 2.0, minTier: 1, scalable: true, zone: "Terrain",
      desc: "Ajoute X à votre Foi (max. 10). Dépense : découvrez 1 carte parmi 3 du deck de coût ≤ Foi, seul ce coût est retiré.",
    },
    spell: {
      desc: "Ajoute X à votre Foi (max. 10). Dépense : découvrez 1 carte parmi 3 du deck de coût ≤ Foi, seul ce coût est retiré",
      params: ["amount"], needsTarget: false,
    },
  },
  conquete: {
    id: "conquete", label: "Conquête X", symbol: "🚩",
    desc: "Ajoute X à votre Conquête (palier 3). Au palier : prenez en main 1 carte parmi 3 du deck adverse, compteur remis à 0.",
    applicable_to: ["creature", "spell"],
    creature: {
      cost: 8, costPerX: 5, se: 2.2, minTier: 1, scalable: true, zone: "Terrain",
      desc: "Ajoute X à votre Conquête (palier 3). Au palier : prenez en main 1 carte parmi 3 du deck adverse, compteur remis à 0.",
    },
    spell: {
      desc: "Ajoute X à votre Conquête (palier 3). Au palier : prenez en main 1 carte parmi 3 du deck adverse, compteur remis à 0",
      params: ["amount"], needsTarget: false,
    },
  },
  // Quatrième compteur, le seul SANS dépense : le palier se règle tout seul.
  // Barème calé sur Inspiration 1 (14 points = une carte tout de suite) :
  // Exploration 3 vaut exactement une pioche garantie, donc 2 + 4 × 3 = 14 ;
  // en dessous, on paie une fraction de carte (6 puis 10).
  exploration: {
    id: "exploration", label: "Exploration X", symbol: "🧭",
    desc: "Ajoute X à votre Exploration. Chaque fois qu'elle atteint 3 : piochez une carte et retirez 3 (le reste est conservé).",
    applicable_to: ["creature", "spell"],
    creature: {
      cost: 2, costPerX: 4, se: 1.5, minTier: 1, scalable: true, zone: "Terrain",
      desc: "Ajoute X à votre Exploration. Chaque fois qu'elle atteint 3 : piochez une carte et retirez 3 (le reste est conservé).",
    },
    spell: {
      desc: "Ajoute X à votre Exploration. Chaque fois qu'elle atteint 3 : piochez une carte et retirez 3 (le reste est conservé)",
      params: ["amount"], needsTarget: false,
    },
  },
  // INVENTION : construit pièce par pièce une MACHINE propre au joueur
  // (cf. machine.ts). X/Y = +ATQ/+PV ; la capacité ajoutée vit dans les
  // champs grant* de l'instance. Barème calé sur Renforcement +X/+Y — la
  // valeur est différée (il faut encore prendre puis jouer la machine).
  invention: {
    id: "invention", label: "Invention +X/+Y", symbol: "⚙️",
    desc: "Ajoute +X/+Y{machine_part} à votre machine (0/1 au départ, 1 mana par Invention, 6 au plus).",
    applicable_to: ["creature", "spell"],
    creature: {
      cost: 6, costPerX: 3, se: 2.0, minTier: 1, scalable: true, zone: "Terrain",
      desc: "Ajoute +X/+Y{machine_part} à votre machine (0/1 au départ, 1 mana par Invention, 6 au plus).",
    },
    spell: {
      desc: "Ajoute +X/+Y{machine_part} à votre machine (0/1 au départ, 1 mana par Invention, 6 au plus)",
      params: ["attack", "health"], needsTarget: false,
    },
  },
  inspiration: {
    id: "inspiration", label: "Inspiration X", symbol: "📖",
    desc: "Piochez X cartes.",
    applicable_to: ["creature", "spell"],
    creature: {
      cost: 9, costPerX: 5, se: 2.5, minTier: 2, scalable: true, zone: "Main",
      desc: "Piochez X cartes.",
    },
    spell: {
      desc: "Piochez X cartes",
      params: ["amount"], needsTarget: false,
    },
  },
  remontee: {
    id: "remontee", label: "Remontée X", symbol: "🔼",
    desc: "Renvoie X unité(s) ciblée(s) dans la main de leur propriétaire d'origine.",
    applicable_to: ["creature", "spell"],
    creature: {
      // X = nombre d'unités renvoyées (alliées ou adverses). X = 1 : l'ancien
      // forfait (cf. KEYWORD_DEFAULT_X) ; chaque unité de plus coûte 10.
      cost: 14, costPerX: 10, se: 4.0, minTier: 3, scalable: true, zone: "Terrain",
      desc: "Renvoie X unité(s) ciblée(s) dans la main de leur propriétaire d'origine.",
    },
    spell: {
      desc: "Renvoie X unité(s) ou objet(s) ciblé(s) dans la main de leur propriétaire d'origine.",
      params: ["amount"], needsTarget: true, targetType: "any_creature_or_item",
    },
  },
  entrainement: {
    id: "entrainement", label: "Entrainement X", symbol: "🏋️",
    desc: "+X/+X à vos créatures {faction_de} en main.",
    applicable_to: ["creature", "spell"],
    creature: {
      cost: 18, costPerX: 8, se: 4.0, minTier: 3, scalable: true, zone: "Main",
      desc: "+X/+X à vos créatures {faction_de} en main.",
    },
    spell: {
      desc: "+X/+X à vos créatures {faction_de} en main.",
      params: ["amount"], needsTarget: false,
    },
  },
  fortifier: {
    id: "fortifier", label: "Fortifier +X/+Y", symbol: "🛠️",
    desc: "La première créature de votre deck en partant du dessus gagne +X ATK et +Y PV de façon permanente.",
    applicable_to: ["creature", "spell"],
    creature: {
      // AJUSTABLE — calibrage initial : ~75 % de Renforcement (8/4/3.0), car
      // l'effet est différé (la cible est dans le deck, peut ne jamais être
      // piochée), non choisi, et perdu si le deck n'a plus de créature.
      cost: 6, costPerX: 3, se: 2.5, minTier: 1, scalable: true, zone: "Deck",
      desc: "La première créature de votre deck en partant du dessus gagne +X ATK et +Y PV de façon permanente.",
    },
    spell: {
      desc: "La première créature de votre deck en partant du dessus gagne +X ATK et +Y PV de façon permanente.",
      params: ["attack", "health"], needsTarget: false,
    },
  },
  preincanter: {
    id: "preincanter", label: "Préincanter X", symbol: "🕯️",
    desc: "La première action de votre deck en partant du dessus coûte X mana de moins (son coût ne peut pas descendre sous 1), de façon permanente.",
    applicable_to: ["creature", "spell"],
    creature: {
      // AJUSTABLE — calé sous Épargne X (7/4/2.0) : mana différé (il faut
      // piocher le sort), one-shot, et écrêté pour que le coût reste ≥ 1.
      cost: 6, costPerX: 3, se: 2.0, minTier: 1, scalable: true, zone: "Deck",
      desc: "La première action de votre deck en partant du dessus coûte X mana de moins (minimum 1), de façon permanente.",
    },
    spell: {
      desc: "La première action de votre deck en partant du dessus coûte X mana de moins (minimum 1), de façon permanente.",
      params: ["amount"], needsTarget: false,
    },
  },
  concentration: {
    id: "concentration", label: "Concentration X", symbol: "🎯",
    desc: "Chaque action en main devient une action au hasard de coût +X, réduite de X (toutes factions).",
    applicable_to: ["creature", "spell"],
    creature: {
      cost: 12, costPerX: 6, se: 3.5, minTier: 3, scalable: true, zone: "Main",
      desc: "Chaque action en main devient une action au hasard de coût +X, réduite de X (toutes factions).",
    },
    spell: {
      desc: "Chaque action en main devient une action au hasard de coût +X, réduite de X (toutes factions).",
      params: ["amount"], needsTarget: false,
    },
  },
  invocations_multiples: {
    id: "invocations_multiples", label: "Invocations multiples", symbol: "📣✨",
    desc: "Invoque {invocations}.",
    applicable_to: ["creature", "spell"],
    creature: {
      // Même famille de coût qu'Invocation X, majoré : plusieurs corps d'un coup,
      // chacun à un palier choisi. `costPerX` reste nul, le prix réel dépend des
      // coûts listés (à ajuster à l'usage).
      cost: 16, costPerX: 0, se: 4.5, minTier: 3, scalable: false, zone: "Terrain",
      desc: "Invoque {invocations}.",
    },
    spell: { params: [], needsTarget: false },
  },
  invocation_multiple: {
    id: "invocation_multiple", label: "Convocations multiples", symbol: "📣📣",
    desc: "Crée {tokens}.",
    applicable_to: ["creature", "spell"],
    creature: {
      id: "convocations_multiples",
      cost: 12, costPerX: 0, se: 4.0, minTier: 2, scalable: false, zone: "Terrain",
      desc: "Crée {tokens}.",
    },
    spell: { params: [], needsTarget: false },
  },
  // Canon X : tout sur UNE unité ennemie au hasard. Moins de contrôle
  // qu'Impact (au choix, héros compris), d'où un coût plus bas. Deux faces,
  // comme Tempête : créature (préréglage composé canonPreset) et action (mot-clé
  // de sort, sans cible à désigner). Un effet composé de même forme est nommé
  // Canon par composedIcon. Arbitrages de l'auteur (2026-10-30) : Ombre et
  // Invisible touchables (le hasard ne cible pas), rien sans unité ennemie.
  canon: {
    id: "canon", label: "Canon X", symbol: "💣",
    desc: "Inflige X dégâts à une unité ennemie au hasard.",
    applicable_to: ["creature", "spell"],
    creature: {
      cost: 4, costPerX: 3, se: 2.5, minTier: 1, scalable: true, zone: "Terrain",
      desc: "Inflige X dégâts à une unité ennemie au hasard.",
    },
    spell: { params: ["amount"], needsTarget: false },
  },
  tempete: {
    id: "tempete", label: "Tempête X", symbol: "🌩️",
    desc: "Inflige X dégâts répartis aléatoirement entre les unités ennemies.",
    applicable_to: ["creature", "spell"],
    creature: {
      cost: 10, costPerX: 4, se: 3.5, minTier: 2, scalable: true, zone: "Terrain",
      desc: "Inflige X dégâts répartis aléatoirement entre les unités ennemies.",
    },
    spell: { params: ["amount"], needsTarget: false },
  },
  cataclysme: {
    id: "cataclysme", label: "Cataclysme X", symbol: "☄️",
    desc: "Inflige X dégâts à toutes les créatures (alliées ET ennemies).",
    applicable_to: ["creature", "spell"],
    creature: {
      cost: 11, costPerX: 4, se: 3.5, minTier: 2, scalable: true, zone: "Terrain",
      desc: "Inflige X dégâts à toutes les créatures (alliées ET ennemies).",
    },
    spell: { params: ["amount"], needsTarget: false },
  },
  // ESPIONNAGE (2026-12-20) : révèle TOUTE la main adverse au déclenchement.
  // Instantané — les cartes piochées ensuite restent cachées — et chaque carte
  // révélée le reste tant qu'elle est en main (cf. CardInstance.revelee).
  // Information pure, d'où un coût bas ; le barème majore déjà les
  // déclencheurs répétitifs (début / fin de tour).
  espionnage: {
    id: "espionnage", label: "Espionnage", symbol: "🕵️",
    desc: "Révèle la main adverse ; ces cartes restent visibles tant qu'elles sont en main.",
    applicable_to: ["creature", "spell"],
    creature: { cost: 4, costPerX: 0, se: 1.0, minTier: 1, scalable: false, zone: "Main" },
    spell: {
      desc: "Révèle la main adverse ; ces cartes restent visibles tant qu'elles sont en main.",
      params: [], needsTarget: false,
    },
  },
  afflux: {
    id: "afflux", label: "Afflux X", symbol: "💎",
    desc: "Gagnez X mana ce tour",
    applicable_to: ["creature", "spell"],
    // Forme créature : même gain, à l'entrée en jeu par défaut, ou sur tout
    // déclencheur curé (tap, mort, retour, fin de tour, attaque, pioche —
    // CURATED_MULTIMODE_IDS). Calibrage de DÉPART : sous Inspiration (9/+5),
    // un mana ne valant pas une carte ; à réajuster après essai.
    creature: {
      cost: 6, costPerX: 4, se: 2.0, minTier: 1, scalable: true, zone: "Terrain",
      desc: "Gagnez X mana ce tour.",
    },
    spell: { params: ["amount"], needsTarget: false },
  },
  // NEUTRALISATION : tant que la porteuse est en jeu, la capacité choisie par
  // l'auteur (`grantAbilityId`) est muette chez l'ennemie ciblée à l'entrée, ou
  // chez toutes les ennemies (portée « toutes », aura continue). Mise en œuvre
  // par retrait de la vue `card`, cf. lib/game/neutralisation.ts. Son icône est
  // celle de la capacité visée, barrée.
  neutralisation: {
    id: "neutralisation", label: "Neutralisation", symbol: "🚷",
    desc: "Tant qu'elle est en jeu, l'unité ennemie ciblée est paralysée et ses capacités sont sans effet.",
    applicable_to: ["creature"],
    // Refonte 2026-11-15 : paralysie + TOUTES les capacités muettes (avant :
    // une capacité choisie, 12 points). Prix relevé en conséquence.
    creature: { cost: 20, costPerX: 0, se: 4.5, minTier: 3, scalable: false, zone: "Terrain" },
  },
  conferer: {
    id: "conferer", label: "Conférer", symbol: "✋",
    desc: "Confère {ability} {scope}.",
    applicable_to: ["creature"],
    creature: { cost: 8, costPerX: 0, se: 2.0, minTier: 2, scalable: false, zone: "Terrain" },
  },
  declenchement: {
    id: "declenchement", label: "Déclenchement", symbol: "🔂",
    desc: "Rejoue une fois les effets composés de vos autres alliés (entrée / mort / fin de tour / retour).",
    applicable_to: ["creature"],
    creature: { cost: 8, costPerX: 0, se: 2.0, minTier: 3, scalable: false, zone: "Terrain" },
  },
  compagnons: {
    id: "compagnons", label: "Compagnons", symbol: "🐾",
    desc: "Mélange ses compagnons (cartes liées, choisies à la création) dans votre deck, puis remélange le deck. Une seule fois.",
    applicable_to: ["creature", "spell"],
    // `costPerX` non nul mais scalable:false — le X n'est pas saisi par
    // l'auteur, c'est le NOMBRE de cartes liées ; le budget de la forge le
    // dérive de la liste (cf. manualBudgetUsed dans CardForge). minTier 2 :
    // comme les autres capacités à donnée annexe non stockable sur un token
    // (TOKEN_UNSUPPORTED_IDS), le palier ≤1 exigerait l'authorabilité token.
    creature: { cost: 8, costPerX: 3, se: 2.0, minTier: 2, scalable: false, zone: "Deck" },
    spell: { params: [], needsTarget: false },
  },
  tuteur: {
    id: "tuteur", label: "Tuteur", symbol: "🎓",
    desc: "Ajoute à votre main les cartes désignées à la création (une même carte peut l'être plusieurs fois).",
    applicable_to: ["creature", "spell"],
    // Même annexe que Compagnons (liste de cartes liées, X = nombre de cartes,
    // dérivé par la forge) mais la carte arrive EN MAIN au lieu du deck : plus
    // fort, d'où un coût de base et un costPerX supérieurs. minTier 2 pour la
    // même raison que Compagnons (annexe non stockable sur un token).
    creature: { cost: 10, costPerX: 4, se: 2.5, minTier: 2, scalable: false, zone: "Main" },
    spell: { params: [], needsTarget: false },
  },
};

// ─── Derived views ──────────────────────────────────────────────────────────
// Existing call sites import KEYWORDS from card-engine/constants and
// SPELL_KEYWORDS from spell-keywords. Both files re-export from the views
// below so engine code (`hasKw`, `resolveSpellKeywords`), the forge UI, and
// any downstream tooling continue to work without changes.

export const KEYWORDS: Record<string, {
  cost: number;
  costPerX: number;
  se: number;
  minTier: number;
  scalable: boolean;
  zone: KeywordZone;
  desc: string;
}> = (() => {
  const out: Record<string, {
    cost: number; costPerX: number; se: number; minTier: number;
    scalable: boolean; zone: KeywordZone; desc: string;
  }> = {};
  for (const a of Object.values(ABILITIES)) {
    if (!a.creature) continue;
    const label = a.creature.label ?? a.label;
    out[label] = {
      cost: a.creature.cost,
      costPerX: a.creature.costPerX,
      se: a.creature.se,
      minTier: a.creature.minTier,
      scalable: a.creature.scalable,
      zone: a.creature.zone,
      desc: a.creature.desc ?? a.desc,
    };
  }
  return out;
})();

// Descriptions créature indexées par ID MOTEUR (et non par libellé). KEYWORDS
// est keyé par le libellé forge (`creature.label ?? label`), qui peut diverger
// du libellé d'affichage de KEYWORD_LABELS — c'était le cas d'`entraide`
// ("Entraide (Race)" vs "Entraide"), dont la description ne se résolvait ni au
// runtime ni dans le générateur de vocab. Passer par l'id supprime ce couplage.
export const KEYWORD_DESC_BY_ID: Record<string, string> = (() => {
  const out: Record<string, string> = {};
  for (const a of Object.values(ABILITIES)) {
    if (!a.creature) continue;
    const desc = a.creature.desc ?? a.desc;
    if (desc) out[a.creature.id ?? a.id] = desc;
  }
  return out;
})();

// Reverse map : libellé FR côté créature (la clé de KEYWORDS, ce que la forge
// stocke dans manualKeywords) → id moteur du mot-clé. Dérivé de la MÊME source
// qu'KEYWORDS pour rester exhaustif automatiquement — évite qu'un nouveau
// mot-clé (ex. Entrainement) soit ajouté à KEYWORDS/au picker mais oublié dans
// la table de mapping de sauvegarde de la forge (bug : pouvoir non sauvegardé à
// la création alors qu'il fonctionne à l'édition).
export const CREATURE_LABEL_TO_ENGINE_ID: Record<string, string> = (() => {
  const out: Record<string, string> = {};
  for (const a of Object.values(ABILITIES)) {
    if (!a.creature) continue;
    const label = a.creature.label ?? a.label;
    out[label] = a.creature.id ?? a.id;
  }
  return out;
})();

export interface DerivedSpellKeywordDef {
  label: string;
  symbol: string;
  desc: string;
  params: ("amount" | "attack" | "health" | "duration")[];
  needsTarget: boolean;
  targetType?: SpellTargetType;
}

/** Capacités dont le X peut être « tiré au hasard entre 1 et X » à chaque
 *  déclenchement (drapeau `randomX` sur l'instance). Réservé aux capacités dont
 *  le X EST un coût de carte — les trois Sélections et Faveur : la borne de
 *  tirage y est naturelle (« une carte de coût 1 à X »), là où le X d'un
 *  Renforcement ou d'un Cataclysme ne désigne aucun coût.
 *  Une seule liste pour la forge, l'éditeur et le moteur. */
/** X IMPLICITE d'une capacité scalable dont la carte ne déclare aucune valeur.
 *
 *  Ces entrées existent parce qu'une capacité FORFAITAIRE est devenue scalable
 *  après coup : les cartes d'avant ne portent aucun X, et sans valeur implicite
 *  elles changeraient de puissance du jour au lendemain. Le défaut est donc
 *  exactement l'ancien forfait.
 *
 *  Une SEULE table, lue par le moteur ET par le rendu du libellé, pour une
 *  raison vécue : le moteur se contentait d'un littéral dans son résolveur,
 *  mais `applyKeywordValueToLabel` n'avait rien à substituer et peignait le
 *  libellé BRUT — une carte sans X affichait « Régénération X », la lettre
 *  comprise. Les deux doivent lire le même nombre, sinon la carte ment sur ce
 *  qu'elle fait.
 *
 *  Conséquence voulue : aucune migration de données n'est nécessaire pour
 *  rendre une capacité scalable. Renseigner l'ancien forfait ici suffit. */
export const KEYWORD_DEFAULT_X: Readonly<Record<string, number>> = {
  // Aura de faction, forfaitaire à +1/+1 jusqu'au 2026-09-19.
  commandement: 1,
  // Malus d'ATK de l'aura, forfaitaire à 1 jusqu'au 2026-11-07.
  terreur: 1,
  // PV rendus au début du tour, forfaitaires à 2 jusqu'au 2026-09-19.
  regeneration: 2,
  // Nombre d'unités renvoyées, forfaitaire à 1 jusqu'au 2026-11-15.
  remontee: 1,
  // Bonus d'arrivée des unités du clan, forfaitaire à +1/+1 jusqu'au 2026-12-08.
  fierte_du_clan: 1,
};

export const RANDOM_X_ABILITY_IDS: ReadonlySet<string> = new Set(["selection", "selection_magique", "renfort_royal", "faveur", "tresor"]);

export const SPELL_KEYWORDS: Record<SpellKeywordId, DerivedSpellKeywordDef> = (() => {
  const out: Partial<Record<SpellKeywordId, DerivedSpellKeywordDef>> = {};
  for (const a of Object.values(ABILITIES)) {
    if (!a.spell) continue;
    out[a.id as SpellKeywordId] = {
      label: a.spell.label ?? a.label,
      symbol: a.symbol,
      desc: a.spell.desc ?? a.desc,
      params: a.spell.params,
      needsTarget: a.spell.needsTarget,
      targetType: a.spell.targetType,
    };
  }
  return out as Record<SpellKeywordId, DerivedSpellKeywordDef>;
})();

// ─── Selectors for UI consumers ────────────────────────────────────────────

/** All abilities that can appear on a creature (sorted by FR creature label). */
export const CREATURE_ABILITIES: AbilityDef[] = Object.values(ABILITIES)
  .filter((a) => a.applicable_to.includes("creature"))
  .sort((a, b) => (a.creature?.label ?? a.label).localeCompare(b.creature?.label ?? b.label, "fr"));

/** All abilities that can appear on a spell (sorted by FR spell label). */
export const SPELL_ABILITIES: AbilityDef[] = Object.values(ABILITIES)
  .filter((a) => a.applicable_to.includes("spell"))
  .sort((a, b) => (a.spell?.label ?? a.label).localeCompare(b.spell?.label ?? b.label, "fr"));

/** Abilities that exist in BOTH contexts. Used by the forge picker to flag them. */
export const POLYMORPHIC_ABILITIES: AbilityDef[] = Object.values(ABILITIES)
  .filter((a) => a.applicable_to.length > 1)
  .sort((a, b) => a.label.localeCompare(b.label, "fr"));

// ─── Icon lookup keys ──────────────────────────────────────────────────────
//
// In-game, GameCard / HandCard / etc. pass these keys to <KeywordIcon>:
//  - creature side: the snake_case id stored in `card.keywords[]`
//    (which is the engine's `Keyword` enum, not necessarily the registry id)
//  - spell side:    `spell_${spell_keyword.id}`
//
// `POLYMORPHIC_ICON_KEY_FALLBACK` lets the icon store transparently resolve
// either side to whichever sibling has an uploaded icon. Useful when an
// admin uploaded the icon under one key only (e.g. before the registry
// merge) — both contexts now show the same image.
export const POLYMORPHIC_ICON_KEY_FALLBACK: Record<string, string> = (() => {
  const out: Record<string, string> = {};
  for (const a of Object.values(ABILITIES)) {
    if (a.applicable_to.length < 2) continue;
    const creatureKey = a.creature?.id ?? a.id;
    const spellKey = `spell_${a.id}`;
    out[creatureKey] = spellKey;
    out[spellKey] = creatureKey;
  }
  return out;
})();

/** Returns the icon-store keys to write a polymorphic ability's icon under. */
export function abilityIconKeys(a: AbilityDef): { host: AbilityHost; key: string }[] {
  return a.applicable_to.map((host) => ({
    host,
    key: host === "spell" ? `spell_${a.id}` : a.creature?.id ?? a.id,
  }));
}

// ─── Polymorphic engine-id pairs ────────────────────────────────────────────
//
// For each ability that lives on both sides, the snake_case id stored in
// `card.keywords[]` (creature side) paired with the id used in
// `card.spell_keywords[].id` (spell side). Used by render layers to dedup
// rows when a card legacy-carries both sides of the same concept (e.g.
// authored before the registry merge).
export const POLYMORPHIC_PAIRS: {
  creatureId: string;
  creatureLabel: string;
  spellId: string;
}[] = Object.values(ABILITIES)
  .filter((a) => a.applicable_to.length > 1)
  .map((a) => ({
    creatureId: a.creature?.id ?? a.id,
    creatureLabel: a.creature?.label ?? a.label,
    spellId: a.id,
  }));

/** True when `creatureKw` is the creature side of a polymorphic ability whose
 *  spell side is also present on the same card — caller should skip the
 *  creature row to avoid a visible duplicate.
 *
 *  `creatureKw` accepts either the snake_case engine id (in-game cards,
 *  card.keywords stores ids) or the FR label (forge author state).
 *
 *  EXCEPTION — le don DÉLIBÉRÉ. Une action peut vouloir les deux à la fois :
 *  appliquer Renforcement +2/+2 ET conférer « Renforcement +3/+0, à la
 *  blessure ». Le déclencheur choisi pour la receveuse (`grantMode`) est la
 *  marque de ce don voulu : les doublons hérités n'en portent jamais. Sans
 *  cette exception, le don était avalé en silence, à l'écran comme en partie. */
export function isCreatureKwShadowedBySpell(
  creatureKw: string,
  spellKws: { id: string }[] | null | undefined,
  instances?: { id: string; grantMode?: unknown }[] | null,
): boolean {
  if (!spellKws?.length) return false;
  if (instances?.some((k) => k.id === creatureKw && k.grantMode)) return false;
  const pair = POLYMORPHIC_PAIRS.find(
    (p) => p.creatureId === creatureKw || p.creatureLabel === creatureKw,
  );
  if (!pair) return false;
  return spellKws.some((sk) => sk.id === pair.spellId);
}

/** Mana-cost reduction granted by the "Entraide" creature keyword while the
 *  card is in hand. Counts allied creatures on the player's board whose
 *  `race` matches the targeted race stored on the card. The card itself is
 *  in hand (not on the board) so it can never count towards its own
 *  reduction. */
export function getEntraideReduction(card: Card, board: CardInstance[]): number {
  if (!card.keywords.includes("entraide")) return 0;
  const targetRace = card.entraide_race;
  if (!targetRace) return 0;
  return board.filter((c) => hasRace(c.card, targetRace)).length;
}

/** Base mana cost used when a card is played from the hand (and displayed in
 *  the hand / graveyard). Tokens — cards spawned from a `token_template`,
 *  flagged via `token_id` — have their stored `mana_cost` hard-coded to 0 by
 *  the engine so they cost nothing while on the board. If one ever ends up
 *  back in a hand or a graveyard (Bounce, Rappel, etc.), it can be re-cast
 *  for `floor((attack + health) / 2)` instead. Non-token cards return their
 *  declared `mana_cost` unchanged. */
export function getTokenManaCost(card: Card): number {
  if (card.token_id == null) return card.mana_cost;
  return Math.floor(((card.attack ?? 0) + (card.health ?? 0)) / 2);
}

// ─── Classification de la taxonomie déclencheur/effet ────────────────────────
//
// Les jeux d'ids ci-dessous utilisent les *ids moteur* — ceux stockés dans
// `card.keywords[]` et testés par `hasKw` (donc `creature.id` quand il diffère
// de l'id du registre, ex. "convocations_multiples"). Ils sont la source de
// vérité de la classification consommée par l'adaptateur (deriveCapabilities)
// et la forge.

/** Engine id côté créature (override `creature.id` si présent, sinon `id`). */
export function creatureEngineId(a: AbilityDef): string {
  return a.creature?.id ?? a.id;
}

/** Capacités « multi-mode curées » : authorables en on_play / on_death /
 *  on_activation / on_return, et SEUL cas où le moteur route par déclencheur
 *  (`hasKwOnPlay` aujourd'hui → `capsByTrigger` en phase B). Leur `trigger` est
 *  donc load-bearing — l'adaptateur DOIT respecter le mode exact. Liste tirée
 *  des appels `hasKwOnPlay` et du switch `resolveCuratedKeywordEffect`. */
export const CURATED_MULTIMODE_IDS: ReadonlySet<string> = new Set([
  "appel_du_clan", "combustion", "convocation", "convocations_multiples", "dedoublement", "entrainement", "inspiration", "afflux", "espionnage",
  "ombre_du_passe", "pillage", "prescience", "remontee",
  "savant", "suprematie", "tempete", "canon", "vampirisme", "cataclysme", "deferlement", "renforcement", "discipline", "usurpation", "lien_du_sang", "pacte_du_demon", "esprit_de_corps", "impact",
  // Chantier « tous déclencheurs » : effets d'invocation rejoués depuis
  // mort / attaque / retour / fin de tour / activation.
  "concentration", "loyaute", "catalyse", "solidarite", "appel_supreme", "rassemblement",
  "instinct_de_meute", "convocation_simple", "invocation", "invocations_multiples", "domination", "corruption", "exhumation",
  "rappel", "divination", "traque_du_destin", "selection", "faveur", "selection_magique", "renfort_royal", "tresor", "forge",
  "affaiblissement", "benediction", "tactique", "epargne", "foi", "conquete", "exploration", "invention",
  "incineration", "creuser", "retour_differe", "devoration", "infestation", "enterrement",
  "execution", "silence", "guerison",
  // Effets « deck » : la cible est dans le deck du contrôleur, la source n'a
  // pas besoin d'être en jeu → tous les déclencheurs sont légitimes.
  "fortifier", "preincanter", "compagnons", "tuteur", "presage",
  // Apprentissage : le sort mémorisé n'est activable que sur le plateau, d'où
  // sa présence AUSSI dans CURATED_ONBOARD_ONLY_IDS juste en dessous.
  "apprentissage",
  // Restreints aux déclencheurs « sur plateau » (cf. CURATED_ONBOARD_ONLY_IDS).
  "sacrifice", "permutation", "malediction", "mimique", "metamorphose",
  "contresort", "exclusion", "maitre_darme", "profanation", "heritage_du_cimetiere",
  // Transformation : liste de déclencheurs PROPRE (cf. attachTriggerMeta).
  "transformation",
]);

/** Sous-ensemble des ids curés dont l'effet exige que la SOURCE soit en jeu
 *  (auto-transformation, gain de stats, marqueur porté par la source, exil du
 *  cimetière où la source vient d'arriver…). Ils ne proposent que les
 *  déclencheurs « sur plateau » : invocation, activation, fin de tour, attaque
 *  — jamais mort ni retour en main. */
export const CURATED_ONBOARD_ONLY_IDS: ReadonlySet<string> = new Set([
  // Dévoration absorbe les stats de sa victime : la source doit être en jeu.
  "devoration",
  // Apprentissage : le sort appris devient un pouvoir ACTIVABLE de la créature.
  // L'apprendre en mourant ou depuis la main donnerait un pouvoir inutilisable.
  "apprentissage",
  "sacrifice", "permutation", "malediction", "mimique", "metamorphose",
  "contresort", "exclusion", "maitre_darme", "profanation", "heritage_du_cimetiere",
]);

/** Capacités qu'un TEMPLATE DE TOKEN ne peut pas encore porter, parce que leur
 *  effet dépend d'une donnée que le template ne stocke pas. Le critère est
 *  objectif — « le moteur ne trouverait rien et l'effet serait un no-op
 *  SILENCIEUX » — et non un jugement d'équilibrage : le reste du catalogue est
 *  proposé, à charge pour l'admin de doser.
 *
 *  Deux familles :
 *   1. donnée portée par une COLONNE de `cards` absente de `token_templates`
 *      (`convocation_token_id`, `convocation_tokens`, `lycanthropie_token_id`,
 *      `entraide_race`) ;
 *   2. donnée portée par l'instance de mot-clé, mais sans champ dédié dans
 *      l'éditeur de tokens (coûts d'Invocations multiples, race d'Appel
 *      Suprême, capacité de Conférer, déclencheurs de Déclenchement).
 *
 *  Les lever, c'est le lot « données annexes » du chantier tokens. */
export const TOKEN_UNSUPPORTED_IDS: ReadonlySet<string> = new Set([
  // 1. colonnes de `cards`
  // « Convocation X » (convocation) ET « Convocation » (convocation_simple)
  // lisent la MÊME colonne `convocation_token_id` : deux libellés distincts
  // dans la forge, deux ids distincts, un seul oubli possible — le second
  // s'était glissé dans le catalogue jusqu'au tri alphabétique.
  "convocation", "convocation_simple", "convocations_multiples",
  "lycanthropie", "entraide",
  // 2. annexes d'instance sans champ dans l'éditeur de tokens
  "invocations_multiples", "appel_supreme", "conferer", "declenchement",
  // Neutralisation : la capacité visée (grantAbilityId) n'a pas de champ non plus.
  "neutralisation",
  // Compagnons / Tuteur : les cartes liées (linkedCardIds) n'ont pas de champ
  // dans l'éditeur de tokens — le mot-clé y serait un no-op silencieux.
  "compagnons", "tuteur",
]);

/** LE point dur des capacités sur un jeton : un token est poussé directement
 *  sur le plateau (createCardInstance + push), sans passer par le dispatch
 *  d'entrée en jeu de `playCard`. Ses effets « à l'invocation » ne partent donc
 *  JAMAIS. Tous les AUTRES déclencheurs, eux, balaient le plateau et le
 *  trouvent normalement — mort, activation, retour en main, fin de tour et
 *  attaque ont été vérifiés un par un sur un jeton réel (X du sidecar compris).
 *
 *  D'où la règle : une capacité curée multi-mode n'est utilisable sur un token
 *  qu'avec un mode EXPLICITE pris dans cet ensemble. Sans mode, elle serait
 *  authorable en apparence et morte en jeu. */
export const TOKEN_FIRING_MODES: ReadonlySet<string> = new Set([
  "death", "tap", "return", "end_of_turn", "start_of_turn", "attack", "low_hp", "wound",
]);

/** La capacité exige-t-elle un mode explicite pour vivre sur un token ?
 *  Vrai pour les curées multi-mode, dont le déclencheur NATUREL est
 *  l'invocation — le seul qui ne parte pas sur un jeton. Les passifs (auras,
 *  réactifs de combat) et les râles d'agonie se déclenchent tels quels. */
export function tokenRequiresMode(engineId: string): boolean {
  return CURATED_MULTIMODE_IDS.has(engineId)
    && !AUTOMATIC_ABILITY_IDS.has(engineId)
    && !DEATH_NATURE_IDS.has(engineId);
}

/** Une capacité est-elle AUTHORABLE sur un template de token ?
 *
 *  Dérivé de la taxonomie du moteur, pas d'une liste tenue à la main :
 *   - passifs / auras / réactifs de combat et râles d'agonie → tels quels ;
 *   - curées multi-mode → oui, mais elles réclament un mode (tokenRequiresMode) ;
 *   - hors de ces trois familles, le déclencheur naturel est l'invocation et
 *     rien ne peut le déplacer → jamais authorable ;
 *   - et dans tous les cas, la donnée annexe doit être stockable sur un
 *     template (cf. TOKEN_UNSUPPORTED_IDS). */
export function isTokenAuthorable(engineId: string): boolean {
  if (TOKEN_UNSUPPORTED_IDS.has(engineId)) return false;
  return AUTOMATIC_ABILITY_IDS.has(engineId)
    || DEATH_NATURE_IDS.has(engineId)
    || CURATED_MULTIMODE_IDS.has(engineId);
}

/** La capacité a-t-elle un sens sur un OBJET ?
 *
 *  Un objet ne fait rien par lui-même : ses capacités sont TRANSFÉRÉES à son
 *  porteur au moment de l'équipement (cf. le bloc de don de `recalculateAuras`).
 *  La question n'est donc pas « un objet peut-il faire ceci ? » mais « une
 *  capacité qui arrive sur une créature DÉJÀ EN JEU peut-elle encore partir ? ».
 *
 *  Trois familles répondent oui, et ce sont les mêmes que pour les tokens —
 *  mais pour une raison différente, d'où une fonction à part plutôt qu'un alias :
 *   - les PASSIVES / auras / réactives de combat s'appliquent à la simple
 *     présence du mot-clé, donc dès le don ;
 *   - les RÂLES d'agonie attendent la mort du porteur, qui est à venir ;
 *   - les CURÉES MULTI-MODE partent sur le déclencheur explicite qu'on leur
 *     donne (mort, activation, retour, fin de tour, attaque, bas PV).
 *
 *  Tout le reste a l'INVOCATION pour déclencheur naturel — et le porteur est
 *  déjà entré en jeu quand l'objet le rejoint. Ces capacités seraient
 *  authorables en apparence et mortes en partie : exactement le défaut que
 *  `tokenRequiresMode` documente côté jetons.
 *
 *  Contrairement aux tokens, AUCUNE donnée annexe n'est hors de portée : un
 *  objet est une carte de plein droit, avec ses colonnes `convocation_token_id`,
 *  `entraide_race` et ses `keyword_instances`. `TOKEN_UNSUPPORTED_IDS` ne
 *  s'applique donc pas ici. */
export function isItemAuthorable(engineId: string): boolean {
  return AUTOMATIC_ABILITY_IDS.has(engineId)
    || DEATH_NATURE_IDS.has(engineId)
    || CURATED_MULTIMODE_IDS.has(engineId);
}

/** La capacité réclame-t-elle un mode EXPLICITE pour vivre sur un objet ?
 *  Même règle que sur un token, et même conséquence si on l'ignore : la
 *  capacité serait proposée à l'auteur puis resterait muette en partie. */
export function itemRequiresMode(engineId: string): boolean {
  return CURATED_MULTIMODE_IDS.has(engineId)
    && !AUTOMATIC_ABILITY_IDS.has(engineId)
    && !DEATH_NATURE_IDS.has(engineId);
}

/** Effets intrinsèques « à la mort » câblés dans processDeathTriggers via
 *  `hasKw` (any-trigger). Stockés mode-undefined en legacy mais conceptuellement
 *  on_death ; le label de déclencheur est cosmétique (le moteur les trouve par
 *  id quel que soit le trigger). */
export const DEATH_NATURE_IDS: ReadonlySet<string> = new Set([
  "carnage", "heritage", "malefice", "pacte_de_sang",
  "resurrection", "cycle_eternel", "sacrifice_demoniaque",
]);

/** Capacités passives / aura / réactives-combat câblées en dur
 *  (recalculateAuras, attack, startTurn, calcul de coût). Le moteur les
 *  découvre via `hasCapability(id)` quel que soit le déclencheur ; leur
 *  `trigger` est donc cosmétique/taxonomique (classées "automatic"). */
export const AUTOMATIC_ABILITY_IDS: ReadonlySet<string> = new Set([
  // Auras / présence continue
  "terreur", "commandement", "fierte_du_clan", "sang_mele", "totem", "pauvrete",
  "force_des_ancetres", "seuil_sacrificiel", "purete", "positionnement",
  // Chant côté créature : présence continue pure. Aucun effet propre, aucun
  // déclencheur — le moteur la cherche par `hasKw` au moment où un sort Chant
  // se résout. Sa place ici la rend aussi authorable sur un token, ce qui est
  // voulu : un token chanteur habilite les sorts comme n'importe quelle unité.
  "chant",
  // Lune et Soleil : même classification, pour une raison voisine. Elles n'ont
  // aucun déclencheur propre — c'est `playCard` qui les lit à la pose, une fois,
  // puis grave leur bonus dans les valeurs de la carte. Rien ne se déclenche
  // ensuite.
  "lune", "soleil",
  // Passifs de combat / statiques
  "premiere_frappe", "double_attaque", "esquive", "armure",
  "resistance", "precision", "indestructible", "etheree", "synergie", "transcendance", "invisible",
  "ombre", "taunt", "vol", "ranged", "ancre", "divine_shield", "celerite",
  "charge", "raid", "drain_de_vie", "bravoure",
  // Réactifs (déclenchés au combat / à la mort d'autrui / à la défausse)
  "augure", "fureur", "gloire", "serment_du_sang", "riposte", "persecution", "souffle_de_feu", "pietinement",
  "liaison_de_vie", "paralysie", "poison", "peste", "necrophagie", "richesse",
  // Touché mortel : réactif de COMBAT pur, lu par simple présence
  // (`isLethalTouch` → `hasKw`), exactement comme Précision, Poison ou
  // Piétinement ci-dessus. Son absence d'ici était une omission, pas un
  // arbitrage : elle le rendait inauthorable sur un JETON (le garde-fou de
  // `token-capabilities.test.ts` ne couvre que les paliers ≤ 1, et il est
  // palier 3) et l'aurait écarté des OBJETS — alors que c'est l'archétype même
  // de la capacité d'équipement. Sans effet en combat : les deux lecteurs de la
  // capacité sont insensibles au déclencheur.
  "touche_mortel",
  // Début de tour / calcul de coût
  "regeneration", "canalisation", "entraide",
]);

/** Ids moteur des capacités dont la valeur est un COUPLE X/Y (ATK/PV) et non un
 *  simple X — « Gloire +X/+Y », « Renforcement +X/+Y », « Affaiblissement -X/-Y ».
 *  Dérivé du libellé du registre plutôt que saisi en dur : une nouvelle capacité
 *  X/Y est prise en compte sans liste à maintenir en double (même leçon que le
 *  mapping label→id du forge, où le doublon perdait des capacités en silence). */
export const XY_ABILITY_IDS: ReadonlySet<string> = new Set(
  Object.values(ABILITIES)
    .filter((a) => /X\s*\/\s*[+-]?Y/.test(a.label))
    .map((a) => creatureEngineId(a)),
);

/** Dérive la taxonomie déclencheur/effet d'une ability depuis les jeux d'ids.
 *  Centralisé (pas saisi à la main par entrée) pour rester cohérent et testable. */
export function deriveAbilityTriggerMeta(a: AbilityDef): AbilityTriggerMeta {
  const cid = creatureEngineId(a);
  const isCreature = a.applicable_to.includes("creature");
  const isSpell = a.applicable_to.includes("spell");
  const curatedMultiMode = CURATED_MULTIMODE_IDS.has(cid);
  const deathNature = DEATH_NATURE_IDS.has(cid);
  const automatic = AUTOMATIC_ABILITY_IDS.has(cid);
  // Les keywords statiques/passifs sont exactement ceux qu'il est sensé de
  // CONFÉRER de façon permanente à une unité.
  const grantable = automatic;

  let creatureTriggers: CapabilityTrigger[] | undefined;
  if (isCreature) {
    // Chantier « tous déclencheurs » : les mots-clés curés multi-mode acceptent
    // TOUS les déclencheurs habituels (invocation, mort, activation, retour,
    // fin de tour, attaque). Exception : les effets exigeant la source en jeu
    // (CURATED_ONBOARD_ONLY_IDS) n'offrent ni mort ni retour en main.
    // Transformation : pas d'entrée en jeu (la carte n'a pas encore d'autre
    // forme à prendre), ni retour en main ni pioche (hors plateau, rien à
    // transformer). La mort, elle, est légitime : la créature revient
    // transformée.
    if (cid === "transformation") creatureTriggers = ["on_death", "on_activation", "on_end_of_turn", "on_start_of_turn", "on_attack", "on_low_hp", "on_wound"];
    else if (CURATED_ONBOARD_ONLY_IDS.has(cid)) creatureTriggers = ["on_play", "on_activation", "on_end_of_turn", "on_start_of_turn", "on_attack", "on_low_hp", "on_wound"];
    else if (curatedMultiMode) creatureTriggers = ["on_play", "on_death", "on_activation", "on_return", "on_end_of_turn", "on_start_of_turn", "on_attack", "on_draw", "on_low_hp", "on_wound"];
    else if (deathNature) creatureTriggers = ["on_death"];
    else if (automatic) creatureTriggers = ["automatic"];
    else creatureTriggers = ["on_play"];
  }
  const spellTriggers: CapabilityTrigger[] | undefined = isSpell ? ["spell_resolution"] : undefined;
  const effectKinds: CapabilityEffectKind[] = grantable ? ["immediate", "grant"] : ["immediate"];

  return { creatureTriggers, spellTriggers, effectKinds, automatic, deathNature, curatedMultiMode, grantable };
}

// Attache la taxonomie dérivée à chaque entrée du registre (additif — n'altère
// ni les vues KEYWORDS/SPELL_KEYWORDS ni les sélecteurs UI existants).
for (const a of Object.values(ABILITIES)) {
  a.triggers = deriveAbilityTriggerMeta(a);
}

/** Déclencheurs proposés par la forge pour (contenant, ability). Sorts ⇒
 *  toujours spell_resolution ; unités ⇒ selon la classification. */
export function getCapabilityTriggers(cardType: CardType, abilityId: string): CapabilityTrigger[] {
  const a = ABILITIES[abilityId] ?? Object.values(ABILITIES).find((x) => creatureEngineId(x) === abilityId);
  if (!a?.triggers) return cardType === "spell" ? ["spell_resolution"] : ["on_play"];
  return cardType === "spell"
    ? a.triggers.spellTriggers ?? ["spell_resolution"]
    : a.triggers.creatureTriggers ?? ["on_play"];
}

/** Déclencheurs de ZONE qu'un don peut poser en plus (2026-11-08) : la capacité
 *  part depuis la main ou le cimetière, ou après X tours (Retard, décompte
 *  démarré au don). Réservés aux curées multi-déclencheurs ; les zones hors
 *  plateau sont refusées à celles qui exigent leur source en jeu. */
const DECLENCHEURS_DE_ZONE: CapabilityTrigger[] = ["on_end_of_turn_in_hand", "on_start_of_turn_in_hand", "on_end_of_turn_in_graveyard"];

/** Déclencheurs qu'une capacité peut prendre une fois CONFÉRÉE, selon la zone
 *  de la cible.
 *
 *  `on_play` est TOUJOURS proposé (arbitrage de l'auteur, 2026-11-08) : sur une
 *  unité en jeu il ne partira que si elle revient en main puis est rejouée
 *  (combos de renvoi). En main ou dans le deck, l'entrée est à venir : il passe
 *  alors EN PREMIER (c'est le défaut de la forge) ; sinon il va en dernier, pour
 *  ne pas devenir le défaut d'un don sur le plateau.
 *
 *  `entreeAVenir` : une créature qui se confère la capacité à sa mort quitte le
 *  plateau, sa prochaine entrée en jeu est donc à venir, si elle est rejouée.
 *
 *  Une liste vide ou à un seul élément ⇒ rien à choisir (passive, râle). */
export function grantTriggersFor(
  abilityId: string,
  location: TargetSpec["location"] = "board",
  entreeAVenir = location === "hand" || location === "deck",
): CapabilityTrigger[] {
  const base: CapabilityTrigger[] = getCapabilityTriggers("creature", abilityId).filter((t) => t !== "automatic");
  if (base.length <= 1) return base;
  // Une capacité qui n'a PAS d'entrée en jeu (Transformation) n'en gagne pas.
  const avecEntree = base.includes("on_play");
  const cid = creatureEngineId(ABILITIES[abilityId] ?? Object.values(ABILITIES).find((x) => creatureEngineId(x) === abilityId)!);
  const extras: CapabilityTrigger[] = CURATED_MULTIMODE_IDS.has(cid)
    ? [...(CURATED_ONBOARD_ONLY_IDS.has(cid) ? [] : DECLENCHEURS_DE_ZONE), "on_delay"]
    : [];
  const sansEntree = [...base.filter((t) => t !== "on_play"), ...extras.filter((t) => !base.includes(t))];
  if (!avecEntree) return sansEntree;
  return entreeAVenir ? ["on_play", ...sansEntree] : [...sansEntree, "on_play"];
}

/** Capacités proposables sur un OBJET, triées par libellé créature.
 *  Dérivée de la taxonomie, jamais tenue à la main : une capacité ajoutée au
 *  registre y entre ou non selon ce qu'elle EST, pas selon qu'on a pensé à
 *  l'inscrire.
 *
 *  EN FIN DE FICHIER, et c'est obligatoire : le filtre lit les trois jeux d'ids
 *  de la taxonomie, déclarés bien plus bas que les autres sélecteurs dérivés.
 *  Évaluée à leur hauteur, cette constante tombait dans leur zone morte
 *  temporelle — `ReferenceError` au premier import, que `tsc` ne signale pas.
 *  `isItemAuthorable` et `itemRequiresMode`, eux, sont des fonctions : elles
 *  peuvent rester près de leur documentation. */
export const ITEM_ABILITIES: AbilityDef[] = Object.values(ABILITIES)
  .filter((a) => a.applicable_to.includes("creature") && isItemAuthorable(creatureEngineId(a)))
  .sort((a, b) => (a.creature?.label ?? a.label).localeCompare(b.creature?.label ?? b.label, "fr"));

/** COÛT OPTIONNEL — capacités dont le X désigne un COÛT et peut rester vide :
 *  X absent ⇒ n'importe quel coût (cf. `coutLibre` dans engine.ts). « max » :
 *  X est un plafond (coût ≤ X) ; « exact » : X est un coût précis, tiré au
 *  hasard (Déchainement : c'est son Y). Sert au barème de la forge (un X vide
 *  vaut X = 10 pour un plafond, X = 5 pour un coût exact), aux éditeurs (champ
 *  vidable) et à l'affichage (icône seule, description sans coût). */
export const COUT_OPTIONNEL: Readonly<Record<string, "max" | "exact">> = {
  rappel: "max",
  exhumation: "max",
  appel_du_clan: "max",
  selection: "exact",
  selection_magique: "exact",
  renfort_royal: "exact",
  tresor: "exact",
  faveur: "exact",
  // Forge : X est un PLAFOND ; vide ⇒ tout coût.
  forge: "max",
  // Apprentissage X : plafond du coût imprimé du sort apprenable.
  apprentissage: "max",
  // Malédiction X : plafond du coût de la créature maudite.
  malediction: "max",
  // Domination X, Corruption X, Exécution X, Retour différé X : plafond du coût
  // de la créature (ou de l'objet) affectée.
  domination: "max",
  corruption: "max",
  execution: "max",
  retour_differe: "max",
  // Dévoration X : plafond du coût de chaque unité dévorée.
  devoration: "max",
  invocation: "exact",
  dechainement: "exact",
};

/** SYNERGIE — capacités RÉACTIVES (résolues en ligne dans le moteur, sans passer
 *  par un résolveur de déclencheur) qui émettent malgré tout le signal
 *  `noterDeclenchement`. Chaque id listé ici DOIT avoir son appel dans
 *  engine.ts : `synergie.test.ts` le vérifie. */
export const REACTIVES_SYNERGISABLES: readonly string[] = [
  "divine_shield", "paralysie", "poison", "gloire", "serment_du_sang", "riposte", "liaison_de_vie", "drain_de_vie",
  "esquive", "souffle_de_feu", "augure", "persecution", "pietinement", "fureur", "regeneration",
  "lycanthropie", "malefice", "carnage", "sacrifice_demoniaque", "heritage", "resurrection",
  "pacte_de_sang", "cycle_eternel", "necrophagie", "richesse",
];

/** SYNERGIE — capacités proposées au choix : celles qui ont un DÉCLENCHEMENT.
 *  Toute capacité de créature non passive (entrée en jeu, mort, fin de tour,
 *  activation… : elles passent par les résolveurs), toute capacité d'action, et
 *  les réactives ci-dessus. Les passives et auras pures (Armure, Provocation,
 *  Vol…) n'y sont pas : elles ne se déclenchent jamais. Synergie non plus. */
export const CAPACITES_SYNERGISABLES: ReadonlySet<string> = new Set([
  ...Object.values(ABILITIES)
    .filter((a) => a.applicable_to.includes("creature"))
    .map((a) => creatureEngineId(a))
    .filter((id) => !AUTOMATIC_ABILITY_IDS.has(id)),
  ...Object.values(ABILITIES).filter((a) => a.applicable_to.includes("spell")).map((a) => a.id),
  ...REACTIVES_SYNERGISABLES,
].filter((id) => id !== "synergie" && id !== "conferer"));

/** PLAFOND DE COÛT DE LA CIBLE — capacités dont le X borne le coût de la
 *  créature (ou de l'objet) affectée. Source unique du moteur pour filtrer les
 *  cibles proposées et refuser une cible trop chère. */
export const CAPACITES_A_COUT_MAX_CIBLE: ReadonlySet<string> = new Set([
  "malediction", "domination", "corruption", "execution", "retour_differe", "devoration",
]);

/** X = 1 MUET — capacités dont le X est un NOMBRE d'unités (et non un coût) :
 *  à 1, la carte n'affiche aucun chiffre et sa phrase parle d'UNE unité
 *  (« Remontée », « Renvoie une unité ciblée… »). Le chiffre n'apparaît qu'à
 *  partir de 2 : un « 1 » isolé se lisait comme une limite de coût. */
export const CAPACITES_A_UN_MUET: ReadonlySet<string> = new Set(["remontee"]);
export function xMuet(id: string, x: number | null | undefined): boolean {
  return CAPACITES_A_UN_MUET.has(id) && (x ?? KEYWORD_DEFAULT_X[id] ?? 1) === 1;
}

/** X équivalent d'un coût vide, pour le barème de la forge. */
export function xEquivalentCoutLibre(id: string): number {
  return COUT_OPTIONNEL[id] === "max" ? 10 : 5;
}

/** `grantAbilityId` d'un don qui confère un EFFET COMPOSÉ entier (déclencheur,
 *  contenu, cibles — cf. `ComposedEffect.grantCapability`) au lieu d'une
 *  capacité du registre. Même valeur que l'`abilityId` des capacités composées. */
export const GRANT_COMPOSED_ID = "_composed";

/** Descriptions FR de la forme ACTION quand l'emblème posé a une DURÉE
 *  (`SpellKeywordInstance.duration`) : `{turns}` y est remplacé par le nombre de
 *  tours. Graine de `vocab.spell_keywords.{id}.desc_timed` (generate-vocab-fr),
 *  et repli runtime. Sans durée, la description ordinaire dit « permanent ». */
export const DESC_EMBLEME_TEMPORAIRE: Readonly<Record<string, string>> = {
  fierte_du_clan: "Pose un emblème pour {turns} tour(s) : vos unités {clan_de} invoquées arrivent avec +X/+X.",
};

/** Descriptions FR quand le coût n'est PAS renseigné — la mention du coût
 *  disparaît. Graine de `vocab.keywords.{id}.desc_any` / `vocab.spell_keywords.
 *  {id}.desc_any` (generate-vocab-fr), et repli runtime. */
export const DESC_COUT_LIBRE: Readonly<Record<string, { creature?: string; spell?: string }>> = {
  // Remontée à X = 1 (cf. CAPACITES_A_UN_MUET) : même mécanisme de phrase
  // « sans X », au singulier.
  remontee: {
    creature: "Renvoie une unité ciblée dans la main de son propriétaire d'origine.",
    spell: "Renvoie une unité ou un objet ciblé dans la main de son propriétaire d'origine",
  },
  malediction: {
    creature: "Ciblez une unité ennemie, elle est exilée à la fin du prochain tour adverse.",
    spell: "Maudit l'unité ennemie ciblée : elle est exilée à la fin du prochain tour adverse",
  },
  domination: {
    creature: "Prend le contrôle d'une unité ennemie au hasard.",
    spell: "Prend le contrôle de l'unité ennemie ciblée.",
  },
  corruption: {
    creature: "Convertit l'unité ennemie sélectionnée à votre camp jusqu'à la fin du tour ; elle gagne Traque jusqu'à la fin du tour.",
    spell: "Convertit l'unité ennemie ciblée à votre camp jusqu'à la fin du tour ; elle gagne Traque.",
  },
  execution: {
    creature: "Détruit une unité ennemie ciblée.",
    spell: "Détruit une créature ou un objet ciblé",
  },
  retour_differe: {
    creature: "Place l'unité ciblée sous le deck de son propriétaire.",
    spell: "Place l'unité ou l'objet ciblé sous le deck de son propriétaire",
  },
  devoration: {
    creature: "Détruit une unité ciblée ; cette créature gagne définitivement son ATK et ses PV.",
  },
  rappel: {
    creature: "Remettez une carte ciblée de votre cimetière dans votre main.",
    spell: "Renvoie une carte de votre cimetière dans votre main",
  },
  exhumation: {
    creature: "Ressuscite une unité de votre cimetière, quel que soit son coût.",
    spell: "Ressuscite une créature de votre cimetière sur le terrain, quel que soit son coût",
  },
  appel_du_clan: {
    creature: "Met en jeu gratuitement la 1re unité {clan_de} du dessus de votre deck.",
    spell: "Met en jeu gratuitement la 1re unité {clan_de} de votre deck.",
  },
  selection: {
    creature: "Révèle 3 communes {alignment} ; ajoutez-en une en main.",
    spell: "Révèle 3 communes {alignment} ; ajoutez-en une en main",
  },
  selection_magique: {
    creature: "Révèle 3 actions communes {alignment} ; ajoutez-en une en main.",
    spell: "Révèle 3 actions communes {alignment} ; ajoutez-en une en main",
  },
  renfort_royal: {
    creature: "Révèle 3 cartes de sa faction : communes, ou vos éditions limitées (3 fois plus probables) ; gardez-en une.",
    spell: "Révèle 3 cartes de sa faction : communes, ou vos éditions limitées (3 fois plus probables) ; gardez-en une",
  },
  tresor: {
    creature: "Révèle 3 objets communs {alignment} ou neutres ; ajoutez-en un en main.",
    spell: "Révèle 3 objets communs {alignment} ou neutres ; ajoutez-en un en main",
  },
  faveur: {
    creature: "Ajoute en main une commune {alignment}, au hasard.",
    spell: "Ajoute en main une commune {alignment}, au hasard",
  },
  forge: {
    creature: "Mélange dans votre deck un objet neutre{forge_align}{forge_cout_libre}, au hasard.",
    spell: "Mélange dans votre deck un objet neutre{forge_align}{forge_cout_libre}, au hasard",
  },
  invocation: {
    creature: "Invoque une créature aléatoire de votre collection ({alignment}, format en cours).",
    spell: "Invoque une créature aléatoire de votre collection ({alignment}, format en cours)",
  },
  dechainement: {
    creature: "Joue X actions aléatoires de votre collection ({alignment}), avec des cibles aléatoires.",
    spell: "Joue X actions aléatoires de votre collection ({alignment}), avec des cibles aléatoires",
  },
  apprentissage: {
    creature: "Retire une action de votre main et la mémorise : la créature peut la jouer sans payer de mana.",
  },
};
