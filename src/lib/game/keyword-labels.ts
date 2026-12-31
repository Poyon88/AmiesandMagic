import type { Keyword, KeywordMode, KeywordInstance, SpellKeywordInstance } from "./types";
import { positionValide, type Position } from "./position";
import type { SafeT } from "@/i18n/config";
import { SPELL_KEYWORDS } from "./spell-keywords";
import { AUTOMATIC_ABILITY_IDS, DEATH_NATURE_IDS, CURATED_MULTIMODE_IDS, KEYWORD_DEFAULT_X, COUT_OPTIONNEL, xMuet } from "./abilities";
import { SINGULIER_COLOR } from "./singulier";
import { badgeAleatoire } from "./random-range";

/** Mode d'affichage d'un mot-clé SANS mode explicite : un effet d'arrivée en
 *  jeu (on-play) reçoit le mode "entry" (teinte jaune, comme les sorts) pour se
 *  distinguer d'un passif/permanent, qui reste neutre (undefined → blanc).
 *  Miroir exact de la priorité de `deriveAbilityTriggerMeta` (abilities.ts) :
 *  curated multi-mode (défaut = on-play) > râle d'agonie > passif automatic >
 *  on-play simple. Les modes explicites (death/tap/return…) court-circuitent
 *  cet helper en amont. */
function defaultDisplayMode(kw: Keyword): KeywordMode | undefined {
  if (CURATED_MULTIMODE_IDS.has(kw)) return "entry";    // défaut = arrivée en jeu
  if (DEATH_NATURE_IDS.has(kw)) return undefined;       // râle d'agonie → neutre
  if (AUTOMATIC_ABILITY_IDS.has(kw)) return undefined;  // passif / permanent → blanc
  return "entry";                                        // effet d'arrivée simple
}

/** Color used to tint a keyword icon based on its trigger mode. Returned
 *  values are CSS hex strings — callers compose them into background /
 *  border / glow as appropriate. The fallback (`undefined` mode = passive /
 *  permanent effect) returns null so the icon stays white and the existing
 *  accent-color logic keeps applying. */
export function keywordModeColor(mode: KeywordMode | undefined): string | null {
  // Jaune clair = tout ce qui se déclenche « à l'invocation » : effet d'arrivée
  // en jeu d'une créature (entry) ET résolution d'un sort (spell). Même couleur
  // volontairement (même moment de jeu).
  if (mode === "entry" || mode === "spell") return "#FFE05C"; // jaune clair lumineux
  if (mode === "death") return "#a83232"; // dark red
  if (mode === "tap") return "#F68D09";   // orange vif (pouvoir activé — distinct de l'arrivée jaune)
  if (mode === "return") return "#3a7dd4"; // blue (retour en main)
  if (mode === "attack") return "#E735F6"; // magenta (à l'attaque)
  // Zones hors plateau : même teinte que la phase (comme les effets composés).
  if (mode === "end_of_turn" || mode === "end_of_turn_in_hand" || mode === "end_of_turn_in_graveyard") return "#2faa3f"; // green (fin du tour)
  // Argent BLEUTÉ, pas argent pur : le blanc est réservé aux passifs (c'est
  // une règle de jeu lisible, cf. isPermanentKeyword) et un #C0C0C0 s'y
  // confondait sur une illustration claire. La pointe de bleu acier l'en
  // écarte sans le rapprocher du bleu franc du retour en main.
  if (mode === "start_of_turn" || mode === "start_of_turn_in_hand") return "#A9B8CC"; // argent bleuté (début du tour)
  if (mode === "draw") return "#17b6c4"; // cyan (à la pioche)
  if (mode === "low_hp") return "#8B5CF6"; // violet (« Sous 15 PV »)
  if (mode === "wound") return "#B6E62E"; // vert citron (Blessure : blessée sans mourir)
  if (mode === "delay") return "#D4A373"; // ambre sablier (Retard X)
  return null;
}

/** Ce mot-clé s'affiche-t-il en BLANC, c'est-à-dire en PERMANENT ?
 *
 *  Même définition que l'icône peinte sur la carte : pas de teinte de
 *  déclencheur (`keywordModeColor` → null). Un passif, une aura ou un râle
 *  d'agonie sans mode explicite sont blancs ; tout ce qui se déclenche à
 *  l'entrée, à l'activation, à l'attaque, à la pioche… porte une couleur.
 *
 *  `mode` est celui de l'instance du mot-clé sur la carte (absent = le mode
 *  d'affichage par défaut du registre), exactement ce que lit
 *  `buildKeywordDisplayEntries` : le moteur et l'icône ne peuvent donc pas se
 *  contredire, ce qui compte quand la règle du jeu est énoncée au joueur par
 *  la couleur (« Tactique ne transmet que les capacités permanentes »). */
export function isPermanentKeyword(kw: Keyword, mode?: KeywordMode): boolean {
  return keywordModeColor(mode ?? defaultDisplayMode(kw)) === null;
}

/** Liseré de contraste sombre ajouté à CHAQUE icône (teintée ou blanche) pour
 *  rester lisible sur une illustration de carte quelconque : sur un fond clair
 *  ou doré, une teinte unie (jaune, argent, blanc) se noierait sans ce halo.
 *  Appliqué APRÈS la conversion de teinte dans la même chaîne `filter` — sinon
 *  la teinte recolorerait le halo. */
export const ICON_CONTRAST_HALO =
  "drop-shadow(0 0 1.2px rgba(0,0,0,.95)) drop-shadow(0 0 1.2px rgba(0,0,0,.95)) drop-shadow(0 1px 1px rgba(0,0,0,.85))";

/** Équivalent `text-shadow` d'ICON_CONTRAST_HALO, pour le TEXTE posé à côté
 *  d'une icône teintée (valeur X, nom de capacité). Sans lui, le chiffre n'a
 *  qu'un halo coloré qui le délave, alors que l'icône est cernée de noir : à
 *  hex identique, les deux ne se lisent pas de la même couleur. Se compose
 *  APRÈS la lueur colorée : `${glow}, ${TEXT_CONTRAST_HALO}`. */
export const TEXT_CONTRAST_HALO =
  "0 0 1.2px rgba(0,0,0,.95), 0 0 1.2px rgba(0,0,0,.95), 0 1px 1px rgba(0,0,0,.85)";

/** Chaîne `filter` complète d'une icône : teinte de mode (si présente) SUIVIE du
 *  halo de contraste, toujours appliqué. Renvoie donc toujours une valeur (jamais
 *  null) — même une icône sans teinte (passif/blanc) reçoit le halo. */
export function keywordModeFilter(mode: KeywordMode | undefined): string {
  const tint = keywordModeTint(mode);
  return tint ? `${tint} ${ICON_CONTRAST_HALO}` : ICON_CONTRAST_HALO;
}

/** Teinte de mode seule (sans halo) : chaîne `filter` qui aplatit une icône
 *  emoji/image vers une couleur unique correspondant au déclencheur. Générée via
 *  https://codepen.io/sosuke/pen/Pjoqqp depuis le hex de keywordModeColor, pour
 *  que les deux helpers restent cohérents. Null pour le passif/permanent (aucune
 *  teinte — l'icône reste blanche/multicolore). */
function keywordModeTint(mode: KeywordMode | undefined): string | null {
  if (mode === "entry" || mode === "spell") {
    // → #FFE05C jaune clair lumineux — arrivée en jeu (créature) ET sort, même
    // couleur (tout ce qui se déclenche à l'invocation). Re-solveur contraint ;
    // rendu #ffe65c ≈ cible (Δ=6). Garder en phase avec keywordModeColor.
    return "brightness(0) saturate(100%) invert(70%) sepia(32%) saturate(1150%) hue-rotate(329deg) brightness(141%) contrast(117%)";
  }
  if (mode === "death") {
    // → #a83232 dark red
    return "brightness(0) saturate(100%) invert(24%) sepia(50%) saturate(3253%) hue-rotate(341deg) brightness(95%) contrast(91%)";
  }
  if (mode === "tap") {
    // → #F68D09 orange vif (pouvoir activé, distinct de l'arrivée jaune).
    // Re-solveur contraint, saturate(1460%) ; rendu ≈ cible. Garder en phase
    // avec keywordModeColor("tap").
    return "brightness(0) saturate(100%) invert(32%) sepia(89%) saturate(1460%) hue-rotate(16deg) brightness(145%) contrast(93%)";
  }
  if (mode === "return") {
    // → #3a7dd4 blue (retour en main)
    return "brightness(0) saturate(100%) invert(38%) sepia(93%) saturate(1352%) hue-rotate(192deg) brightness(91%) contrast(94%)";
  }
  if (mode === "attack") {
    // → #E735F6 magenta (à l'attaque). The previous chain targeted #9D00FF but
    // its extreme saturate(7426%) rendered as vivid purple on Blink yet magenta
    // on WebKit/iOS Safari, so the icon (filter) and the X value (hex above) no
    // longer matched on Safari. This chain keeps a moderate saturate(372%) that
    // resolves to magenta on both engines. brightness raised 71%→95% (hue &
    // saturate unchanged, so cross-browser hue is preserved): the old 71% left
    // the thin-line icons noticeably darker than the flat-hex label/number on
    // real Chrome. Keep in sync with keywordModeColor("attack").
    return "brightness(0) saturate(100%) invert(59%) sepia(55%) saturate(372%) hue-rotate(247deg) brightness(95%) contrast(285%)";
  }
  if (mode === "end_of_turn") {
    // → #2faa3f green (fin du tour)
    return "brightness(0) saturate(100%) invert(48%) sepia(92%) saturate(389%) hue-rotate(73deg) brightness(94%) contrast(90%)";
  }
  if (mode === "start_of_turn") {
    // → #A9B8CC argent bleuté (début du tour). Chaîne résolue par simulation
    // de la pipeline filter (rendu #aab9ce, Δ≈2), saturate FAIBLE (166%) —
    // une teinte presque grise n'a pas besoin de plus, et une saturation
    // extrême dérive sur WebKit/iOS (leçon de "attack"). Garder en phase avec
    // keywordModeColor("start_of_turn").
    return "brightness(0) saturate(100%) invert(52%) sepia(40%) saturate(166%) hue-rotate(175deg) brightness(149%) contrast(64%)";
  }
  if (mode === "low_hp") {
    // → #8B5CF6 violet (« Sous 15 PV »). Chaîne résolue par simulation de la
    // pipeline filter (rendu #8c5bf5, Δ≈1) avec un saturate MODÉRÉ (588%) —
    // même leçon que "attack" : une saturation extrême rend violet sur Blink
    // mais dérive sur WebKit/iOS. Garder en phase avec keywordModeColor.
    return "brightness(0) saturate(100%) invert(53%) sepia(75%) saturate(588%) hue-rotate(212deg) brightness(78%) contrast(165%)";
  }
  if (mode === "wound") {
    // → #B6E62E vert citron (Blessure). Chaîne résolue par simulation de la
    // pipeline filter (rendu #b4e42e, Δ≈4), saturate MODÉRÉ (507%) pour les
    // mêmes raisons que "attack" et "low_hp". Garder en phase avec
    // keywordModeColor("wound").
    return "brightness(0) saturate(100%) invert(57%) sepia(62%) saturate(507%) hue-rotate(35deg) brightness(132%) contrast(86%)";
  }
  if (mode === "delay") {
    // → #D4A373 ambre sablier (Retard X). Chaîne résolue par simulation de la
    // pipeline filter (rendu #d5a474, Δ≈2), saturate MODÉRÉ (393%) pour les
    // mêmes raisons que "attack". Garder en phase avec keywordModeColor("delay").
    return "brightness(0) saturate(100%) invert(73%) sepia(42%) saturate(393%) hue-rotate(346deg) brightness(88%) contrast(88%)";
  }
  return null;
}

export interface KeywordDisplayEntry {
  kw: Keyword;
  x?: number;
  mode?: KeywordMode; // undefined = on-play
  /** Condition SINGULIER portée par l'instance : l'icône devient bicolore
   *  (moitié turquoise, moitié couleur du déclencheur). */
  singulier?: boolean;
  /** Index back into card.keyword_instances when sourced from there —
   *  useful when the click handler needs to dispatch the right instance
   *  (tap activation). Undefined for legacy entries derived from the
   *  `keywords` string array only. */
  instanceIdx?: number;
  /** Instance source, NON tronquée : porte race/faction ciblés, grantScope et
   *  grantAbilityId dont les descriptions ont besoin pour nommer la valeur
   *  concrète (cf. keyword-display.ts). Undefined pour les entrées legacy
   *  issues du tableau `keywords` — c'est le cas de repli générique. */
  instance?: KeywordInstance;
}

/** Un mot-clé de créature, replacé dans l'ordre qui fait AUTORITÉ. */
export interface OrderedKeywordSlot {
  id: Keyword;
  /** Instance porteuse des données (x, y, mode, race…). Absente quand le mot-clé
   *  n'a rien à stocker — un pouvoir sans X, typiquement. */
  instance?: KeywordInstance;
  /** Index d'ORIGINE dans `card.keyword_instances`, préservé à travers le tri :
   *  il sert de clé React stable côté affichage. Absent sans instance. */
  instanceIdx?: number;
}

/** Mots-clés d'une créature dans l'ordre de `keywords[]` — le seul qui fasse
 *  autorité, puisque c'est celui que l'auteur compose dans la forge.
 *
 *  SOURCE UNIQUE de ce tri. Il était écrit deux fois, à l'identique et de façon
 *  identiquement fausse : ici pour l'affichage, et dans `capability-adapter`
 *  pour la résolution. Les deux concaténaient `[...keyword_instances,
 *  ...mots-clés sans instance]`, ce qui reléguait en queue tout pouvoir sans X
 *  (rien à stocker ⇒ pas d'instance). Sur « Devin du Ciel Fendu » (Divination,
 *  Préincanter 2, Inspiration 1), Divination se résolvait et s'affichait donc en
 *  DERNIER alors qu'elle est déclarée en premier.
 *
 *  `keyword_instances` est une source de DONNÉES, jamais un ordre. */
export function orderedKeywordSlots(
  card: { keywords: Keyword[]; keyword_instances?: KeywordInstance[] | null },
): OrderedKeywordSlot[] {
  const instances = card.keyword_instances ?? [];
  const kws = card.keywords ?? [];
  if (instances.length === 0) {
    return kws.map((id) => ({ id }));
  }

  // Toutes les instances d'un id, dans leur ordre d'origine : un même mot-clé
  // peut en porter deux (une par mode), et une Map id→instance unique en
  // perdrait une — donc une icône, et un effet.
  const parId = new Map<Keyword, { inst: KeywordInstance; idx: number }[]>();
  instances.forEach((inst, idx) => {
    const dejaVues = parId.get(inst.id);
    if (dejaVues) dejaVues.push({ inst, idx });
    else parId.set(inst.id, [{ inst, idx }]);
  });

  const slots: OrderedKeywordSlot[] = [];
  const traites = new Set<Keyword>();
  for (const id of kws) {
    if (traites.has(id)) continue; // `keywords[]` dédoublonné au passage
    traites.add(id);
    const trouvees = parId.get(id);
    if (trouvees) {
      for (const { inst, idx } of trouvees) slots.push({ id, instance: inst, instanceIdx: idx });
    } else {
      slots.push({ id });
    }
  }
  // Instance dont l'id ne figure PAS dans `keywords[]` (donnée héritée) : gardée
  // en queue plutôt que perdue en silence.
  instances.forEach((inst, idx) => {
    if (!traites.has(inst.id)) slots.push({ id: inst.id, instance: inst, instanceIdx: idx });
  });
  return slots;
}

/** Build the per-icon display list for a creature card. Each entry maps
 *  to ONE icon — same keyword in two modes yields two entries so the
 *  player sees one icon per mode (e.g. Convocation X play + Convocation X
 *  tap = 2 icons, the latter coloured yellow). Falls back to the legacy
 *  `keywords` string array for cards without per-instance metadata.
 *
 *  L'ordre est celui de `orderedKeywordSlots` : les icônes de la carte suivent
 *  donc l'ordre de résolution, ce qui est le seul lisible quand un pouvoir
 *  prépare le terrain d'un autre. */
export function buildKeywordDisplayEntries(
  card: { keywords: Keyword[]; keyword_instances?: KeywordInstance[] | null; effect_text: string },
): KeywordDisplayEntry[] {
  const xFromText = parseXValuesFromEffectText(card.effect_text);
  return orderedKeywordSlots(card).map(({ id, instance, instanceIdx }) => {
    if (!instance) {
      return { kw: id, x: xFromText[id], mode: defaultDisplayMode(id) };
    }
    return {
      kw: id,
      x: instance.x ?? (instance.mode === undefined ? xFromText[id] : undefined),
      // Capacité conférée par une action : c'est le déclencheur qu'elle prendra
      // chez la receveuse qui teinte l'icône. L'Invention porte un `grantMode`
      // d'un autre sens (celui de la pièce de machine) : il ne la colore pas.
      mode: instance.mode ?? (id !== "invention" ? instance.grantMode : undefined) ?? defaultDisplayMode(id),
      instanceIdx,
      instance,
      ...(instance.singulier === true ? { singulier: true } : {}),
    };
  });
}

/** Une couleur hex est-elle CLAIRE (luminance perçue > 0,6) ? Sert à décider
 *  du liseré sombre d'une icône bicolore Singulier. */
export function isLightHexColor(hex: string): boolean {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return false;
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.6;
}

/** PEINTURE d'une icône de capacité.
 *
 *  Sans Singulier : la couleur unie du déclencheur (`null` = passif, l'icône
 *  reste telle quelle). Avec Singulier : dégradé BICOLORE, moitié gauche
 *  `SINGULIER_COLOR`, moitié droite couleur du déclencheur — blanc pour un
 *  passif, jaune pour l'Entrée par défaut, sans cas particulier. `outline`
 *  demande un fin liseré sombre quand la moitié droite est claire (blanc,
 *  jaune) pour rester lisible sur fond clair en petit format. */
export function keywordIconPaint(
  tint: string | null,
  singulier: boolean | undefined,
): { background: string | null; outline: boolean } {
  if (singulier !== true) return { background: tint, outline: false };
  const droite = tint ?? "#ffffff";
  return {
    background: `linear-gradient(90deg, ${SINGULIER_COLOR} 0%, ${SINGULIER_COLOR} 50%, ${droite} 50%, ${droite} 100%)`,
    outline: isLightHexColor(droite),
  };
}

/** Chaîne `filter` approchant SINGULIER_COLOR (#0D9488) pour un EMOJI, qui ne
 *  se masque pas. Même méthode que `keywordModeTint`. */
export const SINGULIER_EMOJI_FILTER =
  "brightness(0) saturate(100%) invert(42%) sepia(61%) saturate(1080%) hue-rotate(140deg) brightness(88%) contrast(92%)";

/** Convert an integer to Roman numerals (1–10) */
// Numéral affiché pour la valeur X d'un mot-clé (ex. « Rassemblement 3 »).
// Chiffres arabes : plus compacts que les romains sur les badges de carte
// quand une carte porte plusieurs pouvoirs.
export function xNumeral(n: number): string {
  return String(n);
}

/**
 * Parse X values from effect_text bracket notation: "[Persécution 1, Souffle de feu 2]"
 * Returns a map from game keyword id to X value, e.g. { "persecution": 1, "souffle_de_feu": 2 }
 */
/** Strip the bracket notation [Keyword1 X, ...] from effect_text for display,
 *  replacing X/Y placeholders with actual values from brackets and spell keywords */
export function cleanEffectText(
  effectText: string | null | undefined,
  spellKeywords?: SpellKeywordInstance[] | null,
): string {
  if (!effectText) return "";

  // Extract values from bracket notation before removing it
  const match = effectText.match(/\[([^\]]+)\]/);
  let result = effectText.replace(/\s*\[[^\]]*\]\s*/g, "").trim();

  if (match) {
    // Parse bracket values and build a single replacement value
    // Brackets like "[Impact 3]" or "[Persécution 2, Souffle de feu 1]"
    const parts = match[1].split(",").map(p => p.trim());
    for (const part of parts) {
      const lastSpace = part.lastIndexOf(" ");
      if (lastSpace > 0) {
        const val = parseInt(part.slice(lastSpace + 1));
        if (!isNaN(val)) {
          // Replace first remaining X with this value
          result = result.replace(/\bX\b/, String(val));
        }
      }
    }
  }

  // Replace from spell keywords if provided
  if (spellKeywords) {
    for (const kw of spellKeywords) {
      const def = SPELL_KEYWORDS[kw.id];
      if (!def) continue;
      if (def.params.includes("attack") && kw.attack != null) {
        result = result.replace(/\bX\b/, String(kw.attack));
      } else if (def.params.includes("amount") && kw.amount != null) {
        result = result.replace(/\bX\b/, String(kw.amount));
      }
      if (def.params.includes("health") && kw.health != null) {
        result = result.replace(/\bY\b/, String(kw.health));
      }
    }
  }

  return result;
}

/** Libellés d'avant un renommage, encore présents dans le `effect_text` stocké
 *  des cartes (« [Appel de la faction 5] »). Le texte en base n'est pas réécrit : on
 *  continue de le lire. Renommage du 2026-12-28 (faction → faction à l'affichage). */
const ANCIENS_LIBELLES_TEXTE: Record<string, Keyword> = {
  "Appel du clan X": "appel_de_la_faction",
  "Fierté du clan X": "fierte_de_la_faction",
};

export function parseXValuesFromEffectText(effectText: string | null | undefined): Record<Keyword, number> {
  const result: Record<string, number> = {};
  if (!effectText) return result as Record<Keyword, number>;
  const match = effectText.match(/\[([^\]]+)\]/);
  if (!match) return result as Record<Keyword, number>;
  for (const part of match[1].split(",")) {
    const trimmed = part.trim();
    const lastSpace = trimmed.lastIndexOf(" ");
    if (lastSpace > 0) {
      const forgeName = trimmed.slice(0, lastSpace);
      const val = parseInt(trimmed.slice(lastSpace + 1));
      if (!isNaN(val)) {
        // Find game keyword id from forge label
        const forgeKey = `${forgeName} X`;
        const entry = Object.entries(KEYWORD_LABELS).find(([, label]) => label === forgeKey);
        const id = entry?.[0] ?? ANCIENS_LIBELLES_TEXTE[forgeKey];
        if (id) result[id] = val;
      }
    }
  }
  return result as Record<Keyword, number>;
}

export const ALL_KEYWORDS: Keyword[] = [
  "charge", "taunt", "divine_shield", "ranged",
  "raid", "loyaute", "ancre", "resistance", "premiere_frappe",
  "convocations_multiples",
  // NOTE: "vol" is a legacy duplicate of "ranged" (both = "Vol" 🦅, treated
  // identically in combat). The forge emits "ranged" and every card uses it
  // (0 cards use "vol"), so "vol" is intentionally omitted from this list to
  // avoid a duplicate "Vol" entry in keyword pickers/filters. Its label, symbol
  // and engine handling are kept below as a harmless alias for safety.
  "precision", "drain_de_vie", "esquive", "poison", "peste", "celerite",
  "augure", "benediction", "bravoure", "pillage", "riposte",
  "rappel", "combustion",
  "terreur", "armure", "commandement", "fureur", "double_attaque", "invisible",
  "canalisation", "contresort", "exclusion", "maitre_darme", "neutralisation", "transformation", "convocation", "convocation_simple", "invocation", "invocations_multiples", "malediction", "necrophagie", "richesse", "sacrifice_demoniaque",
  "touche_mortel",
  "paralysie", "permutation", "persecution", "pietinement",
  "catalyse", "ombre_du_passe", "profanation", "prescience", "suprematie", "divination", "savant",
  "liaison_de_vie", "ombre", "sacrifice", "malefice",
  "indestructible", "etheree", "synergie", "regeneration", "corruption",
  "carnage", "mimique", "metamorphose", "tactique",
  // Dédoublement : la FORGE le proposait depuis toujours, l'ÉDITION non. Écart
  // sans justification — la capacité ne porte aucune donnée annexe que
  // l'éditeur ne saurait saisir, contrairement à Conférer qui exige de choisir
  // l'ability conférée. Les deux onglets sont désormais alignés.
  "dedoublement",
  "exhumation", "heritage_du_cimetiere",
  "traque_du_destin", "sang_mele", "fierte_de_la_faction", "solidarite", "lycanthropie", "entraide",
  "cycle_eternel", "instinct_de_meute", "totem", "appel_de_la_faction", "appel_supreme", "rassemblement",
  "pacte_de_sang", "souffle_de_feu", "domination", "resurrection", "transcendance",
  "vampirisme",
  "selection",
  "faveur",
  "forge",
  "selection_magique",
  "renfort_royal",
  "tresor",
  "relancer",
  "tempete",
  "canon",
  "cataclysme",
  "deferlement",
  "affaiblissement",
  "renforcement",
  "discipline",
  "usurpation",
  "mutation",
  "infestation",
  "enterrement",
  "lien_du_sang",
  "serment_du_sang",
  "pacte_du_demon",
  "esprit_de_corps",
  "presage",
  "apprentissage",
  "impact",
  "execution", "silence", "guerison", "entrave",
  "chant",
  "lune",
  "soleil",
  "pauvrete",
  "inspiration", "afflux", "espionnage", "epargne", "foi", "conquete", "exploration", "invention", "seconde_vie", "incineration", "devoration", "creuser", "retour_differe",
  "concentration",
  "remontee",
  "entrainement",
  "fortifier",
  "preincanter",
  "declenchement",
  "dechainement",
  "force_des_ancetres",
  "purete",
  "positionnement",
  "seuil_sacrificiel",
  "compagnons",
  "tuteur",
];

export const KEYWORD_LABELS: Record<Keyword, string> = {
  charge: "Traque", taunt: "Provocation", divine_shield: "Bouclier", ranged: "Vol",
  raid: "Raid", convocations_multiples: "Convocations multiples", loyaute: "Loyauté", ancre: "Ancré", resistance: "Résistance X", premiere_frappe: "Première Frappe",
  vol: "Vol", precision: "Précision", drain_de_vie: "Drain de vie", esquive: "Esquive",
  poison: "Poison", peste: "Peste", celerite: "Double Attaque",
  augure: "Augure", benediction: "Bénédiction", bravoure: "Bravoure",
  pillage: "Pillage X", riposte: "Riposte X", chant: "Chant", lune: "Lune X", soleil: "Soleil X",
  rappel: "Rappel X", combustion: "Combustion",
  terreur: "Terreur X", pauvrete: "Pauvreté X", armure: "Armure",
  commandement: "Commandement X", fureur: "Fureur", double_attaque: "Dégâts doublés", invisible: "Invisible",
  canalisation: "Canalisation", contresort: "Contresort X", exclusion: "Exclusion X", maitre_darme: "Maître d'arme", neutralisation: "Neutralisation", transformation: "Transformation", convocation: "Convocation X",
  convocation_simple: "Convocation", invocation: "Invocation X",
  malediction: "Malédiction X", necrophagie: "Nécrophagie", richesse: "Richesse X", sacrifice_demoniaque: "Sacrifice démoniaque X",
  paralysie: "Paralysie", permutation: "Permutation", persecution: "Persécution X",
  pietinement: "Piétinement",
  catalyse: "Catalyse", ombre_du_passe: "Ombre du passé", profanation: "Profanation X",
  prescience: "Prescience X", suprematie: "Suprématie", divination: "Divination",
  savant: "Savant",
  liaison_de_vie: "Liaison de vie", ombre: "Ombre", sacrifice: "Sacrifice", malefice: "Maléfice",
  indestructible: "Indestructible", etheree: "Éthérée", synergie: "Synergie X", regeneration: "Régénération X", corruption: "Corruption X",
  carnage: "Carnage X", mimique: "Mimique",
  metamorphose: "Métamorphose", dedoublement: "Dédoublement", tactique: "Tactique X",
  exhumation: "Exhumation X", heritage_du_cimetiere: "Héritage du cimetière",
  pacte_de_sang: "Pacte de sang", souffle_de_feu: "Souffle de feu X", domination: "Domination X",
  resurrection: "Résurrection", transcendance: "Transcendance",
  vampirisme: "Vampirisme X",
  traque_du_destin: "Traque du destin X", sang_mele: "Sang mêlé",
  fierte_de_la_faction: "Fierté de la faction X", solidarite: "Solidarité X", entraide: "Entraide",
  cycle_eternel: "Cycle éternel",
  instinct_de_meute: "Instinct de meute X", totem: "Totem",
  appel_de_la_faction: "Appel de la faction X", appel_supreme: "Appel Suprême", rassemblement: "Rassemblement X",
  invocations_multiples: "Invocations multiples",
  touche_mortel: "Touché mortel",
  selection: "Sélection X",
  faveur: "Faveur X",
  forge: "Forge X",
  selection_magique: "Sélection magique X",
  renfort_royal: "Sélection Royale X",
  tresor: "Trésor X",
  lycanthropie: "Lycanthropie X",
  relancer: "Relancer X",
  tempete: "Tempête X",
  canon: "Canon X",
  cataclysme: "Cataclysme X",
  deferlement: "Déferlement X",
  affaiblissement: "Affaiblissement -X/-Y",
  renforcement: "Renforcement +X/+Y",
  discipline: "Discipline +X/+Y",
  usurpation: "Usurpation +X/+Y",
  mutation: "Mutation X",
  infestation: "Infestation X",
  enterrement: "Enterrement X",
  lien_du_sang: "Lien du sang X",
  serment_du_sang: "Serment du sang X",
  pacte_du_demon: "Pacte du Démon X",
  esprit_de_corps: "Esprit de corps",
  presage: "Présage",
  apprentissage: "Apprentissage X",
  impact: "Impact X",
  execution: "Exécution X",
  entrave: "Entrave X",
  silence: "Silence",
  guerison: "Guérison X",
  inspiration: "Inspiration X", afflux: "Afflux X", espionnage: "Espionnage", epargne: "Épargne X", foi: "Foi X", conquete: "Conquête X", exploration: "Exploration X", invention: "Invention +X/+Y",
  seconde_vie: "Seconde vie X", incineration: "Incinération X", devoration: "Dévoration X", creuser: "Creuser X", retour_differe: "Retour différé X",
  concentration: "Concentration X",
  remontee: "Remontée X",
  entrainement: "Entrainement X",
  fortifier: "Fortifier +X/+Y",
  preincanter: "Préincanter X",
  conferer: "Conférer",
  declenchement: "Déclenchement",
  dechainement: "Déchainement X/Y",
  force_des_ancetres: "Force des ancêtres +X/+Y", purete: "Pureté +X/+Y",
  positionnement: "Positionnement +X/+Y",
  seuil_sacrificiel: "Seuil Sacrificiel +X/+Y",
  compagnons: "Compagnons",
  tuteur: "Tuteur",
};

/**
 * Libellé d'AFFICHAGE localisé d'un mot-clé, keyé par l'id moteur snake_case
 * (le même que `card.keywords` / `buildKeywordDisplayEntries`). Avec un
 * traducteur, tente `vocab.keywords.{id}.label` ; sinon (ou clé absente)
 * retombe sur le français source `KEYWORD_LABELS`.
 *
 * ⚠️ NE PAS confondre avec `KEYWORD_LABELS`, qui reste la source FR
 * *load-bearing* pour le parser (`parseXValuesFromEffectText`,
 * `cleanEffectText`). Ces parsers comparent des labels FR et NE doivent PAS
 * être localisés — utilisez ce helper uniquement pour le rendu à l'écran.
 */
export function getKeywordDisplayLabel(kw: Keyword, t?: SafeT): string {
  return t?.(`vocab.keywords.${kw}.label`) ?? KEYWORD_LABELS[kw] ?? kw;
}

// ─── Valeurs affichées : X simple vs PAIRE de stats ────────────────────────
//
// La plupart des mots-clés scalables portent un seul nombre (« Carnage 3 »).
// Certains portent une PAIRE : Renforcement +X/+Y, Discipline,
// Affaiblissement -X/-Y et Gloire +X/+Y. Le côté SORT savait déjà les rendre
// « +2/+2 » (cf. spell_keywords, qui a des champs attack/health dédiés) ; le
// côté CRÉATURE, lui, n'affichait que le X — une Gloire +2/+1 s'affichait « 2 »,
// donnant à croire que le bonus de PV n'existait pas. Ces deux helpers sont la
// source unique du formatage côté créature, pour que tous les rendus (badges de
// carte, infobulles, listes) restent d'accord.
//
// Liste EXPLICITE, et non une regex sur le libellé : un libellé sans marqueur
// +X/+Y peut porter une paire, et une détection par libellé casserait sur
// toute locale reformulant le marqueur.
const STAT_PAIR_KEYWORDS: ReadonlySet<string> = new Set([
  "renforcement", "affaiblissement",
  "force_des_ancetres", "seuil_sacrificiel", "purete", "positionnement", "fortifier",
  "discipline", "usurpation",
]);

/** Paires à valeurs NÉGATIVES (débuff) — le signe s'applique aux deux membres. */
const NEGATIVE_STAT_PAIRS: ReadonlySet<string> = new Set(["affaiblissement"]);

/** Paires NEUTRES (« X/Y » sans signe) : le couple n'est pas un delta de stats
 *  — Déchainement X/Y porte « X sorts de coût Y ». Badge « 2/3 », jamais
 *  « +2/+3 » qui laisserait croire à un buff. */
const NEUTRAL_PAIR_KEYWORDS: ReadonlySet<string> = new Set(["dechainement"]);

/** Ce mot-clé porte-t-il une paire de stats (+X/+Y ou -X/-Y) plutôt qu'un X ? */
export function isStatPairKeyword(kw: Keyword): boolean {
  return STAT_PAIR_KEYWORDS.has(kw);
}

/** Valeur à peindre sur le badge d'un mot-clé de créature : « +2/+1 » pour une
 *  paire de stats, « 3 » sinon. Renvoie null quand il n'y a rien à afficher
 *  (mot-clé non scalable et sans instance). */
export function keywordBadgeValue(
  kw: Keyword,
  x: number | undefined,
  inst?: KeywordInstance,
  // Le BADGE (à côté de l'icône) n'écrit pas le « + » : « 2/2 », mais « -2/-2 ».
  // Le NOM de la capacité, lui, le garde (« Gloire +2/+1 »).
  avecPlus = false,
): string | null {
  // « Conférer » n'est pas scalable : les x/y de son instance portent
  // l'amplitude de la capacité CONFÉRÉE, pas la sienne. Les peindre sur son
  // badge afficherait un « Conférer I » trompeur — la valeur appartient au
  // libellé de la capacité donnée, que la description résout déjà.
  if (kw === "conferer" || kw === "neutralisation") return null;
  // X = 1 muet (Remontée) : aucun chiffre sur la carte.
  if (xMuet(kw, x ?? inst?.x)) return null;
  if (NEUTRAL_PAIR_KEYWORDS.has(kw)) {
    // Y (coût) non renseigné : n'importe quel coût, seul le nombre s'affiche.
    if (inst?.y == null && COUT_OPTIONNEL[kw]) return String(x ?? inst?.x ?? 0);
    // Déchainement au hasard : « 2/3? » — le plafond, marqué comme tel.
    return `${x ?? inst?.x ?? 0}/${inst?.y ?? 0}${inst?.randomY === true && (inst?.y ?? 0) > 1 ? "?" : ""}`;
  }
  // Sélection au hasard : « 3? » — le plafond, marqué comme tel.
  if (!isStatPairKeyword(kw)) return x != null ? (inst?.randomX === true && x > 1 ? badgeAleatoire(x, inst?.minX, xNumeral(x)) : xNumeral(x)) : null;
  const sign = NEGATIVE_STAT_PAIRS.has(kw) ? "-" : avecPlus ? "+" : "";
  return `${sign}${x ?? inst?.x ?? 0}/${sign}${inst?.y ?? 0}`;
}

/** Valeurs à PEINDRE pour une capacité, dons compris. Une capacité reçue par
 *  un don (sort, effet composé, pouvoir) n'a souvent pas d'instance sur la
 *  carte : son X et son Y vivent dans `grantedKeywordX/Y` de l'unité. Sans
 *  eux, « Pureté +5/+5 » conférée s'affichait « +0/+0 » en main et « +5/+0 »
 *  sur le plateau. La valeur écrite sur la carte reste prioritaire. */
/** Pictogramme d'une place exigée par Positionnement. */
export const POSITION_GLYPHE: Record<Position, string> = { gauche: "◀", centre: "◆", droite: "▶" };

export function valeursAffichees(
  kw: Keyword,
  x: number | undefined,
  inst: KeywordInstance | undefined,
  grantedX?: Record<string, number>,
  grantedY?: Record<string, number>,
  grantedPosition?: Record<string, Position>,
): { x: number | undefined; instance: KeywordInstance | undefined } {
  const xx = x ?? grantedX?.[kw];
  // Positionnement reçu : la place exigée voyage avec le don (cf. engine,
  // positionExigee) — la carte qui écrit la sienne prime.
  const pos = inst?.position == null ? grantedPosition?.[kw] : undefined;
  if (pos) inst = { ...(inst ?? { id: kw }), position: pos } as KeywordInstance;
  const y = grantedY?.[kw];
  if (y == null || inst?.y != null) return { x: xx, instance: inst };
  return { x: xx, instance: { ...(inst ?? { id: kw }), y } as KeywordInstance };
}

/** Injecte la valeur dans un libellé DÉJÀ résolu/localisé (les appelants passent
 *  par la couche `vocab`, qu'il ne faut pas court-circuiter) : « Gloire +2/+1 »,
 *  « Carnage 3 », « Provocation ».
 *
 *  Remplace l'ancien `label.replace(/ X$/, …)` disséminé sur les surfaces, qui
 *  ne mordait pas sur les labels en +X/+Y — ceux-ci ne se terminent pas par
 *  « X », donc l'infobulle affichait littéralement « Gloire +X/+Y ».
 *
 *  Deux formes de libellé cohabitent chez les paires : celles qui portent le
 *  marqueur (« Gloire +X/+Y ») où l'on SUBSTITUE, et celles qui ne l'ont pas
 *  (toute locale qui reformule) où l'on SUFFIXE.
 *  Dans les deux cas la valeur finit visible — jamais avalée. */
export function applyKeywordValueToLabel(
  kw: Keyword,
  label: string,
  x: number | undefined,
  inst?: KeywordInstance,
): string {
  if (NEUTRAL_PAIR_KEYWORDS.has(kw)) {
    const value = keywordBadgeValue(kw, x, inst);
    if (!value) return label;
    return /X\/Y/.test(label) ? label.replace(/X\/Y/, value) : `${label} ${value}`;
  }
  if (isStatPairKeyword(kw)) {
    let value = keywordBadgeValue(kw, x, inst, true);
    if (!value) return label;
    // Positionnement : la place exigée précède la valeur, en pictogramme (sans
    // mot, donc sans traduction) — « Positionnement ◀ +2/+1 ».
    if (kw === "positionnement") value = `${POSITION_GLYPHE[positionValide(inst?.position)]} ${value}`;
    return /[+-]X\/[+-]Y/.test(label)
      ? label.replace(/[+-]X\/[+-]Y/, value)
      : `${label} ${value}`;
  }
  // X ABSENT sur une capacité devenue scalable après coup : on peint son X
  // implicite (KEYWORD_DEFAULT_X) plutôt que le libellé brut. Sans ce repli, une
  // carte d'avant la conversion affichait littéralement « Commandement X », la
  // lettre comprise — et ce sont les 50 cartes déjà en base qui étaient dans ce
  // cas, pas une exception.
  if (xMuet(kw, x)) return label.replace(/ X$/, "");
  const valeur = x ?? KEYWORD_DEFAULT_X[kw];
  if (valeur != null) return label.replace(/ X$/, ` ${xNumeral(valeur)}`);
  // COÛT OPTIONNEL non renseigné : n'importe quel coût, le X disparaît du nom.
  return COUT_OPTIONNEL[kw] ? label.replace(/ X$/, "") : label;
}

export const KEYWORD_SYMBOLS: Record<Keyword, string> = {
  charge: "⚡", taunt: "🎯", divine_shield: "🔰", ranged: "🦅",
  raid: "⚔️", convocations_multiples: "📣📣", loyaute: "🤝", ancre: "⚓", resistance: "🛡️", premiere_frappe: "🗡️",
  vol: "🦅", precision: "🏹", drain_de_vie: "🩸", esquive: "💨",
  poison: "☠️", peste: "🦠", celerite: "💫",
  augure: "/icons/augure.png", benediction: "✝️", bravoure: "🦁",
  pillage: "💰", riposte: "↩️", chant: "🎵", lune: "🌙", soleil: "☀️",
  rappel: "🔄", combustion: "🔥",
  terreur: "👁️", pauvrete: "📉", armure: "/icons/armure.png",
  commandement: "👑", fureur: "💢", double_attaque: "⚔️", invisible: "👻",
  canalisation: "🔮", contresort: "🚫", exclusion: "⛔", maitre_darme: "🤺", neutralisation: "🚷", transformation: "🦋", convocation: "📣",
  convocation_simple: "📯", invocation: "📣",
  malediction: "💀", necrophagie: "🦴", richesse: "🤑", sacrifice_demoniaque: "👹",
  paralysie: "⛓️", permutation: "🔀", persecution: "🩻", pietinement: "🐾",
  catalyse: "⚗️", ombre_du_passe: "👤", profanation: "⚰️",
  prescience: "🃏", suprematie: "👊", divination: "🔍",
  savant: "📚",
  liaison_de_vie: "🔗", ombre: "🌑", sacrifice: "💔", malefice: "🕯️",
  indestructible: "♾️", etheree: "🌫️", synergie: "🧬", regeneration: "💚", corruption: "🖤",
  carnage: "💥", mimique: "🪞",
  metamorphose: "🦎", dedoublement: "👯", tactique: "📋",
  exhumation: "🪦", heritage_du_cimetiere: "🏚️",
  pacte_de_sang: "🩸", souffle_de_feu: "🐲", domination: "👁️‍🗨️",
  resurrection: "✨", transcendance: "🌟",
  vampirisme: "🧛",
  traque_du_destin: "🔮", sang_mele: "🧬",
  fierte_de_la_faction: "🏰", solidarite: "🤜", entraide: "🤝",
  cycle_eternel: "♻️",
  instinct_de_meute: "🐺", totem: "🗿",
  appel_de_la_faction: "📯", appel_supreme: "🎺", rassemblement: "🏴",
  invocations_multiples: "📣✨",
  touche_mortel: "💀⚔️",
  selection: "🎴",
  faveur: "🎁",
  forge: "🔨",
  selection_magique: "🪄",
  renfort_royal: "👑",
  tresor: "💎",
  lycanthropie: "🐺",
  relancer: "🔁",
  tempete: "🌩️",
  canon: "💣",
  cataclysme: "☄️",
  deferlement: "🌊",
  affaiblissement: "🔻",
  renforcement: "⬆️",
  discipline: "🎖️",
  usurpation: "⚜️",
  mutation: "🧬",
  infestation: "🪳",
  enterrement: "⚰️",
  lien_du_sang: "🫀",
  serment_du_sang: "🩸",
  pacte_du_demon: "⛓️",
  esprit_de_corps: "🫂",
  presage: "🌙",
  apprentissage: "📖",
  impact: "💥",
  execution: "☠️",
  entrave: "⛓️",
  silence: "🤫",
  guerison: "💚",
  inspiration: "📖", afflux: "💎", espionnage: "🕵️", epargne: "🪙", foi: "✨", conquete: "🚩", exploration: "🧭", invention: "⚙️",
  seconde_vie: "🕰️", incineration: "🧨", devoration: "🦷", creuser: "⛏️", retour_differe: "🌀",
  concentration: "🎯",
  entrainement: "🏋️",
  fortifier: "🛠️",
  preincanter: "🕯️",
  remontee: "🔼",
  conferer: "✋",
  declenchement: "🔂",
  dechainement: "🌋",
  force_des_ancetres: "🪬", purete: "🕊️",
  positionnement: "📍",
  seuil_sacrificiel: "📉",
  compagnons: "🐾",
  tuteur: "🎓",
};


/** Icône à peindre pour une capacité de créature.
 *
 *  NEUTRALISATION n'a pas d'icône propre à l'écran : elle montre celle de la
 *  capacité qu'elle vise (`grantAbilityId`), BARRÉE. Et une capacité que subit
 *  une victime (`neutralises`, cf. `neutralisedIds`) se peint barrée elle aussi.
 *  Point unique pour tous les rendus (carte, main, plateau, vignette). */
export function keywordIconFor(
  kw: Keyword | string,
  instance?: Pick<KeywordInstance, "grantAbilityId"> | null,
  neutralises?: Set<string>,
): { symbol: string; keyword: string; barred: boolean } {
  // Neutralisation a désormais SON icône : elle ne vise plus une capacité
  // précise (`grantAbilityId` n'est plus lu), mais toutes celles de la victime.
  return { symbol: KEYWORD_SYMBOLS[kw as Keyword] || "✦", keyword: kw, barred: neutralises?.has(kw) ?? false };
}
