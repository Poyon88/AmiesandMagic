// Traduction « saisie de la forge » → `keyword_instances` persistables.
//
// SOURCE UNIQUE, partagée par les deux formulaires qui produisent des capacités
// de créature : l'onglet Forge (cartes) et l'onglet Tokens (templates). Le
// constructeur vivait en ligne dans CardForge ; le dupliquer côté tokens aurait
// recréé la panne classique de ce dépôt — deux tables parallèles qui divergent
// et perdent une capacité EN SILENCE (cf. l'ancien mapping libellé→id de la
// forge, où le doublon laissait tomber les nouveaux mots-clés à la création).
//
// Le contrat de sortie est celui que lit `capability-adapter` : une entrée par
// mot-clé qui a quelque chose à dire (un mode, un X, une portée, une donnée
// annexe). Un mot-clé purement « à l'invocation » sans X ne produit RIEN — il
// reste décrit par le seul `keywords[]`, et l'adaptateur lui attribue son
// déclencheur naturel.

import { CREATURE_LABEL_TO_ENGINE_ID, RANDOM_X_ABILITY_IDS, XY_ABILITY_IDS, grantTriggersFor } from "@/lib/game/abilities";
import { positionValide, type Position } from "@/lib/game/position";
import { modeForCreatureTrigger } from "@/lib/game/capability-adapter";
import type { CapabilityTrigger, Keyword, KeywordInstance, KeywordMode } from "@/lib/game/types";
import { BENEFICIAIRE_REGLABLE, creatureScopes, porteeValide } from "@/lib/game/target-scope";
import { clampRetard } from "@/lib/game/retard";
import type { TargetScope } from "@/lib/game/types";

/** Libellé FR de la forge → id moteur. Base dérivée du registre (exhaustive par
 *  construction), complétée par les alias legacy qui l'emportent : brouillons
 *  stockés en localStorage, JSON exportés, et libellés d'affichage divergents
 *  (« Traque » → charge, « Vol » → ranged). */
export const FORGE_TO_GAME_KEYWORD: Record<string, Keyword> = {
  ...(CREATURE_LABEL_TO_ENGINE_ID as Record<string, Keyword>),
  // Legacy aliases
  "Raid": "raid", "Convocations multiples": "convocations_multiples", "Traque": "charge", "Provocation": "taunt", "Bouclier": "divine_shield", "Vol": "ranged",
  // Tier 0
  "Loyauté": "loyaute", "Ancré": "ancre", "Résistance X": "resistance",
  "Première Frappe": "premiere_frappe",
  // Idem avant le passage de Régénération (forfait 2 PV) à Régénération X.
  "Régénération": "regeneration",
  // Idem avant le passage d'Apprentissage (sort payé) à Apprentissage X.
  "Apprentissage": "apprentissage",
  // Tier 1 — Terrain
  "Précision": "precision", "Drain de vie": "drain_de_vie", "Esquive": "esquive",
  "Poison": "poison", "Double Attaque": "celerite", "Célérité": "celerite",
  "Augure": "augure", "Bénédiction": "benediction", "Bravoure": "bravoure",
  "Pillage X": "pillage", "Riposte X": "riposte",
  // Tier 1 — Cimetière / Main
  "Rappel X": "rappel", "Combustion": "combustion",
  // Tier 2 — Terrain
  "Terreur": "terreur", "Pauvreté X": "pauvrete", "Armure": "armure", "Commandement": "commandement",
  "Fureur": "fureur", "Dégâts doublés": "double_attaque", "Invisible": "invisible",
  "Canalisation": "canalisation", "Contresort X": "contresort", "Exclusion X": "exclusion", "Maître d'arme": "maitre_darme", "Transformation": "transformation",
  "Conférer": "conferer",
  "Neutralisation": "neutralisation",
  "Déclenchement": "declenchement",
  "Convocation X": "convocation", "Malédiction": "malediction",
  // Anciens libellés sans X (brouillons et JSON exportés d'avant le passage au X).
  "Exécution": "execution", "Retour différé": "retour_differe", "Remontée": "remontee", "Dévoration": "devoration",
  "Nécrophagie": "necrophagie", "Richesse X": "richesse", "Sacrifice démoniaque X": "sacrifice_demoniaque", "Paralysie": "paralysie",
  "Permutation": "permutation", "Persécution X": "persecution",
  "Piétinement": "pietinement",
  // Tier 2 — Cimetière / Main / Mixte
  "Catalyse": "catalyse", "Ombre du passé": "ombre_du_passe",
  "Profanation X": "profanation", "Prescience X": "prescience",
  "Suprématie": "suprematie", "Divination": "divination",
  // Tier 3
  "Liaison de vie": "liaison_de_vie", "Ombre": "ombre",
  "Sacrifice": "sacrifice", "Maléfice": "malefice",
  "Indestructible": "indestructible", "Régénération X": "regeneration", "Corruption": "corruption",
  "Carnage X": "carnage", "Mimique": "mimique",
  "Métamorphose": "metamorphose", "Tactique X": "tactique",
  "Exhumation X": "exhumation", "Héritage du cimetière": "heritage_du_cimetiere",
  // Tier 4
  "Pacte de sang": "pacte_de_sang", "Souffle de feu X": "souffle_de_feu",
  "Domination": "domination", "Résurrection": "resurrection", "Transcendance": "transcendance",
  "Vampirisme X": "vampirisme",
  // Deck / Race / Faction
  "Traque du destin X": "traque_du_destin", "Sang mêlé": "sang_mele",
  // Renommage du 2026-12-28 (faction → faction à l'affichage) : les anciens
  // libellés « … de la faction » restent des alias d'ENTRÉE (brouillons, JSON
  // exportés), sans gagner la réciproque.
  "Fierté de la faction": "fierte_de_la_faction", "Fierté de la faction X": "fierte_de_la_faction",
  "Fierté du clan": "fierte_de_la_faction", "Fierté du clan X": "fierte_de_la_faction",
  "Appel du clan X": "appel_de_la_faction",
  "Solidarité X": "solidarite",
  "Entraide (Race)": "entraide",
  "Cycle éternel": "cycle_eternel",
  "Instinct de meute X": "instinct_de_meute", "Totem": "totem",
  "Appel de la faction X": "appel_de_la_faction", "Appel Suprême": "appel_supreme", "Rassemblement X": "rassemblement",
  "Sélection X": "selection",
  "Lycanthropie X": "lycanthropie",
  "Tempête X": "tempete",
  "Cataclysme X": "cataclysme",
  "Déferlement X": "deferlement",
  "Inspiration X": "inspiration",
  "Espionnage": "espionnage",
};

/** Libellés de RETOUR forcés. La réciproque ci-dessous retient le DERNIER
 *  libellé inséré pour un id ; or un alias legacy ajouté après coup gagne
 *  mécaniquement ce duel, même quand le picker n'affiche plus que le libellé
 *  courant. C'était le cas de « Régénération » (forfait) face à
 *  « Régénération X » : à la réédition d'un token, la case serait revenue
 *  décochée et la capacité perdue EN SILENCE à l'enregistrement. Les alias qui
 *  doivent gagner (« Vol » → `ranged`) restent gérés par l'ordre d'insertion. */
const LIBELLE_RETOUR_FORCE: Record<string, string> = {
  regeneration: "Régénération X",
  // Renommages du 2026-12-27 : l'ancienne « Double Attaque » (deux fois les
  // dégâts) s'appelle « Dégâts doublés », et « Célérité » (deux attaques par
  // tour) a repris le nom « Double Attaque ». « Célérité » reste un alias
  // d'ENTRÉE (brouillons, JSON exportés) mais ne doit pas gagner la réciproque.
  // L'ancien sens de « Double Attaque » n'est PAS gardé en alias : le libellé
  // désigne désormais l'autre capacité.
  celerite: "Double Attaque",
  // Passage au « X = coût maximum de la cible » : les anciens libellés sans X
  // restent des alias d'ENTRÉE (brouillons, JSON exportés) mais ne doivent plus
  // gagner la réciproque.
  malediction: "Malédiction X",
  domination: "Domination X",
  corruption: "Corruption X",
  execution: "Exécution X",
  retour_differe: "Retour différé X",
  devoration: "Dévoration X",
  remontee: "Remontée X",
  // Même duel, même issue : l'alias legacy « Commandement » (brouillons et JSON
  // d'avant le passage au X) est inséré APRÈS la base dérivée et l'emporterait,
  // décochant la case à la réédition d'un token — capacité perdue en silence.
  commandement: "Commandement X",
  terreur: "Terreur X",
  fierte_de_la_faction: "Fierté de la faction X",
  appel_de_la_faction: "Appel de la faction X",
  apprentissage: "Apprentissage X",
};

/** Réciproque id moteur → libellé forge. Un id visé par plusieurs libellés
 *  (alias legacy) retient le DERNIER, comme la construction historique — sauf
 *  ceux que `LIBELLE_RETOUR_FORCE` arbitre explicitement. */
export const GAME_TO_FORGE_KEYWORD: Record<string, string> = {
  ...Object.fromEntries(
    Object.entries(FORGE_TO_GAME_KEYWORD).map(([label, id]) => [id, label]),
  ),
  ...LIBELLE_RETOUR_FORCE,
};

/** Données annexes saisies dans des champs DÉDIÉS du formulaire (hors grille
 *  X générique), portées par une poignée de mots-clés. Toutes optionnelles :
 *  l'éditeur de tokens n'en renseigne qu'une partie, et un mot-clé dont la
 *  donnée manque est écarté en amont (cf. TOKEN_UNSUPPORTED_IDS). */
export interface ForgeKeywordExtras {
  /** Seconds membres des capacités à couple X/Y. */
  afY?: number; rfY?: number; dcY?: number | null; fdaY?: number;
  /** Déchainement : « ? » sur Y (coût plafond, 1 à Y). */
  dcRandomY?: boolean;
  /** Invocations multiples : coûts à invoquer + restriction de pool. */
  invocCosts?: number[]; invocRace?: string; invocAlliance?: string; invocFaction?: string;
  /** Conférer : capacité donnée et son amplitude. */
  conferAbilityId?: string; conferX?: number; conferY?: number;
  /** Neutralisation : id moteur de la capacité neutralisée (→ grantAbilityId). */
  neutraliseAbilityId?: string;
  /** Déclenchement : sous-ensemble figé de déclencheurs rejoués. */
  declenchementTriggers?: CapabilityTrigger[];
  /** Compagnons : ids des cartes liées mélangées dans le deck (doublons permis). */
  compagnonsCardIds?: number[];
  /** Tuteur : ids des cartes liées ajoutées à la main (doublons permis). */
  tuteurCardIds?: number[];
  /** Transformation (créature) : la carte CIBLE — une seule, la première. */
  transformationCardIds?: number[];
  /** Invention : capacité ajoutée à la machine (optionnelle), son X/Y et son
   *  déclencheur sur la machine. Les +ATQ/+PV restent le X/Y du mot-clé. */
  inventionPart?: Pick<KeywordInstance, "grantAbilityId" | "grantX" | "grantY" | "grantMode">;
}

/** Couples X/Y traités par une branche DÉDIÉE ci-dessous (leur second membre
 *  vient d'un champ nommé de `extras`, pour des raisons historiques). Tout autre
 *  couple du registre passe par la branche GÉNÉRIQUE, qui lit `yValues`.
 *
 *  Oublier une entrée ici est sans danger — le couple retombe simplement sur la
 *  branche générique, qui persiste bien son Y. C'est l'inverse qui coûtait cher :
 *  avant cette branche, une capacité +X/+Y absente de la liste repartait SANS
 *  `y`, et le moteur lui appliquait son défaut 1 en silence (Pureté et Seuil
 *  Sacrificiel ont vécu ainsi). */
const XY_IDS_A_BRANCHE_DEDIEE: ReadonlySet<string> = new Set([
  "affaiblissement", "renforcement",
  "dechainement", "force_des_ancetres", "invention",
]);

export interface BuildKeywordInstancesInput {
  /** Libellés forge sélectionnés (l'ordre est conservé). */
  labels: string[];
  /** X par libellé. */
  xValues?: Record<string, number>;
  /** Y par libellé, pour les couples X/Y sans champ dédié dans `extras`. */
  yValues?: Record<string, number>;
  /** Mode (déclencheur) par libellé ; absent = à l'invocation. */
  modes?: Record<string, KeywordMode>;
  /** Portée du don, sorts uniquement. */
  grantScopes?: Record<string, "target" | "all_allies">;
  /** ACTION seulement : déclencheur que la capacité conférée prendra chez
   *  l'unité qui la reçoit, par libellé forge (cf. `grantModesFor`). */
  grantModes?: Record<string, KeywordMode>;
  /** Vrai pour un SORT : bascule les branches « côté créature ». */
  isSpellCard?: boolean;
  /** Unité : portée « toutes » d'une capacité CIBLÉE, par libellé (cf.
   *  lib/game/target-scope.ts). Ignorée sur un sort et sur une capacité qui ne
   *  l'accepte pas. */
  targetScopes?: Record<string, TargetScope>;
  /** Renforcement / Discipline / Silence / Guérison d'une unité, par libellé :
   *  "self" ⇒ l'effet va à elle-même (absent ⇒ à une autre unité désignée).
   *  Ignoré sur un sort, et sous la portée « toutes », qui prime. */
  recipients?: Record<string, "self">;
  /** POSITIONNEMENT, par libellé : la place exigée (absent ⇒ gauche). */
  positions?: Record<string, Position>;
  /** SINGULIER par libellé : condition ajoutée au déclencheur. Un mot-clé qui
   *  n'aurait sinon rien à stocker (à l'invocation, sans X) produit quand même
   *  une instance `{ id, singulier: true }` — c'est elle qui porte la condition. */
  singulier?: Record<string, boolean>;
  /** SÉLECTION AU HASARD par libellé : le X devient un plafond tiré à chaque
   *  déclenchement. N'a de sens que pour RANDOM_X_ABILITY_IDS ; ignoré ailleurs. */
  randomX?: Record<string, boolean>;
  /** Plancher A du « ? », par libellé (ignoré sans « ? »). */
  minX?: Record<string, number>;
  /** RETARD X par libellé : tours avant le déclenchement, lu quand le mode est
   *  "delay" (1 par défaut). Ignoré sur un sort. */
  delays?: Record<string, number>;
  extras?: ForgeKeywordExtras;
}

/** Déclencheurs qu'une capacité de créature peut prendre quand une ACTION la
 *  confère à une unité déjà en jeu. Vide ⇒ rien à choisir (passive, râle
 *  d'agonie : ils n'ont qu'un seul moment).
 *
 *  L'entrée en jeu n'y figure pas : c'est le réglage par défaut (aucun
 *  déclencheur transporté), sans effet sur une unité déjà posée. Retard et les
 *  déclencheurs « en main » / « au cimetière » non plus : ils décrivent une
 *  carte qui n'est pas sur le plateau. */
export function grantModesFor(id: string): KeywordMode[] {
  return grantTriggersFor(id, "board")
    .filter((t) => t !== "on_play" && t !== "on_delay" && !t.endsWith("_in_hand") && !t.endsWith("_in_graveyard"))
    .map((t) => modeForCreatureTrigger(t))
    .filter((m): m is KeywordMode => m !== undefined);
}

/** Libellés des déclencheurs conférés, pour les deux éditeurs. */
export const LIBELLE_MODE_DON: Partial<Record<KeywordMode, string>> = {
  death: "À la mort", tap: "Activable", return: "Au retour en main", end_of_turn: "À la fin du tour",
  start_of_turn: "Au début du tour", attack: "À l'attaque", draw: "À la pioche", low_hp: "À bas PV", wound: "À la blessure",
};

/** Construit les `keyword_instances` à persister. Fonction PURE — aucun accès à
 *  l'état React — pour être testable et réutilisable côté tokens. */
export function buildKeywordInstances(input: BuildKeywordInstancesInput): KeywordInstance[] {
  const { labels, xValues = {}, yValues = {}, modes = {}, grantScopes = {}, grantModes = {}, isSpellCard = false, singulier = {}, randomX = {}, minX = {}, targetScopes = {}, recipients = {}, positions = {}, delays = {}, extras = {} } = input;

  return labels
    .map((label): KeywordInstance | null => {
      const id = FORGE_TO_GAME_KEYWORD[label];
      if (!id) return null;
      let inst = construireInstance(label, id);
      // Portée « toutes » : comme Singulier, une capacité sans rien d'autre à
      // stocker produit quand même une instance, c'est elle qui la porte.
      const scope = isSpellCard ? undefined : porteeValide(targetScopes[label], creatureScopes(id));
      if (scope) inst = { ...(inst ?? { id }), targetScope: scope };
      else if (!isSpellCard && BENEFICIAIRE_REGLABLE.has(id) && recipients[label] === "self") inst = { ...(inst ?? { id }), recipient: "self" };
      // Positionnement : la place exigée est TOUJOURS écrite, gauche comprise —
      // la carte dit sa règle en clair au lieu de s'en remettre à un défaut.
      // Sur une action aussi : c'est la place que le don fera exiger à la receveuse.
      if (id === "positionnement") inst = { ...(inst ?? { id }), position: positionValide(positions[label]) };
      // Retard X : le nombre de tours voyage avec le mode "delay".
      if (!isSpellCard && modes[label] === "delay") inst = { ...(inst ?? { id }), mode: "delay", delay: clampRetard(delays[label] ?? 1) };
      // Don d'une action : le déclencheur conféré crée l'instance au besoin,
      // et un déclencheur que la capacité n'accepte pas est écarté.
      if (isSpellCard && grantModes[label] && grantModesFor(id).includes(grantModes[label])) inst = { ...(inst ?? { id }), grantMode: grantModes[label] };
      if (singulier[label] !== true) return inst;
      return { ...(inst ?? { id }), singulier: true };
    })
    .filter((k): k is KeywordInstance => k !== null);

  function construireInstance(label: string, id: Keyword): KeywordInstance | null {
    {
      const mode = modes[label];
      const x = xValues[label];
      // Sur un sort, un mot-clé conféré réglé sur « tous les alliés » doit
      // persister sa portée même sans mode ni X. « target » est le défaut → pas
      // de champ.
      const grantScope = isSpellCard && grantScopes[label] === "all_allies" ? "all_allies" as const : undefined;
      // Affaiblissement (créature) : porte -X (ATK, valeur générique) / -Y (PV dédié).
      if (id === "affaiblissement" && !isSpellCard) {
        return { id, ...(mode ? { mode } : {}), x: x ?? 0, y: extras.afY ?? 0 };
      }
      // Renforcement (créature, self-buff) : porte +X (ATK générique) / +Y (PV dédié).
      if (id === "renforcement" && !isSpellCard) {
        return { id, ...(mode ? { mode } : {}), x: x ?? 0, y: extras.rfY ?? 0 };
      }
      // Déchainement (créature) : porte X (nombre de sorts, valeur générique)
      // / Y (coût des sorts, dédié) ; toujours émis — sans le Y persisté, le
      // moteur retomberait sur coût 1 quelle que soit la saisie.
      if (id === "dechainement" && !isSpellCard) {
        // Y vidé exprès (null) : AUCUN Y ⇒ actions de n'importe quel coût.
        // Absent (undefined, autres éditeurs) : le défaut historique, 1.
        return { id, ...(mode ? { mode } : {}), x: x ?? 1,
          ...(extras.dcY === null ? {} : { y: extras.dcY ?? 1 }),
          ...(extras.dcRandomY && extras.dcY != null ? { randomY: true } : {}) };
      }
      // Force des ancêtres : porte +X (ATK générique) / +Y (PV dédié).
      // Émise aussi sur un SORT, qui la CONFÈRE : sans le Y persisté, le don
      // retombait sur le +Y de repli quelle que soit la saisie.
      if (id === "force_des_ancetres") {
        return { id, ...(mode ? { mode } : {}), x: x ?? 1, y: extras.fdaY ?? 1, ...(grantScope ? { grantScope } : {}) };
      }
      // Tout AUTRE couple +X/+Y du registre (Seuil Sacrificiel, Pureté, et les
      // suivants) : Y pris dans la grille générique, jamais dans un champ nommé.
      // Toujours émis — c'est cette branche qui garantit qu'une capacité à
      // couple n'arrive pas en base sans son second membre.
      if (XY_ABILITY_IDS.has(id) && !XY_IDS_A_BRANCHE_DEDIEE.has(id)) {
        return { id, ...(mode ? { mode } : {}), x: x ?? 1, y: yValues[label] ?? 1, ...(grantScope ? { grantScope } : {}) };
      }
      // Invocations multiples : porte la liste des coûts ; toujours émise
      // (sans elle le mot-clé n'aurait rien à invoquer).
      if (id === "invocations_multiples") {
        return {
          id, ...(mode ? { mode } : {}),
          ...(extras.invocCosts?.length ? { costs: extras.invocCosts } : {}),
          ...(extras.invocRace ? { race: extras.invocRace } : {}),
          ...(extras.invocAlliance ? { alliance: extras.invocAlliance } : {}),
          ...(extras.invocFaction ? { faction: extras.invocFaction } : {}),
        };
      }
      // Conférer (créature) : porte l'ability conférée + la portée ; toujours émis.
      if (id === "conferer" && !isSpellCard) {
        const scope = grantScopes["Conférer"] === "all_allies" ? "all_allies" as const : undefined;
        // x/y = amplitude de la capacité conférée (y seulement si elle
        // porte un couple, sinon l'instance stockerait un Y sans sens).
        const xy = XY_ABILITY_IDS.has(extras.conferAbilityId ?? "");
        return { id, ...(mode ? { mode } : {}), ...(extras.conferAbilityId ? { grantAbilityId: extras.conferAbilityId } : {}), x: extras.conferX ?? 0, ...(xy ? { y: extras.conferY ?? 0 } : {}), ...(scope ? { grantScope: scope } : {}) };
      }
      // Invention (créature) : +ATQ/+PV dans x/y, et la pièce de machine dans
      // les champs grant* ; toujours émise.
      if (id === "invention" && !isSpellCard) {
        const p = extras.inventionPart ?? {};
        return {
          id, ...(mode ? { mode } : {}), x: x ?? 1, y: yValues[label] ?? 1,
          ...(p.grantAbilityId ? { grantAbilityId: p.grantAbilityId } : {}),
          ...(p.grantAbilityId && p.grantX != null ? { grantX: p.grantX } : {}),
          ...(p.grantAbilityId && p.grantY != null ? { grantY: p.grantY } : {}),
          ...(p.grantAbilityId && p.grantMode ? { grantMode: p.grantMode } : {}),
        };
      }
      // Neutralisation (créature) : porte la capacité visée ; toujours émise.
      // La portée « toutes les ennemies » s'ajoute au point commun (targetScope).
      if (id === "neutralisation" && !isSpellCard) {
        return { id, ...(mode ? { mode } : {}), ...(extras.neutraliseAbilityId ? { grantAbilityId: extras.neutraliseAbilityId } : {}) };
      }
      // Déclenchement (créature) : porte le sous-ensemble figé de déclencheurs ; toujours émis.
      if (id === "declenchement" && !isSpellCard) {
        return { id, ...(mode ? { mode } : {}), ...(extras.declenchementTriggers?.length ? { replayTriggers: extras.declenchementTriggers } : {}) };
      }
      // Compagnons (créature) : porte la liste des cartes liées ; toujours émis
      // (sans elle le mot-clé n'aurait rien à mélanger). Côté SORT, la donnée
      // vit dans spell_keywords[i].linkedCardIds, pas ici.
      if (id === "compagnons" && !isSpellCard) {
        return { id, ...(mode ? { mode } : {}), ...(extras.compagnonsCardIds?.length ? { linkedCardIds: extras.compagnonsCardIds } : {}) };
      }
      // Tuteur (créature) : même annexe que Compagnons, même logement.
      if (id === "tuteur" && !isSpellCard) {
        return { id, ...(mode ? { mode } : {}), ...(extras.tuteurCardIds?.length ? { linkedCardIds: extras.tuteurCardIds } : {}) };
      }
      // Transformation : porte la carte CIBLE (une seule) ; toujours émise, le
      // déclencheur étant obligatoire.
      if (id === "transformation" && !isSpellCard) {
        return { id, ...(mode ? { mode } : {}), ...(extras.transformationCardIds?.length ? { linkedCardIds: extras.transformationCardIds.slice(0, 1) } : {}) };
      }
      // Sélection au hasard : le drapeau seul suffit à créer l'instance (le X
      // est toujours là pour une capacité scalable, mais on ne s'y fie pas).
      const alea = RANDOM_X_ABILITY_IDS.has(id) && randomX[label] === true;
      // Forge : la borne basse A vaut SANS « ? » (X y est toujours un plafond),
      // et même sans X (tout coût, au moins A).
      const plancherSeul = id === "forge" && (minX[label] ?? 1) > 1;
      if (!mode && x == null && !grantScope && !alea && !plancherSeul) return null; // pure play + no X + default scope → nothing to store
      const plancher = plancherSeul ? (x != null ? Math.min(minX[label], x) : minX[label])
        : alea && x != null && (minX[label] ?? 1) > 1 ? Math.min(minX[label], x) : undefined;
      return { id, ...(mode ? { mode } : {}), ...(x != null ? { x } : {}), ...(grantScope ? { grantScope } : {}), ...(alea ? { randomX: true } : {}), ...(plancher != null && plancher > 1 ? { minX: plancher } : {}) };
    }
  }
}
