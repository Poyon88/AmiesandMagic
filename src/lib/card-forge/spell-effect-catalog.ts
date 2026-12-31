// Catalogue unique des effets proposés à l'auteur d'un SORT dans la forge.
//
// Historiquement la forge présentait trois zones cloisonnées (« + Effet du
// sort » = spell_keywords, « + Conférer » = mots-clés créature portés par le
// sort, « Effets composés » = Capability.composed). Ce catalogue les réunit en
// une seule liste, sans rien changer au modèle de données : chaque entrée dit
// simplement SOUS QUELLE FORME l'effet est persisté.
//
//  - `composed` : l'effet a un équivalent EXACT dans l'interpréteur composé.
//    On insère un ComposedEffect préréglé, ensuite librement éditable (bord,
//    nombre, appartenance…). Le vocabulaire reste lisible sur la carte :
//    composedIcon() réutilise déjà l'icône et le nom du mot-clé le plus proche
//    (dégâts à toutes les unités ennemies → « Déferlement », etc.).
//  - `curated` : mécanique singulière sans équivalent composé (Relancer,
//    Déchainement, Silence…). L'entrée reste un spell_keyword résolu par le
//    moteur historique — la fusion est côté FORMULAIRE, pas côté moteur.
//
// Règle de tri d'une entrée : elle n'est `composed` que si la sémantique legacy
// est reproduite À L'IDENTIQUE. Tout ce qui demanderait une décomposition en
// plusieurs lignes reste `curated` : mieux vaut une mécanique intacte qu'un
// preset qui ment. Une contrainte implicite (Entrainement = « même alliance
// que le sort ») se porte par un CONTENU dédié, pas par un TargetSpec.

import type { ComposedEffect, SpellKeywordId, TargetSpec } from "@/lib/game/types";
import { SPELL_KEYWORD_LABELS, SPELL_KEYWORD_SYMBOLS } from "@/lib/game/spell-keywords";

export type SpellEffectCatalogEntry =
  | { kind: "composed"; id: string; label: string; symbol: string; preset: ComposedEffect }
  | { kind: "curated"; id: SpellKeywordId; label: string; symbol: string };

const board = (over: Partial<TargetSpec>): TargetSpec => ({
  entity: "unit", count: 1, side: "enemy", location: "board", designation: "choice", ...over,
});

/** Préréglages composés, keyés par l'id du mot-clé de sort équivalent. */
const COMPOSED_PRESETS: Partial<Record<SpellKeywordId, ComposedEffect>> = {
  impact: { content: "deal_damage", magnitude: { x: 1 }, target: board({ entity: "both", side: "any" }) },
  deferlement: { content: "deal_damage", magnitude: { x: 1 }, target: board({ count: "all", designation: "automatic" }) },
  cataclysme: { content: "deal_damage", magnitude: { x: 1 }, target: board({ count: "all", side: "any", designation: "automatic" }) },
  // Tempête = X points répartis un à un : c'est exactement la désignation "scatter".
  tempete: { content: "deal_damage", magnitude: { x: 1 }, target: board({ designation: "scatter" }) },
  // Siphon : les dégâts, plus X PV au héros par cible touchée.
  siphon: { content: "siphon", magnitude: { x: 1 }, target: board({}) },
  // Domination : prise de contrôle permanente, cibles et plafond de coût réglables.
  domination: { content: "domination", target: board({}) },
  entrave: { content: "paralyze", magnitude: { x: 1 }, target: board({}) },
  execution: { content: "destroy", target: board({ side: "any" }) },
  remontee: { content: "bounce", target: board({ side: "any" }) },
  renforcement: { content: "buff", magnitude: { x: 1, y: 1 }, target: board({ side: "ally" }) },
  affaiblissement: { content: "debuff", magnitude: { x: 1, y: 1 }, target: board({}) },
  guerison: { content: "heal", magnitude: { x: 1 }, target: board({ entity: "both", side: "ally" }) },
  // Le mot-clé de sort Poison POSE l'état empoisonné sur sa cible ; il ne la
  // rend pas empoisonneuse. Son équivalent composé est donc le contenu
  // `poison`, surtout pas un `grant_keyword` du mot-clé du même nom.
  poison: { content: "poison", target: board({}) },
  // Malédiction : exil différé de la cible. La forme composée ouvre le nombre
  // de cibles et le plafond de coût (filtre « coût max »), comme Domination.
  malediction: { content: "malediction", target: board({}) },
  inspiration: { content: "draw_cards", magnitude: { x: 1 } },
  afflux: { content: "gain_mana", magnitude: { x: 1 } },
  pillage: { content: "discard", magnitude: { x: 1 } },
  convocation_simple: { content: "summon_token", magnitude: { x: 1 }, tokenId: null },
  exhumation: { content: "exhumation", magnitude: { x: 1 }, target: board({ side: "ally", location: "graveyard" }) },
  // Rappel : cimetière allié → main ; la nature (unités / sorts) se règle ensuite.
  rappel: { content: "rappel", target: board({ side: "ally", location: "graveyard" }) },
  // Invocation X : le coût X est EXACT (pas un plafond) — cf. resolveInvocationSummon.
  invocation: { content: "invocation", magnitude: { x: 1 } },
  epargne: { content: "epargne", magnitude: { x: 1 } },
  foi: { content: "foi", magnitude: { x: 1 } },
  conquete: { content: "conquete", magnitude: { x: 1 } },
  // Entrainement X : contenu dédié, l'alliance reste celle de la carte.
  entrainement: { content: "entrainement", magnitude: { x: 1 } },
  exploration: { content: "exploration", magnitude: { x: 1 } },
  incineration: { content: "incineration", magnitude: { x: 1 }, target: board({ entity: "hero", designation: "automatic" }) },
  // Enterrement : composé pour ouvrir le FILTRE de cartes (race, capacité…).
  enterrement: { content: "enterrement", magnitude: { x: 1 }, target: board({ entity: "hero", designation: "automatic" }) },
  retour_differe: { content: "retour_differe", target: board({ side: "any" }) },
  // Silence : la forme composée reproduit la curée À L'IDENTIQUE (une unité,
  // tout bord, au choix) — et ouvre en plus la cible, que la mécanique de sort
  // ne savait pas déclarer (« toutes les ennemies », « une au hasard »).
  silence: { content: "silence", target: board({ side: "any" }) },
  // Déchainement X/Y : X sorts aléatoires de coût Y, sans cible propre. Le « ? »
  // sur Y en fait un plafond, exactement comme le mot-clé.
  dechainement: { content: "dechainement", magnitude: { x: 1, y: 1 } },
  selection: { content: "selection", magnitude: { x: 1 } },
  // Faveur X : même vivier que Sélection, une carte, sans choix. Le « ? » y
  // tire le coût de l'unique carte entre 1 et X (cf. getFaveurCard).
  faveur: { content: "faveur", magnitude: { x: 1 } },
  // Forge X : un objet mélangé dans le deck ; X plafond, A optionnel.
  forge: { content: "forge", magnitude: { x: 1 } },
  selection_magique: { content: "selection_magique", magnitude: { x: 1 } },
  renfort_royal: { content: "renfort_royal", magnitude: { x: 1 } },
  tresor: { content: "tresor", magnitude: { x: 1 } },
  // Le X/Y et la race/faction sont saisis ensuite dans la ligne (appartenance).
};

/** Entrée « Conférer » générique : c'est elle qui remplace le picker legacy,
 *  limité aux alliés. Le bord et le nombre se règlent dans la ligne. */
export const GRANT_ENTRY: SpellEffectCatalogEntry = {
  kind: "composed", id: "grant_keyword", label: "Conférer une capacité", symbol: "✋",
  preset: { content: "grant_keyword", target: board({ side: "ally" }) },
};

/** Entrée « Appel » générique. Autonome comme « Conférer », et pour la même
 *  raison : elle ne correspond à AUCUN mot-clé de sort existant.
 *
 *  Le mot-clé « Appel de la faction X » reste dans la liste, mais il vise la faction de
 *  SA PROPRE carte (`ctx.card.faction`) — un sort sans faction n'appelle donc rien, et
 *  un sort elfe ne peut pas appeler un nain. Cette entrée-ci déclare sa cible :
 *  race, alliance, faction ou mot-clé porté, cumulables, réglés dans la ligne.
 *
 *  Sans elle, le contenu composé « appel » n'était atteignable qu'en ajoutant
 *  une autre ligne puis en changeant son CONTENU — possible, mais introuvable. */
export const APPEL_ENTRY: SpellEffectCatalogEntry = {
  kind: "composed", id: "appel", label: "Appel depuis le deck (ciblé)", symbol: "📯",
  preset: { content: "appel", magnitude: { x: 1 } },
};

/** Entrée « Tuteur » COMPOSÉE : ajoute à la main les cartes désignées à la
 *  création (créatures ou sorts, doublons permis). Le preset part SANS carte :
 *  le sélecteur de la ligne la marque « requis ».
 *
 *  Elle coexiste avec la forme CURÉE (mot-clé de sort `tuteur`, cartes liées),
 *  qui arrive par allSpellKeywordIds sous l'id `tuteur`. Les deux résolvent la
 *  même mécanique (resolveTuteur) ; la composée se prête aux lignes multiples et
 *  au réordonnancement, la curée est unique par carte. Le catalogue exige des
 *  ids distincts (le picker et addFromCatalog retrouvent l'entrée par id), d'où
 *  `tuteur_compose` — l'id n'est pas persisté, seul le preset l'est. */
export const TUTEUR_ENTRY: SpellEffectCatalogEntry = {
  kind: "composed", id: "tuteur_compose", label: "Tuteur (cartes désignées → main)", symbol: "🎓",
  preset: { content: "tuteur", cardIds: [] },
};

/** Entrée « Transformation » COMPOSÉE : chaque unité visée devient une carte
 *  désignée à la création. Part SANS carte (sélecteur « requis ») et sur une
 *  unité ennemie au choix ; la cible se règle ensuite (toutes, alliées…). */
export const TRANSFORMATION_ENTRY: SpellEffectCatalogEntry = {
  kind: "composed", id: "transformation_compose", label: "Transformation (en carte désignée)", symbol: "🦋",
  preset: { content: "transformation", cardIds: [], target: board({}) },
};

/** Entrée « Tactique » COMPOSÉE : chaque unité visée reçoit X capacités tirées
 *  au hasard parmi celles des créatures communes de SON coût (cf.
 *  appliquerTactique). Autonome comme « Conférer » : Tactique n'est pas un
 *  mot-clé de sort. Avant la refonte du 2026-11-08 elle était muette sur un sort
 *  (elle partageait les capacités de la source) et restait donc hors catalogue.
 *  Part sur une unité alliée au choix ; la cible se règle ensuite. */
export const TACTIQUE_ENTRY: SpellEffectCatalogEntry = {
  kind: "composed", id: "tactique_compose", label: "Tactique (capacités au hasard, même coût)", symbol: "📋",
  preset: { content: "tactique", magnitude: { x: 1 }, target: board({ side: "ally" }) },
};

/** Entrée « Neutraliser » COMPOSÉE : l'unité visée est paralysée et ses
 *  capacités sont sans effet pendant X tours. Autonome : Neutralisation n'est
 *  pas un mot-clé d'action (la capacité de créature dure « tant qu'elle est en
 *  jeu », ce qu'une action ne peut pas porter). */
export const NEUTRALISE_ENTRY: SpellEffectCatalogEntry = {
  kind: "composed", id: "neutralise_compose", label: "Neutraliser X tours (paralysée, capacités sans effet)", symbol: "🚷",
  preset: { content: "neutralise", magnitude: { x: 1 }, target: board({}) },
};

/** Catalogue complet, dans l'ordre d'affichage du sélecteur d'ajout. */
/** Contresort X / Exclusion X COMPOSÉS : même effet que les mots-clés d'action
 *  (X gardes armées chez le lanceur), mais en ligne composée — donc avec la case
 *  « OU ». Les mots-clés restent dans la liste sous leurs ids ; d'où les ids
 *  `…_compose`, non persistés (seul le preset l'est). */
export const CONTRESORT_COMPOSE_ENTRY: SpellEffectCatalogEntry = {
  kind: "composed", id: "contresort_compose", label: "Contresort X (composé, pour un choix « OU »)", symbol: "🚫",
  preset: { content: "contresort", magnitude: { x: 1 } },
};
export const EXCLUSION_COMPOSE_ENTRY: SpellEffectCatalogEntry = {
  kind: "composed", id: "exclusion_compose", label: "Exclusion X (composé, pour un choix « OU »)", symbol: "⛔",
  preset: { content: "exclusion", magnitude: { x: 1 } },
};

export function buildSpellEffectCatalog(allSpellKeywordIds: SpellKeywordId[]): SpellEffectCatalogEntry[] {
  const entries: SpellEffectCatalogEntry[] = [GRANT_ENTRY, APPEL_ENTRY, TUTEUR_ENTRY, TRANSFORMATION_ENTRY, TACTIQUE_ENTRY, NEUTRALISE_ENTRY, CONTRESORT_COMPOSE_ENTRY, EXCLUSION_COMPOSE_ENTRY];
  for (const id of allSpellKeywordIds) {
    const label = SPELL_KEYWORD_LABELS[id] ?? id;
    const symbol = SPELL_KEYWORD_SYMBOLS[id] ?? "✦";
    const preset = COMPOSED_PRESETS[id];
    entries.push(preset
      ? { kind: "composed", id, label, symbol, preset }
      : { kind: "curated", id, label, symbol });
  }
  return entries;
}

/** Copie profonde du preset : chaque ligne ajoutée doit être indépendante,
 *  sinon deux effets d'une même carte partageraient le même objet cible. */
export function instantiatePreset(entry: SpellEffectCatalogEntry): ComposedEffect {
  if (entry.kind !== "composed") throw new Error(`instantiatePreset: entrée curée ${entry.id}`);
  return JSON.parse(JSON.stringify(entry.preset)) as ComposedEffect;
}

export const isComposedSpellEffect = (id: string): boolean => id in COMPOSED_PRESETS;
