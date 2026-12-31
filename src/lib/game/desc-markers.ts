import type { Card, Keyword, KeywordInstance, KeywordMode, TokenTemplate } from "./types";
import { positionValide } from "./position";
import { LOW_HP_TRIGGER_THRESHOLD } from "./constants";
import type { SafeT } from "@/i18n/config";
import { getAlignmentLabel, getFactionName, getEffectiveAlignment } from "@/lib/card-engine/constants";
import { getFactionForm, getAllianceForm, getRaceForm, type RaceForm } from "@/lib/card-engine/race-forms";
import { cardRaces } from "./races";
import { getKeywordDisplayLabel } from "./keyword-labels";
import { AUTOMATIC_ABILITY_IDS, KEYWORD_DEFAULT_X } from "./abilities";

// Marqueurs de description partagés par les DEUX registres : mots-clés créature
// (keyword-display.ts) et mots-clés de sort (spell-keywords.ts). Une capacité
// comme Sélection ou Appel Suprême existe dans les deux, avec la même
// description — si un seul chemin résolvait les marqueurs, l'autre afficherait
// « {alignment} » brut au joueur.
//
// Ce module ne dépend PAS de spell-keywords.ts : les résolveurs de token, qui
// en ont besoin, sont injectés par keyword-display.ts via `extra`. Sans cette
// séparation, les deux fichiers s'importeraient mutuellement.

export interface MarkerCtx {
  card?: Pick<
    Card,
    | "race" | "race2" | "faction" | "alliance" | "card_alignment" | "entraide_race"
    | "convocation_token_id" | "convocation_tokens" | "lycanthropie_token_id"
  > | null;
  /** Instance : porte la race/faction CIBLÉS et la capacité conférée. */
  instance?: Pick<KeywordInstance, "race" | "faction" | "grantScope" | "grantAbilityId" | "grantX" | "grantY" | "grantMode" | "targetScope" | "recipient" | "y" | "costs" | "alliance" | "mode" | "singulier" | "randomX" | "randomY" | "minX" | "position"> | null;
  /** Esprit de corps : combien de points cette carte gagnerait si elle
   *  déclenchait maintenant (cf. `espritDeCorpsPoints`). Le SEUL champ de ce
   *  contexte qui dépende de l'état de la PARTIE et non de la carte — il n'est
   *  donc renseigné que par les composants de jeu (plateau, main). Absent
   *  (forge, collection, mulligan), la description reste sa forme générique. */
  espritCount?: number | null;
  x?: number | null;
  y?: number | null;
  /** SÉLECTION AU HASARD : X s'affiche « 1 à X ». Lu ici, sinon sur
   *  `instance.randomX` — les appelants qui passent l'instance n'ont rien à
   *  ajouter. */
  randomX?: boolean | null;
  /** Plancher A du « ? » : X s'affiche alors « A à X ». Même repli sur
   *  `instance.minX`. */
  minX?: number | null;
  tokens?: TokenTemplate[];
}

/** « 1 à {max} », localisé — la même formule que les amplitudes composées
 *  (`vocab.composed.content.random_range`), pour que les deux modèles parlent
 *  d'une seule voix sur la carte. */
export function plageAleatoire(max: number, t?: SafeT, min?: number | null): string {
  // Plancher A (> 1) : « 4 à 6 ». Borné au plafond, comme le moteur.
  const a = Math.min(Math.max(1, Math.floor(min ?? 1)), max);
  if (a > 1) {
    return (t?.("vocab.composed.content.random_range_from") ?? "{min} à {max}")
      .replace("{min}", String(a)).replace("{max}", String(max));
  }
  return (t?.("vocab.composed.content.random_range") ?? "1 à {max}").replace("{max}", String(max));
}

// Replis employés quand la carte ne porte pas encore la valeur (carte en cours
// de création dans la forge, entrée legacy sans instance). Le texte FR est
// volontairement l'ANCIENNE formulation générique : le repli ne coûte donc
// aucune rédaction et la forge garde son comportement d'origine.
// Source unique + graine du générateur de vocab, comme COMPOSED_FR.
export const MARKERS_FR: Record<string, string> = {
  // Place exigée par Positionnement — « Tant que cette unité est {position} de
  // votre plateau ».
  "position": "à sa place",
  "position_gauche": "la plus à gauche",
  "position_droite": "la plus à droite",
  "position_centre": "au centre",
  // Phrase nominale entière — « Ajoute en main {race} ».
  "race": "l'unité de la race choisie",
  // Qualificatif POST-NOMINAL — « par allié {race_bare} ». Le repli doit se
  // placer au même endroit que la valeur concrète, d'où « de même race » et
  // non « allié de même race » (qui doublerait le nom).
  "race_bare": "de même race",
  "race_de": "de même race",
  // Après déterminant — « vos {race_pl} ».
  "race_pl": "unités de même race",
  "faction": "votre faction",
  "faction_de": "de même faction",
  "alliance": "votre alliance",
  "alliance_de": "de même alliance",
  "alignment": "du même alignement",
  // Gabarit de l'alignement concret : localisable, contrairement à une
  // préposition recollée dans le résolveur.
  "alignment_of": "d'alignement {a}",
  // Vivier RÉEL des tirages d'alignement (Sélection, Faveur, Invocation,
  // Déchainement…) : l'alignement de la carte ET le neutre.
  "alignment_or_neutral": "d'alignement {a} ou {n}",
  "token": "le token configuré",
  "tokens": "plusieurs tokens",
  // Invocations multiples : phrase spécifique, à l'image de Convocations
  // multiples (« Crée 2 tokens Loups 2/2 et un token Ours 3/3 »). Le repli
  // générique ne sert qu'à la carte en cours de création, avant toute saisie.
  "invocations": "plusieurs unités aléatoires de votre collection",
  "invocations_first_one": "une unité aléatoire de coût {cost}",
  "invocations_first_many": "{count} unités aléatoires de coût {cost}",
  "invocations_more_one": "une de coût {cost}",
  "invocations_more_many": "{count} de coût {cost}",
  "invocations_join": " et ",
  "race_or": " ou ",
  "invocations_of_race": " (parmi les {v})",
  "invocations_of_alliance": " (parmi l'alliance {v})",
  "invocations_of_faction": " (parmi la faction {v})",
  "lycanthrope": "un token X/X",
  "ability": "une capacité",
  "scope": "à une unité alliée (ou à toutes)",
  "scope_target": "à une unité alliée",
  // Esprit de corps EN PARTIE : phrase entièrement recomposée (et non un
  // fragment inséré), pour que le joueur lise le total sans avoir à le
  // calculer. Composée dans describeKeyword, comme Convocations multiples :
  // resolveMarkers ne fait qu'UNE passe, un {faction_de} renvoyé par un résolveur
  // resterait littéral à l'écran.
  "edc_compte": "Gagne {n} fois +1 ATK ou +1 PV au hasard (1 par Esprit de corps que vous avez déjà déclenché).",
  "scope_all": "à toutes vos unités",
  // Usurpation EN PARTIE : ce que la capacité donnerait si elle se
  // déclenchait maintenant, sous sa description (cf. usurpationNote).
  "usurpation_actuel": "Cartes adverses jouées : {n} — actuellement +{x}/+{y}.",
  // Invention : la capacité que la pièce ajoute à la machine, avec son
  // déclencheur SUR LA MACHINE. Vide quand l'Invention n'apporte que des stats.
  "machine_part": " et {ability}",
  "machine_part_timed": " et {ability} ({timing})",
  // Nom de la carte MACHINE (id -1, aucune ligne en base) : lu par
  // CardTextProvider pour l'afficher dans la langue du joueur.
  "machine_name": "Machine",
  // Neutralisation : chez qui la capacité visée est muette.
  "neutralise_cible": "d'une unité ennemie ciblée (ou de toutes)",
  "neutralise_cible_target": "chez une unité ennemie ciblée",
  "neutralise_cible_all": "chez toutes les unités ennemies",
  // Forge X : clause de coût. X au plus ; avec la borne basse A, « de A à X » ;
  // X vide (tout coût) : rien, ou « A au moins » si la borne est posée.
  // « un objet neutre{forge_align} » : rien pour une carte neutre (ou sans
  // alignement), « ou d'alignement Bon » sinon.
  "forge_align": " ou {alignment}",
  // Replis génériques des marqueurs Forge (résolus sans contexte de carte).
  "forge_cout": " de coût X au plus",
  "forge_cout_libre": "",
  "forge_cout_max": " de coût X au plus",
  "forge_cout_range": " de coût {n} à X",
  "forge_cout_min": " de coût {n} au moins",
};

export function marker(key: string, t?: SafeT): string | undefined {
  return t?.(`vocab.markers.${key}`) ?? MARKERS_FR[key];
}

// ─── SINGULIER ──────────────────────────────────────────────────────────────

/** Repli FR du moment de déclenchement, dans la phrase d'aide Singulier. */
const SINGULIER_TIMING_FR: Record<string, string> = {
  entry: "à l'entrée", death: "à la mort", tap: "à l'activation", return: "au retour en main",
  attack: "à l'attaque", end_of_turn: "à la fin du tour", start_of_turn: "au début du tour", draw: "à la pioche",
  low_hp: "sous {n} PV", wound: "quand elle est blessée sans mourir", spell: "à la résolution de l'action",
  delay: "au terme de son Retard",
};
const SINGULIER_HELP_FR = "Se déclenche {timing} si votre deck de départ ne contenait aucune carte en double.";
const SINGULIER_HELP_PERMANENT_FR = "Actif si votre deck de départ ne contenait aucune carte en double.";

/** Phrase d'aide de la condition Singulier, pour un moment de déclenchement
 *  donné (`undefined` = passif/permanent). Localisée par `vocab.singulier.*`,
 *  repli FR. */
export function singulierHelp(mode: KeywordMode | undefined, t?: SafeT): string {
  if (mode === undefined) return t?.("vocab.singulier.help_permanent") ?? SINGULIER_HELP_PERMANENT_FR;
  const timing = (t?.(`vocab.singulier.timing.${mode}`) ?? SINGULIER_TIMING_FR[mode] ?? mode)
    .replace("{n}", String(LOW_HP_TRIGGER_THRESHOLD));
  return (t?.("vocab.singulier.help") ?? SINGULIER_HELP_FR).replace("{timing}", timing);
}

/** Mot « Singulier » tel qu'il s'annonce dans un badge. */
export function singulierLabel(t?: SafeT): string {
  return t?.("vocab.singulier.label") ?? "Singulier";
}

// Race ciblée par CE mot-clé. Priorité à l'instance (Appel Suprême, Sélection
// stockent leur cible sur l'instance), puis au champ dédié d'Entraide, puis à
// la race de la carte elle-même (Loyauté, Totem…).
// Une unité bi-race (race2) vise ses DEUX races quand la cible est la sienne :
// « vos Elfes ou Aigles Géants ».
function targetRaces(kw: string, ctx: MarkerCtx): string[] {
  if (kw === "entraide") {
    const r = ctx.card?.entraide_race ?? ctx.instance?.race;
    return r ? [r] : [];
  }
  if (ctx.instance?.race) return [ctx.instance.race];
  return cardRaces(ctx.card);
}

function raceForms(kw: string, ctx: MarkerCtx, form: RaceForm, t?: SafeT): string | null {
  const forms = targetRaces(kw, ctx).map((r) => getRaceForm(r, form, t)).filter((f): f is string => !!f);
  if (forms.length === 0) return null;
  return forms.join(marker("race_or", t) ?? " ou ");
}

function targetFaction(ctx: MarkerCtx): string | null | undefined {
  return ctx.instance?.faction ?? ctx.card?.faction;
}

export type Resolver = (kw: string, ctx: MarkerCtx, t?: SafeT) => string | null;

export const BASE_RESOLVERS: Record<string, Resolver> = {
  // Positionnement : « la plus à gauche », « au centre », « la plus à droite ».
  position: (_kw, ctx, t) => marker(`position_${positionValide(ctx.instance?.position)}`, t) ?? null,
  race: (kw, ctx, t) => raceForms(kw, ctx, "def", t),
  race_bare: (kw, ctx, t) => raceForms(kw, ctx, "bare", t),
  race_de: (kw, ctx, t) => raceForms(kw, ctx, "de", t),
  race_pl: (kw, ctx, t) => raceForms(kw, ctx, "pl", t),
  faction: (_kw, ctx, t) => {
    const c = targetFaction(ctx);
    return c ? getFactionName(c, t) : null;
  },
  faction_de: (_kw, ctx, t) => getFactionForm(targetFaction(ctx), t),
  alliance: (_kw, ctx, t) => {
    const f = ctx.card?.alliance;
    return f ? getAllianceForm(f, t) : null;
  },
  alliance_de: (_kw, ctx, t) => getAllianceForm(ctx.card?.alliance, t),
  alignment: (kw, ctx, t) => {
    if (!ctx.card) return null;
    const a = getEffectiveAlignment(ctx.card);
    if (!a) return null;
    // Le moteur puise dans l'alignement de la carte ET dans le neutre
    // (selectionAllianceBuckets) : annoncer le seul alignement propre faisait
    // passer pour un bug chaque carte neutre reçue. Trésor le dit déjà dans
    // son gabarit (« … ou neutres »), une source neutre n'a rien à ajouter.
    if (a !== "neutre" && kw !== "tresor") {
      const avecNeutre = marker("alignment_or_neutral", t) ?? "d'alignement {a} ou {n}";
      return avecNeutre.replace(/\{a\}/g, getAlignmentLabel(a, t)).replace(/\{n\}/g, getAlignmentLabel("neutre", t));
    }
    const tmpl = marker("alignment_of", t) ?? "d'alignement {a}";
    return tmpl.replace(/\{a\}/g, getAlignmentLabel(a, t));
  },
  ability: (_kw, ctx, t) => {
    const id = ctx.instance?.grantAbilityId;
    return id ? getKeywordDisplayLabel(id as Keyword, t) : null;
  },
  machine_part: (_kw, ctx, t) => {
    const id = ctx.instance?.grantAbilityId;
    if (!id) return "";
    const label = getKeywordDisplayLabel(id as Keyword, t)
      .replace(/X/g, String(ctx.instance?.grantX ?? 1))
      .replace(/Y/g, String(ctx.instance?.grantY ?? 0));
    if (AUTOMATIC_ABILITY_IDS.has(id)) return (marker("machine_part", t) ?? "").replace("{ability}", label);
    const mode = ctx.instance?.grantMode ?? "entry";
    const timing = (t?.(`vocab.singulier.timing.${mode}`) ?? SINGULIER_TIMING_FR[mode] ?? mode)
      .replace("{n}", String(LOW_HP_TRIGGER_THRESHOLD));
    return (marker("machine_part_timed", t) ?? "").replace("{ability}", label).replace("{timing}", timing);
  },
  forge_align: (_kw, ctx, t) => {
    const a = ctx.card ? getEffectiveAlignment(ctx.card) : null;
    if (!a || a === "neutre") return "";
    const al = (marker("alignment_of", t) ?? "d'alignement {a}").replace(/\{a\}/g, getAlignmentLabel(a, t));
    return (marker("forge_align", t) ?? " ou {alignment}").replace(/\{alignment\}/g, al);
  },
  forge_cout: (_kw, ctx, t) => {
    const a = ctx.instance?.minX ?? ctx.minX;
    return a != null && a > 1
      ? (marker("forge_cout_range", t) ?? "").replace(/\{n\}/g, String(a))
      : marker("forge_cout_max", t) ?? null;
  },
  forge_cout_libre: (_kw, ctx, t) => {
    const a = ctx.instance?.minX ?? ctx.minX;
    return a != null && a > 1 ? (marker("forge_cout_min", t) ?? "").replace(/\{n\}/g, String(a)) : "";
  },
  neutralise_cible: (_kw, ctx, t) =>
    marker(ctx.instance?.targetScope === "all_enemies" ? "neutralise_cible_all" : "neutralise_cible_target", t) ?? null,
  scope: (_kw, ctx, t) => {
    const sc = ctx.instance?.grantScope;
    if (sc === "all_allies") return marker("scope_all", t) ?? null;
    if (sc === "target") return marker("scope_target", t) ?? null;
    return null;
  },
  // Invocations multiples : énumère ce qui sera RÉELLEMENT invoqué — « une
  // créature aléatoire de coût 4, une de coût 5 et une de coût 6 (parmi les
  // Hommes-Bêtes) ». Les coûts identiques sont groupés, comme Convocations
  // multiples groupe les tokens identiques. Sans liste saisie, on retombe sur
  // le repli générique.
  invocations: (_kw, ctx, t) => {
    const list = (ctx.instance?.costs ?? []).filter((n) => typeof n === "number" && n > 0);
    if (list.length === 0) return null;

    // Groupement par coût, en conservant l'ordre de première apparition.
    const groups: { cost: number; count: number }[] = [];
    for (const cost of list) {
      const g = groups.find((x) => x.cost === cost);
      if (g) g.count++;
      else groups.push({ cost, count: 1 });
    }

    const parts = groups.map((g, i) => {
      const key = i === 0
        ? (g.count > 1 ? "invocations_first_many" : "invocations_first_one")
        : (g.count > 1 ? "invocations_more_many" : "invocations_more_one");
      return (marker(key, t) ?? "")
        .replace(/\{cost\}/g, String(g.cost))
        .replace(/\{count\}/g, String(g.count));
    });

    const joined = parts.length === 1
      ? parts[0]
      : `${parts.slice(0, -1).join(", ")}${marker("invocations_join", t) ?? " et "}${parts[parts.length - 1]}`;

    // Restriction de pool : race, faction ou alliance, sinon l'alignement
    // (implicite, non dit). La race et la faction se cumulent côté moteur :
    // les deux sont dites. L'alliance n'est dite que sans faction — une faction
    // appartient à une seule alliance, la répéter n'apprendrait rien.
    const race = ctx.instance?.race;
    const alliance = ctx.instance?.alliance;
    const faction = ctx.instance?.faction;
    const suffix = [
      race ? (marker("invocations_of_race", t) ?? "").replace(/\{v\}/g, race) : "",
      faction
        ? (marker("invocations_of_faction", t) ?? "").replace(/\{v\}/g, getFactionName(faction, t))
        : !race && alliance
          ? (marker("invocations_of_alliance", t) ?? "").replace(/\{v\}/g, alliance)
          : "",
    ].join("").replace(/\)\s*\(/g, ", ");
    return joined + suffix;
  },
};

/**
 * Substitue les marqueurs nommés puis X/Y.
 *
 * Ordre : marqueurs D'ABORD, X/Y ENSUITE — certains replis portent eux-mêmes un
 * gabarit (« un token X/X ») qui resterait littéral dans l'ordre inverse. Les
 * résolveurs consomment `ctx.x` directement, jamais la chaîne.
 *
 * Un marqueur sans valeur retombe sur sa forme générique ; un marqueur inconnu
 * reste littéral plutôt que de produire « undefined » à l'écran.
 */
export function resolveMarkers(
  text: string,
  kw: string,
  ctx: MarkerCtx,
  t?: SafeT,
  extra?: Record<string, Resolver>,
): string {
  let s = text.replace(/\{(\w+)\}/g, (literal, key: string) => {
    const resolver = extra?.[key] ?? BASE_RESOLVERS[key];
    return resolver?.(kw, ctx, t) ?? marker(key, t) ?? literal;
  });
  // X ABSENT : on retombe sur le X implicite de la capacité (KEYWORD_DEFAULT_X)
  // avant de renoncer. Sans ce repli, une capacité devenue scalable après coup
  // décrivait « +X/+X à vos alliés » sur toutes les cartes d'avant la
  // conversion — la lettre à l'écran, au lieu du chiffre qu'elles appliquent
  // réellement. Même repli, même table et même raison que du côté du LIBELLÉ
  // (applyKeywordValueToLabel).
  const x = ctx.x ?? KEYWORD_DEFAULT_X[kw];
  if (x != null) {
    const alea = (ctx.randomX ?? ctx.instance?.randomX) === true && x > 1;
    s = s.replace(/X/g, alea ? plageAleatoire(x, t, ctx.minX ?? ctx.instance?.minX) : String(x));
  }
  const y = ctx.y ?? ctx.instance?.y;
  if (y != null) {
    // Déchainement au hasard : « coût 1 à Y ».
    const aleaY = ctx.instance?.randomY === true && y > 1;
    s = s.replace(/Y/g, aleaY ? plageAleatoire(y, t) : String(y));
  }
  return s;
}

/** USURPATION en partie : ligne affichée sous la description — le nombre de
 *  cartes adverses jouées qui comptent, et le gain que cela donnerait
 *  maintenant (X/Y PAR CARTE multipliés). */
export function usurpationNote(n: number, x: number, y: number, t?: SafeT): string {
  return (marker("usurpation_actuel", t) ?? "")
    .replace("{n}", String(n))
    .replace("{x}", String(x * n))
    .replace("{y}", String(y * n));
}
