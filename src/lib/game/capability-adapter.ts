// Adaptateur legacy → modèle unifié (refonte des capacités).
//
// `deriveCapabilities(card)` traduit les trois structures historiques
// (`spell_keywords[]`, `keywords[]` + `keyword_instances[]`, plus les colonnes
// scalaires : entraide_race, convocation_token_id, convocation_tokens,
// lycanthropie_token_id) en `Capability[]`, SANS changer le comportement en jeu.
//
// Invariant de sûreté (cf. plan) : seul le set « multi-mode curé »
// (CURATED_MULTIMODE_IDS) voit son `trigger` routé par déclencheur dans le
// moteur (`capsByTrigger`). Pour tous les autres ids, le moteur découvre la
// capacité via `hasCapability(id)` quel que soit le déclencheur ; leur `trigger`
// est donc cosmétique/taxonomique. L'adaptateur respecte malgré tout le
// déclencheur « naturel » (on_play / on_death / automatic) pour que la forge et
// l'UI affichent la bonne catégorie.

import {
  AUTOMATIC_ABILITY_IDS,
  CURATED_MULTIMODE_IDS,
  DEATH_NATURE_IDS,
  SPELL_KEYWORDS,
  TOKEN_FIRING_MODES,
  isCreatureKwShadowedBySpell,
} from "./abilities";
import { orderedKeywordSlots, parseXValuesFromEffectText } from "./keyword-labels";
import { orderCapabilitiesByAuthor } from "./composed-position";
import { creatureScopes, porteeValide, spellScopes } from "./target-scope";
import type {
  Capability,
  CapabilityTargetSlot,
  CapabilityTrigger,
  Card,
  KeywordInstance,
  KeywordMode,
} from "./types";

function pruneParams(
  p: { x?: number | null; y?: number | null; attack?: number | null; health?: number | null; randomX?: boolean | null; randomY?: boolean | null; minX?: number | null },
): Capability["params"] {
  const out: { x?: number; y?: number; attack?: number; health?: number; randomX?: boolean; randomY?: boolean; minX?: number } = {};
  if (p.x != null) out.x = p.x;
  if (p.y != null) out.y = p.y;
  if (p.attack != null) out.attack = p.attack;
  if (p.health != null) out.health = p.health;
  // Sélection au hasard : le drapeau voyage avec le X, sinon les lecteurs du
  // modèle unifié (selectionAmplitudeOnPlay) ne le verraient jamais.
  if (p.randomX === true) out.randomX = true;
  // Plancher A ; 1 est la valeur neutre. Il voyage aussi SANS « ? » : Forge X
  // en fait une borne basse de son plafond. Les autres capacités ne le lisent
  // que sous le « ? » (cf. plancherAleatoire), rien ne change pour elles.
  if (p.minX != null && p.minX > 1) out.minX = p.minX;
  if (p.randomY === true) out.randomY = true;
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Déclencheur « naturel » d'un keyword créature selon son mode legacy. Pour le
 *  mode par défaut (undefined), on classe selon la taxonomie : curé → on_play,
 *  mort-intrinsèque → on_death, passif/auto → automatic, sinon on_play. */
function triggerForCreatureMode(id: string, mode: KeywordMode | undefined): CapabilityTrigger {
  if (mode === "death") return "on_death";
  if (mode === "tap") return "on_activation";
  if (mode === "return") return "on_return";
  if (mode === "end_of_turn") return "on_end_of_turn";
  if (mode === "start_of_turn") return "on_start_of_turn";
  if (mode === "attack") return "on_attack";
  if (mode === "draw") return "on_draw";
  if (mode === "low_hp") return "on_low_hp";
  if (mode === "wound") return "on_wound";
  if (mode === "delay") return "on_delay";
  if (mode === "end_of_turn_in_hand") return "on_end_of_turn_in_hand";
  if (mode === "start_of_turn_in_hand") return "on_start_of_turn_in_hand";
  if (mode === "end_of_turn_in_graveyard") return "on_end_of_turn_in_graveyard";
  // mode === undefined
  if (CURATED_MULTIMODE_IDS.has(id)) return "on_play";
  if (DEATH_NATURE_IDS.has(id)) return "on_death";
  if (AUTOMATIC_ABILITY_IDS.has(id)) return "automatic";
  return "on_play";
}

/** Inverse de `triggerForCreatureMode` : le `mode` de `keyword_instances` qui
 *  produit ce déclencheur.
 *
 *  Nécessaire parce que les DEUX représentations font autorité à des endroits
 *  différents. La forge et le modèle Capability parlent en déclencheurs
 *  (`on_death`, `on_attack`…), mais TOUS les chemins curés du moteur lisent
 *  `card.keyword_instances` filtré par `mode` — la pioche, la fin de tour,
 *  l'attaque, le retour, les bas PV, la mort, l'activation. Conférer une
 *  capacité curée sans poser son instance revient donc à ne rien conférer.
 *
 *  `undefined` pour `on_play` (mode absent = entrée en jeu, par convention) et
 *  pour les déclencheurs qui n'ont pas de mode : `automatic` se lit à la simple
 *  présence du mot-clé, `spell_resolution` n'appartient pas à une créature. */
export function modeForCreatureTrigger(trigger: CapabilityTrigger): KeywordMode | undefined {
  switch (trigger) {
    case "on_death": return "death";
    case "on_activation": return "tap";
    case "on_return": return "return";
    case "on_end_of_turn": return "end_of_turn";
    case "on_start_of_turn": return "start_of_turn";
    case "on_attack": return "attack";
    case "on_draw": return "draw";
    case "on_low_hp": return "low_hp";
    case "on_wound": return "wound";
    case "on_delay": return "delay";
    case "on_end_of_turn_in_hand": return "end_of_turn_in_hand";
    case "on_start_of_turn_in_hand": return "start_of_turn_in_hand";
    case "on_end_of_turn_in_graveyard": return "end_of_turn_in_graveyard";
    default: return undefined;
  }
}

/** Ce déclencheur peut-il PARTIR sur un jeton ?
 *
 *  Un token n'entre jamais en jeu par `playCard` : « à l'entrée » n'y sera
 *  jamais joué, et une capacité qui le porte est muette. Même mur que les
 *  mots-clés curés du registre (cf. `tokenRequiresMode`), appliqué aux effets
 *  composés.
 *
 *  DÉRIVÉ de `TOKEN_FIRING_MODES` plutôt que saisi en double : les deux listes
 *  disent la même chose dans deux vocabulaires, et les tenir à la main
 *  garantissait qu'elles divergeraient. */
export function isTokenFiringTrigger(trigger: CapabilityTrigger): boolean {
  const mode = modeForCreatureTrigger(trigger);
  return mode != null && TOKEN_FIRING_MODES.has(mode);
}

/** Un effet composé porté par un OBJET partira-t-il sur ce déclencheur ?
 *
 *  Un objet vit deux vies, et ses déclencheurs se répartissent entre les deux :
 *   - les siennes propres — `on_play` (sa pose) et `on_draw` (sa pioche) — se
 *     résolvent depuis l'objet lui-même ;
 *   - toutes les autres sont GREFFÉES sur son porteur et parlent aux événements
 *     de celui-ci : sa mort, son attaque, son retour, son activation, sa fin de
 *     tour, ses bas PV.
 *
 *  Deux ne partiront JAMAIS : `on_end_of_turn_in_hand` et sa jumelle de début
 *  de tour. Les boucles qui balaient la main écartent explicitement tout ce
 *  qui n'est pas une créature (`buildTurnPhaseQueue`), et un objet n'a pas de
 *  porteur en main. Les proposer à l'auteur serait lui promettre un effet muet
 *  — le même défaut que `tokenRequiresMode` évite côté jetons. */
export function isItemFiringTrigger(trigger: CapabilityTrigger): boolean {
  // `on_wound` (Blessure) : écarté par DÉCISION D'AUTEUR, pas par impossibilité
  // — greffé sur le porteur, il partirait. Les objets ne l'offrent pas dans ce
  // premier lot ; le rouvrir tient à cette seule ligne.
  // `on_delay` (Retard X) : armé quand une CRÉATURE est jouée — un objet ne
  // passe pas par ce chemin, son Retard ne partirait jamais.
  return trigger !== "on_end_of_turn_in_hand" && trigger !== "on_start_of_turn_in_hand" && trigger !== "on_end_of_turn_in_graveyard" && trigger !== "on_wound" && trigger !== "on_delay";
}

/** Cadences auxquelles un EMBLÈME peut réagir.
 *
 *  Un emblème est posé à l'arrivée de sa carte ; son `trigger` ne dit donc pas
 *  QUAND poser, mais à quoi il réagira ensuite, chez son porteur. Ce sont les
 *  événements que `fireEmblemsForEvent` fait parler — plus la fin et le début
 *  de tour, qui passent par `endOfTurnQueue` / `startOfTurnQueue` (seuls
 *  chemins capables de suspendre sur un choix).
 *
 *  `spell_resolution` n'en fait PAS partie, et c'est le cœur du défaut réparé :
 *  l'éditeur ne proposait que lui sur un sort, si bien qu'un emblème de sort
 *  était stocké avec une cadence à laquelle rien ne répond jamais. La pioche non
 *  plus : elle n'a pas de sens comme cadence permanente. */
const EMBLEM_CADENCES: ReadonlySet<CapabilityTrigger> = new Set<CapabilityTrigger>([
  "on_play", "on_death", "on_attack", "on_return", "on_activation", "on_low_hp", "on_end_of_turn", "on_start_of_turn",
]);

export function isEmblemCadence(trigger: CapabilityTrigger | undefined): boolean {
  return trigger != null && EMBLEM_CADENCES.has(trigger);
}

/** Cadence par défaut d'un emblème : la fin de tour, comme le lit le moteur
 *  quand `Emblem.trigger` est absent. */
export const DEFAULT_EMBLEM_CADENCE: CapabilityTrigger = "on_end_of_turn";

/** Liste d'instances effective d'une créature, reproduisant la sémantique de
 *  `hasKwInMode` : on part des `keyword_instances` quand elles existent et on
 *  synthétise une instance on-play pour chaque `keywords[]` non représenté
 *  (métadonnée jamais peuplée). Sans `keyword_instances`, chaque `keywords[]`
 *  est traité comme on-play. */
function effectiveCreatureInstances(card: Card): KeywordInstance[] {
  // Tri MUTUALISÉ avec l'affichage (`buildKeywordDisplayEntries`) : les icônes de
  // la carte et l'ordre de résolution du moteur sont ainsi le même ordre par
  // construction, et non par coïncidence — ils avaient précisément divergé.
  return orderedKeywordSlots(card).map(
    ({ id, instance }) => instance ?? ({ id } as KeywordInstance),
  );
}

function deriveSpellCapabilities(card: Card): Capability[] {
  const caps: Capability[] = [];

  // 1) Effets de sort prédéfinis (spell_keywords) → résolution, immédiat.
  (card.spell_keywords ?? []).forEach((sk, i) => {
    const def = SPELL_KEYWORDS[sk.id];
    // Portée « toutes » : plus de cible à désigner, le slot disparaît.
    const scope = porteeValide(sk.targetScope, spellScopes(sk.id));
    const targets: CapabilityTargetSlot[] =
      def?.needsTarget && def.targetType && !scope ? [{ type: def.targetType, label: def.label }] : [];
    caps.push({
      uid: `sk_${i}`,
      trigger: "spell_resolution",
      effectKind: "immediate",
      abilityId: sk.id,
      params: pruneParams({ x: sk.amount, attack: sk.attack, health: sk.health, randomX: sk.randomX, randomY: sk.randomY, minX: sk.minX }),
      race: sk.race,
      clan: sk.clan,
      // invocations_multiples : liste des coûts + restriction de pool, portées
      // par l'instance de sort.
      costs: sk.costs,
      faction: sk.faction,
      // compagnons : cartes liées mélangées dans le deck du lanceur.
      linkedCardIds: sk.linkedCardIds,
      // invention : la capacité ajoutée à la machine.
      ...(sk.grantAbilityId ? { machinePart: { grantAbilityId: sk.grantAbilityId, grantX: sk.grantX, grantY: sk.grantY, grantMode: sk.grantMode } } : {}),
      tokenId: sk.token_id ?? undefined,
      targets,
      ...(scope ? { targetScope: scope } : {}),
      // Singulier : la condition suit l'effet dans le modèle unifié.
      ...(sk.singulier === true ? { singulier: true } : {}),
      // Retard X : l'effet est différé (cf. lib/game/retard.ts).
      ...(sk.delay ? { delay: sk.delay } : {}),
      // Durée de l'emblème posé (Fierté du clan X) ; absente = permanent.
      ...(sk.duration != null && sk.duration > 0 ? { duration: sk.duration } : {}),
    });
  });

  // 2) Mots-clés créature portés par le sort → conférés (grant), à la
  //    résolution. On saute ceux « ombragés » par leur jumeau spell_keyword
  //    (ex. convocations_multiples ↔ invocation_multiple) : l'effet passe par le
  //    sort, pas par un don.
  (card.keywords ?? []).forEach((kw, k) => {
    if (isCreatureKwShadowedBySpell(kw, card.spell_keywords, card.keyword_instances)) return;
    const inst = card.keyword_instances?.find((x) => x.id === kw);
    const scope = inst?.grantScope ?? "target";
    const targets: CapabilityTargetSlot[] =
      scope === "target" ? [{ type: "friendly_creature", label: "Cible du don" }] : [];
    caps.push({
      uid: `grant_${k}`,
      trigger: "spell_resolution",
      effectKind: "grant",
      abilityId: kw,
      grantScope: scope,
      // Déclencheur CHEZ LA RECEVEUSE. Une passive n'en a pas : la présence du
      // mot-clé lui suffit, et un mode posé à tort la rendrait muette.
      ...(inst?.grantMode && !AUTOMATIC_ABILITY_IDS.has(kw) ? { grantTrigger: triggerForCreatureMode(kw, inst.grantMode) } : {}),
      // `y` : second membre des mots-clés à couple (Gloire +X/+Y). Sans lui le
      // don retombait sur le +Y=1 de repli, quelle que soit la saisie du forge.
      params: pruneParams({ x: inst?.x, y: inst?.y }),
      targets,
      // Positionnement conféré par une action : la place exigée voyage avec le don.
      ...(kw === "positionnement" && inst?.position ? { place: inst.position } : {}),
      ...(inst?.singulier === true ? { singulier: true } : {}),
    });
  });

  return caps;
}

function deriveCreatureCapabilities(card: Card): Capability[] {
  const insts = effectiveCreatureInstances(card);
  const textX = parseXValuesFromEffectText(card.effect_text);

  return insts.map((inst, i) => {
    const id = inst.id as unknown as string;
    const mode = inst.mode;
    const trigger = triggerForCreatureMode(id, mode);

    // Résolution du X façon getKwX : inst.x prioritaire ; sinon, en mode défaut
    // uniquement, repli sur la notation [Keyword X] de effect_text.
    let x: number | undefined = inst.x ?? undefined;
    if (x == null && mode == null) {
      const fromText = textX[inst.id];
      if (fromText != null) x = fromText;
    }

    let params: Capability["params"];
    if (id === "gloire") {
      // x = bonus ATK (+X), y = bonus PV (+Y).
      params = pruneParams({ attack: x, health: inst.y });
    } else {
      params = pruneParams({ x, randomX: inst.randomX, randomY: inst.randomY, minX: inst.minX });
    }

    let race = inst.race;
    const clan = inst.clan;
    let tokenId: number | null | undefined;
    let tokens = undefined as Capability["tokens"];

    if (id === "entraide") race = card.entraide_race ?? race ?? undefined;
    if (id === "convocation") {
      tokenId = card.convocation_token_id ?? undefined;
      tokens = card.convocation_tokens ?? undefined;
    }
    if (id === "convocations_multiples") {
      tokens = card.convocation_tokens ?? undefined;
    }
    if (id === "lycanthropie") {
      tokenId = card.lycanthropie_token_id ?? undefined;
    }

    return {
      uid: `cw_${i}`,
      trigger,
      effectKind: "immediate" as const,
      abilityId: id,
      params,
      race,
      clan,
      // invocations_multiples : la liste des coûts et la restriction de pool
      // voyagent avec la capacité (elles vivent dans keyword_instances /
      // spell_keywords, pas dans une colonne dédiée).
      costs: inst.costs,
      faction: inst.faction,
      // compagnons : ids des cartes liées, même logement JSONB.
      linkedCardIds: inst.linkedCardIds,
      tokenId,
      tokens,
      targets: [],
      ...(porteeValide(inst.targetScope, creatureScopes(id)) ? { targetScope: inst.targetScope } : {}),
      ...(id === "positionnement" ? { place: inst.position } : {}),
      // Singulier : porté par la capacité dérivée, pour qu'un retrait chez un
      // joueur non singleton touche `capabilities` ET `keyword_instances`.
      ...(inst.singulier === true ? { singulier: true } : {}),
      // Retard X : nombre de tours avant le déclenchement (mode "delay").
      ...(mode === "delay" && inst.delay ? { delay: inst.delay } : {}),
    };
  });
}

// NOTE (refonte, fin de phase B) — surfaces moteur déjà branchées sur ce modèle
// (via getCapabilities) : présence des keywords (hasKw), gating par déclencheur
// (hasKwInMode / cardHasKwOnPlay), valeurs X (getKwX), résolution des sorts
// (spellResolutionInstances → resolveSpellKeywords) et don (applyGrantCapability).
// RESTE à brancher avant la phase F (suppression des colonnes legacy) : les
// résolveurs d'effets curés mort/tap/retour (resolveCuratedKeywordEffect et ses
// appelants qui lisent keyword_instances), la lecture `charge` de
// createCardInstance. Ces
// chemins lisent des colonnes que la forge continue de peupler jusqu'en phase D,
// donc restent cohérents d'ici là.

/** Traduit une carte legacy en `Capability[]`, iso-comportement. Pur. */
export function deriveCapabilities(card: Card): Capability[] {
  return card.card_type === "spell"
    ? deriveSpellCapabilities(card)
    : deriveCreatureCapabilities(card);
}

/** Réordonnancement dans l'ORDRE D'AUTEUR (cf. composed-position.ts) :
 *  mots-clés selon `keywords[]` (créature) ou `spell_keywords[]` (sort), effets
 *  composés à leur `position`, le reste en queue.
 *
 *  Appliqué APRÈS le choix de la source, donc aussi bien aux capacités
 *  PERSISTÉES qu'aux dérivées. C'est indispensable : `getCapabilities` privilégie
 *  `card.capabilities` quand la colonne existe — c'est-à-dire pour toutes les
 *  cartes de la forge — et cette colonne a été écrite AVANT que la dérivation ne
 *  respecte `keywords[]`. Sur « Devin du Ciel Fendu », Préincanter se résolvait
 *  toujours avant Divination, et ne pouvait donc pas voir le sort que Divination
 *  venait de placer sur le dessus du deck.
 *
 *  Réordonner à la LECTURE plutôt que réécrire la base : aucune migration, les
 *  cartes existantes sont corrigées d'un coup, et les `uid` — qui servent de
 *  clé aux pickers composés — restent inchangés. */
// Mémoïsation par objet `card`. Le moteur remplace toujours `card` par une copie
// immuable quand il mute les keywords (grant / silence / corruption), donc une
// nouvelle identité d'objet ⇒ re-dérivation correcte. Évite de re-dériver à
// chaque `hasKw` dans les boucles de combat.
const capabilitiesMemo = new WeakMap<Card, Capability[]>();

/** Renvoie `card.capabilities` si présent (carte backfillée), sinon le dérive
 *  des structures legacy (mémoïsé). Point d'entrée unique pour le moteur. */
export function getCapabilities(card: Card): Capability[] {
  const hit = capabilitiesMemo.get(card);
  if (hit) return hit;

  let caps: Capability[];
  if (card.capabilities) {
    // Carte backfillée. MAIS les mots-clés conférés au runtime
    // (applyGrantedKeyword : raid, bouclier, traque…, ou corruption) sont
    // poussés dans `card.keywords` SANS toucher `capabilities`. Sans ce merge,
    // `hasKw()` ne les voit pas sur une carte au modèle capabilities → un raid
    // accordé ne lèverait pas le mal d'invocation, etc. On dérive donc une
    // capacité pour chaque keyword absent des capabilities et on l'ajoute.
    const present = new Set(card.capabilities.map((c) => c.abilityId));
    // On exclut les mots-clés créature « ombragés » par leur jumeau-sort déjà
    // présent (ex. convocations_multiples ↔ invocation_multiple). Sans ça, ils
    // sont vus comme « manquants » (id snake_case ≠ id du sort) et la
    // ré-dérivation ci-dessous, qui repart de `card.spell_keywords` (conservés
    // par le spread), DUPLIQUE toutes les capacités de sort → effet joué deux
    // fois (ex. Seconde Tournée invoquait 8 jetons au lieu de 4).
    const extra = ((card.keywords ?? []) as unknown as string[]).filter(
      (kw) => !present.has(kw) && !isCreatureKwShadowedBySpell(kw, card.spell_keywords, card.keyword_instances),
    );
    caps = extra.length
      ? [...card.capabilities, ...deriveCapabilities({ ...card, capabilities: null, keywords: extra as unknown as Card["keywords"] })]
      : card.capabilities;
    // DON DÉLIBÉRÉ d'une capacité que l'action applique AUSSI elle-même
    // (Renforcement +2/+2, et confère Renforcement +3/+0 à la blessure). Son id
    // est déjà « présent » par la forme action : sans ce rattrapage, une carte
    // enregistrée avant l'exception ne conférait rien. Dérivé SANS les
    // spell_keywords, pour ne pas rejouer les effets de l'action.
    const dons = card.card_type !== "spell" ? [] : ((card.keywords ?? []) as unknown as string[]).filter(
      (kw) => present.has(kw) && !extra.includes(kw)
        && (card.keyword_instances ?? []).some((k) => (k.id as unknown as string) === kw && k.grantMode)
        && !card.capabilities!.some((c) => c.abilityId === kw && c.effectKind === "grant"),
    );
    if (dons.length) {
      caps = [...caps, ...deriveCapabilities({ ...card, capabilities: null, spell_keywords: null, keywords: dons as unknown as Card["keywords"] })
        .filter((c) => c.effectKind === "grant")];
    }
    // Réalignement des triggers périmés. Une capacité backfillée peut porter un
    // `trigger` antérieur au mapping des modes curés (ex. Prêtresse de la Lune :
    // selection / Maîtresse des Ombres : remontee — keyword_instances dit
    // end_of_turn mais le capabilities[] garde on_play). Le MODE de
    // keyword_instances fait autorité : si le trigger stocké ne correspond à
    // AUCUNE instance de ce mot-clé, on le réaligne sur la première. Les capacités
    // sans instance (composées, mots-clés conférés) et celles déjà cohérentes
    // sont laissées telles quelles → aucun changement de comportement hors cartes
    // réellement incohérentes.
    const instList = card.keyword_instances ?? [];
    if (instList.length) {
      caps = caps.map((c) => {
        // JAMAIS sur un DON (effectKind "grant") : sur un sort qui confère un
        // mot-clé, l'instance porte x/y/grantScope mais pas de `mode` — et le
        // mode d'un mot-clé conféré décrirait de toute façon son déclencheur une
        // fois SUR la créature, pas le moment où le sort le donne. Sans cette
        // exclusion, `spell_resolution` était réaligné en `automatic` et la
        // phase de don de playCard ne trouvait plus rien : tout sort conférant
        // un mot-clé passif (Force des ancêtres, Gloire, Résistance…) était
        // silencieusement sans effet.
        if (c.effectKind === "grant") return c;
        // Ni sur les effets PROPRES d'une action : ses instances ne décrivent
        // que ce qu'elle confère. Une action qui applique Renforcement et le
        // confère aussi voyait son +X/+Y immédiat réaligné sur le déclencheur
        // du don, donc jamais résolu.
        if (card.card_type === "spell") return c;
        const valid = instList.filter((i) => i.id === c.abilityId).map((i) => triggerForCreatureMode(c.abilityId, i.mode));
        if (!valid.length || valid.includes(c.trigger)) return c;
        return { ...c, trigger: valid[0] };
      });
    }
  } else {
    caps = deriveCapabilities(card);
  }

  caps = orderCapabilitiesByAuthor(card, caps);
  capabilitiesMemo.set(card, caps);
  return caps;
}
