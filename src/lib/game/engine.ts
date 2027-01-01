import type {
  Card,
  CardInstance,
  ComposedPoolFilter,
  GameState,
  PlayerState,
  PlayCardAction,
  AttackAction,
  MulliganAction,
  HeroPowerAction,
  HeroPowerEffect,
  TapActivateAction,
  GameAction,
  SpellEffect,
  HeroDefinition,
  Keyword,
  KeywordInstance,
  SpellKeywordInstance,
  SpellEffectNode,
  AtomicEffect,
  SpellCondition,
  SimpleCondition,
  CompoundCondition,
  ConditionalEffectNode,
  SpellResolutionContext,
  SpellTargetSlot,
  SpellTargetType,
  TokenTemplate,
  PendingTrigger,
  ResolvePendingTriggerAction,
  AutoResolvePendingTriggersAction,
  SpendEpargneAction,
  SpendFoiAction,
  SpendConqueteAction,
  TakeMachineAction,
  SuspendEveilAction,
  PayEveilAction,
  StackFrame,
  FormatCode,
} from "./types";
import { carteMutante, leguerCapacites, mutationXInstance, resoudreChoixMutation, tactiqueVivier } from "./mutation";
import { getFormatFilterByCode } from "./format-legality";
import { positionValide, tientPosition, type Position } from "./position";
import { SPELL_KEYWORDS } from "./spell-keywords";
import { ABILITIES, GRANT_COMPOSED_ID, CAPACITES_A_COUT_MAX_CIBLE, CAPACITES_SYNERGISABLES, creatureEngineId, DEATH_NATURE_IDS, getEntraideReduction, getTokenManaCost, isCreatureKwShadowedBySpell, KEYWORD_DEFAULT_X, XY_ABILITY_IDS } from "./abilities";
import { bonusDesObjetsPortes, estUnObjet, getEquipCost, MAX_OBJETS_PAR_UNITE, objetsDe, objetsPortesPar, peutRecevoirObjet, placeLibreObjet, placeLibrePour, placeLibreUnite, uidCapaciteObjet } from "./items";
import { isManaSpark, MANA_SPARK_FALLBACK } from "./mana-spark";
import { pvDeDepart } from "./hero-hp";
import { coutAutreFaction, coutAutreAlliance, coutValideLePlusProche, estTourDeDecouverte, identiteDuDeck, rangDeDecouverte, tirerCoutDecouverte } from "./decouverte";
import { getCapabilities, isEmblemCadence, modeForCreatureTrigger } from "./capability-adapter";
import { armRetards, clampRetard, delayedSpellParts, hasDelayedParts, immediateSpellView, resolveRetardKey, tickRetards } from "./retard";
import { designatedCardIds, tuteurCardIds } from "./tuteur";
import { KEYWORD_LABELS, orderedKeywordSlots, parseXValuesFromEffectText } from "./keyword-labels";
import { nombreDOccurrences } from "./composed-occurrences";
import { appliquerInvention, buildMachineCard, machineVierge, type InventionPart } from "./machine";
import {
  HERO_MAX_HP,
  startingHandSizeFor,
  MAX_HAND_SIZE,
  MAX_BOARD_SIZE,
  MAX_MANA,
  MAX_EPARGNE,
  MAX_FOI,
  MAX_CONQUETE,
  EXPLORATION_PALIER,
  MAX_EVEIL,
  SEUIL_DECK_THRESHOLD,
  LOW_HP_TRIGGER_THRESHOLD,
  TOURS_INACTIFS_FORFAIT,
} from "./constants";
import { displayCardOf, isSingletonDeck, syncSingulier, syncSingulierPlayer } from "./singulier";
import { ciblesDePortee, creatureScopes, creaturesDePortee, invocationDeZone, kwInstanceSoi, porteeValide, spellScopes, zonesDeCible } from "./target-scope";
import { estNeutralisee, leverNeutralisations, poserNeutralisations } from "./neutralisation";
import { composedIcon } from "./composed-display";
import { getAllianceForRace, getEffectiveAlignment, ALLIANCES, ALLIANCE_UNIVERSELLE } from "@/lib/card-engine/constants";

/** Alliance d'un JETON : celle de sa race, sinon celle de la carte qui le crée —
 *  sauf Universel, qui n'est pas une alliance : le jeton reste alors sans
 *  alliance (sinon Commandement ou Instinct de meute lieraient entre eux des
 *  jetons sans rapport, nés de deux potions). */
function allianceDeJeton(race: string | null | undefined, allianceSource: string | null | undefined): string | undefined {
  const deRace = getAllianceForRace(race);
  if (deRace && deRace !== ALLIANCE_UNIVERSELLE) return deRace;
  return allianceSource && allianceSource !== ALLIANCE_UNIVERSELLE ? allianceSource : undefined;
}
import { coutsDuPouvoir, effetsDuPouvoir, uidEffetPouvoir, cibleEffetPouvoir, selectionEffetPouvoir, choixDeckEffetPouvoir } from "./hero-power";
import { cardRaces, hasRace, sharesRace } from "./races";

// ============================================================
// SEEDED PRNG (mulberry32) — deterministic across clients
// ============================================================

// mulberry32 state. Lives in this module var but is SYNCED to GameState.rngState
// at every applyAction boundary (loaded at entry, written back at exit), so the
// random stream is part of the serialized/replayed/snapshotted state — no
// out-of-band singleton drift between the two clients of an online match.
let rngState = 0;

function rng(): number {
  rngState = (rngState + 0x6d2b79f5) | 0;
  let t = Math.imul(rngState ^ (rngState >>> 15), 1 | rngState);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
let currentTokenTemplates: TokenTemplate[] = [];
// Turn number of the action being processed. Set in `applyAction` so any
// engine helper (cleanDeadCreatures…) can stamp creatures with their death
// turn without having to thread state through every signature.
let currentTurnNumber = 0;
/** Tour courant pour l'estampille d'arrivée de Neutralisation. Suit la bascule
 *  de tour EN COURS d'action, contrairement à `currentTurnNumber`. */
let tourNeutralisation = 0;
// Accumulateur de déclencheurs interactifs créés pendant l'action en cours.
// Vidé au début d'applyAction, rattaché au state retourné à la fin.
let pendingTriggerSink: PendingTrigger[] = [];
// Frames produites HORS de la pile par les chemins qui résolvent leurs effets
// composés en ligne (sort, mort, retour, attaque, pioche, pouvoir de héros) :
// `runComposedCapsForCard` n'a pas le `GameState` sous la main, elle dépose
// donc ici les branches d'un « OU » et `applyAction` les empile juste avant son
// drain final. Même motif que pendingTriggerSink, et pour la même raison.
let frameSink: StackFrame[] = [];
// Accumulateur des points SÉQUENTIELS (dégâts/soin du scatter et de Tempête,
// BOOSTS d'Esprit de corps) émis un à un pendant l'action en cours, dans
// l'ordre. Vidé au début d'applyAction, rattaché à state.sequentialHits à la fin
// (indice d'animation, hors hash). On passe par un sink module-level — comme
// pendingTriggerSink — pour éviter de threader le state dans
// resolveComposedEffect et tous ses appelants.
//
// Le store ne sait séparer deux effets QUE par un diff d'états : N points
// appliqués dans la même action se fondent donc en un seul popup agrégé. Ce
// canal est la réponse — il porte chaque point individuellement, et le store
// écarte l'agrégat pour les cibles qui y figurent.
let sequentialHitsSink: Array<{ targetInstanceId: string; type: "damage" | "heal" | "buff"; label?: string; amount?: number }> = [];
// PV réellement retirés par le DERNIER appel à dealDamageToCreature (0 si le
// coup a été absorbé). Lu juste après l'appel par les sites « point par point »
// pour étiqueter le popup : un point d'action sur une Éthérée retire 2, pas 1.
let dernierDegatNet = 0;
const montantDuPoint = (): { amount?: number } => (dernierDegatNet > 1 ? { amount: dernierDegatNet } : {});
// Registre de TOUS les paquets de dégâts réellement appliqués à une créature
// pendant l'action (après immunités, Bouclier, Résistance, Armure). Le store
// diffe les PV pour animer les survivants, mais une créature TUÉE quitte le
// plateau : le diff ne la voit plus et son popup de dégâts disparaissait — un
// Cataclysme qui nettoie le plateau n'animait alors plus rien. Ce registre
// donne au store le montant exact pour ces mortes. Volontairement alimenté au
// seul point de mutation `currentHealth -= damage` : un `destroy` (PV mis à 0
// sans dégât) n'y entre pas et ne fait donc pas flotter de faux chiffre.
// Vidé au début d'applyAction, rattaché à state.damageLedger ; hors hash.
let damageLedgerSink: Array<{ targetInstanceId: string; amount: number }> = [];
// Cartes dont le déclencheur « à la pioche » a RÉELLEMENT résolu quelque chose
// pendant l'action. Indice d'animation : la carte part en main sans jamais être
// jouée, donc rien à l'écran n'expliquait l'effet — l'adversaire voyait des
// dégâts surgir de nulle part. Le store la révèle comme un sort lancé.
// Vidé au début d'applyAction, rattaché à state.drawTriggerEvents ; hors hash.
let drawTriggerSink: Array<{ card: Card; ownerId: string }> = [];
// Cartes offertes par une FAVEUR. Puits distinct du précédent : celui-ci ne
// décrit que les déclencheurs « à la pioche », et une Faveur n'en est pas un —
// la carte sort de la COLLECTION, pas du deck, et ne déclenche rien du tout.
// Sans cet indice la main grandit d'une carte que personne n'a vue arriver, pas
// même son propriétaire : le tirage est aléatoire, il n'a rien choisi.
// Vidé au début d'applyAction, rattaché à state.faveurEvents ; hors hash.
let faveurSink: Array<{ card: Card; ownerId: string }> = [];
// Unités DÉVORÉES HORS DU TERRAIN (main, deck, cimetière). Sur le plateau la
// victime meurt sous les yeux des joueurs ; ici elle disparaît d'une zone
// cachée ou d'une pile, et la dévoreuse grossit sans que rien ne dise de quoi.
// `ownerId` = joueur dont la zone a été vidée.
// Vidé au début d'applyAction, rattaché à state.devorationEvents ; hors hash.
let devorationSink: Array<{ card: Card; ownerId: string; zone: "hand" | "deck" | "graveyard" }> = [];
// Gains d'Exploration de l'action, avec les pioches qu'ils ont déclenchées. Le
// store anime les autres compteurs par un diff d'état ; ici le palier fait
// REDESCENDRE le compteur dans la même action, le diff serait muet ou négatif.
// Vidé au début d'applyAction, rattaché à state.explorationEvents ; hors hash.
let explorationSink: Array<{ ownerId: string; amount: number; draws: number }> = [];
// Emblèmes COMPOSÉS qui ont agi pendant l'action (un par emblème, pas par pile).
// L'orbite du héros les fait pulser chez les deux joueurs ; rien d'autre ne dit
// qu'un emblème vient de parler.
// Vidé au début d'applyAction, rattaché à state.emblemFireEvents ; hors hash.
let emblemFireSink: Array<{ ownerId: string; emblemIndex: number }> = [];
/** Note qu'un emblème a agi — une fois par action, quel que soit son nombre de
 *  piles (la file de fin de tour fait un pas par pile). */
function noterEmblemeDeclenche(ownerId: string, emblemIndex: number): void {
  if (!emblemFireSink.some(e => e.ownerId === ownerId && e.emblemIndex === emblemIndex)) {
    emblemFireSink.push({ ownerId, emblemIndex });
  }
}
// DISCIPLINE qui a réellement PORTÉ pendant l'action : le rang (les unités du
// plateau dont la parité a été vérifiée) et celles qui ont reçu le bonus.
// Aucun diff d'état ne le dit — un +X/+Y ressemble à n'importe quel autre, et
// une Discipline dont la condition échoue ne laisse aucune trace.
// Vidé au début d'applyAction, rattaché à state.disciplineEvents ; hors hash.
let disciplineSink: Array<{ ownerId: string; unitIds: string[]; beneficiaryIds: string[] }> = [];
let disciplineEnCours: { ownerId: string; unitIds: string[]; beneficiaryIds: string[] } | null = null;
/** Résout une Discipline dont la condition est DÉJÀ vérifiée, en notant qui
 *  reçoit le bonus (cf. applyRenforcementSelf). Rien n'est noté si personne
 *  n'en profite — choix du bénéficiaire différé, cible disparue : l'animation
 *  partira au moment où le bonus tombera vraiment. */
function avecDiscipline(owner: PlayerState, resoudre: () => void): void {
  const note = { ownerId: owner.id, unitIds: owner.board.map(c => c.instanceId), beneficiaryIds: [] as string[] };
  const precedente = disciplineEnCours;
  disciplineEnCours = note;
  try { resoudre(); } finally { disciplineEnCours = precedente; }
  if (note.beneficiaryIds.length > 0) disciplineSink.push(note);
}
// Capacités NOMMÉES qui ont réellement résolu pendant l'action, avec leur
// déclencheur. Le store en tire un bruitage par capacité (table `keyword_sfx`),
// et le `trigger` décide de la PHASE d'animation où le son s'enchaîne — après
// le son de pose pour une entrée en jeu, après le son de mort pour un râle.
//
// Les effets composés sur mesure (`abilityId === "_composed"`) sont volontairement
// ABSENTS : ils n'ont pas d'ability nommée, et leur donner le son de leur contenu
// ferait sonner deux mécaniques différentes à l'identique.
// Vidé au début d'applyAction, rattaché à state.abilitySfxEvents ; hors hash.
let abilitySfxSink: Array<{ abilityId: string; trigger: import("./types").CapabilityTrigger }> = [];
// Cartes EXILÉES du dessus du deck pour payer un coût d'exil. Indice
// d'animation : elles ne rejoignent aucune zone (ni cimetière, ni main), donc
// rien à l'écran ne les montrait partir — seul le compteur du deck baissait.
// Vidé au début d'applyAction, rattaché à state.exileCostEvents ; hors hash.
let exileCostSink: Array<{ ownerId: string; count: number }> = [];
// Cartes REPLIÉES de la main vers le dessus du deck pour payer un coût de repli.
// Même angle mort que l'exil : la main rétrécit et la pile grossit sans que rien
// ne relie les deux à la carte jouée. On ne note que le NOMBRE — la carte
// repliée n'est jamais révélée, et l'animation ne montre qu'un dos.
// Vidé au début d'applyAction, rattaché à state.topdeckCostEvents ; hors hash.
let topdeckCostSink: Array<{ ownerId: string; count: number }> = [];
// ÉVEIL : mouvements de la zone d'éveil (mise en éveil, point versé, arrivée).
// Sans cet indice, une carte quitterait la main pour ressurgir plusieurs tours
// plus tard sur le plateau sans que rien ne relie les deux — et l'adversaire ne
// verrait qu'un compteur bouger dans un coin. La carte est transmise telle
// quelle : l'éveil est PUBLIC, il n'y a rien à cacher.
// Vidé au début d'applyAction, rattaché à state.eveilEvents ; hors hash.
let eveilSink: Array<{ ownerId: string; kind: "suspend" | "pay" | "arrive"; card: Card; remaining: number }> = [];
// Effets « DECK » silencieux (Préincanter, Fortifier) : ils préparent une carte
// DANS le deck, donc rien à l'écran ne montrait qu'ils avaient agi — ni au
// joueur, ni à l'adversaire. Indice d'animation : un badge s'élève de la pile de
// deck avec l'amplitude. On NE dit PAS quelle carte : la capacité tient à ne pas
// divulguer le sommet du deck, et l'animation ne doit pas trahir ce choix.
// Vidé au début d'applyAction, rattaché à state.deckEffectEvents ; hors hash.
let deckEffectSink: Array<{ ownerId: string; abilityId: "preincanter" | "fortifier"; x: number; y: number }> = [];
// COMPAGNONS : cartes liées mélangées dans le deck du contrôleur. Elles ne
// transitent par aucune zone visible — le compteur du deck monte, sans que rien
// ne dise QUOI y est entré. Indice d'animation : les cartes filent vers la pile,
// comme Cycle éternel. Contrairement aux effets « deck » silencieux, on transmet
// ICI les cartes : elles sont choisies par l'auteur de la carte, pas tirées du
// deck du joueur — les révéler ne divulgue donc rien de sa pioche.
// Vidé au début d'applyAction, rattaché à state.compagnonsEvents ; hors hash.
let compagnonsSink: Array<{ ownerId: string; cards: Card[]; variant?: "infestation" | "forge" }> = [];
// ENTERREMENT : cartes enterrées pendant l'action (animation). Même cycle de vie
// que compagnonsSink ; rattaché à state.enterrementEvents, hors hash.
// `variant: "destruction"` : cartes DÉTRUITES dans un deck (Exécution visant le
// deck) — même trajet vers le cimetière, habillage propre.
let enterrementSink: Array<{ ownerId: string; cards: Card[]; variant?: "destruction" }> = [];
// ÉCLOSION : copies d'Infestation piochées et invoquées d'office pendant
// l'action. Animation seule (la copie sort de la pile et rejoint le plateau) ;
// rattaché à state.eclosionEvents, hors hash.
let eclosionSink: Array<{ ownerId: string; cards: Card[] }> = [];
/** Signale qu'un effet « deck » a réellement modifié une carte. À n'appeler que
 *  si quelque chose a changé : un no-op (aucun sort dans le deck, réduction déjà
 *  au plancher) ne doit rien animer, sinon le badge mentirait. */
function noteDeckEffect(
  ownerId: string,
  abilityId: "preincanter" | "fortifier",
  x: number,
  y = 0,
): void {
  deckEffectSink.push({ ownerId, abilityId, x, y });
}
/** Signale qu'une capacité nommée vient de résoudre. Dédoublonné par
 *  (id, déclencheur) : deux Tempête dans la même action ne sonnent qu'une fois. */
/** Clé de SOURCE d'un déclenchement, sur le modèle de Blessure (woundOriginOf) :
 *  `c:<instance>` pour une créature (un objet porté compte pour son porteur),
 *  sinon le contexte d'origine en cours (`s:<n>` action, `e:<joueur>:<i>`
 *  emblème, `h:<joueur>` héros), sinon « ? ». */
function cleCreature(c: CardInstance): string {
  return `c:${c.equippedToInstanceId ?? c.instanceId}`;
}
function cleSourceCourante(source?: CardInstance | import("./types").HeroState | null): string {
  return woundOriginOf(source ?? null).key;
}
/** Capacité nommée ÉQUIVALENTE d'un effet composé : celle dont la carte montre
 *  l'icône et le nom (composedIcon). « Inflige 3 dégâts à une unité » compte
 *  donc pour Impact, « à toutes les ennemies » pour Déferlement. */
function idEquivalentCompose(composed: import("./types").ComposedEffect): string {
  return composedIcon({ composed, abilityId: "_composed" } as import("./types").Capability).keyword.replace(/^spell_/, "");
}

/** SYNERGIE — capacité tirée quand le joueur n'a pas répondu : parmi les
 *  capacités synergisables portées par les créatures EN JEU (celles qui ont une
 *  chance de se déclencher), à défaut parmi toute la liste. Triées avant
 *  tirage : l'ordre d'un Set ne doit pas entrer dans le résultat. */
function tirerCapaciteSynergie(state: GameState): string {
  const enJeu = new Set<string>();
  for (const p of state.players) for (const c of p.board) {
    for (const cap of getCapabilities(c.card)) {
      const id = cap.composed ? idEquivalentCompose(cap.composed) : cap.abilityId;
      if (CAPACITES_SYNERGISABLES.has(id)) enJeu.add(id);
    }
  }
  const vivier = (enJeu.size > 0 ? [...enJeu] : [...CAPACITES_SYNERGISABLES]).sort();
  return vivier[Math.floor(rng() * vivier.length)];
}

/** UNE CAPACITÉ VIENT DE SE DÉCLENCHER — canal de vérité de jeu, distinct de
 *  `noteAbilitySfx` (bruitages : dédoublonné, sans source, composés exclus).
 *  Appelé à chaque déclenchement, qu'il produise un effet ou non, quelle que
 *  soit la source (créature, action, pouvoir de héros, emblème, composé).
 *
 *  Seul consommateur aujourd'hui : SYNERGIE X. Chaque créature en jeu qui a
 *  choisi cette capacité gagne +X/+X permanent, UNE fois par source et par
 *  tour (`synergieSourcesThisTurn`, vidé à la bascule de tour). */
function noterDeclenchement(abilityId: string | undefined | null, cle: string): void {
  if (!abilityId || abilityId === "_composed" || abilityId === "synergie") return;
  const id = abilityId === "vol" ? "ranged" : abilityId;
  for (const p of currentBoardPlayers) {
    for (const c of p.board) {
      if (c.synergieAbilityId !== id || c.currentHealth <= 0 || !hasKw(c, "synergie" as Keyword)) continue;
      const vues = (c.synergieSourcesThisTurn ??= []);
      if (vues.includes(cle)) continue;
      vues.push(cle);
      const x = getKwX(c, "synergie" as Keyword, undefined, 1);
      applyRenforcementSelf(c, x, x);
    }
  }
}

function noteAbilitySfx(abilityId: string, trigger: import("./types").CapabilityTrigger): void {
  if (!abilityId || abilityId === "_composed") return;
  if (abilitySfxSink.some(e => e.abilityId === abilityId && e.trigger === trigger)) return;
  abilitySfxSink.push({ abilityId, trigger });
}
// Flèches source→cible des dégâts de pouvoir DÉCLENCHÉS (mort/retour/attaque/fin
// de tour). Rempli via l'enregistrement dans resolveComposedEffect, en lisant le
// « mode » ambiant posé autour de chaque résolution de capacité (cf.
// withComposedMode). Rattaché à state.powerStrikes ; hors hash. Le tap/on-play
// est volontairement EXCLU (le tap est déjà couvert par la détection jaune du
// store ; on-play n'a pas de mode couleur).
let powerStrikeSink: Array<{ sourceId: string; targetId: string; mode: import("./types").KeywordMode }> = [];
// Mode (couleur) de la capacité composée en cours de résolution — posé autour de
// chaque resolveComposedEffect par withComposedMode. `undefined` = on-play /
// résolution de sort → aucune flèche.
let composedStrikeMode: import("./types").KeywordMode | undefined = undefined;
// Ids des joueurs dans l'ordre de state.players (set dans applyAction). Sert à
// résoudre l'index du sentinel héros `__hero_<idx>__` sans porter le state.
let currentPlayerIds: string[] = [];
// Joueurs de l'état EN COURS DE MUTATION (set par cloneStateForAction, juste
// après le clone du handler). Les fonctions de dégât ne reçoivent pas le state
// mais doivent pouvoir remonter d'une créature source à SON héros pour Drain
// de vie. Volontairement vidé en tête d'applyAction : si des dégâts tombaient
// avant tout clone, mieux vaut ne rien soigner que muter l'état de l'action
// précédente, que l'appelant détient peut-être encore.
let currentBoardPlayers: PlayerState[] = [];
// État COMPLET en cours de mutation (même origine que currentBoardPlayers, posé
// par cloneStateForAction). currentBoardPlayers ne donne que les joueurs, or un
// instantané d'animation doit rendre un GameState entier — c'est lui que le
// store affichera pendant sa vague.
let currentActionState: GameState | null = null;
// POINTS DE PASSAGE de l'animation posés pendant l'action (cf.
// GameState.animationCheckpoints). Chaque étiquette n'est posée QU'UNE FOIS :
// une action qui pioche trois cartes à déclencheur ne crée pas trois vagues,
// elle sépare simplement « avant la pioche » de « ce que la pioche a fait ».
// Vidé au début d'applyAction, rattaché à state.animationCheckpoints ; hors hash.
/** Empreinte visible de l'état au DÉBUT de l'action (cf. empreinteVisible).
 *  Sert de référence à la PREMIÈRE frontière : sans elle, une frontière posée
 *  avant que quoi que ce soit n'ait bougé ouvrirait un premier intervalle vide,
 *  et le store prendrait l'action pour une action sans animation. */
let empreinteDepart = "";
let animationCheckpointSink: Array<{
  label: import("./types").AnimationCheckpointLabel;
  state: GameState;
  sequentialHitsBefore: number;
  recastsBefore: number;
  powerStrikesBefore: number;
  abilitySfxBefore: number;
  /** Interne au moteur : sert à ne pas poser deux frontières qui n'encadrent
   *  rien. Retiré avant d'attacher la file à l'état. */
  empreinte: string;
}> = [];

/** Pose une frontière d'animation sur l'état en cours de mutation.
 *
 *  L'instantané est une COPIE : la suite de l'action continue de muter l'état
 *  vivant sans le toucher. On écarte du clone les pools de cartes (volumineux,
 *  immuables) et la vague d'attaque (qui contient déjà un état entier) — le
 *  store ne diffe que les plateaux, les mains et les héros. */
/** Empreinte BON MARCHÉ de ce qui a bougé de visible. Deux frontières
 *  consécutives à empreinte identique n'encadrent rien : un `settleSpellDeaths`
 *  qui ne tue personne, deux `processDeathTriggers` enchaînés dont le second n'a
 *  pas de dépouille. On évite ainsi un clone d'état par appel à vide, sans avoir
 *  à deviner en amont si l'effet produira quelque chose. */
function empreinteVisible(s: GameState): string {
  const p = s.players.map(pl =>
    `${pl.hero.hp};${pl.board.length};${pl.hand.length};${pl.graveyard.length};${pl.deck.length};`
    + pl.board.map(c => `${c.currentHealth},${c.currentAttack}`).join("/"),
  ).join("|");
  return `${sequentialHitsSink.length}#${damageLedgerSink.length}#${p}`;
}

/** Étiquettes dont UNE SEULE occurrence a du sens par action. Plusieurs cartes
 *  piochées partagent une révélation, donc une frontière ; `mort` et `effet` se
 *  répètent au contraire autant de fois que le moteur franchit ces seuils. */
const CHECKPOINT_LABELS_UNIQUES = new Set<import("./types").AnimationCheckpointLabel>(["pioche"]);

function markAnimationCheckpoint(label: import("./types").AnimationCheckpointLabel): void {
  const live = currentActionState;
  if (!live) return; // hors action (test appelant un handler en direct)
  if (CHECKPOINT_LABELS_UNIQUES.has(label)
    && animationCheckpointSink.some(c => c.label === label)) return;
  const derniere = animationCheckpointSink[animationCheckpointSink.length - 1];
  if (derniere && derniere.empreinte === empreinteVisible(live)) return;
  // « pioche » garde son rôle de borne même sans changement visible préalable
  // (le store sépare avant / depuis la pioche par sa POSITION).
  if (!derniere && label !== "pioche" && empreinteDepart === empreinteVisible(live)) return;
  const fp = live.allianceCardPool, ap = live.allSpellsPool, mp = live.mutationPool, wave = live.onAttackWave;
  // Un instantané ne porte JAMAIS d'autres instantanés (cf. cloneStateForAction).
  const file = live.animationCheckpoints;
  live.allianceCardPool = undefined; live.allSpellsPool = undefined; live.mutationPool = undefined; live.onAttackWave = undefined;
  live.animationCheckpoints = undefined;
  animationCheckpointSink.push({
    label,
    empreinte: empreinteVisible(live),
    state: deepClone(live),
    // Rang dans le registre des points séquentiels : ce que ce registre contient
    // déjà appartient à ce qui PRÉCÈDE la frontière.
    sequentialHitsBefore: sequentialHitsSink.length,
    // Même rang pour les sorts relancés : un sort annoncé avant la frontière a
    // ses effets DANS l'intervalle qu'elle ferme (castSpellWithRandomTargets
    // annonce puis résout ; le sort imbriqué pose sa frontière en sortant).
    recastsBefore: live.recastEvents?.length ?? 0,
    // Mêmes rangs pour les flèches de pouvoir et les bruitages de capacité :
    // registres plats, eux aussi, que le store découpe par vague — sans quoi
    // la flèche d'un râle partait au tout début de l'action, avant la mort.
    powerStrikesBefore: powerStrikeSink.length,
    abilitySfxBefore: abilitySfxSink.length,
  });
  live.allianceCardPool = fp; live.allSpellsPool = ap; live.mutationPool = mp; live.onAttackWave = wave;
  live.animationCheckpoints = file;
}
// Pools de cartes de l'action en cours (set dans applyAction). Permet aux
// résolveurs curés SANS accès au GameState (mort / retour en main) de générer
// des options de Sélection ou de remplacer des sorts (Concentration). Même
// patron que currentTokenTemplates. Absent (test appelant un handler en
// direct) ⇒ les effets concernés fizzlent proprement (aucune option).
let currentCardPools: { allianceCardPool?: Card[]; allSpellsPool?: Card[]; mutationPool?: Card[]; linkedCardPool?: Card[] } = {};

/** Carte DÉSIGNÉE par id (Compagnons, Tuteur, Transformation, Invocation
 *  désignée) : cherchée dans les viviers du match, puis dans les cartes liées
 *  rangées à part (`linkedCardPool`). C'est le SEUL lecteur de ce dernier — un
 *  tirage au hasard n'y a pas accès, donc une carte hors deck ne peut arriver
 *  que nommée. */
function viviersParId(alliancePool: Card[] | undefined, spellsPool: Card[] | undefined): Map<number, Card> {
  const byId = new Map<number, Card>();
  for (const c of [...(alliancePool ?? []), ...(spellsPool ?? []), ...(currentCardPools.linkedCardPool ?? [])]) {
    if (!byId.has(c.id)) byId.set(c.id, c);
  }
  return byId;
}
// Code du format du match (set dans applyAction depuis state.formatCode). Lu
// par Invocation X pour restreindre le pool aux cartes légales dans le format
// en cours, y compris depuis les déclencheurs curés sans accès au GameState.
// Absent ⇒ aucun filtre de format (parties historiques / decks sans format).
let currentFormatCode: FormatCode | null = null;

/** Pose le mode couleur ambiant le temps de résoudre une capacité composée
 *  (source des flèches de pouvoir), puis le restaure — sûr en ré-entrance. */
function withComposedMode<T>(mode: import("./types").KeywordMode | undefined, fn: () => T): T {
  const prev = composedStrikeMode;
  composedStrikeMode = mode;
  try { return fn(); } finally { composedStrikeMode = prev; }
}

// Touché mortel porté par un SORT : modificateur GLOBAL du sort en cours de
// résolution, comme `spellPierces` pour Précision. Un drapeau module est
// nécessaire car les résolveurs de dégâts de sort passent le HÉROS lanceur en
// source — impossible d'y retrouver la carte qui portait le mot-clé.
// Piétinement porté par une ACTION : modificateur GLOBAL de sa résolution,
// comme Touché mortel. On retient l'id du LANCEUR (null = inactif) : le surplus
// des dégâts que l'action inflige à une unité ENNEMIE passe au héros de cette
// unité (cf. dealDamageToCreature). Ré-entrant : une action imbriquée pose le
// sien et restaure celui-ci en sortant.
let trampleSpellCasterId: string | null = null;
function withTrampleSpell<T>(casterId: string | null, fn: () => T): T {
  const prev = trampleSpellCasterId;
  trampleSpellCasterId = casterId;
  try { return fn(); } finally { trampleSpellCasterId = prev; }
}
/** L'action porte-t-elle Piétinement (forme propre, pas un don à une unité) ? */
function cardHasSpellTrample(card: Card): boolean {
  return card.card_type === "spell"
    && getCapabilities(card).some((c) => c.abilityId === "pietinement" && c.effectKind !== "grant");
}

let lethalSpellActive = false;
function withLethalSpell<T>(active: boolean, fn: () => T): T {
  const prev = lethalSpellActive;
  lethalSpellActive = active;
  try { return fn(); } finally { lethalSpellActive = prev; }
}

// ── BLESSURE (on_wound) ─────────────────────────────────────────────────────
//
// ORIGINE des dégâts en cours. Nécessaire parce que `source`, dans
// `dealDamageToCreature`, ne dit pas QUI blesse au sens du déclencheur : un
// sort y passe le HÉROS lanceur (pour Riposte), si bien que deux sorts et le
// pouvoir héroïque seraient une seule et même « source ». Les chemins sans
// créature coupable (sort, emblème, contre-riposte, Poison) posent donc leur
// identité ici le temps de leur résolution.
//
// Une créature en `source` PRIME toujours sur ce contexte : un râle d'agonie
// qui blesse PENDANT la résolution d'un sort est l'œuvre de la mourante, pas
// du sort — or `settleSpellDeaths` tourne à l'intérieur du contexte du sort.
type WoundOrigin = { key: string; instanceId?: string; heroOwnerId?: string };
let damageOriginCtx: WoundOrigin | null = null;
function withDamageOrigin<T>(origin: WoundOrigin | null, fn: () => T): T {
  const prev = damageOriginCtx;
  damageOriginCtx = origin;
  try { return fn(); } finally { damageOriginCtx = prev; }
}
// Blessures de l'action EN ATTENTE de règlement : posées au fil des dégâts,
// consommées par `checkWoundTriggers` à la frontière d'effet. Vidé en tête
// d'applyAction ; ne survit jamais à l'action (le balayage de fin d'action
// précède le drain, et le drain rebalaye après chaque frame).
let woundSink: Array<{ targetInstanceId: string; origin: WoundOrigin }> = [];

/** Qui blesse ? Créature en `source` d'abord (un objet ÉQUIPÉ compte pour son
 *  porteur), sinon le contexte posé par le chemin appelant, sinon le héros. */
function woundOriginOf(source: CardInstance | import("./types").HeroState | null | undefined): WoundOrigin {
  if (source && "instanceId" in source) {
    const id = source.equippedToInstanceId ?? source.instanceId;
    return { key: `c:${id}`, instanceId: id };
  }
  if (damageOriginCtx) return damageOriginCtx;
  if (source) {
    const owner = currentBoardPlayers.find(p => p.hero === source);
    if (owner) return { key: `h:${owner.id}`, heroOwnerId: owner.id };
  }
  return { key: "?" };
}

// GARDE ANTI-BOUCLE (arbitrée le 2026-11-21, avec la levée de la limite « une
// fois par source et par tour ») : les dégâts infligés PAR une réponse Blessure
// ne sont pas une blessure au sens du déclencheur. Deux porteuses qui se
// répondent ne se renvoient donc pas la balle, et aucune boucle (soin compris)
// n'est possible. > 0 pendant la résolution d'une frame `on_wound`.
let reponseBlessureEnCours = 0;

/** Enregistre une blessure RÉELLE (PV effectivement perdus). AUCUN
 *  dédoublonnage : chaque paquet de dégâts encaissé vaut une entrée, donc un
 *  déclenchement — les N points d'une Tempête en posent N. Seule exception, la
 *  garde anti-boucle ci-dessus. La survie, elle, se juge au balayage. */
function noteWound(creature: CardInstance, origin: WoundOrigin): void {
  if (reponseBlessureEnCours > 0) return;
  woundSink.push({ targetInstanceId: creature.instanceId, origin });
}

// ── Interruption Blessure goutte par goutte ─────────────────────────────────
//
// RÈGLE (arbitrée le 2026-11-02, remplace « après la Tempête ») : une créature
// blessée par une goutte de Tempête, ou par une passe de répartition au hasard
// (scatter), lance son pouvoir Blessure AVANT la goutte suivante. « Sans
// mourir » se juge donc à la goutte : blessée par la 1re puis tuée par la 3e,
// elle a déjà répondu. Les gouttes restantes tirent leurs cibles sur le plateau
// tel que la réponse l'a laissé.
//
// Les boucles de gouttes sont du code EN LIGNE (sort, entrée en jeu, résolveur
// curé), impossible à suspendre au milieu : la réponse se résout donc sur une
// pile IMBRIQUÉE, vidée sur place, et sans interface — un « au choix » y est
// tiré au hasard, comme toute résolution imbriquée (Déclenchement, emblèmes).
let sortEnCours: SpellResolutionContext | null = null;
let interruptionBlessure = 0;
const MAX_INTERRUPTION_BLESSURE = 8;

/** Appelée après CHAQUE goutte de Tempête / passe de scatter. No-op tant que
 *  personne n'a été réellement blessé (aucun tirage `rng()` consommé : le flux
 *  aléatoire des parties sans Blessure est inchangé). */
function interrompreSurBlessure(): void {
  if (woundSink.length === 0) return;
  const state = currentActionState;
  if (!state || state.phase === "finished" || state.winner) return;
  // Garde de ré-entrance : au-delà, les blessures restent dans le puits et
  // partent au balayage habituel (fin de frame / fin d'action).
  if (interruptionBlessure >= MAX_INTERRUPTION_BLESSURE) return;
  const pileExterieure = state.effectStack;
  const porteePrev = porteeEnCours;
  state.effectStack = [];
  interruptionBlessure++;
  porteeEnCours = false;
  try {
    // Les modificateurs GLOBAUX du sort en cours (Chant, Tempo, Colère, Touché
    // mortel, origine des dégâts, couleur de flèche) ne s'appliquent pas au
    // pouvoir de la blessée : on les neutralise le temps de sa réponse, puis
    // ils sont restaurés tels quels pour les gouttes restantes.
    withDamageOrigin(null, () =>
    withChant(0, () =>
    withTempo(0, () =>
    withWrathThreshold(0, () =>
    withLethalSpell(false, () =>
    withTrampleSpell(null, () =>
    withComposedMode(undefined, () => {
      checkWoundTriggers(state, 1);
      if ((state.effectStack?.length ?? 0) === 0) return;
      // Le coup, puis les morts qu'il a causées, puis la réponse — l'ordre
      // de la frontière d'effet ordinaire.
      reglerLesMortsEnCours(state);
      drainStack(state);
      // Frontière pour l'ÉCRAN : la réponse se joue AVANT les gouttes restantes
      // (sans elle, réponse et gouttes suivantes partaient dans la même vague).
      markAnimationCheckpoint("effet");
    })))))));
  } finally {
    interruptionBlessure--;
    porteeEnCours = porteePrev;
    const reste = state.effectStack ?? [];
    if (pileExterieure) {
      pileExterieure.push(...reste);
      state.effectStack = pileExterieure;
    } else if (reste.length > 0) {
      state.effectStack = reste;
    } else {
      delete state.effectStack;
    }
  }
}

/** Règle les morts par le canal du sort en cours s'il y en a un (marquage
 *  `${slot}_destroyed`), sinon par celui de la pile. */
function reglerLesMortsEnCours(state: GameState): void {
  if (sortEnCours && sortEnCours.state === state) settleSpellDeaths(sortEnCours);
  else settleDeaths(state, 0);
}

// Seuil de colère porté par un SORT : bonus de dégâts GLOBAL, posé pour toute la
// résolution comme `lethalSpellActive`. Un COMPTEUR et non un booléen, parce que
// le bonus ne s'applique qu'UNE fois — au premier paquet de dégâts du sort, pas
// à chacun : une Tempête 3 avec Colère 2 inflige 3, puis 1, puis 1.
let wrathPending = 0;
function withWrathThreshold<T>(x: number, fn: () => T): T {
  const prev = wrathPending;
  wrathPending = x;
  try { return fn(); } finally { wrathPending = prev; }
}
/** Prélève le bonus de colère s'il en reste : le premier appelant le consomme. */
function consumeWrathBonus(): number {
  const bonus = wrathPending;
  wrathPending = 0;
  return bonus;
}
/** X de Seuil de colère porté par ce sort, 0 s'il ne l'a pas. */
function cardWrathAmount(card: Card): number {
  const cap = getCapabilities(card).find(c => c.abilityId === "seuil_colere");
  return Math.max(0, cap?.params?.x ?? 0);
}

// ── Chant X ────────────────────────────────────────────────────────────────
// Bonus de plateau porté par un SORT : si le lanceur contrôle au moins une
// créature portant Chant, TOUTES les amplitudes du sort gagnent +X. Même patron
// de drapeau que Seuil de colère, à trois différences près :
//   • le bonus ne se CONSOMME pas — il s'applique à chaque X du sort, pas au
//     premier paquet de dégâts (d'où un simple nombre, sans consume) ;
//   • il touche aussi bien le X que le Y des couples (Renforcement +X/+Y) ;
//   • il est BINAIRE côté déclencheur : une chanteuse ou dix, le bonus vaut X.
//
// Périmètre assumé : TOUT X, y compris ceux qui ne sont pas des amplitudes
// (Douleur = auto-dégâts, Invocation = coût EXACT, Sélection/Exhumation =
// plafond de coût, Déchainement = nombre et coût des sorts tirés). Choix du
// concepteur, pris en connaissance de cause. Le repli tient dans un `Set` d'ids
// exclus consulté par `boosted` — aucune migration, aucune carte à retoucher.
let chantBonus = 0;
function withChant<T>(x: number, fn: () => T): T {
  const prev = chantBonus;
  chantBonus = x;
  try { return fn(); } finally { chantBonus = prev; }
}
/** X de Chant porté par ce sort, 0 s'il ne l'a pas. */
function cardChantAmount(card: Card): number {
  const cap = getCapabilities(card).find(c => c.abilityId === "chant");
  return Math.max(0, cap?.params?.x ?? 0);
}
/** Le camp tient-il une chanteuse VIVANTE en jeu ? Binaire : le nombre de
 *  chanteuses n'entre pas dans le calcul. */
export function boardHasChanter(p: PlayerState): boolean {
  return p.board.some(c => hasKw(c, "chant") && c.currentHealth > 0);
}
/** Bonus de Chant d'un sort AVANT sa résolution, calculé depuis l'état seul.
 *
 *  Même règle que `withChant`, mais utilisable HORS résolution : c'est ce qui
 *  permet aux PICKERS de proposer exactement ce que la résolution acceptera.
 *  Sans lui, l'interface et le moteur divergent — une Exhumation 2 + Chant 4
 *  ne laissait choisir que des créatures à 2 alors que le moteur en acceptait
 *  jusqu'à 6, et le joueur ne voyait jamais son bonus. */
export function chantBonusForSpell(state: GameState, card: Card): number {
  const caster = state.players[state.currentPlayerIndex];
  return boardHasChanter(caster) ? cardChantAmount(card) : 0;
}

// ── Amplificateurs de TEMPO (Lune X, Soleil X), face SORT ───────────────────
//
// Deux capacités jumelles, adossées au RYTHME DU TOUR plutôt qu'au plateau
// (Chant) : Lune ne tombe qu'à partir de la deuxième carte jouée, Soleil
// seulement sur la première. Une seule mécanique les sert — elles ne diffèrent
// que par le prédicat ci-dessous, et l'ajout d'un troisième amplificateur de
// tempo tiendrait dans une ligne de cette table.
//
// Les conditions sont MUTUELLEMENT EXCLUSIVES par construction : une carte peut
// porter les deux, une seule tombera. C'est ce qui rend inutile toute garde à
// l'écriture des cartes — et ce que verrouille `soleil.test.ts`.
//
// La face CRÉATURE ne passe PAS par le drapeau : son bonus doit durer toute la
// vie de l'unité, or un drapeau de module ne survit pas à la résolution. Elle
// est traitée par `stampTempoBonus`, qui grave le bonus dans les valeurs.
const TEMPO_CONDITIONS: Record<string, (p: PlayerState) => boolean> = {
  // Pas la première carte du tour.
  lune: (p) => (p.cardsPlayedThisTurn ?? 0) > 0,
  // La première, et elle seule.
  soleil: (p) => (p.cardsPlayedThisTurn ?? 0) === 0,
};

let tempoBonus = 0;
function withTempo<T>(x: number, fn: () => T): T {
  const prev = tempoBonus;
  tempoBonus = x;
  try { return fn(); } finally { tempoBonus = prev; }
}
/** X de l'amplificateur `id` porté par cette carte, 0 si elle ne l'a pas. */
function cardTempoAmount(card: Card, id: string): number {
  const cap = getCapabilities(card).find(c => c.abilityId === id);
  return Math.max(0, cap?.params?.x ?? 0);
}
/** La condition de l'amplificateur `id` est-elle remplie pour ce joueur ?
 *
 *  La carte en cours ne se compte jamais elle-même : `playCard` lit ce prédicat
 *  AVANT d'incrémenter le compteur du tour. */
export function tempoConditionMet(id: string, p: PlayerState): boolean {
  return TEMPO_CONDITIONS[id]?.(p) ?? false;
}
/** Bonus de tempo d'une carte AVANT qu'elle soit jouée, calculé depuis l'état
 *  seul — jumeau de `chantBonusForSpell`, et pour la même raison : les PICKERS
 *  s'ouvrent hors résolution, donc hors drapeau, et doivent proposer exactement
 *  ce que la résolution acceptera.
 *
 *  SOMME des amplificateurs actifs, et non le bonus d'un id choisi : c'est ce
 *  qui fait qu'une carte portant Lune ET Soleil reçoit exactement l'un des deux
 *  selon le moment, sans une ligne de code dédiée. */
export function tempoBonusForCard(state: GameState, card: Card): number {
  const joueur = state.players[state.currentPlayerIndex];
  let total = 0;
  for (const id of Object.keys(TEMPO_CONDITIONS)) {
    if (tempoConditionMet(id, joueur)) total += cardTempoAmount(card, id);
  }
  return total;
}

/** TOUS les amplificateurs. Chacun s'exclut lui-même ET les autres : sur une
 *  carte qui en porte plusieurs, aucun ne majore le X d'un autre, et leurs
 *  bonus s'additionnent sur tout le reste. Sans cette exclusion croisée, le
 *  résultat dépendrait de l'ordre d'application — un piège qu'il faudrait figer
 *  par une règle écrite plutôt que par le code. */
const AMPLIFIER_IDS: ReadonlySet<string> = new Set(["chant", ...Object.keys(TEMPO_CONDITIONS)]);

/** Applique les bonus d'amplification (Chant + tempo) à une amplitude du sort en
 *  cours.
 *
 *  `undefined` reste `undefined` : un champ absent (le Y d'un mot-clé qui n'en
 *  a pas) ne doit pas naître au bonus, sinon on inventerait une valeur là où le
 *  résolveur attend un repli. */
function boosted(abilityId: string, value: number | undefined): number | undefined {
  const bonus = chantBonus + tempoBonus;
  if (bonus <= 0 || value == null || AMPLIFIER_IDS.has(abilityId)) return value;
  return value + bonus;
}

/** La carte (sort) porte-t-elle Touché mortel ? Lu via le modèle unifié pour
 *  couvrir les deux représentations (spell_keywords et keywords). */
function cardHasLethalTouch(card: Card): boolean {
  return getCapabilities(card).some((c) => c.abilityId === "touche_mortel");
}

/** La source de ces dégâts tue-t-elle sa cible d'un seul coup ? Créature (ou
 *  autre unité) portant Touché mortel, ou sort porteur en cours de résolution. */
function isLethalTouch(source: CardInstance | import("./types").HeroState | null | undefined, isSpellDamage: boolean): boolean {
  if (isSpellDamage && lethalSpellActive) return true;
  return !!source && "instanceId" in source && hasKw(source, "touche_mortel");
}

/** Le contenu suit-il le chemin des dégâts ? Siphon est un dégât composé, plus un
 *  soin du héros : il doit passer partout où passe `deal_damage`. */
function estDegatsComposes(content: import("./types").ComposedEffectContent): boolean {
  return content === "deal_damage" || content === "siphon";
}

/** Enregistre une frappe de pouvoir (flèche source→cible) pour un dégât composé,
 *  UNIQUEMENT pour les modes déclenchés colorés (mort/retour/attaque/fin de tour).
 *  Le tap et l'on-play (mode absent) sont ignorés ici. */
function recordPowerStrike(source: CardInstance | null, targetId: string, content: import("./types").ComposedEffectContent, x: number): void {
  if (!estDegatsComposes(content) || x <= 0 || !source) return;
  const mode = composedStrikeMode;
  if (mode !== "death" && mode !== "return" && mode !== "attack" && mode !== "end_of_turn" && mode !== "start_of_turn" && mode !== "wound") return;
  powerStrikeSink.push({ sourceId: source.instanceId, targetId, mode });
}

/** Sentinel héros `__hero_<idx>__` pour une frappe de pouvoir (converti en
 *  sentinelle locale par le store). */
function heroStrikeSentinel(hero: import("./types").HeroState, owner: PlayerState, opponent: PlayerState): string {
  const heroOwner = hero === owner.hero ? owner : opponent;
  return `__hero_${currentPlayerIds.indexOf(heroOwner.id)}__`;
}

export function initRNG(seed: number) {
  rngState = seed | 0;
}

// ============================================================
// KEYWORD HELPERS
// ============================================================

// ── Lecture du modèle de capacités unifié ───────────────────────────────────
// `hasKw` / `hasKwInMode` / `cardHasKwOnPlay` / `getKwX` lisent désormais
// `getCapabilities(card)` (= card.capabilities ?? deriveCapabilities(card)) au
// lieu de `card.keywords` / `card.keyword_instances`. L'adaptateur reproduisant
// fidèlement l'ancienne sémantique, le comportement est inchangé (gate :
// engine-regression.test.ts). Les signatures sont préservées → aucun site
// d'appel modifié.

/** Mode legacy → déclencheur du modèle unifié. */
function capTriggerForMode(mode: import("./types").KeywordMode | undefined): import("./types").CapabilityTrigger {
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
  return "on_play";
}

/** Présence de l'ability quel que soit le déclencheur (remplace l'ancien
 *  `card.keywords.includes`).
 *
 *  Les EMBLÈMES sont exclus : une carte qui POSE un emblème de Terreur ne
 *  possède pas Terreur, elle la confère au joueur. Sans cette exclusion, un
 *  semeur d'emblème comptait comme une unité Terreur de son propre camp (et un
 *  porteur d'emblème de Vol se serait mis à voler). */
function hasKw(ci: CardInstance, kw: Keyword): boolean {
  return getCapabilities(ci.card).some(c => c.abilityId === kw && c.effectKind !== "emblem");
}

/** Présence de l'ability sous un déclencheur donné. Ne concerne en pratique que
 *  le set curé multi-mode (seul à être routé par déclencheur) ; pour ces ids,
 *  l'adaptateur mappe le mode au déclencheur à l'identique. */
/** Unité encore TAPIE dans l'ombre : intargetable tant qu'elle ne s'est pas
 *  révélée (elle le fait en attaquant). */
function isHiddenShadow(c: CardInstance): boolean {
  return hasKw(c, "ombre") && !c.ombreRevealed;
}

function hasKwInMode(ci: CardInstance, kw: Keyword, mode: import("./types").KeywordMode | undefined): boolean {
  const trigger = capTriggerForMode(mode);
  return getCapabilities(ci.card).some(c => c.abilityId === kw && c.trigger === trigger && c.effectKind !== "emblem");
}

function hasKwOnPlay(ci: CardInstance, kw: Keyword): boolean { return hasKwInMode(ci, kw, undefined); }

// ─── CONTRAT D'ACTIVATION ───────────────────────────────────────────────────
//
// « La créature active un pouvoir » a un sens précis, et il vaut pour TOUS les
// pouvoirs activables : mot-clé au tap, effet composé on_activation, et sort
// appris (Apprentissage). Deux moitiés, ci-dessous : ce qui l'AUTORISE, et ce
// qu'elle PAIE en le faisant.
//
// Ces règles vivaient en clair dans `tapActivate`, seul chemin d'activation du
// jeu. Apprentissage en a ouvert un second, qui passe par `playCard` : la
// révélation de l'Ombre y a été oubliée, et une créature tapie relançait son
// sort tour après tour en restant intouchable. D'où cette extraction — une
// règle ajoutée ici s'applique désormais aux deux chemins, et au prédicat
// d'interface qui grise le bouton.

/** La créature peut-elle activer un pouvoir, quel qu'il soit ?
 *
 *  Exporté : l'INTERFACE l'utilise pour décider d'afficher le bouton. Elle
 *  refaisait ce test à la main, et pas tout à fait pareil — elle lisait
 *  `card.keywords.includes("charge")` là où le moteur lit `hasKw`, qui voit
 *  aussi les capacités conférées. Une Traque accordée en cours de partie
 *  n'était donc pas vue des deux côtés. */
export function peutActiverPouvoir(source: CardInstance): boolean {
  if (source.tapped) return false;
  // Paralysie : la créature est inerte pour tout le tour — elle ne peut ni
  // attaquer ni activer son pouvoir. (Le gate hasSummoningSickness ne suffit
  // pas : Traque le contourne, et la paralysie peut être appliquée après
  // l'untap, pendant le tour même de la créature.)
  if (source.isParalyzed) return false;
  // Neutralisée : paralysée tant que la porteuse adverse est en jeu.
  if (estNeutralisee(source)) return false;
  // Traque (charge) autorise le pouvoir activable dès l'invocation, même si
  // Traque est gagnée en cours de tour (où hasSummoningSickness peut rester vrai).
  if (source.hasSummoningSickness && !hasKw(source, "charge")) return false;
  return true;
}

/** Ce qu'une activation coûte, systématiquement : la créature s'engage, et une
 *  Ombre se révèle.
 *
 *  ⚠️ À n'appeler qu'une fois l'activation CERTAINE — après les gardes, et
 *  avant l'effet. Une activation refusée ne doit rien révéler (sinon on rend
 *  une Ombre attaquable sans qu'elle ait rien fait), et l'effet doit voir une
 *  créature déjà révélée (il peut la cibler).
 *
 *  Les deux appelants mutent un état CLONÉ qu'ils jettent en cas de refus
 *  tardif (coût impayable), donc appeler tôt reste sans conséquence. */
function engagerPourActivation(source: CardInstance): void {
  source.tapped = true;
  // Ombre : activer son pouvoir révèle la créature, au même titre qu'attaquer.
  // Le libellé du mot-clé dit « tant qu'elle n'a pas effectué une action
  // (attaque OU capacité) ».
  if (hasKw(source, "ombre")) source.ombreRevealed = true;
}

/** Déclencheurs qui SORTENT UNE OMBRE de l'ombre : ceux d'une créature EN JEU
 *  qui agit. Arbitrage de l'auteur (2026-11-01) : « une capacité déclenchée
 *  fait perdre l'Ombre » — le libellé disait déjà « tant qu'elle n'a pas
 *  effectué une action (attaque ou capacité) », mais seuls l'attaque et
 *  l'activation la révélaient.
 *
 *  Exclus, délibérément :
 *   • `on_play` — l'ENTRÉE EN JEU ne révèle pas (choix de l'auteur) : sinon
 *     Ombre et effet d'arrivée s'annuleraient dès la pose ;
 *   • mort, retour en main, pioche, déclencheurs « en main » — la carte n'est
 *     pas (ou plus) sur le plateau, il n'y a rien à révéler ;
 *   • `automatic` (auras, passifs) et `spell_resolution` — rien n'est « déclenché ». */
const DECLENCHEURS_REVELANT_L_OMBRE: ReadonlySet<import("./types").CapabilityTrigger> = new Set([
  "on_activation", "on_attack", "on_end_of_turn", "on_start_of_turn", "on_low_hp", "on_wound", "on_delay",
]);

/** Une capacité de `source` vient de se déclencher : une Ombre se révèle. */
function revelerOmbreAuDeclenchement(source: CardInstance | null | undefined, trigger: import("./types").CapabilityTrigger | undefined): void {
  if (!source || !trigger || !DECLENCHEURS_REVELANT_L_OMBRE.has(trigger)) return;
  if (hasKw(source, "ombre")) source.ombreRevealed = true;
}

/** Merge two `keyword_instances` lists, deduping on (id, mode). Used by
 *  copy-keyword effects (Mimique, Héritage du cimetière) so that the
 *  copier inherits the source's tap-mode and death-mode triggers, not
 *  just the legacy `keywords[]` strings. The first occurrence of any
 *  (id, mode) wins so the copier's own pre-existing instances aren't
 *  overwritten when both sides share a keyword. */
function mergeKeywordInstances(
  a: KeywordInstance[] | null | undefined,
  b: KeywordInstance[] | null | undefined,
): KeywordInstance[] | null {
  const aArr = a ?? [];
  const bArr = b ?? [];
  if (aArr.length === 0 && bArr.length === 0) return null;
  const seen = new Map<string, KeywordInstance>();
  for (const inst of [...aArr, ...bArr]) {
    const key = `${inst.id}::${inst.mode ?? ""}`;
    if (!seen.has(key)) seen.set(key, inst);
  }
  return [...seen.values()];
}

/** Carries the COMPOSED (hybrid-model) capabilities of a copy source over to
 *  the copier. Composed effects live ONLY in `capabilities[]` — they have no
 *  `keywords` / `keyword_instances` representation — so the keyword merge above
 *  silently drops them. Copy-ability effects (Mimique, Héritage du cimetière)
 *  must therefore carry them explicitly, else an inherited composed ability is
 *  lost.
 *
 *  Composed capabilities never come from `deriveCapabilities` (derivation only
 *  produces curated abilities), so reading `source.capabilities` directly is
 *  sufficient — a source with null capabilities simply has none to copy.
 *
 *  Inherited caps are re-uided (`inh_<uid>`) so they never collide with the
 *  copier's own capability uids: the engine references composed caps by `uid`
 *  for targeting, and uids are positional (`cw_0`, `sk_0`…) so two cards can
 *  share one. Composed abilities the copier already has (same trigger + effect)
 *  are skipped. Returns the copier's existing capabilities unchanged (including
 *  null) when the source has nothing composed to add. */
function mergeComposedCapabilities(
  own: import("./types").Capability[] | null | undefined,
  source: import("./types").Capability[] | null | undefined,
): import("./types").Capability[] | null {
  const srcComposed = (source ?? []).filter((c) => c.composed);
  if (srcComposed.length === 0) return own ?? null;
  const ownArr = own ?? [];
  const composedSig = (c: import("./types").Capability) =>
    `${c.trigger}|${JSON.stringify(c.composed)}`;
  const ownSigs = new Set(ownArr.filter((c) => c.composed).map(composedSig));
  const uids = new Set(ownArr.map((c) => c.uid));
  const additions: import("./types").Capability[] = [];
  for (const cap of srcComposed) {
    if (ownSigs.has(composedSig(cap))) continue; // déjà présente sur le copieur
    let uid = `inh_${cap.uid}`;
    let k = 0;
    while (uids.has(uid)) uid = `inh${k++}_${cap.uid}`;
    uids.add(uid);
    additions.push({ ...cap, uid });
  }
  if (additions.length === 0) return own ?? null;
  return [...ownArr, ...additions];
}

/** Card-level (no CardInstance) mode check used by UI helpers like
 *  `creatureNeedsTarget` that operate on hand cards before they hit the
 *  board. Mirrors `hasKwInMode(_, kw, undefined)` semantics. */
/** Mots-clés « deck » dont l'ordre RELATIF à l'entrée en jeu change le résultat.
 *  Tous lisent ou remanient le deck du contrôleur. */
const ON_PLAY_DECK_EFFECTS = ["divination", "creuser", "presage", "fortifier", "preincanter", "inspiration"] as const;
type OnPlayDeckEffect = (typeof ON_PLAY_DECK_EFFECTS)[number];

/** Ceux que porte cette carte, dans l'ordre COMPOSÉ PAR L'AUTEUR.
 *
 *  L'ordre vient de `getCapabilities`, donc de `keywords[]` — celui que la forge
 *  montre dans « Déclenchement des pouvoirs » et que les flèches réordonnent.
 *  Un mot-clé réglé sur un autre déclencheur (mort, tap…) est écarté : il passe
 *  par `resolveCuratedKeywordEffect`, pas par l'entrée en jeu.
 *
 *  Repli sur l'ordre de `ON_PLAY_DECK_EFFECTS` pour un mot-clé qu'aucune
 *  capacité ne mentionne (donnée héritée) : mieux vaut le résoudre à une place
 *  arbitraire que pas du tout. */
function onPlayDeckEffectsInOrder(card: Card): OnPlayDeckEffect[] {
  const portes = ON_PLAY_DECK_EFFECTS.filter(kw => cardHasKwOnPlay(card, kw as Keyword));
  if (portes.length < 2) return portes;

  const rang = new Map<string, number>();
  getCapabilities(card).forEach((c, i) => {
    if (!rang.has(c.abilityId)) rang.set(c.abilityId, i);
  });
  return [...portes].sort((a, b) => {
    const ra = rang.get(a) ?? Number.POSITIVE_INFINITY;
    const rb = rang.get(b) ?? Number.POSITIVE_INFINITY;
    // Comparaison, pas soustraction : Infinity - Infinity vaut NaN.
    if (ra === rb) return ON_PLAY_DECK_EFFECTS.indexOf(a) - ON_PLAY_DECK_EFFECTS.indexOf(b);
    return ra < rb ? -1 : 1;
  });
}

/** Mots-clés de deck qui réclament un CHOIX du joueur. `fortifier`,
 *  `preincanter` et `inspiration` n'en réclament aucun : ils se résolvent seuls. */
export type DeckPickerKeyword = "divination" | "creuser" | "presage";
const DECK_PICKER_KEYWORDS: DeckPickerKeyword[] = ["divination", "creuser", "presage"];

/** Ceux que cette carte ouvre à l'entrée en jeu, DANS L'ORDRE D'AUTEUR — le
 *  même que celui où le moteur les résoudra. L'interface s'en sert pour
 *  enchaîner les modales : une carte qui porte Divination puis Présage doit
 *  poser les deux questions, dans cet ordre. */
export function onPlayDeckPickers(card: Card): DeckPickerKeyword[] {
  // Un SORT porte ces mécaniques dans `spell_keywords` et non dans des
  // capabilities `on_play` — même distinction que `cardNeedsCreuser` /
  // `cardNeedsPresage`. L'ordre du tableau est celui de l'auteur.
  if (card.card_type === "spell") {
    const vus = new Set<string>();
    const ordre: DeckPickerKeyword[] = [];
    for (const kw of card.spell_keywords ?? []) {
      if ((DECK_PICKER_KEYWORDS as string[]).includes(kw.id) && !vus.has(kw.id)) {
        vus.add(kw.id);
        ordre.push(kw.id as DeckPickerKeyword);
      }
    }
    return ordre;
  }
  return onPlayDeckEffectsInOrder(card)
    .filter((kw): kw is DeckPickerKeyword => (DECK_PICKER_KEYWORDS as string[]).includes(kw));
}

/** Index choisi pour CE mot-clé. Replie sur le champ unique historique, seul
 *  rempli par les cartes qui ne portent qu'un mot-clé de deck (et par toutes
 *  les actions journalisées avant l'existence de `deckChoiceIndices`). */
function deckChoiceFor(
  action: { deckChoiceIndices?: Partial<Record<DeckPickerKeyword, number>>; divinationChoiceIndex?: number },
  kw: DeckPickerKeyword,
): number | undefined {
  return action.deckChoiceIndices?.[kw] ?? action.divinationChoiceIndex;
}

function cardHasKwOnPlay(card: Card, kw: Keyword): boolean {
  // getCapabilities réaligne désormais les triggers périmés des capabilities[]
  // backfillées sur le mode autoritaire de keyword_instances (cf. adapter), donc
  // une simple lecture du trigger suffit — `hasKwInMode` fait de même.
  return getCapabilities(card).some(c => c.abilityId === kw && c.trigger === "on_play");
}

/** Portée « toutes » de l'instance À L'ENTRÉE d'un mot-clé de créature, si
 *  l'auteur l'a choisie et que la capacité l'accepte (cf. target-scope.ts). */
function porteeOnPlay(card: Card, kw: Keyword): import("./types").TargetScope | undefined {
  const cap = getCapabilities(card).find(c => c.abilityId === kw && c.trigger === "on_play");
  return porteeValide(cap?.targetScope, creatureScopes(kw));
}

/** Cibles d'un mot-clé de créature à l'entrée en jeu : la cible choisie par le
 *  joueur (éventuellement absente — chaque résolveur garde alors son repli), ou
 *  TOUTES les créatures de la portée, source exclue. Le corps de chaque
 *  capacité est rejoué tel quel sur chacune : même règle que côté sort. */
function ciblesOnPlay(
  source: CardInstance, kw: Keyword, chosen: string | undefined,
  owner: PlayerState, opponent: PlayerState,
): (string | undefined)[] {
  const scope = porteeOnPlay(source.card, kw);
  return scope
    ? creaturesDePortee(scope, owner, opponent, source.instanceId).map(c => c.instanceId)
    : [chosen];
}

/** Capacités dont le BONUS +X/+Y a un bénéficiaire réglable (cf.
 *  KeywordInstance.recipient) : une autre unité alliée (défaut), elle-même, ou
 *  toutes les autres (portée « toutes »). */
const BONUS_A_BENEFICIAIRE = new Set<string>(["renforcement", "discipline", "usurpation", "tactique"]);

/** Le bonus va-t-il à UNE AUTRE unité DÉSIGNÉE ? C'est le défaut, comme sur la
 *  forme sort ; faux pour « elle-même » (`recipient: "self"`) et sous la portée
 *  « toutes », qui ne désigne personne. */
export function bonusVersAutre(
  inst: Pick<KeywordInstance, "id" | "recipient" | "targetScope"> | null | undefined,
): boolean {
  return !!inst && BONUS_A_BENEFICIAIRE.has(inst.id) && inst.recipient !== "self"
    && !porteeValide(inst.targetScope, creatureScopes(inst.id));
}

/** Capacités d'entrée en jeu qui font ARRIVER des unités sur le terrain. */
const ARRIVEES_ON_PLAY = new Set<string>([
  "convocation", "convocation_simple", "convocations_multiples", "invocation", "invocations_multiples",
]);

/** ORDRE DE LA CARTE entre un bonus « à toutes les autres unités alliées » et
 *  les arrivées d'unités. La cascade d'entrée en jeu joue les bonus avant les
 *  convocations ; si la carte inscrit une arrivée AVANT le bonus, celui-ci doit
 *  attendre pour que les nouvelles venues le reçoivent. Rend le rang du bonus
 *  (pour ordonner plusieurs reports entre eux), ou `null` s'il se joue à sa
 *  place habituelle : bonus sans portée « toutes » (sa cible est déjà connue),
 *  ou inscrit avant toute arrivée. */
function bonusApresArrivees(card: Card, kw: Keyword): number | null {
  if (!porteeOnPlay(card, kw)) return null;
  const caps = getCapabilities(card);
  const rang = caps.findIndex(c => c.abilityId === kw && c.trigger === "on_play");
  if (rang < 0) return null;
  return caps.some((c, i) => i < rang && c.trigger === "on_play" && ARRIVEES_ON_PLAY.has(c.abilityId)) ? rang : null;
}

/** Instance À L'ENTRÉE (sans mode) d'un mot-clé, si la carte en porte une. */
function instanceOnPlay(card: Card, kw: Keyword): KeywordInstance | undefined {
  return card.keyword_instances?.find(i => i.id === kw && !i.mode);
}

/** Bonus +X/+Y de Renforcement / Discipline À L'ENTRÉE, selon le bénéficiaire. */
function bonusOnPlay(
  source: CardInstance, kw: Keyword, x: number, y: number, chosen: string | undefined,
  owner: PlayerState, opponent: PlayerState,
): void {
  if (!bonusVersAutre(instanceOnPlay(source.card, kw)) && !porteeOnPlay(source.card, kw)) {
    applyRenforcementSelf(source, x, y);
    return;
  }
  for (const tid of ciblesOnPlay(source, kw, chosen, owner, opponent)) {
    const t = tid && tid !== source.instanceId ? owner.board.find(c => c.instanceId === tid) : undefined;
    if (t) applyRenforcementSelf(t, x, y);
  }
}

/** Bonus +X/+Y de Renforcement / Discipline hors entrée (activation, mort, fin
 *  de tour, attaque…) : cible explicite (désignée, ou choix différé résolu),
 *  sinon choix différé / tirage pour « une autre unité », sinon elle-même. La
 *  portée « toutes » est interceptée en amont (resolveCuratedKeywordEffect). */
function bonusHorsEntree(
  kw: Keyword, source: CardInstance, owner: PlayerState, opponent: PlayerState,
  targetInstanceId: string | undefined, inst: KeywordInstance | undefined, x: number, y: number,
  // Valeurs emportées par un choix DIFFÉRÉ, quand elles diffèrent du gain
  // appliqué (Usurpation : le X/Y par carte, multiplié au moment du choix).
  differe: { x: number; y: number } = { x, y },
): void {
  const buff = (c: CardInstance) => withComposedMode(inst?.mode, () => applyRenforcementSelf(c, x, y));
  const allie = (id: string | null | undefined) =>
    id ? owner.board.find(c => c.instanceId === id && c.instanceId !== source.instanceId) : undefined;
  if (targetInstanceId) { const t = allie(targetInstanceId); if (t) buff(t); return; }
  if (bonusVersAutre(inst)) {
    const t = allie(deferOrRandomTarget(kw, source, owner, opponent, inst, differe.x, differe.y));
    if (t) buff(t);
    return;
  }
  buff(source);
}

/** MALÉDICTION X — plafond de coût (imprimé) de la victime. X vide ⇒ aucun
 *  plafond (convention du coût optionnel, cf. `coutLibre`) : les cartes
 *  d'avant « Malédiction X » gardent leur comportement. `onPlay` choisit
 *  l'instance à l'entrée (sans mode) ou l'instance déclenchée (avec mode). */
function maledictionCoutMax(card: Card, onPlay: boolean): number | undefined {
  return coutMaxCible(card, "malediction", onPlay);
}
/** PLAFOND DE COÛT DE LA CIBLE — capacités « X = coût maximum de la créature
 *  (ou de l'objet) affectée » : Malédiction, Domination, Corruption, Exécution,
 *  Retour différé (cf. CAPACITES_A_COUT_MAX_CIBLE). X vide ⇒ aucun plafond.
 *
 *  ⚠️ Toujours lu ICI, dans les CAPACITÉS de la carte : les appelants des
 *  résolveurs curés passent `inst.x ?? 1`, si bien qu'un X vide y arrive à 1 —
 *  ce qui se lirait « coût ≤ 1 ». `onPlay` choisit la capacité d'entrée en jeu
 *  ou la capacité déclenchée. */
function coutMaxCible(card: Card, kw: Keyword, onPlay: boolean): number | undefined {
  const caps = getCapabilities(card).filter(c => c.abilityId === kw);
  const cap = caps.find(c => (c.trigger === "on_play") === onPlay) ?? caps[0];
  return cap?.params?.x ?? undefined;
}
/** Plafond d'une capacité DÉCLENCHÉE : l'instance fait foi quand elle est
 *  fournie (son X vide vaut « libre »), sinon la capacité de la carte. */
function coutMaxDeclenche(source: CardInstance, kw: Keyword, inst?: KeywordInstance): number | undefined {
  return inst ? (inst.x ?? undefined) : coutMaxCible(source.card, kw, false);
}
/** La créature ou l'objet `id` respecte-t-il le plafond ? Un identifiant qui
 *  n'est ni l'un ni l'autre (héros) n'est pas concerné. */
function idSousPlafond(id: string, xMax: number | undefined, a: PlayerState, b: PlayerState): boolean {
  if (coutLibre(xMax)) return true;
  const unite = findCreatureOnBoard(a, id) ?? findCreatureOnBoard(b, id);
  if (unite) return respecteCoutMax(unite.card, xMax);
  const objet = trouverObjet(a, b, id);
  return objet ? respecteCoutMax(objet.item.card, xMax) : true;
}
/** Vrai pendant la Malédiction d'ENTRÉE EN JEU (instance sans mode). */
let modeMaledictionEnCours = false;

/** MALÉDICTION — marque `target` pour l'exil au début du prochain tour de
 *  celui qui maudit.
 *
 *  La malédiction est portée par le JOUEUR (`PlayerState.maledictions`), comme
 *  celle d'une action ou d'un effet composé — règle de l'auteur du 2026-11-15.
 *  Avant, la CRÉATURE la portait (`maledictionTargetId`) : la tuer levait la
 *  malédiction, ce que le texte de la carte ne disait pas et qui passait pour
 *  un bug. Les champs de la créature restent LUS (parties en cours), plus
 *  jamais écrits. */
function maudire(source: CardInstance, target: CardInstance): void {
  // MALÉDICTION X : la victime doit coûter X ou moins. Vérifié ICI, au point de
  // passage unique, pour couvrir aussi la portée « toutes » (toutes les
  // créatures adverses de coût ≤ X) et les tirages au hasard.
  const mode = modeMaledictionEnCours;
  if (!respecteCoutMax(target.card, maledictionCoutMax(source.card, mode))) return;
  // Celui qui maudit : le contrôleur de la source ; à défaut (source déjà au
  // cimetière : Malédiction à la mort) l'adversaire du détenteur de la victime
  // — Malédiction ne vise que des ennemies.
  const detenteur = currentBoardPlayers.find(p => p.board.includes(target));
  const maudisseur = currentBoardPlayers.find(p => p.board.includes(source))
    ?? currentBoardPlayers.find(p => p !== detenteur);
  if (!maudisseur) return;
  const deja = maudisseur.maledictions ?? [];
  if (!deja.includes(target.instanceId)) maudisseur.maledictions = [...deja, target.instanceId];
}

/** CANON X — l'effet composé « X dégâts à une unité ennemie au hasard ». Source
 *  unique de la mécanique : la capacité de créature le résout tel quel, et la
 *  forge l'insère comme préréglage pour les formes action et composée. */
export function canonPreset(x: number): import("./types").ComposedEffect {
  return {
    content: "deal_damage", magnitude: { x },
    target: { entity: "unit", count: 1, side: "enemy", location: "board", designation: "random" },
  };
}

/** Look up the X value for a specific keyword/mode pair. Prefers the
 *  KeywordInstance.x field when present, else falls back to bracket
 *  notation parsed from effect_text (legacy storage). Returns
 *  `defaultX` when neither source has a value. */
function getCardKwX(card: Card, kw: Keyword, mode: import("./types").KeywordMode | undefined, defaultX: number): number {
  // L'adaptateur a déjà intégré le repli [Keyword X] de effect_text dans
  // params.x (pour le mode par défaut), donc une simple lecture suffit.
  const trigger = capTriggerForMode(mode);
  const caps = getCapabilities(card);
  const cap = caps.find(c => c.abilityId === kw && c.trigger === trigger)
    // Repli AUTOMATIQUE. Les capacités passives / d'aura / réactives (cf.
    // AUTOMATIC_ABILITY_IDS) sont classées `automatic` par l'adaptateur, jamais
    // `on_play` : sans ce second passage, `getKwX(ci, kw, undefined, d)` ne
    // trouvait rien et rendait le DÉFAUT en silence — une Régénération 5 saisie
    // dans la forge soignait de 2. Le mode par défaut est le seul concerné, les
    // déclencheurs nommés n'ayant pas de forme automatique.
    ?? (trigger === "on_play"
      ? caps.find(c => c.abilityId === kw && c.trigger === "automatic")
      : undefined);
  return cap?.params?.x ?? defaultX;
}

/** Variante instance. Les deux formes existent parce que les fournisseurs de
 *  CIBLES travaillent sur une `Card` (la carte est encore en main, aucune
 *  instance en jeu) tandis que les résolveurs tiennent une `CardInstance` :
 *  sans la variante carte, un site de ciblage retombe sur une dérivation
 *  maison et se désaligne du résolveur. */
function getKwX(ci: CardInstance, kw: Keyword, mode: import("./types").KeywordMode | undefined, defaultX: number): number {
  // DON « À L'ENTRÉE EN JEU » (ou sans déclencheur) : il n'a pas de mode, donc
  // `applyGrantedKeyword` ne pose aucune instance et son X ne vit que dans
  // `grantedKeywordX`. Sans ce repli, une Tempête 2 conférée à une unité de la
  // main ou du deck se résolvait à la valeur par défaut de l'appelant (souvent
  // dérivée du coût : 1 point pour une unité à 1 mana). La carte reste lue en
  // premier — une valeur relevée par un don y est déjà gravée (cf. graverXY).
  // Les dons à déclencheur nommé portent leur X sur leur instance : pas de repli.
  const repli = mode === undefined ? ci.grantedKeywordX?.[kw as unknown as string] ?? defaultX : defaultX;
  return getCardKwX(ci.card, kw, mode, repli);
}

/** X de Souffle de feu : la valeur de la capacité (forge), sinon l'ancien
 *  repli — crochet du texte d'effet, puis moitié du coût. */
function souffleDeFeuX(attacker: CardInstance): number {
  const legacy = parseXValuesFromEffectText(attacker.card.effect_text)["souffle_de_feu"]
    || Math.max(1, Math.floor(attacker.card.mana_cost / 2));
  return getKwX(attacker, "souffle_de_feu" as Keyword, undefined, legacy);
}

/** COÛT OPTIONNEL — convention UNIQUE du moteur pour les capacités dont le X
 *  désigne un coût (Rappel, Exhumation, Appel de la faction, Sélections, Faveur,
 *  Trésor, Invocation, le Y de Déchainement) : X absent ou ≤ 0 ⇒ N'IMPORTE
 *  QUEL COÛT. Les lectures de X de ces capacités retombent donc sur 0, jamais
 *  sur un défaut hérité (1, ou « coût de la carte − 1 »). */
function coutLibre(x: number | undefined): boolean {
  return !(x != null && x > 0);
}
/** La carte respecte-t-elle un plafond de coût optionnel (« coût ≤ X ») ? */
function respecteCoutMax(c: Pick<Card, "mana_cost">, x: number | undefined): boolean {
  return coutLibre(x) || (c.mana_cost ?? 0) <= x!;
}

// Alternative cost helpers — collapse null/undefined/0 to 0 so call sites can
// stay terse. Canalisation/Entraide reductions never apply here: only mana_cost
// is reducible by design.
export function getLifeCost(card: Card): number {
  return Math.max(0, card.life_cost ?? 0);
}
export function getDiscardCost(card: Card): number {
  return Math.max(0, card.discard_cost ?? 0);
}
export function getSacrificeCost(card: Card): number {
  return Math.max(0, card.sacrifice_cost ?? 0);
}
/** EXIL : cartes retirées du dessus du deck du joueur pour jouer la carte. */
export function getExileCost(card: Card): number {
  return Math.max(0, card.exile_cost ?? 0);
}
/** REPLI : cartes de la main replacées sur le dessus du deck du joueur. */
export function getTopdeckCost(card: Card): number {
  return Math.max(0, card.topdeck_cost ?? 0);
}
/** RETRAITE : créatures du plateau remontées en main pour jouer la carte. */
export function getRetreatCost(card: Card): number {
  return Math.max(0, card.retreat_cost ?? 0);
}
/** Une créature paie la Retraite sauf si elle est Ancrée. Ombre et Invisible ne
 *  jouent pas : c'est le joueur qui désigne ses propres créatures, comme pour
 *  l'auto-renvoi (resolveSelfBounce). */
export function peutPayerRetraite(c: CardInstance): boolean {
  return !hasKw(c, "ancre");
}
/** N créatures sont-elles disponibles, et la main peut-elle les accueillir ?
 *  `mainApresJeu` est la taille de la main une fois la carte jouée partie. Une
 *  créature volée retourne chez son vrai propriétaire : elle n'occupe aucune
 *  place dans cette main, on la compte donc en priorité. */
function retraitePossible(player: PlayerState, n: number, mainApresJeu: number): boolean {
  if (n <= 0) return true;
  const dispo = player.board.filter(peutPayerRetraite);
  if (dispo.length < n) return false;
  const volees = dispo.filter(c => c.trueOwnerId && c.trueOwnerId !== player.id).length;
  return mainApresJeu + Math.max(0, n - volees) <= MAX_HAND_SIZE;
}
/** ÉVEIL : points à verser, un par mana, pour faire venir la carte.
 *
 *  Seul coût ALTERNATIF de la famille — il remplace le mana au lieu de s'y
 *  ajouter. Incompressible comme ses voisins : il ne passe jamais par
 *  `effectiveManaCost`, donc ni Canalisation, ni Entraide, ni Concentration ne
 *  le voient. 0 ⇒ la carte ne peut pas être mise en éveil. */
export function getEveilCost(card: Card): number {
  return Math.max(0, card.eveil_cost ?? 0);
}

// Add a keyword to a creature at runtime (e.g. spell granting Bouclier
// Divin to a target, or hero power mode 1 / 3). Mirrors any stateful flags
// that the engine reads off CardInstance instead of card.keywords. The
// `card` object is replaced with an immutable copy so other holders of the
// previous reference are unaffected.
// Some ABILITIES entries don't have a spell side but DO have an on-play
// creature-side effect that makes sense as a hero power (mode 2 / spell
// trigger). For those, useHeroPower simulates the on-play effect directly
// (see resolveCreatureKeywordAsHeroPower below) and getHeroPowerTargets
// uses this map to drive the targeting picker.
const CREATURE_KEYWORD_HERO_POWER_TARGET: Record<
  string,
  "enemy_creature" | "friendly_creature" | "any_creature" | "none"
> = {
  corruption: "enemy_creature",
  malediction: "enemy_creature",
  vampirisme: "enemy_creature",
  permutation: "enemy_creature",
  sacrifice: "friendly_creature",
  benediction: "friendly_creature",
  conferer: "friendly_creature",
  domination: "none", // random enemy
};

/** Capacités « à usage » : leur effet se CONSOMME (Ombre révélée, esquive
 *  dépensée, Résurrection utilisée, Contresort déclenché). Regagner la capacité
 *  doit la RÉARMER, sinon le don n'ajoute qu'une ligne inerte au texte de la
 *  carte. Symptôme vu en partie : une unité Ombre déjà révélée, re-dotée
 *  d'Ombre par « Fumée Protectrice », restait attaquable.
 *
 *  Réservé aux dons PONCTUELS. Les AURAS de héros repassent par
 *  `applyGrantedKeyword` à CHAQUE `recalculateAuras` (19 sites d'appel) : y
 *  réarmer rendrait la cible indéfiniment intouchable — elle replongerait dans
 *  l'ombre aussitôt après avoir attaqué. D'où le drapeau `rearm`, faux par
 *  défaut, que seuls les cinq chemins de don ponctuel passent à vrai.
 *
 *  Hors périmètre, volontairement :
 *   • `lycanthropie` — transformation permanente à sens unique, pas une
 *     ressource ; la rejouer réécrirait les stats de l'unité déjà transformée ;
 *   • `fureurActive` — garde de RÉ-ENTRANCE de la chaîne d'assauts (remise à
 *     zéro en fin de tour), pas un usage consommé ; la lever en pleine chaîne
 *     rouvrirait la boucle. */
function rearmGrantedKeyword(creature: CardInstance, kwId: string, x?: number): void {
  switch (kwId) {
    case "ombre": creature.ombreRevealed = false; break;
    case "esquive": creature.esquiveUsedThisTurn = false; break;
    case "resurrection": creature.hasUsedResurrection = false; break;
    // Contresort s'ARME à l'entrée en jeu (cf. playCard) : sans ce miroir, le
    // don posait le mot-clé sans jamais activer la garde — inerte jusqu'à ce
    // que l'unité repasse par un retour en jeu.
    case "contresort": armerGarde(creature, "contresort", x ?? 1); break;
    case "exclusion": armerGarde(creature, "exclusion", x ?? 1); break;
    default: break;
  }
}

/** GARDES D'ANNULATION d'une unité — Contresort X (sorts adverses) et
 *  Exclusion X (invocations d'unités adverses). Seuls points d'écriture des
 *  charges : `contresortActive` doit rester le reflet exact de
 *  `contresortCharges`, l'interface et la détection du « contré » le lisent.
 *
 *  Armer ne BAISSE jamais une garde : une Exclusion 3 à moitié entamée qu'un
 *  réarmement à 1 viendrait écraser perdrait des charges. */
type GardeAnnulation = "contresort" | "exclusion";
export function chargesDeGarde(inst: CardInstance, garde: GardeAnnulation): number {
  if (garde === "exclusion") return Math.max(0, inst.exclusionCharges ?? 0);
  return inst.contresortActive ? Math.max(1, inst.contresortCharges ?? 1) : 0;
}
function armerGarde(inst: CardInstance, garde: GardeAnnulation, x: number): void {
  const n = Math.max(chargesDeGarde(inst, garde), Math.max(1, x));
  if (garde === "exclusion") inst.exclusionCharges = n;
  else { inst.contresortActive = true; inst.contresortCharges = n; }
}
function consommerGarde(inst: CardInstance, garde: GardeAnnulation): void {
  const n = chargesDeGarde(inst, garde) - 1;
  if (garde === "exclusion") inst.exclusionCharges = Math.max(0, n);
  else { inst.contresortCharges = Math.max(0, n); inst.contresortActive = n > 0; }
}
function desarmerGardes(inst: CardInstance): void {
  inst.contresortActive = false;
  inst.contresortCharges = 0;
  inst.exclusionCharges = 0;
}

/** Id moteur RÉELLEMENT posé par un don. `vol` est l'id de registre, `ranged`
 *  l'id porté par TOUTES les cartes et par l'icône : les données déjà en base
 *  (grantAbilityId: "vol" sur des sorts, pouvoirs et emblèmes de héros)
 *  doivent conférer le même mot-clé que la forge d'aujourd'hui — sinon une
 *  créature peut cumuler deux « Vol », l'un avec l'emoji de repli. À utiliser
 *  partout où l'on compare ou trace un id conféré (purge des emblèmes). */
function idMoteurDuDon(kwId: string): string {
  return kwId === "vol" ? "ranged" : kwId;
}

// ── DON D'UNE CAPACITÉ DÉJÀ PORTÉE : le plus élevé des deux X ──────────────
//
// Règle d'auteur (2026-09-20) : conférer Régénération 3 à une créature
// Régénération 2 lui donne Régénération 3. Jamais de cumul, jamais de baisse ;
// pour un couple +X/+Y, le maximum de CHAQUE composante ; et seulement à
// déclencheur IDENTIQUE — « à l'attaque : Épargne 2 » et « à la mort :
// Épargne 3 » restent deux capacités.
//
// La valeur retenue est GRAVÉE dans la carte de l'instance, comme le fait le
// tempo (cf. stampTempoBonus) et pour la même raison : le X d'une créature se
// lit par trois canaux sans point de passage commun — `capabilities`, le
// sidecar `keyword_instances`, le bloc `[Résistance 2]` d'`effect_text` — et
// une quinzaine de résolveurs y puisent chacun à sa façon, carte D'ABORD, don
// ensuite. Intercepter les lectures aurait demandé de tous les retrouver, puis
// de n'en oublier aucun à l'avenir ; écrire la carte les sert tous d'un coup,
// affichage compris.

type KwMode = import("./types").KeywordMode | undefined;

const cleDuDon = (kwId: string, mode: KwMode): string => `${kwId}|${mode ?? ""}`;

/** Le libellé de forge d'une capacité à X, tel qu'il figure dans le bloc de
 *  fin d'`effect_text` (« Régénération » pour « Régénération X »). */
function libelleTexteDe(kwId: string): string | null {
  const label = (KEYWORD_LABELS as Record<string, string>)[kwId];
  return label?.endsWith(" X") ? label.slice(0, -2) : null;
}

/** La capacité `kwId` de la carte, à CE déclencheur. Le mode par défaut couvre
 *  `on_play` et `automatic` : l'adaptateur range les passives sous le second
 *  (même repli que getCardKwX). Les dons et les composés ne sont pas des
 *  capacités portées. */
function estLaCapacite(c: import("./types").Capability, kwId: string, mode: KwMode): boolean {
  if (c.abilityId !== kwId || c.effectKind === "grant") return false;
  const attendu = capTriggerForMode(mode);
  return c.trigger === attendu || (mode === undefined && c.trigger === "automatic");
}

/** X et Y que la carte PORTE pour une capacité, tous canaux confondus. Ils sont
 *  censés s'accorder ; s'ils divergent, le plus élevé fait foi — c'est celui
 *  qu'un don devra dépasser. `undefined` = aucun canal ne porte de valeur. */
function lireXYPropre(card: Card, kwId: string, mode: KwMode): { x?: number; y?: number } {
  const xs: number[] = [];
  const ys: number[] = [];
  const note = (x: number | null | undefined, y: number | null | undefined) => {
    if (typeof x === "number") xs.push(x);
    if (typeof y === "number") ys.push(y);
  };
  for (const c of card.capabilities ?? []) if (estLaCapacite(c, kwId, mode)) note(c.params?.x, c.params?.y);
  for (const k of card.keyword_instances ?? []) {
    if ((k.id as unknown as string) === kwId && k.mode === mode) note(k.x, k.y);
  }
  if (mode === undefined) note((parseXValuesFromEffectText(card.effect_text) as Record<string, number>)[kwId], undefined);
  return {
    ...(xs.length ? { x: Math.max(...xs) } : {}),
    ...(ys.length ? { y: Math.max(...ys) } : {}),
  };
}

/** Écrit X et/ou Y dans TOUS les canaux où la carte porte déjà la capacité à ce
 *  déclencheur. N'en crée aucun : une capacité sans valeur écrite (repli
 *  historique) garde son X dans `grantedKeywordX`, que ses résolveurs lisent en
 *  second. Sert à relever une valeur comme à la RESTAURER (fin d'un don
 *  temporaire) — d'où une écriture exacte, et non un maximum. */
function graverXY(inst: CardInstance, kwId: string, mode: KwMode, x: number | undefined, y: number | undefined): void {
  if (x == null && y == null) return;
  const carte = inst.card;
  const libelle = mode === undefined && x != null ? libelleTexteDe(kwId) : null;
  inst.card = {
    ...carte,
    capabilities: carte.capabilities?.map((c) =>
      estLaCapacite(c, kwId, mode) && c.params
        ? {
          ...c,
          params: {
            ...c.params,
            ...(x != null && c.params.x != null ? { x } : {}),
            ...(y != null && c.params.y != null ? { y } : {}),
          },
        }
        : c,
    ),
    keyword_instances: carte.keyword_instances?.map((k) =>
      (k.id as unknown as string) === kwId && k.mode === mode
        ? { ...k, ...(x != null && k.x != null ? { x } : {}), ...(y != null && k.y != null ? { y } : {}) }
        : k,
    ),
    effect_text: libelle && carte.effect_text
      ? carte.effect_text.replace(/\[([^\]]+)\]/, (bloc, interieur: string) =>
        `[${interieur.split(",").map((part) => {
          const t = part.trim();
          const coupe = t.lastIndexOf(" ");
          return coupe > 0 && t.slice(0, coupe) === libelle && !isNaN(parseInt(t.slice(coupe + 1)))
            ? `${libelle} ${x}`
            : t;
        }).join(", ")}]`)
      : carte.effect_text,
  };
  // Les X figés à la naissance relisent la carte fraîchement gravée.
  if (X_FIGE_SUR_INSTANCE.has(kwId)) stampKeywordXValues(inst);
}

/** Rend à chaque créature du plateau ce que ses capacités valaient avant les
 *  dons TEMPORAIRES du passage précédent. Appelé en tête de `recalculateAuras`,
 *  avec les autres purges : les sources encore là se reposent juste après, les
 *  autres ont simplement cessé d'exister. */
function restaurerDonsTemporaires(inst: CardInstance): void {
  const memo = inst.donsTemporaires;
  if (!memo) return;
  for (const [cle, v] of Object.entries(memo.propres)) {
    const coupe = cle.indexOf("|");
    const mode = (cle.slice(coupe + 1) || undefined) as KwMode;
    graverXY(inst, cle.slice(0, coupe), mode, v.x, v.y);
  }
  for (const [kwId, v] of Object.entries(memo.conferes)) {
    const gx = { ...inst.grantedKeywordX };
    if (v.x == null) delete gx[kwId]; else gx[kwId] = v.x;
    inst.grantedKeywordX = gx;
    const gy = { ...(inst.grantedKeywordY ?? {}) };
    if (v.y == null) delete gy[kwId]; else gy[kwId] = v.y;
    inst.grantedKeywordY = gy;
  }
  inst.donsTemporaires = undefined;
}

/** Greffe un effet composé CONFÉRÉ sur la carte receveuse : la capacité est
 *  recopiée telle quelle sous un uid libre. NOUVEL objet carte — le cache de
 *  `getCapabilities` est indexé par objet. Plusieurs dons s'ajoutent : deux
 *  « fin de tour » conférés se déclenchent tous les deux. */
function confererEffetCompose(u: CardInstance, don: import("./types").Capability): void {
  const caps = getCapabilities(u.card);
  const pris = new Set(caps.map((c) => c.uid));
  let k = 0;
  while (pris.has(`don_${k}`)) k++;
  u.card = {
    ...u.card,
    capabilities: [...caps, { ...don, uid: `don_${k}`, abilityId: GRANT_COMPOSED_ID, effectKind: "immediate", position: undefined }],
  };
}

/** Capacités conférables dont l'effet dépend d'un token désigné. */
const TOKEN_GRANT_IDS: ReadonlySet<string> = new Set(["convocation", "convocation_simple"]);

function applyGrantedKeyword(
  creature: CardInstance,
  kwId: string,
  params?: { amount?: number; amountY?: number; attack?: number; health?: number; delay?: number; position?: Position },
  // Don PONCTUEL (sort, effet composé, Conférer, pouvoir de héros) → réarme les
  // capacités à usage. Les auras laissent ce drapeau à faux (cf.
  // rearmGrantedKeyword).
  rearm = false,
  // Déclencheur que la capacité prendra SUR SA NOUVELLE PORTEUSE. Absent ⇒
  // comportement historique : le mot-clé seul, donc son mode par défaut.
  trigger?: import("./types").CapabilityTrigger,
  // Don d'une source CONTINUE (emblème, objet), reposé à chaque
  // `recalculateAuras` : la valeur qu'il relève doit pouvoir retomber quand la
  // source disparaît (cf. `donsTemporaires`). Un don ponctuel est définitif.
  temporaire = false,
) {
  kwId = idMoteurDuDon(kwId);
  const list = creature.card.keywords as string[];
  // Ce que la créature valait AVANT ce don, lu avant toute écriture : c'est le
  // terme de comparaison du « plus élevé des deux », et l'instantané d'un don
  // temporaire. Un râle d'agonie porte son X sur une instance SANS mode (cf.
  // plus bas), d'où la même clé que le mode par défaut.
  const modeDuDon: KwMode = trigger && !DEATH_NATURE_IDS.has(kwId) ? modeForCreatureTrigger(trigger) : undefined;
  const portaitDeja = list.includes(kwId);
  const avaitDoubleAttaque = kwId === "celerite" && hasKw(creature, "celerite");
  const propreAvant = lireXYPropre(creature.card, kwId, modeDuDon);
  // POSITIONNEMENT conféré : la place exigée voyage avec le don. Le dernier
  // don reçu la fixe ; une carte qui écrit sa propre position la garde (cf.
  // positionExigee).
  if (kwId === "positionnement" && params?.position
      && creature.grantedKeywordPosition?.[kwId] !== params.position) {
    creature.grantedKeywordPosition = { ...creature.grantedKeywordPosition, [kwId]: params.position };
  }
  if (!list.includes(kwId)) {
    // Cast through unknown — `keywords` is typed as Keyword[] but at runtime
    // we accept any ABILITIES id (hero powers can grant keywords by id).
    creature.card = {
      ...creature.card,
      keywords: [...list, kwId] as unknown as Keyword[],
    };
  }
  // Bouclier et Traque se réarment sur TOUS les chemins, auras comprises —
  // comportement historique, laissé tel quel pour ne pas changer la puissance
  // des auras de héros existantes. Voir la note de rearmGrantedKeyword : une
  // aura de Bouclier régénère donc l'absorption à chaque recalcul.
  if (kwId === "divine_shield") {
    creature.hasDivineShield = true;
  }
  if (kwId === "charge") {
    creature.hasSummoningSickness = false;
  }
  if (rearm) rearmGrantedKeyword(creature, kwId, params?.amount);
  // DOUBLE ATTAQUE GAGNÉE EN COURS DE TOUR : l'attaque supplémentaire vaut dès
  // ce tour. `attacksRemaining` n'est recalculé qu'au début du tour : sans ce
  // geste, le don ne servait qu'à partir du tour suivant. Symptôme vu en partie
  // avec « Grande Cavalcade » (Double Attaque à tous les alliés) : aucune unité
  // ne pouvait attaquer une seconde fois le tour où l'action était jouée.
  //
  // Une seule fois, au moment où la capacité est réellement GAGNÉE (une unité
  // qui l'avait déjà ne reçoit rien), et pour les seuls dons ponctuels : une
  // aura repasse ici à chaque recalcul. Une unité qui avait épuisé son attaque
  // s'était engagée pour cela : elle se redresse. Engagée par un pouvoir
  // activé (`hasAttacked` faux), elle le reste. Une unité paralysée ne gagne
  // rien ce tour-ci.
  if (rearm && kwId === "celerite" && !avaitDoubleAttaque && !creature.isParalyzed) {
    creature.attacksRemaining += 1;
    if (creature.hasAttacked) {
      creature.hasAttacked = false;
      creature.tapped = false;
    }
  }
  // CAPACITÉ CURÉE CONFÉRÉE — poser son instance dans le sidecar.
  //
  // C'est le geste qui ouvre le don au-delà des passives. Tous les chemins
  // curés du moteur lisent `card.keyword_instances` filtré par `mode` (pioche,
  // fin de tour, attaque, retour, bas PV, mort, activation) : sans instance, une
  // Tempête conférée n'a aucun mode, retombe sur l'entrée en jeu — déjà passée
  // pour une créature sur le plateau — et reste inerte SANS RIEN SIGNALER.
  //
  // Les RÂLES D'AGONIE en sont exclus à dessein : leur bloc câblé les résout
  // déjà par `hasKw` à la mort. Leur poser un `mode: "death"` les ferait
  // résoudre une seconde fois par la boucle `customDeathInstances`. On leur pose
  // donc une instance SANS mode, qui ne sert qu'à porter leur X (cf. plus bas).
  //
  // Les PASSIVES n'en ont pas besoin non plus : elles se lisent à la simple
  // présence du mot-clé, et leur X passe déjà par `grantedKeywordX`.
  const modeConfere = trigger ? modeForCreatureTrigger(trigger) : undefined;
  const porteRale = DEATH_NATURE_IDS.has(kwId);
  if (modeConfere || porteRale) {
    const dejaPosee = (creature.card.keyword_instances ?? []).some(
      (k) => (k.id as unknown as string) === kwId && k.mode === (porteRale ? undefined : modeConfere),
    );
    if (!dejaPosee) {
      const instance = {
        id: kwId as unknown as Keyword,
        ...(porteRale ? {} : { mode: modeConfere }),
        ...(typeof params?.amount === "number" ? { x: params.amount } : {}),
        ...(typeof params?.amountY === "number" ? { y: params.amountY } : {}),
        ...(modeConfere === "delay" ? { delay: clampRetard(params?.delay) } : {}),
      };
      creature.card = {
        ...creature.card,
        keyword_instances: [...(creature.card.keyword_instances ?? []), instance],
      };
    }
    // RETARD X CONFÉRÉ : le décompte démarre AU DON (et non à la pose, déjà
    // passée pour une unité en jeu). Une unité jouée plus tard réarme de zéro
    // (armRetards), et tickRetards ne décompte que le plateau.
    if (modeConfere === "delay" && !porteRale) {
      const key = `kw:${kwId}`;
      creature.retards = [
        ...(creature.retards ?? []).filter((e) => e.key !== key),
        { key, turnsLeft: clampRetard(params?.delay) },
      ];
    }
  }
  // Re-graver les X FIGÉS sur l'instance. Ces quatre-là sont posés à la NAISSANCE
  // de l'instance et leurs résolveurs exigent `> 0` : un Carnage conféré gardait
  // donc `carnageX = 0` et son râle ne partait jamais, en silence. Le helper est
  // conçu idempotent (il lit `tempoApplied` au lieu d'incrémenter), donc le
  // rejouer ne double aucun bonus — et il lit le sidecar en PREMIER, si bien que
  // l'instance posée juste au-dessus fournit la valeur voulue.
  //
  // Restreint aux cinq concernées : `applyGrantedKeyword` est aussi le chemin des
  // AURAS, rejouées à chaque `recalculateAuras`, et le helper reparse
  // `effect_text` à chaque appel. Un don de Vol n'a rien à y graver.
  // ── LE PLUS ÉLEVÉ DES DEUX X (et des deux Y) ─────────────────────────────
  //
  // Deux porteurs à tenir d'accord. La CARTE, quand elle écrit déjà une valeur
  // pour cette capacité à ce déclencheur : on la relève si le don la dépasse.
  // Et `grantedKeywordX/Y`, seul porteur d'une capacité venue d'un don (« le
  // `card.effect_text` n'est pas réécrit côté pouvoir de héros ») : il retient
  // désormais le plus élevé des dons reçus, au lieu du dernier.
  const a = typeof params?.amount === "number" ? params.amount : undefined;
  const aY = typeof params?.amountY === "number" ? params.amountY : undefined;
  if (a == null && aY == null) {
    if (X_FIGE_SUR_INSTANCE.has(kwId)) stampKeywordXValues(creature);
    return;
  }
  const plusHaut = (v: number | undefined, don: number | undefined): number | undefined =>
    don == null ? v : v == null ? don : Math.max(v, don);
  // Capacité PROPRE sans valeur écrite nulle part : elle vit sur le X implicite
  // du registre (Régénération = 2). Un don inférieur ne doit pas la faire
  // baisser en s'installant dans `grantedKeywordX`, que son résolveur lirait
  // faute de mieux.
  const implicite = portaitDeja && propreAvant.x == null && creature.grantedKeywordX[kwId] == null
    ? KEYWORD_DEFAULT_X[kwId] : undefined;
  const confereAvant = { x: creature.grantedKeywordX[kwId] ?? implicite, y: creature.grantedKeywordY?.[kwId] };

  const cle = cleDuDon(kwId, modeDuDon);
  if (temporaire) {
    // Premier don temporaire du passage sur cette capacité : on retient l'état
    // d'avant. Les suivants (deux emblèmes, un emblème et un objet) ne doivent
    // surtout pas l'écraser par une valeur déjà relevée.
    const memo = (creature.donsTemporaires ??= { propres: {}, conferes: {} });
    if (!(cle in memo.propres)) memo.propres = { ...memo.propres, [cle]: { ...propreAvant } };
    if (!(kwId in memo.conferes)) {
      memo.conferes = { ...memo.conferes, [kwId]: { x: creature.grantedKeywordX[kwId], y: creature.grantedKeywordY?.[kwId] } };
    }
  } else if (creature.donsTemporaires) {
    // Don PONCTUEL reçu sous un don temporaire : il est définitif, donc il entre
    // AUSSI dans l'état que la purge restaurera. Sans cela, « 2, aura à 5, sort
    // à 3 » retombait à 2 à la fin de l'aura au lieu de 3.
    const memo = creature.donsTemporaires;
    const p = memo.propres[cle];
    if (p) {
      memo.propres = { ...memo.propres, [cle]: {
        ...(p.x != null ? { x: plusHaut(p.x, a) } : {}),
        ...(p.y != null ? { y: plusHaut(p.y, aY) } : {}),
      } };
    }
    const g = memo.conferes[kwId];
    if (g) memo.conferes = { ...memo.conferes, [kwId]: { x: plusHaut(g.x, a), y: plusHaut(g.y, aY) } };
  }

  // La carte : seulement là où elle portait déjà une valeur, et seulement vers
  // le haut. (Une instance posée à l'instant par ce don porte déjà son X.)
  const xGrave = propreAvant.x != null && a != null && a > propreAvant.x ? a : undefined;
  const yGrave = propreAvant.y != null && aY != null && aY > propreAvant.y ? aY : undefined;
  graverXY(creature, kwId, modeDuDon, xGrave, yGrave);

  const gx = plusHaut(confereAvant.x, a);
  if (gx != null && gx !== creature.grantedKeywordX[kwId] && !(implicite != null && gx === implicite)) {
    creature.grantedKeywordX = { ...creature.grantedKeywordX, [kwId]: gx };
  }
  const gy = plusHaut(confereAvant.y, aY);
  if (gy != null && gy !== creature.grantedKeywordY?.[kwId]) {
    creature.grantedKeywordY = { ...creature.grantedKeywordY, [kwId]: gy };
  }
  // X figé sur l'instance : à re-graver APRÈS `grantedKeywordX`, que le helper
  // lit. Gravé avant, une Riposte 4 conférée à une unité qui ne portait pas la
  // capacité retombait sur la valeur dérivée de son coût en mana (1 à 3 mana).
  if (xGrave == null && yGrave == null && X_FIGE_SUR_INSTANCE.has(kwId)) stampKeywordXValues(creature);
}

/** Paramètres à transmettre à `applyGrantedKeyword` pour un don d'amplitude
 *  (x, et y pour les mots-clés à couple — cf. XY_ABILITY_IDS). Centralisé :
 *  les trois chemins de don (effet composé, mot-clé créature « Conférer »,
 *  mot-clé créature porté par un sort) partagent la même règle, sinon l'un
 *  d'eux perd silencieusement le Y et retombe sur le repli 1. */
function grantParamsFor(
  abilityId: string,
  x: number | undefined,
  y: number | undefined,
  position?: Position,
): { amount?: number; amountY?: number; position?: Position } | undefined {
  const out: { amount?: number; amountY?: number; position?: Position } = {};
  if (x != null && x > 0) out.amount = x;
  if (y != null && XY_ABILITY_IDS.has(abilityId)) out.amountY = y;
  if (position && abilityId === "positionnement") out.position = position;
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Applique une capacité de type « grant » (conférer `cap.abilityId` à une
 *  unité). Généralise l'ancien bloc de don des sorts à tout contenant /
 *  déclencheur : le sort, mais aussi (à terme) une unité qui confère à
 *  l'entrée / la mort / l'activation. `owner` = contrôleur dont les alliés
 *  reçoivent le don ; `targetMap` fournit le destinataire pour le scope
 *  "target" (slot grant_target, repli kw_0 / target_0). */
function applyGrantCapability(
  cap: import("./types").Capability,
  owner: PlayerState,
  targetMap: Record<string, string>,
) {
  const scope = cap.grantScope ?? "target";
  // Chant majore l'amplitude de la capacité CONFÉRÉE (Conférer → Gloire +2/+1).
  // Ce résolveur n'est appelé que depuis la phase 3 d'un sort : le drapeau ne
  // peut donc pas fuir vers un don de créature.
  const params = grantParamsFor(cap.abilityId, boosted(cap.abilityId, cap.params?.x), boosted(cap.abilityId, cap.params?.y), cap.place);
  // `grantTrigger` : le déclencheur que la capacité prendra chez la receveuse
  // (« confère Savant, à la fin du tour »). Absent ⇒ le mot-clé seul.
  if (scope === "all_allies") {
    for (const ally of owner.board) applyGrantedKeyword(ally, cap.abilityId, params, true, cap.grantTrigger);
    return;
  }
  const id = targetMap["grant_target"] ?? targetMap["kw_0"] ?? targetMap["target_0"];
  const target =
    id && id !== "enemy_hero" && id !== "friendly_hero" ? findCreatureOnBoard(owner, id) : null;
  if (target) applyGrantedKeyword(target, cap.abilityId, params, true, cap.grantTrigger);
}

// ── Interpréteur d'effets composés (modèle hybride) ─────────────────────────
// Exécute les contenus d'effet courants sur un TargetSpec. Les capacités portant
// `composed` empruntent ce chemin générique ; les autres restent curées (chemin
// abilityId). Réutilise les helpers d'effet existants (dégâts, soin, token…).

/** L'entité d'un TargetSpec vise-t-elle des UNITÉS ? des OBJETS ? */
function visesUnites(e: import("./types").TargetSpec["entity"]): boolean {
  return e === "unit" || e === "both" || e === "unit_or_item";
}
function visesObjets(e: import("./types").TargetSpec["entity"]): boolean {
  return e === "item" || e === "unit_or_item";
}

/** La carte porte-t-elle la capacité `id` ? Accepte l'id du registre comme son
 *  alias moteur (Vol ⇄ ranged) : les pouvoirs d'une action portent le premier,
 *  ceux d'une unité parfois le second. */
function porteMotCle(c: CardInstance, id: string): boolean {
  const def = ABILITIES[id];
  const alias = def ? creatureEngineId(def) : id;
  return getCapabilities(c.card).some((cap) => cap.abilityId === id || cap.abilityId === alias);
}

/** Contenus composés dont la cible peut viser des ACTIONS hors plateau (la
 *  forge leur propose la case Action) : une entité « unit » sans nature y vaut
 *  unités + actions. Miroir de ACTION_TARGET_CONTENTS côté forge. */
const CONTENUS_CIBLANT_ACTIONS: ReadonlySet<string> = new Set(["rappel", "incineration"]);

/** Cible EFFECTIVE d'un effet composé. Hors plateau (main, deck, cimetière),
 *  une entité « unit » sans nature ramène toutes les cartes non-objets, actions
 *  comprises — voulu pour Rappel et Incinération, faux pour tous les autres
 *  contenus, où la forge n'offre que la case Unité : « Consécration des armes »
 *  conférait Pureté +5/+5 aux actions du deck. Ces contenus-là ne visent donc
 *  que les créatures. */
function cibleComposee(
  composed: import("./types").ComposedEffect,
): import("./types").TargetSpec | undefined {
  // Invocation depuis la main / le deck : toujours les unités du contrôleur.
  const t = invocationDeZone(composed) ?? composed.target;
  if (!t || t.cardKind || CONTENUS_CIBLANT_ACTIONS.has(composed.content)) return t;
  if (zonesDeCible(t).every((z) => z === "board") || !visesUnites(t.entity)) return t;
  return { ...t, cardKind: "creature" };
}

function composedTargetPool(
  spec: import("./types").TargetSpec,
  owner: PlayerState,
  opponent: PlayerState,
): CardInstance[] {
  // UNITÉS et/ou OBJETS selon l'entité. Sur la table, les objets vivent dans
  // leur propre zone ; ailleurs, on trie les cartes de la zone par type.
  const unites = visesUnites(spec.entity);
  const objets = visesObjets(spec.entity);
  const zones = zonesDeCible(spec);
  const zoneOf = (p: PlayerState): CardInstance[] => zones.flatMap((zone) =>
    zone === "board"
      // Sur le PLATEAU, une unité à 0 PV est un cadavre en sursis (voir plus bas).
      ? [...(unites ? p.board : []), ...(objets ? objetsDe(p) : [])]
        .filter((c) => c.card.card_type === "item" || c.currentHealth > 0)
      : (zone === "hand" ? p.hand : zone === "deck" ? p.deck : p.graveyard)
        .filter((c) => (c.card.card_type === "item" ? objets : unites)));
  let pool: CardInstance[] =
    spec.side === "ally" ? [...zoneOf(owner)]
      : spec.side === "enemy" ? [...zoneOf(opponent)]
        : [...zoneOf(owner), ...zoneOf(opponent)];
  // Sur le PLATEAU, une unité déjà réduite à 0 PV est un cadavre en sursis : le
  // retrait vers le cimetière (cleanDeadCreatures) n'a lieu qu'APRÈS la
  // résolution complète du sort/capacité. Elle ne doit jamais compter comme une
  // cible valide — sinon un effet multi-cibles « au hasard » (ex. Double
  // assassinat = 2× « Détruire 1 unité au hasard ») peut retomber sur la
  // créature que l'effet précédent vient de tuer, gaspillant la 2e destruction.
  // On ne filtre QUE le plateau : cimetière/main/deck n'ont pas de notion de PV
  // vivants (Exhumation, Résurrection… ciblent justement des cartes « mortes »).
  // Un OBJET n'a pas de PV propres (sa colonne `health` est un BONUS) : le
  // filtre des cadavres ne le concerne pas. Appliqué zone par zone dans zoneOf.
  // APPARTENANCE — deux niveaux, et il faut les distinguer :
  //   • DANS une catégorie, les valeurs sont alternatives (race Elfes OU Nains) ;
  //   • ENTRE catégories, elles se CUMULENT (race Elfes ET faction Les Sylvains).
  // Une catégorie absente ou vide ne filtre rien.
  //
  // C'était un OU à tous les étages : « Brume des Sous-Bois » (Elfes + Les
  // Sylvains) conférait Esquive aux Aigles Géants, qui ne sont Sylvains que par
  // la faction. Croiser deux catégories était donc impossible — ajouter un critère
  // ÉLARGISSAIT le pool au lieu de le restreindre.
  const m = spec.membership;
  if (m && (m.alliance?.length || m.race?.length || m.faction?.length)) {
    pool = pool.filter((c) =>
      (!m.alliance?.length || m.alliance.includes(c.card.alliance ?? "")) &&
      (!m.race?.length || cardRaces(c.card).some(r => m.race!.includes(r))) &&
      (!m.faction?.length || m.faction.includes(c.card.faction ?? "")));
  }
  // Plafond de COÛT, cumulatif avec l'appartenance (ET logique). Testé sur
  // `undefined` et non sur la fausseté : `maxCost: 0` est un filtre légitime
  // (« seulement les jetons à coût nul »), qu'un `if (spec.maxCost)` jetterait.
  if (spec.maxCost != null) {
    const plafond = spec.maxCost;
    pool = pool.filter((c) => (c.card.mana_cost ?? 0) <= plafond);
  }
  // NATURE de carte (unités / sorts) — cf. TargetSpec.cardKind. Ne trie que
  // les non-objets : les objets relèvent de l'entité (« action ou objet » =
  // entité unit_or_item + nature spell).
  if (spec.cardKind) {
    const kind = spec.cardKind;
    pool = pool.filter((c) => c.card.card_type === "item" || c.card.card_type === kind);
  }
  // MOT-CLÉ porté — cf. TargetSpec.keywordId.
  if (spec.keywordId) {
    const kw = spec.keywordId;
    pool = pool.filter((c) => porteMotCle(c, kw));
  }
  return pool;
}

/** Ids de cibles valides pour un ciblage composé "au choix" : ids d'unités
 *  (filtrées ciblables) + marqueurs héros ("enemy_hero"/"friendly_hero") pour
 *  les entités "hero" et "both". `opponent` sert au filtre de ciblabilité. */
function composedChoiceTargetIds(
  t: import("./types").TargetSpec,
  player: PlayerState,
  opponent: PlayerState,
  // Transcendance ne protège que des SORTS : un effet composé porté par une
  // créature (on_attack, on_play, tap…) peut cibler une unité transcendante.
  // true ⇒ effet issu d'un sort (spell_resolution), on respecte Transcendance.
  sourceIsSpell = true,
): string[] {
  const ids: string[] = [];
  if (t.entity === "hero" || t.entity === "both") {
    if (t.side === "ally") ids.push("friendly_hero");
    else if (t.side === "enemy") ids.push("enemy_hero");
    else ids.push("friendly_hero", "enemy_hero");
  }
  if (visesUnites(t.entity) || visesObjets(t.entity)) {
    for (const c of composedTargetPool(t, player, opponent)) {
      const targetable = !opponent.board.includes(c)
        || (!hasKw(c, "invisible")
          && (!sourceIsSpell || !hasKw(c, "transcendance"))
          && !(hasKw(c, "ombre") && !c.ombreRevealed));
      if (targetable) ids.push(c.instanceId);
    }
  }
  return ids;
}

/** Soigne un héros, PLAFONNÉ à son maximum (ses PV de départ, cf. hero-hp.ts).
 *  Point de passage unique de TOUS les soins du héros : sans plafond, un héros
 *  à 25 PV remontait à 40 et l'écart de PV entre héros — levier d'équilibrage
 *  de leurs pouvoirs — s'effaçait au premier soin. Renvoie le soin appliqué. */
function soignerHeros(hero: import("./types").HeroState, x: number): number {
  if (x <= 0) return 0;
  const avant = hero.hp;
  hero.hp = Math.max(hero.hp, Math.min(hero.maxHp, hero.hp + x));
  return hero.hp - avant;
}

/** Joueur RESPONSABLE d'un effet composé, pour Serment du sang : son
 *  propriétaire — sauf quand l'effet vient d'un emblème de MALÉDICTION, rangé
 *  chez `owner` mais posé par l'adversaire. Le camp d'un emblème étant
 *  implicite, seul le contexte d'origine (`e:<porteur>:<indice>`) le dit. */
function auteurCompose(owner: PlayerState): PlayerState | null {
  const m = damageOriginCtx?.key.match(/^e:(.+):(\d+)$/);
  if (m && m[1] === owner.id && owner.emblems?.[Number(m[2])]?.malediction) return null;
  return owner;
}

function applyComposedToHero(
  content: import("./types").ComposedEffectContent,
  hero: import("./types").HeroState,
  x: number,
  source?: CardInstance | null,
  auteur?: PlayerState | null,
): void {
  if (estDegatsComposes(content)) dealDamageToHero(hero, x, source, auteur);
  else if (content === "heal") soignerHeros(hero, x);
}

/** Part « soin » d'un Siphon composé, à appeler après chaque cible touchée. Le
 *  montant ne dépend pas des dégâts réels, comme le Siphon d'action : un coup
 *  absorbé soigne quand même. Un objet n'encaisse rien, il ne soigne donc pas. */
function soinDeSiphon(
  composed: import("./types").ComposedEffect,
  owner: PlayerState,
  montant: number,
  cible?: CardInstance,
): void {
  if (composed.content !== "siphon" || cible?.card.card_type === "item") return;
  soignerHeros(owner.hero, montant);
}

/** Un effet composé CIBLE-t-il ses unités ? Seul « au choix » désigne ; au
 *  hasard / toutes / répartition / automatique atteignent sans cibler, donc
 *  sans se heurter aux protections de ciblage (Ombre non révélée, Invisible).
 *  Le sélecteur « au choix » les avait déjà exclues du pool (cf.
 *  composedChoiceTargetIds) ; ici on empêche seulement le résolveur par unité
 *  de les ré-appliquer à un effet qui n'a désigné personne. */
function designationCiblee(composed: import("./types").ComposedEffect): boolean {
  return composed.target?.designation === "choice";
}

/** L'effet doit-il SUSPENDRE la partie pour faire désigner ses cibles ?
 *  « Au choix » seulement, hors « soi-même » (déterministe), et hors « toutes » :
 *  le pool entier est atteint, il n'y a rien à choisir — les actions le
 *  traitaient déjà ainsi (frameNeedsChoice exige un nombre). Sans cette garde,
 *  un emblème « toutes les cartes du cimetière, au choix » attendait des clics
 *  qui ne servaient à rien. */
function attendUnChoix(target: import("./types").TargetSpec | undefined): boolean {
  // Un héros d'un bord PRÉCIS n'a qu'un candidat : rien à désigner, l'effet
  // part seul (« 3 dégâts au héros adverse » ouvrait un sélecteur à une cible).
  if (target?.entity === "hero" && target.side !== "any") return false;
  return target?.designation === "choice" && target.entity !== "self" && target.count !== "all";
}

/** SILENCE — l'unité perd tout et retombe à ses valeurs imprimées.
 *
 *  Corps PARTAGÉ par la mécanique de sort curée et le contenu composé
 *  homonyme : deux copies de ce nettoyage auraient divergé au premier champ
 *  ajouté sur l'instance, et un pouvoir oublié dans l'une des deux se serait vu
 *  survivre au silence sans que rien ne le signale.
 *
 *  Ce qui est retiré, et pourquoi : `keywords` (liste legacy),
 *  `keyword_instances` (pouvoirs à mode : activés, râles, portées de don) ET
 *  `capabilities` — c'est ce dernier que lit `getCapabilities`, l'oublier
 *  laissait une créature backfillée garder l'intégralité de ses pouvoirs curés
 *  comme composés. La réserve Singulier part aussi, sinon un changement de
 *  contrôle ultérieur ressusciterait ce qui venait d'être retiré ; et le sort
 *  d'Apprentissage, sans quoi une créature qui réapprendrait la capacité
 *  (Mimique, Totem) verrait ressurgir un sort censé être oublié.
 *
 *  Enfin les STATS : le Silence ne coupe pas que les pouvoirs, il reprend tous
 *  les gains accumulés (dont les +X/+Y de Gloire et de Renforcement, cuits dans
 *  `card`). */
/** Paralyse une unité pour `tours` tours de son contrôleur, tour en cours
 *  compris (Entrave X ; 1 pour le mot-clé Paralysie et les cartes d'avant X).
 *  Une paralysie déjà en place n'est jamais RACCOURCIE : on garde la plus
 *  longue des deux durées restantes — une Entrave 1 sur une unité sous
 *  Entrave 3 ne la libère pas deux tours plus tôt. */
export function paralyser(u: CardInstance, tours = 1): void {
  const duree = Math.max(1, Math.floor(tours));
  const restant = u.isParalyzed ? (u.paralysisTurnsLeft ?? 1) : 0;
  u.isParalyzed = true;
  u.paralysisTurnsLeft = Math.max(restant, duree);
}

function levierParalysie(u: CardInstance): void {
  u.isParalyzed = false;
  delete u.paralysisTurnsLeft;
}

function appliquerSilence(target: CardInstance): void {
  target.card = { ...target.card, keywords: [], keyword_instances: null, capabilities: null };
  delete target.singulierStash;
  // Rien à rendre : le Silence a tout pris, capacités neutralisées comprises.
  delete target.neutralisationStash;
  delete target.neutralisationTargetId;
  delete target.neutralisationComposeIds;
  target.apprentissageSpell = undefined;
  delete target.synergieAbilityId;
  delete target.synergieSourcesThisTurn;
  // RETARD X : les effets en attente étaient des capacités de l'unité.
  target.retards = undefined;
  target.hasDivineShield = false;
  desarmerGardes(target);
  levierParalysie(target);
  target.fureurActive = false;
  target.fureurATKBonus = 0;
  stripBoostsToBase(target);
}

function applyComposedToUnit(
  composed: import("./types").ComposedEffect,
  u: CardInstance,
  x: number,
  y: number,
  source: CardInstance | null,
  owner: PlayerState,
  opponent: PlayerState,
  // true ⇒ l'effet composé provient d'un SORT (trigger spell_resolution). Seuls
  // les sorts sont bloqués par Transcendance ; une capacité de créature passe
  // outre (cf. resolveComposedEffect qui le dérive du déclencheur).
  fromSpell = false,
): void {
  // Cible OBJET : traitement dédié (un objet n'est pas une unité — pas de PV,
  // pas de mort ; ses stats sont le bonus qu'il confère).
  if (u.card.card_type === "item") {
    appliquerComposeAObjet(composed, u, x, y, owner, opponent);
    return;
  }
  switch (composed.content) {
    case "invocation": {
      mettreEnJeuDepuisZone(u, owner);
      return;
    }
    case "devoration": {
      // Sans instance source (effet porté par un SORT), il n'y a personne pour
      // absorber les stats : on ne détruit rien plutôt que de faire une
      // destruction déguisée qui mentirait sur la capacité.
      if (!source) return;
      // HORS PLATEAU (main, deck) : `resolveDevoration` ne cherche sa victime
      // que sur les plateaux — une Dévoration visant la main adverse ne
      // trouvait personne et ne faisait RIEN (« Rabatteuse du Charnier »). La
      // carte quitte la partie (dévorée : ni cimetière, ni râle — en main,
      // aucune capacité n'est active) et la source l'absorbe.
      if (![owner, opponent].some((p) => p.board.includes(u))) {
        if (u === source) return;
        // AU CIMETIÈRE : la carte est déjà morte (0 PV courants) — la source
        // absorbe ses stats IMPRIMÉES, et la carte quitte la partie (exilée) :
        // on ne dévore pas deux fois le même cadavre.
        for (const p of [owner, opponent]) {
          const i = p.graveyard.indexOf(u);
          if (i === -1) continue;
          p.graveyard.splice(i, 1);
          absorberDevoration(source, u.card.attack ?? 0, u.card.health ?? 0);
          devorationSink.push({ card: u.card, ownerId: p.id, zone: "graveyard" });
          return;
        }
        const atk = u.currentAttack, pv = u.currentHealth;
        const tenue = [owner, opponent].find((p) => p.hand.includes(u) || p.deck.includes(u));
        const zone = tenue?.hand.includes(u) ? "hand" as const : "deck" as const;
        if (tenue) {
          if (zone === "hand") tenue.hand.splice(tenue.hand.indexOf(u), 1);
          else tenue.deck.splice(tenue.deck.indexOf(u), 1);
          absorberDevoration(source, atk, pv);
          devorationSink.push({ card: u.card, ownerId: tenue.id, zone });
        }
        return;
      }
      resolveDevoration(source, u.instanceId, owner, opponent);
      return;
    }
    case "retour_differe": {
      // CARTE HORS PLATEAU (cimetière ou main) : « place les unités du cimetière
      // sous le deck de leur propriétaire ». resolveRetourDiffere ne connaît que
      // le plateau et les objets en jeu : sans ce chemin, l'effet ne trouvait
      // rien et ne faisait RIEN (vu sur « La Grande Traversée »). La carte
      // rejoint le dessous du deck du joueur dont elle occupait la zone — au
      // cimetière ou en main, elle est déjà chez son propriétaire.
      if (![owner, opponent].some((p) => p.board.includes(u))) {
        for (const p of [owner, opponent]) {
          for (const zone of [p.graveyard, p.hand]) {
            const i = zone.indexOf(u);
            if (i === -1) continue;
            zone.splice(i, 1);
            u.instanceId = generateInstanceId();
            p.deck.push(u);
            return;
          }
        }
      }
      resolveRetourDiffere(u.instanceId, source?.instanceId ?? null, owner, opponent, fromSpell, designationCiblee(composed));
      return;
    }
    case "tactique": {
      // Le vivier ne dépend plus de la source (créatures communes du coût de la
      // CIBLE) : une source sort, ou la cible elle-même, sont donc légitimes.
      appliquerTactique(u, x);
      return;
    }
    case "siphon":
    case "deal_damage": {
      // Riposte : la source à punir est la créature à l'origine de l'effet, sauf
      // quand l'effet vient d'un SORT (source = instance de sort, hors plateau)
      // ou n'a pas d'unité source → on riposte alors le héros lanceur (owner).
      const dmgSource = source && source.card.card_type !== "spell" ? source : owner.hero;
      dealDamageToCreature(u, x, false, true, dmgSource, fromSpell);
      break;
    }
    case "heal": u.currentHealth = Math.min(u.maxHealth, u.currentHealth + x); break;
    case "buff":
      u.card = { ...u.card, attack: (u.card.attack ?? 0) + x, health: (u.card.health ?? 0) + y };
      u.currentAttack += x; u.currentHealth += y; u.maxHealth += y;
      u.lastBuffMode = composedStrikeMode; // couleur de l'effet → teinte du popup
      break;
    case "usurpation": {
      // Le buff, multiplié par les cartes adverses jouées par le contrôleur. Un
      // SORT est joué sans instance source et n'est compté qu'après sa
      // résolution : il ne se compte pas ; une créature s'exclut par son drapeau.
      const n = usurpationCount(owner, source);
      if (n === 0) break;
      applyRenforcementSelf(u, x * n, y * n);
      break;
    }
    case "debuff":
      // Réduction PERMANENTE, symétrique du buff : on cuit la baisse dans
      // `u.card` (comme malédiction pour l'ATK). Sans ça, recalculateAuras et
      // persistentStats — qui recomposent ATK/PV depuis `card` + bonus trackés —
      // effacent la baisse au prochain recalc, et l'affichage hors-plateau
      // (main/cimetière) ne la reflète pas (bug Ombre Insaisissable : son
      // debuff de PV au retour en main était perdu, seul le buff d'ATK tenait).
      // PV SANS plancher : une baisse qui amène la PV permanente à ≤0 doit
      // TUER la créature (sur le plateau via cleanDeadCreatures du site
      // déclencheur ; au retour en main via triggerReturnToHand). Seule l'ATK
      // garde un plancher à 0 (ATK négative absurde).
      u.card = {
        ...u.card,
        attack: Math.max(0, (u.card.attack ?? 0) - x),
        health: y > 0 ? (u.card.health ?? 1) - y : (u.card.health ?? 1),
      };
      u.currentAttack = Math.max(0, u.currentAttack - x);
      if (y > 0) { u.currentHealth -= y; u.maxHealth = u.maxHealth - y; }
      u.lastBuffMode = composedStrikeMode; // couleur de l'effet → teinte du popup
      break;
    case "destroy":
      // HORS PLATEAU (deck, main) : mettre les PV à zéro ne retire rien — seul
      // le balayage du plateau envoie les 0 PV au cimetière, et une carte du
      // deck y serait restée « morte » sans jamais en sortir (Jugement du
      // Soleil Éternel : « détruit 3 unités ennemies au hasard dans le deck »).
      // La carte quitte donc sa zone pour le cimetière de son propriétaire.
      if (!destroyOutsideBoard(u, owner, opponent)) u.currentHealth = 0;
      break;
    // X = nombre de tours (Entrave X), lu RÉSOLU (Chant, Lune/Soleil…) ;
    // magnitude absente ⇒ 1, la durée des cartes d'avant X.
    case "paralyze": paralyser(u, composed.magnitude?.x == null ? 1 : x); break;
    case "domination": prendreLeControle(u, owner, opponent); break;
    case "silence": appliquerSilence(u); break;
    // TRANSFORMATION : l'unité devient une des cartes désignées — tirée au sort
    // (rng semé, donc identique chez les deux joueurs) quand il y en a
    // plusieurs, un tirage par unité. `transformer` garde l'identité et l'état
    // de tour, pose `formeOrigine` : la forme d'origine revient dès que l'unité
    // quitte le plateau (restaurerFormesDOrigine). Seule une unité EN JEU se
    // transforme ; son camp est déduit du plateau qui la porte.
    case "transformation": {
      const ids = tuteurCardIds(composed);
      if (ids.length === 0) break;
      const proprio = owner.board.includes(u) ? owner : opponent.board.includes(u) ? opponent : null;
      if (!proprio) break;
      const id = ids.length === 1 ? ids[0] : ids[Math.floor(rng() * ids.length)];
      transformer(u, proprio, proprio === owner ? opponent : owner, id);
      break;
    }
    // ÉTAT empoisonné (1 PV perdu à chaque fin de tour), pas le mot-clé Poison :
    // la cible subit le poison, elle ne devient pas empoisonneuse. Même effet
    // que le mot-clé de sort `poison` (cf. resolveSpellKeywords).
    case "poison": u.isPoisoned = true; break;
    // MALÉDICTION composée : l'unité est exilée au début du prochain tour du
    // contrôleur de l'effet. Portée par le joueur, pas par la source : un
    // emblème n'en a pas, et une créature source qui meurt entre-temps ne
    // lève donc pas la malédiction.
    // NEUTRALISATION composée : X tours (absent ⇒ 1), sans jamais raccourcir une
    // neutralisation plus longue déjà en cours. L'effet lui-même — paralysie,
    // capacités muettes — est posé par le recalcul d'auras de fin d'action.
    case "neutralise": {
      // Portée par une CRÉATURE en jeu : la neutralisation tient tant qu'elle y
      // reste, comme la capacité — pas de durée, X est ignoré.
      const porteuse = source && source !== u && source.card.card_type === "creature"
        && currentBoardPlayers.some(p => p.board.includes(source)) ? source : null;
      if (porteuse) {
        const ids = porteuse.neutralisationComposeIds ?? [];
        if (!ids.includes(u.instanceId)) porteuse.neutralisationComposeIds = [...ids, u.instanceId];
        break;
      }
      // Sans porteuse (action, emblème, râle…) : X tours, X absent ou nul ⇒ 1.
      const tours = Math.max(1, Math.floor(composed.magnitude?.x == null ? 1 : x));
      u.neutralisationTurnsLeft = Math.max(u.neutralisationTurnsLeft ?? 0, tours);
      break;
    }
    case "malediction": {
      const deja = owner.maledictions ?? [];
      if (!deja.includes(u.instanceId)) owner.maledictions = [...deja, u.instanceId];
      break;
    }
    // « Se renvoie en main » (entity "self") passe par l'auto-renvoi : le chemin
    // Remontée exclut la source et ne ferait RIEN, en silence. Le cas était déjà
    // routé à part pour la mort (wantsSelfReturnOnDeath) mais pour elle seule —
    // à l'attaque, à l'entrée ou en fin de tour, la capacité était inerte.
    case "bounce":
      if (source && u.instanceId === source.instanceId) resolveSelfBounce(u, owner, opponent);
      else resolveRemontee(u.instanceId, source?.instanceId ?? null, owner, opponent, fromSpell, designationCiblee(composed));
      break;
    case "grant_keyword":
      // EFFET COMPOSÉ conféré : la capacité entière (déclencheur, contenu,
      // cibles) rejoint celles de la receveuse.
      if (composed.grantAbilityId === GRANT_COMPOSED_ID) {
        if (composed.grantCapability?.composed) confererEffetCompose(u, composed.grantCapability);
        break;
      }
      if (composed.grantAbilityId) {
        // `grantTrigger` dit QUAND la capacité conférée se déclenchera chez sa
        // nouvelle porteuse. C'est lui qui rend conférable autre chose qu'une
        // passive : sans lui, une capacité curée gardait son mode par défaut
        // (entrée en jeu), déjà passé pour une créature en jeu.
        applyGrantedKeyword(
          u, composed.grantAbilityId,
          { ...grantParamsFor(composed.grantAbilityId, x, y, composed.grantPosition), delay: composed.grantDelay }, true,
          composed.grantTrigger,
        );
        // Convocation conférée : son token voyage avec le don. La Convocation
        // lit `convocation_token_id` sur sa porteuse — vide chez une créature
        // qui n'en a pas à elle, d'où une capacité conférée qui ne créait rien.
        // Une porteuse qui a DÉJÀ son token le garde (champ unique par carte).
        if (composed.tokenId != null
          && TOKEN_GRANT_IDS.has(idMoteurDuDon(composed.grantAbilityId))
          && u.card.convocation_token_id == null) {
          u.card = { ...u.card, convocation_token_id: composed.tokenId };
        }
      }
      break;
    default: break;
  }
}

/** CAPACITÉ CONFÉRÉE À L'ENTRÉE EN JEU : la créature porteuse ne se la confère
 *  jamais à elle-même. Sans autre cible valide, l'effet ne fait rien — la pose
 *  n'est pas bloquée pour autant (l'interface laisse jouer sans cible). Le cas
 *  courant : seule sur le plateau, le repli « au choix sans désignation » la
 *  prenait, elle, comme première unité du pool. */
function exclutPorteuse(
  composed: import("./types").ComposedEffect,
  trigger: import("./types").CapabilityTrigger | undefined,
  source: CardInstance | null,
): CardInstance | null {
  // RENVOI EN MAIN : une créature ne se renvoie jamais elle-même par « renvoie
  // une / toutes les unités » — même règle que la capacité Remontée, qui écarte
  // sa source (canBeRemonteed). Pour qu'elle reparte, l'auteur vise « elle-même »
  // (`entity: "self"`). Sans cela, « à l'attaque : renvoie tous les alliés »
  // rappelait aussi l'attaquante.
  if (composed.content === "bounce" && composed.target?.entity !== "self") {
    return source && source.card.card_type !== "spell" ? source : null;
  }
  if (composed.content !== "grant_keyword" || trigger !== "on_play") return null;
  return source && source.card.card_type !== "spell" ? source : null;
}

/** Cible composée résolue : une unité, ou un héros. */
type ComposedTargetRef =
  | { kind: "unit"; unit: CardInstance }
  | { kind: "hero"; hero: import("./types").HeroState };

/** Construit le pool brut de cibles d'un TargetSpec (unités et/ou héros selon
 *  `entity`/`side`/`membership`/`location`), SANS appliquer nombre/désignation. */
function buildComposedPool(
  spec: import("./types").TargetSpec,
  owner: PlayerState,
  opponent: PlayerState,
): ComposedTargetRef[] {
  const pool: ComposedTargetRef[] = [];
  const wantsHero = spec.entity === "hero" || spec.entity === "both";
  const wantsUnit = visesUnites(spec.entity) || visesObjets(spec.entity);
  if (wantsHero) {
    if (spec.side === "ally") pool.push({ kind: "hero", hero: owner.hero });
    else if (spec.side === "enemy") pool.push({ kind: "hero", hero: opponent.hero });
    else pool.push({ kind: "hero", hero: owner.hero }, { kind: "hero", hero: opponent.hero });
  }
  if (wantsUnit) for (const u of composedTargetPool(spec, owner, opponent)) pool.push({ kind: "unit", unit: u });
  return pool;
}

/** Construit la liste des cibles sélectionnables d'un TargetSpec (unités et/ou
 *  héros selon `entity`), puis applique nombre/désignation. */
function selectComposedTargets(
  spec: import("./types").TargetSpec,
  owner: PlayerState,
  opponent: PlayerState,
  chosenTargetIds?: string[],
  harmful?: boolean,
  // Unité retirée du pool AVANT la sélection (cf. exclutPorteuse) : retirée
  // après, un tirage au hasard tombé sur elle ne ferait plus rien du tout.
  exclue?: CardInstance | null,
  // Domination portée par un SORT : Transcendance l'arrête même au hasard ou en
  // « toutes », et le tirage doit se faire parmi les cibles volables.
  sansTranscendance = false,
): ComposedTargetRef[] {
  const pool = buildComposedPool(spec, owner, opponent)
    .filter((ref) => !exclue || ref.kind !== "unit" || ref.unit !== exclue)
    .filter((ref) => !sansTranscendance || ref.kind !== "unit" || !hasKw(ref.unit, "transcendance"));

  if (spec.count === "all") return pool;
  const n = typeof spec.count === "number" ? Math.max(0, spec.count) : 1;
  if (spec.designation === "choice" && chosenTargetIds?.length) {
    return chosenTargetIds
      .map((id): ComposedTargetRef | undefined =>
        // Un héros n'est une cible valable que s'il est dans le POOL (entité et
        // camp de la spec) : rendu d'office, une action forgée dirigeait sur
        // lui « 3 dégâts à une unité ».
        id === "enemy_hero" ? pool.find((t) => t.kind === "hero" && t.hero === opponent.hero)
          : id === "friendly_hero" ? pool.find((t) => t.kind === "hero" && t.hero === owner.hero)
            : pool.find((t) => t.kind === "unit" && t.unit.instanceId === id))
      .filter((t): t is ComposedTargetRef => !!t)
      .slice(0, n);
  }
  if (spec.designation === "random") return shuffleArray(pool).slice(0, n);
  // Repli déterministe pour un « au choix » SANS cible désignée : survient au
  // tour adverse (pas d'UI, cf. frameNeedsChoice) ou pour une frame « choix »
  // suspendue qui a fuité au-delà du tour de son propriétaire. Un effet
  // OFFENSIF ne doit alors JAMAIS frapper son propre camp faute de désignation
  // — sinon le lanceur se retourne contre lui-même (bug : Jeune Archère se
  // suicidant quand l'adversaire jouait une carte). On restreint aux cibles
  // ENNEMIES ; aucune → l'effet fizzle proprement (slice sur liste vide).
  // Exception : « son propre héros » écrit tel quel par l'auteur n'a qu'un
  // candidat et n'attend aucune désignation (cf. attendUnChoix).
  if (spec.designation === "choice" && harmful && !(spec.entity === "hero" && spec.side === "ally")) {
    return pool
      .filter((ref) =>
        (ref.kind === "hero" && ref.hero === opponent.hero) ||
        (ref.kind === "unit" && opponent.board.includes(ref.unit)))
      .slice(0, n);
  }
  return pool.slice(0, n);
}

// Liste TOUTES les cibles éligibles (instanceIds + sentinelles de héros) d'un
// TargetSpec, sans appliquer count/designation — pour alimenter un sélecteur.
function composedTargetIds(
  spec: import("./types").TargetSpec,
  owner: PlayerState,
  opponent: PlayerState,
): string[] {
  const ids: string[] = [];
  const wantsHero = spec.entity === "hero" || spec.entity === "both";
  const wantsUnit = visesUnites(spec.entity) || visesObjets(spec.entity);
  if (wantsHero) {
    if (spec.side === "ally") ids.push("friendly_hero");
    else if (spec.side === "enemy") ids.push("enemy_hero");
    else ids.push("friendly_hero", "enemy_hero");
  }
  if (wantsUnit) for (const u of composedTargetPool(spec, owner, opponent)) ids.push(u.instanceId);
  return ids;
}

// Cibles éligibles pour un déclencheur « fin de tour » interactif en attente
// (capUid). Exporté pour que le store construise le sélecteur.
export function endOfTurnTriggerTargets(state: GameState, trigger: import("./types").PendingTrigger): string[] {
  const controller = state.players.find(p => p.id === trigger.controllerId);
  const other = state.players.find(p => p.id !== trigger.controllerId);
  if (!controller || !other) return [];
  // FRAME SUSPENDUE : la spec voyage dans la frame (snapshot de l'effet), la
  // source a pu quitter le plateau entre-temps.
  if (trigger.frameId) {
    const frame = frameEnAttente(state, trigger.frameId);
    const spec = frame?.composed ? cibleComposee(frame.composed) : undefined;
    return spec ? composedChoiceTargetIds(spec, controller, other, frame!.trigger === "spell_resolution") : [];
  }
  // EMBLÈME : pas de source en jeu, la spec vient de l'emblème lui-même.
  if (trigger.emblemIndex != null) {
    const emb = (controller.emblems ?? [])[trigger.emblemIndex]?.composed;
    const spec = emb ? cibleComposee(emb) : undefined;
    return spec ? composedTargetIds(spec, controller, other) : [];
  }
  // SORT RETARDÉ : les cibles de son premier créneau, vues du lanceur.
  if (trigger.delayedSpell) {
    const slot = trigger.delayedSpell.slots[0];
    if (!slot) return [];
    const vue = { ...state, players: [controller, other], currentPlayerIndex: 0 } as GameState;
    return getSpellSlotTargets(vue, trigger.delayedSpell.card, slot);
  }
  const source = controller.board.find(c => c.instanceId === trigger.sourceInstanceId);
  if (!source) return [];
  const cap = getCapabilities(source.card).find(c => c.uid === trigger.capUid && c.composed);
  const spec = cap?.composed ? cibleComposee(cap.composed) : undefined;
  if (!spec) return [];
  const ids = composedTargetIds(spec, controller, other);
  return exclutPorteuse(cap!.composed!, cap!.trigger, source) ? ids.filter(id => id !== source.instanceId) : ids;
}

/** Vivier d'une Exhumation composée : le ou les cimetières du `side`, avec tous
 *  les filtres de la cible, et X comme plafond de coût (0 ou vide = tout coût).
 *  Source unique du sélecteur et de la résolution, qui ne peuvent plus diverger. */
function vivierExhumation(
  composed: import("./types").ComposedEffect,
  owner: PlayerState,
  opponent: PlayerState,
  x: number,
): CardInstance[] {
  const spec = composed.target ?? { entity: "unit" as const, count: 1 as const, side: "ally" as const, location: "graveyard" as const, designation: "choice" as const };
  return composedTargetPool({ ...spec, location: "graveyard" }, owner, opponent)
    .filter((c) => (c.card.card_type === "creature" && visesUnites(spec.entity))
      || (c.card.card_type === "item" && visesObjets(spec.entity)))
    .filter((c) => respecteCoutMax(c.card, x));
}

/** Une carte morte sous le contrôle d'un autre retourne au cimetière de son
 *  propriétaire : créature volée, ou ressuscitée d'un cimetière adverse.
 *
 *  Balayé en fin d'action plutôt que dans `cleanDeadCreatures` : ses 38 sites ne
 *  voient qu'un joueur, et les râles d'agonie cherchent la dépouille dans le
 *  cimetière de son contrôleur pendant la résolution. */
function rendreAuxCimetieresDOrigine(state: GameState): void {
  for (const p of state.players) {
    const aRendre = p.graveyard.filter((c) => c.trueOwnerId && c.trueOwnerId !== p.id);
    for (const c of aRendre) {
      const origine = state.players.find((j) => j.id === c.trueOwnerId);
      c.trueOwnerId = null;
      if (!origine) continue;
      p.graveyard = p.graveyard.filter((g) => g !== c);
      origine.graveyard.push(c);
    }
  }
}

/** Propriétaire à mémoriser quand `voleur` prend le contrôle d'une unité de
 *  `vole` : celui déjà connu, ou personne si `voleur` reprend sa propre carte. */
function proprietaireApresVol(u: CardInstance, voleur: PlayerState, vole: PlayerState): string | null {
  if (u.trueOwnerId === voleur.id) return null;
  return u.trueOwnerId ?? vole.id;
}

/** Joueur(s) frappé(s) par une défausse composée, dans l'ordre de résolution.
 *  Le joueur ACTIF se lit sur l'état en cours de mutation — c'est celui dont
 *  c'est le tour à l'instant où l'effet se résout, pas à celui où la carte a
 *  été jouée. Hors action (état absent), on retombe sur le porteur : un effet
 *  ne se résout hors de son tour que par un déclencheur, qui passe par
 *  applyAction. */
function victimesDeDefausse(
  victime: import("./types").DiscardVictim | undefined,
  owner: PlayerState,
  opponent: PlayerState,
): PlayerState[] {
  if (victime === "self") return [owner];
  if (victime !== "active" && victime !== "both") return [opponent];
  const idActif = currentActionState?.players[currentActionState.currentPlayerIndex]?.id;
  const actif = idActif === opponent.id ? opponent : owner;
  return victime === "active" ? [actif] : [actif, actif === owner ? opponent : owner];
}

function resolveComposedEffect(
  composed: import("./types").ComposedEffect,
  source: CardInstance | null,
  owner: PlayerState,
  opponent: PlayerState,
  chosenTargetIds?: string[],
  // true ⇒ effet issu d'un sort (trigger spell_resolution) → respecte
  // Transcendance. Défaut false : une capacité de créature l'ignore.
  fromSpell = false,
  // Contexte d'exécution — utile aux contenus qui doivent SUSPENDRE pour
  // interroger le joueur (Sélection : modale « 1 parmi 3 »). Absent ⇒ contexte
  // non interactif, l'effet se résout au hasard (RNG semé, déterministe).
  opts?: {
    trigger?: import("./types").CapabilityTrigger;
    capUid?: string;
    noSuspend?: boolean;
    /** Carte porteuse de l'effet. Les contenus qui piochent dans la COLLECTION
     *  (invocation, sélections) en ont besoin pour l'alignement du pool — or un
     *  SORT est joué avec `source: null` (il n'a pas d'unité sur le plateau),
     *  d'où ce canal séparé. */
    sourceCard?: Card;
    /** EMBLÈME : son rang dans `player.emblems`. Troisième provenance SANS
     *  instance source, après le sort et le pouvoir de héros — et elle butait
     *  sur la même garde. Sert à deux choses : autoriser la modale malgré
     *  l'absence de source, et donner au déclencheur une identité stable, seule
     *  dont on dispose quand la carte d'origine est au cimetière depuis
     *  longtemps. */
    emblemIndex?: number;
    /** BLESSURE : ce qui a blessé la source — lu par la cible `damage_source`. */
    woundOrigin?: { instanceId?: string; heroOwnerId?: string };
  },
): void {
  // Synergie : l'effet composé compte pour la capacité dont il porte le nom.
  noterDeclenchement(idEquivalentCompose(composed), cleSourceCourante(source));
  // Blessure : un EMBLÈME est une source de dégâts à part entière (une par
  // emblème). Posé ici plutôt qu'à chaque site appelant — il y en a trois (fin
  // de tour, choix différé, événement) et un oubli serait muet. La garde sur la
  // clé évite de se rappeler soi-même sans fin.
  if (opts?.emblemIndex != null) {
    const key = `e:${owner.id}:${opts.emblemIndex}`;
    if (damageOriginCtx?.key !== key) {
      return withDamageOrigin({ key, heroOwnerId: owner.id }, () =>
        resolveComposedEffect(composed, source, owner, opponent, chosenTargetIds, fromSpell, opts));
    }
  }
  // Avant l'effet : il doit voir la source déjà révélée (il peut la cibler).
  revelerOmbreAuDeclenchement(source, opts?.trigger);
  // Chant : le bonus ne vaut QUE pour les effets du sort lui-même. La garde sur
  // le déclencheur est load-bearing — `settleSpellDeaths` tourne à l'intérieur
  // du `withChant`, si bien qu'un râle d'agonie déclenché par les dégâts du
  // sort résout ses propres effets composés drapeau posé. Sans ce test, la
  // capacité d'une créature tuée par le sort serait boostée elle aussi.
  const chantX = opts?.trigger === "spell_resolution" ? chantBonus + tempoBonus : 0;
  // Le nombre d'OCCURRENCES (« 2 fois : ») est une valeur de la carte comme
  // une autre : Chant / Lune / Soleil le majorent aussi. Absent ⇒ reste absent
  // (une passe), même règle que `boosted`.
  if (chantX > 0 && composed.occurrences != null) {
    composed = { ...composed, occurrences: composed.occurrences + chantX };
  }
  // Filet pour les chemins qui ne passent pas par la pile — emblèmes,
  // activations directes. Sans effet sur ce qui en vient : les drapeaux y ont
  // déjà été retirés (cf. figerAmplitudeAleatoire, idempotent).
  //
  // Le Chant s'ajoute APRÈS le tirage, et non au plafond : il renforce le
  // résultat obtenu, comme il renforce une valeur fixe.
  const mag = figerAmplitudeAleatoire(composed).magnitude;
  const x = (mag?.x ?? 0) + (mag?.x != null ? chantX : 0);
  const y = (mag?.y ?? 0) + (mag?.y != null ? chantX : 0);

  // Effets sur le contrôleur (sans ciblage d'entité)
  switch (composed.content) {
    case "draw_cards": {
      // PIOCHE FILTRÉE (type, race, alliance, faction, mot-clé — cf.
      // matchesPoolFilter) : les X PREMIÈRES cartes du deck qui correspondent,
      // dans l'ordre du deck ; les autres restent en place. Chacune est
      // remontée au sommet puis piochée par `drawCard`, pour en garder toute la
      // sémantique : déclencheur « à la pioche », main pleine (carte brûlée),
      // Cycle éternel. Plus de carte qui corresponde : on s'arrête, sans fatigue
      // — ce n'est pas le deck qui est vide.
      const p = composed.pool;
      if (p && (p.cardType || p.race || p.alliance || p.faction || p.keywordId)) {
        for (let i = 0; i < x; i++) {
          const idx = owner.deck.findIndex(c => matchesPoolFilter(c.card, p));
          if (idx < 0) break;
          owner.deck.unshift(owner.deck.splice(idx, 1)[0]);
          drawCard(owner);
        }
        return;
      }
      for (let i = 0; i < x; i++) drawCard(owner);
      return;
    }
    case "gain_mana": owner.mana += x; return;
    // Épargne : alimente le compteur du contrôleur. Aucune cible, donc aucun
    // besoin de `source` — un sort comme une créature y accèdent pareillement.
    // DÉCHAINEMENT X/Y composé : X sorts aléatoires de coût Y, cibles au hasard.
    // Aucune cible propre — c'est un effet du CONTRÔLEUR, comme la pioche.
    //
    // `currentActionState` plutôt qu'un état reconstitué : les sorts déchainés
    // se lancent pour de bon (castSpellWithRandomTargets), ils ont besoin de
    // l'état VIVANT, pas d'une façade. Hors action (appel direct d'un handler
    // en test), il n'y a rien à déchainer.
    case "dechainement": {
      const live = currentActionState;
      const carte = source?.card ?? opts?.sourceCard;
      if (!live || !carte) return;
      resolveDechainement(live, owner, opponent, carte, x, y, composed.magnitude?.randomY === true);
      return;
    }
    // PROFANATION composée : même règle que le mot-clé. C'est la SOURCE qui
    // grossit, donc il faut une UNITÉ : portée par une action, l'effet ne fait
    // rien et n'exile rien. En jeu, elle gagne comme le mot-clé. Au cimetière
    // ou en main (« fin de tour au cimetière », râle d'agonie…), elle ne
    // s'exile jamais elle-même et son gain est cuit dans la carte, pour la
    // suivre à son retour.
    case "profanation": {
      if (!source) return;
      if (owner.board.includes(source)) { if (source.currentHealth > 0) profaner(source, owner, x); return; }
      if (owner.graveyard.includes(source) || owner.hand.includes(source)) profanerHorsPlateau(source, owner, x);
      return;
    }
    // ENTRAINEMENT composé : même corps que la capacité. L'alliance est celle de
    // la carte porteuse — l'unité source, sinon la carte de l'action ou celle
    // qui a posé l'emblème (`sourceCard`). Sans carte (pouvoir de héros), il
    // n'y a pas d'alliance à lire et l'effet ne fait rien. La source est
    // exclue, comme pour la capacité (elle peut être en main : « fin de tour
    // en main », retour).
    case "entrainement": {
      applyEntrainement(owner, (source?.card ?? opts?.sourceCard)?.alliance, x, source?.instanceId);
      return;
    }
    case "epargne": addEpargne(owner, x); return;
    case "foi": addFoi(owner, x); return;
    case "conquete": addConquete(owner, x); return;
    case "exploration": addExploration(owner, x); return;
    // Contres / exclusions armés chez le contrôleur, cumulatifs — même logement
    // que la forme action (cf. `case "contresort"` de resolveSpellKeywords).
    case "contresort": owner.contresort = (owner.contresort ?? 0) + Math.max(1, x); return;
    case "exclusion": owner.exclusion = (owner.exclusion ?? 0) + Math.max(1, x); return;
    // DIVINATION composée : 3 cartes du dessus, une gardée dessus, les autres
    // dessous. Le contrôleur CHOISIT dans les mêmes contextes qu'une Sélection
    // composée (unité source, action, emblème — hors rejeu `noSuspend`) : la
    // fenêtre est posée dans le puits et s'ouvre à la fin de l'action, ou met
    // la file de début / fin de tour en pause. Ailleurs, tirage au sort.
    //
    // C'est ce qui rend Divination utilisable en EMBLÈME : le mot-clé du
    // registre, lui, ne sait se déclencher qu'à l'entrée en jeu ou au hasard.
    case "divination": {
      const interactive = (!!source || opts?.trigger === "spell_resolution" || opts?.emblemIndex != null)
        && !opts?.noSuspend;
      for (let i = 0; i < nombreDOccurrences(composed); i++) {
        if (owner.deck.length === 0) return;
        if (!interactive) { resolveDivination(owner, undefined); continue; }
        // Pas de `capUid` sur ce trigger (cf. Sélection plus bas) : la branche
        // capUid d'applyOnePendingTrigger rappellerait cet effet en boucle.
        const idBase = opts?.emblemIndex != null
          ? `emblem_${opts.emblemIndex}#divination`
          : `${source?.instanceId ?? `spell_${opts?.sourceCard?.id ?? "x"}`}#${opts?.capUid ?? "divination"}#deck`;
        pendingTriggerSink.push({
          id: i === 0 ? idBase : `${idBase}#occ${i}`,
          controllerId: owner.id,
          sourceInstanceId: source?.instanceId ?? null,
          deckPick: "divination",
          x: 3,
        });
      }
      return;
    }
    // APPEL SUPRÊME composé : la carte la plus chère du deck qui satisfait le
    // filtre de pool et le plafond X (0 = sans plafond) rejoint la main.
    case "appel_supreme": {
      // Le vivier se recalcule à CHAQUE passe : la carte partie en main a quitté
      // le deck, donc N occurrences ramènent les N plus chères, et non N fois
      // la même.
      for (let i = 0; i < nombreDOccurrences(composed); i++) {
        if (owner.hand.length >= MAX_HAND_SIZE) break;
        const cands = owner.deck.filter(c =>
          matchesPoolFilter(c.card, composed.pool) && (x <= 0 || c.card.mana_cost <= x));
        if (cands.length === 0) break;
        appelSupreme(owner, cands);
      }
      return;
    }
    // TUTEUR : la carte désignée rejoint la main du contrôleur.
    case "tuteur": {
      // Cartes NOMMÉES : l'occurrence rejoue la LISTE entière ([A, B] ×3 =
      // A B A B A B). resolveTuteur s'arrête déjà à la main pleine.
      const ids = tuteurCardIds(composed);
      const n = nombreDOccurrences(composed);
      const repete = n > 1 ? Array.from({ length: n }, () => ids).flat() : ids;
      resolveTuteur(owner, repete, currentCardPools.allianceCardPool, currentCardPools.allSpellsPool,
        source?.card.name ?? opts?.sourceCard?.name ?? "?");
      return;
    }
    // APPEL — met en jeu gratuitement la 1re unité du DECK de coût ≤ X qui
    // satisfait le filtre de pool.
    //
    // Généralise le mot-clé « Appel de la faction », dont le résolveur curé ne sait
    // viser que la faction de sa propre carte (`ctx.card.faction`) : ici la cible se
    // DÉCLARE, ce qui autorise enfin « appelle une unité Elfe » sur une carte
    // qui n'est pas elfe.
    //
    // Mêmes garde-fous que le chemin curé : rien si le plateau est plein, et la
    // Traque de l'appelée est respectée — sans quoi une unité mise en jeu
    // gratuitement attaquerait le tour même, ce qu'aucun appel ne permet.
    case "appel": {
      // Filtre « Objets » : c'est le 1er OBJET du deck qui est posé, dans une
      // place du plateau, non équipé. Sans filtre de type, l'Appel reste ce
      // qu'il a toujours été : une UNITÉ. Aucun autre type n'a de sens ici — un
      // sort ne se « met pas en jeu ».
      const appelleUnObjet = composed.pool?.cardType === "item";
      // N occurrences = les N PREMIÈRES cartes du deck qui satisfont le filtre :
      // chaque passe repart du deck amputé de la précédente.
      for (let i = 0; i < nombreDOccurrences(composed); i++) {
        if (appelleUnObjet ? !placeLibreObjet(owner) : !placeLibreUnite(owner)) break;
        const idx = owner.deck.findIndex(c =>
          c.card.card_type === (appelleUnObjet ? "item" : "creature")
          && respecteCoutMax(c.card, x)
          && matchesPoolFilter(c.card, composed.pool));
        if (idx < 0) break;
        const [appelee] = owner.deck.splice(idx, 1);
        const inst = createCardInstance(appelee.card);
        if (appelleUnObjet) {
          // Comme l'unité appelée, l'objet arrive SANS ses effets « à l'arrivée
          // en jeu » : l'Appel met en jeu, il ne joue pas la carte.
          owner.items = [...objetsDe(owner), inst];
          continue;
        }
        inst.hasSummoningSickness = !hasKw(inst, "charge");
        owner.board.push(inst);
      }
      return;
    }
    // Incinération. Deux écritures possibles, et la désignation prime :
    //   • cible AU CHOIX dans un cimetière (« recyclez 4 cartes au choix ») →
    //     ce sont EXACTEMENT les cartes cliquées qui repartent sous le deck ;
    //   • cible qui nomme seulement un camp → tirage au hasard dans ce
    //     cimetière, comme le mot-clé.
    // Le camp se lit sur la cible réellement désignée : `target.side` ne suffit
    // pas, car à `side: "any"` c'est le joueur qui tranche.
    case "enterrement": {
      // Camp visé : le bord de la cible s'il est tranché, sinon le héros (ou
      // l'unité) désigné, et à défaut l'adversaire — comme le mot-clé.
      const spec = composed.target;
      const chosen = chosenTargetIds ?? [];
      const victim = spec?.side === "ally" ? owner
        : spec?.side === "enemy" ? opponent
        : incinerationVictim(chosen[0], owner, opponent);
      const filtre = composed.pool;
      const filtre_actif = !!filtre && Object.values(filtre).some((v) => v != null && v !== "");
      if (!filtre_actif) { resolveEnterrement(victim, x); return; }
      // FILTRÉ : les X premières cartes du deck qui satisfont le filtre, dans
      // l'ordre du deck. Pas de fatigue quand il en manque : c'est une
      // recherche, pas une meule (la fatigue reste la règle du deck trop court).
      const enterrees: CardInstance[] = [];
      for (let i = 0; i < x; i++) {
        const idx = victim.deck.findIndex(c => matchesPoolFilter(c.card, filtre));
        if (idx < 0) break;
        const [carte] = victim.deck.splice(idx, 1);
        carte.cycleEternelAutoPlay = false;
        carte.infestationAutoSummon = false;
        victim.graveyard.push(carte);
        enterrees.push(carte);
      }
      if (enterrees.length > 0) enterrementSink.push({ ownerId: victim.id, cards: enterrees.map(c => c.card) });
      return;
    }
    case "incineration": {
      const spec = composed.target;
      const chosen = chosenTargetIds ?? [];
      const victim =
        spec?.side === "ally" ? owner
        : spec?.side === "enemy" ? opponent
        : graveyardOwnerOf(chosen[0], owner, opponent)
          ?? incinerationVictim(chosen[0], owner, opponent);
      if (spec?.location === "graveyard" && chosen.length > 0) {
        resolveIncinerationChosen(victim, chosen, x);
      } else if (spec?.location === "graveyard" && (spec.count === "all" || spec.designation !== "choice")) {
        // Cible qui DÉCRIT les cartes (nombre, nature, appartenance, coût) :
        // le tirage se fait dans ce pool, et non dans tout le cimetière.
        // « Toutes » vide le pool entier, X n'est alors plus un plafond — sans
        // cela, « toutes les cartes de votre cimetière » n'en recyclait qu'une.
        // « Toutes » n'a rien à désigner : « au choix » n'y bloque plus rien.
        // Bord indifférent ⇒ les DEUX cimetières, chaque carte repartant sous
        // le deck de son propriétaire (et non plus le seul cimetière adverse).
        const pool = composedTargetPool(spec, owner, opponent);
        const n = spec.count === "all" ? pool.length : x;
        const ids = shuffleArray(pool).slice(0, n).map(c => c.instanceId);
        for (const p of [owner, opponent]) {
          const siens = ids.filter(id => p.graveyard.some(c => c.instanceId === id));
          if (siens.length > 0) resolveIncinerationChosen(p, siens, siens.length);
        }
      } else {
        resolveIncineration(victim, x);
      }
      return;
    }
    case "discard":
      // Au hasard parmi les cartes de la main VISÉE qui passent le filtre,
      // réévaluées à chaque carte : les index glissent après chaque retrait.
      // La main visée est celle de l'adversaire sauf réglage contraire
      // (`discardVictim`) ; « les deux » ⇒ X cartes CHACUN.
      for (const victime of victimesDeDefausse(composed.discardVictim, owner, opponent)) {
        for (let i = 0; i < x; i++) {
          const eligibles = victime.hand.flatMap((c, idx) => matchesPoolFilter(c.card, composed.pool) ? [idx] : []);
          if (eligibles.length === 0) break;
          discardFromHand(victime, eligibles[Math.floor(rng() * eligibles.length)], [owner, opponent]);
        }
      }
      return;
    case "summon_token": {
      const count = x > 0 ? x : 1;
      for (let i = 0; i < count && placeLibreUnite(owner); i++) {
        const tmpl = findTokenTemplate(composed.tokenId);
        let base: Card = {
          id: -1, name: tmpl?.name ?? "Token", mana_cost: 0, card_type: "creature",
          attack: tmpl?.attack ?? 1, health: tmpl?.health ?? 1, effect_text: "",
          keywords: [], spell_keywords: null, spell_effects: null, image_url: null,
          alliance: source?.card.alliance,
        };
        base = applyTokenTemplate(base, tmpl);
        const tok = createCardInstance(base);
        tok.hasSummoningSickness = !hasKw(tok, "charge");
        owner.board.push(tok);
      }
      return;
    }
    case "rappel": {
      // Renvoie jusqu'à `count` cartes du cimetière du contrôleur dans sa main
      // (pool = composedTargetPool : nature, coût, appartenance). Cibles
      // CHOISIES via chosenTargetIds ; sinon (déclencheur non interactif) repli
      // DÉTERMINISTE = les plus récentes (fin du cimetière), jamais rng.
      const cnt = composed.target?.count;
      const desired = typeof cnt === "number" ? cnt : Infinity;
      const spec = composed.target ?? { entity: "unit" as const, count: 1 as const, side: "ally" as const, location: "graveyard" as const, designation: "choice" as const };
      const recall = (inst: CardInstance | undefined): boolean => {
        if (!inst || owner.hand.length >= MAX_HAND_SIZE) return false;
        if (!owner.graveyard.includes(inst)) return false;
        owner.graveyard = owner.graveyard.filter((c) => c !== inst);
        // Conserve les bonus accumulés (nouvelle identité d'instance), comme le
        // mot-clé. `triggerReturnToHand` ne s'occupe que des créatures.
        returnInstanceToPlay(inst);
        inst.instanceId = generateInstanceId();
        owner.hand.push(inst);
        triggerReturnToHand(inst, owner, opponent);
        return true;
      };
      let done = 0;
      const chosen = chosenTargetIds ?? [];
      if (chosen.length > 0) {
        for (const id of chosen) {
          if (done >= desired) break;
          if (recall(owner.graveyard.find((c) => c.instanceId === id))) done++;
        }
      } else {
        // Une carte n'est rappelée qu'UNE fois par résolution : une créature
        // revenue en main à 0 PV permanent repart au cimetière
        // (triggerReturnToHand) et, sans ce garde, « toutes » la rappelait sans fin.
        const dejaRappelees = new Set<CardInstance>();
        while (done < desired) {
          const eligible = composedTargetPool({ ...spec, side: "ally", location: "graveyard" }, owner, opponent)
            .filter((c) => !dejaRappelees.has(c));
          if (eligible.length === 0) break;
          // « Au hasard » tire ; sinon repli déterministe sur la dernière arrivée.
          const inst = spec.designation === "random"
            ? eligible[Math.floor(rng() * eligible.length)]
            : eligible[eligible.length - 1];
          dejaRappelees.add(inst);
          if (!recall(inst)) break;
          done++;
        }
      }
      return;
    }
    case "exhumation": {
      // Ressuscite jusqu'à `count` créatures du cimetière du contrôleur (coût
      // ≤ x) sur le plateau. Réutilise returnInstanceToPlay (conserve les bonus
      // permanents), comme le mot-clé exhumation. count "all" (ou absent) → tout
      // le pool éligible. Cibles CHOISIES via chosenTargetIds (picker, dans
      // l'ordre) ; en leur absence (déclencheur non-interactif), repli
      // DÉTERMINISTE = plus hauts coûts éligibles (jamais rng, pour la
      // rejouabilité multijoueur).
      const vivier = vivierExhumation(composed, owner, opponent, x);
      const cnt = composed.target?.count;
      const desired = typeof cnt === "number" ? cnt : Infinity;
      const resurrect = (inst: CardInstance): boolean => {
        // Chaque carte regarde SON plafond : un objet exhumé n'a que faire
        // d'un plateau d'unités plein, et inversement.
        if (!placeLibrePour(owner, inst.card)) return false;
        // Sortie du cimetière adverse : elle reste à son propriétaire, et y
        // retournera à sa mort (cf. rendreAuxCimetieresDOrigine).
        const adverse = opponent.graveyard.includes(inst);
        const zone = adverse ? opponent : owner;
        zone.graveyard = zone.graveyard.filter((c) => c !== inst);
        returnInstanceToPlay(inst);
        inst.instanceId = generateInstanceId();
        if (adverse) inst.trueOwnerId = opponent.id;
        // OBJET : reposé sur la table, non équipé.
        if (inst.card.card_type === "item") {
          inst.equippedToInstanceId = null;
          owner.items = [...objetsDe(owner), inst];
          recalculateAuras(owner, opponent);
          return true;
        }
        // Traque (charge) → pas de mal d'invocation, même ressuscitée.
        inst.hasSummoningSickness = !inst.card.keywords.includes("charge");
        owner.board.push(inst);
        return true;
      };
      const choisies = (chosenTargetIds ?? [])
        .map((id) => vivier.find((c) => c.instanceId === id))
        .filter((c): c is CardInstance => !!c);
      // Interactif : exactement le lot désigné. Sinon « au hasard » tire, et tout
      // le reste suit le repli déterministe, plus hauts coûts d'abord.
      const lot = choisies.length > 0 ? choisies
        : composed.target?.designation === "random" ? shuffleArray(vivier)
          : [...vivier].sort((a, b) => b.card.mana_cost - a.card.mana_cost);
      let done = 0;
      for (const inst of lot) {
        if (done >= desired || !resurrect(inst)) break;
        done++;
      }
      return;
    }
    case "invocation": {
      // DEPUIS LA MAIN / LE DECK : ce sont de vraies cartes du contrôleur, donc
      // des CIBLES — au choix ou au hasard. Elles suivent le chemin commun plus
      // bas (sélection, puis `applyComposedToUnit`), qui sait déjà suspendre
      // pour un choix et valider les cartes désignées.
      if (invocationDeZone(composed)) break;
      // Cartes DÉSIGNÉES : invoquées telles quelles, dans l'ordre, sans tirage
      // ni filtre — plusieurs et doublons permis (Invocations multiples
      // désignées). Chaque carte regarde son propre plafond (unités ou
      // objets) dans resolveDesignatedSummon : celle qui ne tient pas est
      // sans effet, les suivantes sont tout de même tentées.
      const designees = designatedCardIds(composed);
      const occurrences = nombreDOccurrences(composed);
      if (designees.length > 0) {
        // L'occurrence rejoue la LISTE entière, comme Tuteur.
        const aInvoquer = occurrences > 1
          ? Array.from({ length: occurrences }, () => designees).flat()
          : designees;
        for (const id of aInvoquer) {
          resolveDesignatedSummon(owner, id, currentCardPools.allianceCardPool, currentCardPools.allSpellsPool,
            source?.card.name ?? opts?.sourceCard?.name ?? "?");
        }
        return;
      }
      // Créature aléatoire de la collection au coût EXACT x, mêmes règles
      // qu'Invocation X (alignement de la carte, format, collection), plus le
      // filtre de pool s'il est renseigné.
      const invocCard = source?.card ?? opts?.sourceCard;
      if (!invocCard) return;
      // OBJET (pool.cardType « item ») : un objet aléatoire posé sur la table.
      if (composed.pool?.cardType === "item") {
        for (let i = 0; i < occurrences; i++) {
          if (!placeLibreObjet(owner)) break;
          resolveInvocationObjet(owner, invocCard, x, composed.pool,
            composed.magnitude?.randomX === true, composed.magnitude?.minX);
        }
        return;
      }
      // Chaque passe tire sa propre créature (resolveInvocationSummon s'arrête
      // de lui-même sur un plateau plein).
      for (let i = 0; i < occurrences; i++) {
        if (!placeLibreUnite(owner)) break;
        resolveInvocationSummon(
          owner, invocCard, x,
          currentCardPools.allianceCardPool, currentFormatCode,
          composed.pool,
          // « X au hasard » ⇒ X est un plafond de coût (cf. figerAmplitudeAleatoire).
          composed.magnitude?.randomX === true,
          composed.magnitude?.minX,
        );
      }
      return;
    }
    // FAVEUR composée : une commune du vivier d'alignement rejoint la main, sans
    // fenêtre de choix. N occurrences ⇒ N cartes ; le sel de germe varie à
    // chaque passe, sinon les N tirages rendraient N fois la MÊME carte (le
    // pseudo-RNG est semé sur un état que la passe ne modifie pas assez —
    // la main grandit d'une carte, mais l'entropie n'en tient pas compte
    // avant le prochain appel).
    case "faveur": {
      const faveurCard = source?.card ?? opts?.sourceCard;
      const selFaveur = source?.instanceId ?? opts?.capUid;
      for (let i = 0; i < nombreDOccurrences(composed); i++) {
        if (owner.hand.length >= MAX_HAND_SIZE) break;
        resolveFaveur(owner, x, composed.magnitude?.randomX === true, faveurCard,
          composed.pool, i === 0 ? selFaveur : `${selFaveur ?? ""}#occ${i}`, composed.magnitude?.minX);
      }
      return;
    }
    // FORGE : N occurrences ⇒ N objets forgés, chacun tiré à part.
    case "forge": {
      const forgeCard = source?.card ?? opts?.sourceCard;
      for (let i = 0; i < nombreDOccurrences(composed); i++) {
        resolveForge(owner, composed.magnitude?.x == null ? undefined : x, composed.magnitude?.minX, forgeCard, composed.pool);
      }
      return;
    }
    case "selection":
    case "selection_magique":
    case "renfort_royal":
    case "tresor": {
      // Sélection composée : révèle 3 cartes de la collection, le joueur en
      // garde 1. Même moteur de pool que le mot-clé curé (l'aiguillage
      // selectionCardsForKeyword), plus le filtre `composed.pool`.
      // Même canal que l'invocation : un SORT arrive sans instance source.
      const selCard = source?.card ?? opts?.sourceCard;
      if (!selCard) return;
      const selState = {
        allianceCardPool: currentCardPools.allianceCardPool,
        allSpellsPool: currentCardPools.allSpellsPool,
        players: [owner, opponent],
        currentPlayerIndex: 0,
        // `turnNumber` EST load-bearing : c'est la seule part du germe de tirage
        // qui bouge d'une activation à l'autre. Absent, `state.turnNumber * 1000`
        // vaut NaN, et `NaN & 0xfffffff` vaut 0 — le pseudo-RNG rend alors 0 à
        // chaque appel et propose éternellement les 3 MÊMES cartes, sans la
        // moindre erreur pour le signaler.
        turnNumber: currentTurnNumber,
      } as unknown as GameState;
      // Germe du tirage. Sans source d'instance (SORT / pouvoir de héros), le
      // sel retombe sur l'uid de la capacité : deux Sélections portées par la
      // MÊME carte partagent sinon tout leur germe et proposent les trois mêmes
      // cartes (cf. saltDeSource, même symptôme que deux exemplaires d'une carte
      // résolus au même instant). L'uid est une donnée de carte, donc identique
      // sur les deux clients — aucun risque de désync.
      const seedSalt = source?.instanceId ?? opts?.capUid;
      // Contenu FIGÉ hors du switch : les trois Sélections partagent ce bloc, et
      // le résolveur de passe ci-dessous en a besoin sans repasser par
      // `composed.content`, dont TypeScript perd l'affinement une fois sorti du
      // `case`.
      const selContent = composed.content;
      // La modale ne peut s'ouvrir que sur le tour du contrôleur, hors flux
      // synchrone (attaque) et hors rejeu Déclenchement (noSuspend) — mêmes
      // règles que le chemin curé.
      //
      // Un SORT (et un pouvoir de héros composé) se résout avec `source: null` :
      // il n'a pas d'unité sur le plateau. Exiger une instance source excluait
      // donc TOUS les sorts du chemin interactif — la modale ne s'ouvrait jamais
      // et la carte tombait dans le repli aléatoire, atterrissant directement en
      // main. On autorise explicitement `spell_resolution`, le seul déclencheur
      // à arriver sans source ; le trigger n'a de toute façon besoin que du
      // contrôleur (cf. la branche `selectionType` d'applyOnePendingTrigger, qui
      // ne lit jamais sourceInstanceId).
      // Le PROPRIÉTAIRE choisit, quel que soit le tour et y compris à
      // l'attaque : le choix est posé à la fin de l'action (il n'influe pas
      // sur le combat — la carte va en main).
      const interactive = (!!source || opts?.trigger === "spell_resolution" || opts?.emblemIndex != null)
        && !opts?.noSuspend;

      /** Une passe : ouvre la fenêtre de choix, ou tire à sa place. */
      const resoudreUnePasse = (options: Card[], i: number): void => {
        if (interactive) {
          // ⚠️ PAS de `capUid` sur ce trigger : applyOnePendingTrigger teste
          // `if (trigger.capUid)` AVANT `else if (trigger.selectionType)`, et
          // rappellerait donc resolveComposedEffect → nouveau trigger → boucle.
          // L'unicité passe par `id` seul — d'où l'uid de la capacité dans la
          // clé côté sort : deux Sélections d'une même carte doivent produire
          // DEUX déclencheurs distincts, donc deux modales successives.
          const idBase = opts?.emblemIndex != null
            ? `emblem_${opts.emblemIndex}#${selContent}`
            : `${source?.instanceId ?? `spell_${selCard.id}`}#${opts?.capUid ?? selContent}`;
          pendingTriggerSink.push({
            // Suffixe d'occurrence : `resolvePendingTrigger` dépile PAR ID, deux
            // homonymes et la seconde fenêtre ne se refermerait jamais. La passe
            // 0 garde l'id d'avant — aucune carte existante ne bouge.
            id: i === 0 ? idBase : `${idBase}#occ${i}`,
            controllerId: owner.id,
            sourceInstanceId: source?.instanceId ?? null,
            selectionType: selContent,
            selectionOptionIds: options.map(c => c.id),
          });
          return;
        }
        const picked = options[Math.floor(rng() * options.length)];
        if (owner.hand.length < MAX_HAND_SIZE) owner.hand.push(createCardInstance(picked));
      };

      // OCCURRENCES : N fenêtres SUCCESSIVES de trois cartes, une gardée par
      // fenêtre. Chaque passe est INDÉPENDANTE — elle tire son propre triplet
      // dans la collection entière, si bien qu'une carte peut reparaître d'une
      // passe à l'autre (choix d'auteur, cf. ComposedEffect.occurrences).
      //
      // Le GERME doit différer d'une passe à l'autre, sous peine de panne
      // silencieuse : à sel égal, `selectionCardsForKeyword` rend trois fois le
      // même triplet. La passe 0 garde le sel d'avant, donc une carte à
      // occurrence unique tire exactement comme hier.
      for (let i = 0; i < nombreDOccurrences(composed); i++) {
        const selDeLaPasse = i === 0 ? seedSalt : `${seedSalt ?? ""}#occ${i}`;
        const options = selectionCardsForKeyword(selContent, selState, x, selCard, composed.pool, selDeLaPasse,
          composed.magnitude?.randomX === true, composed.magnitude?.minX);
        // Pool vide après filtrage : no-op assumé. On n'élargit JAMAIS le filtre
        // en repli, sinon une carte « révèle 3 Hommes-Bêtes » proposerait
        // silencieusement autre chose.
        if (options.length === 0) return;
        resoudreUnePasse(options, i);
      }
      return;
    }
    default: break;
  }

  const target = cibleComposee(composed);
  if (!target) return;

  // "self" : la créature source elle-même — déterministe, ni pool ni choix.
  // No-op si la source n'est pas une unité (ex. sort).
  if (target.entity === "self") {
    if (source) applyComposedToUnit(composed, source, x, y, source, owner, opponent, fromSpell);
    return;
  }

  // "damage_source" : ce qui a blessé la source (déclencheur Blessure) —
  // déterministe comme "self". La créature coupable si elle est encore en jeu
  // et en vie ; sinon le héros de son camp, pour les seuls contenus qui savent
  // toucher un héros ; sinon rien (Poison, ou tout autre déclencheur).
  if (target.entity === "damage_source") {
    const o = opts?.woundOrigin;
    if (!o) return;
    const coupable = o.instanceId
      ? [...owner.board, ...opponent.board].find(c => c.instanceId === o.instanceId && c.currentHealth > 0)
      : undefined;
    if (coupable) {
      recordPowerStrike(source, coupable.instanceId, composed.content, x);
      applyComposedToUnit(composed, coupable, x, y, source, owner, opponent, fromSpell);
      soinDeSiphon(composed, owner, x, coupable);
      return;
    }
    const camp = o.heroOwnerId
      ?? (o.instanceId ? [owner, opponent].find(p => p.graveyard.some(c => c.instanceId === o.instanceId))?.id : undefined);
    const joueur = [owner, opponent].find(p => p.id === camp);
    if (joueur && (estDegatsComposes(composed.content) || composed.content === "heal")) {
      recordPowerStrike(source, heroStrikeSentinel(joueur.hero, owner, opponent), composed.content, x);
      applyComposedToHero(composed.content, joueur.hero, x, source, auteurCompose(owner));
      soinDeSiphon(composed, owner, x);
    }
    return;
  }

  // "scatter" : répartition au hasard, passe par passe, avec REMISE. Deux
  // passes peuvent retomber sur la même cible : le nombre de cibles DISTINCTES
  // varie donc de 1 au nombre de passes — c'est exactement l'intérêt de la
  // désignation (« 1 à 2 créatures », pas « 2 »).
  //
  // Le nombre de passes dépend du contenu, parce que `x` n'y désigne pas la
  // même chose :
  //   • deal_damage / heal : `x` EST le total de points, servis 1 par passe.
  //     `count` est ignoré (le champ est d'ailleurs masqué dans la forge).
  //   • tout autre contenu : `x` est l'amplitude de l'effet (buff +X/+Y…) ou
  //     une durée (paralyze : nombre de tours) ou n'a aucun sens (destroy,
  //     bounce) — on ne peut donc pas le découper. Le nombre de passes vient
  //     de `count` et chaque passe applique l'effet ENTIER. Le hasard sur le
  //     nombre de cibles vient alors des doublons : une 2ᵉ passe sur une
  //     créature déjà paralysée ne l'allonge pas.
  //
  // Résolution SÉQUENTIELLE : le pool est reconstruit AVANT chaque passe et les
  // unités mortes en sont exclues (currentHealth ≤ 0), pour ne pas gaspiller une
  // passe sur un cadavre (cf. Danseuse du Vent : 2 points sur une créature à
  // 1 PV → le 2e doit partir ailleurs, ou se perdre). Corollaire pour
  // `destroy` : la victime quitte le pool dès la passe suivante, donc chaque
  // passe touche forcément une cible neuve — pas de doublon, pas de hasard sur
  // le nombre. Assumé : on ne détruit pas deux fois la même créature.
  if (target.designation === "scatter") {
    const pointwise = estDegatsComposes(composed.content) || composed.content === "heal";
    // "all" n'a pas de sens ici (scatter tire AVEC remise, il lui faut un nombre
    // de passes fini) : on retombe sur une passe unique plutôt que sur zéro,
    // qui rendrait l'effet silencieusement inerte.
    const passes = pointwise
      ? Math.max(0, x)
      : Math.max(1, typeof target.count === "number" ? target.count : 1);
    // Montant servi par passe : 1 point en régime « point par point », l'effet
    // plein sinon.
    const px = pointwise ? 1 : x;
    const py = pointwise ? 0 : y;
    const seqType = composed.content === "heal" ? "heal" : "damage";
    for (let i = 0; i < passes; i++) {
      const exclue = exclutPorteuse(composed, opts?.trigger, source);
      const pool = buildComposedPool(target, owner, opponent)
        .filter((ref) => ref.kind === "hero" || (ref.unit.currentHealth > 0 && ref.unit !== exclue));
      if (pool.length === 0) break;
      const ref = pool[Math.floor(rng() * pool.length)];
      if (ref.kind === "hero") {
        // applyComposedToHero ne connaît que dégâts et soin : les autres
        // contenus tirés sur un héros sont des passes perdues, comme un doublon.
        applyComposedToHero(composed.content, ref.hero, px, source, auteurCompose(owner));
        const heroOwner = ref.hero === owner.hero ? owner : opponent;
        const idx = currentPlayerIds.indexOf(heroOwner.id);
        // Les points séquentiels ne portent qu'un popup de dégât/soin. Pour les
        // autres contenus, le store rend déjà le buff/état par diff d'état — y
        // pousser une entrée afficherait un faux « -1 ».
        if (pointwise) sequentialHitsSink.push({ targetInstanceId: `__hero_${idx}__`, type: seqType });
        recordPowerStrike(source, `__hero_${idx}__`, composed.content, px);
        soinDeSiphon(composed, owner, px);
      } else {
        applyComposedToUnit(composed, ref.unit, px, py, source, owner, opponent, fromSpell);
        soinDeSiphon(composed, owner, px, ref.unit);
        // Le montant n'a de sens que pour un point de DÉGÂT (le dernier appel à
        // dealDamageToCreature est alors celui de ce point).
        if (pointwise) sequentialHitsSink.push({ targetInstanceId: ref.unit.instanceId, type: seqType, ...(seqType === "damage" ? montantDuPoint() : {}) });
        recordPowerStrike(source, ref.unit.instanceId, composed.content, px);
      }
      interrompreSurBlessure();
    }
    return;
  }

  // Contenus OFFENSIFS : leur repli auto ne doit jamais frapper le camp du
  // lanceur (cf. selectComposedTargets).
  const harmful =
    estDegatsComposes(composed.content) || composed.content === "destroy" ||
    composed.content === "debuff" || composed.content === "paralyze" ||
    composed.content === "poison" || composed.content === "domination" ||
    composed.content === "malediction" || composed.content === "neutralise";
  for (const t of selectComposedTargets(target, owner, opponent, chosenTargetIds, harmful,
    exclutPorteuse(composed, opts?.trigger, source),
    composed.content === "domination" && fromSpell)) {
    if (t.kind === "hero") {
      applyComposedToHero(composed.content, t.hero, x, source, auteurCompose(owner));
      recordPowerStrike(source, heroStrikeSentinel(t.hero, owner, opponent), composed.content, x);
      soinDeSiphon(composed, owner, x);
    } else {
      applyComposedToUnit(composed, t.unit, x, y, source, owner, opponent, fromSpell);
      recordPowerStrike(source, t.unit.instanceId, composed.content, x);
      soinDeSiphon(composed, owner, x, t.unit);
    }
  }
}

/** Mode d'une instance de mot-clé → déclencheur. Inverse de
 *  `triggerToKeywordMode`. Mode absent ⇒ "on_activation" : `resolveCuratedKeywordEffect`
 *  n'est atteint que par les déclencheurs curés HORS entrée en jeu (l'on-play a
 *  ses propres blocs en ligne dans playCard), et le tap est leur cas par défaut. */
function keywordModeToTrigger(mode: import("./types").KeywordMode | undefined): import("./types").CapabilityTrigger {
  switch (mode) {
    case "death": return "on_death";
    case "return": return "on_return";
    case "attack": return "on_attack";
    case "end_of_turn": return "on_end_of_turn";
    case "start_of_turn": return "on_start_of_turn";
    case "draw": return "on_draw";
    case "low_hp": return "on_low_hp";
    case "wound": return "on_wound";
    case "delay": return "on_delay";
    case "entry": return "on_play";
    case "spell": return "spell_resolution";
    default: return "on_activation";
  }
}

/** Déclencheur → mode couleur (miroir de composedTriggerMode, gardé local pour
 *  éviter un import croisé). on_play / spell_resolution → undefined (pas de
 *  flèche). */
function triggerToKeywordMode(trigger: import("./types").CapabilityTrigger): import("./types").KeywordMode | undefined {
  switch (trigger) {
    case "on_death": return "death";
    case "on_return": return "return";
    case "on_activation": return "tap";
    case "on_attack": return "attack";
    case "on_end_of_turn": return "end_of_turn";
    case "on_end_of_turn_in_hand": return "end_of_turn"; // même teinte que la fin de tour
    case "on_end_of_turn_in_graveyard": return "end_of_turn";
    case "on_start_of_turn": return "start_of_turn";
    case "on_start_of_turn_in_hand": return "start_of_turn"; // même teinte que le début de tour
    case "on_low_hp": return "low_hp";
    case "on_wound": return "wound";
    case "on_delay": return "delay";
    case "on_play": return "entry"; // arrivée en jeu → jaune (cohérence flèche/icône)
    case "spell_resolution": return "spell"; // sort → jaune (cohérence flèche/icône)
    default: return undefined;
  }
}

/** Exécute les capacités composées d'une carte pour un déclencheur donné.
 *  `targetMap[cap.uid]` (ou `fallbackTargetId`) fournit la cible choisie pour
 *  les capacités en désignation "choice" (count = 1 en v1). */
/** ORDRE D'AUTEUR — uids des effets composés de ce déclencheur rangés AVANT le
 *  premier mot-clé CURÉ du même déclencheur. Vide s'il n'y a aucun mot-clé
 *  curé derrière eux : tout reste alors après la cascade, comme avant — le
 *  découpage n'a de sens que s'il y a quelque chose à devancer. */
function composedBeforeFirstCurated(card: Card, trigger: import("./types").CapabilityTrigger): Set<string> {
  const candidats: string[] = [];
  for (const cap of getCapabilities(card)) {
    if (cap.trigger !== trigger) continue;
    if (cap.composed) { candidats.push(cap.uid); continue; }
    return new Set(candidats); // premier mot-clé curé : la coupure est là
  }
  return new Set();
}

/** Déclencheurs composés dont un « au choix » non désigné part sur la pile
 *  (cf. runComposedCapsForCard). L'entrée en jeu et la résolution de sort en
 *  sont exclues : leur cible est désignée AVANT, par l'interface de jeu. */
const DECLENCHEURS_A_CHOIX_DIFFERE: ReadonlySet<import("./types").CapabilityTrigger> =
  new Set(["on_death", "on_draw", "on_return", "on_attack"]);

function runComposedCapsForCard(
  card: Card,
  trigger: import("./types").CapabilityTrigger,
  source: CardInstance | null,
  owner: PlayerState,
  opponent: PlayerState,
  targetMap?: Record<string, string>,
  fallbackTargetId?: string,
  // `only` : sous-ensemble à résoudre (ordre d'auteur — cf. resolveSpellCard,
  // qui appelle plusieurs fois pour intercaler les composés entre les
  // mécaniques). `skipEmblems` : les emblèmes ne se posent qu'UNE fois, à
  // l'appel final ; sans ce drapeau, chaque appel intercalé les reposerait.
  // `apresChaque` : appelé après CHAQUE effet résolu ici — le sort y règle ses
  // morts et leurs râles (settleSpellDeaths), comme après chaque mécanique curée.
  opts?: { only?: (cap: import("./types").Capability) => boolean; skipEmblems?: boolean; apresChaque?: () => void;
    /** Appelé juste avant CHAQUE effet résolu ici (réponses Blessure du sort). */
    avantChaque?: () => void },
): void {
  // Un SORT pose ici ses emblèmes, à sa résolution.
  //
  // Le DÉCLENCHEMENT, lui, n'est délibérément PAS ici : cette fonction n'est pas
  // toujours appelée (l'attaque la conditionne à `hasOnAttackComposed`), et un
  // emblème est un guetteur du JOUEUR — il ne doit rien devoir aux capacités de
  // la carte qui agit. Chaque événement a donc son propre point d'accroche,
  // inconditionnel.
  if (trigger === "spell_resolution" && !opts?.skipEmblems) placeEmblemsForCard(card, owner, opponent);
  // « OU » : les branches ne se résolvent PAS en ligne — il faut d'abord
  // demander laquelle. Elles partent sur la pile d'effets, seul endroit qui
  // sache suspendre une résolution pour interroger le joueur. Le reste de la
  // carte continue de se résoudre ici, dans l'ordre d'auteur ; la branche
  // choisie se résout ensuite (nuance assumée : sur ces déclencheurs-là, elle
  // passe APRÈS les autres effets du même moment).
  const branches = getCapabilities(card).filter(c =>
    composeExecutable(c) && c.trigger === trigger && c.alternative === true
    && (!opts?.only || opts.only(c)));
  if (branches.length >= 2) {
    const uids = new Set(branches.map(b => b.uid));
    frameSink.push(...buildComposedFrames(card, trigger, source, owner.id, targetMap, fallbackTargetId,
      { only: (c) => uids.has(c.uid) }));
  }
  for (const cap of getCapabilities(card)) {
    if (!composeExecutable(cap) || cap.trigger !== trigger) continue;
    if (opts?.only && !opts.only(cap)) continue;
    // Branche d'un « OU » déjà partie sur la pile : ne pas la résoudre ici.
    if (branches.length >= 2 && cap.alternative === true) continue;
    // no-op pour les effets sur mesure (`_composed`), qui n'ont pas d'ability
    // nommée — cf. noteAbilitySfx.
    noteAbilitySfx(cap.abilityId, trigger);
    let chosen: string[] | undefined;
    if (targetMap) {
      // Multi-cibles : slots `${uid}#0`, `${uid}#1`, … ; sinon slot unique `${uid}`.
      const multi: string[] = [];
      for (let i = 0; targetMap[`${cap.uid}#${i}`] != null; i++) multi.push(targetMap[`${cap.uid}#${i}`]);
      if (multi.length) chosen = multi;
      else if (targetMap[cap.uid] != null) chosen = [targetMap[cap.uid]];
    }
    if (!chosen && fallbackTargetId) chosen = [fallbackTargetId];
    // « Au choix » SANS désignation sur un déclencheur qui n'a pas de
    // pré-désignation (mort, pioche, retour en main — ou une attaque déclarée
    // sans cible pour son pouvoir) : la frame part sur la pile, qui sait
    // suspendre et poser la question au PROPRIÉTAIRE, quel que soit le tour.
    // Résolu ici, l'effet retombait sur le repli déterministe de
    // selectComposedTargets (toujours la première unité). Même nuance que le
    // « OU » : l'effet passe après les autres effets du même moment.
    if (!chosen && DECLENCHEURS_A_CHOIX_DIFFERE.has(trigger)
      && attendUnChoix(cap.composed!.target)) {
      frameSink.push(...buildComposedFrames(card, trigger, source, owner.id, targetMap, fallbackTargetId,
        { only: (c) => c.uid === cap.uid }));
      continue;
    }
    opts?.avantChaque?.();
    withComposedMode(triggerToKeywordMode(trigger), () =>
      resolveComposedEffect(cap.composed!, source, owner, opponent, chosen, trigger === "spell_resolution",
        { trigger, capUid: cap.uid, sourceCard: card }));
    // Frontière pour l'ÉCRAN entre deux effets composés d'un sort (ou d'un
    // pouvoir héroïque, qui passe par ici). Seule la boucle des mécaniques
    // curées en posait : un sort fait uniquement d'effets composés — le cas
    // courant depuis la liste d'effets unifiée — peignait tout d'une salve.
    // Les morts de CET effet et leurs râles sont réglés avant l'effet suivant
    // (règle arbitrée le 2026-11-02 : comme pour les mécaniques curées, « morts
    // + râles réglés après CHAQUE effet ») — le suivant ne vise plus de cadavres.
    opts?.apresChaque?.();
    if (trigger === "spell_resolution") markAnimationCheckpoint("effet");
  }
}

// Mode 2 fallback for creature-only keywords (corruption, malediction, …).
// Replays the on-play effect that those keywords trigger when a creature
// with them enters the field. Mirrors the inline logic in playCard so the
// hero-power version behaves the same as casting a creature with the
// keyword.
function resolveCreatureKeywordAsHeroPower(
  player: PlayerState,
  opponent: PlayerState,
  keywordId: string,
  targetInstanceId: string | null | undefined,
  params?: { amount?: number; attack?: number; health?: number },
) {
  switch (keywordId) {
    case "corruption": {
      // Steal an enemy creature until end of turn, give it Traque.
      const target = targetInstanceId
        ? opponent.board.find(c => c.instanceId === targetInstanceId)
        : (opponent.board.length > 0 ? opponent.board[Math.floor(rng() * opponent.board.length)] : null);
      if (!target || !placeLibreUnite(player)) break;
      opponent.board = opponent.board.filter(c => c !== target);
      target.originalOwnerId = opponent.id;
      target.trueOwnerId = proprietaireApresVol(target, player, opponent);
      resetTurnStateForNewController(target);
      poserTraqueDeCorruption(target);
      player.board.push(target);
      break;
    }
    case "domination": {
      // Take permanent control of a random enemy creature.
      if (opponent.board.length === 0 || !placeLibreUnite(player)) break;
      const idx = Math.floor(rng() * opponent.board.length);
      const stolen = opponent.board.splice(idx, 1)[0];
      stolen.hasSummoningSickness = true;
      stolen.originalOwnerId = null;
      // Contrôle permanent, mais on mémorise le propriétaire d'origine pour Remontée.
      stolen.trueOwnerId = proprietaireApresVol(stolen, player, opponent);
      player.board.push(stolen);
      break;
    }
    case "malediction": {
      // Reduce target enemy ATK to 0 permanently (overrides the base ATK on
      // the card so recalculateAuras doesn't restore it on the next pass).
      if (!targetInstanceId) break;
      const target = opponent.board.find(c => c.instanceId === targetInstanceId);
      if (!target) break;
      target.card = { ...target.card, attack: 0 };
      target.currentAttack = 0;
      break;
    }
    case "sacrifice": {
      // Destroy a friendly creature for some benefit. Heroe-power version
      // simply removes the chosen ally (no buff applied — keep semantics
      // simple ; the hero gets the activation cost itself as the trade).
      if (!targetInstanceId) break;
      const target = player.board.find(c => c.instanceId === targetInstanceId);
      if (!target) break;
      target.currentHealth = 0;
      break;
    }
    case "vampirisme": {
      // Hero-power adaptation of the creature drain : inflige X dégâts à
      // une unité ennemie ciblée et soigne le héros lanceur de X. La
      // version créature (`Vampirisme X`) transfère les PV à la créature
      // qui frappe ; pour un pouvoir héroïque, le sujet naturel du soin
      // est le héros qui active.
      if (!targetInstanceId) break;
      const target = opponent.board.find(c => c.instanceId === targetInstanceId);
      if (!target) break;
      const amount = params?.amount ?? 1;
      dealDamageToCreature(target, amount, false, true, player.hero);
      soignerHeros(player.hero, amount);
      break;
    }
    case "prescience": {
      // « Piochez jusqu'à avoir X cartes en main ». Capacité d'unité sans forme
      // action : sans ce cas, le pouvoir était payé (mana, utilisation) et ne
      // piochait rien — signalé sur Lioraë, « Renouveau ».
      const x = params?.amount ?? 0;
      while (player.hand.length < x && player.deck.length > 0) drawCard(player);
      break;
    }
    default:
      // Capacité d'unité que ce mode ne sait pas rejouer : rien ne se passe.
      // L'éditeur de héros ne doit pas la proposer (cf. pouvoirDeclenchable, hero-power.ts).
      console.warn(`[engine] Pouvoir de héros : la capacité « ${keywordId} » n'a pas de résolution en mode « déclencher une fois ».`);
      break;
  }
}


function maxAttacksFor(ci: CardInstance): number {
  // Dégâts doublés inflicts damage twice WITHIN a single combat
  // (first-strike + regular step). It does NOT grant an extra attack
  // per turn — only Double Attaque does.
  if (hasKw(ci, "celerite")) return 2;
  return 1;
}

// ============================================================
// INITIALIZATION
// ============================================================

function generateInstanceId(): string {
  return rng().toString(36).substring(2, 10) + rng().toString(36).substring(2, 10);
}

/** Règlement des morts sur les DEUX camps : balayage puis râles d'agonie.
 *
 *  Ordre contrôleur → adversaire, non négociable : `processDeathTriggers`
 *  consomme de la RNG (Cycle éternel, Sacrifice démoniaque…) et l'inverser
 *  ferait diverger les deux clients d'une partie en ligne.
 *
 *  Ne recalcule PAS les auras : les appelants le font de toute façon, y compris
 *  quand personne ne meurt (un effet qui ne fait que buffer en a besoin).
 *
 *  Existe parce que l'oubli est invisible : une unité à 0 PV reste simplement
 *  affichée sur le plateau, sans erreur ni log. Deux fois de suite le même
 *  symptôme — un pouvoir de tap curé (Baliste à Répétition) et un effet à la
 *  pioche — pour la même cause. */
function settleDeathsBothSides(owner: PlayerState, opponent: PlayerState): void {
  const ownerDead = cleanDeadCreatures(owner);
  const oppDead = cleanDeadCreatures(opponent);
  if (ownerDead.length === 0 && oppDead.length === 0) return;
  processDeathTriggers(ownerDead, owner, opponent);
  processDeathTriggers(oppDead, opponent, owner);
}

/** Une unité qui CHANGE DE CAMP (Corruption, Domination, prise de contrôle)
 *  arrive prête à agir — c'est tout le sens de la Traque que ces effets lui
 *  posent au passage.
 *
 *  Lever le seul `hasSummoningSickness` ne suffit pas : la créature volée
 *  traîne les COMPTEURS DE TOUR de son ancien contrôleur. Une unité adverse a
 *  presque toujours déjà attaqué ou tapé pendant SON tour, donc elle arrive
 *  avec `attacksRemaining = 0` (ou `tapped`), et `canAttack` la refuse sur ces
 *  gardes-là bien AVANT de regarder le mot-clé. Symptôme vu en partie : un
 *  Intendant Suprême volé par la Corruption de Velkyn, affichant Traque, et
 *  incapable d'attaquer.
 *
 *  `esquiveUsedThisTurn` n'est PAS remis à zéro : l'esquive est une ressource
 *  défensive du tour, pas une permission d'agir. `isParalyzed` non plus — une
 *  paralysie est un malus qui doit survivre au changement de camp. */
function resetTurnStateForNewController(inst: CardInstance): void {
  inst.hasSummoningSickness = false;
  inst.tapped = false;
  inst.hasAttacked = false;
  inst.attacksRemaining = maxAttacksFor(inst);
  inst.targetsAttackedThisTurn = [];
}

/** La Traque de Corruption ne dure que le temps du vol : le marqueur distingue
 *  celle-ci d'une Traque de naissance, qui, elle, reste. */
function poserTraqueDeCorruption(inst: CardInstance): void {
  if (inst.card.keywords.includes("charge")) return;
  inst.card = { ...inst.card, keywords: [...inst.card.keywords, "charge"] };
  inst.traqueDeCorruption = true;
}
function retirerTraqueDeCorruption(inst: CardInstance): void {
  if (!inst.traqueDeCorruption) return;
  inst.traqueDeCorruption = false;
  inst.card = { ...inst.card, keywords: inst.card.keywords.filter(k => k !== "charge") };
}

/** DOMINATION composée : `owner` prend le contrôle PERMANENT d'une unité du
 *  plateau adverse, si une place est libre.
 *
 *  Deux compteurs à ne pas laisser traîner : une Corruption en cours la ferait
 *  repartir au tour suivant, et une unité que `owner` récupère redevient
 *  simplement la sienne au lieu de le désigner comme l'ayant volée. */
function prendreLeControle(u: CardInstance, owner: PlayerState, opponent: PlayerState): void {
  const idx = opponent.board.indexOf(u);
  if (idx < 0 || !placeLibreUnite(owner)) return;
  opponent.board.splice(idx, 1);
  u.hasSummoningSickness = true;
  u.originalOwnerId = null;
  retirerTraqueDeCorruption(u);
  u.trueOwnerId = proprietaireApresVol(u, owner, opponent);
  owner.board.push(u);
}

/** X des capacités dont la valeur est FIGÉE sur l'instance à sa naissance, au
 *  lieu d'être relue à la résolution : Persécution, Riposte, Carnage, Sacrifice
 *  démoniaque et Héritage. Les résolveurs lisent `inst.<kw>X` et exigent `> 0`,
 *  donc une valeur non posée = capacité INERTE, en silence.
 *
 *  Trois sources, dans l'ordre :
 *   1. le sidecar `keyword_instances` (canal structuré : cartes ET tokens) ;
 *   2. la notation `[Keyword X]` de `effect_text` (repli legacy des cartes) ;
 *   3. une formule dérivée du coût en mana.
 *
 *  Appelé depuis createCardInstance — donc pour TOUTE instance, y compris les
 *  jetons, qui ne passent jamais par `playCard`. C'était le trou : un token
 *  Carnage X gardait carnageX = 0 et son râle ne partait pas, quelle que soit
 *  la valeur saisie dans la forge. La formule de repli n'aurait de toute façon
 *  rien donné : elle dérive du coût en mana, nul sur un jeton. */
/** Les capacités dont `stampKeywordXValues` grave la valeur sur l'instance.
 *  Miroir exact des quatre lignes du helper — tenir les deux d'accord, sans quoi
 *  une capacité conférée retrouverait son X à zéro. */
const X_FIGE_SUR_INSTANCE: ReadonlySet<string> = new Set([
  "persecution", "riposte", "carnage", "sacrifice_demoniaque",
]);

function stampKeywordXValues(inst: CardInstance): void {
  const parsed = parseXValuesFromEffectText(inst.card.effect_text);
  const mana = inst.card.mana_cost;
  // TEMPO : le bonus est déjà gravé dans les DEUX premières sources (sidecar et
  // texte). Il ne l'est pas dans la TROISIÈME, qui ne dérive que du coût en
  // mana — d'où ce rattrapage, sans quoi une Riposte sans valeur saisie serait
  // la seule à ne pas profiter de Lune ou de Soleil, et sans le moindre signe.
  //
  // Ce helper est rejoué après les dons d'entrée en jeu (cf. playCard) : il doit
  // rendre le même résultat qu'au premier passage, ce que garantit la lecture de
  // `tempoApplied` plutôt qu'un incrément.
  const primeTempo = inst.tempoApplied ?? 0;
  const xOf = (id: Keyword, fallback: number): number => {
    const fromSidecar = inst.card.keyword_instances?.find(k => k.id === id)?.x;
    if (fromSidecar != null) return fromSidecar;
    // Valeur CONFÉRÉE, en deuxième source. Sans elle, un don de Persécution ou
    // de Riposte — pourtant conférables de longue date — retombait sur la
    // formule dérivée du mana, quand il ne restait pas carrément à zéro : leurs
    // résolveurs ne lisent que `inst.<kw>X`, sans repli sur `grantedKeywordX`
    // (contrairement à Sacrifice démoniaque, seul à l'avoir en ligne).
    //
    // APRÈS le sidecar, jamais avant. Un don SUPÉRIEUR à la valeur de la carte
    // n'a pas besoin de passer devant : `applyGrantedKeyword` l'a déjà gravé
    // dans le sidecar lui-même (« le plus élevé des deux X »).
    //
    // Reste la carte qui ne porte son X que dans `effect_text` : le don ne doit
    // pas la faire BAISSER — d'où le maximum, et non le don seul.
    const fromGrant = inst.grantedKeywordX[id];
    if (fromGrant != null) return Math.max(fromGrant, parsed[id] || 0);
    return parsed[id] || fallback + primeTempo;
  };
  if (hasKw(inst, "persecution")) inst.persecutionX = xOf("persecution", Math.max(1, Math.floor(mana / 3)));
  if (hasKw(inst, "riposte")) inst.riposteX = xOf("riposte", Math.max(1, Math.floor(mana / 3)));
  if (hasKw(inst, "carnage")) inst.carnageX = xOf("carnage", Math.max(1, Math.floor(mana / 2)));
  if (hasKw(inst, "sacrifice_demoniaque")) inst.sacrificeDemoniaqueX = xOf("sacrifice_demoniaque", Math.max(1, Math.floor(mana / 3)));
}

// ── Amplificateurs de tempo, face CRÉATURE ──────────────────────────────────
//
// Le bonus d'une créature dure toute sa vie : aucun drapeau de module ne peut le
// porter. On le GRAVE donc dans les valeurs de la carte que tient l'instance —
// une copie qui n'appartient qu'à elle, comme le fait déjà Seconde vie quand
// elle retire son propre mot-clé. La mémoïsation de `getCapabilities` est une
// WeakMap sur l'objet `card` : une nouvelle identité suffit à tout re-dériver.
//
// Pourquoi graver plutôt qu'intercepter : le X d'une créature se lit par TROIS
// canaux qui ne se recouvrent pas — `getCapabilities` (params et magnitudes
// composées), le sidecar `keyword_instances`, et le bloc `[Riposte 2]` de
// `effect_text` (24 sites `parseXValuesFromEffectText` dans ce fichier). Aucun
// point de passage unique n'existe ; la carte elle-même EST ce point.
//
// Le bonus se CUMULE d'une pose à l'autre (cf. stampTempoBonus) : la carte
// gravée voyage avec l'instance en main, au cimetière ou dans le deck, et
// `tempoApplied` retient le total déjà écrit.

/** Réécrit le bloc `[Libellé N, …]` de fin d'`effect_text` en majorant chaque
 *  valeur de `delta`. Les amplificateurs sont sautés (cf. AMPLIFIER_IDS).
 *
 *  Le format est celui que lit `parseXValuesFromEffectText` : libellé de forge
 *  (le label du registre SANS son « X ») puis un entier. Le bloc n'est jamais
 *  montré au joueur — `cleanEffectText` le retire à l'affichage. */
function shiftEffectTextX(effectText: string | null | undefined, delta: number): string | null | undefined {
  if (!effectText || delta === 0) return effectText;
  const match = effectText.match(/\[([^\]]+)\]/);
  if (!match) return effectText;
  const parts = match[1].split(",").map((part) => {
    const trimmed = part.trim();
    const lastSpace = trimmed.lastIndexOf(" ");
    if (lastSpace <= 0) return trimmed;
    const forgeName = trimmed.slice(0, lastSpace);
    const val = parseInt(trimmed.slice(lastSpace + 1));
    if (isNaN(val)) return trimmed;
    const entry = Object.entries(KEYWORD_LABELS).find(([, label]) => label === `${forgeName} X`);
    if (!entry || AMPLIFIER_IDS.has(entry[0])) return trimmed;
    return `${forgeName} ${val + delta}`;
  });
  return effectText.replace(match[0], `[${parts.join(", ")}]`);
}

/** Grave le bonus de tempo sur l'instance : quatre structures de la carte,
 *  puis les X figés à la naissance de l'instance. Appelé UNE fois par pose.
 *
 *  CUMULATIF (arbitrage du 2026-12-30) : chaque pose faite quand la condition
 *  est remplie AJOUTE le bonus à ce que l'unité porte déjà — revenue en main
 *  puis reposée, une Tempête 1 + Lune 2 vaut 3, puis 5, puis 7. Une pose hors
 *  condition n'ajoute rien et ne retire rien : le gain acquis est permanent.
 *  `tempoApplied` garde le TOTAL écrit (lu par stampKeywordXValues). */
function stampTempoBonus(inst: CardInstance, bonus: number): void {
  if (bonus <= 0) return;
  inst.card = carteDecaleeDeTempo(inst.card, bonus);
  inst.tempoApplied = (inst.tempoApplied ?? 0) + bonus;
  // Les X figés à la naissance (Riposte, Carnage, Persécution, Sacrifice
  // démoniaque, Héritage) sont recalculés depuis la carte fraîchement gravée :
  // ils héritent du bonus sans une ligne de plus.
  stampKeywordXValues(inst);
}

/** L'unité telle qu'elle sera GRAVÉE à sa pose, prime de tempo comprise (Lune,
 *  Soleil) — pour ce qui la DÉCRIT pendant qu'elle est encore en main : le
 *  bandeau du choix en cours annonçait « coût ≤ 2 » pour une Dévoration 2 que
 *  la Lune portait à 3. Sans effet sur une action (son bonus passe par un
 *  drapeau de résolution, pas par la carte) ni hors condition de tempo. */
export function carteAvecPrimeDeTempo(state: GameState, card: Card): Card {
  if (card.card_type !== "creature") return card;
  const prime = tempoBonusForCard(state, card);
  return prime ? carteDecaleeDeTempo(card, prime) : card;
}

/** La carte dont toutes les valeurs X/Y sont décalées de `delta` (les quatre
 *  porteurs d'amplitude). Pure : ne touche à aucune instance. */
function carteDecaleeDeTempo(carte: Card, delta: number): Card {
  const decale = (v: number | undefined): number | undefined => (v == null ? v : v + delta);
  const decaleCouts = (c: number[] | undefined): number[] | undefined =>
    c == null ? c : c.map((v) => v + delta);

  return {
    ...carte,
    // 1. Sidecar : lu tel quel par une douzaine de résolveurs, et source des X
    //    figés (cf. stampKeywordXValues).
    keyword_instances: carte.keyword_instances?.map((k) =>
      AMPLIFIER_IDS.has(k.id) ? k : { ...k, x: decale(k.x), y: decale(k.y), costs: decaleCouts(k.costs) },
    ),
    // 2. Modèle unifié, quand la carte est backfillée (il prime alors sur le
    //    sidecar dans `getCapabilities`), magnitudes composées comprises.
    capabilities: carte.capabilities?.map((c) =>
      AMPLIFIER_IDS.has(c.abilityId)
        ? c
        : {
          ...c,
          params: c.params
            ? {
              ...c.params,
              x: decale(c.params.x), y: decale(c.params.y),
              attack: decale(c.params.attack), health: decale(c.params.health),
            }
            : c.params,
          costs: decaleCouts(c.costs),
          // `x` et `y` restent OPTIONNELS : un champ absent ne doit pas naître
          // au bonus (même règle que `boosted` côté sort), sans quoi on
          // inventerait une magnitude là où le résolveur attend son repli.
          composed: c.composed?.magnitude
            ? { ...c.composed, occurrences: decale(c.composed.occurrences), magnitude: { ...c.composed.magnitude, x: decale(c.composed.magnitude.x), y: decale(c.composed.magnitude.y) } }
            : c.composed?.occurrences != null
              ? { ...c.composed, occurrences: decale(c.composed.occurrences) }
              : c.composed,
        },
    ),
    // 3. Une créature peut porter des effets de sort (mots-clés conférés,
    //    invocations) : ils ont leurs propres porteurs d'amplitude.
    spell_keywords: carte.spell_keywords?.map((k) =>
      AMPLIFIER_IDS.has(k.id)
        ? k
        : { ...k, amount: decale(k.amount), attack: decale(k.attack), health: decale(k.health), costs: decaleCouts(k.costs) },
    ) ?? null,
    // 4. Le repli textuel, seul canal de la moitié des résolveurs de créature
    //    (Douleur, Inspiration, Résistance, Impact…).
    effect_text: shiftEffectTextX(carte.effect_text, delta) ?? carte.effect_text,
  };
}

function createCardInstance(card: Card): CardInstance {
  const noSickness = card.keywords.includes("charge");
  const inst: CardInstance = {
    instanceId: generateInstanceId(),
    card,
    baseAttack: card.attack ?? 0,
    baseHealth: card.health ?? 1,
    currentAttack: card.attack ?? 0,
    currentHealth: card.health ?? 1,
    maxHealth: card.health ?? 1,
    hasAttacked: false,
    hasSummoningSickness: !noSickness,
    hasDivineShield: card.keywords.includes("divine_shield"),
    attacksRemaining: 1,
    isPoisoned: false,
    ...(naitPestiferee(card) ? { isPlagued: true } : {}),
    hasUsedResurrection: false,
    tapped: false,
    fureurActive: false,
    fureurATKBonus: 0,
    targetsAttackedThisTurn: [],
    esquiveUsedThisTurn: false,
    summonBonusATK: 0,
    auraHealthBonus: 0,
    sangMeleHealthBonus: 0,
    ombreRevealed: false,
    corruptionStolenIds: [],
    contresortActive: false,
    contresortCharges: 0,
    exclusionCharges: 0,
    maledictionTargetId: null,
    isParalyzed: false,
    loyauteATKBonus: 0,
    loyautePVBonus: 0,
    necrophagieATKBonus: 0,
    necrophagiePVBonus: 0,
    richesseATKBonus: 0,
    richessePVBonus: 0,
    devorationATKBonus: 0, devorationPVBonus: 0,
    persecutionX: 0,
    riposteX: 0,
    carnageX: 0,
    sacrificeDemoniaqueX: 0,
    instinctDeMeuteX: 0,
    instinctDeMeuteATKBonus: 0,
    diedOnTurn: null,
    cycleEternelAutoPlay: false,
    originalOwnerId: null,
    trueOwnerId: null,
    hasTransformedLycanthropie: false,
    grantedKeywordX: {},
    manaCostReduction: 0,
  };
  // Valeurs figées à la naissance de l'instance. `playCard` les repose à
  // l'identique pour une carte jouée depuis la main (mêmes entrées, même
  // résultat) ; ce passage-ci est le SEUL que voient les jetons.
  stampKeywordXValues(inst);
  return inst;
}

// Dédoublement : fabrique une « copie exacte » de la créature `source` prête à
// entrer en jeu. Le clone est une NOUVELLE instance construite à partir de la
// carte de la source — donc mêmes ATK/PV de base (les bonus PERMANENTS étant
// cuits dans `card.attack`/`card.health`, ils sont copiés ; les bonus d'AURA
// seront recalculés pour la position propre du clone). Il entre FRAIS, à PV
// pleins : c'est le seul comportement cohérent sur TOUS les déclencheurs — en
// particulier « à la mort », où la source est à 0 PV. Le mal des invocations
// est respecté (Traque/charge dérogent, via createCardInstance). Le clone
// porte lui aussi le mot-clé mais n'est jamais repassé par un flux de
// déclenchement dans la même résolution → pas de duplication récursive.
function makeDedoublementClone(source: CardInstance): CardInstance {
  const clone = createCardInstance({ ...source.card });
  // La carte copiée porte déjà le bonus de tempo de la source, le cas échéant :
  // sans reprendre `tempoApplied`, une pose ultérieure du clone (bounce puis
  // rejeu) calculerait sa différence depuis zéro et majorerait une seconde fois.
  clone.tempoApplied = source.tempoApplied;
  return clone;
}

// Prépare une instance EXISTANTE à ré-entrer en jeu (depuis la main après un
// bounce, ou depuis le cimetière via Rappel/Résurrection/Cycle Éternel) en
// CONSERVANT ses bonus permanents accumulés au lieu de la recréer à neuf.
// Ce qui est conservé : `card` (qui porte déjà les buffs génériques de sorts,
// cf. content "buff"), tous les champs de bonus permanents (+ATK/+PV trackés,
// valeurs X, summonBonusATK, necrophagie/richesse/loyauté/instinct) et
// les mots-clés accordés (grantedKeywordX). Ce qui est réinitialisé : les états
// transitoires/de tour, les bonus d'aura/temporaires (recalculés par
// recalculateAuras une fois sur le plateau) et la propriété volée.
// Les PV sont recomposés depuis la base (du card, buffs génériques inclus) plus
// les bonus de PV trackés — même formule que la reconstruction existante des
// stats — puis soin complet. L'ATK provisoire est laissée à la base ; elle est
// recomposée par recalculateAuras à partir des champs ATK conservés.
/** Stats EFFECTIVES « permanentes » d'une instance = base de la carte + tous les
 *  bonus +ATK/+PV CONSERVÉS à travers les zones (loyauté, summon, nécrophagie,
 *  richesse, instinct). EXCLUT les bonus transitoires recalculés sur le
 *  plateau (auras, fureur). Source unique : recompose les stats en
 *  sortie de zone (returnInstanceToPlay) ET pilote l'affichage hors-plateau
 *  (cimetière / main) pour qu'il reflète l'état réel — au même titre que les
 *  buffs génériques, déjà cuits dans `card.attack`/`card.health`. */
/** Dégâts que porte une unité HORS PLATEAU (blessée en main par un effet qui
 *  vise la main) : écart entre ses PV max et ses PV courants. Les buffs
 *  relèvent les deux ensemble, l'écart ne mesure donc que la blessure. */
export function blessureHorsPlateau(inst: CardInstance): number {
  if (inst.maxHealth == null || inst.currentHealth == null) return 0;
  return Math.max(0, inst.maxHealth - inst.currentHealth);
}

export function persistentStats(inst: CardInstance): { attack: number; health: number } {
  return {
    attack: (inst.card.attack ?? 0)
      + inst.loyauteATKBonus + inst.summonBonusATK + inst.necrophagieATKBonus
      + inst.richesseATKBonus + inst.instinctDeMeuteATKBonus
      + inst.devorationATKBonus,
    health: (inst.card.health ?? 1)
      + inst.loyautePVBonus + inst.necrophagiePVBonus + inst.richessePVBonus
      + inst.devorationPVBonus,
  };
}

/** SILENCE — ramène une unité à ses ATK/PV IMPRIMÉS en effaçant TOUS ses gains
 *  de stats personnels, quelle qu'en soit la source :
 *   - les buffs cuits dans `card` (Renforcement, Gloire, Entrainement, buff
 *     composé, Affaiblissement) → restaurés depuis `baseAttack`/`baseHealth` ;
 *   - les bonus permanents suivis (loyauté, invocation, nécrophagie, richesse,
 *     instinct de meute, dévoration) → remis à zéro.
 *
 *  Ce qui n'est PAS touché : les bonus d'AURA (`auraHealthBonus` de
 *  Commandement, `sangMeleHealthBonus`, `forceAncetresHealthBonus`). Ils
 *  appartiennent à la comptabilité par différentiel de recalculateAuras et sont
 *  donc réintégrés tels quels dans les PV max ; le recalcul qui suit le sort
 *  les réconcilie seul — en particulier il fait retomber Sang mêlé et Force des
 *  ancêtres, dont le mot-clé vient d'être retiré. Les remettre à zéro ici
 *  décalerait le différentiel et SOIGNERAIT la créature au recalcul suivant.
 *
 *  Les PV courants sont écrêtés au nouveau maximum : le Silence ne soigne pas,
 *  et ne peut pas tuer non plus (les PV imprimés valent au moins 1). */
function stripBoostsToBase(inst: CardInstance): void {
  const baseAtk = inst.baseAttack ?? inst.card.attack ?? 0;
  const baseHp = inst.baseHealth ?? inst.card.health ?? 1;

  // Stats de la carte : on efface les buffs qui y ont été cuits. `card` est
  // remplacée (pas mutée) — cf. capability-adapter, qui mémoïse sur l'objet.
  inst.card = { ...inst.card, attack: baseAtk, health: baseHp };

  inst.loyauteATKBonus = 0;
  inst.loyautePVBonus = 0;
  inst.summonBonusATK = 0;
  inst.necrophagieATKBonus = 0;
  inst.necrophagiePVBonus = 0;
  inst.richesseATKBonus = 0;
  inst.richessePVBonus = 0;
  inst.instinctDeMeuteATKBonus = 0;
  inst.devorationATKBonus = 0;
  inst.devorationPVBonus = 0;
  // Pacte du Démon : le Silence rompt le pacte. `maxHealth` est rebâti plus bas
  // sans ce bonus ; le Démon lié n'encaissera plus rien.
  delete inst.pacteDemonId;
  delete inst.pacteBonus;

  // ATK : base seule ; recalculateAuras (systématique en fin de résolution de
  // sort) y rajoute les auras encore en vigueur.
  inst.currentAttack = baseAtk;
  inst.maxHealth = baseHp
    + inst.auraHealthBonus
    // L'objet reste ÉQUIPÉ après un Silence : celui-ci efface les boosts propres
    // de la créature, pas ce qu'une autre carte lui prête. Le bonus appartient
    // donc à la même comptabilité par différentiel que les auras, et doit être
    // réintégré ici — l'omettre décalerait le différentiel et soignerait la
    // créature au recalcul suivant.
    + (inst.equipHealthBonus ?? 0)
    + inst.sangMeleHealthBonus
    + (inst.forceAncetresHealthBonus ?? 0)
    + (inst.pureteHealthBonus ?? 0)
    + (inst.positionnementHealthBonus ?? 0)
    + (inst.seuilSacrificielHealthBonus ?? 0);
  inst.currentHealth = Math.min(inst.currentHealth, inst.maxHealth);
}

function returnInstanceToPlay(inst: CardInstance): void {
  retirerTraqueDeCorruption(inst);
  // RETARD X : quitter le plateau annule les effets en attente. Une unité
  // rejouée depuis la main ré-arme un décompte complet (cf. armRetards).
  inst.retards = undefined;
  // APPRENTISSAGE : quitter le plateau fait oublier. Effacé à TOUTE remise en
  // jeu, quelle qu'en soit la voie (Remontée-mort, Cycle éternel, résurrection,
  // Dédoublement…) — c'est la ceinture qui rend la règle vraie sans avoir à
  // recenser chaque chemin de retour.
  inst.apprentissageSpell = undefined;
  // Synergie : une créature qui quitte le jeu oublie son choix — rejouée, elle
  // choisira de nouveau.
  delete inst.synergieAbilityId;
  delete inst.synergieSourcesThisTurn;
  delete inst.neutralisationTurnsLeft;
  // Pacte du Démon : il ne suit pas la créature hors du plateau (son bonus est
  // absent de `persistentStats`). Le Démon lié garde ses blessures.
  delete inst.pacteDemonId;
  delete inst.pacteBonus;

  // Une valeur relevée par un emblème ou un objet ne suit pas la créature hors
  // du plateau : la purge de `recalculateAuras` ne balaie que le plateau, elle
  // l'aurait donc gardée en main ou au cimetière jusqu'à son retour.
  restaurerDonsTemporaires(inst);

  const { attack, health } = persistentStats(inst);

  // PV : base + bonus de PV permanents conservés, soin complet. L'aura de PV
  // (Commandement) est purgée ici et réappliquée par recalculateAuras.
  inst.maxHealth = health;
  inst.currentHealth = inst.maxHealth;
  inst.auraHealthBonus = 0;
  // La créature a quitté le plateau : la validation de `recalculateAuras` a
  // détaché son objet. Le compteur doit repartir de zéro comme celui des auras,
  // sinon l'écart calculé au retour serait nul et le bonus ne serait JAMAIS
  // réintégré — la créature reviendrait amputée, en silence.
  inst.equipHealthBonus = 0;
  inst.sangMeleHealthBonus = 0;
  // Bonus de PV CONDITIONNELS (Force des ancêtres, Pureté, Seuil Sacrificiel).
  // Ils tiennent une comptabilité par DIFFÉRENTIEL dans recalculateAuras : le
  // champ mémorise ce qui est déjà intégré aux PV max, et seul l'écart est
  // appliqué. Or `persistentStats` ci-dessus les EXCLUT — les PV max repartent
  // donc de la base. Les laisser garnis faisait mentir le champ :
  //   * condition toujours remplie au retour ⇒ écart nul ⇒ le bonus n'était
  //     JAMAIS réintégré (Inquisiteur de l'Aube reposé en 5/4 au lieu de 5/6) ;
  //   * condition devenue fausse ⇒ écart négatif ⇒ la créature PERDAIT des PV
  //     qu'elle n'avait pas (3/2 au lieu de 3/4).
  // Remis à zéro, le différentiel repart de zéro et le recalcul les réintègre.
  inst.forceAncetresHealthBonus = 0;
  inst.pureteHealthBonus = 0;
  inst.positionnementHealthBonus = 0;
  inst.seuilSacrificielHealthBonus = 0;

  // ATK = base + bonus ATK permanents conservés (même formule que
  // recalculateAuras, qui la reconfirmera une fois sur le plateau). Fureur est
  // remise inactive ci-dessous donc exclue, comme dans recalc.
  inst.currentAttack = attack;

  // États transitoires / de tour réinitialisés.
  inst.tapped = false;
  inst.hasAttacked = false;
  inst.hasSummoningSickness = !inst.card.keywords.includes("charge");
  // maxAttacksFor (pas 1 en dur) : une créature Double Attaque qui revient du cimetière
  // conserve ses 2 attaques/tour (utile avec Raid, qui la laisse attaquer malgré
  // le mal d'invocation). Non-Double Attaque → 1, inchangé.
  inst.attacksRemaining = maxAttacksFor(inst);
  inst.targetsAttackedThisTurn = [];
  inst.esquiveUsedThisTurn = false;
  levierParalysie(inst);
  inst.isPoisoned = false;
  inst.maledictionTargetId = null;
  delete inst.maledictionExtraIds;
  delete inst.neutralisationTargetId;
  delete inst.neutralisationComposeIds;
  inst.ombreRevealed = false;
  desarmerGardes(inst);
  inst.fureurActive = false;
  inst.fureurATKBonus = 0;
  inst.diedOnTurn = null;
  inst.hasUsedResurrection = false;
  inst.hasTransformedLycanthropie = false;
  inst.corruptionStolenIds = [];
  inst.hasDivineShield = inst.card.keywords.includes("divine_shield");
  // PESTE : quitter le plateau éteint la maladie (retour en main, Rappel,
  // Exhumation, Résurrection passent tous ici). Seule une unité NÉE pestiférée
  // la retrouve — elle la porte sur sa carte.
  poserPesteNative(inst);

  // Plus contrôlée/volée : revient à son propriétaire, sans marqueur de vol.
  inst.originalOwnerId = null;
  inst.trueOwnerId = null;
}

// Returns the saved token template for a given id (looked up against the
// current registry or a passed-in array). Null if missing.
function findTokenTemplate(id: number | null | undefined, templates?: TokenTemplate[]): TokenTemplate | null {
  if (!id) return null;
  const tmpls = templates ?? currentTokenTemplates;
  return tmpls.find(t => t.id === id) ?? null;
}

// Backwards-compat helper for legacy code paths that still spawn tokens by
// race string (atomic "summon_token", "pacte de sang"). Picks the first
// template matching the race so the visual is at least preserved; returns
// null if none exists.
function findTokenTemplateByRace(race: string | null | undefined, templates?: TokenTemplate[]): TokenTemplate | null {
  if (!race) return null;
  const tmpls = templates ?? currentTokenTemplates;
  return tmpls.find(t => t.race === race) ?? null;
}

// Copies the visual / race / keywords / name from a saved token template
// onto a fresh instance Card. The instance Card keeps its own stats so the
// caller can apply any per-use override (e.g. Convocation X formula).
function applyTokenTemplate(tokenCard: Card, tmpl: TokenTemplate | null): Card {
  if (!tmpl) return tokenCard;
  return {
    ...tokenCard,
    name: tmpl.name,
    image_url: tmpl.image_url,
    keywords: tmpl.keywords?.length ? tmpl.keywords : tokenCard.keywords,
    // Sidecar des capacités (X/Y, et à terme le mode). Rien d'autre à faire
    // côté moteur : `getCapabilities` dérive depuis keywords + keyword_instances
    // dès que `capabilities` est null, exactement comme pour une créature.
    // Recopié seulement s'il est non vide, pour ne pas écraser par `null` un
    // sidecar déjà posé par l'appelant.
    keyword_instances: tmpl.keyword_instances?.length
      ? tmpl.keyword_instances
      : tokenCard.keyword_instances,
    // Effets COMPOSÉS du template. Même règle que le sidecar : recopiés
    // seulement s'ils portent quelque chose, pour ne pas écraser par `null` ce
    // que l'appelant aurait déjà posé.
    //
    // `getCapabilities` privilégie `capabilities` quand la colonne existe, MAIS
    // fusionne les `keywords` absents de la liste — un token qui porte les deux
    // garde donc ses mots-clés du registre en plus de ses effets composés, sans
    // que rien n'ait à les réconcilier ici.
    capabilities: tmpl.capabilities?.length
      ? tmpl.capabilities
      : tokenCard.capabilities,
    race: tmpl.race,
    // Alliance explicite du template prioritaire ; sinon on conserve celle déjà
    // posée par l'appelant (déduite de la race via getAllianceForRace, avec repli
    // sur l'alliance de l'invocateur). Centralisé ici → couvre tous les sites
    // d'invocation sans toucher leur logique de repli.
    alliance: tmpl.alliance ?? tokenCard.alliance,
    faction: tmpl.faction ?? tokenCard.faction,
    token_id: tmpl.id,
  };
}

function shuffleArray<T>(array: T[]): T[] {
  const shuffled = [...array];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}

function createDeckInstances(cards: { card: Card; quantity: number }[]): CardInstance[] {
  const instances: CardInstance[] = [];
  for (const { card, quantity } of cards) {
    for (let i = 0; i < quantity; i++) {
      instances.push(createCardInstance(card));
    }
  }
  return shuffleArray(instances);
}

export function initializeGame(
  player1Id: string,
  player2Id: string,
  player1Cards: { card: Card; quantity: number }[],
  player2Cards: { card: Card; quantity: number }[],
  firstPlayerIndex: 0 | 1 = 0,
  seed?: number,
  player1Hero?: HeroDefinition | null,
  player2Hero?: HeroDefinition | null,
  allianceCardPool?: Card[],
  allSpellsPool?: Card[],
  formatCode?: FormatCode | null,
  regles?: import("./types").ReglesPartie,
): GameState {
  if (seed !== undefined) initRNG(seed);
  // Graine de PARTIE de la découverte : l'état du RNG semé AVANT tout tirage,
  // donc identique chez les deux clients et propre à chaque partie.
  if (regles?.decouverteAlternee) regles = { ...regles, graineDecouverte: rngState >>> 0 };
  const p1Deck = createDeckInstances(player1Cards);
  const p2Deck = createDeckInstances(player2Cards);
  // Le joueur qui COMMENCE reçoit une carte de moins (cf. startingHandSizeFor).
  // Le tirage se fait toujours dans le même ordre — p1 puis p2 — et `splice`
  // ne consomme pas la RNG : distribuer 3 au lieu de 4 ne décale donc pas le
  // flux aléatoire partagé par les deux clients.
  const p1Hand = p1Deck.splice(0, startingHandSizeFor(0, firstPlayerIndex));
  const p2Hand = p2Deck.splice(0, startingHandSizeFor(1, firstPlayerIndex));

  const makePlayer = (id: string, hand: CardInstance[], deck: CardInstance[], hero?: HeroDefinition | null): PlayerState => ({
    id,
    hero: { hp: pvDeDepart(hero), maxHp: pvDeDepart(hero), armor: 0, heroDefinition: hero ?? null, heroPowerUsedThisTurn: false, heroPowerActivationsUsed: 0 },
    emblems: [],
    mana: 0, maxMana: 0,
    hand, board: [], deck, graveyard: [],
    spellHistory: [],
    fatigueDamage: 0,
    ownedLimitedCardIds: [],
    // null = Épargne / Foi jamais déclenchée ⇒ compteur masqué (cf. PlayerState).
    epargne: null,
    foi: null,
    conquete: null,
    exploration: null,
    machine: null,
    // SINGULIER : figé ci-dessous, d'après le deck de DÉPART tel que soumis
    // (avant mulligan, avant toute carte générée). Jamais recalculé ensuite.
    singleton: false,
  });

  const p1 = makePlayer(player1Id, p1Hand, p1Deck, player1Hero);
  const p2 = makePlayer(player2Id, p2Hand, p2Deck, player2Hero);
  p1.singleton = isSingletonDeck(player1Cards);
  p2.singleton = isSingletonDeck(player2Cards);
  // Les capacités Singulier d'un joueur non singleton sont retirées de la vue
  // de ses cartes dès maintenant : la main de départ et le deck sont alignés
  // avant le premier tour (cf. lib/game/singulier.ts).
  syncSingulierPlayer(p1);
  syncSingulierPlayer(p2);
  // Identité figée sur le deck SOUMIS : seule la découverte s'en sert, et
  // l'état standard reste octet pour octet celui d'avant la variante.
  if (regles?.decouverteAlternee) {
    p1.identite = identiteDuDeck(player1Cards, player1Hero);
    p2.identite = identiteDuDeck(player2Cards, player2Hero);
  }

  return {
    players: [p1, p2],
    currentPlayerIndex: firstPlayerIndex,
    turnNumber: 0,
    turnStartedAt: 0,
    phase: "mulligan",
    winner: null,
    lastAction: null,
    mulliganReady: [false, false],
    // Snapshot the RNG position after seeding + the opening shuffle, so the
    // initial state already carries the stream both clients continue from.
    rngState,
    // Canonicalise pool order by id. Selection effects (Concentration,
    // Sélection, Renfort royal, Sélection magique) index/shuffle these pools
    // with the shared seeded RNG, so a divergent fetch order between the two
    // clients would select different cards → desync. Sorting at the engine
    // boundary makes the order independent of the caller's DB fetch order.
    allianceCardPool: allianceCardPool ? [...allianceCardPool].sort((a, b) => a.id - b.id) : undefined,
    allSpellsPool: allSpellsPool ? [...allSpellsPool].sort((a, b) => a.id - b.id) : undefined,
    formatCode: formatCode ?? null,
    ...(regles && Object.values(regles).some(Boolean) ? { regles } : {}),
  };
}

// ============================================================
// DISCARD (main → cimetière) + déclencheur Richesse
// ============================================================

// Richesse X : chaque défausse (de n'importe quel joueur) confère +X/+X
// permanent à toute créature en jeu portant le mot-clé. Tracké comme
// Nécrophagie (bonus permanent réappliqué par recalculateAuras côté ATK ;
// le PV/maxHealth est incrémenté directement car le recalc ne le réinitialise
// pas).
function triggerRichesse(players: PlayerState[]) {
  for (const p of players) {
    for (const unit of p.board) {
      if (hasKw(unit, "richesse")) {
        noterDeclenchement("richesse", cleCreature(unit));
        // X lu depuis [Richesse N] de effect_text (patron des automatiques
        // scalables : persecution, carnage). Repli mana/3 si non annoté.
        const x = parseXValuesFromEffectText(unit.card.effect_text)["richesse"]
          || Math.max(1, Math.floor(unit.card.mana_cost / 3));
        unit.richesseATKBonus += x;
        unit.richessePVBonus += x;
        unit.currentAttack += x;
        unit.currentHealth += x;
        unit.maxHealth += x;
      }
    }
  }
}

// Défausse la carte à `handIdx` de la main d'un joueur vers son cimetière et
// déclenche Richesse sur les deux plateaux. Point de passage UNIQUE de toutes
// les défausses (coût de défausse, Pillage, Combustion, pouvoir de héros,
// sorts…) pour que le réactif Richesse reste cohérent quelle qu'en soit la
// source. `players` doit contenir les deux joueurs (les deux plateaux). Renvoie
// la carte défaussée, ou null si l'index est hors borne.
function discardFromHand(
  player: PlayerState,
  handIdx: number,
  players: PlayerState[],
): CardInstance | null {
  if (handIdx < 0 || handIdx >= player.hand.length) return null;
  const [card] = player.hand.splice(handIdx, 1);
  player.graveyard.push(card);
  triggerRichesse(players);
  return card;
}

/** « Détruire » une carte qui n'est PAS sur le plateau : elle quitte le deck
 *  ou la main de son propriétaire pour son cimetière. Depuis la main, c'est une
 *  défausse (Richesse sonne) ; depuis le deck, un simple retrait — rien n'a été
 *  « défaussé ». Rend false si la carte n'est ni dans un deck ni dans une main
 *  (elle est sur le plateau, ou déjà au cimetière) : l'appelant garde alors le
 *  chemin plateau (PV à zéro, balayage). */
function destroyOutsideBoard(u: CardInstance, a: PlayerState, b: PlayerState): boolean {
  for (const p of [a, b]) {
    const iMain = p.hand.indexOf(u);
    if (iMain !== -1) { discardFromHand(p, iMain, [a, b]); return true; }
    const iDeck = p.deck.indexOf(u);
    if (iDeck !== -1) {
      p.deck.splice(iDeck, 1);
      p.graveyard.push(u);
      // Sans cela, seul le compteur du deck baissait : la carte est montrée
      // avant de rejoindre le cimetière.
      enterrementSink.push({ ownerId: p.id, cards: [u.card], variant: "destruction" });
      return true;
    }
  }
  return false;
}

// ============================================================
// AURA RECALCULATION
// ============================================================

// Force des ancêtres : seuil de créatures dans le cimetière du propriétaire à
// partir duquel le bonus +X/+Y s'allume.
export const FORCE_ANCETRES_GRAVEYARD_THRESHOLD = 7;

// Résolution du couple X/Y de Force des ancêtres, dans l'ordre : instance de
// mot-clé de la carte → valeurs conférées (grantedKeywordX/Y) → 1/1 par défaut.
// Même cascade qu'applyGloire.
function forceAncetresValues(inst: CardInstance): { x: number; y: number } {
  const kwInst = inst.card.keyword_instances?.find(i => i.id === "force_des_ancetres");
  const x = kwInst?.x ?? inst.grantedKeywordX["force_des_ancetres"] ?? 1;
  const y = kwInst?.y ?? inst.grantedKeywordY?.["force_des_ancetres"] ?? 1;
  return { x: Math.max(0, x), y: Math.max(0, y) };
}

/** X/Y de Pureté : instance de mot-clé → valeurs conférées → 1/1. */
function pureteValues(inst: CardInstance): { x: number; y: number } {
  const kwInst = inst.card.keyword_instances?.find(i => i.id === "purete");
  const x = kwInst?.x ?? inst.grantedKeywordX["purete"] ?? 1;
  const y = kwInst?.y ?? inst.grantedKeywordY?.["purete"] ?? 1;
  return { x: Math.max(0, x), y: Math.max(0, y) };
}

/** X/Y de Positionnement : instance de mot-clé → valeurs conférées → 1/1. */
function positionnementValues(inst: CardInstance): { x: number; y: number } {
  const kwInst = inst.card.keyword_instances?.find(i => i.id === "positionnement");
  const x = kwInst?.x ?? inst.grantedKeywordX["positionnement"] ?? 1;
  const y = kwInst?.y ?? inst.grantedKeywordY?.["positionnement"] ?? 1;
  return { x: Math.max(0, x), y: Math.max(0, y) };
}

/** Place exigée par le Positionnement d'une unité : celle que SA carte écrit,
 *  sinon celle reçue avec le don (objet, Conférer, Totem), sinon gauche. */
export function positionExigee(inst: Pick<CardInstance, "card" | "grantedKeywordPosition">): Position {
  const kwInst = inst.card.keyword_instances?.find(i => i.id === "positionnement");
  return positionValide(kwInst?.position ?? inst.grantedKeywordPosition?.["positionnement"]);
}

/** X/Y de Seuil Sacrificiel : instance de mot-clé → valeurs conférées → 1/1. */
function seuilSacrificielValues(inst: CardInstance): { x: number; y: number } {
  const kwInst = inst.card.keyword_instances?.find(i => i.id === "seuil_sacrificiel");
  const x = kwInst?.x ?? inst.grantedKeywordX["seuil_sacrificiel"] ?? 1;
  const y = kwInst?.y ?? inst.grantedKeywordY?.["seuil_sacrificiel"] ?? 1;
  return { x: Math.max(0, x), y: Math.max(0, y) };
}

/** Une aura conditionnelle +X/+Y (Force des ancêtres, Pureté, Seuil
 *  Sacrificiel, Positionnement) appliquée aux deux plateaux — cf. recalculateAuras. Chaque
 *  source active donne son X/Y à elle-même, ou, en portée « toutes », à toutes
 *  les AUTRES unités alliées ; plusieurs sources s'additionnent. */
function auraConditionnelle(
  player: PlayerState, opponent: PlayerState, kw: Keyword,
  champ: "forceAncetresHealthBonus" | "pureteHealthBonus" | "seuilSacrificielHealthBonus" | "positionnementHealthBonus",
  valeurs: (inst: CardInstance) => { x: number; y: number },
  condition: (owner: PlayerState) => boolean,
  // Condition propre à CHAQUE source (Positionnement : sa place sur le
  // plateau), en plus de celle du propriétaire.
  conditionSource?: (source: CardInstance, index: number, board: CardInstance[]) => boolean,
): void {
  for (const board of [player.board, opponent.board]) {
    const owner = board === player.board ? player : opponent;
    const sources = condition(owner)
      ? board.filter((s, i) => hasKw(s, kw) && (!conditionSource || conditionSource(s, i, board)))
      : [];
    for (const c of board) {
      let x = 0, y = 0;
      for (const s of sources) {
        const toutes = porteeValide(s.card.keyword_instances?.find(i => i.id === kw)?.targetScope, creatureScopes(kw)) === "all_allies";
        if (toutes ? s === c : s !== c) continue;
        const v = valeurs(s);
        x += v.x; y += v.y;
      }
      if (x > 0) c.currentAttack += x;
      const oldHP = c[champ] ?? 0;
      if (y !== oldHP) {
        const diff = y - oldHP;
        c.maxHealth += diff;
        c.currentHealth += diff;
        if (c.currentHealth < 1 && y < oldHP) c.currentHealth = 1; // don't kill via aura removal
        c[champ] = y;
      }
    }
  }
}

/** Pose un EMBLÈME sur un joueur, ou empile une pose supplémentaire du même.
 *
 *  Point d'entrée UNIQUE : pouvoir de héros (mode aura) comme capacité de carte
 *  (`effectKind: "emblem"`) passent par ici, pour que l'empilement et
 *  l'identité aient la même règle partout.
 *
 *  Deux emblèmes sont « le même » s'ils portent le même `abilityId` avec les
 *  mêmes paramètres, ou le même effet composé. La comparaison du composé se
 *  fait sur sa forme sérialisée : ce sont des données pures, sans référence ni
 *  cycle, et c'est ce qui permet à deux poses successives de la même carte de
 *  s'empiler au lieu de garnir la liste de doublons.
 *
 *  Le camp n'est PAS un champ de l'emblème : `target` est le joueur chez qui on
 *  range, donc celui que l'emblème affecte. */
function placeEmblem(target: PlayerState, emblem: import("./types").Emblem): void {
  if (!target.emblems) target.emblems = [];
  const memeComposé = (a?: import("./types").ComposedEffect, b?: import("./types").ComposedEffect) =>
    JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  const existant = target.emblems.find(e =>
    e.abilityId === emblem.abilityId
    && JSON.stringify(e.params ?? null) === JSON.stringify(emblem.params ?? null)
    && memeComposé(e.composed, emblem.composed)
    // La durée RESTANTE fait partie de l'identité : fusionner un emblème à 1
    // tour avec un autre à 3 en ferait expirer un trop tôt et l'autre trop tard.
    && e.duration === emblem.duration
    // Fierté de la faction : deux factions différents sont deux emblèmes distincts.
    && (e.sourceFaction ?? null) === (emblem.sourceFaction ?? null)
    && e.poseAuTour === emblem.poseAuTour
    // Un emblème « sous 15 PV » qui a déjà parlé n'absorbe pas une nouvelle
    // pose : celle-ci doit encore pouvoir parler, une fois.
    && !!e.lowHpFired === !!emblem.lowHpFired);
  if (existant) {
    existant.stacks += emblem.stacks;
    return;
  }
  // TOUJOURS en fin de tableau : l'ordre de `emblems` EST la chronologie de
  // pose, et c'est lui qui ordonne les emblèmes dans la file de fin de tour
  // (cf. buildTurnPhaseQueue, règle 2). Une insertion en tête ou un tri
  // inverserait des effets sans qu'aucun autre site ne s'en aperçoive.
  //
  // À noter : un ré-empilement (branche `existant` ci-dessus) hérite de la
  // position de l'ANCIEN. Deux poses du même emblème se résolvent donc à la
  // place de la première, même si un autre emblème a été posé entre-temps —
  // c'est le prix assumé de l'empilement.
  target.emblems.push({ ...emblem });
}

/** Une capacité composée est-elle EXÉCUTABLE en ligne ?
 *
 *  Non si c'est un EMBLÈME : son `composed` n'est pas un effet à jouer
 *  maintenant, c'est la charge utile qu'on dépose sur le joueur et qui se
 *  résoudra en fin de tour. Sans ce garde-fou, tout emblème composé s'exécutait
 *  DEUX fois — une à la pose par la pile composée, une en fin de tour. */
const composeExecutable = (c: import("./types").Capability): boolean =>
  !!c.composed && c.effectKind !== "emblem";

/** Pose les EMBLÈMES qu'une carte déclare pour un déclencheur donné.
 *
 *  Volontairement SÉPARÉ de la pile d'effets composés : poser un emblème est
 *  une écriture immédiate et sans cible (on ajoute une entrée à une liste), qui
 *  n'a donc rien à négocier avec le ciblage, l'ordre LIFO ni les pauses. Le
 *  faire passer par la pile n'apporterait que des façons de se tromper.
 *
 *  `side: "opponent"` range l'emblème chez l'adversaire — et comme le camp est
 *  implicite, il agira sur SON plateau. C'est toute la malédiction. */
function placeEmblemsForCard(
  card: Card,
  owner: PlayerState,
  opponent: PlayerState,
): void {
  for (const cap of getCapabilities(card)) {
    if (cap.effectKind !== "emblem") continue;
    const cible = cap.side === "opponent" ? opponent : owner;
    // Un emblème porte SOIT un composé, SOIT une capacité du registre.
    // Une durée de 0 ou négative n'a pas de sens : on la traite comme absente
    // (permanent) plutôt que de poser un emblème mort-né.
    const duree = cap.duration != null && cap.duration > 0 ? { duration: cap.duration } : {};
    // Le déclencheur de la capacité NE dit PAS quand poser — la pose a lieu à
    // l'arrivée de la carte — mais à quoi l'emblème RÉAGIRA, pour le reste de
    // la partie. Il voyage donc avec lui.
    //
    // FILET : une cadence à laquelle aucun emblème ne répond (`spell_resolution`,
    // la pioche) est ramenée au défaut plutôt que stockée telle quelle. Elle ne
    // peut venir que d'un défaut d'édition — l'éditeur ne proposait que
    // `spell_resolution` sur un sort — et la conserver poserait un emblème
    // définitivement muet, sans que rien ne le signale. Le repli vaut aussi pour
    // les cartes DÉJÀ enregistrées avec la cadence morte : elles se remettent à
    // parler sans qu'il faille les rouvrir.
    const quand = { trigger: isEmblemCadence(cap.trigger) ? cap.trigger : undefined };
    // « Début de tour » posé chez le joueur ACTIF : son début de tour est
    // passé, ce tour ne doit pas entamer sa durée (cf. Emblem.poseAuTour).
    const live = currentActionState;
    const tourPerdu = duree.duration != null && quand.trigger === "on_start_of_turn"
      && live != null && live.players[live.currentPlayerIndex] === cible
      ? { poseAuTour: live.turnNumber } : {};
    // Provenance figée à la pose : c'est le dernier instant où la carte est
    // encore là. Sans elle, une Sélection portée par un emblème abandonne en
    // silence (cf. `selCard` dans resolveComposedEffect).
    const provenance = { sourceAlliance: card.alliance ?? null, sourceAlignment: card.card_alignment ?? null };
    // Malédiction : posé chez l'adversaire. Vérité de jeu (hashée), lue par
    // l'orbite pour le liseré rouge — le porteur ne peut pas la déduire seul.
    const malediction = cible === opponent ? { malediction: true as const } : {};
    if (cap.composed) {
      placeEmblem(cible, { composed: cap.composed, stacks: 1, ...quand, ...duree, ...tourPerdu, ...provenance, ...malediction, sourceCardId: card.id, sourceName: card.name });
      continue;
    }
    // `params` n'est garni que s'il porte quelque chose : un objet de champs
    // `undefined` ne se compare pas comme son absence, et deux poses de la même
    // carte cesseraient de s'empiler.
    const params: import("./types").Emblem["params"] = {};
    if (cap.params?.x != null) params.amount = cap.params.x;
    if (cap.params?.y != null) params.amountY = cap.params.y;
    if (cap.params?.attack != null) params.attack = cap.params.attack;
    if (cap.params?.health != null) params.health = cap.params.health;
    placeEmblem(cible, {
      abilityId: cap.abilityId,
      ...(Object.keys(params).length ? { params } : {}),
      stacks: 1,
      ...quand,
      ...duree,
      ...malediction,
      sourceCardId: card.id,
      sourceName: card.name,
    });
  }
}

/** Fait PARLER les emblèmes composés d'un joueur pour un événement donné.
 *
 *  L'emblème surveille les créatures de SON PORTEUR : une malédiction rangée
 *  chez l'adversaire réagit donc à SES créatures, ce qui est précisément ce qui
 *  en fait une malédiction. Même règle que le camp implicite.
 *
 *  La fin et le début de tour n'entrent PAS ici : ils passent par
 *  `endOfTurnQueue` / `startOfTurnQueue`, seuls chemins capables de mettre le
 *  tour en pause sur un choix de cible. Les autres cadences se résolvent sans
 *  suspendre — on ne peut pas interrompre une attaque ou une mort pour ouvrir
 *  une modale.
 *
 *  Sans effet sur les emblèmes de REGISTRE : ceux-là sont des auras permanentes
 *  appliquées par `recalculateAuras`, ils n'ont rien à déclencher. */
function fireEmblemsForEvent(
  evenement: import("./types").CapabilityTrigger,
  porteur: PlayerState,
  autre: PlayerState,
): void {
  if (evenement === "on_end_of_turn" || evenement === "on_start_of_turn") return;
  (porteur.emblems ?? []).forEach((emblem, index) => {
    if (!emblem.composed) return;
    if ((emblem.trigger ?? "on_end_of_turn") !== evenement) return;
    // « Sous 15 PV » : une seule fois par emblème. Drapeau posé AVANT la
    // résolution — un effet qui blesse son propre héros ne le relance pas.
    if (evenement === "on_low_hp") {
      if (emblem.lowHpFired) return;
      emblem.lowHpFired = true;
    }
    noterEmblemeDeclenche(porteur.id, index);
    for (let n = 0; n < emblem.stacks; n++) {
      // Contexte d'origine posé ICI et non via `opts.emblemIndex` : ce dernier
      // ouvre aussi la modale des Sélections, ce que ce chemin (noSuspend) ne
      // veut pas.
      withDamageOrigin({ key: `e:${porteur.id}:${index}`, heroOwnerId: porteur.id }, () =>
        withComposedMode(triggerToKeywordMode(evenement), () =>
          resolveComposedEffect(emblem.composed!, null, porteur, autre, undefined, false,
            { trigger: evenement, noSuspend: true })));
    }
  });
}

export function recalculateAuras(player: PlayerState, opponent: PlayerState) {
  // SINGULIER : aligner les cartes AVANT de relire leurs mots-clés. Une carte
  // qui vient d'entrer chez un joueur non singleton (invocation, jeton, vol)
  // doit avoir perdu ses capacités Singulier avant que les auras ne la lisent —
  // la synchro de fin d'action arriverait trop tard pour cette lecture-ci.
  //
  // NEUTRALISATION : levée AVANT Singulier (elle a retiré après lui), puis
  // reposée une fois Singulier aligné — les auras ci-dessous lisent ainsi des
  // cartes déjà neutralisées (une Commandement neutralisée ne commande plus).
  leverNeutralisations(player, opponent, tourNeutralisation);
  syncSingulierPlayer(player);
  syncSingulierPlayer(opponent);
  poserNeutralisations(player, opponent, tourNeutralisation);

  // ── OBJETS : le lien porteur↔objet SE RÉPARE ICI ─────────────────────────
  //
  // Un objet pointe vers sa créature. Celle-ci peut quitter le plateau par une
  // douzaine de chemins — mort, Remontée en main, métamorphose, Conquête,
  // Domination, Retour différé, exil… Plutôt que d'apprendre le lien à chacun
  // (et d'en oublier un, silencieusement, le jour où un treizième apparaît), on
  // le VALIDE à chaque recalcul : si le porteur n'est plus sur le plateau de
  // son camp, l'objet se détache.
  //
  // C'est ce qui réalise la règle « l'objet survit à son porteur, déséquipé »
  // sans une seule ligne dans les chemins de mort.
  for (const p of [player, opponent]) {
    for (const o of objetsDe(p)) {
      if (o.equippedToInstanceId
        && !p.board.some(c => c.instanceId === o.equippedToInstanceId)) {
        o.equippedToInstanceId = null;
      }
    }
  }
  // ── PACTE DU DÉMON : même validation, pour le Démon lié en MAIN ──────────
  // Joué, défaussé, tué en main, renvoyé au deck, ou créature passée dans
  // l'autre camp : le Démon n'est plus dans la main du contrôleur, le pacte est
  // rompu et le +X/+X retiré. Les blessures RESTENT (arbitrage 2026-12-01) : on
  // retranche X aux PV courants, sans plancher — une pactisée blessée au-delà
  // de ses PV propres en meurt, par le balayage normal des morts.
  for (const p of [player, opponent]) {
    for (const c of p.board) {
      if (!c.pacteDemonId || p.hand.some(h => h.instanceId === c.pacteDemonId)) continue;
      const x = c.pacteBonus ?? 0;
      delete c.pacteDemonId;
      delete c.pacteBonus;
      c.maxHealth -= x;
      c.currentHealth -= x;
      // Le recalcul ne règle pas les morts : on le signale à la fin de
      // l'action (cf. `reglerPactesRompus`).
      if (c.currentHealth <= 0) pacteMortel = true;
    }
  }
  // ── PURGE des dons du passage PRÉCÉDENT (emblèmes, puis objets) ──────────
  //
  // `applyGrantedKeyword` AJOUTE et ne retire jamais : c'est ici, et nulle part
  // ailleurs, que les dons continus redeviennent réversibles. Une source qui a
  // disparu (emblème expiré, objet déséquipé) cesse simplement d'être reposée
  // plus bas, et son don s'en va avec elle.
  //
  // Hissé EN TÊTE — le bloc des emblèmes se trouvait après le calcul des auras.
  // Une purge est un retrait pur, sans effet de bord, donc déplaçable ; et il
  // FAUT qu'elle précède le don des objets, sinon `avaitDeja` verrait le don de
  // l'emblème du tour d'avant, conclurait que le mot-clé ne lui appartient pas,
  // et l'objet ne tracerait rien : son don deviendrait indéracinable.
  for (const p of [player, opponent]) {
    for (const c of p.board) {
      // Les VALEURS relevées par un don temporaire retombent d'abord, tant que
      // la carte porte encore les capacités où les réécrire.
      restaurerDonsTemporaires(c);
      if (c.emblemGrantedKeywords?.length) {
        const aRetirer = new Set(c.emblemGrantedKeywords);
        c.card = {
          ...c.card,
          keywords: (c.card.keywords as unknown as string[]).filter(k => !aRetirer.has(k)) as unknown as Keyword[],
        };
        c.emblemGrantedKeywords = [];
      }
      if (c.itemGrantedKeywords?.length) {
        const aRetirer = new Set(c.itemGrantedKeywords);
        c.card = {
          ...c.card,
          keywords: (c.card.keywords as unknown as string[]).filter(k => !aRetirer.has(k)) as unknown as Keyword[],
        };
        c.itemGrantedKeywords = [];
      }
      // Le SIDECAR, et c'est le retrait qui compte vraiment : plusieurs
      // résolveurs (buildTurnPhaseQueue en tête) balaient `keyword_instances`
      // sans jamais consulter `keywords`. Ne purger que la seconde laisserait
      // une Tempête d'objet partir à chaque fin de tour, pour toujours, sur une
      // créature désormais nue.
      if (c.itemGrantedInstances?.length) {
        const poses = c.itemGrantedInstances;
        c.card = {
          ...c.card,
          keyword_instances: (c.card.keyword_instances ?? []).filter(inst =>
            !poses.some(g => g.id === (inst.id as unknown as string) && g.mode === inst.mode)),
        };
        c.itemGrantedInstances = [];
      }
      // Les capacités COMPOSÉES greffées. Troisième canal, parce qu'un composé
      // ne vit ni dans `keywords` ni dans le sidecar : il n'existe que dans
      // `capabilities`.
      if (c.itemGrantedCapUids?.length) {
        const aRetirer = new Set(c.itemGrantedCapUids);
        c.card = {
          ...c.card,
          capabilities: (c.card.capabilities ?? []).filter(cap => !aRetirer.has(cap.uid)),
        };
        c.itemGrantedCapUids = [];
      }
    }
  }

  // ── DON des capacités de l'objet ÉQUIPÉ à son porteur ────────────────────
  //
  // « Les capacités d'un objet ne valent que porté » est réalisé ici, et d'une
  // seule façon : on les TRANSFÈRE à la créature. Le porteur les porte alors
  // comme les siennes, et toute la plomberie existante — déclencheurs, auras,
  // râles, combat — fonctionne sans en rien savoir. C'est aussi ce qui donne
  // son sens à « `on_play` devient l'équipement » : le don EST l'entrée en jeu
  // de la capacité.
  //
  // Placé AVANT le calcul des auras, contrairement au don des emblèmes : un
  // objet qui confère Commandement doit buffer les alliés dans la passe où il
  // est équipé, pas à la suivante. L'emblème garde son retard historique.
  for (const p of [player, opponent]) {
    for (const o of objetsDe(p)) {
      if (!o.equippedToInstanceId) continue;
      const porteur = p.board.find(c => c.instanceId === o.equippedToInstanceId);
      if (!porteur) continue;
      for (const slot of orderedKeywordSlots(o.card)) {
        const idPose = idMoteurDuDon(slot.id);
        const params = grantParamsFor(slot.id, slot.instance?.x, slot.instance?.y, slot.instance?.position);
        // On ne trace QUE ce qu'on ajoute réellement : un mot-clé que le porteur
        // possédait déjà (natif, ou donné par un sort) ne nous appartient pas et
        // ne doit pas partir avec l'objet.
        const avaitDeja = (porteur.card.keywords as unknown as string[]).includes(idPose);
        const instancesAvant = porteur.card.keyword_instances ?? [];

        // PAS de réarmement (dernier argument à faux) : cette boucle repasse à
        // chaque recalcul. Réarmer une Ombre y renverrait la créature dans
        // l'ombre juste après son attaque, indéfiniment — le défaut déjà
        // rencontré sur les auras d'emblème.
        applyGrantedKeyword(porteur, slot.id, params, false,
          slot.instance?.mode ? capTriggerForMode(slot.instance.mode) : undefined, true);

        if (!avaitDeja) (porteur.itemGrantedKeywords ??= []).push(idPose);
        // `applyGrantedKeyword` reconstruit le tableau en conservant l'identité
        // des anciennes entrées : ce qui n'y était pas vient d'être posé.
        const liees = slot.instance?.linkedCardIds;
        let posee = false;
        for (const inst of porteur.card.keyword_instances ?? []) {
          if (instancesAvant.includes(inst)) continue;
          posee = true;
          (porteur.itemGrantedInstances ??= []).push({
            id: inst.id as unknown as string, mode: inst.mode,
          });
        }
        // CARTES LIÉES (Tuteur, Compagnons, Transformation) : la désignation
        // vit sur l'instance de l'objet et doit suivre le don. Sans elle le
        // porteur héritait d'un Tuteur VIDE, muet à chaque déclenchement. Carte
        // recopiée plutôt que mutée : la lecture des capacités est mémoïsée par
        // identité de carte.
        if (posee && liees?.length) {
          porteur.card = {
            ...porteur.card,
            keyword_instances: (porteur.card.keyword_instances ?? []).map((inst) =>
              instancesAvant.includes(inst) ? inst : { ...inst, linkedCardIds: [...liees] }),
          };
        }
      }

      // EFFETS COMPOSÉS de l'objet — greffés sur la carte du porteur, d'où tous
      // les déclencheurs du moteur les trouveront sans en rien savoir : le râle
      // d'agonie, l'attaque, le retour, la fin de tour et l'activation lisent
      // tous `getCapabilities(creature.card)`.
      //
      // `on_play` est EXCLU, pour deux raisons qui vont dans le même sens. Il a
      // DÉJÀ été résolu, à la pose de l'objet (cf. la branche objet de
      // `playCard`) : le greffer le rendrait rejouable. Et il serait de toute
      // façon inerte — le porteur est en jeu depuis longtemps, rien ne rejouera
      // jamais son entrée.
      const composesDeLObjet = (o.card.capabilities ?? []).filter(
        cap => cap.composed && cap.trigger !== "on_play");
      if (composesDeLObjet.length > 0) {
        const dejaLa = new Set((porteur.card.capabilities ?? []).map(c => c.uid));
        const ajouts = composesDeLObjet
          .map(cap => ({ ...cap, uid: uidCapaciteObjet(o, cap.uid) }))
          .filter(cap => !dejaLa.has(cap.uid));
        if (ajouts.length > 0) {
          porteur.card = {
            ...porteur.card,
            capabilities: [...(porteur.card.capabilities ?? []), ...ajouts],
          };
          (porteur.itemGrantedCapUids ??= []).push(...ajouts.map(c => c.uid));
        }
      }
    }
  }

  /** Bonus d'objet d'une créature, par camp. Recalculé à chaque passe : c'est
   *  un bonus CONDITIONNÉ à un lien vivant, pas un acquis permanent. */
  // SOMME de tous les objets portés : un Maître d'arme en cumule plusieurs.
  const bonusObjetDe = (p: PlayerState, c: CardInstance): { atk: number; pv: number } =>
    bonusDesObjetsPortes(p, c.instanceId);

  // Reset ATK to base + permanent bonuses (not auras)
  for (const c of player.board) {
    let atk = c.card.attack ?? 0;
    atk += c.loyauteATKBonus;
    atk += c.summonBonusATK;
    atk += c.necrophagieATKBonus;
    atk += c.richesseATKBonus;
    atk += c.instinctDeMeuteATKBonus;
    atk += c.devorationATKBonus;
    atk += c.pacteBonus ?? 0;
    atk += bonusObjetDe(player, c).atk;
    c.currentAttack = atk;
  }
  for (const c of opponent.board) {
    let atk = c.card.attack ?? 0;
    atk += c.loyauteATKBonus;
    atk += c.summonBonusATK;
    atk += c.necrophagieATKBonus;
    atk += c.richesseATKBonus;
    atk += c.instinctDeMeuteATKBonus;
    atk += c.devorationATKBonus;
    atk += c.pacteBonus ?? 0;
    atk += bonusObjetDe(opponent, c).atk;
    c.currentAttack = atk;
  }

  // PV d'objet — comptabilité par DIFFÉRENTIEL, calquée sur `auraHealthBonus`.
  // Les PV sont un état (les dégâts subis doivent persister), on ne peut donc
  // pas les reconstruire comme l'ATK : on n'applique que l'ÉCART.
  //
  // Le plancher à 1 PV est le même que celui des auras, et pour la même raison :
  // RETIRER un bonus ne doit jamais tuer. Sacrifier son objet n'est pas un acte
  // létal, c'est un désencombrement.
  for (const p of [player, opponent]) {
    for (const c of p.board) {
      const nouveau = bonusObjetDe(p, c).pv;
      const ancien = c.equipHealthBonus ?? 0;
      if (nouveau === ancien) continue;
      const ecart = nouveau - ancien;
      c.maxHealth += ecart;
      c.currentHealth += ecart;
      if (c.currentHealth < 1 && ecart < 0) c.currentHealth = 1;
      c.equipHealthBonus = nouveau;
    }
  }

  // Loyauté: permanent on-summon bonus — NOT recalculated here (handled in playCard)

  // EMBLÈMES de registre. Fondus dans la logique d'aura de plateau ci-dessous :
  // un "Commandement" à N piles se comporte comme N unités Commandement
  // invisibles du côté de son PORTEUR. Le camp est implicite — un emblème rangé
  // chez l'adversaire agit donc sur SON plateau, ce qui fait la malédiction.
  const heroAuraStacks = (p: PlayerState, kwId: string): number =>
    (p.emblems ?? [])
      .filter(a => a.abilityId === kwId)
      .reduce((s, a) => s + a.stacks, 0);
  const playerCommandementStacks = heroAuraStacks(player, "commandement");
  const opponentCommandementStacks = heroAuraStacks(opponent, "commandement");
  // Un emblème de Terreur X vaut X par pile.
  const emblemesTerreur = (p: PlayerState): number =>
    (p.emblems ?? [])
      .filter(a => a.abilityId === "terreur")
      .reduce((s, a) => s + a.stacks * (a.params?.amount ?? KEYWORD_DEFAULT_X.terreur), 0);

  // TERREUR X : les unités ennemies perdent X ATK par porteur, X lu sur chacun,
  // plus les emblèmes de Terreur de son camp.
  const terreurDe = (p: PlayerState): number => p.board
    .filter(c => hasKw(c, "terreur"))
    .reduce((total, c) => {
      const propre = getKwX(c, "terreur", undefined, 0);
      return total + (propre > 0 ? propre : (c.grantedKeywordX["terreur"] ?? KEYWORD_DEFAULT_X.terreur));
    }, 0);
  const playerTerreurCount = terreurDe(player) + emblemesTerreur(player);
  const opponentTerreurCount = terreurDe(opponent) + emblemesTerreur(opponent);
  for (const c of opponent.board) {
    c.currentAttack = Math.max(0, c.currentAttack - playerTerreurCount);
  }
  for (const c of player.board) {
    c.currentAttack = Math.max(0, c.currentAttack - opponentTerreurCount);
  }

  // Pauvreté : une unité dotée de ce mot-clé perd autant d'ATK que le nombre
  // de cartes en main de SON adversaire (X dynamique, recalculé ici à chaque
  // changement d'état). Clampé à 0 comme Terreur.
  const playerHandSize = player.hand.length;
  const opponentHandSize = opponent.hand.length;
  for (const c of player.board) {
    if (hasKw(c, "pauvrete")) c.currentAttack = Math.max(0, c.currentAttack - opponentHandSize);
  }
  for (const c of opponent.board) {
    if (hasKw(c, "pauvrete")) c.currentAttack = Math.max(0, c.currentAttack - playerHandSize);
  }

  // COMMANDEMENT X : les alliés de même alliance gagnent +X/+X par unité
  // Commandement en jeu, plus les piles d'emblème du héros.
  //
  // X se lit sur CHAQUE porteur, pas une fois pour le plateau : deux capitaines
  // de la même alliance, l'un Commandement 1 et l'autre Commandement 3, donnent
  // +4/+4 — la somme, comme deux Commandements forfaitaires donnaient +2/+2.
  //
  // Ordre de lecture calqué sur Régénération X : le X de la carte d'abord, celui
  // d'un DON ensuite (une passive conférée ne pose aucune instance de mot-clé,
  // son amplitude ne voyage que par `grantedKeywordX`), le X implicite en
  // dernier — 1, l'ancien forfait, pour les 50 cartes qui n'en déclarent aucun.
  const commandementX = (c: CardInstance): number => {
    const propre = getKwX(c, "commandement", undefined, 0);
    return propre > 0 ? propre : (c.grantedKeywordX["commandement"] ?? KEYWORD_DEFAULT_X.commandement);
  };
  const playerHeroAlliance = player.hero.heroDefinition?.alliance ?? null;
  const opponentHeroAlliance = opponent.hero.heroDefinition?.alliance ?? null;
  for (const board of [player.board, opponent.board]) {
    const owner = board === player.board ? player : opponent;
    const ownerHeroAlliance = owner === player ? playerHeroAlliance : opponentHeroAlliance;
    const ownerHeroCmdStacks = owner === player ? playerCommandementStacks : opponentCommandementStacks;
    for (const ally of board) {
      let newAuraHP = 0;
      for (const c of board) {
        if (c !== ally && hasKw(c, "commandement") && c.card.alliance && ally.card.alliance === c.card.alliance) {
          const bonus = commandementX(c);
          ally.currentAttack += bonus;
          newAuraHP += bonus;
        }
      }
      // Hero aura "commandement" — stacks add +stacks/+stacks to allies of
      // the SAME alliance as the hero (matches Commandement's native scope).
      if (ownerHeroCmdStacks > 0 && ownerHeroAlliance && ally.card.alliance === ownerHeroAlliance) {
        ally.currentAttack += ownerHeroCmdStacks;
        newAuraHP += ownerHeroCmdStacks;
      }
      // Adjust HP based on change in aura bonus
      const oldAuraHP = ally.auraHealthBonus;
      if (newAuraHP !== oldAuraHP) {
        const diff = newAuraHP - oldAuraHP;
        ally.maxHealth += diff;
        ally.currentHealth += diff;
        if (ally.currentHealth < 1 && newAuraHP < oldAuraHP) ally.currentHealth = 1; // don't kill via aura removal
        ally.auraHealthBonus = newAuraHP;
      }
    }
  }

  // Hero auras — grant binary keywords (Bouclier divin, Vol, Provocation,
  // Charge, …) to every friendly creature of the hero's owner. Numeric auras
  // already handled above (commandement, terreur). Keywords with no aura
  // semantics (Impact, Inspiration, …) are silently ignored.
  for (const p of [player, opponent]) {
    for (const aura of p.emblems ?? []) {
      // Les emblèmes COMPOSÉS ne sont pas des états passifs : ils se résolvent
      // en fin ou en début de tour (buildTurnPhaseQueue), pas ici.
      if (!aura.abilityId) continue;
      if (aura.abilityId === "commandement" || aura.abilityId === "terreur") continue;
      // Fierté de la faction : l'emblème agit LUI-MÊME à la pose d'une unité (cf.
      // playCard). Le conférer ici ferait de chaque alliée un porteur de plus,
      // et le bonus se multiplierait par la taille du plateau.
      if (aura.abilityId === "fierte_de_la_faction") continue;
      // Même règle d'amplitude que les autres dons : sans elle, une aura de
      // Gloire accordait +1/+1 quelles que soient les valeurs du pouvoir.
      const params = grantParamsFor(aura.abilityId, aura.params?.amount, aura.params?.amountY);
      for (const ally of p.board) {
        // PAS de réarmement ici : cette boucle retourne à chaque
        // recalculateAuras. Réarmer une Ombre y renverrait l'unité dans
        // l'ombre juste après son attaque, pour toujours (cf.
        // rearmGrantedKeyword).
        // On ne trace QUE ce que l'emblème ajoute réellement : si la créature
        // portait déjà le mot-clé (natif, ou don d'un sort), il ne nous
        // appartient pas et ne doit pas être purgé au tour suivant.
        // Id MOTEUR (vol → ranged) : c'est lui qu'applyGrantedKeyword pose,
        // donc lui qu'il faut tracer — sinon la purge ci-dessus cherche `vol`,
        // ne trouve rien, et le don d'un emblème expiré reste à jamais.
        const idPose = idMoteurDuDon(aura.abilityId);
        const deja = (ally.card.keywords as unknown as string[]).includes(idPose);
        applyGrantedKeyword(ally, aura.abilityId, params, false, undefined, true);
        if (!deja) (ally.emblemGrantedKeywords ??= []).push(idPose);
      }
    }
  }

  // Gloire +X/+Y n'a RIEN à faire ici : contrairement à l'ancien Berserk (état
  // conditionnel recalculé à chaque passage), c'est un buff permanent appliqué
  // une fois pour toutes au moment où l'unité survit à des dégâts de combat
  // (cf. dealDamageToCreature). Le bonus vit donc dans les stats de base de
  // l'instance, comme Renforcement — le reset d'ATK en tête de fonction le
  // conserve naturellement.

  // Sang mêlé: +1 ATK et +1 PV par type de race différent parmi vos alliés.
  // Aura DYNAMIQUE (comme Commandement) : l'ATK est recalculé (reset ci-dessus),
  // les PV suivent via `sangMeleHealthBonus` avec diff pour monter/descendre
  // quand la diversité de races change (ex. mort d'un allié de race unique),
  // avec la garde « ne pas tuer par retrait d'aura ».
  // La réconciliation des PV tourne pour TOUTE créature (pas seulement celles
  // qui ont encore le mot-clé) : sans le mot-clé, uniqueRaces = 0 ramène le
  // bonus à zéro. Ainsi un Silence, qui retire « sang_mele », fait bien retomber
  // le bonus de PV (l'ATK, elle, n'est simplement plus ré-ajoutée). Sinon le
  // rollback, gardé derrière hasKw, ne se déclenchait jamais après un silence.
  for (const board of [player.board, opponent.board]) {
    for (const c of board) {
      const hasSangMele = hasKw(c, "sang_mele");
      const uniqueRaces = hasSangMele
        ? new Set(board.filter(a => a !== c).flatMap(a => cardRaces(a.card))).size
        : 0;
      if (hasSangMele) c.currentAttack += uniqueRaces;
      const oldHP = c.sangMeleHealthBonus;
      if (uniqueRaces !== oldHP) {
        const diff = uniqueRaces - oldHP;
        c.maxHealth += diff;
        c.currentHealth += diff;
        if (c.currentHealth < 1 && uniqueRaces < oldHP) c.currentHealth = 1; // don't kill via aura removal
        c.sangMeleHealthBonus = uniqueRaces;
      }
    }
  }

  // Auras conditionnelles +X/+Y — Force des ancêtres (cimetière d'au moins
  // FORCE_ANCETRES_GRAVEYARD_THRESHOLD créatures), Pureté (cimetière VIDE, sorts
  // compris) et Seuil Sacrificiel (deck à SEUIL_DECK_THRESHOLD cartes ou moins).
  // Condition lue sur le PROPRIÉTAIRE du plateau. Aura DYNAMIQUE (modèle Sang
  // mêlé) : l'ATK est ré-ajoutée ici (reset en tête de fonction), les PV suivent
  // via le champ `…HealthBonus` par différentiel, pour monter ET redescendre,
  // avec la garde « ne pas tuer par retrait d'aura ». La réconciliation tourne
  // pour TOUTE créature : sans source active (Silence, condition rompue) le
  // bonus visé vaut 0 et les PV retombent.
  //
  // PORTÉE (arbitrage de l'auteur, 2026-10-30) : par défaut la porteuse en
  // profite elle-même (« S ») ; en portée « toutes » (« A »), ce sont toutes les
  // AUTRES unités alliées, comme Renforcement. Plusieurs sources s'additionnent.
  auraConditionnelle(player, opponent, "force_des_ancetres", "forceAncetresHealthBonus", forceAncetresValues,
    (o) => o.graveyard.filter(g => g.card.card_type === "creature").length >= FORCE_ANCETRES_GRAVEYARD_THRESHOLD);
  auraConditionnelle(player, opponent, "purete", "pureteHealthBonus", pureteValues,
    (o) => o.graveyard.length === 0);
  auraConditionnelle(player, opponent, "seuil_sacrificiel", "seuilSacrificielHealthBonus", seuilSacrificielValues,
    (o) => o.deck.length <= SEUIL_DECK_THRESHOLD);
  // POSITIONNEMENT : la condition porte sur la SOURCE — sa place sur le plateau
  // de son propriétaire, relue à chaque passe (une arrivée, une mort, un vol la
  // déplacent). Cf. position.ts.
  auraConditionnelle(player, opponent, "positionnement", "positionnementHealthBonus", positionnementValues,
    () => true, (s, i, board) => tientPosition(board.length, i, positionExigee(s)));

  // Totem: gagne les capacités de toutes les unités de même race alliées
  for (const board of [player.board, opponent.board]) {
    for (const c of board) {
      if (hasKw(c, "totem") && c.card.race) {
        // Comptabilité des mots-clés COPIÉS, comme pour les emblèmes : sans
        // elle la copie était collante, et le Totem gardait les capacités d'une
        // unité morte ou repartie. On repart donc de ses mots-clés PROPRES, et
        // l'on ne copie que les mots-clés propres des autres — deux Totems de
        // même race s'entretiendraient sinon l'un l'autre indéfiniment.
        const propres = (u: CardInstance) => {
          const copies = new Set<string>(u.totemGrantedKeywords ?? []);
          return u.card.keywords.filter(k => !copies.has(k));
        };
        const siens = propres(c);
        const sameRaceKeywords = board
          .filter(a => a !== c && sharesRace(a.card, c.card))
          .flatMap(propres);
        const copies = [...new Set(sameRaceKeywords)].filter(k => !siens.includes(k));
        const newKeywords = [...siens, ...copies];
        const inchange = newKeywords.length === c.card.keywords.length
          && newKeywords.every(k => c.card.keywords.includes(k));
        if (!inchange) c.card = { ...c.card, keywords: newKeywords };
        c.totemGrantedKeywords = copies;
        // Positionnement copié : la place exigée suit celle de la source.
        if (copies.includes("positionnement" as Keyword)) {
          const src = board.find(a => a !== c && sharesRace(a.card, c.card) && propres(a).includes("positionnement" as Keyword));
          const pos = src ? positionExigee(src) : undefined;
          if (pos && c.grantedKeywordPosition?.["positionnement"] !== pos) {
            c.grantedKeywordPosition = { ...c.grantedKeywordPosition, positionnement: pos };
          }
        }
      }
    }
  }

  // Bravoure: double dégâts contre unités à ATK supérieure (handled in combat, no aura needed)

  // NEUTRALISATION, seconde pose : un objet, un emblème ou Totem a pu redonner
  // pendant ce passage une capacité neutralisée. Idempotente.
  poserNeutralisations(player, opponent, tourNeutralisation);
}

// ============================================================
// TURN MANAGEMENT
// ============================================================

export function startTurn(state: GameState): GameState {
  const pool = state.allianceCardPool;
  const allPool = state.allSpellsPool;
  const newState = cloneStateForAction(state);
  newState.allianceCardPool = pool;
  newState.allSpellsPool = allPool;
  const player = newState.players[newState.currentPlayerIndex];
  const opponent = newState.players[newState.currentPlayerIndex === 0 ? 1 : 0];
  // Frontière pour l'ÉCRAN : la fin du tour sortant (ses morts comprises) se
  // joue AVANT la bascule, la pioche et le Poison du tour qui s'ouvre.
  markAnimationCheckpoint("effet");

  newState.turnNumber++;
  // Les estampilles d'arrivée (Neutralisation) posées pendant ce début de tour
  // doivent porter le NOUVEAU numéro. Variable à part : `currentTurnNumber`
  // sert de graine (Faveur) et ne doit pas bouger en cours d'action.
  tourNeutralisation = newState.turnNumber;
  for (const p of newState.players) {
    // Synergie : « une fois par source et par tour ».
    for (const c of p.board) if (c.synergieSourcesThisTurn?.length) c.synergieSourcesThisTurn = [];
  }
  // Wall-clock anchor for the per-turn countdown timer. Both clients read
  // this from game state so their local TurnTimer renders the same value
  // (within their own clock skew, typically <100 ms with NTP) instead of
  // drifting from independently-started setInterval ticks.
  newState.turnStartedAt = Date.now();

  // Canalisation: reduce mana cost of spells (handled at play time, not here)

  if (player.maxMana < MAX_MANA) player.maxMana++;
  player.mana = player.maxMana;

  // TEMPO : le compteur de cartes jouées repart de zéro pour le joueur qui
  // entre. Sa première carte du tour est donc toujours une carte de Soleil et
  // jamais une carte de Lune, quel que soit ce qu'il a joué au tour précédent. Celui de l'adversaire est laissé
  // tel quel : il sera remis à zéro à SON tour, et personne ne le lit entre
  // temps (seul le joueur actif peut jouer une carte).
  player.cardsPlayedThisTurn = 0;

  // Qui était DÉJÀ en jeu au lever du tour.
  //
  // La boucle de réveil, plus bas, retire le mal d'invocation à tout le
  // plateau. Or plusieurs choses ajoutent des créatures ENTRE ce point et
  // elle — l'effet « à la pioche » qui invoque (Présage de l'Esprit Éveillé),
  // et le retour d'une unité volée par Corruption. Ces créatures arrivaient
  // avec leur mal d'invocation, que la boucle leur retirait aussitôt : elles
  // pouvaient attaquer le tour même de leur arrivée.
  //
  // On fige donc la liste ici : le réveil ne concernera que ceux qui étaient
  // là avant. Une créature apparue depuis garde ce que son invocation lui a
  // posé — mal d'invocation, ou pas de mal si elle a Traque.
  const dejaEnJeu = new Set(player.board.map((c) => c.instanceId));

  // DÉCOUVERTE (variante) : un tour sur deux, le joueur choisit 1 carte parmi 3
  // au lieu de piocher. Le choix est déposé dans le puits : la séquence de
  // début de tour se met en pause dessus (rapatrierLePuits) et reprend une fois
  // la carte choisie. Offre vide (vivier sans Communes de son alliance) ⇒ pioche.
  if (!(estTourDeDecouverte(newState) && poserDecouverte(newState, player))) {
    drawCard(player);
    // Frontière pour l'ÉCRAN : la pioche du tour. Le store place sa phase de
    // pioche à cette frontière ; sans elle (seul un effet « à la pioche » en
    // posait une), les effets de début de tour s'animaient AVANT la bascule et
    // la carte piochée. Unique par action : si la carte a un effet « à la
    // pioche », triggerOnDraw l'a déjà posée au même instant.
    markAnimationCheckpoint("pioche");
  }

  // Return Corruption-stolen units to opponent at start of owner's turn
  for (const creature of [...opponent.board]) {
    if (creature.originalOwnerId === player.id) {
      opponent.board = opponent.board.filter(c => c !== creature);
      // Fin de la Corruption : sa Traque s'en va, une Traque de naissance reste.
      retirerTraqueDeCorruption(creature);
      creature.hasSummoningSickness = !hasKw(creature, "charge");
      if (placeLibreUnite(player)) {
        player.board.push(creature);
      } else {
        player.graveyard.push(creature);
      }
      creature.originalOwnerId = null;
      creature.trueOwnerId = null;
    }
  }

  // Malédictions lancées par une ACTION : portées par le joueur, elles tombent
  // au même moment que celles des créatures.
  if (player.maledictions?.length) {
    const ids = new Set(player.maledictions);
    opponent.board = opponent.board.filter(c => !ids.has(c.instanceId));
    // Un effet composé peut viser n'importe quel camp : une unité du lanceur
    // maudite par lui-même est exilée aussi.
    player.board = player.board.filter(c => !ids.has(c.instanceId));
    // Carte maudite EN MAIN (« maudit une unité ennemie en main ») : restée en
    // main, elle est exilée de là ; jouée entre-temps, elle l'est du plateau.
    // Sans cela la malédiction d'une carte gardée en main ne faisait rien.
    opponent.hand = opponent.hand.filter(c => !ids.has(c.instanceId));
    player.hand = player.hand.filter(c => !ids.has(c.instanceId));
    // … et au CIMETIÈRE : la malédiction suit la carte. Une unité maudite puis
    // tuée, ou maudite directement au cimetière, en est retirée — plus de
    // résurrection ni d'exhumation possibles.
    opponent.graveyard = opponent.graveyard.filter(c => !ids.has(c.instanceId));
    player.graveyard = player.graveyard.filter(c => !ids.has(c.instanceId));
    delete player.maledictions;
  }

  // Process Malédiction: exile cursed enemy units at start of their owner's turn
  for (const creature of [...player.board]) {
    if (creature.maledictionTargetId) {
      // Portée « toutes » : les victimes supplémentaires partent en même temps.
      const ids = new Set([creature.maledictionTargetId, ...(creature.maledictionExtraIds ?? [])]);
      // Exiled — not added to graveyard
      opponent.board = opponent.board.filter(c => !ids.has(c.instanceId));
      creature.maledictionTargetId = null;
      delete creature.maledictionExtraIds;
    }
  }

  for (const creature of player.board) {
    creature.hasAttacked = false;
    // Cf. `dejaEnJeu` : une créature arrivée depuis le début de ce tour n'est
    // pas « réveillée », elle vient de naître.
    if (dejaEnJeu.has(creature.instanceId)) creature.hasSummoningSickness = false;
    creature.attacksRemaining = maxAttacksFor(creature);
    creature.targetsAttackedThisTurn = [];
    // Untap at the start of OWNER's turn — MTG-strict semantics.
    creature.tapped = false;

    // Reset esquive for the new turn
    creature.esquiveUsedThisTurn = false;

    // Paralysie : la créature est encore paralysée pendant TOUT son
    // tour (icône + descriptif l'affichent), elle ne peut pas attaquer.
    // Le flag est nettoyé en fin de tour (endTurn) pour que le joueur
    // affecté voie pourquoi sa créature reste inerte.
    if (creature.isParalyzed) {
      creature.attacksRemaining = 0;
      creature.hasSummoningSickness = true;
    }
    // fureurActive idem : on conserve le bonus ATK pendant le tour de
    // l'affecté, le reset arrive en endTurn.

    // Lycanthropie X: permanent transformation into X/X token with Traque
    if (hasKw(creature, "lycanthropie") && !creature.hasTransformedLycanthropie) {
      creature.hasTransformedLycanthropie = true;
      noterDeclenchement("lycanthropie", cleCreature(creature));
      const xVals = parseXValuesFromEffectText(creature.card.effect_text);
      const x = xVals["lycanthropie"] || Math.max(1, Math.floor(creature.card.mana_cost / 2));
      const tmpl = findTokenTemplate(creature.card.lycanthropie_token_id);
      const fallbackRace = tmpl?.race ?? creature.card.race;
      // Keep original keywords except lycanthropie, add charge (Traque)
      const newKeywords = creature.card.keywords.filter(kw => kw !== "lycanthropie");
      if (!newKeywords.includes("charge")) newKeywords.push("charge");
      // Stat formula stays X/X (X computed above) — the token only owns the
      // visual, name and base keywords for the transformed form.
      let tokenCard: Card = {
        id: -1,
        name: `${fallbackRace || creature.card.name}`,
        mana_cost: creature.card.mana_cost,
        card_type: "creature",
        attack: x,
        health: x,
        effect_text: `Lycanthropie ${x}/${x}`,
        keywords: newKeywords,
        spell_keywords: null,
        spell_effects: null,
        image_url: null,
        race: fallbackRace,
        alliance: creature.card.alliance,
        faction: creature.card.faction,
      };
      tokenCard = applyTokenTemplate(tokenCard, tmpl);
      creature.card = tokenCard;
      creature.currentAttack = x + creature.summonBonusATK + creature.necrophagieATKBonus + creature.richesseATKBonus + creature.loyauteATKBonus;
      creature.currentHealth = x + creature.necrophagiePVBonus + creature.richessePVBonus + creature.loyautePVBonus + (creature.pacteBonus ?? 0);
      creature.maxHealth = x + creature.necrophagiePVBonus + creature.richessePVBonus + creature.loyautePVBonus + (creature.pacteBonus ?? 0);
      // Les PV viennent d'être réécrits SANS les bonus d'aura : leurs compteurs
      // différentiels repartent de zéro, pour que le recalcul des auras les
      // repose. Laissés tels quels, il ne voyait aucun écart — la forme
      // transformée sortait sans ses PV d'aura, puis en perdait autant (qu'elle
      // n'avait jamais eus) au départ de la source.
      creature.auraHealthBonus = 0;
      creature.sangMeleHealthBonus = 0;
      creature.equipHealthBonus = 0;
      creature.forceAncetresHealthBonus = 0;
      creature.seuilSacrificielHealthBonus = 0;
      creature.pureteHealthBonus = 0;
      creature.positionnementHealthBonus = 0;
      creature.hasSummoningSickness = false; // Traque
    }

    // Régénération X : +X PV au début de votre tour. Repli à 2 — la capacité
    // était forfaitaire (2 PV) avant de devenir scalable, et les cartes d'alors
    // ne portent aucun X : sans ce défaut elles se soigneraient d'un cran de
    // moins du jour au lendemain.
    if (hasKw(creature, "regeneration")) {
      noterDeclenchement("regeneration", cleCreature(creature));
      // Ordre de lecture calqué sur Résistance X : le X de la carte d'abord,
      // celui d'un DON ensuite (une passive conférée ne pose pas d'instance,
      // son amplitude ne voyage que par `grantedKeywordX`), 2 en dernier.
      const propre = getKwX(creature, "regeneration", undefined, 0);
      const regenX = propre > 0 ? propre : (creature.grantedKeywordX["regeneration"] ?? KEYWORD_DEFAULT_X.regeneration);
      creature.currentHealth = Math.min(creature.maxHealth, creature.currentHealth + regenX);
    }

    // Poison tick: -1 HP
    if (creature.isPoisoned) {
      creature.currentHealth -= 1;
      // Hors canal de dégâts, mais une blessure au sens de Blessure. Le Poison
      // est SA propre source, distincte de la créature qui a empoisonné.
      noteWound(creature, { key: "poison" });
      reporterAuPacte(creature, 1, player);
    }
  }

  // Clean creatures killed by poison
  const poisonDead = cleanDeadCreatures(player);
  processDeathTriggers(poisonDead, player, opponent);

  player.hero.heroPowerUsedThisTurn = false;

  recalculateAuras(player, opponent);

  // Fatigue: drawCard above can take HP ≤ 0 when the deck is empty. Without
  // this check the game loop continues silently — the victory/defeat screen
  // is gated by state.phase === "finished", which is only set inside
  // checkWinCondition. Other actions (playCard / attack / hero_power)
  // already run it at their tail; startTurn was missing.
  checkWinCondition(newState);
  if (newState.phase === "finished") return newState;

  // DÉCLENCHEURS « DÉBUT DE TOUR » du joueur ENTRANT — en dernier, une fois la
  // pioche faite, le plateau réveillé, Régénération et Poison réglés : la
  // créature qui parle est vivante, détapée et prête (arbitrage d'auteur). Même
  // file ordonnée que la fin de tour ; une cible « au choix » y ouvre le
  // sélecteur au joueur entrant, dont c'est le tour (cf. advanceTurnPhase).
  newState.startOfTurnQueue = buildTurnPhaseQueue(player, "start_of_turn");
  // RETARD X : décompte d'un tour, et les effets arrivés à terme passent APRÈS
  // tous les effets de début de tour déjà en jeu (plateau, main, emblèmes).
  newState.startOfTurnQueue.push(...buildRetardSteps(player));
  // Frontière pour l'ÉCRAN : la fin du tour adverse, la bascule et la pioche se
  // jouent AVANT les effets de début de tour. Sans elle, un dégât de fin de
  // tour et un dégât de début de tour partaient dans la même salve.
  if (newState.startOfTurnQueue.length > 0) markAnimationCheckpoint("effet");
  return advanceStartOfTurn(newState);
}

function drawCard(player: PlayerState, autoPlayDepth = 0): CardInstance | null {
  if (player.deck.length === 0) {
    player.fatigueDamage++;
    dealDamageToHero(player.hero, player.fatigueDamage, null, player);
    return null;
  }
  const card = player.deck.shift()!;
  // Cycle éternel: auto-play if flagged
  if (card.cycleEternelAutoPlay && card.card.card_type === "creature" && placeLibreUnite(player)) {
    card.cycleEternelAutoPlay = false;
    card.hasSummoningSickness = true;
    player.board.push(card);
    // La créature recyclée ARRIVE EN JEU au lieu de rejoindre la main : elle ne
    // doit donc pas consommer la pioche. On tire une carte de REMPLACEMENT.
    // La chaîne s'arrête d'elle-même (plateau plein ⇒ plus d'auto-play, deck
    // vide ⇒ fatigue) ; le compteur de profondeur reste un garde-fou explicite,
    // borné par le nombre de places sur le plateau.
    if (autoPlayDepth < MAX_BOARD_SIZE) drawCard(player, autoPlayDepth + 1);
    return card;
  }
  // INFESTATION : la copie piochée est invoquée d'office — ou DÉTRUITE si le
  // plateau est plein (arbitrage de l'auteur ; ce n'est pas une mort : elle n'a
  // jamais été en jeu, aucun râle). Dans les deux cas elle ne consomme pas la
  // pioche : une carte de remplacement est tirée, avec la même borne que Cycle
  // éternel. Ni effet d'entrée ni effet de pioche.
  if (card.infestationAutoSummon && card.card.card_type === "creature" && autoPlayDepth < MAX_BOARD_SIZE) {
    card.infestationAutoSummon = false;
    if (placeLibreUnite(player)) {
      card.hasSummoningSickness = true;
      player.board.push(card);
      // Sans annonce, la copie apparaissait en jeu sans que rien ne dise d'où
      // elle venait : le joueur croyait qu'Infestation ne faisait rien.
      eclosionSink.push({ ownerId: player.id, cards: [card.card] });
    } else {
      player.graveyard.push(card);
    }
    drawCard(player, autoPlayDepth + 1);
    return card;
  }
  if (player.hand.length >= MAX_HAND_SIZE) {
    player.graveyard.push(card);
    return null;
  }
  player.hand.push(card);
  // La carte a ATTEINT LA MAIN : c'est la seule situation où le déclencheur
  // « à la pioche » part (cf. triggerOnDraw pour les trois sorties écartées
  // au-dessus : fatigue, main pleine, auto-jeu de Cycle éternel).
  triggerOnDraw(card, player);
  return card;
}

/** Profondeur maximale d'ENCHAÎNEMENT des déclencheurs « à la pioche ».
 *
 *  Un effet « à la pioche : piochez une carte » se rappelle par un chemin que
 *  le paramètre `autoPlayDepth` de `drawCard` ne voit pas : l'effet repart d'un
 *  résolveur, qui appelle `drawCard` à neuf, à profondeur 0. Il faut donc un
 *  compteur de RÉ-ENTRANCE, tenu ici.
 *
 *  Sans lui, la chaîne ne s'arrête aujourd'hui que par accident — main pleine
 *  ou deck vide. Une carte qui se remet elle-même dans le deck (Retour différé,
 *  Creuser) tournerait sans fin.
 *
 *  8 : une profondeur déjà absurde en jeu, assez basse pour couper net. */
const MAX_DRAW_TRIGGER_DEPTH = 8;
let drawTriggerDepth = 0;

/** Déclencheur « À LA PIOCHE » : exécute les effets de la carte tirée dont le
 *  mode vaut "draw". Même patron que `triggerReturnToHand` — la source est en
 *  MAIN, pas en jeu.
 *
 *  Ne concerne QUE la carte qui vient d'être tirée : ce n'est pas un réactif
 *  « chaque fois que vous piochez » porté par une unité du plateau.
 *
 *  Trois pioches ne le déclenchent PAS, et c'est voulu :
 *   - la fatigue (aucune carte n'est tirée) ;
 *   - la main pleine (la carte part au cimetière — elle n'atteint pas la main) ;
 *   - l'auto-jeu de Cycle éternel (la carte arrive sur le PLATEAU).
 *  Même règle que `on_return`, qui ne se déclenche que si la créature atteint
 *  effectivement la main. La main de départ et le mulligan n'en relèvent pas
 *  non plus : ils prennent leurs cartes par `deck.splice`, sans passer ici.
 *
 *  `opponent` est retrouvé via `currentBoardPlayers`, publié par
 *  `cloneStateForAction` — `drawCard` ne reçoit que son joueur, et les 16 sites
 *  d'appel n'ont pas à changer de signature pour autant. Hors action (test
 *  appelant un handler en direct) la référence est vide : le déclencheur
 *  fizzle proprement, comme le fait déjà `currentCardPools`.
 *
 *  L'enchaînement est borné par `drawTriggerDepth` (cf. MAX_DRAW_TRIGGER_DEPTH). */
function triggerOnDraw(ci: CardInstance, owner: PlayerState): void {
  if (drawTriggerDepth >= MAX_DRAW_TRIGGER_DEPTH) return;
  const insts = (ci.card.keyword_instances ?? []).filter(k => k.mode === "draw");
  const composedCaps = getCapabilities(ci.card).some(c => composeExecutable(c) && c.trigger === "on_draw");
  if (insts.length === 0 && !composedCaps) return;

  const opponent = currentBoardPlayers.find(p => p !== owner);
  if (!opponent) return; // hors action : rien à résoudre proprement

  // Poussé APRÈS toutes les sorties sèches : on n'annonce que les pioches dont
  // l'effet part vraiment (une carte sans mode "draw" ne révèle rien).
  drawTriggerSink.push({ card: ci.card, ownerId: owner.id });

  // FRONTIÈRE DE PIOCHE. Posée ici, et pas dans `drawCard` : seules les pioches
  // dont un effet part vraiment méritent une vague à elles. La carte a déjà
  // rejoint la main (drawCard la pousse avant d'appeler ce déclencheur), donc
  // l'instantané montre la main complète et le plateau encore intact — ce que
  // le joueur doit voir AVANT que l'effet ne frappe.
  markAnimationCheckpoint("pioche");

  drawTriggerDepth++;
  try {
    for (const inst of insts) {
      resolveCuratedKeywordEffect(inst.id, inst.x ?? 1, ci, owner, opponent, undefined, inst);
    }
    // Effets composés à la pioche (modèle hybride).
    runComposedCapsForCard(ci.card, "on_draw", ci, owner, opponent);
  } finally {
    drawTriggerDepth--;
  }

  // Règlement des morts, sur les DEUX camps. Indispensable ici et pas
  // délégable à l'appelant : la pioche principale a lieu dans `startTurn`, qui
  // ne balaie que le plateau du joueur actif (ses morts par poison). Un effet
  // à la pioche qui tue une unité ADVERSE laissait donc un cadavre à 0 PV sur
  // le plateau — vu en partie avec « Présage du Masque Courroucé ».
  // Même forme et même ORDRE que les autres sites autonomes (tapActivate,
  // settleSpellDeaths) : propriétaire d'abord, adversaire ensuite, parce que
  // `processDeathTriggers` consomme de la RNG et qu'inverser les deux ferait
  // diverger les clients d'une partie en ligne.
  settleDeathsBothSides(owner, opponent);
  recalculateAuras(owner, opponent);
}

// Concentration X: replace each spell currently in `player.hand` with a
// random spell drawn from `pool` whose mana_cost is exactly `original + x`.
// The replacement instance carries `manaCostReduction = x` so playing it
// costs the same as the original (effective cost = mana_cost − reduction).
// If no candidate exists for a given spell, the original is kept untouched
// (fail-safe). Creatures in hand are never touched.
function applyConcentration(player: PlayerState, x: number, pool: Card[] | undefined): void {
  if (x <= 0 || !pool || pool.length === 0) return;
  for (let i = 0; i < player.hand.length; i++) {
    const inst = player.hand[i];
    if (inst.card.card_type !== "spell") continue;
    const targetCost = inst.card.mana_cost + x;
    const candidates = pool.filter(c => c.card_type === "spell" && c.mana_cost === targetCost);
    if (candidates.length === 0) continue;
    const picked = candidates[Math.floor(rng() * candidates.length)];
    const replacement = createCardInstance(picked);
    replacement.manaCostReduction = x;
    player.hand[i] = replacement;
  }
}

export function endTurn(state: GameState): GameState {
  // IDEMPOTENCE. Une fin de tour déjà EN PAUSE sur un choix ne doit jamais être
  // relancée : `endTurn` reconstruit la file depuis zéro, donc un second
  // `end_turn` rejouait TOUTE la séquence et ré-empilait ses déclencheurs
  // (constaté : pending=1 → pending=2, effets de fin de tour doublés).
  // La garde du store (« aucune action tant que pendingTriggers n'est pas
  // vide ») ne suffit pas : elle n'est pas autoritaire, et le rejeu d'actions
  // (gap-recovery, resync) entre directement ici.
  if (state.endTurnPending) {
    console.warn("[end-turn] end_turn ignoré : une fin de tour est déjà en pause sur un choix");
    return state;
  }
  // Même garde pour un DÉBUT de tour en pause : le joueur entrant doit trancher
  // son choix avant de pouvoir rendre la main (la garde du store le retient
  // déjà, mais le rejeu d'actions entre directement ici).
  if (state.startOfTurnQueue !== undefined) {
    if ((state.pendingTriggers?.length ?? 0) > 0) {
      console.warn("[start-turn] end_turn ignoré : un début de tour est encore en pause sur un choix");
      return state;
    }
    // Pause ORPHELINE : la file est encore définie mais plus aucun choix ne la
    // retient (le choix a disparu sans que la file soit reprise). Vu en partie
    // le 2026-10-30 : `startOfTurnQueue: []`, aucun pendingTrigger — END TURN
    // refusé pour toujours. On termine le début de tour, puis on enchaîne.
    console.warn("[start-turn] début de tour en pause sans choix : reprise avant la fin de tour");
    state = advanceStartOfTurn(cloneStateForAction(state));
    if (state.startOfTurnQueue !== undefined || (state.pendingTriggers?.length ?? 0) > 0) return state;
  }
  const pool = state.allianceCardPool;
  const allPool = state.allSpellsPool;
  const newState = cloneStateForAction(state);
  newState.allianceCardPool = pool;
  newState.allSpellsPool = allPool;

  // Option B : un effet composé « au choix » resté EN SUSPENS à la fin du tour
  // de son propriétaire (chrono expiré, aucune cible désignée) ne doit pas
  // fuiter au tour adverse — où il se résoudrait automatiquement, potentiellement
  // contre son propre camp. On draine la pile en mode « fizzle » TANT QUE c'est
  // encore son tour : les choix non désignés sont abandonnés, les effets non
  // interactifs empilés se résolvent normalement. (cf. drainStack / Jeune Archère)
  drainStack(newState, { fizzleUnresolvedChoices: true });

  // Déclencheurs « fin de tour » du joueur SORTANT (contrôleur), avant la purge
  // des statuts et la bascule, pendant que c'est encore son tour. Les effets à
  // cible « au choix » sont mis en file (pendingTriggers) et résolus par le
  // joueur ; les autres (soi/auto/aléatoire/toutes) sont appliqués tout de suite.
  // Séquence de fin de tour STRICTEMENT ordonnée gauche→droite (tous régimes
  // confondus). On construit la file ordonnée des effets du joueur sortant puis
  // on la traite : les automatiques se résolvent en ligne, et dès qu'un effet
  // INTERACTIF est atteint la séquence se met en pause (endOfTurnQueue persistée)
  // et reprend — automatiques suivants compris — après la résolution du joueur.
  // Cf. advanceEndOfTurn / resolvePendingTrigger.
  newState.endOfTurnQueue = buildTurnPhaseQueue(newState.players[newState.currentPlayerIndex], "end_of_turn");
  // Les emblèmes de cadence « fin de tour » sont déjà dans la file ci-dessus
  // (buildTurnPhaseQueue) : c'est le seul chemin capable de mettre le tour en
  // PAUSE sur un choix de cible, d'où son traitement à part.
  return advanceEndOfTurn(newState);
}

/** Les deux PHASES de tour qui font parler le plateau par une file ordonnée :
 *  la fin du tour (joueur sortant) et le début du tour (joueur entrant). Même
 *  mécanique, même contrat d'ordre, deux vocabulaires. */
type TurnPhase = "end_of_turn" | "start_of_turn";
const TURN_PHASES: Record<TurnPhase, {
  trigger: import("./types").CapabilityTrigger;
  inHand: import("./types").CapabilityTrigger;
  /** Déclencheur « tant qu'elle est au cimetière » de la phase, s'il existe. */
  inGraveyard?: import("./types").CapabilityTrigger;
  /** Suffixe de l'id des déclencheurs d'EMBLÈME en attente (seule identité
   *  stable sans source en jeu). */
  emblemIdSuffix: string;
}> = {
  end_of_turn: { trigger: "on_end_of_turn", inHand: "on_end_of_turn_in_hand", inGraveyard: "on_end_of_turn_in_graveyard", emblemIdSuffix: "#eot" },
  start_of_turn: { trigger: "on_start_of_turn", inHand: "on_start_of_turn_in_hand", emblemIdSuffix: "#sot" },
};

/** Construit la file ORDONNÉE des effets d'une phase de tour pour un joueur —
 *  le SORTANT en fin de tour, l'ENTRANT en début de tour.
 *
 *  L'ordre est un CONTRAT, verrouillé par end-of-turn-creature-emblem-order.test.ts :
 *
 *   1. toutes les CRÉATURES d'abord, dans l'ordre strict du plateau
 *      (gauche→droite) ; pour chacune, ses mots-clés curés dans le mode de la
 *      phase (ordre du tableau) puis ses capacités composées au déclencheur de
 *      la phase (ordre de getCapabilities) ;
 *   2. les EMBLÈMES ensuite, dans l'ordre de `player.emblems` — c'est-à-dire
 *      l'ordre CHRONOLOGIQUE de première pose, que `placeEmblem` garantit en
 *      n'ajoutant qu'en fin de tableau. Une pile de N résout l'effet N fois
 *      d'affilée, avant de passer à l'emblème suivant.
 *
 *  Les deux règles ne tiennent qu'à l'ordre des boucles ci-dessous et à celui du
 *  tableau `emblems` : ni tri, ni insertion en tête ici ou dans placeEmblem. */
/** RETARD X — début de tour du joueur : décompte ses Retards (unités de SON
 *  plateau, donc celles qu'il contrôle, et ses sorts retardés) et rend les pas
 *  arrivés à terme : unités de gauche à droite, puis sorts dans l'ordre de
 *  lancement. Un Retard ne part qu'une fois : l'entrée quitte son registre. */
function buildRetardSteps(joueur: PlayerState): import("./types").EndOfTurnStep[] {
  const steps: import("./types").EndOfTurnStep[] = [];
  for (const creature of joueur.board) {
    for (const e of tickRetards(creature)) steps.push({ sourceInstanceId: creature.instanceId, retardKey: e.key });
  }
  if (joueur.delayedSpells?.length) {
    const rest: import("./types").DelayedSpell[] = [];
    for (const d of joueur.delayedSpells) {
      if (d.turnsLeft - 1 <= 0) steps.push({ sourceInstanceId: "", delayedSpell: d });
      else rest.push({ ...d, turnsLeft: d.turnsLeft - 1 });
    }
    joueur.delayedSpells = rest.length > 0 ? rest : undefined;
  }
  return steps;
}

/** RETARD X d'un SORT arrivé à terme. Sans cible à désigner (ou cible au
 *  cimetière, que le sélecteur de début de tour ne sait pas montrer), l'effet se
 *  résout comme un sort relancé, cibles tirées au hasard. Sinon un déclencheur
 *  en attente demande la cible au lanceur ; aucune cible éligible ⇒ l'effet est
 *  perdu. Rend true quand la file doit se mettre en pause. */
function resolveDelayedSpellStep(
  state: GameState,
  caster: PlayerState,
  opponent: PlayerState,
  d: import("./types").DelayedSpell,
): boolean {
  const slots = getSpellTargetSlots(d.card).filter(sl => requiresPlayerSelection(sl.type));
  const auCimetiere = slots.some(sl => sl.type === "friendly_graveyard" || sl.type === "friendly_graveyard_to_board");
  if (slots.length === 0 || auCimetiere) {
    castSpellWithRandomTargets(state, caster, opponent, d.card);
    return false;
  }
  const trig: import("./types").PendingTrigger = {
    id: `delayed_${d.id}`,
    controllerId: caster.id,
    sourceInstanceId: null,
    delayedSpell: { card: d.card, slots },
  };
  if (endOfTurnTriggerTargets(state, trig).length === 0) return false;
  (state.pendingTriggers ??= []).push(trig);
  return true;
}

/** Résout un sort retardé sur les cibles choisies (une par créneau, dans
 *  l'ordre), avec l'animation d'un sort relancé. */
function resolveDelayedSpellWithTargets(
  state: GameState,
  caster: PlayerState,
  opponent: PlayerState,
  ds: { card: Card; slots: SpellTargetSlot[] },
  ids: string[] | undefined,
): void {
  const targetMap: Record<string, string> = {};
  ds.slots.forEach((sl, i) => {
    const id = ids?.[i];
    if (id) targetMap[sl.slot] = id;
  });
  const pIdx = state.players.indexOf(caster);
  const oIdx = state.players.indexOf(opponent);
  const animTargetIds = [...new Set(Object.values(targetMap))].map(id =>
    id === "enemy_hero" ? `__hero_${oIdx}__`
    : id === "friendly_hero" ? `__hero_${pIdx}__`
    : id,
  );
  (state.recastEvents ??= []).push({ card: ds.card, targetIds: animTargetIds });
  resolveSpellCard(state, caster, opponent, ds.card, targetMap);
}

function buildTurnPhaseQueue(joueur: PlayerState, phase: TurnPhase): import("./types").EndOfTurnStep[] {
  const spec = TURN_PHASES[phase];
  const steps: import("./types").EndOfTurnStep[] = [];
  for (const creature of joueur.board) {
    for (const inst of creature.card.keyword_instances ?? []) {
      if (inst.mode === phase) steps.push({ sourceInstanceId: creature.instanceId, curated: inst });
    }
    for (const cap of getCapabilities(creature.card)) {
      if (composeExecutable(cap) && cap.trigger === spec.trigger) {
        steps.push({ sourceInstanceId: creature.instanceId, capUid: cap.uid });
      }
    }
  }
  // Cartes EN MAIN (créatures) portant un effet « …, en main » : après le
  // plateau, avant les emblèmes, dans l'ordre de la main. Source = l'instance
  // en main ; l'effet s'y résout (buff self accumulé tour après tour).
  const modeEnMain = `${phase}_in_hand` as import("./types").KeywordMode;
  for (const carte of joueur.hand) {
    if (carte.card.card_type !== "creature") continue;
    // Capacités CURÉES conférées « …, en main » (mode de zone), puis composées.
    for (const inst of carte.card.keyword_instances ?? []) {
      if (inst.mode === modeEnMain) steps.push({ sourceInstanceId: carte.instanceId, curated: inst, inHand: true });
    }
    for (const cap of getCapabilities(carte.card)) {
      if (composeExecutable(cap) && cap.trigger === spec.inHand) {
        steps.push({ sourceInstanceId: carte.instanceId, capUid: cap.uid, inHand: true });
      }
    }
  }
  // Créatures AU CIMETIÈRE portant un effet « …, au cimetière » : après la
  // main, avant les emblèmes, dans l'ordre du cimetière (plus ancienne d'abord).
  if (spec.inGraveyard) {
    for (const carte of joueur.graveyard) {
      if (carte.card.card_type !== "creature") continue;
      for (const inst of carte.card.keyword_instances ?? []) {
        if (inst.mode === "end_of_turn_in_graveyard") steps.push({ sourceInstanceId: carte.instanceId, curated: inst, inGraveyard: true });
      }
      for (const cap of getCapabilities(carte.card)) {
        if (composeExecutable(cap) && cap.trigger === spec.inGraveyard) {
          steps.push({ sourceInstanceId: carte.instanceId, capUid: cap.uid, inGraveyard: true });
        }
      }
    }
  }
  // EMBLÈMES composés, APRÈS toutes les créatures : le plateau parle d'abord,
  // les effets permanents ensuite. Une pile de N résout l'effet N fois.
  (joueur.emblems ?? []).forEach((emblem, i) => {
    if (!emblem.composed) return;
    // SEULS les emblèmes de la cadence de CETTE phase entrent dans la file. Sans
    // ce filtre, un emblème qui guette l'entrée en jeu parlait AUSSI à chaque
    // fin de tour — deux fois plutôt qu'une, et sur le mauvais événement.
    if ((emblem.trigger ?? "on_end_of_turn") !== spec.trigger) return;
    for (let n = 0; n < emblem.stacks; n++) {
      steps.push({ sourceInstanceId: "", emblemIndex: i });
    }
  });
  return steps;
}

/** Verse dans `state.pendingTriggers` les choix déposés dans le puits pendant
 *  l'action en cours. Le puits n'est rattaché à l'état qu'à la FIN de l'action
 *  (applyAction) : une séquence de phase qui doit savoir, en cours de route,
 *  si un choix l'attend doit donc les rapatrier elle-même. Sans doublon : le
 *  « OU » et les frames suspendues testent déjà les deux listes. */
function rapatrierLePuits(state: GameState): boolean {
  if (pendingTriggerSink.length === 0) return false;
  const file = (state.pendingTriggers ??= []);
  for (const t of pendingTriggerSink) {
    if (!file.some(x => x.id === t.id)) file.push(t);
  }
  pendingTriggerSink = [];
  return true;
}

/** Met la séquence de phase EN PAUSE sur le déclencheur interactif qui vient
 *  d'être empilé. En fin de tour, c'est la bascule qui est différée
 *  (`endTurnPending`) ; en début de tour, elle est déjà faite — la file
 *  persistante suffit, et la garde du store (aucune action tant que
 *  `pendingTriggers` n'est pas vide) retient le joueur entrant. */
function pauseTurnPhase(newState: GameState, phase: TurnPhase): GameState {
  if (phase === "end_of_turn") newState.endTurnPending = true;
  return newState;
}

/** Traite la file de la phase DANS L'ORDRE : résout les effets automatiques en
 *  ligne et, au premier effet interactif (Sélection* ou composé « au choix »
 *  non-self avec cible éligible), met UN pendingTrigger et rend la main (pause).
 *  Reprend à la même position au prochain appel. File épuisée → finalisation
 *  de la phase. C'est ce qui garantit l'ordre strict gauche→droite tous régimes
 *  confondus : un automatique situé après un interactif ne se résout qu'une
 *  fois cet interactif tranché.
 *
 *  Le joueur dont on lit la file est TOUJOURS le joueur actif : le sortant en
 *  fin de tour (la bascule attend), l'entrant en début de tour (elle est faite). */
function advanceTurnPhase(newState: GameState, phase: TurnPhase): GameState {
  const spec = TURN_PHASES[phase];
  const actif = newState.players[newState.currentPlayerIndex];
  const opponent = newState.players[newState.currentPlayerIndex === 0 ? 1 : 0];
  const queue = phase === "end_of_turn" ? newState.endOfTurnQueue : newState.startOfTurnQueue;
  const finalize = phase === "end_of_turn" ? finalizeEndOfTurn : finalizeStartOfTurn;
  if (!queue) return finalize(newState);

  // Frontière pour l'ÉCRAN entre deux pas de la file : sans elle, tous les
  // effets de fin (ou de début) de tour partaient dans la même salve. Posée en
  // TÊTE de l'itération suivante — un pas a plusieurs sorties (`continue`) —
  // et après la boucle pour le dernier pas.
  let pasPrecedent = false;
  while (queue.length > 0) {
    if (pasPrecedent) markAnimationCheckpoint("effet");
    pasPrecedent = true;
    // Un effet résolu EN LIGNE au pas précédent (mot-clé curé ciblé, Sélection
    // composée de créature, râle d'agonie) a pu déposer un choix dans le puits.
    // Sans rapatriement, la file continuait de se vider et le tour basculait
    // par-dessus : le joueur entrant héritait du choix du sortant.
    if (rapatrierLePuits(newState)) return pauseTurnPhase(newState, phase); // PAUSE
    const step = queue[0];

    // EMBLÈME composé : traité AVANT la garde « source absente » ci-dessous, et
    // c'est le point délicat de tout ce lot. Un emblème n'a pas de source en
    // jeu — sa source est morte, ou c'était un sort. Laisser le pas franchir
    // cette garde le ferait écarter à tous les coups, en silence.
    if (step.emblemIndex != null) {
      queue.shift();
      const emblem = (actif.emblems ?? [])[step.emblemIndex];
      if (!emblem?.composed) continue;
      // Cible « au choix » non-self : même pause que pour une créature. L'id du
      // déclencheur porte l'indice de l'emblème, seule identité stable dont on
      // dispose sans source en jeu.
      if (attendUnChoix(emblem.composed.target)) {
        const trig: import("./types").PendingTrigger = {
          id: `emblem_${step.emblemIndex}${spec.emblemIdSuffix}`,
          controllerId: actif.id,
          sourceInstanceId: null,
          emblemIndex: step.emblemIndex,
        };
        if (endOfTurnTriggerTargets(newState, trig).length > 0) {
          (newState.pendingTriggers ??= []).push(trig);
          return pauseTurnPhase(newState, phase); // PAUSE
        }
        continue; // aucune cible éligible → no-op
      }
      // `sourceCard` et `emblemIndex` : sans eux, une Sélection portée par un
      // emblème abandonnait en silence (source absente → `selCard` indéfini),
      // et, ce mur franchi, retombait sur le tirage aléatoire faute d'être
      // reconnue comme provenance interactive. Même défaut, et même correctif,
      // que pour les sorts — troisième provenance sans instance source.
      const avant = pendingTriggerSink.length;
      noterEmblemeDeclenche(actif.id, step.emblemIndex);
      withComposedMode(phase, () =>
        resolveComposedEffect(emblem.composed!, null, actif, opponent, undefined, false,
          {
            trigger: spec.trigger,
            emblemIndex: step.emblemIndex!,
            sourceCard: {
              alliance: emblem.sourceAlliance ?? null,
              card_alignment: emblem.sourceAlignment ?? null,
              id: emblem.sourceCardId ?? -1,
            } as Card,
          }));
      // La Sélection ne SUSPEND pas d'elle-même : elle dépose son déclencheur
      // dans le puits et rend la main. Sans cette pause, la file continuait de
      // se vider et le tour basculait par-dessus une modale jamais montrée.
      // Les cibles « au choix » plus haut, elles, mettent la pause elles-mêmes —
      // d'où ce second point de suspension, pour les contenus qui puisent dans
      // la COLLECTION et n'ont donc pas de TargetSpec.
      if (pendingTriggerSink.length > avant) return pauseTurnPhase(newState, phase); // PAUSE
      continue;
    }

    // RETARD X d'un SORT : pas de source en jeu (comme un emblème), traité
    // avant la garde « source absente ».
    if (step.delayedSpell) {
      queue.shift();
      if (resolveDelayedSpellStep(newState, actif, opponent, step.delayedSpell)) return pauseTurnPhase(newState, phase); // PAUSE
      continue;
    }

    const creature = step.inHand
      ? actif.hand.find(c => c.instanceId === step.sourceInstanceId)
      : step.inGraveyard
        ? actif.graveyard.find(c => c.instanceId === step.sourceInstanceId)
        : actif.board.find(c => c.instanceId === step.sourceInstanceId);
    // Source partie du plateau (ou de la main) entre pause et reprise → on saute ses effets.
    if (!creature) { queue.shift(); continue; }
    // Source ABATTUE par un effet situé à sa GAUCHE : elle ne parle plus. Les
    // morts n'étant balayées qu'à la fin de la séquence (finalisation), elle
    // est encore physiquement sur le plateau — d'où ce test explicite sur les
    // PV. Sans lui, une créature tuée par son voisin résolvait quand même son
    // propre effet avant de rejoindre le cimetière.
    // Même doctrine que le ciblage, qui écarte déjà les unités à 0 PV du
    // plateau comme des « cadavres en sursis », et que la résolution des sorts,
    // qui règle ses morts après chaque effet.
    if (!step.inHand && !step.inGraveyard && creature.currentHealth <= 0) { queue.shift(); continue; }

    // RETARD X d'une unité arrivé à terme : la capacité doit encore être portée
    // (un Silence l'a effacée). Elle reprend alors le chemin ordinaire d'un pas
    // curé ou composé — mêmes pauses sur une cible au choix.
    if (step.retardKey) {
      queue.shift();
      const r = resolveRetardKey(creature.card, step.retardKey);
      if (!r) continue;
      queue.unshift(r.curated
        ? { sourceInstanceId: creature.instanceId, curated: r.curated, fromRetard: true }
        : { sourceInstanceId: creature.instanceId, capUid: r.capUid });
      continue;
    }

    if (step.curated) {
      const inst = step.curated;
      queue.shift();
      // L'instance voyage avec le pas, figée à la construction de la file : un
      // Silence posé par un pas situé à GAUCHE ne l'atteignait donc pas, et la
      // capacité partait quand même. Même re-vérification que pour un pas
      // composé (qui recherche sa capacité par uid) ; le Retard vient de faire
      // la sienne juste au-dessus.
      if (!step.fromRetard
        && !(creature.card.keyword_instances ?? []).some(i => i.id === inst.id && i.mode === inst.mode)) continue;
      // Sélection / Sélection magique / Renfort Royal : interactif (modale
      // « 1 parmi 3 »). File seulement s'il existe une carte éligible.
      if (inst.id === "selection" || inst.id === "selection_magique" || inst.id === "renfort_royal" || inst.id === "tresor") {
        const options = selectionCardsForKeyword(inst.id, newState, inst.x ?? 0, creature.card, undefined, creature.instanceId, inst.randomX === true, inst.minX);
        if (options.length > 0) {
          (newState.pendingTriggers ??= []).push({
            id: `${creature.instanceId}#${inst.id}`,
            controllerId: actif.id,
            sourceInstanceId: creature.instanceId,
            selectionType: inst.id,
            selectionOptionIds: options.map(c => c.id),
          });
          return pauseTurnPhase(newState, phase); // PAUSE
        }
        continue; // aucune carte offerte → no-op
      }
      // Traque du destin : interactif (modale des cartes du dessus du deck),
      // comme à l'invocation. Sans cette pause, le moteur tirait la carte au
      // hasard et le joueur la recevait sans avoir rien choisi.
      if (inst.id === "traque_du_destin" && actif.deck.length > 0) {
        (newState.pendingTriggers ??= []).push({
          id: `${creature.instanceId}#traque_du_destin`,
          controllerId: actif.id,
          sourceInstanceId: creature.instanceId,
          deckPick: "traque_du_destin",
          x: inst.x ?? getTraqueDuDestinX(creature.card),
        });
        return pauseTurnPhase(newState, phase); // PAUSE
      }
      // Divination : même fenêtre, même raison. Sans elle la carte gardée sur
      // le dessus était tirée au sort, ce qui vide la capacité de son sens.
      if (inst.id === "divination" && actif.deck.length > 0) {
        (newState.pendingTriggers ??= []).push({
          id: `${creature.instanceId}#divination`,
          controllerId: actif.id,
          sourceInstanceId: creature.instanceId,
          deckPick: "divination",
          x: 3,
        });
        return pauseTurnPhase(newState, phase); // PAUSE
      }
      // Autres mots-clés curés : résolution immédiate (non interactive).
      resolveCuratedKeywordEffect(inst.id, inst.x ?? 1, creature, actif, opponent, undefined, inst);
      continue;
    }

    // Effet composé au déclencheur de la phase (ou « en main »).
    const cap = getCapabilities(creature.card).find(c => c.uid === step.capUid && c.composed);
    queue.shift();
    if (!cap || !cap.composed) continue;
    // « OU » : les branches d'un choix ne se résolvent pas l'une après l'autre.
    // Elles partent sur la pile d'effets — seul endroit qui sache poser la
    // question — et leurs autres pas quittent la file. Sans cela, la fin de
    // tour résolvait CHAQUE branche (Contresort ET Exclusion sur une même carte).
    if (cap.alternative === true && !step.inHand && !step.inGraveyard) {
      const branches = getCapabilities(creature.card).filter(c =>
        composeExecutable(c) && c.trigger === cap.trigger && c.alternative === true);
      if (branches.length >= 2) {
        const uids = new Set(branches.map(b => b.uid));
        for (let i = queue.length - 1; i >= 0; i--) {
          const q = queue[i];
          if (q.sourceInstanceId === creature.instanceId && q.capUid != null && uids.has(q.capUid) && !q.inHand && !q.inGraveyard) queue.splice(i, 1);
        }
        pushFrames(newState, buildComposedFrames(creature.card, cap.trigger, creature, actif.id, undefined, undefined,
          { only: (c) => uids.has(c.uid) }));
        drainStack(newState);
        if (rapatrierLePuits(newState)) return pauseTurnPhase(newState, phase); // PAUSE
        continue;
      }
    }
    if (step.inHand || step.inGraveyard) {
      // Depuis la main ou le cimetière : jamais de pause (aucun sélecteur ne
      // peut s'ancrer sur une source hors plateau) — un « au choix » retombe sur
      // le repli déterministe de selectComposedTargets.
      const trigger = step.inGraveyard ? spec.inGraveyard! : spec.inHand;
      withComposedMode(phase, () =>
        resolveComposedEffect(cap.composed!, creature, actif, opponent, undefined, false,
          { trigger, capUid: cap.uid }));
      continue;
    }
    // `entity: "self"` vise toujours la source → jamais mis en file de choix
    // (déterministe, cf. régression Ours Maudit). Un « au choix » non-self avec
    // au moins une cible éligible met la séquence en pause.
    if (attendUnChoix(cap.composed.target)) {
      const trig: import("./types").PendingTrigger = {
        id: `${creature.instanceId}#${cap.uid}`,
        controllerId: actif.id,
        sourceInstanceId: creature.instanceId,
        capUid: cap.uid,
      };
      if (endOfTurnTriggerTargets(newState, trig).length > 0) {
        (newState.pendingTriggers ??= []).push(trig);
        return pauseTurnPhase(newState, phase); // PAUSE
      }
      continue; // aucune cible éligible → no-op (pas de soft-lock)
    }
    withComposedMode(phase, () =>
      resolveComposedEffect(cap.composed!, creature, actif, opponent, undefined, false,
        { trigger: spec.trigger, capUid: cap.uid }));
  }

  if (pasPrecedent) markAnimationCheckpoint("effet");
  // Le DERNIER pas de la file a pu, lui aussi, déposer un choix.
  if (rapatrierLePuits(newState)) return pauseTurnPhase(newState, phase); // PAUSE
  // File épuisée : plus aucun effet de la phase → finalisation.
  if (phase === "end_of_turn") newState.endOfTurnQueue = undefined;
  else newState.startOfTurnQueue = undefined;
  return finalize(newState);
}

/** Fin de tour : la file `endOfTurnQueue`, puis `finalizeEndOfTurn`. */
function advanceEndOfTurn(newState: GameState): GameState {
  return advanceTurnPhase(newState, "end_of_turn");
}

/** Début de tour : la file `startOfTurnQueue`, puis `finalizeStartOfTurn`. */
function advanceStartOfTurn(newState: GameState): GameState {
  return advanceTurnPhase(newState, "start_of_turn");
}

/** Finalise le début de tour une fois TOUS ses effets traités : nettoyage des
 *  morts + râles d'agonie (deux camps), auras, victoire. Rien à basculer — le
 *  tour est déjà celui du joueur entrant ; s'il reste des choix (râles
 *  interactifs), ils se résolvent par `resolvePendingTrigger` comme n'importe
 *  quel choix en cours de tour. */
function finalizeStartOfTurn(newState: GameState): GameState {
  const entrant = newState.players[newState.currentPlayerIndex];
  const opponent = newState.players[newState.currentPlayerIndex === 0 ? 1 : 0];
  const deadIn = cleanDeadCreatures(entrant);
  const deadOpp = cleanDeadCreatures(opponent);
  processDeathTriggers(deadIn, entrant, opponent);
  processDeathTriggers(deadOpp, opponent, entrant);
  recalculateAuras(entrant, opponent);
  checkWinCondition(newState);
  // Un choix devenu insoluble (sa cible est morte dans la même fournée)
  // bloquerait le joueur entrant devant un plateau inerte : on purge d'abord.
  pruneUnresolvableTriggers(newState);
  return newState;
}

/** Un déclencheur en attente offre-t-il ENCORE un choix au joueur ?
 *
 *  `advanceEndOfTurn` vérifie l'éligibilité AVANT d'empiler, mais les cibles
 *  peuvent s'évaporer entre la mise en file et la résolution : un effet
 *  automatique situé plus à droite dans la même file tue le dernier allié
 *  éligible, une Sélection voit son pool disparaître… Le déclencheur devient
 *  alors ORPHELIN — et c'était un blocage total : côté client
 *  `pendingTriggerOverlay` n'a rien à proposer (aucune modale, aucun surlignage)
 *  pendant que la garde de `dispatchAction` refuse en silence toute action tant
 *  que la file n'est pas vide. Le plateau restait cliquable et inerte.
 *
 *  On le teste donc côté MOTEUR, seul endroit autoritaire, et les orphelins
 *  sont purgés (cf. pruneUnresolvableTriggers). */
function triggerIsResolvable(state: GameState, trigger: import("./types").PendingTrigger): boolean {
  // « OU » : les branches voyagent AVEC le déclencheur, il y a donc toujours
  // quelque chose à demander. Sans cette ligne, il tombait dans le repli « rien
  // à demander au joueur » tout en bas et se faisait purger — la pile serait
  // restée suspendue pour toujours, plateau inerte.
  if (trigger.alternativeOptions?.length) return true;
  if (trigger.frameId) return endOfTurnTriggerTargets(state, trigger).length > 0;
  if (trigger.deckPick) {
    const controller = state.players.find(p => p.id === trigger.controllerId);
    return (controller?.deck.length ?? 0) > 0;
  }
  if (trigger.selectionType) {
    const ids = new Set([
      ...(state.allianceCardPool ?? []).map(c => c.id),
      ...(state.allSpellsPool ?? []).map(c => c.id),
    ]);
    return (trigger.selectionOptionIds ?? []).some(id => ids.has(id));
  }
  if (trigger.delayedSpell) return endOfTurnTriggerTargets(state, trigger).length > 0;
  // `emblemIndex` autant que `capUid` : un EMBLÈME « au choix » de fin de tour
  // ne porte ni l'un ni l'autre des autres marqueurs (pas de capUid, pas de kw,
  // pas de source en jeu). Sans ce test il tombait dans le repli « rien à
  // demander au joueur » plus bas et se faisait PURGER — l'effet disparaissait
  // en silence, alors que `endOfTurnTriggerTargets` sait très bien lui bâtir un
  // pool (cf. sa branche emblemIndex).
  if (trigger.capUid || trigger.emblemIndex != null) return endOfTurnTriggerTargets(state, trigger).length > 0;
  if (trigger.kw) {
    const controller = state.players.find(p => p.id === trigger.controllerId);
    const other = state.players.find(p => p.id !== trigger.controllerId);
    if (!controller || !other) return false;
    return deferredKwTargetIds(trigger.kw, controller, other, trigger.sourceInstanceId).length > 0;
  }
  // Ni sélection, ni capacité, ni mot-clé : rien à demander au joueur. Le
  // client n'en ferait rien non plus — on ne le garde pas en file.
  return false;
}

/** Retire de la file les déclencheurs devenus insolubles. Retourne true si la
 *  file a changé, pour que l'appelant relance la séquence. */
function pruneUnresolvableTriggers(state: GameState): boolean {
  const queue = state.pendingTriggers;
  if (!queue || queue.length === 0) return false;
  const kept = queue.filter(t => triggerIsResolvable(state, t));
  if (kept.length === queue.length) return false;
  for (const t of queue) {
    if (kept.includes(t)) continue;
    console.warn(`[end-turn] déclencheur orphelin purgé (plus aucun choix possible) : ${t.id}`);
    // Frame suspendue dont toutes les cibles ont disparu : on la libère, sinon
    // la pile resterait figée sur une question sans réponse possible. Le drain
    // de fin d'action la résout (à vide) à sa place.
    const frame = t.frameId ? frameEnAttente(state, t.frameId) : undefined;
    if (frame) { frame.awaitingChoice = false; frame.noSuspend = true; }
  }
  state.pendingTriggers = kept;
  return true;
}

/** Finalise la fin de tour une fois TOUS les effets fin-de-tour traités :
 *  nettoyage des morts + râles d'agonie (deux camps), auras, victoire. Si des
 *  choix interactifs (ex. Remontée à la mort) restent, on diffère la bascule ;
 *  sinon on bascule (finishEndTurn). */
function finalizeEndOfTurn(newState: GameState): GameState {
  const outgoing = newState.players[newState.currentPlayerIndex];
  const opponent = newState.players[newState.currentPlayerIndex === 0 ? 1 : 0];
  const deadOut = cleanDeadCreatures(outgoing);
  const deadOpp = cleanDeadCreatures(opponent);
  processDeathTriggers(deadOut, outgoing, opponent);
  processDeathTriggers(deadOpp, opponent, outgoing);
  recalculateAuras(outgoing, opponent);
  checkWinCondition(newState);

  // Les râles d'agonie ci-dessus peuvent avoir empilé des choix devenus
  // insolubles (leur cible est morte dans la même fournée). Différer la bascule
  // sur un tel déclencheur, c'est bloquer la partie : on purge d'abord.
  // Leurs choix sont encore dans le PUITS : on les rapatrie avant de décider,
  // sinon la bascule passait par-dessus (choix du sortant posé au tour entrant).
  rapatrierLePuits(newState);
  pruneUnresolvableTriggers(newState);
  if ((newState.pendingTriggers?.length ?? 0) > 0) {
    newState.endTurnPending = true;
    return newState;
  }
  return finishEndTurn(newState);
}

// Purge des statuts du joueur sortant + bascule du tour + startTurn. Séparé
// d'endTurn pour pouvoir être différé après la résolution des déclencheurs
// « fin de tour » interactifs. `newState` est déjà cloné par l'appelant.
function finishEndTurn(newState: GameState): GameState {
  newState.endTurnPending = false;

  // EMBLÈMES ÉPHÉMÈRES du joueur sortant : on décompte ICI, et pas dans
  // finalizeEndOfTurn — celui-ci est ré-entré tant qu'un choix reste en attente,
  // et décompterait deux fois. finishEndTurn est le point de bascule UNIQUE.
  //
  // Le décompte a lieu APRÈS la file de fin de tour, donc après que l'emblème
  // s'est résolu : un emblème à 1 agit une dernière fois avant de disparaître.
  {
    const sortant = newState.players[newState.currentPlayerIndex];
    if (sortant.emblems?.length) {
      for (const e of sortant.emblems) {
        // Posé ce tour-ci, après son propre début de tour : ce tour ne compte pas.
        if (e.poseAuTour === newState.turnNumber) continue;
        if (e.duration != null) e.duration -= 1;
      }
      sortant.emblems = sortant.emblems.filter(e => e.duration == null || e.duration > 0);
    }
  }
  // Expire one-turn statuses on the OUTGOING player's creatures: they were
  // visible (icon + statut row) during the player's whole turn so the
  // user understood why a paralyzed creature couldn't act, and we now
  // clear them as the turn ends. This used to happen in startTurn for
  // the same player, which made the status pop off the moment the
  // affected player's turn began — exactly when they were trying to
  // diagnose what was happening.
  const outgoing = newState.players[newState.currentPlayerIndex];
  // Entrave X : chaque fin de tour du camp paralysé consomme un tour ; la
  // paralysie ne tombe qu'au dernier.
  for (const creature of outgoing.board) {
    // Neutralisation composée : même décompte que la paralysie.
    if ((creature.neutralisationTurnsLeft ?? 0) > 0) {
      creature.neutralisationTurnsLeft! -= 1;
      if (creature.neutralisationTurnsLeft! <= 0) delete creature.neutralisationTurnsLeft;
    }
    if (creature.isParalyzed) {
      const restant = (creature.paralysisTurnsLeft ?? 1) - 1;
      if (restant > 0) creature.paralysisTurnsLeft = restant;
      else levierParalysie(creature);
    }
  }
  // PESTE : −1 PV à la fin du tour du CONTRÔLEUR, après ses effets de fin de
  // tour (on est après `finalizeEndOfTurn`, d'où le règlement des morts ici
  // même). Perte directe, hors canal de dégâts — ni Bouclier ni réduction —
  // mais une blessure au sens du déclencheur Blessure, comme le Poison.
  {
    let touchee = false;
    for (const creature of outgoing.board) {
      if (!creature.isPlagued || creature.currentHealth <= 0) continue;
      creature.currentHealth -= 1;
      noteWound(creature, { key: "peste" });
      reporterAuPacte(creature, 1, outgoing);
      touchee = true;
    }
    if (touchee) {
      const entrant = newState.players[newState.currentPlayerIndex === 0 ? 1 : 0];
      const mortsSortant = cleanDeadCreatures(outgoing);
      const mortsEntrant = cleanDeadCreatures(entrant);
      processDeathTriggers(mortsSortant, outgoing, entrant);
      processDeathTriggers(mortsEntrant, entrant, outgoing);
      recalculateAuras(outgoing, entrant);
    }
  }
  // Garde de Fureur : « une fois par tour », et un tour est celui de CHAQUE
  // joueur. Ne la lever que chez le sortant laissait muette, pendant tout son
  // propre tour, l'unité qui avait déclenché sa Fureur en défense.
  for (const p of newState.players) {
    for (const creature of p.board) creature.fureurActive = false;
  }

  newState.currentPlayerIndex = newState.currentPlayerIndex === 0 ? 1 : 0;
  // Trace de la SEULE bascule de tour du moteur. Le symptôme « le joueur rejoue
  // un tour » n'a pas pu être reproduit hors partie : ce repère permet de voir,
  // dans la console des deux clients, si la bascule part deux fois ou revient en
  // arrière — et lequel des deux a divergé.
  console.info(`[end-turn] bascule ${outgoing.id} → ${newState.players[newState.currentPlayerIndex].id} (tour ${newState.turnNumber})`);
  newState.lastAction = { type: "end_turn" };
  return startTurn(newState);
}

// ============================================================
// PLAY CARD
// ============================================================

export function playCard(state: GameState, action: PlayCardAction): GameState {
  // Exclude allianceCardPool and allSpellsPool from deep clone for performance — both are read-only
  const pool = state.allianceCardPool;
  const allPool = state.allSpellsPool;
  const newState = cloneStateForAction(state);
  newState.allianceCardPool = pool;
  newState.allSpellsPool = allPool;
  const player = newState.players[newState.currentPlayerIndex];
  const opponent = newState.players[newState.currentPlayerIndex === 0 ? 1 : 0];

  // SECONDE VIE X : la carte peut être jouée depuis le CIMETIÈRE pour son coût
  // alternatif. Seule la zone SOURCE change — tout le flux d'invocation qui
  // suit (coûts alternatifs, placement, effets d'arrivée en jeu) est commun,
  // ce qui garantit que les déclencheurs se comportent « comme depuis la main »
  // sans les redéclarer.
  const fromGraveyard = action.fromGraveyard === true;
  // APPRENTISSAGE — TROISIÈME provenance, sur le modèle de Seconde vie : le sort
  // n'est ni en main ni au cimetière, il est mémorisé par une créature du
  // plateau. Seule la SOURCE change ; tout le flux qui suit (coûts, ciblage,
  // résolution) reste commun, ce qui garantit qu'un sort lancé par une créature
  // se comporte exactement comme depuis la main.
  const apprenante = action.learnedFromInstanceId
    ? player.board.find(c => c.instanceId === action.learnedFromInstanceId)
    : undefined;
  if (action.learnedFromInstanceId && !apprenante) return state;
  if (apprenante) {
    // Gardes d'ACTIVATION, identiques à tapActivate — re-validées ici parce que
    // le moteur rejoue l'action chez l'adversaire, sur un état qui peut avoir
    // changé depuis l'envoi.
    if (!peutActiverPouvoir(apprenante)) return state;
    if (!apprenante.apprentissageSpell) return state;
    if (apprenante.apprentissageSpell.instanceId !== action.cardInstanceId) return state;
    // Lancer un sort appris est une ACTIVATION comme une autre : même contrat
    // que le tap, donc même engagement et même révélation de l'Ombre.
    engagerPourActivation(apprenante);
  }

  // ÉVEIL — QUATRIÈME provenance. La carte attend dans `player.eveil` ; cette
  // action verse son DERNIER point et la fait entrer en jeu d'un seul geste.
  //
  // La garde `remaining !== 1` est ce qui rend l'ensemble cohérent : tous les
  // points précédents passent par `pay_eveil`, qui ne joue rien. Le seul
  // paiement capable d'échouer est donc celui-ci — et il échoue en bloc, sans
  // rien prélever, parce qu'on retourne l'état d'ORIGINE (`state`) et non le
  // clone muté. C'est très exactement la règle voulue : quand l'arrivée est
  // impossible, le dernier point n'est pas payé et la carte reste en éveil.
  const fromEveil = action.fromEveil === true;
  const eveilEntry = fromEveil
    ? (player.eveil ?? []).find(e => e.instance.instanceId === action.cardInstanceId)
    : undefined;
  if (fromEveil && (!eveilEntry || eveilEntry.remaining !== 1)) return state;
  // Deux provenances exclusives : une carte en éveil n'est ni au cimetière ni
  // mémorisée par une créature.
  if (fromEveil && (fromGraveyard || apprenante)) return state;

  const zone = fromGraveyard ? player.graveyard : player.hand;
  // Le sort mémorisé ne vit dans AUCUNE zone : `cardIndex` reste à -1 et le
  // `splice` de retrait est sauté plus bas — c'est ce qui le rend répétable.
  // Une carte en éveil vit dans `player.eveil`, qui n'est pas un tableau
  // d'instances : elle est retirée par son propre chemin, plus bas.
  const horsZone = Boolean(apprenante) || fromEveil;
  const cardIndex = horsZone ? -1 : zone.findIndex(c => c.instanceId === action.cardInstanceId);
  if (!horsZone && cardIndex === -1) return state;

  const cardInstance = apprenante
    ? apprenante.apprentissageSpell!
    : eveilEntry
      ? eveilEntry.instance
      : zone[cardIndex];
  const card = cardInstance.card;

  // Un sort appris reste un SORT : la branche créature ci-dessous ne doit jamais
  // être atteinte par ce chemin.
  if (apprenante && card.card_type !== "spell") return state;

  // Depuis le cimetière : réservé aux cartes portant encore Seconde vie —
  // créature (elle revient en jeu) comme sort (il se relance). Re-validé ici
  // parce que le moteur rejoue l'action chez l'adversaire.
  if (fromGraveyard && !hasKw(cardInstance, "seconde_vie")) return state;

  // Canalisation: reduce spell cost by 1 per unit with Canalisation on board.
  // Entraide: reduce creature cost by 1 per allied creature whose race
  // matches the card's `entraide_race` (the card itself is in hand so it can
  // never count towards its own reduction).
  // Concentration X: persistent reduction stamped on the instance when this
  // card was generated by a Concentration trigger. Stacks below Canalisation
  // / Entraide (those reduce on top of the already-discounted baseline).
  // Tokens (token_id != null) override the baseline 0 mana_cost with
  // floor((attack+health)/2) so a token bounced/recalled into the hand isn't
  // free to re-cast.
  // Depuis le cimetière, le coût est celui de Seconde vie — les réductions de
  // coût de main (Canalisation, Entraide, Concentration) ne s'y appliquent pas.
  // Depuis l'éveil, le coût est de 1 : c'est le DERNIER point, tout le reste a
  // déjà été versé tour après tour. Le coût en mana imprimé de la carte n'entre
  // jamais en jeu par ce chemin — l'éveil le remplace, il ne s'y ajoute pas.
  // Depuis une créature (Apprentissage X) : le sort appris se lance SANS MANA.
  // Seul le mana est offert — les coûts additionnels ci-dessous restent dus,
  // sinon X (qui ne borne que le coût en mana) ne bornerait plus rien.
  const manaCost = apprenante
    ? 0
    : fromEveil
    ? 1
    : fromGraveyard
      ? secondeVieCost(cardInstance)
      : effectiveManaCost(cardInstance, player);

  if (manaCost > player.mana) return state;

  // Alternative costs — re-validate (UI may be stale) and reject silently if
  // the requested payment doesn't match the card's declared costs.
  const lifeCost = getLifeCost(card);
  const discardCost = getDiscardCost(card);
  const sacrificeCost = getSacrificeCost(card);
  const exileCost = getExileCost(card);
  const topdeckCost = getTopdeckCost(card);
  const retreatCost = getRetreatCost(card);
  const requestedDiscards = action.discardInstanceIds ?? [];
  const requestedSacrifices = action.sacrificeInstanceIds ?? [];
  const requestedTopdecks = action.topdeckInstanceIds ?? [];
  const requestedRetreats = action.retreatInstanceIds ?? [];
  if (lifeCost > 0 && player.hero.hp - lifeCost <= 0) return state;
  // Un coût qui ne peut pas être payé INTÉGRALEMENT interdit de jouer la carte —
  // même règle que le coût en PV, qu'on ne paie pas « autant que possible ».
  // Le deck est donc un vrai plafond : plus rien à exiler, plus de carte à jouer.
  if (exileCost > 0 && player.deck.length < exileCost) return state;
  if (requestedDiscards.length !== discardCost) return state;
  if (requestedSacrifices.length !== sacrificeCost) return state;
  if (requestedTopdecks.length !== topdeckCost) return state;
  if (requestedRetreats.length !== retreatCost) return state;
  // The card being played cannot be selected as its own discard cost — even
  // though it still sits in the hand at this point. Idem pour le repli : se
  // replier soi-même reviendrait à ne pas jouer la carte du tout.
  if (requestedDiscards.includes(action.cardInstanceId)) return state;
  if (requestedTopdecks.includes(action.cardInstanceId)) return state;
  // Défausse et repli puisent dans la MÊME main : une carte ne peut pas payer
  // les deux, et un doublon DANS le repli ferait replier deux fois la même
  // carte — le second `findIndex` retomberait sur une autre, choisie par le
  // moteur et non par le joueur.
  // Même règle pour la défausse et le sacrifice : le même id donné deux fois
  // payait un coût de 2 avec une seule carte.
  if (new Set(requestedDiscards).size !== requestedDiscards.length) return state;
  if (new Set(requestedSacrifices).size !== requestedSacrifices.length) return state;
  const dejaEngagees = new Set(requestedDiscards);
  for (const id of requestedTopdecks) {
    if (dejaEngagees.has(id)) return state;
    dejaEngagees.add(id);
  }
  // All chosen IDs must exist on the relevant zones.
  for (const id of requestedDiscards) {
    if (!player.hand.find(c => c.instanceId === id)) return state;
  }
  for (const id of requestedTopdecks) {
    if (!player.hand.find(c => c.instanceId === id)) return state;
  }
  for (const id of requestedSacrifices) {
    if (!player.board.find(c => c.instanceId === id)) return state;
  }
  // RETRAITE : créatures à soi, distinctes, non Ancrées, et la main doit pouvoir
  // les accueillir — le coût ne détruit jamais rien par surprise.
  if (new Set(requestedRetreats).size !== requestedRetreats.length) return state;
  const retraitantes: CardInstance[] = [];
  for (const id of requestedRetreats) {
    const c = player.board.find(u => u.instanceId === id);
    if (!c || !peutPayerRetraite(c)) return state;
    retraitantes.push(c);
  }
  if (retraitantes.length > 0) {
    const mainApresJeu = player.hand.filter(c => c.instanceId !== action.cardInstanceId).length;
    const retourEnMain = retraitantes.filter(c => !c.trueOwnerId || c.trueOwnerId === player.id).length;
    if (mainApresJeu + retourEnMain > MAX_HAND_SIZE) return state;
  }

  // TEMPO (Lune, Soleil) — la condition se lit AVANT l'incrément : la carte en
  // cours ne se compte jamais elle-même. Lune tombe donc à partir de la DEUXIÈME
  // carte du tour, Soleil sur la PREMIÈRE. La valeur est figée ici et non relue
  // plus bas, pour que la face sort et la face créature parlent du même instant.
  //
  // C'est une SOMME sur les amplificateurs actifs, mais les deux conditions
  // s'excluent : une carte portant Lune ET Soleil en reçoit exactement un.
  const tempoAmount = tempoBonusForCard(newState, card);
  // Incrément au POINT DE NON-RETOUR. Les gardes qui suivent (plateau plein,
  // sort sans cible…) rendent l'état d'ORIGINE et non ce clone : une carte
  // refusée ne compte donc pas.
  player.cardsPlayedThisTurn = (player.cardsPlayedThisTurn ?? 0) + 1;
  // USURPATION — une carte adverse JOUÉE depuis la main (l'éveil en fait
  // partie : la carte a quitté la main au premier paiement). Ni Seconde vie
  // (cimetière) ni sort mémorisé (relance). Un SORT n'est compté qu'APRÈS sa
  // résolution (cf. la branche sort) : sa résolution ne voit que son instance
  // nue, et ne doit pas se compter elle-même.
  const usurpationJouee = !fromGraveyard && !apprenante;
  if (usurpationJouee && card.card_type !== "spell") compterUsurpation(player, cardInstance);

  player.mana -= manaCost;
  // Pay life cost directly — armor protects from damage, not voluntary
  // self-payment. Coherent with canPlayCard's `hp - life_cost > 0` check.
  if (lifeCost > 0) { player.hero.hp -= lifeCost; noterBlessureDeSoi(player); }
  // EXIL : les cartes quittent le deck sans rejoindre AUCUNE zone. Un simple
  // `splice` suffit donc — les pousser au cimetière les rendrait récupérables
  // (Exhumation, Résurrection, Rappel), ce qui viderait le coût de son sens.
  if (exileCost > 0) {
    player.deck.splice(0, exileCost);
    exileCostSink.push({ ownerId: player.id, count: exileCost });
  }
  // Remove the played card from hand FIRST so it can never be its own discard
  // target and so hand-size checks downstream are accurate.
  // Un sort MÉMORISÉ ne quitte rien : il reste sur sa créature, prêt à être
  // relancé au prochain tour.
  if (!horsZone) zone.splice(cardIndex, 1);
  // ÉVEIL : l'entrée quitte la zone. Le `push` de l'événement n'a lieu qu'ici,
  // donc après toutes les gardes — une arrivée refusée n'anime rien.
  if (eveilEntry) {
    player.eveil = (player.eveil ?? []).filter(e => e !== eveilEntry);
    eveilSink.push({ ownerId: player.id, kind: "arrive", card: cardInstance.card, remaining: 0 });
  }
  // La carte rejouée PERD Seconde vie : sans ça elle retournerait au cimetière
  // avec sa capacité intacte et serait rejouable indéfiniment. Retirée sur les
  // QUATRE supports où `hasKw` peut la lire : un sort la porte dans
  // `spell_keywords`, une carte backfillée dans `capabilities` — ne purger que
  // les deux champs créature laissait ces deux-là rejouables à l'infini.
  if (fromGraveyard) {
    cardInstance.card = {
      ...cardInstance.card,
      keywords: cardInstance.card.keywords.filter(k => k !== "seconde_vie"),
      keyword_instances: (cardInstance.card.keyword_instances ?? []).filter(k => k.id !== "seconde_vie"),
      spell_keywords: cardInstance.card.spell_keywords
        ? cardInstance.card.spell_keywords.filter(k => k.id !== "seconde_vie")
        : cardInstance.card.spell_keywords,
      capabilities: cardInstance.card.capabilities
        ? cardInstance.card.capabilities.filter(c => c.abilityId !== "seconde_vie")
        : cardInstance.card.capabilities,
    };
  }
  // Discard chosen hand cards.
  for (const id of requestedDiscards) {
    const idx = player.hand.findIndex(c => c.instanceId === id);
    if (idx !== -1) discardFromHand(player, idx, [player, opponent]);
  }
  // REPLI : les cartes choisies quittent la main pour le DESSUS du deck.
  //
  // Elles ne passent par aucune autre zone : ni cimetière, ni exil. Ce n'est
  // donc PAS une défausse — aucun déclencheur de défausse ne doit partir, et
  // l'instance est conservée telle quelle (bonus compris, cf. la persistance des
  // buffs entre zones) puisque c'est la MÊME carte qu'on repiochera.
  //
  // Parcours à REBOURS pour que la PREMIÈRE carte désignée finisse sur le
  // dessus : chaque `unshift` repousse les précédentes d'un cran, donc la
  // dernière insérée est celle qu'on repiochera en premier. C'est le seul ordre
  // que le joueur peut prédire depuis la modale, où il les a désignées dans cet
  // ordre-là.
  if (requestedTopdecks.length > 0) {
    let replies = 0;
    for (let i = requestedTopdecks.length - 1; i >= 0; i--) {
      const idx = player.hand.findIndex(c => c.instanceId === requestedTopdecks[i]);
      if (idx === -1) continue;
      const [carte] = player.hand.splice(idx, 1);
      player.deck.unshift(carte);
      replies++;
    }
    if (replies > 0) topdeckCostSink.push({ ownerId: player.id, count: replies });
  }
  // Sacrifice chosen board creatures, batching death triggers at the end.
  if (requestedSacrifices.length > 0) {
    const sacrificed: CardInstance[] = [];
    for (const id of requestedSacrifices) {
      const idx = player.board.findIndex(c => c.instanceId === id);
      if (idx !== -1) {
        const [creature] = player.board.splice(idx, 1);
        player.graveyard.push(creature);
        sacrificed.push(creature);
      }
    }
    if (sacrificed.length > 0) processDeathTriggers(sacrificed, player, opponent);
  }
  // Retraite : même déplacement que Remontée, bonus permanents gardés, PV
  // restaurés et effets « au retour en main » déclenchés.
  for (const id of requestedRetreats) {
    const creature = player.board.find(c => c.instanceId === id);
    if (creature) moveBoardUnitToOwnerHand(creature, player, opponent);
  }

  if (card.card_type === "creature") {
    if (!placeLibreUnite(player)) return state;

    // EXCLUSION — miroir de Contresort pour les unités. L'invocation est
    // annulée APRÈS le paiement (mana, coûts additionnels, carte quittant sa
    // zone), exactement comme un sort contré : l'unité part au cimetière sans
    // être entrée en jeu, donc sans aucun déclencheur. Même ordre de
    // consommation que Contresort : la réserve du joueur (armée par un sort,
    // sans autre logement) passe avant la garde d'une unité.
    //
    // Seules les unités JOUÉES sont visées (main, éveil, Seconde vie) : les
    // mises en jeu par effet (Invocation X, Appel, tokens, Résurrection) ne
    // passent pas par ici, comme Contresort ne voit que les sorts joués.
    const gardeExclusion = (opponent.exclusion ?? 0) > 0
      ? null
      : opponent.board.find(c => chargesDeGarde(c, "exclusion") > 0);
    if ((opponent.exclusion ?? 0) > 0 || gardeExclusion) {
      if (gardeExclusion) consommerGarde(gardeExclusion, "exclusion");
      else opponent.exclusion = (opponent.exclusion ?? 0) - 1;
      player.graveyard.push(cardInstance);
      newState.lastAction = action;
      checkWinCondition(newState);
      return newState;
    }

    // SECONDE VIE — l'instance arrive du CIMETIÈRE, donc dans l'état où elle y
    // est tombée : `currentHealth <= 0` et `diedOnTurn` gravé par
    // cleanDeadCreatures. Posée telle quelle, elle était immédiatement rebalayée
    // par le `settleDeaths` de fin d'invocation, quelques lignes plus bas —
    // mana débité, cimetière inchangé, aucune créature en jeu. Un échec d'autant
    // plus illisible que rien ne le distingue d'un refus du moteur.
    //
    // `returnInstanceToPlay` est le point de remise en jeu COMMUN à tous les
    // autres chemins de retour (Rappel, Exhumation, Remontée-mort, Cycle
    // éternel, Résurrection…) : il restaure PV et ATK depuis les stats
    // persistantes, purge les états de tour et efface la marque de mort. Seconde
    // vie était le seul retour du cimetière à ne pas y passer.
    //
    // Gardé sur `fromGraveyard` : depuis la main comme depuis l'éveil, la carte
    // n'a jamais été en jeu et n'a donc aucun état de mort à défaire.
    if (fromGraveyard) returnInstanceToPlay(cardInstance);

    cardInstance.hasSummoningSickness = !card.keywords.includes("charge");
    cardInstance.hasAttacked = false;
    cardInstance.attacksRemaining = maxAttacksFor(cardInstance);
    // Une créature qui (re)entre en jeu n'est jamais engagée — sinon une créature
    // renvoyée en main alors qu'elle était engagée (Remontée / bounce) resterait
    // engagée à la replay et ne pourrait pas réutiliser son pouvoir en tap.
    cardInstance.tapped = false;
    const pos = action.boardPosition ?? player.board.length;
    player.board.splice(pos, 0, cardInstance);
    // RETARD X : la carte est JOUÉE (main, Éveil, Seconde vie) — ses capacités
    // à Retard commencent leur décompte. Invocations, résurrections et tokens ne
    // passent pas ici : comme un effet d'entrée en jeu, ils n'arment rien.
    armRetards(cardInstance);

    // TEMPO — gravé ICI, donc AVANT tout déclencheur d'entrée en jeu : Douleur,
    // Inspiration, Divination & Cie doivent déjà lire les valeurs majorées.
    //
    // L'appel est INCONDITIONNEL, et c'est ce qui fait la moitié de la règle :
    // posée en premier, une unité qui garde le bonus d'une vie antérieure
    // (renvoyée en main, puis rejouée) reçoit ici une différence négative et
    // retrouve ses valeurs d'origine. `stampTempoBonus` sort tout seul quand il
    // n'y a rien à changer.
    stampTempoBonus(cardInstance, tempoAmount);

    // APPRENTISSAGE — oubli à l'entrée en jeu. Le sort mémorisé n'existe QUE
    // tant que la créature est sur le plateau : une créature renvoyée en main
    // puis rejouée ne doit pas retrouver son ancien sort. Posé ICI, donc AVANT
    // les déclencheurs d'invocation — sinon un Apprentissage en mode invocation
    // effacerait ce qu'il vient d'apprendre.
    cardInstance.apprentissageSpell = undefined;

    // Esprit de corps : plus rien à compter à la pose — le compteur est celui
    // des DÉCLENCHEMENTS (cf. resolveEspritDeCorps).

    // ── On-summon triggers ──

    // ORDRE D'AUTEUR (composed-position.ts) : les effets composés d'entrée en
    // jeu rangés AVANT le premier mot-clé curé d'entrée en jeu se résolvent
    // ici, avant la cascade ; les autres gardent leur place après elle. La
    // cascade elle-même est figée (un `if` par mot-clé), on ne sait donc pas y
    // intercaler un composé entre deux mots-clés : « avant » ou « après », et
    // c'est ce que la carte affiche.
    const composesAvantCascade = composedBeforeFirstCurated(cardInstance.card, "on_play");
    if (composesAvantCascade.size > 0) {
      pushFrames(newState, buildComposedFrames(
        cardInstance.card, "on_play", cardInstance, player.id, action.targetMap, action.targetInstanceId,
        { only: (c) => composesAvantCascade.has(c.uid) },
      ));
      drainStack(newState);
    }

    // Afflux X : gagne X mana ce tour, à l'entrée en jeu. Même règle que la
    // forme sort et que le contenu composé `gain_mana` : aucun plafond, le
    // surplus se perd à la fin du tour.
    if (hasKwOnPlay(cardInstance, "afflux")) {
      player.mana += getKwX(cardInstance, "afflux", undefined, 1);
    }

    // Espionnage : la main adverse est révélée à l'entrée en jeu.
    if (hasKwOnPlay(cardInstance, "espionnage")) espionner(opponent);

    // Inspiration X: pioche X cartes à l'invocation.
    // ── Effets « DECK » à l'entrée en jeu, dans l'ORDRE DE LA CARTE ──────────
    //
    // Divination, Creuser, Fortifier, Préincanter et Inspiration lisent ou
    // remanient tous le deck du contrôleur, et leur ordre RELATIF change le
    // résultat : Divination remonte une carte sur le dessus, Préincanter et
    // Fortifier agissent sur « la première du deck », Inspiration en pioche une.
    //
    // Ils étaient résolus par cinq `if` DISPERSÉS dans cette fonction, donc dans
    // l'ordre du FICHIER — Inspiration (~2692), Préincanter (~2823), Divination
    // (~3188) — quel que soit l'ordre composé par l'auteur. Sur « Devin du Ciel
    // Fendu » (Divination · Préincanter 2 · Inspiration 1), cela donnait deux
    // symptômes signalés en partie :
    //   * on piochait AVANT que Divination n'ait remonté la carte choisie, donc
    //     une autre carte ;
    //   * Préincanter réduisait le sort déjà sur le dessus, jamais celui que
    //     Divination venait d'y placer.
    //
    // Ordonner les `capabilities` (cf. capability-adapter) ne suffisait pas :
    // ce chemin ne les itère pas, il exécute une cascade figée. D'où cette passe
    // unique, qui les remet dans l'ordre d'auteur les uns par rapport aux autres.
    for (const kw of onPlayDeckEffectsInOrder(cardInstance.card)) {
      switch (kw) {
        case "divination":
          // Index absent (client sans modale) → 0 : déterministe, rejouable.
          resolveDivination(player, deckChoiceFor(action, "divination") ?? 0);
          break;
        case "creuser":
          resolveCreuser(player, getKwX(cardInstance, "creuser", undefined, 1), deckChoiceFor(action, "creuser"));
          break;
        case "presage":
          // Présage partage le picker de Divination, donc le même champ
          // d'action. Sa place DANS cette passe ordonnée est load-bearing :
          // c'est elle qui permet à un auteur de composer « Divination puis
          // Présage » sur une même carte et d'être obéi — la combinaison qui
          // justifie la capacité.
          resolvePresage(player, deckChoiceFor(action, "presage"));
          break;
        case "fortifier": {
          const fo = cardInstance.card.keyword_instances?.find(i => i.id === "fortifier" && !i.mode);
          applyFortifier(player, fo?.x ?? 0, fo?.y ?? 0);
          break;
        }
        case "preincanter":
          applyPreincanter(player, getKwX(cardInstance, "preincanter", undefined, 1));
          break;
        case "inspiration": {
          const inspXVals = parseXValuesFromEffectText(cardInstance.card.effect_text);
          const x = inspXVals["inspiration"] ?? 1;
          for (let i = 0; i < x; i++) drawCard(player);
          break;
        }
      }
    }

    // Incinération X : recycle X cartes du cimetière ciblé sous son deck. Le
    // camp visé est déduit de la CIBLE choisie (une unité ou un héros) : viser
    // son propre camp recycle son cimetière, viser l'adverse recycle le sien.
    if (hasKwOnPlay(cardInstance, "incineration")) {
      const victim = incinerationVictim(action.targetInstanceId, player, opponent);
      resolveIncineration(victim, getKwX(cardInstance, "incineration", undefined, 1));
    }

    // Enterrement X : les X premières cartes du deck du joueur visé (héros
    // cliqué, ou camp de l'unité cliquée) partent dans son cimetière.
    if (hasKwOnPlay(cardInstance, "enterrement")) {
      // Portée « toutes » : les deux joueurs, l'adversaire d'abord.
      const porteeEnt = porteeOnPlay(cardInstance.card, "enterrement");
      const viseesEnt = porteeEnt ? ciblesDePortee("enterrement", porteeEnt, player, opponent) : [action.targetInstanceId];
      for (const tid of viseesEnt) {
        resolveEnterrement(incinerationVictim(tid, player, opponent), getKwX(cardInstance, "enterrement", undefined, 1));
      }
    }

    // Retour différé : l'unité ciblée repart sous le deck de son propriétaire.
    if (hasKwOnPlay(cardInstance, "retour_differe")) {
      const toutes = !!porteeOnPlay(cardInstance.card, "retour_differe");
      for (const tid of ciblesOnPlay(cardInstance, "retour_differe", action.targetInstanceId, player, opponent)) {
        resolveRetourDiffere(tid, cardInstance.instanceId, player, opponent, false, !toutes, coutMaxCible(cardInstance.card, "retour_differe", true));
      }
    }

    // Dévoration : détruit l'unité ciblée et absorbe ses stats.
    if (hasKwOnPlay(cardInstance, "devoration")) {
      const xDev = coutMaxCible(cardInstance.card, "devoration", true);
      for (const tid of ciblesOnPlay(cardInstance, "devoration", action.targetInstanceId, player, opponent)) {
        resolveDevoration(cardInstance, tid, player, opponent, xDev);
      }
    }

    // Épargne X : alimente le compteur du contrôleur à l'invocation. Les autres
    // modes (mort, tap, retour, fin de tour, attaque) passent par
    // resolveCuratedKeywordEffect — ce bloc ne couvre QUE l'entrée en jeu.
    if (hasKwOnPlay(cardInstance, "epargne")) {
      addEpargne(player, getKwX(cardInstance, "epargne", undefined, 1));
    }

    // Foi X : même contrat que l'Épargne, compteur distinct.
    if (hasKwOnPlay(cardInstance, "foi")) {
      addFoi(player, getKwX(cardInstance, "foi", undefined, 1));
    }

    // Conquête X : troisième compteur, indépendant des deux autres.
    if (hasKwOnPlay(cardInstance, "conquete")) {
      addConquete(player, getKwX(cardInstance, "conquete", undefined, 1));
    }

    // Exploration X : quatrième compteur. Le palier se règle DANS
    // addExploration — la pioche part donc ici même, avant la suite de la pose.
    if (hasKwOnPlay(cardInstance, "exploration")) {
      addExploration(player, getKwX(cardInstance, "exploration", undefined, 1));
    }

    // Invention +X/+Y : chaque instance « à l'invocation » ajoute sa pièce à la
    // machine du contrôleur. Les autres modes passent par
    // resolveCuratedKeywordEffect.
    if (hasKwOnPlay(cardInstance, "invention")) {
      const insts = (cardInstance.card.keyword_instances ?? []).filter(k => k.id === "invention" && !k.mode);
      for (const inst of insts.length > 0 ? insts : [{ id: "invention" as Keyword, x: getKwX(cardInstance, "invention", undefined, 1) }]) {
        addInvention(player, partDInstance(inst));
      }
    }

    // Concentration X: remplace chaque sort en main par un sort aléatoire
    // (toutes alliances) de coût supérieur de X ; le nouveau sort est marqué
    // d'une réduction permanente de coût égale à X.
    if (hasKwOnPlay(cardInstance, "concentration")) {
      const concXVals = parseXValuesFromEffectText(cardInstance.card.effect_text);
      const x = concXVals["concentration"] ?? Math.max(1, Math.floor(cardInstance.card.mana_cost / 3));
      applyConcentration(player, x, newState.allSpellsPool);
    }

    // Loyauté: +1 ATK et +1 PV permanent par allié de même race (effet d'invocation)
    if (hasKwOnPlay(cardInstance, "loyaute") && cardInstance.card.race) {
      const sameRaceCount = player.board.filter(a => a !== cardInstance && sharesRace(a.card, cardInstance.card)).length;
      if (sameRaceCount > 0) {
        cardInstance.loyauteATKBonus = sameRaceCount;
        cardInstance.loyautePVBonus = sameRaceCount;
        cardInstance.currentHealth += sameRaceCount;
        cardInstance.maxHealth += sameRaceCount;
      }
    }

    // Sacrifice: détruisez un allié pour gagner ses PV et ATK permanents
    // Portée « toutes » : chaque autre unité alliée, gains cumulés.
    if (hasKwOnPlay(cardInstance, "sacrifice")) for (const tid of ciblesOnPlay(cardInstance, "sacrifice", action.targetInstanceId, player, opponent)) {
      const sacrificed = player.board.find(c => c.instanceId === tid && c !== cardInstance);
      if (sacrificed) {
        cardInstance.summonBonusATK += sacrificed.currentAttack;
        cardInstance.currentAttack += sacrificed.currentAttack;
        cardInstance.currentHealth += sacrificed.currentHealth;
        cardInstance.maxHealth += sacrificed.currentHealth;
        player.board = player.board.filter(c => c !== sacrificed);
        player.graveyard.push(sacrificed);
        processDeathTriggers([sacrificed], player, opponent);
      }
    }

    // Corruption: vole une unité ennemie jusqu'à fin du tour, elle gagne Traque
    if (hasKwOnPlay(cardInstance, "corruption")) for (const targetId of ciblesOnPlay(cardInstance, "corruption", action.targetInstanceId, player, opponent)) {
      if (opponent.board.length === 0) break;
      // Corruption X : seules les créatures de coût ≤ X sont convertibles.
      const xCorr = coutMaxCible(cardInstance.card, "corruption", true);
      const convertibles = opponent.board.filter(c => respecteCoutMax(c.card, xCorr));
      if (convertibles.length === 0) break;
      const stealTarget = targetId
        ? convertibles.find(c => c.instanceId === targetId)
        : convertibles[Math.floor(rng() * convertibles.length)];
      if (stealTarget && placeLibreUnite(player)) {
        opponent.board = opponent.board.filter(c => c !== stealTarget);
        stealTarget.originalOwnerId = opponent.id;
        stealTarget.trueOwnerId = proprietaireApresVol(stealTarget, player, opponent);
        resetTurnStateForNewController(stealTarget); // Traque + compteurs de tour
        poserTraqueDeCorruption(stealTarget);
        player.board.push(stealTarget);
      }
    }

    // Domination: take control of random enemy (permanent). Portée « toutes » :
    // chaque ennemie, dans la limite des places libres.
    if (hasKwOnPlay(cardInstance, "domination")) for (const tid of ciblesOnPlay(cardInstance, "domination", undefined, player, opponent)) {
      if (opponent.board.length === 0) break;
      if (placeLibreUnite(player)) {
        // Domination X : seules les créatures de coût ≤ X peuvent être prises.
        const xDom = coutMaxCible(cardInstance.card, "domination", true);
        const prenables = opponent.board.filter(c => respecteCoutMax(c.card, xDom));
        if (prenables.length === 0) break;
        const prise = tid ? prenables.find(c => c.instanceId === tid) : prenables[Math.floor(rng() * prenables.length)];
        const idx = prise ? opponent.board.indexOf(prise) : -1;
        if (idx < 0) continue;
        const stolen = opponent.board.splice(idx, 1)[0];
        stolen.hasSummoningSickness = true;
        // Contrôle permanent, mais on mémorise le propriétaire d'origine (Remontée).
        stolen.trueOwnerId = proprietaireApresVol(stolen, player, opponent);
        player.board.push(stolen);
      }
    }

    // Remontée (invocation) : renvoie une unité ciblée dans la main de son
    // propriétaire d'origine. Cible choisie par le joueur (action.targetInstanceId).
    if (hasKwOnPlay(cardInstance, "remontee")) {
      const toutes = !!porteeOnPlay(cardInstance.card, "remontee");
      if (toutes) {
        for (const tid of ciblesOnPlay(cardInstance, "remontee", action.targetInstanceId, player, opponent)) {
          resolveRemontee(tid, cardInstance.instanceId, player, opponent, false, false);
        }
      } else {
        // Remontée X : X cibles désignées (`kw:remontee#k` quand X ≥ 2, sinon la
        // cible unique de l'action), complétées au hasard s'il en manque.
        const xRem = getKwX(cardInstance, "remontee", undefined, 1);
        const ids = [
          ...Array.from({ length: xRem }, (_, k) => action.targetMap?.[`${REMONTEE_CHOIX_UID}#${k}`]),
          action.targetInstanceId,
        ];
        resolveRemonteeMultiple(ids, xRem, cardInstance.instanceId, player, opponent);
      }
    }

    // Renforcement (invocation) : +X/+Y à la créature elle-même (défaut), à
    // une autre unité alliée désignée, ou à toutes les autres (portée « toutes »).
    //
    // ORDRE DE LA CARTE : un bonus « à toutes les autres unités alliées » inscrit
    // APRÈS une capacité qui fait arriver des unités (Convocation, Invocation…)
    // attend ces arrivées — cf. `bonusApresArrivees`. Les trois bonus ci-dessous
    // passent par `bonusOuReport`, qui les joue ici ou les remet à plus tard.
    const bonusReportes: { rang: number; jouer: () => void }[] = [];
    const bonusOuReport = (kw: Keyword, jouer: () => void) => {
      const rang = bonusApresArrivees(cardInstance.card, kw);
      if (rang == null) jouer();
      else bonusReportes.push({ rang, jouer });
    };
    if (hasKwOnPlay(cardInstance, "renforcement")) bonusOuReport("renforcement", () => {
      const rf = instanceOnPlay(cardInstance.card, "renforcement");
      bonusOnPlay(cardInstance, "renforcement", rf?.x ?? 0, rf?.y ?? 0, action.targetInstanceId, player, opponent);
    });

    // Discipline (invocation) : Renforcement d'elle-même SOUS CONDITION de
    // parité. La créature a déjà été posée sur le plateau (splice plus haut),
    // son propre coût entre donc dans le test — une Discipline qui arrive seule
    // en jeu est disciplinée.
    //
    // Sa parité se lit sur le coût qu'elle AFFICHE maintenant qu'elle est en
    // jeu (celui de sa carte), pas sur ce qui vient d'être payé : jouée avec
    // une remise, elle montre son coût plein comme ses voisines.
    if (hasKwOnPlay(cardInstance, "discipline")) bonusOuReport("discipline", () => {
      const { x, y } = disciplineValues(cardInstance, undefined);
      if (boardIsDisciplined(player, coutVisibleSurPlateau(cardInstance))) {
        avecDiscipline(player, () => bonusOnPlay(cardInstance, "discipline", x, y, action.targetInstanceId, player, opponent));
      }
    });

    // Usurpation (invocation) : +X/+Y par carte adverse déjà jouée, au
    // bénéficiaire réglé. La créature elle-même, si elle est une carte adverse,
    // vient de se compter (point de non-retour) et s'en retranche.
    if (hasKwOnPlay(cardInstance, "usurpation")) bonusOuReport("usurpation", () => {
      const { x, y } = usurpationValues(cardInstance, undefined);
      const n = usurpationCount(player, cardInstance);
      if (n > 0) bonusOnPlay(cardInstance, "usurpation", x * n, y * n, action.targetInstanceId, player, opponent);
    });

    // Lien du sang (invocation) : le coût en vie de la carte a déjà été prélevé,
    // la garde de PV voit donc ce qu'il reste réellement au héros.
    if (hasKwOnPlay(cardInstance, "lien_du_sang")) {
      resolveLienDuSang(cardInstance, player, getKwX(cardInstance, "lien_du_sang", undefined, 1), undefined);
    }

    // Pacte du Démon (invocation) : la porteuse a déjà quitté la main, elle ne
    // peut donc pas se lier à elle-même.
    if (hasKwOnPlay(cardInstance, "pacte_du_demon")) {
      resolvePacteDuDemon(cardInstance, player, getKwX(cardInstance, "pacte_du_demon", undefined, 1));
    }

    // Apprentissage (invocation) : la créature retire un sort de la main et le
    // mémorise. Le joueur l'a désigné dans la modale ; sans désignation (client
    // sans modale) rien n'est appris — mieux vaut ne rien faire que consommer
    // une carte au hasard dans le dos du joueur.
    if (hasKwOnPlay(cardInstance, "apprentissage")) {
      resolveApprentissage(cardInstance, player, action.learnSpellInstanceId);
    }

    // Esprit de corps (invocation) : un point par AUTRE créature Esprit de
    // corps de la même faction déjà posée depuis la main, chacun tiré au hasard entre
    // +1 ATK et +1 PV. La toute première posée ne gagne donc rien — elle vient
    // de s'incrémenter elle-même juste au-dessus, et s'en retranche.
    if (hasKwOnPlay(cardInstance, "esprit_de_corps")) {
      resolveEspritDeCorps(cardInstance, player);
    }

    // Entrainement X (invocation) : +X/+X aux créatures en main de même alliance.
    if (hasKwOnPlay(cardInstance, "entrainement")) {
      applyEntrainement(player, cardInstance.card.alliance, getKwX(cardInstance, "entrainement", undefined, 1), cardInstance.instanceId);
    }

    // Fortifier +X/+Y (invocation) : buff permanent de la 1re créature du deck.
    // Pillage X: l'adversaire défausse X cartes aléatoires de sa main.
    // Gated on hasKwOnPlay pour qu'une instance en mode death/tap/return ne
    // se déclenche pas aussi à l'invocation (elle passe par
    // resolveCuratedKeywordEffect).
    if (hasKwOnPlay(cardInstance, "pillage")) {
      const x = getKwX(cardInstance, "pillage", undefined, 1);
      for (let i = 0; i < x && opponent.hand.length > 0; i++) {
        discardFromHand(opponent, Math.floor(rng() * opponent.hand.length), [player, opponent]);
      }
    }

    // Contresort X : annule les X prochains sorts adverses.
    if (hasKwOnPlay(cardInstance, "contresort")) {
      armerGarde(cardInstance, "contresort", getKwX(cardInstance, "contresort", undefined, 1));
    }
    // Maître d'arme : s'équipe de tous les objets en jeu du contrôleur.
    if (hasKwOnPlay(cardInstance, "maitre_darme")) {
      equiperMaitreDArme(cardInstance, player, opponent);
    }
    // Exclusion X : annule les X prochaines invocations d'unités adverses.
    if (hasKwOnPlay(cardInstance, "exclusion")) {
      armerGarde(cardInstance, "exclusion", getKwX(cardInstance, "exclusion", undefined, 1));
    }

    // Convocation X: crée un token X/X depuis le template choisi.
    // Si X est absent du texte, on tombe sur les stats par défaut du token.
    if (hasKwOnPlay(cardInstance, "convocation") && placeLibreUnite(player)) {
      const tmpl = findTokenTemplate(cardInstance.card.convocation_token_id);
      if (!tmpl) {
        // Surface the silent-no-spawn case so the admin can fix the data.
        // Two common causes:
        //   1. card.convocation_token_id is null (forgot to pick a token)
        //   2. id is set but the registry doesn't carry it (template was
        //      deleted, or the engine was started with an empty
        //      tokenTemplates array). The diagnostic below distinguishes
        //      the two by dumping the available ids.
        console.warn(
          `[engine] Convocation: pas de token spawné pour la carte "${cardInstance.card.name}" — convocation_token_id =`,
          cardInstance.card.convocation_token_id,
          "| registry size:", currentTokenTemplates.length,
          "| available ids:", currentTokenTemplates.map((t) => t.id),
        );
      }
      if (tmpl) {
        const xValues = parseXValuesFromEffectText(cardInstance.card.effect_text);
        const xRaw = xValues["convocation"];
        const atk = xRaw && xRaw > 0 ? xRaw : tmpl.attack;
        const hp = xRaw && xRaw > 0 ? xRaw : tmpl.health;
        let tokenCard: Card = {
          id: -1, name: `Token ${tmpl.race}`.trim(),
          mana_cost: 0, card_type: "creature",
          attack: atk, health: hp,
          effect_text: "",
          keywords: [], spell_keywords: null, spell_effects: null, image_url: null,
          race: tmpl.race,
          // Token alliance follows its race (each race lives in exactly one
          // alliance). Falls back to the caster's alliance only when the
          // race isn't known to ALLIANCES — keeps custom races working.
          alliance: allianceDeJeton(tmpl.race, cardInstance.card.alliance),
          faction: cardInstance.card.faction,
        };
        tokenCard = applyTokenTemplate(tokenCard, tmpl);
        const token = createCardInstance(tokenCard);
        token.hasSummoningSickness = !hasKw(token, "charge");
        player.board.push(token);
      }
    }

    // Invocation X : invoque une créature aléatoire de coût exactement X issue
    // de la collection du joueur (communes + éditions limitées possédées),
    // même alignement que cette carte, légale dans le format du match.
    // Polymorphe : même mot-clé disponible côté sort dans resolveSpellKeywords.
    if (hasKwOnPlay(cardInstance, "invocation")) {
      const x = getKwX(cardInstance, "invocation", undefined, 0);
      resolveInvocationSummon(player, cardInstance.card, x, newState.allianceCardPool, newState.formatCode ?? null);
    }

    // Invocations multiples : une Invocation par coût listé, dans l'ordre.
    if (hasKwOnPlay(cardInstance, "invocations_multiples")) {
      resolveMultipleInvocations(player, cardInstance.card, newState.allianceCardPool, newState.formatCode ?? null);
    }

    // Compagnons : mélange les cartes liées (choisies à la création) dans le
    // deck du contrôleur, puis remélange tout le deck. Une seule fois par
    // instance (garde compagnonsFired, jamais réarmée).
    if (hasKwOnPlay(cardInstance, "compagnons") && !cardInstance.compagnonsFired) {
      cardInstance.compagnonsFired = true;
      resolveCompagnons(player, cardInstance.card, newState.allianceCardPool, newState.allSpellsPool);
    }

    // Tuteur (forme curée) : les cartes liées arrivent en MAIN. Pas de garde
    // « une seule fois » : à la différence de Compagnons, rejouer l'effet
    // (retour en main puis nouvelle pose) est un choix d'auteur légitime.
    if (hasKwOnPlay(cardInstance, "tuteur")) {
      resolveTuteurLie(player, cardInstance.card, newState.allianceCardPool, newState.allSpellsPool);
    }

    // Déchainement X/Y : lance X sorts aléatoires de coût exactement Y issus de
    // la collection du joueur, même alignement que cette carte, cibles au
    // hasard. X/Y lus depuis keyword_instances (patron Affaiblissement).
    // Polymorphe : même mot-clé disponible côté sort dans resolveSpellKeywords.
    if (hasKwOnPlay(cardInstance, "dechainement")) {
      const inst = cardInstance.card.keyword_instances?.find(i => i.id === "dechainement" && !i.mode);
      const x = inst?.x ?? getKwX(cardInstance, "dechainement", undefined, 1);
      const y = inst?.y ?? 0; // Y absent ⇒ actions de n'importe quel coût
      resolveDechainement(newState, player, opponent, cardInstance.card, x, y, inst?.randomY === true);
    }

    // Convocation (sans X) : variante non scalable de Convocation X. Crée le
    // token configuré (`convocation_token_id`) avec ses stats par défaut, sans
    // formule X/X. Polymorphe : même mot-clé disponible côté sort dans
    // resolveSpellKeywords.
    if (hasKwOnPlay(cardInstance, "convocation_simple") && placeLibreUnite(player)) {
      const tmpl = findTokenTemplate(cardInstance.card.convocation_token_id);
      if (!tmpl) {
        console.warn(
          `[engine] Convocation: pas de token spawné pour la carte "${cardInstance.card.name}" — convocation_token_id =`,
          cardInstance.card.convocation_token_id,
          "| registry size:", currentTokenTemplates.length,
          "| available ids:", currentTokenTemplates.map((t) => t.id),
        );
      } else {
        let tokenCard: Card = {
          id: -1, name: `Token ${tmpl.race}`.trim(),
          mana_cost: 0, card_type: "creature",
          attack: tmpl.attack, health: tmpl.health,
          effect_text: "",
          keywords: [], spell_keywords: null, spell_effects: null, image_url: null,
          race: tmpl.race,
          alliance: allianceDeJeton(tmpl.race, cardInstance.card.alliance),
        };
        tokenCard = applyTokenTemplate(tokenCard, tmpl);
        const token = createCardInstance(tokenCard);
        token.hasSummoningSickness = !hasKw(token, "charge");
        player.board.push(token);
      }
    }

    // Convocations multiples : chaque entrée pointe vers un token et peut
    // override ses stats (attack/health). Sans override, on hérite du token.
    if (hasKwOnPlay(cardInstance, "convocations_multiples")) {
      if (!card.convocation_tokens?.length) {
        console.warn(
          `[engine] Convocations multiples: aucun token configuré pour la carte "${card.name}" — vérifiez l'onglet Édition.`,
        );
      }
      for (const tokenDef of card.convocation_tokens ?? []) {
        if (!placeLibreUnite(player)) break;
        const tmpl = findTokenTemplate(tokenDef.token_id);
        if (!tmpl) {
          console.warn(
            `[engine] Convocations multiples: token introuvable pour token_id=${tokenDef.token_id} sur la carte "${card.name}".`,
          );
          continue;
        }
        const atk = tokenDef.attack ?? tmpl.attack;
        const hp = tokenDef.health ?? tmpl.health;
        let tokenCard: Card = {
          id: -1, name: `Token ${tmpl.race}`.trim(),
          mana_cost: 0, card_type: "creature",
          attack: atk, health: hp,
          effect_text: "",
          keywords: [], spell_keywords: null, spell_effects: null, image_url: null,
          race: tmpl.race,
          alliance: allianceDeJeton(tmpl.race, cardInstance.card.alliance),
        };
        tokenCard = applyTokenTemplate(tokenCard, tmpl);
        const token = createCardInstance(tokenCard);
        token.hasSummoningSickness = !hasKw(token, "charge");
        player.board.push(token);
      }
    }

    // Bonus « à toutes » inscrits après une arrivée d'unités : les jetons et
    // les unités invoquées sont maintenant en jeu, ils le reçoivent.
    for (const b of bonusReportes.sort((p, q) => p.rang - q.rang)) b.jouer();

    // Malédiction: cible une unité ennemie, exilée fin du prochain tour adverse
    if (hasKwOnPlay(cardInstance, "malediction")) for (const tid of ciblesOnPlay(cardInstance, "malediction", action.targetInstanceId, player, opponent)) {
      const cursedTarget = tid ? opponent.board.find(c => c.instanceId === tid) : undefined;
      if (cursedTarget) {
        modeMaledictionEnCours = true;
        try { maudire(cardInstance, cursedTarget); } finally { modeMaledictionEnCours = false; }
      }
    }

    // NEUTRALISATION (mode ciblé) : la porteuse MÉMORISE sa cible, rien de plus.
    // L'effet lui-même — paralysie et retrait de TOUTES les capacités, rendues
    // à sa sortie — passe par le recalcul d'auras (cf. neutralisation.ts).
    // N'importe quelle unité ennemie convient, même sans capacité : elle sera
    // au moins paralysée.
    if (hasKwOnPlay(cardInstance, "neutralisation") && !porteeOnPlay(cardInstance.card, "neutralisation")) {
      const cible = action.targetInstanceId
        ? opponent.board.find(c => c.instanceId === action.targetInstanceId)
        : undefined;
      if (cible) cardInstance.neutralisationTargetId = cible.instanceId;
    }

    // Affaiblissement -X/-Y (invocation) : -X ATK / -Y PV à la créature ennemie
    // ciblée. X/Y lus depuis keyword_instances.
    if (hasKwOnPlay(cardInstance, "affaiblissement")) for (const tid of ciblesOnPlay(cardInstance, "affaiblissement", action.targetInstanceId, player, opponent)) {
      const inst = cardInstance.card.keyword_instances?.find(i => i.id === "affaiblissement" && !i.mode);
      const target = tid ? opponent.board.find(c => c.instanceId === tid) : undefined;
      if (inst && target) applyAffaiblissement(target, inst.x ?? 0, inst.y ?? 0);
    }

    // Impact X (invocation) : X dégâts à la cible choisie (créature OU héros,
    // ennemi). applyImpactTo gère les sentinelles héros avant tout board.find.
    if (hasKwOnPlay(cardInstance, "impact")) for (const tid of ciblesOnPlay(cardInstance, "impact", action.targetInstanceId, player, opponent)) {
      applyImpactTo(tid, getKwX(cardInstance, "impact", undefined, 1), cardInstance, player, opponent);
    }

    // Exécution / Silence / Guérison X (invocation) : la cible choisie, la
    // créature elle-même (« S »), ou toute la portée (« A », objets ou héros
    // allié compris — cf. ciblesDePortee).
    for (const kw of ACTIONS_CIBLEES_DE_CREATURE) if (hasKwOnPlay(cardInstance, kw)) {
      const scope = porteeOnPlay(cardInstance.card, kw);
      const cibles = scope ? ciblesDePortee(kw, scope, player, opponent, cardInstance.instanceId)
        : kwInstanceSoi(instanceOnPlay(cardInstance.card, kw)) ? [cardInstance.instanceId]
        : [action.targetInstanceId];
      const plafond = kw === "execution" ? coutMaxCible(cardInstance.card, kw, true) : undefined;
      for (const tid of cibles) applyActionCibleeDeCreature(kw, tid, getKwX(cardInstance, kw, undefined, 1), player, opponent, plafond);
    }

    // Paralysie: now a combat effect (applied when dealing damage, like poison)

    // Permutation: échange les PV de deux unités (une alliée, une ennemie)
    if (hasKwOnPlay(cardInstance, "permutation") && action.targetInstanceId) {
      // targetInstanceId = enemy, secondTargetInstanceId would be ally
      // Simplified: swap HP between this unit and targeted enemy
      const enemyTarget = opponent.board.find(c => c.instanceId === action.targetInstanceId);
      if (enemyTarget) {
        const tempHP = cardInstance.currentHealth;
        const tempMaxHP = cardInstance.maxHealth;
        cardInstance.currentHealth = enemyTarget.currentHealth;
        cardInstance.maxHealth = enemyTarget.maxHealth;
        enemyTarget.currentHealth = tempHP;
        enemyTarget.maxHealth = tempMaxHP;
      }
    }

    // Vampirisme X: vole X PV à une unité ennemie ciblée
    if (hasKwOnPlay(cardInstance, "vampirisme")) for (const tid of ciblesOnPlay(cardInstance, "vampirisme", action.targetInstanceId, player, opponent)) {
      // X réglé d'abord ; texte d'effet puis moitié du coût pour les cartes anciennes.
      const legacyX = parseXValuesFromEffectText(cardInstance.card.effect_text)["vampirisme"]
        || Math.max(1, Math.floor(cardInstance.card.mana_cost / 2));
      const x = getKwX(cardInstance, "vampirisme", undefined, legacyX);
      const vampTarget = tid ? opponent.board.find(c => c.instanceId === tid) : undefined;
      if (vampTarget) {
        const stolen = Math.min(x, vampTarget.currentHealth);
        vampTarget.currentHealth -= stolen;
        // Vol de PV : hors canal de dégâts, mais une blessure au sens de Blessure.
        if (stolen > 0) noteWound(vampTarget, woundOriginOf(cardInstance));
        cardInstance.currentHealth += stolen;
        cardInstance.maxHealth += stolen;
        cardInstance.persecutionX = x; // reuse field for X tracking
      }
    }

    // Mimique: copie toutes les capacités d'une unité ciblée
    if (hasKwOnPlay(cardInstance, "mimique") && action.targetInstanceId) {
      const mimicTarget = findCreatureOnBoard(player, action.targetInstanceId) ?? findCreatureOnBoard(opponent, action.targetInstanceId);
      if (mimicTarget) {
        const newKeywords = [...new Set([...cardInstance.card.keywords, ...mimicTarget.card.keywords])];
        const newInstances = mergeKeywordInstances(cardInstance.card.keyword_instances, mimicTarget.card.keyword_instances);
        const newCapabilities = mergeComposedCapabilities(cardInstance.card.capabilities, mimicTarget.card.capabilities);
        cardInstance.card = { ...cardInstance.card, keywords: newKeywords, keyword_instances: newInstances, capabilities: newCapabilities };
        // Copy runtime state flags
        if (mimicTarget.hasDivineShield) cardInstance.hasDivineShield = true;
      }
    }

    // Héritage du cimetière : copie les capacités d'une unité du cimetière.
    // Résolu ICI, avec Mimique et avant les capacités d'entrée en jeu : celles
    // qu'il vient de donner (Dédoublement, Infestation…) se déclenchent donc
    // aussitôt, comme pour Mimique. Plus bas dans la chaîne, il n'offrait que
    // les capacités codées après lui.
    if (hasKwOnPlay(cardInstance, "heritage_du_cimetiere")) {
      let graveCreatures = player.graveyard.filter(c => c.card.card_type === "creature");
      // La carte choisie va d'abord à l'Exhumation de l'unité (cf.
      // effetsDuChoixCimetiere) : l'Héritage en prend alors une autre.
      if (hasKwOnPlay(cardInstance, "exhumation") && placeLibreUnite(player)) {
        const x = getKwX(cardInstance, "exhumation", undefined, 0);
        const ranimables = graveCreatures.filter(c => respecteCoutMax(c.card, x));
        const idExhume = action.graveyardTargets?.exhumation ?? action.graveyardTargetInstanceId;
        const prise = (idExhume
          ? ranimables.find(c => c.instanceId === idExhume)
          : undefined) ?? ranimables[ranimables.length - 1];
        if (prise) graveCreatures = graveCreatures.filter(c => c !== prise);
      }
      if (graveCreatures.length > 0) {
        const idHerite = action.graveyardTargets?.heritage_du_cimetiere ?? action.graveyardTargetInstanceId;
        const graveTarget = (idHerite
          ? graveCreatures.find(c => c.instanceId === idHerite)
          : graveCreatures[graveCreatures.length - 1]) ?? graveCreatures[graveCreatures.length - 1];
        const newKeywords = [...new Set([...cardInstance.card.keywords, ...graveTarget.card.keywords])];
        const newInstances = mergeKeywordInstances(cardInstance.card.keyword_instances, graveTarget.card.keyword_instances);
        const newCapabilities = mergeComposedCapabilities(cardInstance.card.capabilities, graveTarget.card.capabilities);
        cardInstance.card = { ...cardInstance.card, keywords: newKeywords, keyword_instances: newInstances, capabilities: newCapabilities };
      }
    }

    // Métamorphose: devient une copie exacte d'une unité ciblée
    if (hasKwOnPlay(cardInstance, "metamorphose") && action.targetInstanceId) {
      const morphTarget = findCreatureOnBoard(player, action.targetInstanceId) ?? findCreatureOnBoard(opponent, action.targetInstanceId);
      if (morphTarget) {
        cardInstance.card = { ...morphTarget.card };
        cardInstance.currentAttack = morphTarget.currentAttack;
        cardInstance.currentHealth = morphTarget.currentHealth;
        cardInstance.maxHealth = morphTarget.maxHealth;
        cardInstance.hasDivineShield = morphTarget.hasDivineShield;
      }
    }

    // Dédoublement (mode invocation) : crée en jeu une copie exacte de cette
    // créature. Les autres déclencheurs (mort, tap, retour, fin de tour,
    // attaque) passent par resolveCuratedKeywordEffect ; le gate hasKwOnPlay
    // garantit qu'une instance en mode non-invocation ne se dédouble pas ici.
    if (hasKwOnPlay(cardInstance, "dedoublement") && placeLibreUnite(player)) {
      player.board.push(makeDedoublementClone(cardInstance));
    }

    // Infestation (mode invocation) ; les autres modes passent par
    // resolveCuratedKeywordEffect.
    if (hasKwOnPlay(cardInstance, "infestation")) {
      resolveInfestation(cardInstance, player, getKwX(cardInstance, "infestation", undefined, 1));
    }

    // Combustion: défaussez une carte de votre main, piochez deux.
    // Gated on the play-mode instance so a Combustion entry living
    // only in tap/death mode doesn't auto-fire on summon.
    if (hasKwOnPlay(cardInstance, "combustion") && player.hand.length > 0) {
      discardFromHand(player, Math.floor(rng() * player.hand.length), [player, opponent]);
      drawCard(player);
      drawCard(player);
    }

    // Catalyse: réduit de 1 le coût en mana des unités de même race en main
    if (hasKwOnPlay(cardInstance, "catalyse") && cardInstance.card.race) {
      for (const handCard of player.hand) {
        if (sharesRace(handCard.card, cardInstance.card) && handCard.card.card_type === "creature") {
          handCard.card = { ...handCard.card, mana_cost: Math.max(0, handCard.card.mana_cost - 1) };
        }
      }
    }

    // Prescience X: piochez jusqu'à X cartes en main
    if (hasKwOnPlay(cardInstance, "prescience")) {
      const x = Math.min(7, Math.max(3, cardInstance.card.mana_cost)); // X = mana cost capped
      while (player.hand.length < x && player.deck.length > 0) {
        drawCard(player);
      }
    }

    // Suprématie: +1 ATK et +1 PV par carte en main
    if (hasKwOnPlay(cardInstance, "suprematie")) {
      const handSize = player.hand.length;
      cardInstance.summonBonusATK += handSize;
      cardInstance.currentAttack += handSize;
      cardInstance.currentHealth += handSize;
      cardInstance.maxHealth += handSize;
    }

    // Ombre du passé: +1 ATK et +1 PV par unité de même race au cimetière
    if (hasKwOnPlay(cardInstance, "ombre_du_passe") && cardInstance.card.race) {
      const graveCount = player.graveyard.filter(c => sharesRace(c.card, cardInstance.card) && c.card.card_type === "creature").length;
      cardInstance.summonBonusATK += graveCount;
      cardInstance.currentAttack += graveCount;
      cardInstance.currentHealth += graveCount;
      cardInstance.maxHealth += graveCount;
    }

    // Savant: +1 ATK et +1 PV par sort dans votre cimetière (X non-paramétré,
    // dérivé de l'état au moment de l'invocation — comme Suprématie/Ombre du passé).
    if (hasKwOnPlay(cardInstance, "savant")) {
      const spellCount = player.graveyard.filter(c => c.card.card_type === "spell").length;
      cardInstance.summonBonusATK += spellCount;
      cardInstance.currentAttack += spellCount;
      cardInstance.currentHealth += spellCount;
      cardInstance.maxHealth += spellCount;
    }

    // Profanation X: exile X cartes du cimetière, +1/+1 par carte
    if (hasKwOnPlay(cardInstance, "profanation")) {
      // X réglé d'abord ; texte d'effet puis moitié du coût pour les cartes anciennes.
      const legacyX = parseXValuesFromEffectText(cardInstance.card.effect_text)["profanation"]
        || Math.max(1, Math.floor(cardInstance.card.mana_cost / 2));
      const x = getKwX(cardInstance, "profanation", undefined, legacyX);
      profaner(cardInstance, player, x);
    }

    // Exhumation X: ressuscite une unité du cimetière (mana ≤ X)
    if (hasKwOnPlay(cardInstance, "exhumation")) {
      // X DÉCLARÉ d'abord. La dérivation `coût - 1` n'est qu'un repli pour les
      // cartes anciennes qui ne déclarent aucune valeur : l'appliquer d'office
      // faisait ignorer le X de la carte, si bien qu'une « Exhumation 2 » posée
      // sur une créature à 6 mana ranimait en réalité jusqu'à 5.
      // X absent ⇒ n'importe quel coût (convention coutLibre).
      const x = getKwX(cardInstance, "exhumation", undefined, 0);
      const resurrectable = player.graveyard.filter(c => c.card.card_type === "creature" && respecteCoutMax(c.card, x));
      if (resurrectable.length > 0 && placeLibreUnite(player)) {
        const idExhume = action.graveyardTargets?.exhumation ?? action.graveyardTargetInstanceId;
        const target = (idExhume
          ? resurrectable.find(c => c.instanceId === idExhume)
          : resurrectable[resurrectable.length - 1]) ?? resurrectable[resurrectable.length - 1];
        player.graveyard = player.graveyard.filter(c => c !== target);
        // Réutilise l'instance du cimetière pour CONSERVER ses bonus accumulés
        // (nouvelle identité pour éviter toute référence obsolète).
        returnInstanceToPlay(target);
        target.instanceId = generateInstanceId();
        // Traque (charge) → pas de mal d'invocation, même ressuscitée.
        target.hasSummoningSickness = !target.card.keywords.includes("charge");
        player.board.push(target);
      }
    }

    // Rappel: remettre une carte du cimetière en main
    // Rappel X : carte du cimetière de coût ≤ X (X absent ⇒ n'importe laquelle).
    const rappelables = hasKwOnPlay(cardInstance, "rappel")
      ? player.graveyard.filter(c => respecteCoutMax(c.card, getKwX(cardInstance, "rappel", undefined, 0)))
      : [];
    if (rappelables.length > 0) {
      const idRappel = action.graveyardTargets?.rappel ?? action.graveyardTargetInstanceId;
      const recallTarget = (idRappel
        ? rappelables.find(c => c.instanceId === idRappel)
        : rappelables[rappelables.length - 1]) ?? rappelables[rappelables.length - 1];
      if (recallTarget && player.hand.length < MAX_HAND_SIZE) {
        player.graveyard = player.graveyard.filter(c => c !== recallTarget);
        // Conserve les bonus accumulés (nouvelle identité d'instance).
        returnInstanceToPlay(recallTarget);
        recallTarget.instanceId = generateInstanceId();
        player.hand.push(recallTarget);
        triggerReturnToHand(recallTarget, player, opponent);
      }
    }

    // Sélection X / Renfort Royal X / Sélection magique X : same picker
    // flow. Lookup tries the allianceCardPool first (Sélection / Renfort Royal)
    // and falls back to allSpellsPool (Sélection magique sources its choices
    // there).
    //
    // UNE carte PAR mot-clé porté : `selectionCardIds[kw]` d'abord, sinon le
    // champ unique `selectionCardId` — consommé UNE seule fois, pour le premier
    // mot-clé sans réponse dédiée, sans quoi une action ancienne (un seul
    // choix journalisé) ferait gagner trois fois la même carte à une créature
    // à trois Sélections.
    {
      let repliConsomme = false;
      for (const kw of SELECTION_KWS_CREATURE) {
        if (!cardHasKwOnPlay(cardInstance.card, kw)) continue;
        let id = action.selectionCardIds?.[kw];
        if (id == null && !repliConsomme && action.selectionCardId != null) {
          id = action.selectionCardId;
          repliConsomme = true;
        }
        if (id == null) continue;
        // La carte réclamée doit figurer dans l'OFFRE. Elle se recalcule sur
        // l'état d'AVANT l'action (`state`), celui que le client avait sous les
        // yeux en ouvrant sa modale : l'offre est semée dessus, pas tirée de la
        // RNG partagée. Sans ce contrôle, une action forgée réclamait n'importe
        // quelle carte du vivier, et le rejeu serveur l'acceptait.
        const amp = selectionAmplitudeOnPlay(cardInstance.card, kw);
        const offre = selectionCardsForKeyword(kw, state, amp.x, cardInstance.card, undefined, undefined, amp.randomX, amp.minX);
        if (!offre.some(c => c.id === id)) continue;
        const chosenCard = newState.allianceCardPool?.find(c => c.id === id)
          ?? newState.allSpellsPool?.find(c => c.id === id);
        if (chosenCard && player.hand.length < MAX_HAND_SIZE) {
          player.hand.push(createCardInstance(chosenCard));
        }
      }
    }

    // Bénédiction: soigne complètement une unité ciblée
    if (hasKwOnPlay(cardInstance, "benediction")) for (const tid of ciblesOnPlay(cardInstance, "benediction", action.targetInstanceId, player, opponent)) {
      const healTarget = tid ? player.board.find(c => c.instanceId === tid) : undefined;
      if (healTarget) {
        healTarget.currentHealth = healTarget.maxHealth;
        healTarget.isPoisoned = false;
        delete healTarget.isPlagued;
      }
    }

    // Traque du destin X: révèle X premières cartes du deck, le joueur en
    // choisit une (action.divinationChoiceIndex — reuse of the divination
    // picker UI), reste en dessous dans un ordre aléatoire.
    if (hasKwOnPlay(cardInstance, "traque_du_destin") && player.deck.length > 0) {
      resolveTraqueDuDestin(player, getTraqueDuDestinX(cardInstance.card), action.divinationChoiceIndex ?? 0);
    }

    // Sang mêlé (+1 ATK / +1 PV par race alliée différente) est désormais une
    // aura DYNAMIQUE entièrement gérée par recalculateAuras (ATK + PV via
    // sangMeleHealthBonus), appelé juste après la mise en jeu. Plus de bonus PV
    // permanent cuit ici — sinon le PV ne redescendait jamais (bug signalé).

    // FIERTÉ DU FACTION X : l'unité posée arrive avec +X/+X par allié de la même faction
    // qui porte la capacité. X se lit sur CHAQUE porteur (ils s'additionnent),
    // dans l'ordre de Commandement X : X de la carte, X d'un don, puis le X
    // implicite — 1, l'ancien forfait, pour les cartes qui n'en déclarent aucun.
    if (cardInstance.card.faction) {
      for (const ally of player.board) {
        if (ally !== cardInstance && hasKw(ally, "fierte_de_la_faction") && ally.card.faction === cardInstance.card.faction) {
          const propre = getKwX(ally, "fierte_de_la_faction", undefined, 0);
          const x = propre > 0 ? propre : (ally.grantedKeywordX["fierte_de_la_faction"] ?? KEYWORD_DEFAULT_X.fierte_de_la_faction);
          cardInstance.summonBonusATK += x;
          cardInstance.currentAttack += x;
          cardInstance.currentHealth += x;
          cardInstance.maxHealth += x;
        }
      }
      // Emblèmes de Fierté de la faction (forme action) : même bonus, X par pile,
      // pour les unités de la faction de l'action qui l'a posé.
      for (const e of player.emblems ?? []) {
        if (e.abilityId !== "fierte_de_la_faction" || e.sourceFaction !== cardInstance.card.faction) continue;
        const x = e.stacks * (e.params?.amount ?? KEYWORD_DEFAULT_X.fierte_de_la_faction);
        cardInstance.summonBonusATK += x;
        cardInstance.currentAttack += x;
        cardInstance.currentHealth += x;
        cardInstance.maxHealth += x;
      }
    }

    // Solidarité X: piochez X cartes si 2+ alliés de même race
    if (hasKwOnPlay(cardInstance, "solidarite") && cardInstance.card.race) {
      const sameRaceCount = player.board.filter(a => a !== cardInstance && sharesRace(a.card, cardInstance.card)).length;
      if (sameRaceCount >= 2) {
        const solXVals = parseXValuesFromEffectText(cardInstance.card.effect_text);
        const x = solXVals["solidarite"] || Math.max(1, Math.floor(cardInstance.card.mana_cost / 3));
        for (let i = 0; i < x; i++) drawCard(player);
      }
    }

    // Appel de la faction X: met en jeu la première unité de même faction (coût ≤ X) depuis le deck.
    // Gated sur hasKwOnPlay pour qu'une instance en mode mort/attaque/retour/fin-de-tour/
    // tap ne se déclenche PAS à l'invocation ; elle passe alors par resolveCuratedKeywordEffect.
    if (hasKwOnPlay(cardInstance, "appel_de_la_faction") && cardInstance.card.faction && placeLibreUnite(player)) {
      // X lu dans le modèle unifié (le repli [Appel de la faction X] du texte y est
      // intégré) ; absent ⇒ n'importe quel coût.
      const x = getKwX(cardInstance, "appel_de_la_faction", undefined, 0);
      const idx = player.deck.findIndex(c => c.card.faction === cardInstance.card.faction && c.card.card_type === "creature" && respecteCoutMax(c.card, x));
      if (idx >= 0) {
        const [called] = player.deck.splice(idx, 1);
        const calledInstance = createCardInstance(called.card);
        // Mal d'invocation par défaut, sauf Traque portée par l'appelée (même
        // règle que la main / Exhumation / Invocation X).
        calledInstance.hasSummoningSickness = !hasKw(calledInstance, "charge");
        player.board.push(calledInstance);
      }
    }

    // Appel Suprême: récupère en main la créature de la race fixée au coût en
    // mana le plus élevé restante dans le deck (au hasard si égalité). La race
    // est portée par la capacité (keyword_instances[i].race).
    // Appel Suprême : la carte la plus chère du deck rejoint la main (plus de
    // race depuis le 2026-09-13 — une éventuelle race héritée est ignorée).
    if (hasKwOnPlay(cardInstance, "appel_supreme")) appelSupreme(player);

    // Faveur X : une commune du vivier d'alignement rejoint la main, au hasard.
    // Aucune modale, donc rien à attendre du client — contrairement aux
    // Sélections juste au-dessus, qui lisent un choix dans `action`.
    if (hasKwOnPlay(cardInstance, "faveur")) {
      const { x: xF, randomX: aleaF, minX: minF } = selectionAmplitudeOnPlay(cardInstance.card, "faveur");
      resolveFaveur(player, xF, aleaF, cardInstance.card, undefined, cardInstance.instanceId, minF);
    }

    // Forge X : un objet de la collection mélangé dans le deck, au hasard.
    if (hasKwOnPlay(cardInstance, "forge")) {
      const cap = getCapabilities(cardInstance.card).find(c => c.abilityId === "forge" && c.trigger === "on_play");
      resolveForge(player, cap?.params?.x, cap?.params?.minX, cardInstance.card);
    }

    // Rassemblement X: révèle X premières cartes du deck, unités de même race en main, reste défaussé
    if (hasKwOnPlay(cardInstance, "rassemblement") && cardInstance.card.race && player.deck.length > 0) {
      const rasXVals = parseXValuesFromEffectText(cardInstance.card.effect_text);
      const x = rasXVals["rassemblement"] || Math.max(1, Math.floor(cardInstance.card.mana_cost / 2));
      const count = Math.min(x, player.deck.length);
      const revealed = player.deck.splice(0, count);
      for (const c of revealed) {
        if (sharesRace(c.card, cardInstance.card) && c.card.card_type === "creature" && player.hand.length < MAX_HAND_SIZE) {
          player.hand.push(c);
        } else {
          player.graveyard.push(c);
        }
      }
    }

    // Tempête X — on-play, deals X damage spread one-by-one across the
    // currently-alive enemy creatures. Each "drop" picks a random target
    // from the live enemies (re-evaluated per drop so dead creatures stop
    // taking hits). Does not target the enemy hero. Gated on hasKwOnPlay so
    // a Tempête instance set to "death"/"tap" mode doesn't ALSO fire here at
    // summon — it resolves from resolveCuratedKeywordEffect instead.
    if (hasKwOnPlay(cardInstance, "tempete")) {
      const total = getKwX(cardInstance, "tempete", undefined, Math.max(1, Math.floor(cardInstance.card.mana_cost / 3)));
      for (let drop = 0; drop < total; drop++) {
        const alive = opponent.board.filter((u) => u.currentHealth > 0);
        if (alive.length === 0) break;
        const target = alive[Math.floor(rng() * alive.length)];
        // SOURCE = la créature, pas le héros. C'est ELLE qui porte Tempête, et
        // c'est d'elle que dépendent les effets liés à l'auteur des dégâts —
        // Touché mortel en tête, dont la garde exige une instance (`"instanceId"
        // in source`) et qu'un héros ne franchissait jamais. Une unité « Touché
        // mortel + Tempête » ne tuait donc rien à son entrée.
        //
        // Le chemin de REJEU (mort / activation / retour) passait déjà la
        // créature : c'est l'entrée en jeu qui était l'exception.
        // `fromSpell: false` : Tempête d'ENTRÉE EN JEU est une capacité de
        // créature, comme sur le chemin curé (resolveCuratedKeywordEffect). Sans
        // lui elle passait pour une action — bloquée par Transcendance ici mais
        // pas là-bas, et elle aurait été doublée contre une Éthérée.
        dealDamageToCreature(target, 1, false, true, cardInstance, false);
        sequentialHitsSink.push({ targetInstanceId: target.instanceId, type: "damage" });
        interrompreSurBlessure();
      }
    }

    // Canon X — invocation : X dégâts à une unité ennemie au hasard, par le
    // préréglage composé (tirage semé, Ombre touchable, rien sans cible).
    if (hasKwOnPlay(cardInstance, "canon")) {
      resolveComposedEffect(canonPreset(getKwX(cardInstance, "canon", undefined, 1)), cardInstance, player, opponent,
        undefined, false, { trigger: "on_play" });
    }

    // Cataclysme X — invocation : X dégâts (plein, déterministe) à TOUTES les
    // créatures des deux camps, la source COMPRISE (elle est sur player.board).
    if (hasKwOnPlay(cardInstance, "cataclysme")) {
      const x = getKwX(cardInstance, "cataclysme", undefined, Math.max(1, Math.floor(cardInstance.card.mana_cost / 3)));
      for (const c of [...opponent.board, ...player.board]) {
        // Même correction que Tempête ci-dessus : la source est la créature.
        dealDamageToCreature(c, x, false, true, cardInstance, false);
        sequentialHitsSink.push({ targetInstanceId: c.instanceId, type: "damage" });
      }
    }

    // Déferlement X — invocation : X dégâts (plein) à toutes les unités
    // ENNEMIES. Capacité de créature, comme Cataclysme : la source est l'unité.
    if (hasKwOnPlay(cardInstance, "deferlement")) {
      const x = getKwX(cardInstance, "deferlement", undefined, Math.max(1, Math.floor(cardInstance.card.mana_cost / 3)));
      for (const c of [...opponent.board]) {
        dealDamageToCreature(c, x, false, true, cardInstance, false);
        sequentialHitsSink.push({ targetInstanceId: c.instanceId, type: "damage" });
      }
    }

    // Instinct de meute X — on-play, fires once if any same-alliance ally
    // (owned by this player) joined the graveyard during the CURRENT
    // turn. Single +X/+X grant; does not stack with the number of dead
    // allies. Reads `diedOnTurn` stamped by cleanDeadCreatures.
    if (hasKwOnPlay(cardInstance, "instinct_de_meute")) {
      const imXVals = parseXValuesFromEffectText(cardInstance.card.effect_text);
      const x = imXVals["instinct_de_meute"] || Math.max(1, Math.floor(cardInstance.card.mana_cost / 3));
      cardInstance.instinctDeMeuteX = x;
      const sameAllianceDiedThisTurn = cardInstance.card.alliance
        ? player.graveyard.some(
            (g) =>
              g.diedOnTurn === currentTurnNumber &&
              g.card.alliance === cardInstance.card.alliance,
          ) || allieDevoreCeTour(player, cardInstance.card.alliance)
        : false;
      if (sameAllianceDiedThisTurn) {
        cardInstance.instinctDeMeuteATKBonus = x;
        cardInstance.currentAttack += x;
        cardInstance.currentHealth += x;
        cardInstance.maxHealth += x;
      }
    }

    // Persécution / Riposte / Carnage / Sacrifice démoniaque / Héritage : X
    // figés sur l'instance. Reposés ici — après les dons éventuels de cette
    // entrée en jeu, qui peuvent avoir ajouté un de ces mots-clés — par le
    // MÊME helper qu'à la création de l'instance (cf. stampKeywordXValues).
    stampKeywordXValues(cardInstance);

    // Tactique X : attribue à un allié X capacités de la source, TIRÉES AU
    // HASARD. Le joueur ne désigne que le bénéficiaire ; le X vient de la carte
    // (l'ancien code en transmettait toujours une seule, X saisi ou non).
    if (hasKwOnPlay(cardInstance, "tactique")) {
      const instT = instanceOnPlay(cardInstance.card, "tactique");
      const x = getKwX(cardInstance, "tactique", undefined, 1);
      // « Sur elle-même » (S) : la porteuse se donne ses capacités. Sinon une
      // autre unité désignée, ou toutes (portée « A », via ciblesOnPlay).
      const cibles = kwInstanceSoi(instT)
        ? [cardInstance]
        : ciblesOnPlay(cardInstance, "tactique", action.targetInstanceId, player, opponent)
          .map(tid => tid ? player.board.find(c => c.instanceId === tid && c !== cardInstance) : undefined);
      for (const t of cibles) if (t) appliquerTactique(t, x);
    }

    // Relancer X: rejoue les X derniers sorts lancés
    if (hasKw(cardInstance, "relancer")) {
      const relXVals = parseXValuesFromEffectText(cardInstance.card.effect_text);
      const x = relXVals["relancer"] || 1;
      recastSpells(newState, player, opponent, x);
    }

    // Conférer : confère la capacité choisie à une/aux unité(s) alliée(s).
    if (hasKwOnPlay(cardInstance, "conferer")) {
      const inst = cardInstance.card.keyword_instances?.find(k => k.id === "conferer" && !k.mode);
      const abilityId = inst?.grantAbilityId;
      if (abilityId) {
        const scope = inst?.grantScope ?? "target";
        // L'instance « conferer » n'a pas de X à elle : ses x/y portent
        // l'amplitude de la capacité CONFÉRÉE (Conférer → Gloire +2/+1).
        const params = grantParamsFor(abilityId, inst?.x, inst?.y, inst?.position);
        if (scope === "all_allies") {
          for (const ally of player.board) applyGrantedKeyword(ally, abilityId, params, true);
        } else if (action.targetInstanceId) {
          const t = findCreatureOnBoard(player, action.targetInstanceId);
          if (t) applyGrantedKeyword(t, abilityId, params, true);
        }
      }
    }

    // Bruitage des capacités CURÉES à l'entrée en jeu. Émis ici, en un point,
    // plutôt qu'aux ~40 blocs `if (hasKwOnPlay(...))` qui précèdent : ils n'ont
    // aucun point de passage commun, et quarante sites à tenir d'accord est
    // exactement le motif d'inventaire dupliqué qui a déjà dérivé plusieurs fois
    // ici. On balaie donc les capacités déclarées on_play de la carte.
    //
    // Nuance ASSUMÉE : une capacité qui fizzle (aucune cible, plateau plein…)
    // sonnera quand même. Pour un bruitage, le faux positif est préférable au
    // silence — et l'alternative coûterait quarante instrumentations.
    // Les composés sont exclus ici : ils sonnent depuis buildComposedFrames.
    for (const cap of getCapabilities(cardInstance.card)) {
      if (cap.trigger === "on_play" && !cap.composed) {
        noteAbilitySfx(cap.abilityId, "on_play");
        noterDeclenchement(cap.abilityId, cleCreature(cardInstance));
      }
    }

    // EMBLÈMES. On DÉCLENCHE d'abord ceux déjà en place — une créature qui
    // arrive ne doit pas réveiller son propre emblème pour sa propre arrivée —
    // puis on pose les siens. Hors de la pile composée : la pose est immédiate
    // et sans cible.
    // Frontière pour l'ÉCRAN : la cascade curée d'entrée en jeu (Tempête,
    // Cataclysme, Canon…) se joue AVANT les emblèmes et les composés « après ».
    markAnimationCheckpoint("effet");
    fireEmblemsForEvent("on_play", player, opponent);
    placeEmblemsForCard(cardInstance.card, player, opponent);
    markAnimationCheckpoint("effet");

    // Effets composés à l'entrée en jeu (modèle hybride) → pile LIFO. Un effet
    // poussé pendant la résolution (ex. mort déclenchée par un dégât on_play) se
    // résout avant la frame sœur suivante (interruption). Les morts sont
    // traitées par settleDeaths pendant le drain.
    pushFrames(newState, buildComposedFrames(
      cardInstance.card, "on_play", cardInstance, player.id, action.targetMap, action.targetInstanceId,
      { only: (c) => !composesAvantCascade.has(c.uid) },
    ));
    drainStack(newState);

    // Déclenchement : le porteur rejoue une fois les effets composés des AUTRES
    // alliés (sous-ensemble figé), après que ses propres effets d'entrée aient
    // résolu. Pousse les frames source = l'allié d'origine puis draine.
    if (hasKwOnPlay(cardInstance, "declenchement")) {
      runDeclenchement(newState, cardInstance, getDeclenchementTriggers(cardInstance.card), player);
    }

    // Filet : nettoie les morts causées par les effets curated on-play inline
    // (tactique / relancer / conférer…) — encore résolus hors pile à ce palier
    // (migration des curated = palier g). Idempotent si la pile a déjà tout
    // nettoyé. Recalcul d'auras garanti (parité avec l'ancien comportement).
    settleDeaths(newState, 0);
    recalculateAuras(player, opponent);

  } else if (card.card_type === "spell") {
    // Contresort : un contre ARMÉ PAR UN SORT adverse (PlayerState.contresort)
    // est consommé en premier — il n'a pas d'autre logement et ne se réarme
    // jamais, alors que la garde d'une UNITÉ reste visible sur le plateau et
    // se réarme au retour en jeu. Dans les deux cas le sort part au cimetière
    // sans effet.
    if ((opponent.contresort ?? 0) > 0) {
      opponent.contresort = (opponent.contresort ?? 0) - 1;
      // Contré, il a bel et bien été JOUÉ : il compte pour Usurpation.
      if (usurpationJouee) compterUsurpation(player, cardInstance);
      player.graveyard.push(cardInstance);
      newState.lastAction = action;
      return newState;
    }
    // Contresort: check if opponent has an active counter-spell
    const counterUnit = opponent.board.find(c => chargesDeGarde(c, "contresort") > 0);
    if (counterUnit) {
      consommerGarde(counterUnit, "contresort");
      if (usurpationJouee) compterUsurpation(player, cardInstance);
      // Spell is countered — goes to graveyard without effect
      player.graveyard.push(cardInstance);
      newState.lastAction = action;
      return newState;
    }

    // Touché mortel porté par le SORT : modificateur global de sa résolution —
    // toute créature qu'il blesse meurt. Remis à false au début de chaque action.
    lethalSpellActive = cardHasLethalTouch(card);

    // Build target map from action
    const targetMap: Record<string, string> = { ...(action.targetMap ?? {}) };
    // Backward compat: single targetInstanceId → target_0
    if (action.targetInstanceId && !action.targetMap) {
      targetMap["target_0"] = action.targetInstanceId;
    }
    // CREUSER : le picker de choix « 1 parmi X » est le même que Divination et
    // renvoie donc un `divinationChoiceIndex`. On le convertit ici dans le slot
    // que lit la forme SORT, pour que les deux formes partagent un seul chemin
    // d'interface au lieu d'en maintenir deux.
    const creuserIdx = deckChoiceFor(action, "creuser");
    if (creuserIdx != null && targetMap["creuser_0"] == null) {
      targetMap["creuser_0"] = String(creuserIdx);
    }
    // PRÉSAGE : même picker, même conversion, slot dédié. Chacun lit désormais
    // SON index (deckChoiceIndices) : un sort portant à la fois Creuser et
    // Présage ne reçoit plus deux fois le même nombre.
    const presageIdx = deckChoiceFor(action, "presage");
    if (presageIdx != null && targetMap["presage_0"] == null) {
      targetMap["presage_0"] = String(presageIdx);
    }
    // DIVINATION : même picker, même conversion, slot dédié.
    const divinationIdx = deckChoiceFor(action, "divination");
    if (divinationIdx != null && targetMap["divination_0"] == null) {
      targetMap["divination_0"] = String(divinationIdx);
    }

    // Track spell in history (exclude spells with "relancer" to prevent loops)
    const hasRelancer = card.spell_keywords?.some(kw => kw.id === "relancer") ?? false;
    if (!hasRelancer) {
      player.spellHistory.push({ card, targetMap: { ...targetMap } });
    }

    // Corps de résolution PARTAGÉ avec les sorts relancés / déchaînés. Le repli
    // legacy garde `action.targetInstanceId` : sur ce chemin il n'existe pas de
    // targetMap moderne, et les deux ne coïncident que par la compatibilité
    // ascendante posée plus haut (`targetMap["target_0"] = targetInstanceId`).
    // `manaCost` = ce que ce sort vient RÉELLEMENT de coûter (Concentration
    // gravée sur l'instance comprise). Discipline en lit la parité, et
    // l'instance n'est plus atteignable une fois la résolution commencée.
    // Sort APPRIS (Apprentissage X) : lancé sans mana, `manaCost` vaut 0 — une
    // parité toujours PAIRE. On transmet le coût qu'il aurait depuis la main,
    // comme pour un sort relancé : « gratuit » n'est pas « de coût 0 ».
    const coutDeLaCarte = apprenante ? effectiveManaCost(cardInstance, player) : manaCost;
    const ctx = resolveSpellCard(newState, player, opponent, card, targetMap, action.targetInstanceId, coutDeLaCarte, tempoAmount);
    // Usurpation : compté une fois résolu, pour que sa propre Usurpation ne se
    // compte pas — et avant les morts, que les râles d'agonie le voient joué.
    if (usurpationJouee) compterUsurpation(player, cardInstance);

    // Morts causées par les phases 2/3, les composés et le repli legacy.
    settleSpellDeaths(ctx);
    // BOOMERANG : le sort repart dans le deck plutôt qu'au cimetière. Il n'y
    // transite JAMAIS — aucun effet de cimetière ne le voit passer.
    // Un sort MÉMORISÉ ne va jamais au cimetière — c'est tout le propos
    // d'Apprentissage. Boomerang n'a pas davantage de sens ici : le sort n'a
    // pas de deck où repartir.
    // (La créature a été engagée et révélée plus haut, avec les gardes
    // d'activation — même ordre que tapActivate.)
    if (!apprenante && spellHasBoomerang(card)) resolveBoomerang(player, cardInstance);
    else if (!apprenante) player.graveyard.push(cardInstance);
    recalculateAuras(player, opponent);
  } else if (estUnObjet(card)) {
    // OBJET — il se pose sur la table, dans une des places d'OBJET.
    //
    // Sans cette branche, un objet tombait entre les deux précédentes : le mana
    // était débité, la carte quittait la main, et RIEN n'arrivait sur la table.
    if (!placeLibreObjet(player)) return state;
    player.items = [...objetsDe(player), cardInstance];

    // EFFETS « À L'ARRIVÉE EN JEU ». Ils partent ICI, à la pose, comme pour
    // n'importe quelle carte — l'arrivée en jeu d'un objet est son arrivée en
    // jeu, et n'a RIEN à voir avec la mécanique d'équipement.
    //
    // Ils étaient résolus à l'équipement, sur une règle que je m'étais donnée
    // (« l'équipement EST l'entrée en jeu de la capacité »). C'était une
    // invention, et elle ouvrait un exploit : déplacer l'objet d'une créature à
    // l'autre rejouait l'effet, et à coût d'équipement nul la boucle était
    // gratuite — dix allers-retours suffisaient à vider le héros adverse.
    // Ancré sur l'arrivée, l'effet ne part qu'UNE fois, et le déplacement ne
    // redéclenche plus rien.
    //
    // La SOURCE est l'objet lui-même : il est sur la table, il porte un
    // instanceId, et c'est lui que le joueur voit agir. Il n'a pas besoin d'un
    // porteur — il n'en a pas encore.
    placeEmblemsForCard(cardInstance.card, player, opponent);
    runComposedCapsForCard(cardInstance.card, "on_play", cardInstance, player, opponent,
      action.targetMap, undefined, { skipEmblems: true });
    const mortsObjP = cleanDeadCreatures(player);
    const mortsObjO = cleanDeadCreatures(opponent);
    processDeathTriggers(mortsObjP, player, opponent);
    processDeathTriggers(mortsObjO, opponent, player);
    recalculateAuras(player, opponent);
  }

  newState.lastAction = action;
  checkWinCondition(newState);
  return newState;
}

// ============================================================
// SPELL EFFECTS
// ============================================================

function resolveSpellEffect(
  state: GameState,
  effect: SpellEffect,
  caster: PlayerState,
  opponent: PlayerState,
  targetInstanceId?: string
) {
  switch (effect.type) {
    case "deal_damage": {
      const amount = effect.amount ?? 0;
      switch (effect.target) {
        case "enemy_hero":
          dealDamageToHero(opponent.hero, amount);
          break;
        case "friendly_hero":
          dealDamageToHero(caster.hero, amount, null, caster);
          break;
        case "any":
        case "any_creature": {
          if (targetInstanceId === "enemy_hero") {
            dealDamageToHero(opponent.hero, amount);
          } else if (targetInstanceId === "friendly_hero") {
            dealDamageToHero(caster.hero, amount, null, caster);
          } else if (targetInstanceId) {
            const target = findCreatureOnBoard(caster, targetInstanceId) ?? findCreatureOnBoard(opponent, targetInstanceId);
            if (target) dealDamageToCreature(target, amount, false, true, caster.hero);
          }
          break;
        }
        case "all_enemy_creatures":
          [...opponent.board].forEach(c => dealDamageToCreature(c, amount, false, true, caster.hero));
          break;
        case "all_enemies":
          dealDamageToHero(opponent.hero, amount);
          [...opponent.board].forEach(c => dealDamageToCreature(c, amount, false, true, caster.hero));
          break;
        case "all_friendly_creatures":
          [...caster.board].forEach(c => dealDamageToCreature(c, amount, false, true, caster.hero));
          break;
      }
      break;
    }
    case "heal": {
      const amount = effect.amount ?? 0;
      if (effect.target === "friendly_hero") {
        soignerHeros(caster.hero, amount);
      } else if (effect.target === "enemy_hero") {
        soignerHeros(opponent.hero, amount);
      } else if (targetInstanceId) {
        const target = findCreatureOnBoard(caster, targetInstanceId);
        if (target) target.currentHealth = Math.min(target.maxHealth, target.currentHealth + amount);
      }
      break;
    }
    case "buff": {
      if (targetInstanceId) {
        const target = findCreatureOnBoard(caster, targetInstanceId) ?? findCreatureOnBoard(opponent, targetInstanceId);
        if (target) {
          const atkBuff = effect.attack ?? 0;
          const hpBuff = effect.health ?? 0;
          // Apply buff to base stats so recalculateAuras doesn't erase ATK bonus
          target.card = { ...target.card, attack: (target.card.attack ?? 0) + atkBuff, health: (target.card.health ?? 0) + hpBuff };
          target.currentAttack += atkBuff;
          target.currentHealth += hpBuff;
          target.maxHealth += hpBuff;
        }
      }
      break;
    }
    case "grant_keyword": {
      if (targetInstanceId && effect.keyword) {
        const target = findCreatureOnBoard(caster, targetInstanceId);
        if (target) {
          // Don PONCTUEL : passe par le chemin commun pour réarmer les
          // capacités à usage (Ombre révélée, esquive dépensée…) au lieu de
          // ne poser que le mot-clé.
          applyGrantedKeyword(target, effect.keyword, undefined, true);
        }
      }
      break;
    }
    case "draw_cards": {
      const amount = effect.amount ?? 1;
      for (let i = 0; i < amount; i++) drawCard(caster);
      break;
    }
    case "resurrect": {
      const amount = effect.amount ?? 1;
      const deadCreatures = caster.graveyard.filter(c => c.card.card_type === "creature");
      const shuffled = shuffleArray(deadCreatures);
      const toResurrect = shuffled.slice(0, amount);
      for (const creature of toResurrect) {
        const idx = caster.graveyard.indexOf(creature);
        if (idx !== -1) caster.graveyard.splice(idx, 1);
        creature.currentAttack = creature.card.attack ?? 0;
        creature.currentHealth = creature.card.health ?? 1;
        creature.maxHealth = creature.card.health ?? 1;
        creature.hasDivineShield = creature.card.keywords.includes("divine_shield");
        poserPesteNative(creature);
        creature.hasAttacked = false;
        creature.hasSummoningSickness = !creature.card.keywords.includes("charge");
        creature.attacksRemaining = maxAttacksFor(creature);
        creature.instanceId = generateInstanceId();
        if (effect.target === "friendly_graveyard_to_board") {
          if (placeLibreUnite(caster)) caster.board.push(creature);
        } else {
          if (caster.hand.length < MAX_HAND_SIZE) {
            caster.hand.push(creature);
            triggerReturnToHand(creature, caster, opponent);
          }
        }
      }
      break;
    }
    case "gain_mana": {
      caster.mana += effect.amount ?? 1;
      break;
    }
  }
}

// ============================================================
// RECAST — pick random valid target for a spell keyword
// ============================================================

function pickRandomTarget(
  player: PlayerState,
  opponent: PlayerState,
  targetType: SpellTargetType | undefined
): string | undefined {
  if (!targetType) return undefined;
  const candidates: string[] = [];
  switch (targetType) {
    case "any":
      candidates.push("enemy_hero", "friendly_hero");
      opponent.board.forEach(c => candidates.push(c.instanceId));
      player.board.forEach(c => candidates.push(c.instanceId));
      break;
    case "any_creature":
      opponent.board.forEach(c => candidates.push(c.instanceId));
      player.board.forEach(c => candidates.push(c.instanceId));
      break;
    case "any_creature_or_item":
      opponent.board.forEach(c => candidates.push(c.instanceId));
      player.board.forEach(c => candidates.push(c.instanceId));
      objetsDe(opponent).forEach(o => candidates.push(o.instanceId));
      objetsDe(player).forEach(o => candidates.push(o.instanceId));
      break;
    case "enemy_hero":
      candidates.push("enemy_hero");
      break;
    case "friendly_hero":
      candidates.push("friendly_hero");
      break;
    case "friendly_any":
      candidates.push("friendly_hero");
      player.board.forEach(c => candidates.push(c.instanceId));
      break;
    case "enemy_any":
      candidates.push("enemy_hero");
      opponent.board.forEach(c => candidates.push(c.instanceId));
      break;
    case "enemy_creature":
      opponent.board.forEach(c => candidates.push(c.instanceId));
      break;
    case "friendly_creature":
      player.board.forEach(c => candidates.push(c.instanceId));
      break;
    case "all_enemy_creatures":
    case "all_enemies":
    case "all_friendly_creatures":
      return undefined; // AoE — no target needed
    case "friendly_graveyard":
    case "friendly_graveyard_to_board":
      player.graveyard
        .filter(c => c.card.card_type === "creature")
        .forEach(c => candidates.push(c.instanceId));
      break;
  }
  if (candidates.length === 0) return undefined;
  // MUST use the shared seeded rng (not Math.random) — this runs during action
  // replay on BOTH clients, so a non-deterministic draw makes each client pick a
  // different target, permanently desyncing the match (divergent board / HP /
  // graveyard). All other engine randomness already goes through rng().
  return candidates[Math.floor(rng() * candidates.length)];
}

function recastSpells(
  state: GameState,
  player: PlayerState,
  opponent: PlayerState,
  amount: number
): void {
  const history = player.spellHistory;
  const toRecast = history.slice(-amount).reverse(); // most recent first

  for (const entry of toRecast) {
    const card = entry.card;

    // Skip spells that themselves have relancer (safety)
    if (card.spell_keywords?.some(kw => kw.id === "relancer")) continue;

    castSpellWithRandomTargets(state, player, opponent, card);
  }
}

/** Lance `card` (un sort) comme s'il venait de la main, avec des cibles tirées
 *  au hasard (RNG semé partagé) — corps commun de Relancer X (recastSpells) et
 *  de Déchainement X/Y. Pousse l'événement d'animation `recastEvents` (overlay
 *  + flèches vers les cibles réelles), résout les mots-clés de sort puis les
 *  effets composables, et balaie les morts. N'ajoute PAS le sort à
 *  l'historique (spellHistory ne trace que les sorts joués depuis la main). */
function castSpellWithRandomTargets(
  state: GameState,
  player: PlayerState,
  opponent: PlayerState,
  card: Card,
): void {
  // Build random target map
  const targetMap: Record<string, string> = {};
  // Vraies cibles du sort (pour l'animation « comme depuis la main »), hors
  // fallback target_0 défensif ci-dessous — sinon un sort de zone afficherait
  // une flèche parasite vers une créature aléatoire.
  const realTargetIds: string[] = [];
  // Créneaux de la vue IMMÉDIATE : les effets à Retard ciblent à terme.
  const tcard = immediateSpellView(card);
  if (tcard.spell_keywords?.length) {
    for (let i = 0; i < tcard.spell_keywords.length; i++) {
      const kw = tcard.spell_keywords[i];
      const def = SPELL_KEYWORDS[kw.id];
      if (!def) continue;
      // Portée « toutes » : la résolution se passe de cible.
      if (porteeValide(kw.targetScope, spellScopes(kw.id))) continue;
      if (def.needsTarget) {
        // Cible cimetière : `pickRandomTarget` tire parmi TOUTES les créatures
        // du cimetière, sans appliquer les règles d'éligibilité propres au
        // mot-clé. Exhumation X plafonne le coût des ressuscitables : un tirage
        // qui tombait sur une créature trop chère faisait fizzler l'effet alors
        // qu'une cible valide attendait juste à côté (échec ~1 fois sur 2 selon
        // la graine). On réutilise donc le provider du picker interactif, seule
        // définition faisant autorité sur ce qui est ressuscitable.
        const graveyardSlot = def.targetType === "friendly_graveyard"
          || def.targetType === "friendly_graveyard_to_board";
        let target: string | undefined;
        if (graveyardSlot) {
          const eligible = getSpellGraveyardTargets(
            { players: [player, opponent], currentPlayerIndex: 0 } as unknown as GameState,
            card, i,
          );
          target = eligible.length > 0 ? eligible[Math.floor(rng() * eligible.length)] : undefined;
        } else {
          target = pickRandomTarget(player, opponent, def.targetType);
        }
        if (target) { targetMap[`kw_${i}`] = target; realTargetIds.push(target); }
      }
    }
  }
  // Sélection / Renfort Royal / Sélection magique attendent un ID DE CARTE
  // choisi par le joueur dans la modale « 1 parmi 3 » (slots nommés
  // `selection_0` / `renfort_royal_0` / `selection_magique_0`). Un sort
  // relancé n'a personne pour choisir : sans pré-tirage, resolveSpellKeywords
  // ne trouve aucun slot et l'effet disparaît EN SILENCE (ex. « Renfort des
  // Trois Peuples » relancé résolvait Tempête 3 mais pas Sélection 2). On tire
  // au hasard parmi les options éligibles avec le RNG semé partagé — même
  // parti pris que le chemin créature quand la modale ne peut pas s'ouvrir.
  const SELECTION_KW_IDS = ["selection", "renfort_royal", "selection_magique", "tresor"] as const;
  for (const kw of tcard.spell_keywords ?? []) {
    const selId = SELECTION_KW_IDS.find((id) => id === kw.id);
    if (!selId) continue;
    // Les getters d'options lisent players[currentPlayerIndex] : on leur
    // présente une vue où le LANCEUR est le joueur courant (le reste de
    // l'état — pools, turnNumber pour la graine — est conservé).
    const selState = {
      ...state,
      players: [player, opponent],
      currentPlayerIndex: 0,
    } as GameState;
    const options = selectionCardsForKeyword(selId, selState, kw.amount ?? 0, card, undefined, undefined, kw.randomX === true, kw.minX);
    if (options.length === 0) continue;
    targetMap[`${selId}_0`] = String(options[Math.floor(rng() * options.length)].id);
  }

  // Also set target_0 for composable effects / legacy
  if (card.spell_effects?.targets?.length) {
    for (const slot of card.spell_effects.targets) {
      const target = pickRandomTarget(player, opponent, slot.type as SpellTargetType);
      if (target) { targetMap[slot.slot] = target; realTargetIds.push(target); }
    }
  }
  if (!targetMap["target_0"]) {
    const fallback = pickRandomTarget(player, opponent, "any");
    if (fallback) targetMap["target_0"] = fallback;
  }

  // Indice d'animation : rejoue le sort relancé comme s'il venait de la main
  // (overlay + flèches vers ses cibles). Cibles héros caster-relatives →
  // sentinelles absolues __hero_<idx>__ (traduites par POV côté store).
  const pIdx = state.players.indexOf(player);
  const oIdx = state.players.indexOf(opponent);
  const animTargetIds = [...new Set(realTargetIds)].map(id =>
    id === "enemy_hero" ? `__hero_${oIdx}__`
    : id === "friendly_hero" ? `__hero_${pIdx}__`
    : id,
  );
  (state.recastEvents ??= []).push({ card, targetIds: animTargetIds });

  // Résolution COMPLÈTE, identique à un sort joué depuis la main : le sort
  // imbriqué garde ses effets composés et ses dons, qu'il perdait avant.
  resolveSpellCard(state, player, opponent, card, targetMap);
}

// ============================================================
// NEW SPELL SYSTEM — SPELL KEYWORD RESOLUTION
// ============================================================

/** Reconstruit la liste d'effets de sort (SpellKeywordInstance[]) depuis le
 *  modèle unifié, dans l'ordre — l'index i est conservé, donc les slots de
 *  cible `kw_${i}` restent valides. Permet à resolveSpellKeywords de consommer
 *  les capacités sans changer son corps ni le flux de ciblage. */
/** ⚠️ COUPLAGE POSITIONNEL — le slot de cible `kw_${i}` est numéroté par
 *  getSpellTargetSlots d'après la position dans `card.spell_keywords`, mais relu
 *  par resolveSpellKeywords d'après la position dans CETTE liste. Les deux ne
 *  coïncident que parce que l'adaptateur émet les mots-clés de sort en premier
 *  et dans l'ordre, les dons ensuite (écartés ici par le filtre `immediate`), et
 *  les composés en dernier. Réordonner les capacités ferait atterrir chaque
 *  cible sur le mauvais effet, en silence. Verrouillé par spell-slot-index.test.ts. */
function spellResolutionInstances(card: Card): SpellKeywordInstance[] {
  return getCapabilities(card)
    // `!c.composed` : depuis l'ordre d'auteur (composed-position.ts), un effet
    // composé peut être rangé AU MILIEU des mécaniques. Le laisser ici décalait
    // les index `kw_${i}` des mécaniques suivantes — le slot de cible d'un
    // Impact placé après un composé aurait désigné une autre cible.
    .filter((c) => c.trigger === "spell_resolution" && c.effectKind === "immediate" && !c.composed)
    // `boosted` : Chant et les amplificateurs de tempo majorent ici les trois
    // porteurs d'amplitude. Les couples
    // X/Y ne passent pas tous par les mêmes champs — Renforcement utilise
    // (attack, health), Déchainement (amount, health) — d'où les trois.
    .map((c) => ({
      id: c.abilityId as SpellKeywordInstance["id"],
      amount: boosted(c.abilityId, c.params?.x),
      attack: boosted(c.abilityId, c.params?.attack),
      health: boosted(c.abilityId, c.params?.health),
      race: c.race,
      faction: c.faction,
      token_id: c.tokenId ?? null,
      // Déchainement : « ? » sur le coût Y (plafond au lieu d'un coût exact).
      ...(c.params?.randomY === true ? { randomY: true } : {}),
      // « ? » sur X et plancher A : ils n'étaient pas transmis, si bien que
      // Faveur et les Sélections en forme SORT ignoraient leur tirage et leur
      // plancher (Forge X lit aussi `minX`).
      ...(c.params?.randomX === true ? { randomX: true } : {}),
      ...(c.params?.minX != null ? { minX: c.params.minX } : {}),
      // Portée « toutes » (déjà validée par l'adaptateur).
      ...(c.targetScope ? { targetScope: c.targetScope } : {}),
      // Durée de l'emblème posé (Fierté de la faction X) ; absente = permanent.
      ...(c.duration != null ? { duration: c.duration } : {}),
      // Invention : la capacité ajoutée à la machine.
      ...(c.machinePart ?? {}),
    }));
}

/** Résolution COMPLÈTE d'un sort, indépendante de sa provenance : joué depuis
 *  la main, relancé par Relancer X, ou tiré par Déchainement X/Y. Enchaîne
 *  mots-clés → effets composables → dons → effets composés `spell_resolution`,
 *  avec règlement des morts après CHAQUE effet (cf. settleSpellDeaths).
 *
 *  Avant l'extraction, le chemin « sort imbriqué » ne faisait que les deux
 *  premières phases : un sort tiré par Déchainement perdait silencieusement ses
 *  effets composés ET ses dons. Un seul corps pour les deux appelants est la
 *  seule façon d'empêcher cet écart de revenir.
 *
 *  Restent chez l'appelant, car propres au fait de JOUER une carte : coût en
 *  mana, Contresort, `spellHistory`, mise au cimetière, construction du
 *  targetMap. Un sort relancé ne paie rien et n'a pas de carte à défausser.
 *
 *  `withLethalSpell` est ré-entrant : un sort imbriqué porte son propre Touché
 *  mortel sans contaminer le sort englobant. */
function resolveSpellCard(
  ...args: Parameters<typeof resolveSpellCardCorps>
): SpellResolutionContext {
  // Le contexte du sort reste visible le temps de sa résolution : une
  // interruption Blessure en pleine Tempête (cf. interrompreSurBlessure) doit
  // régler ses morts par `settleSpellDeaths`, qui seul pose `${slot}_destroyed`.
  const prev = sortEnCours;
  try {
    return resolveSpellCardCorps(...args);
  } finally { sortEnCours = prev; }
}

function resolveSpellCardCorps(
  state: GameState,
  caster: PlayerState,
  opponent: PlayerState,
  card: Card,
  targetMap: Record<string, string>,
  legacyTargetId?: string,
  // Coût réellement payé, transmis par playCard qui vient de le calculer. Absent
  // sur les sorts relancés / déchaînés : ceux-là n'ont rien coûté, on retombe
  // sur le coût qu'ils auraient depuis la main (Canalisation comprise, car elle
  // se lit sur le plateau et non sur l'instance).
  realManaCost?: number,
  // TEMPO : bonus déjà décidé par `playCard`, qui a lu le compteur AVANT de
  // l'incrémenter — la carte en cours ne peut donc pas se compter elle-même.
  // Absent sur les sorts relancés / déchaînés : ceux-là ne sont pas « joués »,
  // ils ne reçoivent aucun bonus (et n'incrémentent pas le compteur non plus).
  tempoAmount = 0,
): SpellResolutionContext {
  // RETARD X : les effets à Retard ne se résolvent pas maintenant. Ils sont
  // rangés chez le lanceur, un par effet, et le sort se résout sans eux — avec
  // les cibles de sa vue immédiate, la seule que le ciblage ait présentée
  // (cf. getSpellTargetSlots). Tout lancement compte, relances comprises.
  if (hasDelayedParts(card)) {
    const n = caster.delayedSpells?.length ?? 0;
    (caster.delayedSpells ??= []).push(...delayedSpellParts(card, `ds${state.turnNumber}_${card.id}_${n}`));
    card = immediateSpellView(card);
  }
  const ctx: SpellResolutionContext = {
    state, caster, opponent, card, targetMap, results: {},
    realManaCost: realManaCost ?? effectiveManaCost({ card }, caster),
  };
  sortEnCours = ctx;
  // Seuil de colère : évalué UNE fois, à la résolution — le deck du lanceur peut
  // bouger pendant le sort (Incinération, pioche), la condition ne doit pas se
  // ré-évaluer en cours de route.
  const wrath = caster.deck.length <= SEUIL_DECK_THRESHOLD ? cardWrathAmount(card) : 0;
  // Chant : même règle d'INSTANTANÉ que Seuil de colère, et pour une raison plus
  // aiguë encore — un sort peut tuer sa propre chanteuse (Cataclysme frappe les
  // deux camps). Ré-évaluer en cours de route retirerait le bonus au milieu de
  // la résolution, avec des effets boostés avant et pas après.
  //
  // Ré-entrance : un sort imbriqué (Relancer, Déchainement) repasse par
  // resolveSpellCard, pose SON propre bonus et restaure celui-ci en sortant. Un
  // sort relancé sans Chant n'hérite donc de rien.
  const chant = boardHasChanter(caster) ? cardChantAmount(card) : 0;
  // Blessure : chaque LANCEMENT est une source de dégâts à part — second
  // exemplaire, relance (Déchainement, Seconde vie, Apprentissage) compris,
  // puisque tous repassent ici. Ré-entrant comme les contextes ci-dessous.
  state.spellCastSeq = (state.spellCastSeq ?? 0) + 1;
  withDamageOrigin({ key: `s:${state.spellCastSeq}`, heroOwnerId: caster.id }, () =>
  withChant(chant, () =>
  // Tempo (Lune, Soleil) : même instantané, posé pour les mêmes raisons — et
  // ré-entrant de la même façon, si bien qu'un sort imbriqué n'hérite jamais du
  // bonus de celui qui l'a lancé.
  withTempo(tempoAmount, () =>
  withWrathThreshold(wrath, () =>
  withTrampleSpell(cardHasSpellTrample(card) ? caster.id : null, () =>
  withLethalSpell(cardHasLethalTouch(card), () => {
    // ORDRE D'AUTEUR (composed-position.ts) : un effet composé positionné
    // devant l'élément `p` de la liste d'auteur se résout juste avant lui ;
    // sans position, ou positionné après le dernier, il se résout en phase 4
    // comme avant.
    //
    // LA LISTE D'AUTEUR D'UN SORT EST `[…mécaniques, …dons]`, et non les seules
    // mécaniques. C'est ce que dit l'affichage depuis toujours
    // (`grantedKeywordDisplayOrder` range un don après les mécaniques), et le
    // moteur ne comptait que les mécaniques : sur « Nuit de la Chasse féerique »
    // (Invocation ×2 puis Raid à tous les alliés), un sort SANS mécanique
    // donnait le créneau 0 au composé positionné 0 — mais ce créneau valait
    // aussi « en queue », et la queue passe après les dons. Le Raid partait donc
    // avant l'Invocation, et les créatures invoquées n'en recevaient rien.
    // La carte affichait un ordre et en jouait un autre.
    const instances = spellResolutionInstances(card);
    const dons = getCapabilities(card).filter(
      (c) => c.trigger === "spell_resolution" && c.effectKind === "grant");
    const nbCreneaux = instances.length + dons.length;
    const creneauCompose = (cap: import("./types").Capability): number =>
      Math.min(cap.position ?? Number.POSITIVE_INFINITY, nbCreneaux);
    const resoudreComposesDu = (creneau: number) => {
      runComposedCapsForCard(card, "spell_resolution", null, caster, opponent, targetMap, undefined,
        { only: (cap) => creneauCompose(cap) === creneau, skipEmblems: true, apresChaque: () => settleSpellDeaths(ctx),
          avantChaque: interrompreSurBlessure });
      settleSpellDeaths(ctx);
    };

    // Phase 1 — mots-clés de sort (règlent leurs morts effet par effet), les
    // composés intercalés à leur place.
    if (instances.length) {
      resolveSpellKeywords(ctx, instances, resoudreComposesDu);
      settleSpellDeaths(ctx); // filet : la boucle a déjà réglé au fil de l'eau
    }

    // Phase 2 — effets composables (ancien système spell_effects).
    if (card.spell_effects?.effects?.length) {
      interrompreSurBlessure();
      resolveComposableEffects(ctx, card.spell_effects.effects);
      settleSpellDeaths(ctx);
    }

    // Phase 3 — dons conférés par le sort (effectKind "grant"), lus depuis le
    // modèle unifié. L'adaptateur a déjà appliqué l'exclusion polymorphe
    // (isCreatureKwShadowedBySpell) et le grantScope.
    //
    // Les composés s'y intercalent comme en phase 1 : un don occupe un créneau
    // d'ordre au même titre qu'une mécanique. `dons` vient de `getCapabilities`,
    // déjà trié dans l'ordre d'auteur — le même que celui de l'affichage.
    dons.forEach((cap, j) => {
      resoudreComposesDu(instances.length + j);
      interrompreSurBlessure();
      applyGrantCapability(cap, caster, targetMap);
    });

    // Phase 4 — effets composés à la résolution du sort (modèle hybride) : ceux
    // qui restent, c'est-à-dire sans position ou placés après le DERNIER élément
    // de la liste d'auteur, dons compris. C'est aussi l'appel qui pose les
    // emblèmes, une seule fois — d'où `skipEmblems` sur tous les intercalés.
    runComposedCapsForCard(card, "spell_resolution", null, caster, opponent, targetMap, undefined,
      { only: (cap) => creneauCompose(cap) === nbCreneaux, apresChaque: () => settleSpellDeaths(ctx),
        avantChaque: interrompreSurBlessure });
    settleSpellDeaths(ctx);

    // Repli legacy (cartes sans mots-clés ni effets composables).
    if (card.spell_effect && !card.spell_keywords?.length && !card.spell_effects?.effects?.length) {
      resolveSpellEffect(state, card.spell_effect, caster, opponent, legacyTargetId ?? targetMap["target_0"]);
      settleSpellDeaths(ctx);
    }

    recalculateAuras(caster, opponent);
  }))))));
  return ctx;
}

// Appel Suprême (créature on-play + sort) : déplace du deck vers la main la
// créature de la race donnée au coût en mana le plus élevé ; en cas d'égalité,
// tirage via la RNG seedée (déterministe sur les deux clients). No-op si aucune
// créature de cette race, main pleine, deck vide ou race absente. Les sorts de
// la race sont ignorés (créatures uniquement).
/** Appel Suprême : met en main la carte (créature OU sort) au coût le plus
 *  élevé parmi `cands` — au hasard si égalité (RNG semée, donc identique sur
 *  les deux clients). `cands` est un sous-ensemble du deck : le mot-clé curé
 *  passe tout le deck (plus de race depuis le 2026-09-13), la forme composée un
 *  deck filtré (pool + plafond). Rien si la main est pleine. */
function appelSupreme(player: PlayerState, cands: CardInstance[] = player.deck): void {
  if (player.hand.length >= MAX_HAND_SIZE || cands.length === 0) return;
  const maxCost = Math.max(...cands.map(c => c.card.mana_cost));
  const tied = cands.filter(c => c.card.mana_cost === maxCost);
  const chosen = tied[Math.floor(rng() * tied.length)];
  player.deck = player.deck.filter(c => c !== chosen);
  player.hand.push(chosen);
}

/** FORGE X — POINT DE RÉSOLUTION UNIQUE des quatre chemins (entrée en jeu,
 *  déclencheur curé, sort, composé). Un OBJET de la collection est mélangé dans
 *  le deck du contrôleur, SANS révélation (arbitrage auteur, 2026-09-27) :
 *    - alignement : neutre, ou celui de la carte source (lu comme Trésor, sur
 *      `card_alignment` puis l'alliance) ; une source neutre ne forge que du neutre ;
 *    - coût : X au plus (vide ou ≤ 0 ⇒ tout coût), A au moins si la borne
 *      basse est posée (`minX` > 1) ;
 *    - filtre de pool optionnel (forme composée) ;
 *    - chances ÉGALES entre objets éligibles, position au hasard dans le deck,
 *      via `rng()` semé — le même tirage chez les deux joueurs.
 *  Aucun objet éligible : rien ne se passe. */
function resolveForge(
  owner: PlayerState,
  x: number | undefined,
  minX: number | undefined,
  sourceCard: Card | null | undefined,
  filter?: ComposedPoolFilter,
): void {
  const pool = currentCardPools.allianceCardPool ?? [];
  const aligne = sourceCard ? alignementDeLaCarte(sourceCard) : null;
  const plafond = x != null && x > 0 ? x : Number.POSITIVE_INFINITY;
  const plancher = minX != null && minX > 1 ? minX : 0;
  const filtre = { ...(filter ?? {}), cardType: "item" as const };
  const vivier = pool.filter(c => {
    if (!matchesPoolFilter(c, filtre)) return false;
    if (c.mana_cost > plafond || c.mana_cost < plancher) return false;
    const a = alignementDeLaCarte(c);
    return a === "neutre" || (aligne != null && a === aligne);
  });
  if (vivier.length === 0) return;
  const choisi = vivier[Math.floor(rng() * vivier.length)];
  owner.deck.splice(Math.floor(rng() * (owner.deck.length + 1)), 0, createCardInstance(choisi));
  // Indice d'animation : sans lui, seul le compteur de la pioche bougeait et
  // rien ne montrait QUEL objet venait d'être forgé. Même canal que les
  // Compagnons (la carte file vers la pile), dans son propre habillage. Posé
  // APRÈS les tirages : il ne consomme aucun hasard.
  compagnonsSink.push({ ownerId: owner.id, cards: [choisi], variant: "forge" });
}

/** FAVEUR X — POINT DE RÉSOLUTION UNIQUE des quatre chemins (entrée en jeu,
 *  déclencheur curé, sort, composé). Une seule fonction parce que Faveur n'a
 *  aucune variante par chemin : pas de modale à ouvrir, donc pas de « repli
 *  aléatoire quand la fenêtre ne peut pas s'ouvrir » à écrire quatre fois —
 *  c'est précisément le genre de duplication qui a fait diverger les résolveurs
 *  de Sélection.
 *
 *  `sourceCard` porte l'alignement ; absente, `getFaveurCard` retombe sur les
 *  alliances du deck (même repli que les Sélections). */
function resolveFaveur(
  owner: PlayerState,
  x: number,
  randomX: boolean,
  sourceCard: Card | null | undefined,
  filter?: ComposedPoolFilter,
  seedSalt?: string,
  minX = 1,
): void {
  if (owner.hand.length >= MAX_HAND_SIZE) return;
  const faveurState = {
    allianceCardPool: currentCardPools.allianceCardPool,
    allSpellsPool: currentCardPools.allSpellsPool,
    players: [owner],
    currentPlayerIndex: 0,
    // `turnNumber` EST load-bearing, exactement comme pour la Sélection
    // composée : absent, `state.turnNumber * 1000` vaut NaN, `NaN & 0xfffffff`
    // vaut 0, et le pseudo-RNG rend 0 à chaque appel — la même carte offerte
    // éternellement, sans la moindre erreur pour le signaler.
    turnNumber: currentTurnNumber,
  } as unknown as GameState;
  const picked = getFaveurCard(faveurState, x, sourceCard ?? null, filter, randomX, seedSalt, minX);
  if (!picked) return;
  owner.hand.push(createCardInstance(picked));
  faveurSink.push({ card: picked, ownerId: owner.id });
}

/** Affaiblissement -X/-Y : baisse PERMANENTE d'ATK/PV d'une créature (miroir de
 *  Renforcement, même math que l'effet composé "debuff"). La baisse est CUITE
 *  dans `card` — sinon recalculateAuras/persistentStats, qui recomposent ATK/PV
 *  depuis `card` + bonus trackés, l'effacent. ATK plancher à 0 ; PV SANS plancher
 *  → PV ≤ 0 tue (via cleanDeadCreatures/settleDeaths du site appelant). */
function applyAffaiblissement(target: CardInstance, x: number, y: number): void {
  target.card = {
    ...target.card,
    attack: Math.max(0, (target.card.attack ?? 0) - x),
    health: y > 0 ? (target.card.health ?? 1) - y : (target.card.health ?? 1),
  };
  target.currentAttack = Math.max(0, target.currentAttack - x);
  if (y > 0) { target.currentHealth -= y; target.maxHealth = target.maxHealth - y; }
  target.lastBuffMode = composedStrikeMode; // couleur de l'effet → teinte du popup
}

/** FRONTIÈRE D'EFFET — règle les morts en attente AU MILIEU de la résolution
 *  d'une carte : balaie les deux camps, marque dans `ctx.results` les slots de
 *  cible dont l'occupant vient de mourir, joue les râles d'agonie, recalcule
 *  les auras. Retourne le nombre de morts réglées ; à 0 il ne fait rien du
 *  tout, ce qui le rend appelable inconditionnellement.
 *
 *  ⚠️ C'est ICI — et non plus dans un bloc post-boucle — que se fait le
 *  marquage `${slot}_destroyed`. Ce marquage lit la VALEUR DE RETOUR de
 *  `cleanDeadCreatures`, pas l'absence du plateau : un balayage intermédiaire
 *  viderait la liste du balayage suivant, et le drapeau ne serait plus jamais
 *  posé — toutes les conditions « si la cible est détruite » casseraient en
 *  silence. Déplacer le balayage sans déplacer le marquage est le piège
 *  principal de ce chemin.
 *
 *  Ordre `caster` puis `opponent` : `processDeathTriggers` consomme du `rng()`
 *  (Cycle éternel, Sacrifice démoniaque…), l'inverser décalerait le flux
 *  aléatoire et ferait diverger les deux clients d'une partie en ligne. */
function settleSpellDeaths(ctx: SpellResolutionContext): number {
  const pDead = cleanDeadCreatures(ctx.caster);
  const oDead = cleanDeadCreatures(ctx.opponent);
  if (pDead.length === 0 && oDead.length === 0) return 0;
  const deadIds = new Set([...pDead, ...oDead].map(c => c.instanceId));
  for (const [slot, instanceId] of Object.entries(ctx.targetMap)) {
    if (deadIds.has(instanceId)) {
      ctx.results[`${slot}_destroyed`] = true;
      ctx.results["target_destroyed"] = true;
    }
  }
  processDeathTriggers(pDead, ctx.caster, ctx.opponent);
  processDeathTriggers(oDead, ctx.opponent, ctx.caster);
  recalculateAuras(ctx.caster, ctx.opponent);
  return pDead.length + oDead.length;
}

function resolveSpellKeywords(
  ctx: SpellResolutionContext,
  keywords: SpellKeywordInstance[],
  // ORDRE D'AUTEUR : appelé juste avant la mécanique `i`, pour y intercaler les
  // effets composés positionnés devant elle (cf. resolveSpellCard).
  beforeKeyword?: (i: number) => void,
): void {
  // Précision, forme SORT : modificateur GLOBAL du sort, pas un don. Sa seule
  // présence dans la liste fait que TOUS les dégâts que ce sort inflige aux
  // créatures (Impact, Siphon, Déferlement, Cataclysme, Tempête) ignorent la
  // réduction — Résistance, Armure et Bouclier — via ignoreDR=true, exactement
  // comme la Précision d'une créature perce les défenses de sa cible. Le sort
  // « a » Précision ; il ne la confère à personne. Le picker ne demande donc
  // aucune cible pour ce mot-clé (needsTarget:false dans le registre).
  const spellPierces = keywords.some(k => k.id === "precision");
  for (let i = 0; i < keywords.length; i++) {
    beforeKeyword?.(i);
    const kw = keywords[i];
    const def = SPELL_KEYWORDS[kw.id];
    if (!def) continue;
    // BLESSURE ENTRE DEUX EFFETS (2026-12-06, « Embuscade parfaite » : Impact 3
    // puis Tempête 3 sur une porteuse à 4 PV). Une créature blessée par un effet
    // PRÉCÉDENT du sort, et encore en vie, répond avant que celui-ci ne
    // commence — sinon « sans mourir » n'était jugé qu'après la 1re goutte de
    // la Tempête, qui l'avait déjà tuée. Posé AVANT chaque effet et non après :
    // la blessure du DERNIER effet reste réglée par le balayage de fin d'action,
    // le seul qui sache poser un « au choix » à la propriétaire. No-op sans
    // blessure en attente (aucun `rng()` consommé).
    interrompreSurBlessure();
    noteAbilitySfx(kw.id, "spell_resolution");
    noterDeclenchement(kw.id, cleSourceCourante());
    // Resolve target: use keyword's implicit slot or first target slot
    const slot = def.needsTarget ? `kw_${i}` : undefined;
    // PORTÉE « TOUTES » : la mécanique se rejoue telle quelle sur chaque
    // créature du camp visé, comme si chacune avait été ciblée — un seul corps
    // par mécanique, donc aucun écart possible entre la forme ciblée et la
    // forme « toutes ». Liste figée AVANT le premier effet (cf.
    // creaturesDePortee) ; une créature morte en cours de route est sautée par
    // le `find` de chaque mécanique.
    const scope = porteeValide(kw.targetScope, spellScopes(kw.id));
    // Exécution / Silence y ajoutent les objets du camp, Guérison le héros
    // allié (cf. ciblesDePortee).
    const targetIds: (string | undefined)[] = scope
      ? ciblesDePortee(kw.id, scope, ctx.caster, ctx.opponent)
      : [slot ? (ctx.targetMap[slot] ?? ctx.targetMap["target_0"]) : undefined];

    for (const targetId of targetIds) {
    switch (kw.id) {
      case "remontee": {
        // Renvoie l'unité ciblée dans la main de son propriétaire d'origine.
        // Sort → respecte Transcendance.
        // Portée « toutes » : désignation NON ciblée (Ombre, Invisible ne
        // protègent pas d'un effet de zone), comme un composé « toutes ».
        if (scope) { resolveRemontee(targetId, null, ctx.caster, ctx.opponent, true, false); break; }
        // Remontée X : les X créneaux de l'action (`kw_i`, `kw_i:1`…), complétés
        // au hasard — une action relancée sans cible tire ses X unités.
        resolveRemonteeMultiple(
          slot ? creneauxRemontee(slot, kw.amount ?? 1).map((c, k) => ctx.targetMap[c] ?? (k === 0 ? ctx.targetMap["target_0"] : undefined)) : [],
          kw.amount ?? 1, null, ctx.caster, ctx.opponent, true,
        );
        break;
      }
      case "impact": {
        const amount = kw.amount ?? 0;
        if (targetId === "enemy_hero") {
          dealDamageToHero(ctx.opponent.hero, amount);
        } else if (targetId === "friendly_hero") {
          dealDamageToHero(ctx.caster.hero, amount, null, ctx.caster);
        } else if (targetId) {
          const target = findCreatureOnBoard(ctx.caster, targetId) ?? findCreatureOnBoard(ctx.opponent, targetId);
          if (target) dealDamageToCreature(target, amount, spellPierces, true, ctx.caster.hero);
        }
        break;
      }
      case "canon": {
        // UNE unité ennemie au hasard prend tout (jamais le héros, rien sans
        // cible). Ombre et Invisible touchables : le hasard ne cible pas.
        // Transcendance, elle, immunise contre les sorts : exclue du tirage
        // plutôt que de gâcher le tir. Précision perce comme pour Tempête.
        const pool = ctx.opponent.board.filter(u => u.currentHealth > 0 && !hasKw(u, "transcendance"));
        if (pool.length === 0) break;
        const target = pool[Math.floor(rng() * pool.length)];
        dealDamageToCreature(target, kw.amount ?? 0, spellPierces, true, ctx.caster.hero);
        break;
      }
      case "deferlement": {
        const amount = kw.amount ?? 0;
        [...ctx.opponent.board].forEach(c => dealDamageToCreature(c, amount, spellPierces, true, ctx.caster.hero));
        break;
      }
      case "cataclysme": {
        // X dégâts à TOUTES les créatures des deux camps (vs Déferlement =
        // ennemis seuls). fromSpell non passé → vrai sort (respecte Transcendance).
        const amount = kw.amount ?? 0;
        [...ctx.opponent.board, ...ctx.caster.board].forEach(c => dealDamageToCreature(c, amount, spellPierces, true, ctx.caster.hero));
        break;
      }
      case "siphon": {
        const amount = kw.amount ?? 0;
        if (targetId && targetId !== "enemy_hero" && targetId !== "friendly_hero") {
          const target = findCreatureOnBoard(ctx.caster, targetId) ?? findCreatureOnBoard(ctx.opponent, targetId);
          if (target) dealDamageToCreature(target, amount, spellPierces, true, ctx.caster.hero);
        } else if (targetId === "enemy_hero") {
          dealDamageToHero(ctx.opponent.hero, amount);
        }
        soignerHeros(ctx.caster.hero, amount);
        break;
      }
      case "entrave": {
        // Entrave X : X tours de paralysie (absent ⇒ 1, les cartes d'avant X).
        if (targetId) {
          const target = findCreatureOnBoard(ctx.opponent, targetId);
          if (target) paralyser(target, kw.amount ?? 1);
        }
        break;
      }
      case "benediction": {
        // Même effet que la capacité de créature : PV remis au maximum, poison
        // retiré, sur une créature ALLIÉE ciblée.
        if (targetId) {
          const target = findCreatureOnBoard(ctx.caster, targetId);
          if (target) { target.currentHealth = target.maxHealth; target.isPoisoned = false; delete target.isPlagued; }
        }
        break;
      }
      case "peste": {
        // PESTE en action : rend pestiférée l'unité désignée, alliée ou
        // ennemie. Déjà malade ⇒ rien (un état, pas un compteur).
        if (targetId) {
          const target = findCreatureOnBoard(ctx.caster, targetId) ?? findCreatureOnBoard(ctx.opponent, targetId);
          if (target && target.currentHealth > 0) target.isPlagued = true;
        }
        break;
      }
      case "poison": {
        // Spell-side Poison: tags the targeted enemy creature as
        // poisoned. The end-of-turn tick (see startTurn) deals the
        // recurring 1 HP damage, just like the creature-side keyword.
        if (targetId) {
          const target = findCreatureOnBoard(ctx.opponent, targetId);
          if (target) target.isPoisoned = true;
        }
        break;
      }
      case "malediction": {
        // MALÉDICTION X en action : maudit la cible CHOISIE si elle coûte X ou
        // moins (X vide ⇒ tout coût). Sans cible explicite (action relancée),
        // tirage parmi les créatures éligibles. C'est le LANCEUR qui porte la
        // malédiction : l'exil tombe au début de son prochain tour (startTurn),
        // comme pour la forme créature.
        const eligibles = ctx.opponent.board.filter(c => respecteCoutMax(c.card, kw.amount));
        const maudite = targetId
          ? eligibles.find(c => c.instanceId === targetId)
          : eligibles[Math.floor(rng() * eligibles.length)];
        if (!maudite) break;
        const deja = ctx.caster.maledictions ?? [];
        if (!deja.includes(maudite.instanceId)) ctx.caster.maledictions = [...deja, maudite.instanceId];
        break;
      }
      case "corruption": {
        // Le SORT convertit lui-même la cible CHOISIE. Contrôle TEMPORAIRE :
        // `originalOwnerId` la fait repartir chez son propriétaire au début de
        // son tour (cf. startTurn) — seule différence avec Domination, qui ne
        // pose que `trueOwnerId` et garde l'unité définitivement.
        // Sans cible explicite (sort relancé), tirage — comme le chemin créature.
        if (!placeLibreUnite(ctx.caster) || ctx.opponent.board.length === 0) break;
        // Corruption X : coût ≤ X (X vide ⇒ tout coût).
        const convertibles = ctx.opponent.board.filter(c => respecteCoutMax(c.card, kw.amount));
        if (convertibles.length === 0) break;
        const corrupted = targetId
          ? convertibles.find(c => c.instanceId === targetId)
          : convertibles[Math.floor(rng() * convertibles.length)];
        if (!corrupted) break;
        ctx.opponent.board = ctx.opponent.board.filter(c => c !== corrupted);
        corrupted.originalOwnerId = ctx.opponent.id;
        corrupted.trueOwnerId = proprietaireApresVol(corrupted, ctx.caster, ctx.opponent);
        resetTurnStateForNewController(corrupted); // Traque + compteurs de tour
        poserTraqueDeCorruption(corrupted);
        ctx.caster.board.push(corrupted);
        break;
      }
      case "domination": {
        // Le SORT prend lui-même le contrôle, sur la cible CHOISIE (la version
        // créature tire au hasard à son invocation, faute d'interlocuteur).
        // Sans cible explicite — sort relancé, cibles tirées au sort — on
        // retombe sur un tirage, comme le reste du chemin « Relancer ».
        if (!placeLibreUnite(ctx.caster) || ctx.opponent.board.length === 0) break;
        // Domination X : coût ≤ X (X vide ⇒ tout coût).
        const prenables = ctx.opponent.board.filter(c => respecteCoutMax(c.card, kw.amount));
        if (prenables.length === 0) break;
        const prise = targetId
          ? prenables.find(c => c.instanceId === targetId)
          : prenables[Math.floor(rng() * prenables.length)];
        const domIdx = prise ? ctx.opponent.board.indexOf(prise) : -1;
        if (domIdx < 0) break;
        const dominated = ctx.opponent.board.splice(domIdx, 1)[0];
        dominated.hasSummoningSickness = true;
        // Contrôle permanent, mais on mémorise le propriétaire d'origine pour
        // que Remontée la renvoie dans la BONNE main (cf. version créature).
        dominated.trueOwnerId = proprietaireApresVol(dominated, ctx.caster, ctx.opponent);
        ctx.caster.board.push(dominated);
        break;
      }
      case "pietinement": {
        // Marqueur, comme Touché mortel : aucun effet ni cible propres. Sa
        // présence a été captée en amont (withTrampleSpell) ; le report du
        // surplus se fait dans dealDamageToCreature.
        break;
      }
      case "touche_mortel": {
        // Marqueur, comme Précision : aucun effet ni cible propres. Sa présence
        // a déjà été captée en amont (lethalSpellActive), ce qui rend MORTELS
        // tous les dégâts que ce sort inflige aux créatures. Le sort « a »
        // Touché mortel, il ne le confère pas — pour le donner à une unité,
        // passer par l'effet composé « Conférer une capacité ».
        break;
      }
      case "contresort": {
        // Forme sort : arme X contres chez le lanceur. Cumulatif — Contresort 2
        // puis Contresort 1 annulent les trois prochains sorts adverses.
        ctx.caster.contresort = (ctx.caster.contresort ?? 0) + Math.max(1, kw.amount ?? 1);
        break;
      }
      case "exclusion": {
        // Même principe contre les invocations d'unités adverses.
        ctx.caster.exclusion = (ctx.caster.exclusion ?? 0) + Math.max(1, kw.amount ?? 1);
        break;
      }
      case "fierte_de_la_faction": {
        // Forme action : pose chez le lanceur un emblème de Fierté de la faction X,
        // à la faction de l'ACTION — lu à chaque pose d'unité (cf. playCard). Une
        // action sans faction ne désigne personne : rien n'est posé. Durée de
        // l'instance, absente = permanent ; plusieurs poses s'additionnent.
        const faction = ctx.card.faction;
        if (!faction) break;
        placeEmblem(ctx.caster, {
          abilityId: "fierte_de_la_faction",
          params: { amount: Math.max(1, kw.amount ?? KEYWORD_DEFAULT_X.fierte_de_la_faction) },
          stacks: 1,
          ...(kw.duration != null && kw.duration > 0 ? { duration: kw.duration } : {}),
          sourceFaction: faction,
          sourceCardId: ctx.card.id,
          sourceName: ctx.card.name,
        });
        break;
      }
      case "precision": {
        // Spell-side Précision : simple MARQUEUR, sans effet ni cible propres.
        // Sa présence a déjà été captée en amont dans `spellPierces` (voir en
        // tête de fonction), qui fait que TOUS les dégâts infligés aux
        // créatures par ce sort ignorent Résistance, Armure et Bouclier — le
        // sort « a » Précision, il ne la confère pas. Conférer Précision à une
        // unité via un sort reste possible par l'effet composé « Conférer une
        // capacité » (precision fait partie des ids grantable).
        break;
      }
      case "execution": {
        // Exécution X : créature ou objet de coût ≤ X (X vide ⇒ tout coût).
        if (targetId && idSousPlafond(targetId, kw.amount, ctx.caster, ctx.opponent)) {
          const target = findCreatureOnBoard(ctx.caster, targetId) ?? findCreatureOnBoard(ctx.opponent, targetId);
          if (target) target.currentHealth = 0;
          // OBJET ciblé : il quitte la table pour le cimetière de son
          // propriétaire. Pas un « mort » — un objet n'est pas une unité, aucun
          // râle ne part ; son porteur perd simplement ce qu'il lui apportait.
          else detruireObjet(ctx.caster, ctx.opponent, targetId);
        }
        break;
      }
      case "silence": {
        if (targetId) {
          const target = findCreatureOnBoard(ctx.caster, targetId) ?? findCreatureOnBoard(ctx.opponent, targetId);
          if (target) appliquerSilence(target);
          else silencierObjet(ctx.caster, ctx.opponent, targetId);
        }
        break;
      }
      case "renforcement": {
        if (targetId) {
          const target = findCreatureOnBoard(ctx.caster, targetId) ?? findCreatureOnBoard(ctx.opponent, targetId);
          if (target) {
            const atkBuff = kw.attack ?? 0;
            const hpBuff = kw.health ?? 0;
            target.card = { ...target.card, attack: (target.card.attack ?? 0) + atkBuff, health: (target.card.health ?? 0) + hpBuff };
            target.currentAttack += atkBuff;
            target.currentHealth += hpBuff;
            target.maxHealth += hpBuff;
          }
        }
        break;
      }
      // Discipline (sort) : Renforcement de la cible SOUS CONDITION. La parité
      // se lit sur le coût que l'action affichait en main, celui qui vient
      // d'être payé (ctx.realManaCost), et sur le plateau
      // du LANCEUR — jamais celui de l'adversaire.
      //
      // Ordre load-bearing : la condition est évaluée AVANT d'appliquer quoi que
      // ce soit. La cible est forcément une alliée (targetType
      // "friendly_creature"), elle est donc déjà comptée dans le plateau testé ;
      // l'évaluer après le buff ne changerait rien au coût, mais la lecture
      // resterait ambiguë.
      case "discipline": {
        if (!targetId) break;
        if (!boardIsDisciplined(ctx.caster, ctx.realManaCost)) break;
        const target = findCreatureOnBoard(ctx.caster, targetId);
        if (!target) break;
        avecDiscipline(ctx.caster, () => applyRenforcementSelf(target, kw.attack ?? 0, kw.health ?? 0));
        break;
      }
      // Usurpation (sort) : Renforcement de l'alliée ciblée, multiplié par les
      // cartes adverses déjà jouées par le lanceur. Le sort lui-même n'est
      // compté qu'après sa résolution (playCard) : il ne se compte donc pas.
      case "usurpation": {
        if (!targetId) break;
        const n = usurpationCount(ctx.caster);
        if (n === 0) break;
        const target = findCreatureOnBoard(ctx.caster, targetId);
        if (!target) break;
        applyRenforcementSelf(target, (kw.attack ?? 0) * n, (kw.health ?? 0) * n);
        break;
      }
      // Savant (sort) : le bonus de la forme unité, donné UNE fois à l'alliée
      // ciblée — +1/+1 par action dans le cimetière du lanceur, cuit dans la
      // carte. L'action en cours n'y est pas encore (playCard ne l'y pousse
      // qu'après sa résolution) : elle ne se compte donc pas.
      case "savant": {
        if (!targetId) break;
        const n = ctx.caster.graveyard.filter(c => c.card.card_type === "spell").length;
        if (n === 0) break;
        const target = findCreatureOnBoard(ctx.caster, targetId);
        if (!target) break;
        applyRenforcementSelf(target, n, n);
        break;
      }
      case "affaiblissement": {
        // Miroir debuff de Renforcement : -X ATK / -Y PV à la créature ennemie
        // ciblée. Peut la tuer (PV ≤ 0) → morts balayées après (cleanDeadCreatures).
        if (targetId) {
          const target = findCreatureOnBoard(ctx.caster, targetId) ?? findCreatureOnBoard(ctx.opponent, targetId);
          if (target) applyAffaiblissement(target, kw.attack ?? 0, kw.health ?? 0);
        }
        break;
      }
      case "entrainement": {
        // +X/+X aux créatures en main du lanceur de la même alliance que le sort.
        applyEntrainement(ctx.caster, ctx.card.alliance, kw.amount ?? 0);
        break;
      }
      case "fortifier": {
        // Sans cible : +X/+Y permanent à la 1re créature du deck du LANCEUR.
        // attack/health transportés par spellResolutionInstances (majorés par
        // Chant, comme Renforcement).
        applyFortifier(ctx.caster, kw.attack ?? 0, kw.health ?? 0);
        break;
      }
      case "preincanter": {
        // Sans cible : le 1er sort du deck du lanceur coûte X de moins (min 1).
        applyPreincanter(ctx.caster, kw.amount ?? 0);
        break;
      }
      case "guerison": {
        // Camp ALLIÉ seulement (2026-10-27) : unité alliée ou héros allié.
        applyGuerisonTo(targetId, kw.amount ?? 0, ctx.caster);
        break;
      }
      case "invocation": {
        // Invocation X : créature aléatoire de la collection au coût exact X.
        // Migration legacy : les sorts sauvés en « Invocation X/Y » (token)
        // n'ont pas de `amount` — leur ancienne ATK devient le coût X.
        // Ni amount ni ancienne ATK ⇒ n'importe quel coût.
        const x = kw.amount ?? kw.attack ?? 0;
        resolveInvocationSummon(ctx.caster, ctx.card, x, ctx.state.allianceCardPool, ctx.state.formatCode ?? null);
        break;
      }
      case "invocations_multiples": {
        // Une Invocation par coût listé (les coûts vivent sur l'instance de sort).
        resolveMultipleInvocations(ctx.caster, ctx.card, ctx.state.allianceCardPool, ctx.state.formatCode ?? null, chantBonus + tempoBonus);
        break;
      }
      case "compagnons": {
        // Mélange les cartes liées dans le deck du LANCEUR, puis remélange le
        // deck. Les ids vivent sur la capacité (lus via getCapabilities), pas
        // sur l'instance de résolution — comme les coûts d'Invocations multiples.
        resolveCompagnons(ctx.caster, ctx.card, ctx.state.allianceCardPool, ctx.state.allSpellsPool);
        break;
      }
      case "tuteur": {
        // Les cartes liées arrivent dans la main du LANCEUR (même lecture des
        // ids que Compagnons : sur la capacité, via getCapabilities).
        resolveTuteurLie(ctx.caster, ctx.card, ctx.state.allianceCardPool, ctx.state.allSpellsPool);
        break;
      }
      case "dechainement": {
        // Déchainement X/Y : lance X sorts aléatoires (amount) de coût
        // exactement Y (health) de la collection, cibles au hasard.
        const x = kw.amount ?? 1;
        const y = kw.health ?? 0; // Y absent ⇒ n'importe quel coût
        resolveDechainement(ctx.state, ctx.caster, ctx.opponent, ctx.card, x, y, kw.randomY === true);
        break;
      }
      case "convocation_simple": {
        // Sort variante de Convocation X mais sans X : crée le token
        // configuré (`card.convocation_token_id`) avec ses stats par défaut.
        if (!placeLibreUnite(ctx.caster)) break;
        const tmpl = findTokenTemplate(ctx.card.convocation_token_id);
        if (!tmpl) {
          console.warn(
            `[engine] Spell convocation_simple: token introuvable pour le sort "${ctx.card.name}" — convocation_token_id =`,
            ctx.card.convocation_token_id,
          );
          break;
        }
        let tokenCard: Card = {
          id: -1, name: `Token ${tmpl.race}`.trim(),
          mana_cost: 0, card_type: "creature",
          attack: tmpl.attack, health: tmpl.health,
          effect_text: "",
          keywords: [], spell_keywords: null, spell_effects: null, image_url: null,
          race: tmpl.race,
          alliance: allianceDeJeton(tmpl.race, ctx.card.alliance),
        };
        tokenCard = applyTokenTemplate(tokenCard, tmpl);
        const token = createCardInstance(tokenCard);
        token.hasSummoningSickness = !hasKw(token, "charge");
        ctx.caster.board.push(token);
        break;
      }
      case "invocation_multiple": {
        const tokenDefs = ctx.card.convocation_tokens ?? [];
        if (tokenDefs.length === 0) {
          console.warn(
            `[engine] Spell invocation_multiple: aucun token configuré pour le sort "${ctx.card.name}" — vérifiez l'onglet Édition.`,
          );
        }
        for (const tokenDef of tokenDefs) {
          if (!placeLibreUnite(ctx.caster)) break;
          const tmpl = findTokenTemplate(tokenDef.token_id);
          if (!tmpl) {
            console.warn(
              `[engine] Spell invocation_multiple: token introuvable pour token_id=${tokenDef.token_id} sur le sort "${ctx.card.name}".`,
            );
            continue;
          }
          const atk = tokenDef.attack ?? tmpl.attack;
          const hp = tokenDef.health ?? tmpl.health;
          let tokenCard: Card = {
            id: -1, name: `Token ${tmpl.race}`.trim(),
            mana_cost: 0, card_type: "creature",
            attack: atk, health: hp,
            effect_text: "",
            keywords: [], spell_keywords: null, spell_effects: null, image_url: null,
            race: tmpl.race,
            alliance: allianceDeJeton(tmpl.race, ctx.card.alliance),
          };
          tokenCard = applyTokenTemplate(tokenCard, tmpl);
          const token = createCardInstance(tokenCard);
          token.hasSummoningSickness = !hasKw(token, "charge");
          ctx.caster.board.push(token);
        }
        break;
      }
      case "inspiration": {
        const amount = kw.amount ?? 1;
        for (let j = 0; j < amount; j++) drawCard(ctx.caster);
        break;
      }
      case "espionnage": {
        espionner(ctx.opponent);
        break;
      }
      case "epargne": {
        addEpargne(ctx.caster, kw.amount ?? 1);
        break;
      }
      case "foi": {
        addFoi(ctx.caster, kw.amount ?? 1);
        break;
      }
      case "conquete": {
        addConquete(ctx.caster, kw.amount ?? 1);
        break;
      }
      case "exploration": {
        addExploration(ctx.caster, kw.amount ?? 1);
        break;
      }
      case "invention": {
        addInvention(ctx.caster, {
          attack: kw.attack ?? 0, health: kw.health ?? 0,
          grantAbilityId: kw.grantAbilityId, grantX: kw.grantX, grantY: kw.grantY, grantMode: kw.grantMode,
        });
        break;
      }
      case "incineration": {
        resolveIncineration(incinerationVictim(targetId, ctx.caster, ctx.opponent), kw.amount ?? 1);
        break;
      }
      case "enterrement": {
        resolveEnterrement(incinerationVictim(targetId, ctx.caster, ctx.opponent), kw.amount ?? 1);
        break;
      }
      case "creuser": {
        // Le choix voyage dans targetMap sous un slot dédié, comme `selection_0`
        // — le contexte de sort n'a pas à grossir d'un champ par mécanique.
        const raw = ctx.targetMap["creuser_0"];
        const idx = raw != null ? parseInt(raw, 10) : 0;
        resolveCreuser(ctx.caster, kw.amount ?? 1, Number.isNaN(idx) ? 0 : idx);
        break;
      }
      case "divination": {
        // Slot absent ⇒ désignation AU HASARD (sort relancé ou déchaîné,
        // personne n'est là pour choisir) — même repli que Présage.
        const rawD = ctx.targetMap["divination_0"];
        const idxD = rawD != null ? parseInt(rawD, 10) : NaN;
        resolveDivination(ctx.caster, Number.isNaN(idxD) ? undefined : idxD);
        break;
      }
      case "presage": {
        // Slot absent ⇒ `undefined`, donc désignation AU HASARD. C'est le
        // comportement voulu pour un sort RELANCÉ ou DÉCHAÎNÉ : personne n'est
        // là pour désigner. Présage n'a donc pas besoin du pré-tirage que
        // Sélection a dû se faire ajouter pour ne pas disparaître en silence —
        // son repli est déjà le bon.
        const rawP = ctx.targetMap["presage_0"];
        const idxP = rawP != null ? parseInt(rawP, 10) : NaN;
        resolvePresage(ctx.caster, Number.isNaN(idxP) ? undefined : idxP);
        break;
      }
      case "retour_differe": {
        // Sort → respecte Transcendance, comme Remontée.
        resolveRetourDiffere(targetId, null, ctx.caster, ctx.opponent, true, !scope, kw.amount);
        break;
      }
      case "pillage": {
        // L'adversaire défausse X cartes aléatoires de sa main.
        const total = kw.amount ?? 1;
        for (let drop = 0; drop < total && ctx.opponent.hand.length > 0; drop++) {
          discardFromHand(ctx.opponent, Math.floor(rng() * ctx.opponent.hand.length), [ctx.caster, ctx.opponent]);
        }
        break;
      }
      case "afflux": {
        ctx.caster.mana += kw.amount ?? 1;
        break;
      }
      case "tempete": {
        // Same logic as the creature on-play side: pick a random alive
        // enemy creature for each damage drop, no hero, re-evaluate per
        // drop so dead targets fall out of the rotation immediately.
        const total = kw.amount ?? 1;
        for (let drop = 0; drop < total; drop++) {
          const alive = ctx.opponent.board.filter((u) => u.currentHealth > 0);
          if (alive.length === 0) break;
          const target = alive[Math.floor(rng() * alive.length)];
          dealDamageToCreature(target, 1, spellPierces, true, ctx.caster.hero);
          sequentialHitsSink.push({ targetInstanceId: target.instanceId, type: "damage", ...montantDuPoint() });
          interrompreSurBlessure();
        }
        break;
      }
      case "rappel": {
        if (targetId) {
          const gravIdx = ctx.caster.graveyard.findIndex(c => c.instanceId === targetId);
          if (gravIdx !== -1) {
            const target = ctx.caster.graveyard[gravIdx];
            // Toute carte, sort compris (triggerReturnToHand ignore les sorts),
            // de coût ≤ X — X absent ⇒ n'importe quel coût.
            if (ctx.caster.hand.length < MAX_HAND_SIZE && respecteCoutMax(target.card, kw.amount ?? 0)) {
              ctx.caster.graveyard.splice(gravIdx, 1);
              // Conserve les bonus accumulés (nouvelle identité d'instance).
              returnInstanceToPlay(target);
              target.instanceId = generateInstanceId();
              ctx.caster.hand.push(target);
              triggerReturnToHand(target, ctx.caster, ctx.opponent);
            }
          }
        }
        break;
      }
      case "selection":
      case "renfort_royal":
      case "selection_magique":
      case "tresor": {
        // All three routes look up the chosen card by id. Sélection /
        // Renfort Royal source from allianceCardPool ; Sélection magique
        // sources from allSpellsPool. We try both pools so any of the
        // three keywords can resolve regardless of their source.
        //
        // Créneau PROPRE au mot-clé d'abord. Repli sur le créneau d'une autre
        // Sélection (anciens clients : `selection_0` pour tout) UNIQUEMENT si
        // le sort ne porte pas lui-même ce mot-clé : sinon « Sélection 3 ·
        // Sélection magique 3 » donnait DEUX fois la carte de la première.
        const familleSelection = ["selection", "renfort_royal", "selection_magique", "tresor"];
        const porte = new Set((ctx.card.spell_keywords ?? []).map((k) => k.id));
        const slotVal = ctx.targetMap[`${kw.id}_0`]
          ?? familleSelection
            .filter((id) => id !== kw.id && !porte.has(id as typeof kw.id))
            .map((id) => ctx.targetMap[`${id}_0`])
            .find((v) => v != null);
        const selCardId = slotVal ? parseInt(slotVal) : null;
        if (selCardId != null) {
          const chosenCard = ctx.state.allianceCardPool?.find(c => c.id === selCardId)
            ?? ctx.state.allSpellsPool?.find(c => c.id === selCardId);
          if (chosenCard && ctx.caster.hand.length < MAX_HAND_SIZE) {
            const chosen = createCardInstance(chosenCard);
            ctx.caster.hand.push(chosen);
          }
        }
        break;
      }
      case "exhumation": {
        const maxCost = kw.amount ?? 0; // absent ⇒ n'importe quel coût
        if (targetId) {
          const gravIdx = ctx.caster.graveyard.findIndex(c => c.instanceId === targetId);
          if (gravIdx !== -1) {
            const target = ctx.caster.graveyard[gravIdx];
            if (target.card.card_type === "creature"
                && respecteCoutMax(target.card, maxCost)
                && placeLibreUnite(ctx.caster)) {
              ctx.caster.graveyard.splice(gravIdx, 1);
              // Conserve les bonus accumulés (nouvelle identité d'instance).
              returnInstanceToPlay(target);
              target.instanceId = generateInstanceId();
              // Traque (charge) → pas de mal d'invocation, même ressuscitée.
              target.hasSummoningSickness = !target.card.keywords.includes("charge");
              ctx.caster.board.push(target);
            }
          }
        }
        break;
      }
      case "relancer": {
        const amount = kw.amount ?? 1;
        recastSpells(ctx.state, ctx.caster, ctx.opponent, amount);
        break;
      }
      case "appel_de_la_faction": {
        // Mirror the creature-side behaviour: put the first same-faction creature
        // (mana cost ≤ X) found in the deck directly into play, free and with
        // summoning sickness. Uses the spell's own faction — a no-op when the
        // spell has no faction or the board is full (same fail-safe as creatures).
        const x = kw.amount ?? 0; // absent ⇒ n'importe quel coût
        const faction = ctx.card.faction;
        if (!faction || !placeLibreUnite(ctx.caster)) break;
        const idx = ctx.caster.deck.findIndex(c => c.card.faction === faction && c.card.card_type === "creature" && respecteCoutMax(c.card, x));
        if (idx >= 0) {
          const [called] = ctx.caster.deck.splice(idx, 1);
          const calledInstance = createCardInstance(called.card);
          // Traque de l'appelée respectée (cf. chemin on-play / Invocation X).
          calledInstance.hasSummoningSickness = !hasKw(calledInstance, "charge");
          ctx.caster.board.push(calledInstance);
        }
        break;
      }
      case "appel_supreme": {
        // La carte au coût le plus élevé du deck du lanceur rejoint sa main
        // (au hasard si égalité) — la race éventuelle de l'instance est ignorée.
        appelSupreme(ctx.caster);
        break;
      }
      case "faveur": {
        // Un sort n'a pas d'instance sur le plateau : le sel de germe retombe
        // sur l'id de la carte, comme pour la Sélection en forme sort. Sans lui,
        // deux Faveurs lancées dans le même tour partageraient tout leur germe
        // et offriraient deux fois la même carte.
        resolveFaveur(ctx.caster, kw.amount ?? 0, kw.randomX === true, ctx.card,
          undefined, `spell_${ctx.card.id}`, kw.minX);
        break;
      }
      case "forge": {
        resolveForge(ctx.caster, kw.amount, kw.minX, ctx.card);
        break;
      }
      case "rassemblement": {
        // Mirror the creature-side behaviour: reveal X top deck cards, keep
        // same-race creatures (capped by hand size), discard the rest.
        // The spell uses its host card's race — a Rassemblement spell with no
        // race assigned is a no-op (same fail-safe as the creature side).
        const x = kw.amount ?? 1;
        if (!ctx.card.race || ctx.caster.deck.length === 0) break;
        const count = Math.min(x, ctx.caster.deck.length);
        const revealed = ctx.caster.deck.splice(0, count);
        for (const c of revealed) {
          if (sharesRace(c.card, ctx.card) && c.card.card_type === "creature" && ctx.caster.hand.length < MAX_HAND_SIZE) {
            ctx.caster.hand.push(c);
          } else {
            ctx.caster.graveyard.push(c);
          }
        }
        break;
      }
      case "concentration": {
        // Mirror the creature-side trigger: replace every spell in hand with
        // a random higher-cost spell, discounted by X. The spell that just
        // resolved has already left the hand at this point (it's the caster's
        // current play), so it cannot replace itself.
        const x = kw.amount ?? 1;
        applyConcentration(ctx.caster, x, ctx.state.allSpellsPool);
        break;
      }
    }
    } // portée « toutes » : une passe par créature

    // FRONTIÈRE D'EFFET. Les morts causées par CE mot-clé — et leurs râles
    // d'agonie, cascades comprises — sont réglées avant que le suivant ne
    // choisisse ses cibles. C'est la règle « Tempête 3 se résout entièrement
    // avant Déchainement » : sans elle, l'effet suivant travaille sur un
    // plateau jonché de cadavres à 0 PV (et `cataclysme` / `deferlement`, qui
    // itèrent le plateau sans filtre de vie, les frappent).
    settleSpellDeaths(ctx);
    // La même frontière, pour l'ÉCRAN : sans elle, les dégâts des trois effets
    // d'un sort partaient dans une seule salve et leurs morts dans une seule
    // autre, quel que soit l'ordre réel. L'empreinte écarte les effets qui n'ont
    // rien produit de visible.
    markAnimationCheckpoint("effet");
  }
}

// ============================================================
// NEW SPELL SYSTEM — COMPOSABLE EFFECTS RESOLUTION
// ============================================================

function isConditionalNode(node: SpellEffectNode): node is ConditionalEffectNode {
  return "condition" in node;
}

function resolveComposableEffects(
  ctx: SpellResolutionContext,
  effects: SpellEffectNode[]
): void {
  for (const node of effects) {
    if (isConditionalNode(node)) {
      if (evaluateCondition(ctx, node.condition)) {
        resolveComposableEffects(ctx, node.then);
      } else if (node.else) {
        resolveComposableEffects(ctx, node.else);
      }
    } else {
      resolveAtomicEffect(ctx, node);
    }
  }
}

function evaluateCondition(ctx: SpellResolutionContext, cond: SpellCondition): boolean {
  // Compound condition
  if ("op" in cond) {
    const compound = cond as CompoundCondition;
    switch (compound.op) {
      case "AND":
        return compound.conditions.every(c => evaluateCondition(ctx, c));
      case "OR":
        return compound.conditions.some(c => evaluateCondition(ctx, c));
      case "NOT":
        return compound.conditions.length > 0 ? !evaluateCondition(ctx, compound.conditions[0]) : true;
    }
  }

  // Simple condition
  const simple = cond as SimpleCondition;
  const comparator = simple.comparator ?? ">=";
  const numVal = typeof simple.value === "number" ? simple.value : parseInt(simple.value as string) || 0;

  function compare(actual: number): boolean {
    switch (comparator) {
      case ">=": return actual >= numVal;
      case "<=": return actual <= numVal;
      case "==": return actual === numVal;
      case ">": return actual > numVal;
      default: return false;
    }
  }

  switch (simple.type) {
    case "target_destroyed": {
      if (simple.target_slot) {
        return !!ctx.results[`${simple.target_slot}_destroyed`];
      }
      return !!ctx.results["target_destroyed"];
    }
    case "board_count": {
      const side = simple.side === "enemy" ? ctx.opponent : ctx.caster;
      return compare(side.board.length);
    }
    case "hand_count": {
      const side = simple.side === "enemy" ? ctx.opponent : ctx.caster;
      return compare(side.hand.length);
    }
    case "hero_hp_below": {
      const side = simple.side === "enemy" ? ctx.opponent : ctx.caster;
      return side.hero.hp < numVal;
    }
    case "race_match": {
      if (!simple.target_slot) return false;
      const targetId = ctx.targetMap[simple.target_slot];
      if (!targetId) return false;
      const target = findCreatureOnBoard(ctx.caster, targetId) ?? findCreatureOnBoard(ctx.opponent, targetId);
      return hasRace(target?.card, simple.value as string);
    }
    case "alliance_match": {
      if (!simple.target_slot) return false;
      const targetId = ctx.targetMap[simple.target_slot];
      if (!targetId) return false;
      const target = findCreatureOnBoard(ctx.caster, targetId) ?? findCreatureOnBoard(ctx.opponent, targetId);
      return target?.card.alliance === (simple.value as string);
    }
    case "graveyard_count": {
      const side = simple.side === "enemy" ? ctx.opponent : ctx.caster;
      return compare(side.graveyard.length);
    }
    case "mana_remaining": {
      return compare(ctx.caster.mana);
    }
    case "has_keyword": {
      if (!simple.target_slot) return false;
      const targetId = ctx.targetMap[simple.target_slot];
      if (!targetId) return false;
      const target = findCreatureOnBoard(ctx.caster, targetId) ?? findCreatureOnBoard(ctx.opponent, targetId);
      return target?.card.keywords.includes(simple.value as Keyword) ?? false;
    }
    default:
      return false;
  }
}

function resolveAtomicEffect(ctx: SpellResolutionContext, rawEffect: AtomicEffect): void {
  // Chant majore les amplitudes ici plutôt qu'au fil des ~20 `case` : une copie
  // boostée en tête, et tout le corps en dessous reste inchangé. Ce chemin
  // n'est atteint que depuis la phase 2 d'un sort, jamais par une créature.
  const effect: AtomicEffect = chantBonus + tempoBonus > 0
    ? {
      ...rawEffect,
      amount: boosted(rawEffect.type, rawEffect.amount),
      attack: boosted(rawEffect.type, rawEffect.attack),
      health: boosted(rawEffect.type, rawEffect.health),
    }
    : rawEffect;
  const targetId = effect.target_slot ? ctx.targetMap[effect.target_slot] : undefined;

  switch (effect.type) {
    case "deal_damage": {
      const amount = effect.amount ?? 0;
      if (targetId === "enemy_hero") {
        dealDamageToHero(ctx.opponent.hero, amount);
      } else if (targetId === "friendly_hero") {
        dealDamageToHero(ctx.caster.hero, amount, null, ctx.caster);
      } else if (targetId) {
        const target = findCreatureOnBoard(ctx.caster, targetId) ?? findCreatureOnBoard(ctx.opponent, targetId);
        if (target) dealDamageToCreature(target, amount, false, true, ctx.caster.hero);
      }
      break;
    }
    case "heal": {
      const amount = effect.amount ?? 0;
      if (targetId === "friendly_hero") {
        soignerHeros(ctx.caster.hero, amount);
      } else if (targetId === "enemy_hero") {
        soignerHeros(ctx.opponent.hero, amount);
      } else if (targetId) {
        const target = findCreatureOnBoard(ctx.caster, targetId) ?? findCreatureOnBoard(ctx.opponent, targetId);
        if (target) target.currentHealth = Math.min(target.maxHealth, target.currentHealth + amount);
      }
      break;
    }
    case "buff": {
      if (targetId) {
        const target = findCreatureOnBoard(ctx.caster, targetId) ?? findCreatureOnBoard(ctx.opponent, targetId);
        if (target) {
          const atkBuff = effect.attack ?? 0;
          const hpBuff = effect.health ?? 0;
          target.card = { ...target.card, attack: (target.card.attack ?? 0) + atkBuff, health: (target.card.health ?? 0) + hpBuff };
          target.currentAttack += atkBuff;
          target.currentHealth += hpBuff;
          target.maxHealth += hpBuff;
        }
      }
      break;
    }
    case "debuff": {
      if (targetId) {
        const target = findCreatureOnBoard(ctx.caster, targetId) ?? findCreatureOnBoard(ctx.opponent, targetId);
        if (target) {
          const atkDebuff = effect.attack ?? 0;
          const hpDebuff = effect.health ?? 0;
          target.card = { ...target.card, attack: Math.max(0, (target.card.attack ?? 0) - atkDebuff), health: Math.max(1, (target.card.health ?? 0) - hpDebuff) };
          target.currentAttack = Math.max(0, target.currentAttack - atkDebuff);
          target.currentHealth = Math.max(1, target.currentHealth - hpDebuff);
          target.maxHealth = Math.max(1, target.maxHealth - hpDebuff);
        }
      }
      break;
    }
    case "draw_cards": {
      const amount = effect.amount ?? 1;
      for (let i = 0; i < amount; i++) drawCard(ctx.caster);
      break;
    }
    case "discard": {
      const amount = effect.amount ?? 1;
      for (let i = 0; i < amount && ctx.opponent.hand.length > 0; i++) {
        discardFromHand(ctx.opponent, Math.floor(rng() * ctx.opponent.hand.length), [ctx.caster, ctx.opponent]);
      }
      break;
    }
    case "grant_keyword": {
      if (targetId && effect.keyword) {
        const target = findCreatureOnBoard(ctx.caster, targetId) ?? findCreatureOnBoard(ctx.opponent, targetId);
        if (target) {
          // Don PONCTUEL : passe par le chemin commun pour réarmer les
          // capacités à usage (Ombre révélée, esquive dépensée…) au lieu de
          // ne poser que le mot-clé.
          applyGrantedKeyword(target, effect.keyword, undefined, true);
        }
      }
      break;
    }
    case "remove_keyword": {
      if (targetId && effect.keyword) {
        const target = findCreatureOnBoard(ctx.caster, targetId) ?? findCreatureOnBoard(ctx.opponent, targetId);
        if (target) {
          target.card = { ...target.card, keywords: target.card.keywords.filter(k => k !== effect.keyword) };
          if (effect.keyword === "divine_shield") target.hasDivineShield = false;
        }
      }
      break;
    }
    case "summon_token": {
      if (placeLibreUnite(ctx.caster)) {
        // Prefer id-based lookup; race lookup is legacy fallback.
        const tmpl = findTokenTemplate(effect.tokenId) ?? findTokenTemplateByRace(effect.race);
        const resolvedRace = tmpl?.race ?? effect.race;
        let tokenCard: Card = {
          id: -1, name: resolvedRace ? `Token ${resolvedRace}` : "Token",
          mana_cost: 0, card_type: "creature",
          attack: effect.attack ?? 1, health: effect.health ?? 1,
          effect_text: "",
          keywords: [], spell_keywords: null, spell_effects: null, image_url: null,
          race: resolvedRace,
        };
        tokenCard = applyTokenTemplate(tokenCard, tmpl);
        const token = createCardInstance(tokenCard);
        token.hasSummoningSickness = !hasKw(token, "charge");
        ctx.caster.board.push(token);
      }
      break;
    }
    case "resurrect": {
      const amount = effect.amount ?? 1;
      const deadCreatures = ctx.caster.graveyard.filter(c => c.card.card_type === "creature");
      const shuffled = shuffleArray(deadCreatures);
      const toResurrect = shuffled.slice(0, amount);
      for (const creature of toResurrect) {
        const idx = ctx.caster.graveyard.indexOf(creature);
        if (idx !== -1) ctx.caster.graveyard.splice(idx, 1);
        creature.currentAttack = creature.card.attack ?? 0;
        creature.currentHealth = creature.card.health ?? 1;
        creature.maxHealth = creature.card.health ?? 1;
        // Alignement sur Exhumation : une créature ramenée du cimetière garde
        // sa Traque et peut donc attaquer dès son retour.
        creature.hasSummoningSickness = !hasKw(creature, "charge");
        creature.instanceId = generateInstanceId();
        if (placeLibreUnite(ctx.caster)) ctx.caster.board.push(creature);
      }
      break;
    }
    case "gain_mana": {
      ctx.caster.mana += effect.amount ?? 1;
      break;
    }
    case "paralyze": {
      if (targetId) {
        const target = findCreatureOnBoard(ctx.opponent, targetId);
        if (target) paralyser(target, effect.amount ?? 1);
      }
      break;
    }
    case "destroy": {
      if (targetId) {
        const target = findCreatureOnBoard(ctx.caster, targetId) ?? findCreatureOnBoard(ctx.opponent, targetId);
        if (target) target.currentHealth = 0;
      }
      break;
    }
    case "steal": {
      if (targetId) {
        const target = findCreatureOnBoard(ctx.opponent, targetId);
        if (target && placeLibreUnite(ctx.caster)) {
          const idx = ctx.opponent.board.indexOf(target);
          if (idx !== -1) {
            ctx.opponent.board.splice(idx, 1);
            target.originalOwnerId = ctx.opponent.id;
            target.trueOwnerId = proprietaireApresVol(target, ctx.caster, ctx.opponent);
            resetTurnStateForNewController(target);
            ctx.caster.board.push(target);
          }
        }
      }
      break;
    }
    case "transform": {
      if (targetId) {
        const target = findCreatureOnBoard(ctx.caster, targetId) ?? findCreatureOnBoard(ctx.opponent, targetId);
        if (target) {
          target.currentAttack = effect.attack ?? target.currentAttack;
          target.currentHealth = effect.health ?? target.currentHealth;
          target.maxHealth = effect.health ?? target.maxHealth;
          target.card = {
            ...target.card,
            attack: effect.attack ?? target.card.attack,
            health: effect.health ?? target.card.health,
            // Strip keyword_instances (tap/death powers, conferred scopes) AND
            // the unified `capabilities` (composed/backfilled abilities) so a
            // transformed creature truly loses all its abilities.
            keywords: [],
            keyword_instances: null,
            capabilities: null,
          };
          delete target.singulierStash; // même règle que le silence
          delete target.neutralisationStash;
          target.hasDivineShield = false;
        }
      }
      break;
    }
    case "bounce": {
      if (targetId) {
        const ownerIsPlayer = !!findCreatureOnBoard(ctx.caster, targetId);
        const owner = ownerIsPlayer ? ctx.caster : ctx.opponent;
        const target = findCreatureOnBoard(owner, targetId);
        if (target) {
          const idx = owner.board.indexOf(target);
          if (idx !== -1) {
            owner.board.splice(idx, 1);
            // Reset to fresh card instance in hand
            target.currentAttack = target.card.attack ?? 0;
            target.currentHealth = target.card.health ?? 1;
            target.maxHealth = target.card.health ?? 1;
            target.hasSummoningSickness = true;
            if (owner.hand.length < MAX_HAND_SIZE) {
              owner.hand.push(target);
              triggerReturnToHand(target, owner, ownerIsPlayer ? ctx.opponent : ctx.caster);
            } else {
              owner.graveyard.push(target);
            }
          }
        }
      }
      break;
    }
  }
}

// ============================================================
// NEW SPELL SYSTEM — TARGETING
// ============================================================

/** Créneaux de sort dont la cible est DÉSIGNÉE par le joueur. Source unique :
 *  le store filtre ses créneaux cliquables avec elle (sa copie locale avait
 *  oublié `friendly_any` / `enemy_any` — Holy Light partait sans cible). */
export function requiresPlayerSelection(targetType: SpellTargetType): boolean {
  return targetType === "any" || targetType === "any_creature" || targetType === "any_creature_or_item"
    || targetType === "friendly_any" || targetType === "enemy_any"
    || targetType === "friendly_creature" || targetType === "enemy_creature"
    || targetType === "friendly_graveyard" || targetType === "friendly_graveyard_to_board";
}

export function getSpellTargetSlots(card: Card, state?: GameState): SpellTargetSlot[] {
  // Les effets à Retard choisissent leurs cibles au déclenchement, pas au
  // lancement : seule la vue immédiate réclame des créneaux.
  card = immediateSpellView(card);
  const slots: SpellTargetSlot[] = [];

  // From spell keywords — l'index `kw_${i}` doit rester aligné sur l'ordre de
  // résolution (cf. spellResolutionInstances).
  if (card.spell_keywords) {
    card.spell_keywords.forEach((kw, i) => {
      const def = SPELL_KEYWORDS[kw.id];
      if (!def) return;
      // Portée « toutes » : rien à désigner.
      if (porteeValide(kw.targetScope, spellScopes(kw.id))) return;
      if (def.needsTarget && def.targetType) {
        // Remontée X : un créneau par unité à renvoyer. Avec l'état en main
        // (interface), on n'en ouvre pas plus qu'il n'existe de cibles — un
        // créneau sans cible possible bloquerait la saisie.
        if (kw.id === "remontee") {
          let n = Math.max(1, kw.amount ?? 1);
          if (state) n = Math.max(1, Math.min(n, getSpellTargets(state, card, def.targetType).length));
          for (const c of creneauxRemontee(`kw_${i}`, n)) slots.push({ slot: c, type: def.targetType, label: def.label });
          return;
        }
        slots.push({ slot: `kw_${i}`, type: def.targetType, label: def.label });
      }
    });
  }

  // From composable effects
  if (card.spell_effects?.targets) {
    slots.push(...card.spell_effects.targets);
  }

  // Conferred creature keywords with single-target scope need one allied
  // creature to receive them. A single shared slot serves every such keyword
  // on the spell (all target-scope grants land on the same chosen ally).
  if (card.card_type === "spell" && card.keywords?.length) {
    const needsGrantTarget = card.keywords.some((kw) => {
      // Un mot-clé "ombre" (ex. convocations_multiples) dont la version sort
      // est présente dans spell_keywords (invocation_multiple) n'est PAS conféré
      // à un allié — son effet passe par le sort. Il ne réclame donc pas de cible.
      if (isCreatureKwShadowedBySpell(kw, card.spell_keywords, card.keyword_instances)) return false;
      const inst = card.keyword_instances?.find((k) => k.id === kw);
      return (inst?.grantScope ?? "target") === "target";
    });
    if (needsGrantTarget) {
      slots.push({ slot: "grant_target", type: "friendly_creature", label: "Cible du don" });
    }
  }

  // Effets composés à la résolution, en désignation "au choix" et count = 1.
  // Le slot est clé sur le uid de la capacité (lu par runComposedCapsForCard).
  // v1 : ciblage in-game limité au plateau / héros (le multi-cibles et les autres
  // zones suivront). Les désignations "hasard"/"toutes" ne réclament aucun slot.
  for (const cap of getCapabilities(card)) {
    const t = cap.composed?.target;
    if (!composeExecutable(cap) || cap.trigger !== "spell_resolution" || !t) continue;
    if (t.designation !== "choice" || typeof t.count !== "number") continue; // "all"/hasard → pas de slot
    const type = composedSlotType(t, cap.composed?.content);
    if (!type) continue;
    const n = Math.max(1, t.count);
    for (let i = 0; i < n; i++) {
      slots.push({ slot: `${cap.uid}#${i}`, type, label: n > 1 ? `Cible ${i + 1} (effet composé)` : "Cible (effet composé)" });
    }
  }

  return slots;
}

/** Mappe un TargetSpec (choix, count 1) vers un SpellTargetType pour le picker
 *  in-game. Retourne undefined si non ciblable en v1 (zone ≠ plateau pour les
 *  unités). */
function composedSlotType(t: import("./types").TargetSpec, content?: import("./types").ComposedEffectContent): SpellTargetType | undefined {
  if (t.entity === "self" || t.entity === "damage_source") return undefined; // déterministe → aucun picker
  if (t.entity === "hero") return t.side === "ally" ? "friendly_hero" : "enemy_hero";
  // "both" : héros OU unité. Side-aware — un effet OFFENSIF (side "enemy") ne
  // doit proposer QUE le camp ennemi (unité + héros ennemi), jamais ses propres
  // unités / son propre héros (sinon auto-dégâts au clic). Idem côté allié.
  // Sans side précisé → "any" (les deux camps, comportement historique).
  if (t.entity === "both") {
    return t.side === "enemy" ? "enemy_any"
         : t.side === "ally" ? "friendly_any"
         : "any";
  }
  // Exhumation composée : picker cimetière, le pool exact (camp compris) vient
  // de getComposedGraveyardTargets. Pour les autres contenus, cimetière allié
  // seulement.
  // La MAIN alliée passe par le même sélecteur : une modale de cartes hors plateau.
  // INVOCATION depuis la main / le deck : même modale de cartes hors plateau,
  // le deck compris. Vivier exact : getComposedGraveyardTargets.
  if (content === "invocation") {
    return t.location === "hand" || t.location === "deck" ? "friendly_graveyard_to_board" : undefined;
  }
  if (t.location === "graveyard" || t.location === "hand") {
    if (t.side !== "ally" && (t.location === "hand" || content !== "exhumation")) return undefined;
    if (t.entity === "unit") return "friendly_graveyard_to_board";
    // Objets du cimetière : tout le cimetière, restreint ensuite au pool exact
    // par restreindreCreneauCompose.
    return visesObjets(t.entity) ? "friendly_graveyard" : undefined;
  }
  if (t.location !== "board") return undefined;
  // Objets sur la table : créatures + objets des deux camps, restreint ensuite
  // (camp, nature) par restreindreCreneauCompose.
  if (visesObjets(t.entity)) return "any_creature_or_item";
  return t.side === "ally" ? "friendly_creature" : t.side === "enemy" ? "enemy_creature" : "any_creature";
}

// ============================================================
// ATTACK
// ============================================================

export function attack(state: GameState, action: AttackAction): GameState {
  const pool = state.allianceCardPool;
  const allPool = state.allSpellsPool;
  const newState = cloneStateForAction(state);
  newState.allianceCardPool = pool;
  newState.allSpellsPool = allPool;
  const player = newState.players[newState.currentPlayerIndex];
  const opponent = newState.players[newState.currentPlayerIndex === 0 ? 1 : 0];

  // REPRISE d'une attaque suspendue sur un choix « à l'attaque » : les
  // contrôles ont été faits à la déclaration et les effets d'attaque résolus ;
  // il ne reste que le combat. Le choix a pu changer le plateau (attaquant ou
  // défenseur disparus) : on se rabat alors sur les chemins « sans combat ».
  const suspendue = newState.attaqueSuspendue;
  if (action.reprise) {
    if (!suspendue || suspendue.attackerInstanceId !== action.attackerInstanceId
      || suspendue.targetInstanceId !== action.targetInstanceId
      || (state.pendingTriggers?.length ?? 0) > 0) return state;
    newState.attaqueSuspendue = undefined;
    if (!player.board.some(c => c.instanceId === action.attackerInstanceId)) {
      newState.lastAction = action;
      checkWinCondition(newState);
      return newState;
    }
  } else if (suspendue) {
    return state;
  }

  const attacker = player.board.find(c => c.instanceId === action.attackerInstanceId);
  if (!attacker) return state;
  const effectiveTarget = action.targetInstanceId;

  // Contrôles de DÉCLARATION — déjà passés si c'est une reprise.
  if (!action.reprise) {
    if (attacker.attacksRemaining <= 0) return state;
    // Neutralisée : paralysée tant que la porteuse adverse est en jeu. Garde
    // VIVANTE (et non un compteur remis à zéro en début de tour) : la créature
    // retrouve son attaque dès que la porteuse quitte le plateau.
    if (estNeutralisee(attacker)) return state;
    // Tapped via a tap-mode keyword this turn → no attack allowed.
    if (attacker.tapped) return state;
    if (attacker.hasSummoningSickness && !hasKw(attacker, "raid")) return state;

    // Raid with summoning sickness: can only target creatures, not hero
    if (attacker.hasSummoningSickness && hasKw(attacker, "raid") && effectiveTarget === "enemy_hero") return state;

    // Taunt check
    // Vol : ignore TOUTES les provocations adverses, même celles portées
    // par une créature qui a aussi Vol. Le keyword historique côté engine
    // est `ranged` mais le registre actuel l'expose sous `vol` — on
    // accepte les deux pour ne pas perdre le bénéfice selon la façon
    // dont la carte a été stockée.
    const attackerFlies = hasKw(attacker, "ranged") || hasKw(attacker, "vol");
    // Une Provocation TAPIE dans l'ombre ne provoque pas : elle est intargetable
    // tant qu'elle ne s'est pas révélée, si bien qu'elle interdisait toute
    // attaque — ni sur elle (intargetable), ni ailleurs (sa provocation
    // couvrait le reste). Situation de blocage total ; elle n'entre donc dans le
    // calcul qu'une fois sortie de l'ombre.
    const relevantTaunts = attackerFlies
      ? []
      : opponent.board.filter(c => hasKw(c, "taunt") && !isHiddenShadow(c));
    if (relevantTaunts.length > 0) {
      if (effectiveTarget === "enemy_hero") return state;
      const target = opponent.board.find(c => c.instanceId === effectiveTarget);
      if (target && !relevantTaunts.includes(target)) return state;
    }

    // Ombre: reveal stealth when attacking
    if (hasKw(attacker, "ombre")) {
      attacker.ombreRevealed = true;
    }

    // Validate a creature target exists BEFORE firing any on-attack power, so an
    // invalid attack stays a no-op — returning `state` AFTER the power would
    // discard the power's effects.
    if (effectiveTarget !== "enemy_hero" && !opponent.board.find(c => c.instanceId === effectiveTarget)) {
      return state;
    }
  }

  // "À l'attaque" : les pouvoirs COMPOSÉS et les mots-clés CURÉS (mode "attack")
  // se résolvent AVANT les dégâts de combat. On snapshot l'état intermédiaire
  // (post-pouvoir / pré-combat) pour la 1re vague d'animation du store — APRÈS
  // les deux, sinon un buff curé tomberait dans la vague de combat et son popup
  // s'animerait EN MÊME TEMPS QUE / APRÈS les dégâts au lieu d'avant.
  // Emblèmes qui guettent l'attaque. HORS du `if` ci-dessous, qui ne parle que
  // des capacités de L'ATTAQUANT : un emblème est un guetteur du joueur, il doit
  // parler même quand l'attaquant n'a aucun pouvoir d'attaque.
  if (!action.reprise) {
    fireEmblemsForEvent("on_attack", player, opponent);
    // Frontière pour l'ÉCRAN : l'emblème d'attaque se joue avant le combat,
    // même quand l'attaquant n'a aucun pouvoir d'attaque (pas de vague 1).
    markAnimationCheckpoint("effet");
  }

  // Choix posés par les effets d'attaque : comptés pour suspendre l'attaque.
  const choixAvantAttaque = pendingTriggerSink.length;
  const hasCuratedAttack = (attacker.card.keyword_instances ?? []).some(i => i.mode === "attack");
  if (!action.reprise && (hasOnAttackComposed(attacker.card) || hasCuratedAttack)) {
    // Pouvoirs composés "à l'attaque". Les cibles choisies voyagent dans
    // action.targetMap. Dégâts doublés frappe deux fois "dans" la même attaque :
    // l'effet composé se déclenche une fois par frappe (ex. Commandant des
    // Griffes : +1/+1 → +2/+2 avec Dégâts doublés) ; on snapshot une seule fois.
    if (hasOnAttackComposed(attacker.card)) {
      const onAttackTriggers = hasKw(attacker, "double_attaque") ? 2 : 1;
      for (let t = 0; t < onAttackTriggers; t++) {
        // L'effet a pu tuer l'attaquant lui-même (AoE) → ne pas re-déclencher.
        if (!player.board.find(c => c.instanceId === attacker.instanceId)) break;
        runComposedCapsForCard(attacker.card, "on_attack", attacker, player, opponent, action.targetMap);
        const pDeadPow = cleanDeadCreatures(player);
        const oDeadPow = cleanDeadCreatures(opponent);
        processDeathTriggers(pDeadPow, player, opponent);
        processDeathTriggers(oDeadPow, opponent, player);
        recalculateAuras(player, opponent);
      }
    }

    // Mots-clés CURÉS "à l'attaque" (instances mode "attack"), appliqués AVANT le
    // snapshot pour s'animer dans la 1re vague comme les pouvoirs composés (ex.
    // Renforcement/Entrainement en mode attaque). Miroir de la boucle fin-de-tour.
    if (hasCuratedAttack && player.board.find(c => c.instanceId === attacker.instanceId)) {
      (attacker.card.keyword_instances ?? []).forEach((inst, i) => {
        if (inst.mode !== "attack") return;
        // Cible PRÉ-DÉSIGNÉE à la déclaration d'attaque (slot `kw_${i}`, cf.
        // getOnAttackChoiceSlots) : l'effet doit frapper AVANT les dégâts, il
        // ne peut donc pas attendre la fin de l'action. Devenue invalide entre-
        // temps (tuée par un pouvoir composé résolu juste avant) ⇒ undefined,
        // et le mot-clé retombe sur son tirage au hasard.
        const valides = deferredKwTargetIds(inst.id, player, opponent, attacker.instanceId);
        // Remontée X (X ≥ 2) : X cibles désignées, sous `kw_${i}#k` (cf.
        // getOnAttackChoiceSlots). Celles qui manquent restent tirées au hasard.
        const voulues = [
          action.targetMap?.[`kw_${i}`],
          ...(inst.id === "remontee"
            ? Array.from({ length: Math.max(1, inst.x ?? 1) }, (_, k) => action.targetMap?.[`kw_${i}#${k}`])
            : []),
        ].filter((id): id is string => !!id && valides.includes(id));
        remonteeCiblesAttaque = voulues.slice(1);
        try {
          resolveCuratedKeywordEffect(inst.id, inst.x ?? 1, attacker, player, opponent, voulues[0], inst);
        } finally {
          remonteeCiblesAttaque = [];
        }
      });
      const pDeadAtk = cleanDeadCreatures(player);
      const oDeadAtk = cleanDeadCreatures(opponent);
      if (pDeadAtk.length || oDeadAtk.length) {
        processDeathTriggers(pDeadAtk, player, opponent);
        processDeathTriggers(oDeadAtk, opponent, player);
        recalculateAuras(player, opponent);
      }
    }

    // Un effet d'attaque attend un CHOIX (Sélection, Sélection Royale…) : il
    // se tranche AVANT les dégâts, au moment où l'attaque le déclenche. On
    // s'arrête donc ici ; le combat sera joué par l'action de reprise, que le
    // joueur actif émet dès la file vide. Pas de vague d'attaque : cette moitié
    // ne montre que les effets d'attaque, le combat s'animera à la reprise.
    if (pendingTriggerSink.length > choixAvantAttaque
      && player.board.some(c => c.instanceId === attacker.instanceId)) {
      newState.attaqueSuspendue = { attackerInstanceId: attacker.instanceId, targetInstanceId: effectiveTarget };
      newState.lastAction = action;
      checkWinCondition(newState);
      return newState;
    }

    // Snapshot for wave 1 — pools stripped (the store diffs boards only).
    const fp = newState.allianceCardPool, ap = newState.allSpellsPool, mp = newState.mutationPool;
    newState.allianceCardPool = undefined; newState.allSpellsPool = undefined; newState.mutationPool = undefined;
    newState.onAttackWave = {
      intermediate: deepClone(newState),
      // Frontières posées PENDANT le pouvoir d'attaque : elles appartiennent à
      // la vague 1 (gameState → intermediate). Le store ne déroule que les
      // suivantes après le combat — sans ce rang, il diffait de `intermediate`
      // vers une frontière ANTÉRIEURE (faux soin, dégâts montrés deux fois).
      checkpointsBefore: animationCheckpointSink.length,
    };
    newState.allianceCardPool = fp; newState.allSpellsPool = ap; newState.mutationPool = mp;
    // Power could have killed the attacker itself (e.g. an AoE it's caught in)
    // → no combat, finalize.
    if (!player.board.find(c => c.instanceId === attacker.instanceId)) {
      newState.lastAction = action;
      checkWinCondition(newState);
      return newState;
    }
  }

  let attackPower = attacker.currentAttack;

  // Bravoure: double ses dégâts contre unités à ATK supérieure
  const targetCreature = effectiveTarget !== "enemy_hero"
    ? opponent.board.find(c => c.instanceId === effectiveTarget) : null;
  if (hasKw(attacker, "bravoure") && targetCreature && targetCreature.currentAttack > attacker.currentAttack) {
    attackPower = Math.ceil(attackPower * 2);
  }

  if (effectiveTarget === "enemy_hero") {
    // Souffle de feu X: X dégâts à toutes les unités ennemies
    if (hasKw(attacker, "souffle_de_feu")) {
      [...opponent.board].forEach(c => dealDamageToCreature(c, souffleDeFeuX(attacker), false, false, attacker));
      noterDeclenchement("souffle_de_feu", cleCreature(attacker));
    }

    dealDamageToHero(opponent.hero, attackPower, attacker);
    // Dégâts doublés: second hit (mirrors the creature combat path).
    if (hasKw(attacker, "double_attaque")) {
      dealDamageToHero(opponent.hero, attackPower, attacker);
    }

    // Drain de vie : plus de bloc dédié ici — centralisé dans dealDamageToHero
    // via la source passée ci-dessus. Dégâts doublés le double naturellement
    // (deux frappes = deux soins), sans multiplication explicite.

    // Augure: piochez une carte quand dégâts au héros adverse
    if (hasKw(attacker, "augure")) {
      noterDeclenchement("augure", cleCreature(attacker));
      drawCard(player);
    }

    // Persécution X: dégâts bonus au héros adverse
    if (hasKw(attacker, "persecution") && attacker.persecutionX > 0) {
      noterDeclenchement("persecution", cleCreature(attacker));
      dealDamageToHero(opponent.hero, attacker.persecutionX, attacker);
    }

    attacker.attacksRemaining--;
    attacker.targetsAttackedThisTurn.push(effectiveTarget);
    attacker.hasAttacked = attacker.attacksRemaining <= 0;
    // Tap only when no attack left this turn — Double Attaque needs to remain
    // untapped between its two attacks.
    attacker.tapped = attacker.attacksRemaining <= 0;

  } else {
    const target = opponent.board.find(c => c.instanceId === effectiveTarget);
    if (!target) {
      // The on-attack power killed/removed the defender before combat. The
      // target existed at the start (validated above), so this only happens
      // post-power → the attack whiffs but the attacker is still spent.
      attacker.attacksRemaining--;
      attacker.targetsAttackedThisTurn.push(effectiveTarget);
      attacker.hasAttacked = attacker.attacksRemaining <= 0;
      attacker.tapped = attacker.attacksRemaining <= 0;
      newState.lastAction = action;
      checkWinCondition(newState);
      return newState;
    }

    // Esquive: évite automatiquement la 1re attaque chaque tour
    if (hasKw(target, "esquive") && !target.esquiveUsedThisTurn) {
      target.esquiveUsedThisTurn = true;
      noterDeclenchement("esquive", cleCreature(target));
      attacker.attacksRemaining--;
      attacker.targetsAttackedThisTurn.push(effectiveTarget);
      attacker.hasAttacked = attacker.attacksRemaining <= 0;
      attacker.tapped = attacker.attacksRemaining <= 0;
      newState.lastAction = action;
      return newState;
    }

    // Souffle de feu X : X dégâts à toutes les unités ennemies, cible incluse,
    // AVANT l'échange — le souffle précède la morsure. Il retire donc un
    // Bouclier divin avant que les dégâts de combat ne frappent (il était
    // appliqué après : le Bouclier de la Phalange absorbait l'attaque, et le
    // souffle ne faisait que le retirer ensuite). Même ordre que sur un héros.
    if (hasKw(attacker, "souffle_de_feu")) {
      [...opponent.board].forEach(c => dealDamageToCreature(c, souffleDeFeuX(attacker), false, false, attacker));
      noterDeclenchement("souffle_de_feu", cleCreature(attacker));
    }
    // Cible abattue par le souffle : l'attaque est dépensée, sans échange ni
    // riposte (même règle que la cible tuée par un pouvoir d'attaque).
    const cibleTombeeAuSouffle = target.currentHealth <= 0;

    const attackerHasPrecision = hasKw(attacker, "precision");

    // Première Frappe: attacker deals damage first; target only
    // retaliates if it survives. Dégâts doublés is NOT first-strike
    // anymore — it just doubles the attacker's damage in normal
    // simultaneous-exchange timing (the target still gets to riposte).
    const hasFirstStrike = hasKw(attacker, "premiere_frappe");
    const hasDoubleAttack = hasKw(attacker, "double_attaque");

    // Piétinement: les dégâts excédentaires (au-delà des PV restants de la
    // cible) sont reportés sur le héros adverse. On capture les PV avant
    // dégâts pour calculer le surplus après que dealDamageToCreature a
    // appliqué Bouclier / Résistance / Armure (un Bouclier absorbe tout :
    // pas de surplus, conforme à l'esprit du keyword).
    const attackerHasTrample = hasKw(attacker, "pietinement");

    if (cibleTombeeAuSouffle) {
      // Rien à échanger.
    } else if (hasFirstStrike) {
      const targetHpBefore = target.currentHealth;
      // Dégâts doublés double aussi ce coup-ci : Première Frappe ne change que
      // l'ORDRE de l'échange, pas sa force (elle annulait le doublement).
      const firstStrikePower = hasDoubleAttack ? attackPower * 2 : attackPower;
      dealDamageToCreature(target, firstStrikePower, attackerHasPrecision, false, attacker, undefined, true, hasDoubleAttack ? 2 : 1);

      if (attackerHasTrample && target.currentHealth < 0 && targetHpBefore > 0) {
        noterDeclenchement("pietinement", cleCreature(attacker));
        dealDamageToHero(opponent.hero, -target.currentHealth, attacker);
      }

      // Poison et Paralysie : posés par dealDamageToCreature (tous les dégâts d'une créature).

      // If target survived, it retaliates. NB : Première Frappe est séquentielle
      // par définition — si la cible a gagné une Gloire en encaissant le premier
      // coup, elle riposte donc avec son ATK déjà buffée. C'est voulu : c'est le
      // prix de frapper une unité qui grandit en survivant.
      if (target.currentHealth > 0) {
        dealDamageToCreature(attacker, target.currentAttack, false, false, target, undefined, true);
      }
    } else {
      // Simultaneous damage. Dégâts doublés doubles the attacker's
      // damage; the retaliation is unchanged.
      const finalAttackPower = hasDoubleAttack ? attackPower * 2 : attackPower;
      const targetHpBefore = target.currentHealth;
      // Riposte figée AVANT les dégâts : l'échange est simultané, la cible ne
      // doit donc pas riposter avec une ATK gonflée par la Gloire qu'elle vient
      // de gagner en survivant à ce même coup.
      const retaliationPower = target.currentAttack;
      dealDamageToCreature(target, finalAttackPower, attackerHasPrecision, false, attacker, undefined, true, hasDoubleAttack ? 2 : 1);

      if (attackerHasTrample && target.currentHealth < 0 && targetHpBefore > 0) {
        noterDeclenchement("pietinement", cleCreature(attacker));
        dealDamageToHero(opponent.hero, -target.currentHealth, attacker);
      }

      dealDamageToCreature(attacker, retaliationPower, hasKw(target, "precision"), false, target, undefined, true);

      // Poison et Paralysie : posés par dealDamageToCreature (tous les dégâts d'une créature).
    }

    // Drain de vie (attaquant ET défenseur) : plus de bloc dédié ici — les deux
    // sont centralisés dans dealDamageToCreature, qui reçoit déjà `attacker`
    // puis `target` comme source des deux volets de l'échange. Le soin porte
    // désormais sur les dégâts NETS (après Bouclier / Résistance / Armure) et
    // non plus sur l'ATK brute.

    // Liaison de vie : centralisée dans dealDamageToCreature (tout dégât subi,
    // pas seulement l'attaque reçue). Plus de bloc dédié ici.

    // Riposte X : désormais centralisée dans dealDamageToCreature (déclenchée
    // par TOUTE source de dégât, pas seulement le combat) — cf. la passe de
    // `source` aux appels de combat ci-dessus. Plus de bloc dédié ici pour
    // éviter un double déclenchement.

    // Fureur: après avoir subi des dégâts en combat, la créature lance une
    // attaque supplémentaire sur une unité adverse aléatoire (héros si plus
    // aucune unité). C'est un vrai échange — la victime riposte aussi —
    // pour que Fureur reste un effet risqué et pas un coup gratuit. Le
    // flag fureurActive borne le trigger à une fois par tour (reset en
    // endTurn). Pas de bonus d'ATK persistant côté Fureur elle-même : c'est
    // Gloire qui récompense la survie à ces échanges (+X/+Y permanent).
    // Defender side: chain hits enemies on the attacker's board.
    const playerHeroIdx = newState.players.indexOf(player);
    if (!cibleTombeeAuSouffle) runFureurChain(target, player.board, player.hero, `__hero_${playerHeroIdx}__`, null, newState);
    // Attacker side: first strike excludes the original combat target
    // ("attaque une AUTRE créature"); subsequent strikes pick any live enemy.
    const opponentHeroIdx = newState.players.indexOf(opponent);
    runFureurChain(attacker, opponent.board, opponent.hero, `__hero_${opponentHeroIdx}__`, target.instanceId, newState);

    // Augure: if attacker hits hero (doesn't apply in creature combat)
    // Persécution X: X dégâts au héros adverse on each attack
    if (hasKw(attacker, "persecution") && attacker.persecutionX > 0) {
      noterDeclenchement("persecution", cleCreature(attacker));
      dealDamageToHero(opponent.hero, attacker.persecutionX, attacker);
    }

    attacker.attacksRemaining--;
    attacker.targetsAttackedThisTurn.push(effectiveTarget);
    attacker.hasAttacked = attacker.attacksRemaining <= 0;
    attacker.tapped = attacker.attacksRemaining <= 0;
  }

  // Clean dead creatures and process death triggers
  const playerDead = cleanDeadCreatures(player);
  const opponentDead = cleanDeadCreatures(opponent);
  processDeathTriggers(playerDead, player, opponent);
  processDeathTriggers(opponentDead, opponent, player);

  recalculateAuras(player, opponent);

  newState.lastAction = action;
  checkWinCondition(newState);
  return newState;
}

// ============================================================
// DAMAGE HELPERS
// ============================================================

/**
 * Resolve a Fureur trigger as a chain: while the Fureur creature is alive,
 * strike a random live enemy, take its retaliation, and repeat. Falls back
 * to a single hero hit (no retaliation, chain ends) when the enemy board is
 * empty. Each strike is recorded on `state.fureurStrikes` so the store can
 * sequence one attack-lunge per hit. `initialExcludeId` skips a creature on
 * the first iteration only — used by the attacker side so the first Fureur
 * strike picks a DIFFERENT unit than the one just attacked.
 */
function runFureurChain(
  creature: CardInstance,
  enemyBoard: CardInstance[],
  enemyHero: import("./types").HeroState,
  enemyHeroSentinel: string,
  initialExcludeId: string | null,
  state: GameState,
): void {
  if (!hasKw(creature, "fureur")) return;
  if (creature.fureurActive) return;
  if (creature.currentHealth <= 0) return;
  creature.fureurActive = true;
  noterDeclenchement("fureur", cleCreature(creature));
  const MAX_FUREUR_CHAIN = 20;
  let iteration = 0;
  while (creature.currentHealth > 0 && iteration < MAX_FUREUR_CHAIN) {
    const exclude = iteration === 0 ? initialExcludeId : null;
    const enemies = enemyBoard.filter(c => c.currentHealth > 0 && c.instanceId !== exclude);
    if (enemies.length === 0) {
      // Hero hit terminates the chain (no retaliation possible).
      dealDamageToHero(enemyHero, creature.currentAttack, creature);
      (state.fureurStrikes ??= []).push({
        attackerInstanceId: creature.instanceId,
        victimInstanceId: enemyHeroSentinel,
      });
      break;
    }
    const victim = enemies[Math.floor(rng() * enemies.length)];
    // Assaut Fureur = vrai échange de combat (il nourrit donc Gloire), et lui
    // aussi simultané : la riposte est figée avant les dégâts.
    const victimRetaliation = victim.currentAttack;
    const pvVictimeAvant = victim.currentHealth;
    dealDamageToCreature(victim, creature.currentAttack, false, false, creature, undefined, true);
    // Piétinement : un assaut de Fureur est une attaque — le surplus de dégâts
    // va au héros adverse, comme dans le flux d'attaque (après Bouclier,
    // Résistance et Armure : un coup entièrement absorbé ne déborde pas).
    if (hasKw(creature, "pietinement") && victim.currentHealth < 0 && pvVictimeAvant > 0) {
      noterDeclenchement("pietinement", cleCreature(creature));
      dealDamageToHero(enemyHero, -victim.currentHealth, creature);
    }
    if (creature.currentHealth > 0 && victimRetaliation > 0) {
      dealDamageToCreature(creature, victimRetaliation, false, false, victim, undefined, true);
    }
    (state.fureurStrikes ??= []).push({
      attackerInstanceId: creature.instanceId,
      victimInstanceId: victim.instanceId,
    });
    iteration++;
  }
}

/** Unités à Fureur blessées HORS combat pendant l'action en cours, dans l'ordre
 *  des blessures. Vidé au début d'`applyAction`. */
let fureurEnAttente: string[] = [];

/** Lance la Fureur des unités blessées hors combat (action, capacité, râle) et
 *  encore en jeu, puis règle les morts de chaque chaîne. Une chaîne peut en
 *  réveiller une autre (râle d'une victime) : on boucle, sous garde. La garde
 *  « une fois par tour » (`fureurActive`) est celle du combat. */
function resoudreFureursEnAttente(state: GameState): void {
  for (let garde = 0; fureurEnAttente.length > 0 && garde < 20 && state.phase !== "finished"; garde++) {
    const id = fureurEnAttente.shift()!;
    const idx = state.players.findIndex(p => p.board.some(c => c.instanceId === id));
    if (idx === -1) continue;
    const proprietaire = state.players[idx];
    const adverse = state.players[idx === 0 ? 1 : 0];
    const creature = proprietaire.board.find(c => c.instanceId === id)!;
    if (creature.currentHealth <= 0 || creature.fureurActive || !hasKw(creature, "fureur")) continue;
    runFureurChain(creature, adverse.board, adverse.hero, `__hero_${idx === 0 ? 1 : 0}__`, null, state);
    settleDeathsBothSides(proprietaire, adverse);
    recalculateAuras(proprietaire, adverse);
    checkWinCondition(state);
  }
  fureurEnAttente = [];
}

/** Clone d'entrée de handler. Identique au `deepClone` qu'il remplace (les
 *  pools de cartes sont écartés : volumineux, immuables, relus du state
 *  d'origine), mais publie en plus le plateau cloné dans `currentBoardPlayers`.
 *  C'est le seul point où cette référence est posée — elle pointe donc toujours
 *  sur les objets RÉELLEMENT mutés par l'action en cours. */
/** ÉQUIPER un objet en jeu sur une créature alliée, contre son `equip_cost`.
 *
 *  Sert aussi au DÉPLACEMENT : équiper un objet déjà porté le détache de sa
 *  créature actuelle. Un seul point de code pour les deux gestes, parce que
 *  c'est un seul geste — poser le lien ailleurs.
 *
 *  Refusé, et pourquoi :
 *   - hors de son tour, ou objet/cible introuvables → le geste n'existe pas ;
 *   - cible qui porte DÉJÀ un autre objet → la règle est « un par créature », et
 *     remplacer en silence ferait disparaître une carte payée ;
 *   - cible qui porte DÉJÀ cet objet-ci → le mana serait débité pour rien ;
 *   - mana insuffisant.
 *
 *  Chaque refus rend l'état d'ORIGINE : rien n'est débité, rien ne bouge. */
function equipItem(state: GameState, action: import("./types").EquipItemAction): GameState {
  const newState = cloneStateForAction(state);
  const player = newState.players[newState.currentPlayerIndex];
  const opponent = newState.players[newState.currentPlayerIndex === 0 ? 1 : 0];

  const item = objetsDe(player).find(o => o.instanceId === action.itemInstanceId);
  if (!item) return state;
  const cible = player.board.find(c => c.instanceId === action.targetInstanceId);
  if (!cible) return state;

  // Deux objets par créature au plus (MAX_OBJETS_PAR_UNITE) — et pas le même objet
  // sur le même porteur, simple gaspillage de mana refusé lui aussi.
  if (!peutRecevoirObjet(player, cible, item)) return state;

  const cout = getEquipCost(item.card);
  if (player.mana < cout) return state;

  player.mana -= cout;
  item.equippedToInstanceId = cible.instanceId;
  // Greffe les capacités et applique le bonus de stats. AVANT les effets « à
  // l'équipement » ci-dessous : ceux-ci peuvent lire le porteur, qui doit déjà
  // être dans son état équipé.
  recalculateAuras(player, opponent);

  // L'équipement ne DÉCLENCHE rien. Les effets « à l'arrivée en jeu » d'un
  // objet partent à sa POSE (cf. la branche objet de `playCard`), pas ici :
  // arriver en jeu et s'équiper sont deux moments distincts, et les confondre
  // rendait l'effet rejouable à chaque déplacement.
  //
  // Ce que l'équipement fait, il le fait par le recalcul ci-dessus : le bonus de
  // stats et les capacités transférées suivent le lien, sans se redéclencher.

  newState.lastAction = action;
  return newState;
}

/** SACRIFIER un objet en jeu : il part au cimetière, gratuitement.
 *
 *  Le seul moyen, dans tout le jeu, de faire partir un objet du plateau — rien
 *  ne peut ni l'attaquer ni le détruire. Sans cette action, un joueur qui pose
 *  trois objets s'ampute définitivement de trois places, contre lui-même et
 *  sans recours.
 *
 *  Le porteur perd son bonus au recalcul qui suit, et le plancher à 1 PV du
 *  différentiel garantit que ce retrait ne le tue pas. */
function sacrificeItem(state: GameState, action: import("./types").SacrificeItemAction): GameState {
  const newState = cloneStateForAction(state);
  const player = newState.players[newState.currentPlayerIndex];
  const opponent = newState.players[newState.currentPlayerIndex === 0 ? 1 : 0];

  const restants = objetsDe(player);
  const item = restants.find(o => o.instanceId === action.itemInstanceId);
  if (!item) return state;

  detruireObjet(player, opponent, item.instanceId);

  newState.lastAction = action;
  return newState;
}

/** TRANSFORMATION — `source` DEVIENT la carte `cibleId`.
 *
 *  Sur le plateau : transformation SUR PLACE — la même instance (même
 *  instanceId, donc objets équipés et références de combat intacts) prend les
 *  stats pleines de la nouvelle carte ; dégâts, bonus et capacités gagnées sont
 *  perdus ; l'état d'attaque (engagée, mal d'invocation, attaques restantes)
 *  est conservé. Aucun effet d'entrée en jeu : elle change de forme, elle
 *  n'arrive pas.
 *
 *  Au cimetière (déclencheur « mort ») : elle en sort sous sa nouvelle forme,
 *  PV pleins, et ne peut pas attaquer avant son prochain tour (Traque exceptée).
 *
 *  La forme d'origine est mémorisée UNE fois (`??=`) : une chaîne A → B → C
 *  reste A à l'origine. « Une seule fois » découle de la carte elle-même — la
 *  forme B ne porte plus la Transformation de A. */
function transformer(source: CardInstance, owner: PlayerState, opponent: PlayerState, cibleId: number | undefined): void {
  if (cibleId == null) return;
  const cible = viviersParId(currentCardPools.allianceCardPool, currentCardPools.allSpellsPool).get(cibleId);
  if (!cible || cible.card_type !== "creature") {
    console.warn(`[engine] Transformation : carte cible ${cibleId} introuvable ou non-créature pour « ${source.card.name} ».`);
    return;
  }
  const surPlateau = owner.board.includes(source);
  const auCimetiere = !surPlateau && owner.graveyard.includes(source);
  if (!surPlateau && !auCimetiere) return;
  if (auCimetiere && !placeLibreUnite(owner)) return;

  const origine = source.formeOrigine ?? source.card;
  const neuve = createCardInstance(cible);
  const etatDeTour = surPlateau
    ? {
        hasAttacked: source.hasAttacked,
        attacksRemaining: source.attacksRemaining,
        hasSummoningSickness: source.hasSummoningSickness,
        tapped: source.tapped,
        targetsAttackedThisTurn: source.targetsAttackedThisTurn,
      }
    : {};
  const identite = {
    instanceId: source.instanceId,
    originalOwnerId: source.originalOwnerId,
    trueOwnerId: source.trueOwnerId,
  };
  Object.assign(source, neuve, identite, etatDeTour, { formeOrigine: origine });
  if (auCimetiere) {
    owner.graveyard = owner.graveyard.filter(g => g !== source);
    source.hasSummoningSickness = !source.card.keywords.includes("charge");
    owner.board.push(source);
  }
  recalculateAuras(owner, opponent);
}

/** Rend leur forme d'origine aux instances transformées qui ne sont plus sur le
 *  plateau (main, deck, cimetière, éveil). Même identité, stats d'origine
 *  pleines — les bonus de la forme transformée ne la suivent pas. */
/** ESPIONNAGE : toute la main de `victime` est révélée à son adversaire. Un
 *  instantané — une carte piochée ensuite reste cachée. Le joueur qui espionne
 *  n'apparaît pas : avec deux joueurs, c'est toujours l'autre. */
function espionner(victime: PlayerState): void {
  for (const c of victime.hand) c.revelee = true;
}

/** ESPIONNAGE : une carte n'est révélée que TANT QU'ELLE EST EN MAIN. Balayage
 *  unique en fin d'action (comme `restaurerFormesDOrigine`) plutôt qu'à chacun
 *  des dizaines de chemins qui font quitter la main : une carte jouée,
 *  défaussée, suspendue en Éveil ou remélangée perd sa révélation, et revient
 *  donc cachée si elle repasse en main lors d'une action ULTÉRIEURE. Limite
 *  assumée : une carte qui sort et rentre dans la MÊME action garde sa marque. */
function oublierRevelationsHorsMain(state: GameState): void {
  for (const p of state.players) {
    const zones = [p.board, p.deck, p.graveyard, p.items ?? [], (p.eveil ?? []).map(e => e.instance)];
    for (const zone of zones) for (const inst of zone) if (inst.revelee) delete inst.revelee;
  }
}

function restaurerFormesDOrigine(state: GameState): void {
  for (const p of state.players) {
    const zones = [p.hand, p.deck, p.graveyard, ...(p.eveil ?? []).map(e => [e.instance])];
    for (const zone of zones) {
      for (const inst of zone) {
        if (!inst.formeOrigine) continue;
        const origine = inst.formeOrigine;
        const neuve = createCardInstance(origine);
        Object.assign(inst, neuve, {
          instanceId: inst.instanceId,
          diedOnTurn: inst.diedOnTurn,
          cycleEternelAutoPlay: inst.cycleEternelAutoPlay,
          originalOwnerId: inst.originalOwnerId,
          trueOwnerId: inst.trueOwnerId,
        });
        delete inst.formeOrigine;
      }
    }
  }
}

/** INVOCATION d'OBJET — un objet aléatoire, du vivier de Trésor (communs de
 *  l'alignement de la carte OU neutres, alignement lu sur l'objet), au coût
 *  EXACT X — ou de A à X sous « ? » — posé sur la table, non équipé, sans ses
 *  effets d'arrivée, comme une créature invoquée. Tirage par la RNG partagée
 *  (on est dans applyAction : identique chez les deux clients). */
function resolveInvocationObjet(
  owner: PlayerState,
  sourceCard: Card,
  x: number,
  filter: ComposedPoolFilter | undefined,
  plafond: boolean,
  minX?: number,
): void {
  if (!placeLibreObjet(owner)) return;
  const libre = coutLibre(x);
  const aligne = alignementDeLaCarte(sourceCard);
  const tranche = aligne === "bon" || aligne === "maléfique";
  const plancher = plancherAleatoire(minX, x);
  const candidats = (currentCardPools.allianceCardPool ?? []).filter(c =>
    c.card_type === "item"
    && c.rarity === "Commune"
    && (libre || (plafond ? c.mana_cost >= plancher && c.mana_cost <= x : c.mana_cost === x))
    && matchesPoolFilter(c, { ...(filter ?? {}), cardType: "item" })
    && (!tranche || [aligne, "neutre"].includes(alignementDeLaCarte(c) ?? "")));
  if (candidats.length === 0) {
    console.warn(`[engine] Invocation d'objet : aucun objet au coût ${plafond ? `${plancher} à ${x}` : x} pour « ${sourceCard.name} ».`);
    return;
  }
  const choisi = candidats[Math.floor(rng() * candidats.length)];
  owner.items = [...objetsDe(owner), createCardInstance(choisi)];
}

/** MAÎTRE D'ARME — `porteur` s'équipe de TOUS les objets en jeu de son
 *  contrôleur, sans payer leur coût d'équipement, y compris ceux que portaient
 *  ses autres créatures (qui perdent aussitôt bonus et capacités transférées,
 *  le lien étant la seule source de vérité). Sans effet si le porteur n'est
 *  plus sur le plateau : un déclencheur tardif ne l'équipe pas au cimetière. */
function equiperMaitreDArme(porteur: CardInstance, owner: PlayerState, opponent: PlayerState): void {
  if (!owner.board.includes(porteur)) return;
  // Places libres : MAX_OBJETS_PAR_UNITE moins ce qu'il porte déjà. Plein, il ne
  // prend rien (règle d'auteur : aucun remplacement).
  let places = MAX_OBJETS_PAR_UNITE - objetsPortesPar(owner, porteur.instanceId).length;
  if (places <= 0) return;
  // Les objets les PLUS CHERS d'abord ; à coût égal, au hasard — `rng()` semé,
  // donc le même tirage sur les deux clients. Un objet pris à une autre créature
  // la quitte, comme avant.
  const restants = objetsDe(owner).filter(o => o.equippedToInstanceId !== porteur.instanceId);
  let change = false;
  while (places > 0 && restants.length > 0) {
    const coutMax = Math.max(...restants.map(o => o.card.mana_cost));
    const exaequo = restants.filter(o => o.card.mana_cost === coutMax);
    const choisi = exaequo.length === 1 ? exaequo[0] : exaequo[Math.floor(rng() * exaequo.length)];
    choisi.equippedToInstanceId = porteur.instanceId;
    restants.splice(restants.indexOf(choisi), 1);
    places--;
    change = true;
  }
  if (change) recalculateAuras(owner, opponent);
}

/** Retire un OBJET de la table, quel que soit son camp, vers le cimetière de
 *  son propriétaire. Point unique du sacrifice (gratuit, par son propriétaire)
 *  et d'Exécution (action ciblée). Rend `false` si l'id n'est pas un objet en
 *  jeu — l'appelant n'a donc pas à savoir d'avance ce qu'il vise. */
function detruireObjet(a: PlayerState, b: PlayerState, itemInstanceId: string): boolean {
  return deplacerObjet(a, b, itemInstanceId, "cimetiere");
}

/** Objet EN JEU (sur la table de l'un des deux camps), avec son propriétaire. */
function trouverObjet(a: PlayerState, b: PlayerState, itemInstanceId: string): { proprio: PlayerState; item: CardInstance } | null {
  for (const p of [a, b]) {
    const item = objetsDe(p).find(o => o.instanceId === itemInstanceId);
    if (item) return { proprio: p, item };
  }
  return null;
}

/** Fait QUITTER LA TABLE un objet, vers le cimetière (Exécution, sacrifice), la
 *  main (Remontée, renvoi composé) ou le dessous du deck (Retour différé) de son
 *  propriétaire. Le lien d'équipement est effacé avant le départ, et le porteur
 *  perd aussitôt bonus et capacités transférées. `false` si l'id n'est pas un
 *  objet en jeu — l'appelant retombe alors sur son chemin « créature ». Main
 *  pleine : l'objet part au cimetière, comme une carte qui déborde. */
function deplacerObjet(a: PlayerState, b: PlayerState, itemInstanceId: string, vers: "cimetiere" | "main" | "deck"): boolean {
  const trouve = trouverObjet(a, b, itemInstanceId);
  if (!trouve) return false;
  const { proprio, item } = trouve;
  proprio.items = objetsDe(proprio).filter(o => o !== item);
  item.equippedToInstanceId = null;
  if (vers === "main" && proprio.hand.length < MAX_HAND_SIZE) proprio.hand.push(item);
  else if (vers === "deck") proprio.deck.push(item);
  else proprio.graveyard.push(item);
  recalculateAuras(a, b);
  return true;
}

/** SILENCE sur un objet : ses mots-clés et capacités disparaissent (son porteur
 *  les perd), ses caractéristiques — bonus d'ATK/PV, coût d'équipement —
 *  restent. `false` si l'id n'est pas un objet en jeu. */
function silencierObjet(a: PlayerState, b: PlayerState, itemInstanceId: string): boolean {
  const trouve = trouverObjet(a, b, itemInstanceId);
  if (!trouve) return false;
  const { item } = trouve;
  item.card = { ...item.card, keywords: [], keyword_instances: null, capabilities: null };
  recalculateAuras(a, b);
  return true;
}

/** Effet composé appliqué à un OBJET en jeu. Seuls les contenus qui ont un
 *  sens sur un objet agissent ; les autres sont sans effet. */
function appliquerComposeAObjet(
  composed: import("./types").ComposedEffect,
  item: CardInstance,
  x: number,
  y: number,
  owner: PlayerState,
  opponent: PlayerState,
): void {
  switch (composed.content) {
    case "buff":
      // L'objet DONNE plus : son bonus grandit, définitivement. Le porteur en
      // profite au recalcul, et tout porteur suivant aussi.
      item.card = { ...item.card, attack: (item.card.attack ?? 0) + x, health: (item.card.health ?? 0) + y };
      recalculateAuras(owner, opponent);
      return;
    case "bounce": deplacerObjet(owner, opponent, item.instanceId, "main"); return;
    case "retour_differe": deplacerObjet(owner, opponent, item.instanceId, "deck"); return;
    case "silence": silencierObjet(owner, opponent, item.instanceId); return;
    default: return;
  }
}

function cloneStateForAction(state: GameState): GameState {
  // `animationCheckpoints` : la file de l'action PRÉCÉDENTE, écartée elle aussi.
  // Chaque frontière porte un état entier ; la recopier ici la glissait dans
  // les instantanés de l'action en cours (cf. markAnimationCheckpoint), qui
  // emboîtaient alors ceux d'avant, eux-mêmes porteurs des leurs… L'état
  // doublait à chaque action à deux frontières, jusqu'à ne plus pouvoir être
  // cloné (« Invalid string length » en fin de tour, vu en simulation).
  const next = deepClone({ ...state, allianceCardPool: undefined, allSpellsPool: undefined, mutationPool: undefined, linkedCardPool: undefined, animationCheckpoints: undefined } as GameState);
  // Les VIVIERS sont écartés du clonage — ils pèsent des milliers de cartes et
  // ne changent jamais — puis RÉ-ATTACHÉS ICI, par référence.
  //
  // Ce ré-attachement était à la charge de chaque appelant, et c'était un piège
  // à retardement : `equip_item` et `sacrifice_item`, écrits sans lui, rendaient
  // un état SANS vivier. La perte était définitive (chaque action relit l'état
  // précédent) et parfaitement SILENCIEUSE — Sélection, Invocation, Faveur et
  // Déchainement cessaient tous de produire quoi que ce soit, sans une erreur.
  // Signalé en partie : « sélection magique ne fonctionne plus », puis « les
  // invocations non plus ».
  //
  // Le faire ici plutôt que chez l'appelant rend l'oubli IMPOSSIBLE. Les
  // ré-attachements explicites qui subsistent chez les appelants historiques
  // sont désormais redondants, et inoffensifs.
  next.allianceCardPool = state.allianceCardPool;
  next.allSpellsPool = state.allSpellsPool;
  next.mutationPool = state.mutationPool;
  next.linkedCardPool = state.linkedCardPool;
  currentBoardPlayers = next.players;
  currentActionState = next;
  return next;
}

/** Camp dont le cimetière est visé par Incinération.
 *
 *  La cible désigne un CAMP, pas une carte : on vise une unité, un héros, ou
 *  n'importe quelle carte du cimetière convoité — et c'est le cimetière du camp
 *  ainsi désigné qui est recyclé. Ça évite d'inventer un type de ciblage
 *  « cimetière adverse » que le moteur ne connaît pas, tout en laissant le choix
 *  des deux camps demandé par la règle.
 *
 *  Le clic DANS le cimetière est le geste que les joueurs tentent d'eux-mêmes
 *  (« je ne peux pas cibler la carte ») : cliquer un héros pour recycler une pile
 *  de cartes ne va pas de soi. Sans cette lecture, un id de cimetière tombait
 *  dans le repli et frappait l'adversaire — donc l'inverse de l'intention quand
 *  on visait sa PROPRE pile.
 *
 *  Sans cible exploitable, on vise l'ADVERSAIRE : c'est l'usage offensif, et le
 *  repli le moins surprenant pour un effet non ciblé (sort relancé, mode mort). */
function incinerationVictim(
  targetId: string | undefined,
  controller: PlayerState,
  other: PlayerState,
): PlayerState {
  if (!targetId) return other;
  if (targetId === "friendly_hero") return controller;
  if (targetId === "enemy_hero") return other;
  if (findCreatureOnBoard(controller, targetId)) return controller;
  if (findCreatureOnBoard(other, targetId)) return other;
  return graveyardOwnerOf(targetId, controller, other) ?? other;
}

/** INCINÉRATION X — renvoie X cartes prises AU HASARD dans le cimetière de
 *  `victim` sous SON deck, dans un ordre lui aussi aléatoire.
 *
 *  Le tirage passe par `rng()` (flux partagé et sérialisé dans l'état) et non
 *  par un PRNG local : contrairement aux offres de Sélection, cet effet est
 *  résolu DANS `applyAction`, donc les deux clients consomment la même graine
 *  au même moment. */
function resolveIncineration(victim: PlayerState, x: number): void {
  if (x <= 0 || victim.graveyard.length === 0) return;
  const count = Math.min(x, victim.graveyard.length);
  const picked: CardInstance[] = [];
  for (let i = 0; i < count; i++) {
    const idx = Math.floor(rng() * victim.graveyard.length);
    picked.push(victim.graveyard.splice(idx, 1)[0]);
  }
  // Les cartes recyclées repartent « neuves » : sans cette remise à zéro, une
  // créature repiochée traînerait ses dégâts et ses bonus de la partie d'avant.
  for (const inst of picked) returnInstanceToPlay(inst);
  victim.deck.push(...shuffleArray(picked));
}

/** ENTERREMENT X — les X premières cartes du deck de `victim` passent, du
 *  dessus vers le bas, dans son cimetière. Chaque carte MANQUANTE (deck trop
 *  court) inflige la fatigue au héros visé, comme une pioche à vide — arbitrage
 *  de l'auteur : Enterrement est un vrai plan de victoire.
 *
 *  Aucun effet à l'arrivée : la carte n'était pas en jeu (pas de râle). Les
 *  marqueurs d'invocation automatique tombent : une copie d'Infestation ou une
 *  carte de Cycle éternel enterrée n'est jamais invoquée. */
function resolveEnterrement(victim: PlayerState, x: number): void {
  if (x <= 0) return;
  const enterrees: CardInstance[] = [];
  for (let i = 0; i < x; i++) {
    const carte = victim.deck.shift();
    if (!carte) {
      victim.fatigueDamage++;
      dealDamageToHero(victim.hero, victim.fatigueDamage, null, victim);
      continue;
    }
    carte.cycleEternelAutoPlay = false;
    carte.infestationAutoSummon = false;
    victim.graveyard.push(carte);
    enterrees.push(carte);
  }
  if (enterrees.length > 0) enterrementSink.push({ ownerId: victim.id, cards: enterrees.map(c => c.card) });
}

/** Camp propriétaire du CIMETIÈRE où se trouve `id`.
 *
 *  `incinerationVictim` ne sait lire que le plateau et les sentinelles de héros :
 *  une cible désignée dans un cimetière lui est invisible et retombait sur son
 *  repli « adversaire ». */
function graveyardOwnerOf(
  id: string | undefined,
  a: PlayerState,
  b: PlayerState,
): PlayerState | null {
  if (!id) return null;
  if (a.graveyard.some(c => c.instanceId === id)) return a;
  if (b.graveyard.some(c => c.instanceId === id)) return b;
  return null;
}

/** INCINÉRATION X, forme DÉSIGNÉE — renvoie sous le deck les cartes que le
 *  joueur a lui-même cliquées dans le cimetière, et elles seules.
 *
 *  Aucun complément au hasard si le joueur en désigne moins que X : c'est la
 *  convention déjà retenue pour les autres contenus à cibles multiples (une
 *  désignation partielle vaut renoncement, pas tirage). L'ordre d'arrivée sous
 *  le deck reste mélangé pour ne pas divulguer l'ordre des clics. */
function resolveIncinerationChosen(
  victim: PlayerState,
  ids: string[],
  x: number,
): void {
  if (x <= 0) return;
  const picked: CardInstance[] = [];
  for (const id of ids.slice(0, x)) {
    const idx = victim.graveyard.findIndex(c => c.instanceId === id);
    if (idx >= 0) picked.push(victim.graveyard.splice(idx, 1)[0]);
  }
  if (picked.length === 0) return;
  for (const inst of picked) returnInstanceToPlay(inst);
  victim.deck.push(...shuffleArray(picked));
}

/** RETOUR DIFFÉRÉ — place l'unité ciblée sous le deck de son PROPRIÉTAIRE.
 *
 *  Même parenté que Remontée (dont il reprend les règles de ciblage et
 *  l'immunité Transcendance côté sort), mais la destination est le dessous du
 *  deck et non la main : le propriétaire la reverra, beaucoup plus tard. */
function resolveRetourDiffere(
  targetInstanceId: string | undefined,
  sourceInstanceId: string | null,
  controller: PlayerState,
  other: PlayerState,
  sourceIsSpell = false,
  // Même contrat que resolveRemontee : false pour une désignation NON ciblée.
  targeted = true,
  // Retour différé X : coût maximum de la créature ou de l'objet renvoyé
  // (vide ⇒ tout coût). Vaut pour la cible désignée comme pour le tirage.
  coutMax?: number,
): void {
  if (targetInstanceId && !idSousPlafond(targetInstanceId, coutMax, controller, other)) return;
  // OBJET ciblé : sous le deck de son propriétaire.
  if (targetInstanceId && deplacerObjet(controller, other, targetInstanceId, "deck")) return;
  let target: CardInstance | undefined;
  if (targetInstanceId) {
    const cand = findCreatureOnBoard(controller, targetInstanceId)
      ?? findCreatureOnBoard(other, targetInstanceId);
    if (cand && canBeRemonteed(cand, sourceInstanceId, sourceIsSpell, targeted)) target = cand;
  } else {
    // Sans cible explicite (sort relancé, mode attaque) : tirage au sort, comme
    // Remontée — le flux synchrone ne peut pas ouvrir de picker.
    const pool = [...controller.board, ...other.board]
      .filter(c => canBeRemonteed(c, sourceInstanceId, sourceIsSpell))
      .filter(c => respecteCoutMax(c.card, coutMax));
    if (pool.length > 0) target = pool[Math.floor(rng() * pool.length)];
  }
  if (!target) return;

  const holder = controller.board.includes(target) ? controller : other;
  holder.board = holder.board.filter(c => c !== target);
  // Propriétaire d'origine lu AVANT returnInstanceToPlay, qui efface trueOwnerId
  // (une unité volée par Domination retourne dans SON deck, pas celui du voleur).
  const owner = target.trueOwnerId
    ? ([controller, other].find(p => p.id === target!.trueOwnerId) ?? holder)
    : holder;
  returnInstanceToPlay(target);
  target.instanceId = generateInstanceId();
  owner.deck.push(target);
}

/** Ce sort porte-t-il BOOMERANG ?
 *
 *  Lu sur `spell_keywords`, comme les autres modificateurs globaux du sort
 *  (Précision, Touché mortel) : ce n'est pas un effet à résoudre, mais une
 *  propriété de la carte. */
function spellHasBoomerang(card: Card): boolean {
  return (card.spell_keywords ?? []).some(kw => kw.id === "boomerang");
}

/** BOOMERANG — le sort résolu est remélangé dans le deck de son lanceur.
 *
 *  Position tirée par `rng()`, le flux SÉRIALISÉ dans l'état : les deux clients
 *  consomment la même graine au même moment, donc obtiennent la même position.
 *  Un `Math.random()` local désynchroniserait la partie.
 *
 *  `splice` à un index de 0 à `deck.length` inclus : la borne haute autorise le
 *  fond du deck, qu'un `% deck.length` aurait exclu.
 *
 *  AUCUNE remise à zéro de l'instance, contrairement aux retours en main de
 *  créature (`returnInstanceToPlay`) : un sort n'a jamais été en jeu, il n'a donc
 *  ni dégâts ni états de tour à purger. Et sa `manaCostReduction` doit SURVIVRE —
 *  Préincanter la promet « de façon permanente », l'effacer au passage
 *  contredirait la carte. */
function resolveBoomerang(player: PlayerState, spell: CardInstance): void {
  const idx = Math.floor(rng() * (player.deck.length + 1));
  player.deck.splice(idx, 0, spell);
}

// ─── APPRENTISSAGE ──────────────────────────────────────────────────────────

/** Les sorts de la main, seuls candidats à l'apprentissage. Source UNIQUE du
 *  picker côté client et du tirage au sort côté moteur : deux listes séparées
 *  finiraient par diverger, et le joueur désignerait alors un sort que le
 *  moteur ne connaît pas. */
export function handSpellsFor(
  player: PlayerState,
  maxCost?: number,
  // L'apprenante encore EN MAIN (picker ouvert avant de la poser) : le moteur,
  // lui, jugera une fois qu'elle sera en jeu. Si elle porte elle-même
  // Canalisation, l'offre doit déjà la compter — sinon le joueur ne se verrait
  // pas proposer une action que le moteur accepterait.
  arrivante?: CardInstance,
): CardInstance[] {
  // RÈGLE DU COÛT AFFICHÉ (arbitrage de l'auteur, 2026-12-14) : un plafond de
  // coût se juge sur le coût que la carte affiche LÀ OÙ ELLE SE TROUVE. En
  // main, c'est le coût réduit (Concentration, Canalisation) — celui que le
  // joueur lit et paierait. Partout ailleurs (cimetière, deck, plateau,
  // viviers), aucune réduction ne s'applique : `respecteCoutMax` y lit le coût
  // imprimé. Jugé UNE fois, à l'apprentissage ; rien n'est revérifié ensuite.
  const vu = arrivante && !player.board.includes(arrivante)
    ? { ...player, board: [...player.board, arrivante] }
    : player;
  return player.hand.filter(c => c.card.card_type === "spell"
    && respecteCoutMax({ mana_cost: effectiveManaCost(c, vu) }, maxCost));
}

/** APPRENTISSAGE X — coût imprimé maximal du sort apprenable ; 0 ⇒ tout coût
 *  (convention `coutLibre`), comparé au coût AFFICHÉ en main (cf.
 *  `handSpellsFor`). Lu sur N'IMPORTE QUELLE capacité Apprentissage de
 *  la carte, quel que soit son déclencheur : une créature n'en porte qu'une, et
 *  le store doit lire le même X que le moteur sans connaître le mode qui a
 *  déclenché l'apprentissage. Repli sur un X conféré (`grantedKeywordX`). */
export function apprentissageMaxCost(source: Pick<CardInstance, "card"> & Partial<Pick<CardInstance, "grantedKeywordX">>): number {
  const cap = getCapabilities(source.card).find(c => c.abilityId === "apprentissage" && c.params?.x != null);
  return cap?.params?.x ?? source.grantedKeywordX?.["apprentissage"] ?? 0;
}

/** APPRENTISSAGE — retire un sort de la main et le mémorise sur `source`.
 *
 *  `spellInstanceId` absent ⇒ personne n'a pu désigner (attaque, tour adverse) :
 *  on tire au sort avec la RNG semée, comme Divination hors invocation.
 *
 *  ⚠️ CONTRAT RNG : aucune consommation quand il n'y a rien à apprendre (déjà un
 *  sort mémorisé, ou aucun sort en main). Le golden engine-regression reste donc
 *  immobile — sa bibliothèque synthétique ne porte pas la capacité. */
function resolveApprentissage(
  source: CardInstance,
  owner: PlayerState,
  spellInstanceId?: string,
): void {
  // Un seul sort, DÉFINITIF : un second déclenchement ne redemande rien.
  if (source.apprentissageSpell) return;
  const candidats = handSpellsFor(owner, apprentissageMaxCost(source));
  if (candidats.length === 0) return;
  const choisi = (spellInstanceId
    ? candidats.find(c => c.instanceId === spellInstanceId)
    : undefined) ?? (spellInstanceId ? undefined : candidats[Math.floor(rng() * candidats.length)]);
  // Désignation fournie mais introuvable (main désynchronisée, action forgée) :
  // on ne se rabat PAS sur un tirage — cela consommerait un `rng()` chez un
  // seul des deux clients et décalerait leurs flux pour le reste de la partie.
  if (!choisi) return;
  owner.hand = owner.hand.filter(c => c.instanceId !== choisi.instanceId);
  source.apprentissageSpell = choisi;
}

/** Nombre de cartes que Présage révèle. Figé (arbitrage de l'auteur) : la montée
 *  en puissance vient de la PRÉPARATION du deck, pas d'un paramètre.
 *  Exporté : le store découpe la même tranche pour alimenter la modale, et les
 *  deux découpes DOIVENT coïncider — l'index cliqué désigne sinon une autre
 *  carte que celle que ce résolveur retire du deck. */
export const PRESAGE_REVEAL_COUNT = 3;

/** CREUSER X — regarde les X cartes du DESSOUS du deck et en remonte une sur le
 *  dessus ; les autres retournent au fond dans leur ordre initial.
 *
 *  `choiceIndex` indexe la tranche révélée (du haut de la liste affichée vers
 *  le bas), pas le deck : deux exemplaires d'une même carte restent donc
 *  distinguables, là où un id de carte serait ambigu. */
/** DIVINATION — révèle les 3 premières cartes du deck ; la carte désignée
 *  reste sur le dessus, les autres passent au fond dans leur ordre.
 *
 *  `choiceIndex` indexe la tranche révélée (0 = carte du sommet). `undefined`
 *  ⇒ personne n'a pu choisir (déclencheur hors invocation, sort relancé) : on
 *  désigne au hasard avec la RNG semée, donc à l'identique des deux côtés.
 *  Point de résolution UNIQUE des quatre chemins (entrée en jeu, tap, sort,
 *  déclencheur curé), qui dupliquaient chacun la même boucle. */
function resolveDivination(player: PlayerState, choiceIndex: number | undefined): void {
  if (player.deck.length === 0) return;
  const n = Math.min(3, player.deck.length);
  const idx = choiceIndex != null ? choiceIndex : Math.floor(rng() * n);
  player.deck = deckAfterDivination(player.deck, idx);
}

/** DIVINATION — le deck RÉSULTANT, sans mutation : la carte révélée d'indice
 *  `choiceIndex` reste dessus, les autres révélées passent au fond dans leur
 *  ordre. PURE et exportée : le client s'en sert pour construire la modale
 *  SUIVANTE (Présage, Creuser…) sur le deck tel que le moteur le laissera —
 *  sans quoi un Présage enchaîné après une Divination montrait les trois cartes
 *  d'AVANT le remontage, et l'index désigné visait une autre carte. Une seule
 *  source pour les deux côtés. */
export function deckAfterDivination<T>(deck: readonly T[], choiceIndex: number): T[] {
  if (deck.length === 0) return [...deck];
  const n = Math.min(3, deck.length);
  const top = deck.slice(0, n);
  const idx = Math.min(Math.max(0, choiceIndex), n - 1);
  return [top[idx], ...deck.slice(n), ...top.filter((_, i) => i !== idx)];
}

function resolveCreuser(player: PlayerState, x: number, choiceIndex: number | undefined): void {
  player.deck = deckAfterCreuser(player.deck, x, choiceIndex ?? 0);
}

/** CREUSER X — le deck RÉSULTANT, sans mutation : la carte du fond d'indice
 *  `choiceIndex` (dans l'ordre où le picker les montre, cf. getCreuserCards)
 *  passe sur le dessus, les autres restent au fond. Même contrat et même raison
 *  d'être que `deckAfterDivination`. */
export function deckAfterCreuser<T>(deck: readonly T[], x: number, choiceIndex: number): T[] {
  if (x <= 0 || deck.length === 0) return [...deck];
  const count = Math.min(x, deck.length);
  const bottom = deck.slice(deck.length - count);
  const idx = Math.min(Math.max(0, choiceIndex), count - 1);
  return [bottom[idx], ...deck.slice(0, deck.length - count), ...bottom.filter((_, i) => i !== idx)];
}

/** PRÉSAGE — révèle les 3 premières cartes du deck ; le joueur en désigne une,
 *  et si c'est bien celle qui était au SOMMET elle part dans sa main. Puis tout
 *  retourne au deck, qui est remélangé en entier.
 *
 *  `choiceIndex` indexe le deck dans son ORDRE RÉEL. Le mélange que voit le
 *  joueur est un habillage purement CLIENT : seul le contrôleur voit la modale,
 *  et l'action diffusée ne porte que cet index réel. La permutation n'a donc
 *  jamais besoin d'être partagée entre les deux clients — elle ne touche ni
 *  `rngState`, ni le hash de synchro, ni ce résolveur.
 *
 *  `undefined` ⇒ personne n'a pu choisir (attaque, pioche, tour adverse) : on
 *  désigne au hasard avec la RNG semée, comme Divination hors invocation.
 *
 *  ⚠️ CONTRAT RNG : deck vide ⇒ on sort AVANT toute consommation. Sinon le coût
 *  est de `deck.length - 1` appels pour le mélange, plus 1 pour la désignation
 *  automatique. Tout se passe dans applyAction, donc à l'identique des deux
 *  côtés. */
function resolvePresage(player: PlayerState, choiceIndex: number | undefined): void {
  if (player.deck.length === 0) return;
  const revealed = player.deck.splice(0, Math.min(PRESAGE_REVEAL_COUNT, player.deck.length));
  const idx = choiceIndex != null
    ? Math.min(Math.max(0, choiceIndex), revealed.length - 1)
    : Math.floor(rng() * revealed.length);
  // La carte du dessus est, par construction, celle d'indice 0 de la tranche.
  // Main pleine : la carte reste dans le deck plutôt que de disparaître — même
  // garde que Traque du destin.
  if (idx === 0 && player.hand.length < MAX_HAND_SIZE) {
    player.hand.push(revealed.shift()!);
  }
  player.deck.push(...revealed);
  player.deck = shuffleArray(player.deck);
}

/** TRAQUE DU DESTIN — révèle les `x` cartes du dessus, en ajoute une en main,
 *  replace les autres dessous dans un ordre aléatoire.
 *
 *  `choiceIndex` indexe la tranche révélée (0 = sommet) ; `undefined` ⇒
 *  personne n'a pu choisir, désignation au hasard (RNG semée). Main pleine :
 *  rien n'est pris, les cartes révélées passent quand même dessous. */
function resolveTraqueDuDestin(player: PlayerState, x: number, choiceIndex: number | undefined): void {
  if (player.deck.length === 0) return;
  const revealed = player.deck.splice(0, Math.min(x, player.deck.length));
  if (player.hand.length < MAX_HAND_SIZE) {
    const idx = choiceIndex != null
      ? Math.min(Math.max(0, choiceIndex), revealed.length - 1)
      : Math.floor(rng() * revealed.length);
    player.hand.push(revealed[idx]);
    revealed.splice(idx, 1);
  }
  // shuffleArray rend une COPIE : l'ancien code l'appelait sans lire le
  // résultat, et les cartes repassaient dessous dans leur ordre d'origine.
  player.deck.push(...shuffleArray(revealed));
}

/** DÉVORATION — détruit l'unité ciblée ; la source absorbe définitivement son
 *  ATK et ses PV.
 *
 *  Les stats absorbées sont les stats COURANTES de la victime (buffs compris) :
 *  c'est ce que le joueur voit sur la carte au moment de dévorer. */
function resolveDevoration(
  source: CardInstance,
  targetInstanceId: string | undefined,
  controller: PlayerState,
  other: PlayerState,
  // Dévoration X : coût maximum de la victime ; vide ⇒ tout coût. Sous la
  // portée « toutes », chaque unité est jugée une à une.
  coutMax?: number,
): void {
  let target: CardInstance | undefined;
  if (targetInstanceId) {
    target = findCreatureOnBoard(controller, targetInstanceId)
      ?? findCreatureOnBoard(other, targetInstanceId);
    // Cible trop chère : rien ne se passe (ni mort, ni gain).
    if (target && !respecteCoutMax(target.card, coutMax)) return;
  } else {
    // Repli sans cible désignée (râle d'agonie, attaque, tour adverse) : ENNEMIS
    // uniquement. Le joueur peut CHOISIR de dévorer son propre allié — sacrifier
    // une grosse unité pour en gonfler une autre est une option légitime — mais
    // un tirage au sort qui mange son propre camp n'est jamais voulu, et c'est
    // ce que faisait le pool à deux plateaux.
    const pool = other.board.filter(c => c !== source && c.currentHealth > 0)
      .filter(c => respecteCoutMax(c.card, coutMax));
    if (pool.length > 0) target = pool[Math.floor(rng() * pool.length)];
  }
  // On ne se dévore pas soi-même : le gain serait absurde et la source mourrait.
  if (!target || target === source) return;

  const atk = target.currentAttack, pv = target.currentHealth;
  // La victime meurt par mise à 0 des PV : elle passe donc par le traitement de
  // mort normal (râles d'agonie compris), au lieu d'être escamotée du plateau.
  // Mais elle est DÉVORÉE : son corps ne rejoint pas le cimetière, il quitte la
  // partie (cf. cleanDeadCreatures).
  target.currentHealth = 0;
  target.devoree = true;
  absorberDevoration(source, atk, pv);
}

/** La source absorbe définitivement les stats de sa victime. */
function absorberDevoration(source: CardInstance, atk: number, pv: number): void {
  const gainedAtk = Math.max(0, atk);
  const gainedHp = Math.max(0, pv);
  // Bonus SUIVIS, puis report immédiat sur les stats courantes. Le champ dédié
  // est indispensable : recalculateAuras rebâtit currentAttack depuis la base
  // et effacerait un simple `+=`, et persistentStats le rejoue lors des
  // changements de zone — c'est ce qui rend le gain réellement définitif.
  source.devorationATKBonus += gainedAtk;
  source.devorationPVBonus += gainedHp;
  source.currentAttack += gainedAtk;
  source.maxHealth += gainedHp;
  source.currentHealth += gainedHp;
}

/** Alimente le compteur d'Épargne d'un joueur, écrêté à MAX_EPARGNE.
 *
 *  `null` (jamais déclenchée) devient un nombre au premier appel : c'est ce
 *  passage qui fait APPARAÎTRE le compteur à l'écran, définitivement. Il ne
 *  redeviendra jamais `null`, même une fois dépensé.
 *
 *  Point d'entrée UNIQUE des trois chemins (mot-clé de créature, mot-clé de
 *  sort, effet composé) pour que l'écrêtage et la règle d'apparition ne
 *  puissent pas diverger entre eux. */
function addEpargne(player: PlayerState, x: number): void {
  if (x <= 0) return;
  player.epargne = Math.min(MAX_EPARGNE, (player.epargne ?? 0) + x);
}

/** Alimente le compteur de Foi, écrêté à MAX_FOI. Mêmes règles d'apparition et
 *  d'unicité d'entrée que `addEpargne` — les deux compteurs sont indépendants. */
function addFoi(player: PlayerState, x: number): void {
  if (x <= 0) return;
  player.foi = Math.min(MAX_FOI, (player.foi ?? 0) + x);
}

/** Alimente le compteur de Conquête, écrêté au palier MAX_CONQUETE. Le surplus
 *  est perdu en silence : une Conquête 2 sur un compteur à 2 le porte à 3, pas
 *  à 4 — un compteur bloqué au palier attend que le joueur déclenche sa
 *  découverte, il n'accumule rien au-delà. */
function addConquete(player: PlayerState, x: number): void {
  if (x <= 0) return;
  player.conquete = Math.min(MAX_CONQUETE, (player.conquete ?? 0) + x);
}

/** INVENTION : ajoute une pièce à la machine du joueur (cf. machine.ts).
 *  Point d'entrée UNIQUE des trois chemins (mot-clé de créature à l'invocation,
 *  mot-clé de sort, déclencheurs curés). La machine apparaît à la première
 *  Invention et ne redevient jamais `null`. */
function addInvention(player: PlayerState, part: InventionPart): void {
  player.machine = appliquerInvention(player.machine, part);
}

/** Pièce de machine portée par une instance de mot-clé Invention (forme
 *  créature) : `x`/`y` = +ATQ/+PV, `grant*` = capacité ajoutée. */
function partDInstance(inst: KeywordInstance): InventionPart {
  return {
    attack: inst.x ?? 0, health: inst.y ?? 0,
    grantAbilityId: inst.grantAbilityId, grantX: inst.grantX, grantY: inst.grantY, grantMode: inst.grantMode,
  };
}

/** Alimente le compteur d'Exploration et RÈGLE ses paliers sur-le-champ.
 *
 *  Seul des quatre compteurs à n'avoir ni plafond ni dépense : chaque palier
 *  EXPLORATION_PALIER franchi fait piocher une carte et est retranché, le reste
 *  étant conservé (2 + 2 ⇒ une pioche, compteur à 1 ; 0 + 7 ⇒ deux pioches,
 *  compteur à 1). C'est une VRAIE pioche — `drawCard` : fatigue sur deck vide,
 *  défausse sur main pleine, déclencheur « à la pioche » de la carte tirée.
 *
 *  Le compteur est écrit AVANT la première pioche, et non après la boucle : une
 *  carte tirée peut porter « à la pioche : Exploration X » et rappeler cette
 *  fonction, qui doit alors lire un compteur à jour. La chaîne est bornée par
 *  la garde de ré-entrance de `triggerOnDraw`.
 *
 *  Point d'entrée UNIQUE des trois chemins (mot-clé de créature, mot-clé de
 *  sort, effet composé), comme `addEpargne`. */
function addExploration(player: PlayerState, x: number): void {
  if (x <= 0) return;
  const total = (player.exploration ?? 0) + x;
  const draws = Math.floor(total / EXPLORATION_PALIER);
  player.exploration = total % EXPLORATION_PALIER;
  explorationSink.push({ ownerId: player.id, amount: x, draws });
  for (let i = 0; i < draws; i++) drawCard(player);
}

/** Retrouve le contrôleur d'une instance dans l'état en cours de mutation.
 *  Le cimetière est inclus : un râle d'agonie (Maléfice, Carnage) est résolu
 *  alors que sa créature source y a DÉJÀ été déplacée. */
function findControllerOf(inst: CardInstance): PlayerState | undefined {
  return currentBoardPlayers.find(
    p => p.board.some(c => c.instanceId === inst.instanceId)
      || p.graveyard.some(c => c.instanceId === inst.instanceId)
  );
}

/** Drain de vie, centralisé : toute source qui BLESSE réellement une entité
 *  adverse soigne le héros de son contrôleur du montant réellement infligé.
 *
 *  Centralisé plutôt que réparti sur chaque capacité — même choix que Riposte —
 *  parce que le texte du mot-clé (« Soigne votre héros des dégâts infligés »)
 *  n'a jamais restreint au combat, alors que l'implémentation, elle, ne vivait
 *  que dans le flux d'attaque : Impact, Souffle de feu, Tempête, Carnage,
 *  Cataclysme et Maléfice ne soignaient rien.
 *
 *  Restriction au camp ADVERSE : sans elle, le coût de Douleur (la créature
 *  blesse SON propre héros à l'invocation) se rembourserait tout seul, et
 *  Cataclysme / Maléfice, qui frappent aussi les alliés, soigneraient pour les
 *  dégâts infligés à son propre camp. */
function applyLifesteal(
  source: CardInstance | import("./types").HeroState | null | undefined,
  victim: CardInstance | import("./types").HeroState,
  dealt: number,
): void {
  if (!source || dealt <= 0) return;
  // Un héros ne porte pas de mot-clé de créature.
  if (!("instanceId" in source)) return;
  if (source === victim) return;
  if (!hasKw(source, "drain_de_vie")) return;

  const owner = findControllerOf(source);
  if (!owner) return;
  if ("instanceId" in victim) {
    if (owner.board.some(c => c.instanceId === victim.instanceId)) return;
  } else if (owner.hero === victim) {
    return;
  }
  soignerHeros(owner.hero, dealt);
  noterDeclenchement("drain_de_vie", cleCreature(source));
}

// `source` = ce qui inflige les dégâts. Optionnel : les sources sans agresseur
// (fatigue, effets qui écrivent directement les PV) ne le passent pas et ne
// déclenchent donc pas Drain de vie.
function dealDamageToHero(
  hero: import("./types").HeroState,
  damage: number,
  source?: CardInstance | import("./types").HeroState | null,
  // Joueur RESPONSABLE des dégâts, quand ce peut être celui du héros touché :
  // lanceur d'une action, contrôleur d'un effet, joueur en fatigue. Sert au
  // seul Serment du sang (blessure de soi). Absent aux sites où la source est
  // forcément adverse — attaque, Riposte, Maléfice… — qui ne déclenchent donc
  // jamais.
  auteur?: PlayerState | null,
) {
  if (damage <= 0) return;
  // Seuil de colère, versant héros. Pas de garde `fromSpell` ici : cette
  // fonction n'en prend pas, et le compteur n'est non nul QUE pendant la
  // résolution d'un sort — les 28 autres sites d'appel (fatigue, Douleur,
  // Persécution, combat) sont hors de cette fenêtre.
  // Un râle d'agonie déclenché par le sort ne peut pas le voler non plus : les
  // morts ne sont réglées qu'aux frontières d'effet (settleSpellDeaths), donc
  // les dégâts du sort ont déjà consommé le bonus quand le râle part.
  if (wrathPending > 0) damage += consumeWrathBonus();
  if (hero.armor > 0) {
    if (hero.armor >= damage) {
      hero.armor -= damage;
      // Intégralement absorbé : aucun dégât infligé, donc rien à drainer.
      return;
    } else {
      damage -= hero.armor;
      hero.armor = 0;
    }
  }
  hero.hp -= damage;
  applyLifesteal(source, hero, damage);
  // Des PV ont réellement été perdus (une armure qui absorbe tout est sortie
  // plus haut) : si le joueur s'est blessé lui-même, ses Serments répondent.
  if (auteur && auteur.hero === hero) noterBlessureDeSoi(auteur);
}

// ─── Serment du sang X ───────────────────────────────────────────────────────
//
// +X/+X PERMANENT à chaque BLESSURE que son contrôleur inflige à son propre
// héros, quel que soit le nombre de points : dégâts de ses propres cartes
// (`auteur` de dealDamageToHero), coût en vie, Lien du sang, fatigue. Plateau
// seulement — une unité en main n'a aucune capacité active. Aucune limite : un
// effet qui frappe trois fois déclenche trois fois.
//
// UN SEUL point d'entrée, parce que la perte de PV n'en a pas : deux écritures
// directes de `hero.hp` (coût en vie, Lien du sang) contournent
// dealDamageToHero. Un nouveau chemin d'auto-blessure doit appeler ceci.
//
// X : instance de la carte, puis don (`grantedKeywordX`), puis 1.
function noterBlessureDeSoi(joueur: PlayerState): void {
  for (const unite of joueur.board) {
    if (unite.currentHealth <= 0 || !hasKw(unite, "serment_du_sang")) continue;
    const propre = getKwX(unite, "serment_du_sang", undefined, 0);
    const x = propre > 0 ? propre : (unite.grantedKeywordX["serment_du_sang"] ?? 1);
    if (x <= 0) continue;
    noterDeclenchement("serment_du_sang", cleSourceCourante(unite));
    applyRenforcementSelf(unite, x, x);
  }
}

// `source` = ce qui inflige les dégâts (unité OU héros). Optionnel : les sources
// sans agresseur vivant (poison, fatigue, effets qui écrivent directement les PV)
// ne le passent pas et ne déclenchent donc pas Riposte.
function dealDamageToCreature(
  creature: CardInstance,
  damage: number,
  ignoreDR = false,
  isSpellDamage = false,
  source?: CardInstance | import("./types").HeroState | null,
  // Transcendance = immunité aux SORTS uniquement. `isSpellDamage` sert aussi à
  // marquer les dégâts « non-combat » (capacités de créature composées, Maléfice,
  // Carnage…) pour qu'ils ignorent Indestructible/Armure — mais ceux-là NE sont
  // PAS des sorts et ne doivent donc pas être bloqués par Transcendance. Ce
  // drapeau distingue la vraie source-sort. undefined ⇒ on retombe sur
  // isSpellDamage (compat : les vrais sorts passent déjà isSpellDamage=true).
  fromSpell?: boolean,
  // Dégâts d'un VRAI échange de combat (attaque + riposte du défenseur, ou
  // assaut Fureur). Volontairement plus étroit que `!isSpellDamage` : les
  // capacités de créature (Souffle de feu, Carnage, Maléfice, Piétinement…)
  // ne sont ni des sorts ni du combat, et ne doivent donc pas nourrir Gloire.
  // Seuls les sites d'appel du flux d'attaque passent `true`.
  isCombatDamage = false,
  // Nombre de COUPS que représente `damage` : 2 pour le coup d'une attaquante
  // à Dégâts doublés (un seul paquet doublé). Seule Éthérée le lit — son
  // plafond vaut 1 dégât PAR COUP.
  coups = 1,
) {
  dernierDegatNet = 0;
  if (damage <= 0) return;

  // Seuil de colère : le premier paquet de dégâts DU SORT emporte le bonus.
  // Garde `(fromSpell ?? isSpellDamage)`, le même idiome que Transcendance juste
  // en dessous : les dégâts de sort passent `isSpellDamage: true` sans préciser
  // `fromSpell`, tandis que les capacités de créature qui empruntent le canal
  // « sort » pour percer Armure/Indestructible (Carnage, Maléfice) passent
  // `fromSpell: false` — elles sont donc exclues, comme voulu.
  if ((fromSpell ?? isSpellDamage) && wrathPending > 0) {
    damage += consumeWrathBonus();
  }

  // EN MAIN, une unité n'a AUCUNE capacité active (règle de l'auteur,
  // 2026-11-01) : ni Transcendance, ni Indestructible, ni Bouclier, ni
  // Résistance, ni Armure, ni Gloire, ni Blessure. Les dégâts tombent tels
  // quels ; à 0 PV, le balayage des morts l'envoie au cimetière (cf.
  // cleanDeadCreatures). Test POSITIF sur la main : si les joueurs en cours
  // ne sont pas publiés, on retombe sur le chemin normal plutôt que de
  // supposer la carte hors jeu.
  if (currentBoardPlayers.some(p => p.hand.includes(creature))) {
    creature.currentHealth -= damage;
    damageLedgerSink.push({ targetInstanceId: creature.instanceId, amount: damage });
    if (creature.currentHealth > 0 && isLethalTouch(source, isSpellDamage)) creature.currentHealth = 0;
    return;
  }

  // Transcendance: immunité totale aux sorts (y compris zone), mais pas aux
  // capacités de créatures.
  if (hasKw(creature, "transcendance") && (fromSpell ?? isSpellDamage)) {
    return;
  }

  // Indestructible: ne subit aucun dégât de combat (sauf sorts)
  if (hasKw(creature, "indestructible") && !isSpellDamage) {
    return;
  }

  // Bouclier (Divine Shield) absorbs first hit — Précision bypasses it
  if (creature.hasDivineShield && !ignoreDR) {
    creature.hasDivineShield = false;
    noterDeclenchement("divine_shield", cleCreature(creature));
    return;
  }

  // ÉTHÉRÉE (1/2) — les dégâts des ACTIONS qu'elle subit sont doublés. Même
  // lecture de « vraie source-sort » que Transcendance : les capacités de
  // créature qui empruntent le canal « sort » (`fromSpell: false`) ne sont pas
  // doublées. Placé après les immunités (un Bouclier absorbe le coup entier,
  // doublé ou non) et avant Résistance / Armure. Précision n'y change rien :
  // c'est une contrepartie, pas une protection.
  const etheree = hasKw(creature, "etheree");
  if (etheree && (fromSpell ?? isSpellDamage)) damage *= 2;

  // Damage reduction (unless attacker has Precision)
  if (!ignoreDR) {
    if (hasKw(creature, "resistance")) {
      const resXVals = parseXValuesFromEffectText(creature.card.effect_text);
      const resAmount =
        resXVals["resistance"] ?? creature.grantedKeywordX["resistance"] ?? 1;
      damage = Math.max(1, damage - resAmount);
    }
    // Armure: réduit de moitié les dégâts de combat (arrondi au supérieur), pas les sorts
    if (hasKw(creature, "armure") && !isSpellDamage) {
      damage = Math.ceil(damage / 2);
    }
    // ÉTHÉRÉE (2/2) — jamais plus de 1 dégât PAR COUP en combat : attaque
    // reçue, riposte encaissée quand elle attaque, assaut de Fureur. Précision
    // perce ce plafond comme elle perce Bouclier, Résistance et Armure (d'où sa
    // place dans ce bloc). Les capacités de créature ne sont ni plafonnées ni
    // doublées.
    if (etheree && isCombatDamage) damage = Math.min(damage, Math.max(1, coups));
  }

  if (damage <= 0) return;
  const pvAvantCoup = creature.currentHealth;
  creature.currentHealth -= damage;
  dernierDegatNet = damage;
  damageLedgerSink.push({ targetInstanceId: creature.instanceId, amount: damage });
  // Blessure : PV réellement perdus, toutes immunités et réductions passées.
  noteWound(creature, woundOriginOf(source));
  // Pacte du Démon : le coup ENTIER (net des réductions, sans plafond aux PV
  // restants) est reporté sur le Démon lié en main.
  reporterAuPacte(creature, damage, currentBoardPlayers.find(p => p.board.includes(creature)));

  // Touché mortel : la blessure est mortelle quels que soient les PV restants.
  // Placé APRÈS toutes les immunités et réductions — un Bouclier qui absorbe
  // tout, une Transcendance ou un Indestructible sortent plus haut sans dégât,
  // donc sans mort : il faut avoir été RÉELLEMENT blessé.
  if (creature.currentHealth > 0 && isLethalTouch(source, isSpellDamage)) {
    creature.currentHealth = 0;
  }

  // PIÉTINEMENT porté par une ACTION : le surplus (au-delà des PV restants de
  // l'unité) passe au héros de celle-ci. Même règle qu'en combat — dégâts NETS
  // (un Bouclier qui absorbe tout est sorti plus haut : pas de surplus), et
  // rien sur une unité déjà à terre. Unités ENNEMIES du lanceur seulement : une
  // action qui frappe les deux camps ne blesse pas son propre héros. Vrais
  // dégâts d'action uniquement (même garde que Transcendance), donc pas un
  // râle d'agonie parti pendant la résolution.
  if (trampleSpellCasterId != null && (fromSpell ?? isSpellDamage) && pvAvantCoup > 0 && creature.currentHealth < 0) {
    const proprietaire = currentBoardPlayers.find(p => p.board.includes(creature));
    if (proprietaire && proprietaire.id !== trampleSpellCasterId) {
      noterDeclenchement("pietinement", `s:${trampleSpellCasterId}`);
      dealDamageToHero(proprietaire.hero, -creature.currentHealth);
    }
  }

  // PARALYSIE : « les unités qu'elle blesse » — TOUS les dégâts infligés par une
  // créature qui la porte, pas seulement le combat : Tempête en fin de tour,
  // Cataclysme, Souffle de feu, Carnage, Riposte, effet composé de dégâts… Vu en
  // partie : une Tisseuse (Paralysie + Tempête 2 fin de tour) blessait sans
  // paralyser, l'état n'étant posé que dans le flux d'attaque. Ici, au point de
  // passage unique, après réductions et immunités (une blessure RÉELLE) et sur
  // une cible SURVIVANTE ; jamais sur elle-même (Cataclysme touche son camp).
  if (creature.currentHealth > 0 && source && "instanceId" in source && source !== creature) {
    if (hasKw(source, "paralysie")) { paralyser(creature, 1); noterDeclenchement("paralysie", cleCreature(source)); }
    // POISON : même règle — « les unités blessées » par une créature qui le
    // porte, quel que soit le chemin des dégâts, pas seulement le combat.
    if (hasKw(source, "poison")) { creature.isPoisoned = true; noterDeclenchement("poison", cleCreature(source)); }
  }

  // Riposte X : dès que cette unité subit RÉELLEMENT des dégâts (on est passé
  // après Bouclier / Résistance / Armure / immunités), elle renvoie X dégâts à
  // la source de l'attaque — unité ou héros — quelle que soit son origine
  // (combat, sort, zone, râle d'agonie…). La contre-riposte est infligée SANS
  // source, donc elle ne peut pas re-déclencher une riposte : pas de boucle
  // riposte↔riposte. On ne se riposte jamais soi-même.
  if (source && source !== creature && hasKw(creature, "riposte") && creature.riposteX > 0) {
    noterDeclenchement("riposte", cleCreature(creature));
    if ("instanceId" in source) {
      // Contre-riposte infligée SANS source (pas de boucle riposte↔riposte) —
      // mais pour Blessure le coupable est bien cette créature-ci, la même
      // source que son attaque : on le dit par le contexte.
      withDamageOrigin({ key: `c:${creature.instanceId}`, instanceId: creature.instanceId }, () =>
        dealDamageToCreature(source, creature.riposteX));
    } else {
      dealDamageToHero(source, creature.riposteX, creature);
    }
  }

  // FUREUR hors combat : « après avoir subi des dégâts » — une action, une
  // capacité, un râle d'agonie la réveillent comme une attaque reçue. Le flux
  // de combat lance sa chaîne lui-même ; ici on ne fait que NOTER l'unité
  // blessée et survivante : sa chaîne d'assauts part à la fin de l'action
  // (cf. resoudreFureursEnAttente), une fois l'effet en cours entièrement résolu.
  if (!isCombatDamage && creature.currentHealth > 0 && !creature.fureurActive && hasKw(creature, "fureur")
    && !fureurEnAttente.includes(creature.instanceId)) {
    fureurEnAttente.push(creature.instanceId);
  }

  // LIAISON DE VIE : « partage les dégâts subis avec le héros adverse ». Tout
  // dégât RÉELLEMENT subi (après Bouclier / Résistance / Armure / immunités),
  // d'où qu'il vienne : attaque reçue, riposte encaissée en attaquant, sort,
  // capacité, zone. Avant, seul le cas « elle est attaquée » comptait, avec
  // l'ATK brute de l'attaquant : la capacité semblait ne rien faire dès que la
  // créature attaquait elle-même ou prenait un sort, et blessait le héros même
  // quand un Bouclier avait tout absorbé. Uniquement en jeu (plateau).
  if (hasKw(creature, "liaison_de_vie")) {
    const proprietaire = currentBoardPlayers.find(p => p.board.includes(creature));
    const adverse = proprietaire && currentBoardPlayers.find(p => p !== proprietaire);
    if (adverse) dealDamageToHero(adverse.hero, damage, creature);
    if (adverse) noterDeclenchement("liaison_de_vie", cleCreature(creature));
  }

  // Drain de vie : après toutes les réductions et la soustraction des PV, on
  // soigne du montant RÉELLEMENT infligé. Un Bouclier divin qui absorbe tout,
  // une Transcendance ou un Indestructible sortent plus haut sans dégât — donc
  // sans soin. Placé en dernier pour que `damage` soit la valeur nette.
  applyLifesteal(source, creature, damage);
}

// ============================================================
// DEATH PROCESSING
// ============================================================

/** Une unité de `alliance` de ce joueur est-elle morte DÉVORÉE ce tour ? Elle
 *  n'est pas au cimetière : c'est la seule trace de sa mort. */
function allieDevoreCeTour(player: PlayerState, alliance: string): boolean {
  return (player.mortsHorsCimetiere ?? []).some(m => m.turn === currentTurnNumber && m.alliance === alliance);
}

function cleanDeadCreatures(player: PlayerState): CardInstance[] {
  const dead: CardInstance[] = [];
  const alive: CardInstance[] = [];

  for (const c of player.board) {
    if (c.currentHealth <= 0) {
      // Stamp the death turn so on-play triggers like Instinct de meute
      // can ask "did any same-alliance ally die during the current turn?".
      c.diedOnTurn = currentTurnNumber;
      // APPRENTISSAGE : le sort mémorisé est PERDU avec elle. Effacé ici plutôt
      // que laissé traîner sur l'instance du cimetière — sinon la carte y
      // afficherait une pastille pour un sort qui n'existe plus, et un effet de
      // remise en jeu le ressusciterait.
      c.apprentissageSpell = undefined;
      dead.push(c);
    } else {
      alive.push(c);
    }
  }

  player.board = alive;
  for (const d of dead) { delete d.synergieAbilityId; delete d.synergieSourcesThisTurn; delete d.neutralisationTurnsLeft; delete d.neutralisationComposeIds; }
  // DÉVORÉES : mortes (elles restent dans `dead`, leurs effets « à la mort »
  // se déclenchent) mais RETIRÉES DE LA PARTIE — rien à ramener du cimetière.
  // On garde la trace de la mort pour « un allié est mort ce tour » (Instinct
  // de meute), qui sinon ne lit que le cimetière.
  const devorees = dead.filter(d => d.devoree);
  if (devorees.length > 0) {
    player.mortsHorsCimetiere = [
      ...(player.mortsHorsCimetiere ?? []).filter(m => m.turn === currentTurnNumber),
      ...devorees.map(d => ({ turn: currentTurnNumber, alliance: d.card.alliance ?? null })),
    ];
  }
  player.graveyard.push(...dead.filter(d => !d.devoree));

  // UNITÉS TUÉES EN MAIN (dégâts d'un effet qui vise la main) : elles partent
  // au cimetière, SANS rien déclencher — en main, une unité n'a aucune
  // capacité active (ni râle, ni Résurrection, ni Seconde vie). D'où leur
  // absence de `dead`, que les appelants passent à processDeathTriggers. Vu en
  // partie : un Sipahi touché en main par Salve dans la Brume (−1 PV) restait
  // jouable, se payait 4 mana et mourait à l'arrivée.
  const mortesEnMain = player.hand.filter(c => c.card.card_type === "creature" && c.currentHealth <= 0);
  if (mortesEnMain.length > 0) {
    player.hand = player.hand.filter(c => !mortesEnMain.includes(c));
    player.graveyard.push(...mortesEnMain);
  }
  return dead;
}

// Déclencheur "retour en main" : quand une créature revient en main (renvoi
// depuis le plateau, Rappel/Résurrection depuis le cimetière), exécute les
// effets de ses mots-clés réglés sur le mode "return". Même patron que la
// boucle on-death de processDeathTriggers. À n'appeler que lorsque la créature
// atteint effectivement la main (le mode "return" perd son sens sinon).
function triggerReturnToHand(ci: CardInstance, owner: PlayerState, opponent: PlayerState) {
  if (ci.card.card_type !== "creature") return;
  for (const inst of ci.card.keyword_instances ?? []) {
    if (inst.mode === "return") {
      resolveCuratedKeywordEffect(inst.id, inst.x ?? 1, ci, owner, opponent, undefined, inst);
    }
  }
  // Emblèmes qui guettent le retour en main, puis effets composés de la carte.
  fireEmblemsForEvent("on_return", owner, opponent);
  runComposedCapsForCard(ci.card, "on_return", ci, owner, opponent);

  // Règle générale : si un effet de retour (ex. auto-debuff d'Ombre
  // Insaisissable) a réduit la PV permanente à ≤0, la créature meurt pour de
  // bon — retirée de la main, envoyée au cimetière. On NE re-déclenche PAS
  // on_death (sinon boucle infinie self-bounce) : elle part silencieusement.
  // C'est le pendant « en main » des death-checks (cleanDeadCreatures) du
  // plateau, pour que la mort à 0 PV soit uniforme partout.
  if (persistentStats(ci).health <= 0 && owner.hand.includes(ci)) {
    owner.hand = owner.hand.filter(x => x !== ci);
    owner.graveyard.push(ci);
  }
}

// ── Remontée ──
// Une unité est « remontable » si elle n'est pas la source, pas Ancré, et
// ciblable (ni Invisible, ni Transcendance, ni Ombre non révélée).
// `sourceIsSpell` : Transcendance n'immunise que les sorts. Un renvoi en main
// (Remontée) déclenché par une capacité de créature peut donc viser une unité
// transcendante ; seul un sort la respecte. Défaut true (compat sûre).
// `targeted` : l'unité est-elle DÉSIGNÉE (au choix, ou tirage qui tient lieu de
// choix) ? Invisible et Ombre non révélée sont des protections de CIBLAGE — « ne
// peut être ciblée » — pas des immunités : un effet composé « au hasard » ou
// « toutes » ne cible personne, il les atteint (Les Vents Renversent la
// Bataille : 3 unités ennemies au hasard, toutes dans l'ombre → aucune ne
// partait, en silence). Ancré (immunité au renvoi) et Transcendance (immunité
// aux sorts) tiennent dans tous les cas.
function canBeRemonteed(c: CardInstance, sourceInstanceId: string | null, sourceIsSpell = true, targeted = true): boolean {
  return c.instanceId !== sourceInstanceId
    && !hasKw(c, "ancre")
    && (!sourceIsSpell || !hasKw(c, "transcendance"))
    && (!targeted || (!hasKw(c, "invisible") && !(hasKw(c, "ombre") && !c.ombreRevealed)));
}

// Auto-renvoi à la mort, exprimé par le modèle COMPOSÉ : une capacité « bounce » sur on_death
// ciblant la créature elle-même (entity "self") = « quand je meurs, je remonte
// en main » (cf. Ombre Insaisissable). Le chemin composé générique ne sait pas
// la résoudre (la source est déjà au cimetière et resolveRemontee exclut la
// source → no-op), d'où ce repérage explicite pour la router vers l'auto-renvoi.
function hasComposedSelfBounceOnDeath(c: CardInstance): boolean {
  return getCapabilities(c.card).some(cap =>
    cap.trigger === "on_death"
    && cap.composed?.content === "bounce"
    && cap.composed?.target?.entity === "self");
}

// La créature morte doit-elle se renvoyer ELLE-MÊME en main ?
//
// UNIQUEMENT via le modèle composé (bounce + entity "self" + on_death), qui
// dit explicitement « c'est MOI que je renvoie » — cf. Lame Revenante, Ombre
// Insaisissable. Le mot-clé curé `remontee` en mode mort, lui, signifie « à ma
// mort, je renvoie une créature CIBLÉE » : il ouvre un sélecteur
// (KW_PROMPTS.remontee, deferredKwTargetIds) et se résout au hasard quand la
// modale ne peut pas s'ouvrir.
//
// Les deux intentions partageaient ce test, et l'auto-renvoi passant en
// premier, il retirait la dépouille du cimetière avant que le sélecteur ne soit
// proposé : le Ronin Dévoué se remontait systématiquement lui-même au lieu de
// remonter la créature visée.
function wantsSelfReturnOnDeath(c: CardInstance): boolean {
  return hasComposedSelfBounceOnDeath(c);
}

// Auto-renvoi en main d'une créature morte porteuse d'une remontée/bounce en
// mode mort. La dépouille a transité par le cimetière (pour les comptages
// « morts ce tour » + triggers mort des autres) ; on l'en retire et on la
// pousse dans la main de son propriétaire d'origine, bonus permanents conservés
// (returnInstanceToPlay), soin complet. Comme Résurrection / Cycle éternel.
// Main pleine → la dépouille reste au cimetière (repli standard).
function returnDeadCreatureToHand(c: CardInstance, owner: PlayerState, enemy: PlayerState): void {
  // Propriétaire d'origine (trueOwnerId) à lire AVANT returnInstanceToPlay,
  // qui le remet à null. Sinon, détenteur courant du cimetière (owner).
  const realOwner = c.trueOwnerId
    ? ([owner, enemy].find(p => p.id === c.trueOwnerId) ?? owner)
    : owner;
  const realOwnerOpp = realOwner === owner ? enemy : owner;
  returnInstanceToPlay(c);
  c.instanceId = generateInstanceId();
  owner.graveyard = owner.graveyard.filter(g => g !== c);
  if (realOwner.hand.length < MAX_HAND_SIZE) {
    realOwner.hand.push(c);
    triggerReturnToHand(c, realOwner, realOwnerOpp);
  } else {
    realOwner.graveyard.push(c);
  }
}

// Cibles valides de Remontée (les 2 plateaux, hors source / Ancré / non-ciblable).
// Exporté pour l'UI (sélecteur du déclencheur interactif en attente).
export function remonteeTargetIds(controller: PlayerState, other: PlayerState, sourceInstanceId: string | null, sourceIsSpell = false): string[] {
  return [...controller.board, ...other.board]
    .filter(c => canBeRemonteed(c, sourceInstanceId, sourceIsSpell))
    .map(c => c.instanceId);
}

// Renvoie une unité du plateau dans la main de son propriétaire d'origine
// (trueOwnerId), sinon du contrôleur actuel. Cible explicite (invocation / tap /
// sort) ; en l'absence de cible (mort / retour), tirage aléatoire parmi les
// unités valides. Aucune cible valide → no-op (fizzle).
function resolveRemontee(
  targetInstanceId: string | undefined,
  sourceInstanceId: string | null,
  controller: PlayerState,
  other: PlayerState,
  // Transcendance n'immunise que des sorts : par défaut (capacité de créature)
  // une unité transcendante est renvoyable. Les sorts passent sourceIsSpell=true.
  sourceIsSpell = false,
  // false ⇒ l'unité vient d'une désignation NON ciblée (composé au hasard /
  // toutes) : les protections de ciblage ne jouent pas (cf. canBeRemonteed).
  targeted = true,
): void {
  // OBJET ciblé : il quitte la table pour la main de son propriétaire.
  if (targetInstanceId && deplacerObjet(controller, other, targetInstanceId, "main")) return;
  const sourceId = sourceInstanceId;
  let target: CardInstance | undefined;
  if (targetInstanceId) {
    const cand = findCreatureOnBoard(controller, targetInstanceId)
      ?? findCreatureOnBoard(other, targetInstanceId);
    if (cand && canBeRemonteed(cand, sourceId, sourceIsSpell, targeted)) target = cand;
  } else {
    const pool = [...controller.board, ...other.board].filter(c => canBeRemonteed(c, sourceId, sourceIsSpell));
    if (pool.length > 0) target = pool[Math.floor(rng() * pool.length)];
  }
  if (!target) return;
  moveBoardUnitToOwnerHand(target, controller, other);
}

/** REMONTÉE X — renvoie jusqu'à X unités. `ids` : les cibles DÉSIGNÉES par le
 *  joueur (une par créneau) ; elles sont renvoyées d'abord, puis le reste est
 *  complété AU HASARD jusqu'à X. Une Remontée déclenchée sans interlocuteur
 *  (mort hors choix, attaque, action relancée) part donc avec `ids` vide et
 *  tire ses X cibles ; une activation ou un choix différé, qui ne savent
 *  désigner qu'UNE cible, la prennent puis tirent les X − 1 autres.
 *
 *  Une cible désignée mais invalide COMPTE (pas de tirage de remplacement) :
 *  avec X = 1 et une cible, aucun appel à la RNG — les parties d'avant le X se
 *  rejouent à l'identique. */
function resolveRemonteeMultiple(
  ids: (string | undefined)[],
  x: number,
  sourceInstanceId: string | null,
  controller: PlayerState,
  other: PlayerState,
  sourceIsSpell = false,
): void {
  const n = Math.max(1, x);
  const designees = [...new Set(ids.filter((id): id is string => !!id))].slice(0, n);
  for (const id of designees) resolveRemontee(id, sourceInstanceId, controller, other, sourceIsSpell, true);
  for (let k = designees.length; k < n; k++) resolveRemontee(undefined, sourceInstanceId, controller, other, sourceIsSpell);
}

/** Cibles désignées EN PLUS de la première par une Remontée X à l'attaque : le
 *  résolveur curé ne transporte qu'une cible, les autres voyagent ici le temps
 *  de l'appel. */
let remonteeCiblesAttaque: string[] = [];

/** Créneaux de cibles d'une Remontée X d'ACTION : `kw_i`, puis `kw_i:1`,
 *  `kw_i:2`… (jamais « # », réservé aux créneaux composés). */
function creneauxRemontee(slot: string, x: number): string[] {
  return Array.from({ length: Math.max(1, x) }, (_, k) => (k === 0 ? slot : `${slot}:${k}`));
}
/** Clé de `targetMap` des cibles d'une Remontée X d'ENTRÉE EN JEU (créature). */
export const REMONTEE_CHOIX_UID = "kw:remontee";

/** Retire une unité du PLATEAU et la met dans la main de son propriétaire
 *  d'origine. Cœur commun de Remontée (cible désignée ou tirée) et de
 *  l'auto-renvoi `entity: "self"` — les deux ne diffèrent que par le CHOIX de la
 *  cible, jamais par le déplacement lui-même. */
function moveBoardUnitToOwnerHand(
  target: CardInstance,
  controller: PlayerState,
  other: PlayerState,
): void {
  const holder = controller.board.includes(target) ? controller : other;
  holder.board = holder.board.filter(c => c !== target);

  // Propriétaire d'origine (trueOwnerId), sinon le détenteur actuel. À lire
  // AVANT returnInstanceToPlay, qui remet trueOwnerId à null.
  const owner = target.trueOwnerId
    ? ([controller, other].find(p => p.id === target.trueOwnerId) ?? holder)
    : holder;
  const ownerOpponent = owner === controller ? other : controller;

  // Retour en main en CONSERVANT les bonus permanents accumulés (au lieu d'un
  // reset à la base) ; soin complet, états de tour réinitialisés, vol annulé.
  returnInstanceToPlay(target);

  if (owner.hand.length < MAX_HAND_SIZE) {
    owner.hand.push(target);
    triggerReturnToHand(target, owner, ownerOpponent);
  } else {
    owner.graveyard.push(target);
  }
}

/** AUTO-RENVOI depuis le plateau : « Se renvoie en main » (`bounce` + `entity:
 *  "self"`), pour tout déclencheur autre que la mort.
 *
 *  Ne passe PAS par `resolveRemontee`, qui exclurait la cible : `canBeRemonteed`
 *  écarte la source, ainsi qu'Ombre non révélée, Invisible et Transcendance. Ces
 *  garde-fous répondent à la question « une AUTRE carte peut-elle me viser ? »,
 *  qui n'a aucun sens quand la carte se vise elle-même — et la Louve kiptchake
 *  les cumulait (Ombre + auto-renvoi), donc échouait deux fois.
 *
 *  Ancré reste respecté : la capacité dit « je me renvoie », Ancré dit « je ne
 *  quitte pas le plateau » ; c'est la seule des cinq conditions qui porte sur le
 *  déplacement lui-même et non sur le ciblage par autrui. */
function resolveSelfBounce(
  self: CardInstance,
  controller: PlayerState,
  other: PlayerState,
): void {
  if (hasKw(self, "ancre")) return;
  if (!controller.board.includes(self) && !other.board.includes(self)) return;
  moveBoardUnitToOwnerHand(self, controller, other);
}

// Sacrifice démoniaque X : répartit X réductions de -1 mana parmi les Démons
// de la main du joueur. Chaque point est attribué à un Démon tiré aléatoirement
// (RNG seedé) PARMI ceux encore réductibles (coût effectif > 1), ce qui garantit
// qu'aucun Démon ne passe sous 1 mana et qu'aucun point n'est gaspillé tant
// qu'il reste à réduire. S'il n'y a plus de Démon réductible, le surplus de
// points est perdu. La réduction est permanente (persiste en main via
// manaCostReduction jusqu'à ce que le Démon soit joué).
function distributeDemonCostReductions(player: PlayerState, x: number) {
  for (let i = 0; i < x; i++) {
    const reducible = player.hand.filter(
      (c) =>
        hasRace(c.card, "Démons") &&
        Math.max(0, getTokenManaCost(c.card) - (c.manaCostReduction ?? 0)) > 1,
    );
    if (reducible.length === 0) break;
    const target = reducible[Math.floor(rng() * reducible.length)];
    target.manaCostReduction = (target.manaCostReduction ?? 0) + 1;
  }
}

// ============================================================
// EFFECT STACK (LIFO) — résolution unifiée des déclencheurs
// ============================================================
// Pile d'effets LIFO unifiée (cf. plan maître). Les frames sont des données JSON
// pures (créatures réf. par instanceId, joueurs par id) pour survivre au
// deepClone et au snapshot multijoueur. `drainStack` résout en LIFO : un effet
// poussé pendant la résolution d'un autre se résout AVANT la reprise
// (interruption façon Magic). Migration incrémentale : à ce palier le cœur est
// en place mais aucun producteur ne pousse encore de frame (no-op).

const MAX_STACK_DEPTH = 64;

/** Localise une instance par id sur les 2 plateaux + cimetières + mains. La
 *  source d'une frame peut avoir changé de zone (mort, retour) depuis la poussée. */
function findInstanceById(state: GameState, instanceId: string): CardInstance | null {
  for (const p of state.players) {
    for (const zone of [p.board, p.graveyard, p.hand]) {
      const found = zone.find(c => c.instanceId === instanceId);
      if (found) return found;
    }
  }
  return null;
}

/** Une frame composée « au choix » suspend la pile si son contrôleur est le
 *  joueur actif, qu'aucune cible n'a encore été fixée et qu'au moins une cible
 *  est éligible. Sinon elle se résout immédiatement (repli déterministe/aléatoire
 *  de selectComposedTargets, ou tirage auto au tour adverse). */
function frameNeedsChoice(state: GameState, frame: StackFrame): boolean {
  if (frame.noSuspend) return false; // Déclenchement : ciblage déterministe, jamais d'UI
  if (interruptionBlessure > 0) return false; // pile imbriquée en pleine Tempête : hasard
  if (frame.kind !== "composed" || !frame.composed) return false;
  if (frame.composed.target?.designation !== "choice") return false;
  if (frame.chosenTargetIds && frame.chosenTargetIds.length > 0) return false;
  const owner = state.players.find(p => p.id === frame.ownerId);
  const opponent = state.players.find(p => p.id !== frame.ownerId);
  if (!owner || !opponent) return false;
  return composedChoiceTargetIds(cibleComposee(frame.composed)!, owner, opponent, frame.trigger === "spell_resolution").length > 0;
}

/** Contenus composés « auto-suppression » : sautés en mode valeur (Déclenchement
 *  rejoue le payoff sortant sans tuer/renvoyer la source). Cf. plan §7. */
function isSelfRemovalComposed(c: import("./types").ComposedEffect): boolean {
  if (c.target?.entity !== "self") return false;
  if (c.content === "bounce" || c.content === "destroy" || estDegatsComposes(c.content)) return true;
  if (c.content === "debuff" && (c.magnitude?.y ?? 0) > 0) return true;
  return false;
}

/** Résout une frame (composée : chemin générique ; curated/death_nature : chemin
 *  abilityId). La source est re-localisée par id (peut être au cimetière). */
function resolveFrame(state: GameState, frame: StackFrame): void {
  const owner = state.players.find(p => p.id === frame.ownerId);
  const opponent = state.players.find(p => p.id !== frame.ownerId);
  if (!owner || !opponent) return;
  const source = frame.sourceInstanceId ? findInstanceById(state, frame.sourceInstanceId) : null;

  // Blessure : « sans mourir » vaut jusqu'à la résolution. Une porteuse tuée
  // (ou renvoyée) entre le balayage et son tour de pile ne dit plus rien —
  // `findInstanceById` la retrouverait au cimetière, d'où le test sur le plateau.
  if (frame.trigger === "on_wound") {
    if (!(source && source.currentHealth > 0 && owner.board.includes(source))) return;
    // Garde anti-boucle : rien de ce que cette réponse blesse ne répond.
    reponseBlessureEnCours++;
    try { resoudreLaFrame(state, frame, owner, opponent, source); }
    finally { reponseBlessureEnCours--; }
    return;
  }
  resoudreLaFrame(state, frame, owner, opponent, source);
}

function resoudreLaFrame(
  state: GameState, frame: StackFrame, owner: PlayerState, opponent: PlayerState, source: CardInstance | null,
): void {
  if (frame.kind === "composed" && frame.composed) {
    if (frame.valueMode && isSelfRemovalComposed(frame.composed)) return; // mode valeur : saute l'auto-suppression
    withComposedMode(triggerToKeywordMode(frame.trigger), () =>
      resolveComposedEffect(frame.composed!, source, owner, opponent, frame.chosenTargetIds, frame.trigger === "spell_resolution",
        {
          trigger: frame.trigger, capUid: frame.capUid, noSuspend: frame.noSuspend,
          woundOrigin: frame.woundOrigin,
          // Repli de carte source : indispensable aux contenus qui lisent la
          // carte plutôt que l'instance (Invocation, Sélections) quand la
          // source n'est plus en jeu — tout sort, donc.
          ...(source ? {} : { sourceCard: frame.sourceCardRef as Card | undefined }),
        }));
    return;
  }
  // curated / death_nature : producteurs branchés aux paliers (c)/(g).
  if (frame.curatedKw && source) {
    resolveCuratedKeywordEffect(frame.curatedKw, frame.curatedX ?? 1, source, owner, opponent, undefined, frame.curatedInst);
  }
}

/** Nettoie les morts des 2 bords et réinjecte leurs déclencheurs de mort.
 *  Palier (a)/(b) : pont vers le système de mort existant (processDeathTriggers).
 *  Palier (c) : remplacé par une production de frames on_death sur la pile (ce
 *  qui ferme la fenêtre d'auras périmées et supprime le drop silencieux). */
function settleDeaths(state: GameState, _depth: number): void {
  // Pile imbriquée d'une interruption Blessure en plein sort : les morts passent
  // par le canal du sort, seul à poser `${slot}_destroyed` (cf. settleSpellDeaths).
  if (interruptionBlessure > 0 && sortEnCours && sortEnCours.state === state) {
    settleSpellDeaths(sortEnCours);
    return;
  }
  const [p0, p1] = state.players;
  const d0 = cleanDeadCreatures(p0);
  const d1 = cleanDeadCreatures(p1);
  if (d0.length > 0) processDeathTriggers(d0, p0, p1);
  if (d1.length > 0) processDeathTriggers(d1, p1, p0);
}

/** Empile un lot de frames : `batch[0]` sera résolu EN PREMIER, et tout le lot
 *  avant ce qui est déjà sur la pile (primitive d'interruption LIFO). Applique
 *  la garde de profondeur unifiée : au dépassement, PAS de drop silencieux
 *  (corrige bug #1) — télémétrie + arrêt d'expansion de cette frame. */
function pushFrames(state: GameState, frames: StackFrame[]): void {
  if (frames.length === 0) return;
  const stack = (state.effectStack ??= []);
  for (let i = frames.length - 1; i >= 0; i--) {
    const f = frames[i];
    if (f.depth > MAX_STACK_DEPTH) {
      console.warn("[effect-stack] profondeur max atteinte", { originTag: f.originTag, depth: f.depth });
      state.stackOverflowCount = (state.stackOverflowCount ?? 0) + 1;
      continue;
    }
    stack.push(f);
  }
}

/** Le contrôleur peut-il, ici et maintenant, trancher un « OU » ? Si oui, le
 *  déclencheur interactif est déposé dans le puits et la pile se suspend.
 *
 *  IDEMPOTENT : `drainStack` est rappelé à la fin de CHAQUE action, y compris
 *  pendant que la question est posée. Sans la garde d'unicité, chaque action de
 *  l'adversaire aurait empilé une question de plus. */
/** Rang d'écriture d'une frame dans sa carte (dernier segment du frameId). */
function rangDansLaCarte(f: StackFrame): number {
  const n = Number(f.frameId.slice(f.frameId.lastIndexOf("#") + 1));
  return Number.isFinite(n) ? n : 0;
}

function demanderLeChoixOu(
  state: GameState,
  top: StackFrame,
  groupe: StackFrame[],
): boolean {
  if (top.noSuspend) return false;            // rejeu Déclenchement : aucune interface
  if (interruptionBlessure > 0) return false; // interruption Blessure : branche au hasard
  const id = `${top.originTag}#ou`;
  const deja = (state.pendingTriggers ?? []).some(t => t.id === id)
    || pendingTriggerSink.some(t => t.id === id);
  if (!deja) {
    pendingTriggerSink.push({
      id,
      controllerId: top.ownerId,
      sourceInstanceId: top.sourceInstanceId,
      // ORDRE D'AUTEUR, et non ordre de pile : la pile est un LIFO, elle rend
      // les branches à l'envers. Le joueur doit les lire dans l'ordre où elles
      // sont écrites sur la carte. Le rang vient du dernier segment du
      // `frameId` (`…#${seq}`), incrémenté dans l'ordre des capacités.
      alternativeOptions: [...groupe]
        .sort((a, b) => rangDansLaCarte(a) - rangDansLaCarte(b))
        .map(f => ({ capUid: f.capUid ?? "", composed: f.composed! })),
    });
  }
  return true;
}

/** Pose la question de cible d'une frame « au choix » suspendue au sommet de la
 *  pile. Sans ce déclencheur, la suspension n'avait AUCUNE interface : rien hors
 *  du moteur ne lit `effectStack`, la pile restait figée et la frame s'évaporait
 *  au fizzle de fin de tour. Idempotent pour la même raison que le « OU » :
 *  `drainStack` repasse à la fin de chaque action. */
function demanderLaCibleDeLaFrame(state: GameState, frame: StackFrame): void {
  const id = `${frame.frameId}#cible`;
  const deja = (state.pendingTriggers ?? []).some(t => t.id === id)
    || pendingTriggerSink.some(t => t.id === id);
  if (deja) return;
  pendingTriggerSink.push({
    id,
    controllerId: frame.ownerId,
    sourceInstanceId: frame.sourceInstanceId,
    frameId: frame.frameId,
  });
}

/** Frame suspendue désignée par un déclencheur `frameId`, si elle attend encore. */
function frameEnAttente(state: GameState, frameId: string): StackFrame | undefined {
  return (state.effectStack ?? []).find(f => f.frameId === frameId && f.awaitingChoice);
}

/** Applique la décision : la branche gagnante reste et se résout, les perdantes
 *  quittent la pile. Le drapeau `alternativeSettled` évite que la gagnante ne
 *  repose la question au tour de boucle suivant. */
function trancherLeChoixOu(stack: StackFrame[], groupe: StackFrame[], gagnante: StackFrame): void {
  for (const f of groupe) {
    if (f === gagnante) continue;
    const i = stack.indexOf(f);
    if (i >= 0) stack.splice(i, 1);
  }
  gagnante.alternativeSettled = true;
  delete gagnante.awaitingChoice;
}

/** Vide la pile en LIFO. Après CHAQUE frame : nettoyage des morts puis
 *  recalcul des auras (auras jamais périmées — corrige bug #2). Rend la main en
 *  laissant la frame au sommet si un choix joueur est requis : la pile suspendue
 *  persiste dans l'état (hashée + snapshotée), reprise par
 *  resolvePendingTrigger / autoResolvePendingTriggers. */
function drainStack(state: GameState, opts?: { fizzleUnresolvedChoices?: boolean }): void {
  const stack = state.effectStack;
  if (!stack || stack.length === 0) return;
  let iterations = 0;
  while (stack.length > 0) {
    if (++iterations > 10000) { // garde-fou ultime (ne devrait jamais se déclencher avec MAX_STACK_DEPTH)
      console.warn("[effect-stack] garde-fou d'itérations déclenché");
      break;
    }
    const top = stack[stack.length - 1];
    // « OU » — AVANT tout le reste : tant que la branche n'est pas tranchée, on
    // ne sait même pas quel effet on résout, donc rien à cibler.
    if (top.alternative && !top.alternativeSettled) {
      const groupe = stack.filter(f =>
        f.alternative && !f.alternativeSettled
        && f.originTag === top.originTag && f.trigger === top.trigger);
      if (groupe.length < 2) {
        // Une seule branche marquée : il n'y a pas de choix à poser. L'effet
        // redevient ordinaire plutôt que de bloquer sur une question à une
        // seule réponse.
        top.alternativeSettled = true;
      } else if (demanderLeChoixOu(state, top, groupe)) {
        top.awaitingChoice = true;
        return;
      } else {
        // Personne ne peut répondre (tour adverse, rejeu sans interface,
        // expiration) : on tire la branche au sort, comme le repli des autres
        // choix. Résoudre les DEUX serait offrir la carte deux fois.
        trancherLeChoixOu(stack, groupe, groupe[Math.floor(rng() * groupe.length)]);
        continue;
      }
    }
    if (frameNeedsChoice(state, top)) {
      // Option B : à la fin du tour du propriétaire, un « au choix » resté sans
      // désignation (chrono expiré) NE fuite PAS au tour adverse — il fizzle.
      // On dépile la frame sans la résoudre ; les effets NON interactifs
      // éventuellement empilés en dessous se résolvent normalement.
      if (opts?.fizzleUnresolvedChoices) { stack.pop(); continue; }
      top.awaitingChoice = true;
      demanderLaCibleDeLaFrame(state, top);
      return;
    }
    stack.pop();
    resolveFrame(state, top);
    settleDeaths(state, top.depth);
    recalculateAuras(state.players[0], state.players[1]);
    // Frontière pour l'ÉCRAN : chaque effet de la pile a sa vague. Sans elle,
    // deux effets d'entrée en jeu, un effet puis la réponse qu'il provoque, ou
    // les déclencheurs d'un choix tranché, partaient dans la même salve.
    // `empreinteVisible` écarte les frames qui n'ont rien changé de visible.
    markAnimationCheckpoint("effet");
    // « Sous 15 PV » : une frame vient peut-être de faire franchir le seuil à
    // un héros — interruption LIFO avec profondeur héritée (garde unifiée).
    checkLowHpTriggers(state, top.depth + 1);
    // Blessure : même ancrage — la frame vient peut-être de blesser quelqu'un.
    checkWoundTriggers(state, top.depth + 1);
  }
  if (stack.length === 0) delete state.effectStack;
}

/** Construit les frames composées d'une carte pour un déclencheur donné. Reproduit
 *  le mapping `targetMap`/`fallbackTargetId` de `runComposedCapsForCard` (slots
 *  `${uid}#${i}` multi, `${uid}` simple) mais produit des frames de pile au lieu
 *  de résoudre inline. `sourceIdOverride` permet à Déclenchement de rejouer
 *  l'effet d'un allié avec une autre source. */
/** Fige une amplitude ALÉATOIRE en un nombre concret : `randomX` tire entre 1
 *  et le plafond saisi, et les drapeaux disparaissent.
 *
 *  IDEMPOTENT — c'est tout l'intérêt. L'effet est figé une première fois quand
 *  il entre dans la pile (`buildComposedFrames`), pour que le SÉLECTEUR de
 *  cibles et la résolution voient le même nombre : le pool d'une Exhumation
 *  dépend de X, et deux tirages en donneraient deux, ce que le commentaire de
 *  `getComposedGraveyardTargets` interdit explicitement. Rappelé ensuite à la
 *  résolution pour les chemins qui n'empilent RIEN (emblèmes, activations), il
 *  ne retire alors plus aucun drapeau et rend l'objet inchangé.
 *
 *  Tire via `rng()`, la graine portée par l'état de partie : les deux clients
 *  obtiennent la même valeur. Un `Math.random` ici désynchroniserait la partie.
 *
 *  Plancher à 1 : un plafond nul ou négatif n'a rien d'aléatoire, on rend la
 *  valeur telle quelle plutôt que de tirer dans le vide. */
function figerAmplitudeAleatoire(composed: import("./types").ComposedEffect): import("./types").ComposedEffect {
  const m = composed.magnitude;
  if (!m?.randomX && !m?.randomY) return composed;
  // INVOCATION : « X au hasard » n'est PAS un tirage de coût. Invocation exige
  // un coût EXACT, et tirer X avant de chercher une créature à ce coût précis
  // rend l'effet muet dès que la race visée n'a pas de représentant à chaque
  // palier (Aspirant Prince-Dragon : dragons à 4 seulement, X tiré entre 1 et
  // 4 ⇒ trois fois sur quatre aucun candidat). Même arbitrage que Déchainement
  // Y au hasard : X reste un PLAFOND qui filtre le pool (coût 1 à X), et le
  // hasard porte sur la créature. Le drapeau est donc CONSERVÉ pour que le
  // résolveur le lise — toujours idempotent, rien n'est tiré ici.
  if (composed.content === "invocation") return composed;
  // EXHUMATION : X est un plafond de coût, et le choix a lieu AU LANCEMENT, sur
  // ce plafond. Tirer X à la résolution rejetait les cartes désignées au-dessus
  // du tirage (Réveil des Tombeaux scellés). Sans désignation, rien à rejeter :
  // « au hasard » garde son tirage.
  if (composed.content === "exhumation" && composed.target?.designation !== "random") return composed;
  // SÉLECTIONS : même arbitrage, pour la même raison, depuis que leur coût est
  // EXACT. Le « ? » n'y désigne plus un X tiré une fois pour toute l'offre mais
  // un coût tiré POUR CHAQUE carte, entre 1 et X — tirer X ici ramènerait les
  // trois cartes au même coût et ferait mentir la case.
  //
  // FAVEUR rejoint l'exception, pour une raison VOISINE mais pas identique.
  // Elle n'offre qu'une carte : « tirer X ici, puis chercher au coût exact X »
  // et « tirer le coût de l'unique carte entre 1 et X » donnent bien la même
  // loi uniforme. Ce qui diffère est le silence — `tirer` ne regarde pas le
  // vivier, donc il peut rendre un coût auquel AUCUNE commune ne répond, et la
  // Faveur fizzle sans rien dire. `getFaveurCard` tire au contraire parmi les
  // coûts réellement peuplés (même règle que `offreSelection`), ce qui exige
  // que le drapeau lui parvienne intact.
  if (composed.content === "selection" || composed.content === "selection_magique"
    || composed.content === "renfort_royal" || composed.content === "faveur"
    || composed.content === "tresor") return composed;
  const tirer = (plafond: number | undefined): number | undefined => {
    if (plafond == null || plafond < 1) return plafond;
    return 1 + Math.floor(rng() * plafond);
  };
  return {
    ...composed,
    magnitude: {
      x: m.randomX ? tirer(m.x) : m.x,
      y: m.randomY ? tirer(m.y) : m.y,
    },
  };
}

function buildComposedFrames(
  card: Card,
  trigger: import("./types").CapabilityTrigger,
  source: CardInstance | null,
  ownerId: string,
  targetMap?: Record<string, string>,
  fallbackTargetId?: string,
  opts?: { valueMode?: boolean; depth?: number; originTag?: string; sourceIdOverride?: string | null; noSuspend?: boolean; only?: (cap: import("./types").Capability) => boolean },
): StackFrame[] {
  const frames: StackFrame[] = [];
  const sourceId = opts && "sourceIdOverride" in opts ? opts.sourceIdOverride ?? null : (source?.instanceId ?? null);
  const baseTag = opts?.originTag ?? `${sourceId}#${trigger}`;
  // Rang = position de la capacité DANS LA CARTE, et non compteur local : deux
  // appels filtrés par `only` (branches d'un « OU », puis un « au choix »
  // différé) produiraient sinon le même `…#0`, et la question de la seconde
  // frame serait prise pour un doublon de la première.
  const caps = getCapabilities(card);
  for (let seq = 0; seq < caps.length; seq++) {
    const cap = caps[seq];
    if (!composeExecutable(cap) || cap.trigger !== trigger) continue;
    // Ordre d'auteur : playCard pousse en deux temps (avant / après la cascade
    // des mots-clés curés), cf. composedBeforeFirstCurated.
    if (opts?.only && !opts.only(cap)) continue;
    // Chemin pile LIFO : mêmes capacités, autre mécanique d'exécution.
    noteAbilitySfx(cap.abilityId, trigger);
    let chosen: string[] | undefined;
    if (targetMap) {
      const multi: string[] = [];
      for (let i = 0; targetMap[`${cap.uid}#${i}`] != null; i++) multi.push(targetMap[`${cap.uid}#${i}`]);
      if (multi.length) chosen = multi;
      else if (targetMap[cap.uid] != null) chosen = [targetMap[cap.uid]];
    }
    if (!chosen && fallbackTargetId) chosen = [fallbackTargetId];
    frames.push({
      frameId: `${sourceId}#${trigger}#${seq}`,
      kind: "composed",
      ownerId,
      sourceInstanceId: sourceId,
      trigger,
      // Figé ICI, et non à la résolution : la frame peut se suspendre sur un
      // choix de cible dont le pool dépend de X (Exhumation). Le sélecteur lit
      // ce snapshot, la résolution aussi — un seul nombre pour les deux.
      composed: figerAmplitudeAleatoire(cap.composed!),
      capUid: cap.uid,
      sourceCardRef: { id: card.id, name: card.name, alliance: card.alliance ?? null, card_alignment: card.card_alignment ?? null },
      // « OU » : branche du choix de la carte. Les frames d'un même appel
      // partagent `originTag` + `trigger`, ce qui SUFFIT à identifier le
      // groupe — pas besoin d'un identifiant de groupe en base.
      ...(cap.alternative === true ? { alternative: true as const } : {}),
      chosenTargetIds: chosen,
      valueMode: opts?.valueMode,
      noSuspend: opts?.noSuspend,
      depth: opts?.depth ?? 0,
      originTag: baseTag,
    });
  }
  return frames;
}

/** Déclencheur « SOUS 15 PV » (on_low_hp / mode "low_hp") : balayage idempotent.
 *
 *  Pour chaque joueur encore vivant dont le héros est STRICTEMENT sous
 *  LOW_HP_TRIGGER_THRESHOLD, déclenche les cartes de SON plateau portant une
 *  capacité on_low_hp et pas encore parties (flag one-shot
 *  `CardInstance.lowHpTriggerFired`, jamais réarmé — même resoigné au-dessus
 *  du seuil, la capacité ne repart pas).
 *
 *  Balayage plutôt que détection de franchissement : le flag rend l'appel
 *  idempotent, donc deux points d'ancrage suffisent (fin d'applyAction + après
 *  chaque frame de drainStack) sans instrumenter les écritures de `hero.hp`
 *  une à une — et une carte posée alors que son contrôleur est DÉJÀ sous le
 *  seuil se déclenche au balayage suivant (règle voulue). Les trois seules
 *  écritures qui BAISSENT les PV (dealDamageToHero, le coût en vie de playCard
 *  et resolveLienDuSang) sont couvertes par ces deux points.
 *
 *  Le flag est posé AVANT résolution : un effet low_hp qui blesse son propre
 *  héros ne se re-déclenche pas. Les cascades (effet low_hp → dégâts → autre
 *  low_hp…) passent par la pile LIFO avec `depth` hérité, bornées par la garde
 *  unifiée MAX_STACK_DEPTH de pushFrames.
 *
 *  Ordre déterministe entre clients : joueurs dans l'ordre du tableau
 *  `players`, plateau de gauche à droite. Le ciblage suit la règle commune :
 *  tour du contrôleur → choix différé (frameNeedsChoice / deferOrRandomTarget),
 *  tour adverse → cible aléatoire (rng semée). */
function checkLowHpTriggers(state: GameState, depth = 0): void {
  if (state.phase === "finished" || state.winner) return;
  for (const p of state.players) {
    // Héros mort : checkWinCondition tranche, pas de « dernier souffle » à 0 PV.
    if (p.hero.hp <= 0 || p.hero.hp >= LOW_HP_TRIGGER_THRESHOLD) continue;

    // EMBLÈMES « sous 15 PV » : ils parlent UNE fois, au franchissement, et
    // n'ont rien à voir avec les créatures. L'appel était d'abord dans la
    // boucle ci-dessous, donc conditionné à ce qu'une créature porte elle aussi
    // une capacité low_hp — un emblème n'aurait presque jamais parlé.
    //
    // Verrou à un coup PAR EMBLÈME (`Emblem.lowHpFired`), comme celui des
    // créatures : il était d'abord au niveau du joueur, si bien qu'un emblème
    // posé alors que le héros était DÉJÀ sous le seuil ne parlait jamais — le
    // franchissement avait eu lieu avant lui. Posé sous le seuil, il parle au
    // balayage suivant, c'est-à-dire dès sa pose.
    fireEmblemsForEvent("on_low_hp", p, state.players[state.players[0] === p ? 1 : 0]);

    const frames: StackFrame[] = [];
    for (const ci of p.board) {
      if (ci.lowHpTriggerFired) continue;
      const insts = (ci.card.keyword_instances ?? []).filter(k => k.mode === "low_hp");
      const hasComposed = getCapabilities(ci.card).some(c => composeExecutable(c) && c.trigger === "on_low_hp");
      if (insts.length === 0 && !hasComposed) continue;
      ci.lowHpTriggerFired = true; // AVANT résolution (anti ré-entrance)
      frames.push(...buildComposedFrames(ci.card, "on_low_hp", ci, p.id, undefined, undefined, { depth }));
      // Mots-clés curés en mode "low_hp" : une frame par instance.
      // resolveCuratedKeywordEffect (via resolveFrame) gère bruitage et
      // ciblage différé/aléatoire (deferOrRandomTarget).
      let seq = 0;
      for (const inst of insts) {
        frames.push({
          frameId: `${ci.instanceId}#on_low_hp#kw${seq++}`,
          kind: "curated",
          ownerId: p.id,
          sourceInstanceId: ci.instanceId,
          trigger: "on_low_hp",
          curatedKw: inst.id,
          curatedX: inst.x ?? 1,
          curatedInst: inst,
          depth,
          originTag: `${ci.instanceId}#on_low_hp`,
        });
      }
    }
    // Frontière pour l'ÉCRAN, comme Blessure : le coup qui fait franchir le
    // seuil se joue AVANT la réponse.
    if (frames.length > 0) markAnimationCheckpoint("effet");
    pushFrames(state, frames);
  }
}

/** Déclencheur « BLESSURE » (on_wound / mode "wound") : règle les blessures
 *  en attente (`woundSink`), à la FRONTIÈRE D'EFFET.
 *
 *  Deux ancrages, les mêmes que « Sous 15 PV » : fin d'applyAction (tout ce que
 *  l'action a fait en ligne — combat, sort, fin de tour) et après chaque frame
 *  de drainStack. C'est ce qui réalise « sans mourir » : un sort qui sert trois
 *  points un par un a fini de frapper quand on arrive ici, et ses morts sont
 *  déjà réglées — la créature est sur le plateau, en vie, ou elle ne dit rien.
 *  Touché mortel, mort puis Résurrection : rien non plus.
 *
 *  Chaque entrée vaut un déclenchement : il n'y a plus de limite par source
 *  ni par tour (levée le 2026-11-21 ; seule reste la garde anti-boucle de
 *  `noteWound`).
 *
 *  Ordre déterministe entre clients, arbitré par l'auteur : joueur ACTIF
 *  d'abord, plateau de gauche à droite, puis l'adversaire. Pour une même
 *  créature, les sources dans l'ordre où elles ont frappé. Ciblage : la règle
 *  commune (tour du contrôleur → choix différé, tour adverse → hasard semé). */
function checkWoundTriggers(state: GameState, depth = 0): void {
  if (woundSink.length === 0) return;
  const wounds = woundSink;
  woundSink = [];
  if (state.phase === "finished" || state.winner) return;
  const actif = state.players[state.currentPlayerIndex];
  const autre = state.players[state.currentPlayerIndex === 0 ? 1 : 0];
  const frames: StackFrame[] = [];
  // Une même source peut blesser plusieurs fois la même créature (deux assauts,
  // deux points de dégâts) : le tag doit rester UNIQUE parmi les frames encore
  // en pile, sinon deux réponses partageraient un sélecteur de cible ou se
  // confondraient en un seul groupe « OU ».
  const tagsPris = new Set((state.effectStack ?? []).map(f => f.originTag));
  for (const p of [actif, autre]) {
    for (const ci of p.board) {
      if (ci.currentHealth <= 0) continue;
      const insts = (ci.card.keyword_instances ?? []).filter(k => k.mode === "wound");
      const hasComposed = getCapabilities(ci.card).some(c => composeExecutable(c) && c.trigger === "on_wound");
      if (insts.length === 0 && !hasComposed) continue;
      for (const w of wounds) {
        if (w.targetInstanceId !== ci.instanceId) continue;
        // L'origine entre dans le tag ET dans l'id : deux sources dans la même
        // action donnent deux lots de frames, qui ne doivent ni partager un id
        // de sélecteur de cible, ni se confondre en un seul groupe « OU ».
        const base = `${ci.instanceId}#on_wound#${w.origin.key}`;
        let tag = base;
        for (let n = 2; tagsPris.has(tag); n++) tag = `${base}#${n}`;
        tagsPris.add(tag);
        const woundOrigin = { instanceId: w.origin.instanceId, heroOwnerId: w.origin.heroOwnerId };
        const composees = buildComposedFrames(ci.card, "on_wound", ci, p.id, undefined, undefined, { depth, originTag: tag });
        composees.forEach((f, i) => { f.frameId = `${tag}#${i}`; f.woundOrigin = woundOrigin; });
        frames.push(...composees);
        let seq = 0;
        for (const inst of insts) {
          frames.push({
            frameId: `${tag}#kw${seq++}`,
            kind: "curated",
            ownerId: p.id,
            sourceInstanceId: ci.instanceId,
            trigger: "on_wound",
            curatedKw: inst.id,
            curatedX: inst.x ?? 1,
            curatedInst: inst,
            woundOrigin,
            depth,
            originTag: tag,
          });
        }
      }
    }
  }
  // Frontière pour l'ÉCRAN : ce qui précède (le coup, son popup de dégâts, les
  // morts) se joue AVANT la réponse de la blessée. Sans elle, dégâts reçus et
  // riposte du pouvoir partiraient dans la même salve, et l'on ne lirait plus
  // qui répond à quoi. Posée seulement s'il y a quelque chose à annoncer.
  if (frames.length > 0) markAnimationCheckpoint("effet");
  pushFrames(state, frames);
}

/** Lit le sous-ensemble de déclencheurs rejoués par Déclenchement (capabilities
 *  backfillées d'abord, sinon keyword_instances legacy). */
function getDeclenchementTriggers(card: Card): import("./types").CapabilityTrigger[] {
  const cap = getCapabilities(card).find(c => c.abilityId === "declenchement" && (c.replayTriggers?.length ?? 0) > 0);
  if (cap?.replayTriggers?.length) return cap.replayTriggers;
  const inst = (card.keyword_instances ?? []).find(k => k.id === "declenchement" && !k.mode);
  return inst?.replayTriggers ?? [];
}

/** Déclenchement : à l'entrée du porteur, rejoue UNE FOIS les capacités COMPOSÉES
 *  des AUTRES alliés (hors autres porteurs de Déclenchement) pour chaque
 *  déclencheur du sous-ensemble figé. Frames source = l'allié A (self/scatter/
 *  buff-self ciblent A ; invocation à l'alliance de A) ; mode valeur pour
 *  mort/retour (payoff sortant sans auto-suppression) ; ciblage déterministe
 *  (noSuspend). La garde de pile (depth/originTag) borne la récursion. */
function runDeclenchement(
  state: GameState,
  carrier: CardInstance,
  replayTriggers: import("./types").CapabilityTrigger[],
  owner: PlayerState,
): void {
  if (replayTriggers.length === 0) return;
  const frames: StackFrame[] = [];
  for (const ally of [...owner.board]) {
    if (ally.instanceId === carrier.instanceId) continue; // exclut le porteur
    if (hasKw(ally, "declenchement")) continue;           // exclut les autres Déclenchements (anti-miroir)
    for (const trigger of replayTriggers) {
      const valueMode = trigger === "on_death" || trigger === "on_return";
      frames.push(...buildComposedFrames(
        ally.card, trigger, ally, owner.id, undefined, undefined,
        { valueMode, noSuspend: true, depth: 1, originTag: `declenchement#${carrier.instanceId}`, sourceIdOverride: ally.instanceId },
      ));
    }
  }
  pushFrames(state, frames);
  drainStack(state);
}

/** Résout les déclencheurs de mort D'UNE créature (Maléfice, Carnage, Héritage,
 *  Résurrection, Pacte de sang, Cycle éternel, auto-renvoi, instances
 *  curated mode death, composés on_death, Nécrophagie). Extrait de l'ancienne
 *  boucle de processDeathTriggers. `owner` = contrôleur de la créature morte. */
/** PROFANATION : exile jusqu'à X cartes du cimetière de `owner`, les plus
 *  récentes d'abord, et donne +1/+1 à `source` par carte exilée. Partagé par le
 *  mot-clé (entrée en jeu, déclencheurs sur plateau) et l'effet composé. */
function profaner(source: CardInstance, owner: PlayerState, x: number): void {
  const exilees = exilerDuCimetiere(owner, x, source);
  source.summonBonusATK += exilees;
  source.currentAttack += exilees;
  source.currentHealth += exilees;
  source.maxHealth += exilees;
}

/** Exile jusqu'à X cartes du cimetière, les plus récentes d'abord, sans jamais
 *  toucher `epargnee` (la profanatrice quand elle y repose elle-même). Rend le
 *  nombre de cartes réellement exilées. */
function exilerDuCimetiere(owner: PlayerState, x: number, epargnee: CardInstance): number {
  let exilees = 0;
  for (let i = owner.graveyard.length - 1; i >= 0 && exilees < x; i--) {
    if (owner.graveyard[i] === epargnee) continue;
    owner.graveyard.splice(i, 1);
    exilees++;
  }
  return exilees;
}

/** Profanation d'une unité HORS PLATEAU (au cimetière ou en main, via un
 *  déclencheur « fin de tour au cimetière / en main », ou à sa mort). Le gain
 *  est cuit dans la carte, comme un buff composé : c'est ce qui le fait tenir
 *  hors plateau et suivre l'unité quand elle revient en jeu. */
function profanerHorsPlateau(source: CardInstance, owner: PlayerState, x: number): void {
  const n = exilerDuCimetiere(owner, x, source);
  if (n === 0) return;
  source.card = { ...source.card, attack: (source.card.attack ?? 0) + n, health: (source.card.health ?? 0) + n };
  source.currentAttack += n;
  source.currentHealth += n;
  source.maxHealth += n;
}

/** Une unité NÉE pestiférée porte la capacité sur sa carte. */
function naitPestiferee(card: Card): boolean {
  return card.card_type === "creature" && (card.keywords as unknown as string[]).includes("peste");
}

/** Remet l'état de Peste à ce que dit la carte : malade si elle naît
 *  pestiférée, saine sinon. Appelé chaque fois qu'une instance repart de zéro. */
function poserPesteNative(inst: CardInstance): void {
  if (naitPestiferee(inst.card)) inst.isPlagued = true;
  else delete inst.isPlagued;
}

/** PESTE — à la mort d'une pestiférée, quelle qu'en soit la cause, la maladie
 *  passe à UNE autre unité en jeu, vivante et saine, tirée au hasard dans les
 *  deux camps. Ni ciblage ni action : Transcendance, Ombre et Invisible n'en
 *  protègent pas. Aucune candidate ⇒ la Peste s'éteint. Le drapeau reste sur le
 *  cadavre (l'écran le lit pour l'animation de mort) ; `returnInstanceToPlay`
 *  le remettra d'aplomb si l'unité revient. Aucun tirage `rng()` sans
 *  pestiférée : le flux aléatoire des autres parties est inchangé. */
function propagerLaPeste(morte: CardInstance, owner: PlayerState, enemy: PlayerState): void {
  if (!morte.isPlagued) return;
  const saines = [...owner.board, ...enemy.board]
    .filter(u => u !== morte && u.currentHealth > 0 && !u.isPlagued);
  if (saines.length === 0) return;
  const cible = saines[Math.floor(rng() * saines.length)];
  cible.isPlagued = true;
  noterDeclenchement("peste", cleCreature(morte));
}

function resolveCreatureDeath(c: CardInstance, owner: PlayerState, enemy: PlayerState): void {
  // Avant tout le reste : la branche Résurrection, plus bas, remet la morte en
  // jeu et efface son état.
  propagerLaPeste(c, owner, enemy);
  {
    // Maléfice: inflige X dégâts à TOUTES les unités (alliés et ennemis), X = ATK
    if (hasKw(c, "malefice")) {
      noterDeclenchement("malefice", cleCreature(c));
      const maleficeDmg = c.card.attack ?? 0;
      dealDamageToHero(enemy.hero, maleficeDmg, c);
      // Capacités de créature (Maléfice/Carnage) : non bloquées par Transcendance.
      [...enemy.board].forEach(e => dealDamageToCreature(e, maleficeDmg, false, true, c, false));
      [...owner.board].forEach(e => dealDamageToCreature(e, maleficeDmg, false, true, c, false));
    }

    // Carnage X: inflige X dégâts à TOUTES les unités en jeu
    if (hasKw(c, "carnage") && c.carnageX > 0) {
      noterDeclenchement("carnage", cleCreature(c));
      [...enemy.board].forEach(e => dealDamageToCreature(e, c.carnageX, false, true, c, false));
      [...owner.board].forEach(e => dealDamageToCreature(e, c.carnageX, false, true, c, false));
    }

    // Sacrifice démoniaque X: répartit X réductions de coût parmi les Démons
    // de la main du contrôleur (owner). X vient de la mise en cache à
    // l'invocation (cartes forgées) ; repli runtime (effect_text / conféré /
    // défaut 1) pour les instances qui ne passent pas par playCard — notamment
    // les TOKENS, qui sinon auraient sacrificeDemoniaqueX = 0.
    if (hasKw(c, "sacrifice_demoniaque")) {
      noterDeclenchement("sacrifice_demoniaque", cleCreature(c));
      const sdX = c.sacrificeDemoniaqueX > 0
        ? c.sacrificeDemoniaqueX
        : (parseXValuesFromEffectText(c.card.effect_text)["sacrifice_demoniaque"]
            ?? c.grantedKeywordX["sacrifice_demoniaque"] ?? 1);
      distributeDemonCostReductions(owner, sdX);
    }

    // Résurrection: revient avec 1 PV, perd Résurrection. La créature
    // doit transiter par le cimetière (pour les triggers Mort) puis en
    // sortir aussitôt — donc on retire l'instance d'origine du
    // graveyard quand la résurrection réussit, sinon on garderait à la
    // fois la copie ressuscitée sur le board ET la dépouille au
    // cimetière (visuellement et pour les comptages type "X morts ce
    // tour").
    // Une unité DÉVORÉE a quitté la partie : elle ne ressuscite pas. (Cycle
    // éternel, auto-renvoi et Transformation exigent déjà la dépouille au
    // cimetière — elle n'y est pas.)
    if (hasKw(c, "resurrection") && !c.hasUsedResurrection && !c.devoree) {
      noterDeclenchement("resurrection", cleCreature(c));
      if (placeLibreUnite(owner)) {
        const newKeywords = c.card.keywords.filter(kw => kw !== "resurrection");
        // Réutilise l'instance pour CONSERVER ses bonus ; elle perd Résurrection
        // (gravée dans son card). returnInstanceToPlay recompose maxHealth avec
        // les bonus conservés, puis on applique la règle propre à Résurrection :
        // revient à 1 PV (pas de soin complet pour ce mot-clé).
        //
        // La capacité doit être retirée des DEUX représentations : sur une carte
        // backfillée, getCapabilities renvoie `capabilities` tel quel et ignore
        // `keywords` — filtrer les seuls keywords laissait donc hasKw(…,
        // "resurrection") vrai, l'icône affichée, et ne laissait que le drapeau
        // d'instance pour empêcher une seconde résurrection.
        c.card = {
          ...c.card,
          keywords: newKeywords,
          capabilities: c.card.capabilities
            ? c.card.capabilities.filter(cap => cap.abilityId !== "resurrection")
            : c.card.capabilities,
        };
        returnInstanceToPlay(c);
        c.instanceId = generateInstanceId();
        c.currentHealth = 1;
        c.hasUsedResurrection = true;
        // Traque (charge) → pas de mal d'invocation, même ressuscitée.
        c.hasSummoningSickness = !c.card.keywords.includes("charge");
        owner.board.push(c);
        owner.graveyard = owner.graveyard.filter(g => g !== c);
      }
    }

    // Pacte de sang: invoque deux tokens 1/1 de sa race
    if (hasKw(c, "pacte_de_sang")) {
      noterDeclenchement("pacte_de_sang", cleCreature(c));
      for (let i = 0; i < 2 && placeLibreUnite(owner); i++) {
        let tokenCard: Card = {
          id: -1, name: `Token ${c.card.race || ""}`.trim(),
          mana_cost: 0, card_type: "creature",
          attack: 1, health: 1,
          effect_text: "",
          keywords: [], spell_keywords: null, spell_effects: null, image_url: null,
          race: c.card.race, alliance: c.card.alliance,
        };
        tokenCard = applyTokenTemplate(tokenCard, findTokenTemplateByRace(c.card.race));
        const token = createCardInstance(tokenCard);
        token.hasSummoningSickness = !hasKw(token, "charge");
        owner.board.push(token);
      }
    }

    // Cycle éternel: la créature retourne dans le deck (copie marquée pour
    // auto-play) au lieu de finir au cimetière. Comme la Résurrection plus
    // haut, elle transite par le graveyard pour déclencher les triggers
    // « Mort », puis on retire aussitôt la dépouille d'origine — sinon on
    // garderait à la fois la copie recyclée dans le deck ET un doublon au
    // cimetière.
    // `owner.graveyard.includes(c)` : même garde que la Remontée-mort plus bas.
    // Sans elle, une créature DÉJÀ sortie du cimetière par la Résurrection
    // (juste au-dessus) était en plus recyclée ici : le MÊME objet se
    // retrouvait à la fois sur le plateau et dans le deck, et le
    // returnInstanceToPlay ci-dessous remettait `hasUsedResurrection` à false
    // → elle ressuscitait à chaque mort, indéfiniment. La première règle qui
    // réclame la dépouille l'emporte.
    if (hasKw(c, "cycle_eternel") && owner.graveyard.includes(c)) {
      noterDeclenchement("cycle_eternel", cleCreature(c));
      // Réutilise l'instance pour CONSERVER ses bonus accumulés (au lieu d'une
      // copie neuve) ; nouvelle identité, marquée pour auto-play à la pioche.
      returnInstanceToPlay(c);
      c.instanceId = generateInstanceId();
      c.cycleEternelAutoPlay = true;
      // Insert at random position in deck
      const insertIdx = Math.floor(rng() * (owner.deck.length + 1));
      owner.deck.splice(insertIdx, 0, c);
      owner.graveyard = owner.graveyard.filter(g => g !== c);
    }

    // Remontée en mode « mort » : auto-renvoi en main au lieu de finir au
    // cimetière (« quand je meurs, je remonte »), que ce soit exprimé par le
    // mot-clé (keyword_instances mode death) ou par une capacité composée
    // bounce/self/on_death. Pas de ciblage ni d'UI : la créature se renvoie
    // ELLE-MÊME, donc ça marche aussi pendant le tour adverse. Le
    // `owner.graveyard.includes(c)` évite un double traitement si une autre
    // règle (Résurrection / Cycle éternel) a déjà sorti l'instance plus haut.
    if (wantsSelfReturnOnDeath(c) && owner.graveyard.includes(c)) {
      returnDeadCreatureToHand(c, owner, enemy);
    }

    // Custom on-death triggers from keywordInstances metadata. Curated
    // keywords (see plan) can opt into mode "death" so their on-play
    // effect fires from the death rattle slot instead. The on-play block
    // is skipped for these instances via the hasKwOnPlay gate elsewhere,
    // so each instance fires exactly once at the right time.
    const customDeathInstances = c.card.keyword_instances ?? [];
    // TRANSFORMATION à la mort : mise de côté, appliquée APRÈS tous les effets
    // de mort de la carte. Transformée plus tôt, l'instance changerait de carte
    // en plein milieu — et ce seraient les effets composés « à la mort » de la
    // NOUVELLE forme qui partiraient juste en dessous.
    const transformationALaMort = customDeathInstances.find(i => i.mode === "death" && i.id === "transformation");
    for (const inst of customDeathInstances) {
      if (inst.mode === "death" && inst.id !== "transformation") {
        // Remontée-mort passe désormais ICI comme les autres mots-clés curés :
        // c'est un renvoi CIBLÉ (sélecteur sur le tour du contrôleur, tirage
        // sinon). Elle était sautée tant que l'auto-renvoi la traitait plus
        // haut ; sans ce retrait, le mot-clé ne ferait plus rien du tout.
        resolveCuratedKeywordEffect(inst.id, inst.x ?? 1, c, owner, enemy, undefined, inst);
      }
    }

    // Effets composés à la mort (modèle hybride).
    runComposedCapsForCard(c.card, "on_death", c, owner, enemy);

    // Transformation à la mort : elle ressort du cimetière sous sa nouvelle
    // forme — si une autre règle (Résurrection, Cycle éternel, Remontée) ne l'a
    // pas déjà réclamée : transformer() exige qu'elle y soit encore.
    if (transformationALaMort) transformer(c, owner, enemy, transformationALaMort.linkedCardIds?.[0]);

    // (Instinct de meute is now an on-play trigger — see playCard,
    // resolved once at summon based on whether any same-alliance ally has
    // died this turn. The death side no longer mutates other creatures.)

    // Nécrophagie: toutes les unités avec Nécrophagie gagnent +1/+1 quand une unité meurt
    for (const board of [owner.board, enemy.board]) {
      for (const unit of board) {
        if (hasKw(unit, "necrophagie")) {
          noterDeclenchement("necrophagie", cleCreature(unit));
          unit.necrophagieATKBonus += 1;
          unit.necrophagiePVBonus += 1;
          unit.currentAttack += 1;
          unit.currentHealth += 1;
          unit.maxHealth += 1;
        }
      }
    }
  }

}

/** Traite les morts via une pile LIFO locale (remplace l'ancienne récursion
 *  breadth-first plafonnée à 5). Chaque mort résout ses déclencheurs, PUIS on
 *  recalcule les auras (jamais périmées — corrige bug #2) et on ré-empile les
 *  morts en cascade qu'elle a provoquées : elles sont traitées AVANT les morts
 *  sœurs restantes (interruption LIFO). Plus de drop silencieux (corrige bug #1)
 *  : garde-fou large + télémétrie. Signature préservée (les 12 sites d'appel
 *  passent (dead, owner, enemy) — l'ancien 4e paramètre `depth` disparaît). */
function processDeathTriggers(dead: CardInstance[], owner: PlayerState, enemy: PlayerState): void {
  if (dead.length === 0) return;
  // FRONTIÈRE DE MORT. Les dépouilles ont déjà quitté le plateau
  // (cleanDeadCreatures), aucun râle n'a encore résolu : c'est exactement
  // l'instant que l'écran doit montrer entre l'animation de mort et les dégâts
  // du râle.
  //
  // Le filtre est VOLONTAIREMENT large — une créature sans le moindre mot-clé ni
  // capacité n'a rien à râler, et c'est le cas courant, mais au-delà on ne
  // cherche pas à deviner quels râles produiront quelque chose : la liste des
  // capacités concernées est longue et bougerait à chaque ajout. Une frontière
  // posée pour rien ne coûte qu'un clone — le store écarte les vagues qui
  // n'ont rien à peindre.
  const emblemesDeMort = (owner.emblems ?? []).some(e => e.composed && e.trigger === "on_death");
  if (emblemesDeMort || dead.some(c => (c.card.keywords?.length ?? 0) > 0
    || getCapabilities(c.card).some(cap => cap.trigger === "on_death"))) {
    markAnimationCheckpoint("mort");
  }
  // Emblèmes qui guettent la mort : une fois par dépouille, quelles que soient
  // les capacités de la défunte. APRÈS la frontière : leurs dégâts étaient
  // peints avec le coup fatal, avant même l'animation de mort.
  for (let i = 0; i < dead.length; i++) fireEmblemsForEvent("on_death", owner, enemy);
  if (emblemesDeMort) markAnimationCheckpoint("effet");
  type DeathWork = { c: CardInstance; owner: PlayerState; enemy: PlayerState };
  const work: DeathWork[] = [];
  // dead[0] doit être traité en premier → empilé en dernier (pop = LIFO).
  for (let i = dead.length - 1; i >= 0; i--) work.push({ c: dead[i], owner, enemy });
  let guard = 0;
  while (work.length > 0) {
    if (++guard > 100000) { console.warn("[death] garde-fou d'itérations déclenché"); break; }
    const w = work.pop()!;
    resolveCreatureDeath(w.c, w.owner, w.enemy);
    recalculateAuras(owner, enemy);
    // Frontière pour l'ÉCRAN : le râle de cette dépouille se joue avant celui de
    // la suivante (sœur ou victime de la cascade).
    markAnimationCheckpoint("effet");
    // Cascade : Maléfice/Carnage/auto-débuff ont pu tuer d'autres unités. On
    // ré-empile (ennemi d'abord puis allié → allié traité en premier, ordre
    // plateau) ; elles passent avant les morts sœurs restantes (LIFO).
    const ed = cleanDeadCreatures(enemy);
    const od = cleanDeadCreatures(owner);
    // Cascade : les victimes du râle meurent à l'écran AVANT que leurs propres
    // râles ne frappent (même rôle que la frontière de tête).
    if (ed.length > 0 || od.length > 0) markAnimationCheckpoint("mort");
    for (let i = ed.length - 1; i >= 0; i--) work.push({ c: ed[i], owner: enemy, enemy: owner });
    for (let i = od.length - 1; i >= 0; i--) work.push({ c: od[i], owner, enemy });
  }
}

// ============================================================
// CURATED TRIGGER MODES (death / tap) — shared effect resolvers
// ============================================================

/** Resolve the effect of a curated keyword from a non-default trigger
 *  context (on-death or on-tap). Mirrors the on-play implementation in
 *  `playCard` for the supported subset — keep the two paths in sync
 *  when extending the list. Source is the creature carrying the keyword
 *  (already dead for on-death; still alive for on-tap). */
// Renforcement (créature) : +X/+Y PERMANENT à la créature elle-même (buff cuit
// dans `card`, comme le sort renforcement, pour
// survivre à recalculateAuras et persister en main/cimetière).
function applyRenforcementSelf(inst: CardInstance, x: number, y: number): void {
  inst.card = { ...inst.card, attack: (inst.card.attack ?? 0) + x, health: (inst.card.health ?? 0) + y };
  inst.currentAttack += x;
  inst.currentHealth += y;
  inst.maxHealth += y;
  inst.lastBuffMode = composedStrikeMode; // couleur de l'effet → teinte du popup
  if (disciplineEnCours && !disciplineEnCours.beneficiaryIds.includes(inst.instanceId)) {
    disciplineEnCours.beneficiaryIds.push(inst.instanceId);
  }
}

// Lien du sang X : +X/+X PERMANENT à la créature contre X PV de son
// propriétaire. Perte DIRECTE, comme le coût en vie de playCard : l'armure ne
// protège pas d'un paiement, et ce ne sont pas des dégâts (ni Seuil de colère,
// ni Drain de vie). Même garde aussi : le héros doit rester à 1 PV minimum,
// sinon ni perte ni bonus — on ne paie pas « autant que possible ».
function resolveLienDuSang(source: CardInstance, owner: PlayerState, x: number, mode: import("./types").KeywordMode | undefined): void {
  if (x <= 0 || owner.hero.hp - x <= 0) return;
  owner.hero.hp -= x;
  withComposedMode(mode, () => applyRenforcementSelf(source, x, x));
  // Perte de PV voulue par son propre contrôleur : ses Serments du sang
  // répondent (la porteuse d'un Lien du sang peut elle-même en porter un).
  noterBlessureDeSoi(owner);
}

// ─── Pacte du Démon X ───────────────────────────────────────────────────────
//
// À l'entrée en jeu, UNE fois : si le propriétaire tient au moins une unité
// Démon en main, l'une d'elles est liée AU HASARD et la porteuse gagne +X/+X.
// Sans Démon en main, rien — et rien ne se nouera plus tard.
//
// Le bonus vit dans `pacteBonus` (et non cuit dans `card`) parce qu'il est
// RÉVOCABLE : `recalculateAuras` le retire dès que le Démon quitte la main.
/** Une rupture de pacte a laissé une créature à 0 PV : `recalculateAuras` ne
 *  règle pas les morts, la fin d'action s'en charge. Remis à faux par
 *  `applyAction`. */
let pacteMortel = false;

/** Filet de FIN D'ACTION. Le Démon lié peut quitter la main par une douzaine
 *  de chemins (joué, défaussé, coût de repli, tué en main, renvoyé au deck…)
 *  dont aucun ne garantit un recalcul suivi d'un règlement des morts. On
 *  valide donc les pactes une dernière fois ici, et on enterre la pactisée que
 *  la perte de son bonus a achevée — avec ses effets de mort. */
function reglerPactesRompus(state: GameState): void {
  const a = state.players[state.currentPlayerIndex];
  const b = state.players[state.currentPlayerIndex === 0 ? 1 : 0];
  const orphelin = [a, b].some(p => p.board.some(c =>
    c.pacteDemonId && !p.hand.some(h => h.instanceId === c.pacteDemonId)));
  if (orphelin) recalculateAuras(a, b);
  if (!pacteMortel) return;
  pacteMortel = false;
  settleDeathsBothSides(a, b);
  recalculateAuras(a, b);
}

function resolvePacteDuDemon(source: CardInstance, owner: PlayerState, x: number): void {
  if (x <= 0 || source.pacteDemonId || !owner.board.includes(source)) return;
  const demons = owner.hand.filter(c => c.card.card_type === "creature" && hasRace(c.card, "Démons"));
  // Aucun candidat : pas de tirage, le flux aléatoire reste intact.
  if (demons.length === 0) return;
  const lie = demons[Math.floor(rng() * demons.length)];
  source.pacteDemonId = lie.instanceId;
  source.pacteBonus = x;
  source.currentAttack += x;
  source.maxHealth += x;
  source.currentHealth += x;
  noterDeclenchement("pacte_du_demon", cleCreature(source));
}

/** Report des dégâts d'une pactisée sur son Démon lié, s'il est encore dans la
 *  main du contrôleur. Écriture DIRECTE des PV : ce ne sont pas des dégâts
 *  infligés au Démon (ni Touché mortel, ni registre, ni report en cascade).
 *  À 0, le balayage des morts l'envoie au cimetière sans effet de mort, et le
 *  recalcul qui suit constate la rupture du pacte. */
function reporterAuPacte(creature: CardInstance, montant: number, controleur: PlayerState | undefined): void {
  if (!creature.pacteDemonId || montant <= 0 || !controleur) return;
  const demon = controleur.hand.find(c => c.instanceId === creature.pacteDemonId);
  if (!demon) return;
  demon.currentHealth = Math.max(0, demon.currentHealth - montant);
}

// ─── Discipline +X/+Y : la condition de parité ──────────────────────────────
//
// Discipline est un Renforcement SOUS CONDITION : mêmes deux faces (créature →
// elle-même, sort → une alliée ciblée), mais le bonus ne tombe que si le
// plateau du déclencheur est « discipliné ».
//
// ⚠️ Ce n'est PAS une aura. Les quatre capacités conditionnelles existantes
// (Pureté, Force des ancêtres, Seuil Sacrificiel, Seuil de colère) se
// recalculent en continu dans recalculateAuras et leur bonus va et vient.
// Discipline lit sa condition UNE FOIS, au déclenchement, et le gain est
// définitif — c'est ce qui a été arbitré avec l'auteur, et c'est pourquoi elle
// vit ici, auprès de Renforcement, et non dans recalculateAuras.

/** Le plateau de `owner` est-il « discipliné » vis-à-vis de `triggerCost` :
 *  tous les coûts qu'on y LIT ont-ils la même parité que lui ?
 *
 *  **Coût VISIBLE** (arbitrage de l'auteur, 2026-12-26, qui remplace le « coût
 *  réel » d'août) : une unité en jeu compte pour le coût que le plateau
 *  affiche, celui de sa carte. Une remise obtenue en main (Concentration…)
 *  reste gravée sur l'instance sans plus rien montrer : la lire ici rendait la
 *  condition invisible — un 6 affiché comptait pour 5, et un plateau tout pair
 *  à l'écran passait pour dépareillé. Le déclencheur suit la même règle : une
 *  unité se lit à son coût de plateau (`coutVisibleSurPlateau`), une action au
 *  coût qu'elle affichait en main quand elle a été jouée.
 *
 *  Le porteur n'est pas exclu du plateau. C'est sans effet dans la quasi-
 *  totalité des cas (il partage sa propre parité par construction), mais ça
 *  tranche le cas de la créature SEULE en jeu : elle est disciplinée.
 *
 *  Plateau VIDE ⇒ vrai, faute de contre-exemple. Le cas ne survient que sur un
 *  déclencheur absent du plateau — un sort sans créature à cibler, ou une
 *  créature déjà retirée en mode « mort » : dans les deux cas il n'y a personne
 *  à renforcer, la valeur de vérité ne décide de rien. */
export function boardIsDisciplined(owner: PlayerState, triggerCost: number): boolean {
  const parite = triggerCost % 2;
  return owner.board.every(c => coutVisibleSurPlateau(c) % 2 === parite);
}

/** Coût qu'une unité AFFICHE une fois en jeu : celui de sa carte, sans les
 *  remises de main. Un JETON a un `mana_cost` de 0 mais le plateau lui montre
 *  son coût de rejeu (`getTokenManaCost`, cf. BoardCreature) : c'est ce chiffre
 *  qui compte — sinon un jeton affiché 1 passait pour pair et cassait une
 *  Discipline sur un plateau tout impair à l'écran. */
export function coutVisibleSurPlateau(c: { card: Card }): number {
  return getTokenManaCost(c.card) ?? 0;
}

/** +X/+Y de l'instance de Discipline portée par `source`, repli sur les valeurs
 *  conférées à l'exécution puis sur 0/0 (Renforcement fait de même : une
 *  Discipline sans valeur ne doit rien donner, pas inventer un 1/1). */
function disciplineValues(source: CardInstance, mode: import("./types").KeywordMode | undefined): { x: number; y: number } {
  const inst = source.card.keyword_instances?.find(i => i.id === "discipline" && i.mode === mode);
  return {
    x: inst?.x ?? source.grantedKeywordX["discipline"] ?? 0,
    y: inst?.y ?? source.grantedKeywordY?.["discipline"] ?? 0,
  };
}

// ─── Usurpation +X/+Y : le compteur de cartes adverses jouées ───────────────
//
// Un Renforcement MULTIPLIÉ : +X/+Y par carte ADVERSE que le contrôleur a jouée
// depuis la main depuis le début de la partie. Comme Discipline, ce n'est pas
// une aura — le multiplicateur est lu au déclenchement et le gain est définitif,
// cumulatif d'un déclenchement à l'autre.

/** La carte appartient-elle à l'ADVERSAIRE de `joueur` ? Vrai propriétaire
 *  (`trueOwnerId` : volée puis revenue en main) ou carte prise dans son deck
 *  (`conqueredFromId` : Conquête, qui remet `trueOwnerId` à null pour que le
 *  conquérant en reste propriétaire pour les zones). */
export function estCarteAdverse(
  inst: Pick<CardInstance, "trueOwnerId" | "conqueredFromId">,
  joueur: Pick<PlayerState, "id">,
): boolean {
  return (inst.trueOwnerId != null && inst.trueOwnerId !== joueur.id)
    || (inst.conqueredFromId != null && inst.conqueredFromId !== joueur.id);
}

/** Incrémente l'historique d'Usurpation si `inst`, que `joueur` vient de JOUER
 *  depuis la main, est une carte adverse. Le drapeau posé sur l'instance
 *  l'exclut de son propre décompte (cf. usurpationCount). */
function compterUsurpation(joueur: PlayerState, inst: CardInstance): void {
  if (!estCarteAdverse(inst, joueur)) return;
  joueur.usurpationPlayed = (joueur.usurpationPlayed ?? 0) + 1;
  inst.usurpationCounted = true;
}

/** Nombre de cartes adverses jouées par `owner` qui comptent pour `source` :
 *  l'historique complet, moins la source elle-même si elle s'y est comptée. */
export function usurpationCount(
  owner: Pick<PlayerState, "usurpationPlayed">,
  source?: Pick<CardInstance, "usurpationCounted"> | null,
): number {
  return Math.max(0, (owner.usurpationPlayed ?? 0) - (source?.usurpationCounted ? 1 : 0));
}

/** +X/+Y de l'instance d'Usurpation portée par `source` (par carte comptée),
 *  repli sur les valeurs conférées puis sur 0/0 — même contrat que Discipline. */
function usurpationValues(source: CardInstance, mode: import("./types").KeywordMode | undefined): { x: number; y: number } {
  const inst = source.card.keyword_instances?.find(i => i.id === "usurpation" && i.mode === mode);
  return {
    x: inst?.x ?? source.grantedKeywordX["usurpation"] ?? 0,
    y: inst?.y ?? source.grantedKeywordY?.["usurpation"] ?? 0,
  };
}

// ─── Esprit de corps : le compteur d'historique et le tirage ────────────────
//
// Esprit de corps est un Renforcement dont la TAILLE vient d'un compteur de
// partie, et dont la RÉPARTITION vient du hasard. Deux fonctions, une pour
// chaque moitié.

/** Combien de points une Esprit de corps de ce joueur gagnerait si elle
 *  déclenchait maintenant : le nombre d'Esprit de corps qu'il a DÉJÀ déclenchés
 *  pendant la partie (toutes porteuses, tous déclencheurs confondus).
 *
 *  Source unique du moteur ET de l'affichage (le « (2) » de la description est
 *  ce même nombre) : les deux ne peuvent donc pas se contredire à l'écran. Le
 *  même nombre vaut pour toutes ses porteuses, en main comme sur le plateau. */
export function espritDeCorpsPoints(owner: PlayerState): number {
  return owner.espritDeCorpsDeclenchements ?? 0;
}

/** Résout Esprit de corps pour `source`, quel que soit le déclencheur.
 *
 *  Les points sont appliqués UN PAR UN, et chacun est annoncé au store via
 *  `sequentialHitsSink`. Appliquer le total d'un coup donnerait exactement le
 *  même état — mais le store ne sait découper une action que par un diff, et
 *  n'aurait donc affiché qu'un seul popup « +3 » : le joueur ne verrait pas la
 *  troupe se renforcer compteur par compteur, ni sur quelle stat chaque tirage
 *  est tombé. C'est le même parti pris que les dégâts point par point du
 *  scatter, qui utilisent le même canal.
 *
 *  Le déclenchement est compté APRÈS le tirage : il ne profite qu'aux
 *  déclenchements suivants. Il compte même quand il ne rapporte rien (le tout
 *  premier gagne 0).
 *
 *  ⚠️ CONTRAT RNG, load-bearing : EXACTEMENT `points` appels à `rng()`, sur tous
 *  les chemins. Le flux aléatoire est partagé et fait partie de l'état répliqué
 *  — un appel de plus d'un côté décale les deux clients pour tout le reste de la
 *  partie. */
function resolveEspritDeCorps(source: CardInstance, owner: PlayerState): void {
  const points = espritDeCorpsPoints(owner);
  owner.espritDeCorpsDeclenchements = points + 1;
  for (let i = 0; i < points; i++) {
    const enAttaque = rng() < 0.5;
    applyRenforcementSelf(source, enAttaque ? 1 : 0, enAttaque ? 0 : 1);
    // Symboles et non mots : ces libellés viennent du moteur, qui ne connaît
    // pas la langue du joueur.
    sequentialHitsSink.push({
      targetInstanceId: source.instanceId,
      type: "buff",
      label: enAttaque ? "+1 ⚔" : "+1 ❤",
    });
  }
}

/** Entrainement X : +X/+X à toutes les créatures EN MAIN du contrôleur de la
 *  même alliance que la source (snapshot au moment du déclenchement). Buff cuit
 *  dans `card.attack/health` (patron permanent, cf. applyRenforcementSelf)
 *  → il persiste ensuite quand la carte est jouée. Les cartes en main sont des
 *  CardInstance affichés avec current*, d'où la mise à jour de current/max. */
function applyEntrainement(
  controller: PlayerState,
  alliance: string | null | undefined,
  x: number,
  sourceInstanceId?: string | null,
): void {
  if (!alliance || x <= 0) return;
  for (const c of controller.hand) {
    if (sourceInstanceId && c.instanceId === sourceInstanceId) continue;
    if (c.card.card_type !== "creature") continue;
    if (c.card.alliance !== alliance) continue;
    c.card = { ...c.card, attack: (c.card.attack ?? 0) + x, health: (c.card.health ?? 0) + x };
    c.currentAttack += x;
    c.currentHealth += x;
    c.maxHealth += x;
    c.lastBuffMode = composedStrikeMode; // couleur de l'effet → teinte du popup
  }
}

// Fortifier +X/+Y : buff PERMANENT de la PREMIÈRE créature du deck du
// propriétaire en partant du dessus (deck[0] = dessus — les sorts au-dessus
// sont sautés). SILENCIEUX : aucune révélation ni animation (décision
// produit), le joueur découvre le bonus en piochant. Deck vide ou sans
// créature → effet perdu sans bruit. Cumulable (deux Fortifier s'empilent).
// Spread OBLIGATOIRE : les exemplaires d'une même carte du deck PARTAGENT le
// même objet Card (createDeckInstances) — muter en place bufferait tous les
// doubles. Le buff voyage avec l'instance à la pioche (drawCard shift→push).
function applyFortifier(owner: PlayerState, x: number, y: number): void {
  if (x <= 0 && y <= 0) return;
  const target = owner.deck.find(c => c.card.card_type === "creature");
  if (!target) return;
  target.card = { ...target.card, attack: (target.card.attack ?? 0) + x, health: (target.card.health ?? 0) + y };
  target.currentAttack += x;
  target.currentHealth += y;
  target.maxHealth += y;
  target.lastBuffMode = composedStrikeMode; // teinte du popup si révélée plus tard
  // Une créature a bien été préparée : le badge peut le dire (sans dire laquelle).
  noteDeckEffect(owner.id, "fortifier", x, y);
}

// Préincanter X : réduction PERMANENTE du coût du PREMIER sort du deck en
// partant du dessus, via manaCostReduction (survit à la pioche : même
// instance). Écrêtage À LA SOURCE (patron distributeDemonCostReductions) :
// le coût effectif ne descend jamais sous 1 ; un sort déjà à coût effectif
// ≤ 1 CONSOMME l'effet sans changement — on ne passe PAS au sort suivant
// (décision produit). Un sort à 0 reste à 0 (pas de réduction négative).
// Silencieux, cumulable jusqu'au plancher.
function applyPreincanter(owner: PlayerState, x: number): void {
  if (x <= 0) return;
  const target = owner.deck.find(c => c.card.card_type === "spell");
  if (!target) return;
  const effective = Math.max(0, getTokenManaCost(target.card) - (target.manaCostReduction ?? 0));
  const applied = Math.min(x, Math.max(0, effective - 1));
  if (applied <= 0) return; // déjà à ≤1 : effet consommé, aucun changement
  target.manaCostReduction = (target.manaCostReduction ?? 0) + applied;
  // `applied` et non `x` : le badge affiche la réduction RÉELLEMENT accordée,
  // écrêtée au plancher de 1 mana. Annoncer −3 pour une remise de −1 mentirait.
  noteDeckEffect(owner.id, "preincanter", applied);
}

/** TACTIQUE X — donne à `recipient` X capacités tirées au hasard parmi celles
 *  des créatures COMMUNES de même coût (vivier de Mutation), copiées EN ENTIER :
 *  X, déclencheur, cibles, effet composé (cf. tactiqueVivier / leguerCapacites).
 *
 *  Tirage par `shuffleArray`, donc par le RNG de `GameState` : les deux clients
 *  tirent la MÊME chose. Un vivier de 0 ou 1 élément ne consomme aucun cran.
 *
 *  Les effets de bord d'un DON sur une unité en jeu sont rejoués pour chaque
 *  mot-clé légué (Bouclier levé, Traque, gardes armées, X gravés), comme
 *  applyGrantedKeyword. */
function appliquerTactique(recipient: CardInstance, x: number): void {
  if (x <= 0) return;
  const tires = shuffleArray(tactiqueVivier(currentCardPools.mutationPool, recipient.card)).slice(0, x);
  if (tires.length === 0) return;
  recipient.card = leguerCapacites(recipient.card, tires);
  for (const { cap } of tires) {
    if (cap.composed) continue;
    const kwId = cap.abilityId;
    if (kwId === "divine_shield") recipient.hasDivineShield = true;
    if (kwId === "charge") recipient.hasSummoningSickness = false;
    rearmGrantedKeyword(recipient, kwId, cap.params?.x);
  }
  stampKeywordXValues(recipient);
}

/** Vrai pendant qu'une portée « toutes » rejoue une capacité curée : la
 *  désignation n'est alors pas CIBLÉE (Ombre, Invisible ne protègent pas
 *  d'un effet de zone), cf. resolveRemontee / resolveRetourDiffere. */
let porteeEnCours = false;

function resolveCuratedKeywordEffect(
  kw: Keyword,
  x: number,
  source: CardInstance,
  owner: PlayerState,
  opponent: PlayerState,
  targetInstanceId?: string,
  inst?: KeywordInstance,
): void {
  // Bruitage de la capacité. Ici plutôt qu'aux 9 appelants : ce résolveur est le
  // point de passage de TOUS les déclencheurs curés hors entrée en jeu (tap,
  // mort, retour, fin de tour, attaque, pioche). `inst.mode` porte le
  // déclencheur réel.
  noteAbilitySfx(kw, keywordModeToTrigger(inst?.mode));
  noterDeclenchement(kw, cleCreature(source));
  revelerOmbreAuDeclenchement(source, keywordModeToTrigger(inst?.mode));
  // PORTÉE « TOUTES » : on rejoue la capacité avec, pour cible explicite,
  // chaque créature du camp visé — le chemin « cible explicite » de chaque cas
  // ci-dessous, sans picker différé ni tirage. Instantané pris avant le premier
  // effet ; la source est exclue.
  const scope = porteeValide(inst?.targetScope, creatureScopes(kw));
  if (scope && !targetInstanceId) {
    const cibles = ciblesDePortee(kw, scope, owner, opponent, source.instanceId);
    const precedent = porteeEnCours;
    porteeEnCours = true;
    try {
      for (const id of cibles) resolveCuratedKeywordEffect(kw, x, source, owner, opponent, id, inst);
    } finally {
      porteeEnCours = precedent;
    }
    return;
  }
  switch (kw) {
    case "execution":
    case "silence":
    case "guerison":
    case "entrave": {
      // Cible explicite (activation, choix différé, portée), sinon elle-même
      // (« S »), sinon choix différé au propriétaire — au hasard à l'attaque.
      const tid = targetInstanceId
        ?? (kwInstanceSoi(inst) ? source.instanceId : deferOrRandomTarget(kw, source, owner, opponent, inst, inst?.x ?? x) ?? undefined);
      if (tid) applyActionCibleeDeCreature(kw, tid, inst?.x ?? x, owner, opponent,
        kw === "execution" ? coutMaxDeclenche(source, kw, inst) : undefined);
      return;
    }
    case "renforcement": {
      // Tap / mort / retour / fin de tour / attaque… : +X/+Y permanent au
      // bénéficiaire réglé (cf. bonusHorsEntree).
      bonusHorsEntree(kw, source, owner, opponent, targetInstanceId, inst, inst?.x ?? 0, inst?.y ?? 0);
      return;
    }
    case "discipline": {
      // Mort / attaque / tap / retour / fin de tour / pioche / PV bas : même
      // buff que Renforcement, mais seulement si le plateau du contrôleur est
      // discipliné au coût VISIBLE de la source, lu à cet instant précis.
      //
      // En mode « mort » la source a déjà quitté le plateau : son coût ne
      // participe donc plus au test, et le gain part avec elle. Ce n'est pas un
      // oubli — Renforcement a exactement la même limite, et l'auteur l'a
      // validée en connaissance de cause.
      //
      // Le bénéficiaire suit le même réglage que Renforcement. Choix différé :
      // X/Y voyagent dans le déclencheur (instance synthétique), et la parité
      // est relue au moment du choix.
      const v = disciplineValues(source, inst?.mode);
      if (boardIsDisciplined(owner, coutVisibleSurPlateau(source))) {
        avecDiscipline(owner, () => bonusHorsEntree(kw, source, owner, opponent, targetInstanceId, inst, inst?.x ?? v.x, inst?.y ?? v.y));
      }
      return;
    }
    case "usurpation": {
      // Mort / attaque / tap / retour / fin de tour / pioche / PV bas : le
      // compteur est un historique du JOUEUR, lu à cet instant (il a pu grossir
      // depuis l'arrivée de la source). Chaque déclenchement AJOUTE son gain.
      //
      // Choix différé : le déclencheur emporte le X/Y PAR CARTE, et le
      // multiplicateur est relu au moment du choix — l'instance synthétique
      // repasse ici avec sa cible, sans quoi le gain serait multiplié deux fois.
      const v = usurpationValues(source, inst?.mode);
      const parCarte = { x: inst?.x ?? v.x, y: inst?.y ?? v.y };
      const n = usurpationCount(owner, source);
      if (n === 0) return;
      bonusHorsEntree(kw, source, owner, opponent, targetInstanceId, inst, parCarte.x * n, parCarte.y * n, parCarte);
      return;
    }
    case "lien_du_sang": {
      // Mort / attaque / tap / retour / fin de tour / pioche / PV bas : la garde
      // relit les PV à chaque déclenchement. À la mort, le héros paie et le gain
      // part au cimetière avec la carte, comme Renforcement.
      resolveLienDuSang(source, owner, inst?.x ?? x, inst?.mode);
      return;
    }
    case "pacte_du_demon": {
      // Hors entrée en jeu : même tirage, lu à l'instant du déclenchement. Un
      // pacte déjà noué ne se renoue pas ; une porteuse qui n'est plus en jeu
      // (mort, retour en main) ne noue rien.
      resolvePacteDuDemon(source, owner, inst?.x ?? x);
      return;
    }
    case "esprit_de_corps": {
      // Mort / attaque / tap / retour / fin de tour / pioche / PV bas : même
      // calcul qu'à l'invocation, lu à l'instant du déclenchement — le
      // compteur de déclenchements a pu grossir depuis que la source est arrivée.
      //
      // Contrairement à Discipline et Renforcement, le mode « mort » n'est pas
      // dégradé : le compteur est un historique du JOUEUR, pas une lecture du
      // plateau, donc il reste exact même quand la source vient de le quitter.
      // Le gain part en revanche au cimetière avec elle — comme ses voisines.
      //
      // En « fin de tour » le bonus retombe à CHAQUE tour, et grossit à chaque
      // déclenchement (le sien compris) : l'empilement est voulu, pas un
      // oubli de garde-fou.
      withComposedMode(inst?.mode, () => resolveEspritDeCorps(source, owner));
      return;
    }
    case "entrainement": {
      // Mort / tap / retour / fin-de-tour : +X/+X aux créatures en main de même
      // alliance que la source (snapshot). La source est exclue (utile en mode
      // retour, où elle vient de rejoindre la main).
      withComposedMode(inst?.mode, () =>
        applyEntrainement(owner, source.card.alliance, inst?.x ?? x, source.instanceId));
      return;
    }
    case "fortifier": {
      // Mort / tap / retour / fin de tour / attaque / pioche / low_hp :
      // +X/+Y permanent à la 1re créature du deck du contrôleur — l'effet ne
      // dépend pas de la présence de la source en jeu.
      withComposedMode(inst?.mode, () =>
        applyFortifier(owner, inst?.x ?? 0, inst?.y ?? 0));
      return;
    }
    case "preincanter": {
      // Idem : le 1er sort du deck du contrôleur coûte X de moins (min 1).
      withComposedMode(inst?.mode, () =>
        applyPreincanter(owner, inst?.x ?? x));
      return;
    }
    case "remontee": {
      // Tap (ou résolution différée) : cible explicite → on résout tout de suite.
      if (targetInstanceId) {
        // Portée « toutes » : chaque cible de la boucle, une à une. Sinon
        // Remontée X : la cible désignée, puis X − 1 au hasard.
        if (porteeEnCours) resolveRemontee(targetInstanceId, source.instanceId, owner, opponent, false, false);
        else resolveRemonteeMultiple([targetInstanceId, ...remonteeCiblesAttaque], inst?.x ?? x, source.instanceId, owner, opponent);
        return;
      }
      // Mort / retour : s'il existe une cible valide, on DIFFÈRE le choix au
      // propriétaire (quel que soit le tour). En mode attaque sans cible
      // pré-désignée, ou sans cible → cible aléatoire / fizzle.
      if (inst?.mode !== "attack" && remonteeTargetIds(owner, opponent, source.instanceId).length > 0) {
        pendingTriggerSink.push({
          id: source.instanceId,
          kw: "remontee",
          // X porté par le choix en attente : en mode mort, la source est déjà
          // au cimetière quand le joueur répond.
          x: inst?.x ?? x,
          controllerId: owner.id,
          sourceInstanceId: source.instanceId,
        });
        return;
      }
      resolveRemonteeMultiple([], inst?.x ?? x, source.instanceId, owner, opponent);
      return;
    }
    case "impact": {
      // Tap (ou résolution différée) : cible explicite → dégâts immédiats.
      if (targetInstanceId) { applyImpactTo(targetInstanceId, x, source, owner, opponent); return; }
      // Mort / retour / fin de tour : s'il existe une cible → on DIFFÈRE au
      // propriétaire (picker interactif, quel que soit le tour). En mode
      // attaque sans cible pré-désignée → cible ALÉATOIRE déterministe (rng
      // semée, comme Remontée).
      const pool = impactTargetIds(owner, opponent);
      if (inst?.mode !== "attack" && pool.length > 0) {
        pendingTriggerSink.push({ id: source.instanceId, kw: "impact", x, controllerId: owner.id, sourceInstanceId: source.instanceId });
        return;
      }
      if (pool.length > 0) applyImpactTo(pool[Math.floor(rng() * pool.length)], x, source, owner, opponent);
      return;
    }
    case "convocation": {
      if (!placeLibreUnite(owner)) return;
      const tmpl = findTokenTemplate(source.card.convocation_token_id);
      if (!tmpl) return;
      const atk = x > 0 ? x : tmpl.attack;
      const hp = x > 0 ? x : tmpl.health;
      let tokenCard: Card = {
        id: -1, name: `Token ${tmpl.race}`.trim(),
        mana_cost: 0, card_type: "creature",
        attack: atk, health: hp,
        effect_text: "",
        keywords: [], spell_keywords: null, spell_effects: null, image_url: null,
        race: tmpl.race,
        alliance: allianceDeJeton(tmpl.race, source.card.alliance),
        faction: source.card.faction,
      };
      tokenCard = applyTokenTemplate(tokenCard, tmpl);
      const token = createCardInstance(tokenCard);
      token.hasSummoningSickness = !hasKw(token, "charge");
      owner.board.push(token);
      break;
    }
    case "infestation": {
      resolveInfestation(source, owner, x);
      break;
    }
    case "dedoublement": {
      // Mort / tap / retour / fin de tour / attaque : crée une copie exacte de
      // la source (même logique que l'effet on-play). Le clone entre frais ;
      // pas de récursion (il n'est pas repassé par un flux de déclenchement).
      if (!placeLibreUnite(owner)) return;
      owner.board.push(makeDedoublementClone(source));
      break;
    }
    case "invocations_multiples": {
      // Mort / attaque / retour / fin de tour / activation : rejoue la série
      // d'invocations. Pool et format viennent des vars module (ce résolveur
      // n'a pas accès au GameState), comme pour "invocation".
      resolveMultipleInvocations(owner, source.card, currentCardPools.allianceCardPool, currentFormatCode);
      break;
    }
    case "compagnons": {
      // Mort / attaque / retour / fin de tour / activation / pioche : mélange
      // les cartes liées dans le deck du contrôleur. Une seule fois par
      // instance (même patron que lowHpTriggerFired — jamais réarmé).
      if (source.compagnonsFired) return;
      source.compagnonsFired = true;
      resolveCompagnons(owner, source.card, currentCardPools.allianceCardPool, currentCardPools.allSpellsPool);
      break;
    }
    case "tuteur": {
      // Mort / attaque / retour / fin de tour / activation / pioche : les cartes
      // liées arrivent en main. Rejoue à chaque déclenchement (pas de garde).
      resolveTuteurLie(owner, source.card, currentCardPools.allianceCardPool, currentCardPools.allSpellsPool);
      break;
    }
    case "convocations_multiples": {
      // Crée tous les tokens configurés (mêmes que l'effet on-play) lors d'un
      // déclenchement mort / tap / retour en main.
      for (const tokenDef of source.card.convocation_tokens ?? []) {
        if (!placeLibreUnite(owner)) break;
        const tmpl = findTokenTemplate(tokenDef.token_id);
        if (!tmpl) continue;
        const atk = tokenDef.attack ?? tmpl.attack;
        const hp = tokenDef.health ?? tmpl.health;
        let tokenCard: Card = {
          id: -1, name: `Token ${tmpl.race}`.trim(),
          mana_cost: 0, card_type: "creature",
          attack: atk, health: hp,
          effect_text: "",
          keywords: [], spell_keywords: null, spell_effects: null, image_url: null,
          race: tmpl.race,
          alliance: allianceDeJeton(tmpl.race, source.card.alliance),
        };
        tokenCard = applyTokenTemplate(tokenCard, tmpl);
        const token = createCardInstance(tokenCard);
        token.hasSummoningSickness = !hasKw(token, "charge");
        owner.board.push(token);
      }
      break;
    }
    case "suprematie": {
      // +1/+1 par carte dans la main du contrôleur (buff de la source).
      const n = owner.hand.length;
      source.summonBonusATK += n;
      source.currentAttack += n;
      source.currentHealth += n;
      source.maxHealth += n;
      break;
    }
    case "ombre_du_passe": {
      // +1/+1 par unité de même race au cimetière (la source est exclue du
      // décompte — utile en mode mort où elle vient d'y être placée).
      if (!source.card.race) break;
      const n = owner.graveyard.filter(c => c.instanceId !== source.instanceId && sharesRace(c.card, source.card) && c.card.card_type === "creature").length;
      source.summonBonusATK += n;
      source.currentAttack += n;
      source.currentHealth += n;
      source.maxHealth += n;
      break;
    }
    case "savant": {
      // +1/+1 par sort dans le cimetière du contrôleur (buff de la source).
      const n = owner.graveyard.filter(c => c.card.card_type === "spell").length;
      source.summonBonusATK += n;
      source.currentAttack += n;
      source.currentHealth += n;
      source.maxHealth += n;
      break;
    }
    case "inspiration": {
      for (let i = 0; i < x; i++) drawCard(owner);
      break;
    }
    case "espionnage": {
      // Le contrôleur de la source espionne son adversaire, quel que soit le
      // déclencheur (mort, pioche, fin de tour, capacité conférée…).
      espionner(opponent);
      break;
    }
    case "afflux": {
      // Tap / mort / retour / fin de tour / attaque / pioche : même gain qu'à
      // l'entrée en jeu. En fin de tour du contrôleur, le mana gagné est perdu
      // aussitôt — c'est l'auteur qui choisit, pas le moteur.
      owner.mana += x;
      break;
    }
    case "incineration": {
      resolveIncineration(incinerationVictim(targetInstanceId, owner, opponent), x);
      break;
    }
    case "enterrement": {
      // Sans cible (mort, fin de tour…) : le repli vise l'adversaire.
      resolveEnterrement(incinerationVictim(targetInstanceId, owner, opponent), x);
      break;
    }
    case "creuser": {
      // Modes curés : aucun picker possible (mort, attaque, tour adverse) — on
      // remonte la première carte révélée, choix par défaut assumé.
      resolveCreuser(owner, x, 0);
      break;
    }
    case "apprentissage": {
      // Fin de tour / attaque / PV bas : aucune fenêtre de choix n'est ouvrable,
      // le sort appris est donc tiré au sort parmi ceux de la main — même parti
      // pris que Divination. (Mort et retour en main ne sont pas proposés : la
      // capacité est dans CURATED_ONBOARD_ONLY_IDS.)
      resolveApprentissage(source, owner, undefined);
      break;
    }
    case "presage": {
      // Mort / attaque / retour / fin de tour / pioche / PV bas : la question
      // est posée au PROPRIÉTAIRE, comme une Sélection (déclencheur `deckPick`,
      // modale ouverte à la fin de l'action). Tirée au hasard sans rien
      // montrer, la capacité semblait ne pas s'être activée deux fois sur trois.
      //
      // Sans réponse (chrono, bot) : désignation AU HASARD, jamais 0 — l'indice
      // 0 est la BONNE réponse, un défaut à 0 ferait réussir Présage à tous les
      // coups sans que personne n'ait rien deviné.
      if (owner.deck.length === 0) break;
      pendingTriggerSink.push({
        id: `${source.instanceId}#presage`,
        controllerId: owner.id,
        sourceInstanceId: source.instanceId,
        deckPick: "presage",
        x: PRESAGE_REVEAL_COUNT,
      });
      break;
    }
    case "retour_differe": {
      resolveRetourDiffere(targetInstanceId, source.instanceId, owner, opponent, false, !porteeEnCours, coutMaxDeclenche(source, kw, inst));
      break;
    }
    case "devoration": {
      resolveDevoration(source, targetInstanceId, owner, opponent, coutMaxDeclenche(source, kw, inst));
      break;
    }
    case "epargne": {
      // `owner` = contrôleur de la créature source, quel que soit le mode
      // (invocation, mort, tap, retour, fin de tour, attaque).
      addEpargne(owner, x);
      break;
    }
    case "foi": {
      addFoi(owner, x);
      break;
    }
    case "conquete": {
      addConquete(owner, x);
      break;
    }
    case "exploration": {
      addExploration(owner, x);
      break;
    }
    case "invention": {
      // `owner` = contrôleur de la source, quel que soit le déclencheur.
      addInvention(owner, partDInstance(inst ?? { id: "invention", x }));
      break;
    }
    case "pillage": {
      for (let i = 0; i < x && opponent.hand.length > 0; i++) {
        discardFromHand(opponent, Math.floor(rng() * opponent.hand.length), [owner, opponent]);
      }
      break;
    }
    case "vampirisme": {
      // Vampirisme ne vise QUE des créatures ennemies, jamais le héros.
      // Cible désignée (tap) : on la draine.
      if (targetInstanceId) {
        const target = opponent.board.find(c => c.instanceId === targetInstanceId);
        if (target) {
          const stolen = Math.min(x, target.currentHealth);
          target.currentHealth -= stolen;
          if (stolen > 0) noteWound(target, woundOriginOf(source));
          source.currentHealth += stolen;
          source.maxHealth += stolen;
          break;
        }
      }
      // Sans cible (attaque, fin/début de tour, mort, blessure… : aucun picker
      // possible) : une créature ennemie ciblable AU HASARD ; s'il n'y en a
      // aucune, l'effet ne fait rien.
      const poolV = opponent.board.filter(c => c.currentHealth > 0 && !hasKw(c, "invisible") && !(hasKw(c, "ombre") && !c.ombreRevealed));
      if (poolV.length > 0) {
        const targetV = poolV[Math.floor(rng() * poolV.length)];
        const stolenV = Math.min(x, targetV.currentHealth);
        targetV.currentHealth -= stolenV;
        if (stolenV > 0) noteWound(targetV, woundOriginOf(source));
        source.currentHealth += stolenV;
        source.maxHealth += stolenV;
      }
      break;
    }
    case "prescience": {
      // Tap-mode only per plan — draw up to X cards.
      for (let i = 0; i < x; i++) drawCard(owner);
      break;
    }
    case "combustion": {
      // Discard one random card from the owner's hand and draw two.
      // Mirrors the on-play effect; safe to fire in death mode too
      // since the owner is still around to draw.
      if (owner.hand.length > 0) {
        discardFromHand(owner, Math.floor(rng() * owner.hand.length), [owner, opponent]);
      }
      drawCard(owner);
      drawCard(owner);
      break;
    }
    case "canon": {
      // Mort / attaque / fin de tour / activation… : même préréglage composé
      // qu'à l'invocation. La source peut avoir quitté le plateau (mode mort) :
      // elle reste l'auteur des dégâts (Riposte, Poison, Touché mortel).
      resolveComposedEffect(canonPreset(inst?.x ?? x), source, owner, opponent, undefined, false,
        { trigger: keywordModeToTrigger(inst?.mode) });
      return;
    }
    case "tempete": {
      // Inflige X dégâts répartis un par un sur les créatures ennemies
      // encore vivantes (cible recalculée à chaque goutte pour ne pas
      // frapper les morts). Ne touche pas le héros. Identique à l'effet
      // d'invocation, rejoué depuis le râle d'agonie (death) ou
      // l'activation (tap).
      for (let drop = 0; drop < x; drop++) {
        const alive = opponent.board.filter((u) => u.currentHealth > 0);
        if (alive.length === 0) break;
        const target = alive[Math.floor(rng() * alive.length)];
        // Capacité de créature (Tempête) : non bloquée par Transcendance.
        dealDamageToCreature(target, 1, false, true, source, false);
        interrompreSurBlessure();
      }
      break;
    }
    case "cataclysme": {
      // X dégâts (plein) à TOUTES les créatures des deux camps, source comprise.
      // Rejoué depuis le râle d'agonie (death) / l'activation (tap) / le retour.
      // Capacité de créature → non bloquée par Transcendance (fromSpell=false).
      for (const c of [...opponent.board, ...owner.board]) {
        dealDamageToCreature(c, x, false, true, source, false);
      }
      break;
    }
    case "deferlement": {
      // X dégâts (plein) à toutes les unités ENNEMIES, depuis n'importe quel
      // déclencheur. Capacité de créature → non bloquée par Transcendance.
      for (const c of [...opponent.board]) {
        dealDamageToCreature(c, x, false, true, source, false);
      }
      break;
    }
    case "appel_de_la_faction": {
      // Mort / attaque / retour / fin de tour / tap : rejoue l'effet
      // d'invocation. Met en jeu gratuitement la 1re unité de même faction
      // (coût ≤ X) trouvée dans le deck, avec mal d'invocation. No-op si la
      // source n'a pas de faction ou si le plateau est plein — mêmes garde-fous
      // que le chemin on-play (engine.ts:playCard). En mode curé, le X vient
      // de l'instance (inst.x) ; à défaut on retombe sur max(1, coût − 1).
      const faction = source.card.faction;
      if (!faction || !placeLibreUnite(owner)) break;
      const cost = inst?.x ?? getCardKwX(source.card, "appel_de_la_faction", inst?.mode, 0);
      const idx = owner.deck.findIndex(c => c.card.faction === faction && c.card.card_type === "creature" && respecteCoutMax(c.card, cost));
      if (idx >= 0) {
        const [called] = owner.deck.splice(idx, 1);
        const calledInstance = createCardInstance(called.card);
        // Traque de l'appelée respectée (cf. chemin on-play / Invocation X).
        calledInstance.hasSummoningSickness = !hasKw(calledInstance, "charge");
        owner.board.push(calledInstance);
      }
      break;
    }
    case "invocation": {
      // Mort / attaque / retour / fin de tour / tap : rejoue l'effet
      // d'invocation. Créature aléatoire de la collection au coût exact X
      // (même alignement que la source, format du match). Le pool et le
      // format viennent des vars module — ce résolveur n'a pas accès au
      // GameState (même patron que Sélection / Concentration).
      resolveInvocationSummon(owner, source.card, x, currentCardPools.allianceCardPool, currentFormatCode);
      break;
    }
    // ─── Chantier « tous déclencheurs » : effets d'invocation rejoués depuis
    // mort / attaque / retour / fin de tour / activation. Règle générale :
    // cible explicite → résolution directe ; sinon, sur le tour du contrôleur
    // (hors mode attaque, flux synchrone sans pause) le choix est DIFFÉRÉ
    // (picker interactif) ; sur le tour adverse ou à l'attaque, cible AU
    // HASARD (rng semée, déterministe entre clients). ───────────────────────
    case "concentration": {
      const xC = inst?.x ?? (parseXValuesFromEffectText(source.card.effect_text)["concentration"] || Math.max(1, Math.floor(source.card.mana_cost / 3)));
      applyConcentration(owner, xC, currentCardPools.allSpellsPool);
      return;
    }
    case "loyaute": {
      // +1 ATK / +1 PV par allié de même race (recompte au déclenchement).
      if (!source.card.race) return;
      const n = owner.board.filter(a => a.instanceId !== source.instanceId && sharesRace(a.card, source.card)).length;
      if (n > 0) {
        source.loyauteATKBonus += n;
        source.loyautePVBonus += n;
        source.currentHealth += n;
        source.maxHealth += n;
      }
      return;
    }
    case "catalyse": {
      if (!source.card.race) return;
      for (const handCard of owner.hand) {
        if (sharesRace(handCard.card, source.card) && handCard.card.card_type === "creature") {
          handCard.card = { ...handCard.card, mana_cost: Math.max(0, handCard.card.mana_cost - 1) };
        }
      }
      return;
    }
    case "profanation": {
      // Restreint aux déclencheurs « sur plateau » (tap / fin de tour / attaque)
      // pour ne jamais auto-exiler la source depuis son propre cimetière.
      const xP = inst?.x ?? (parseXValuesFromEffectText(source.card.effect_text)["profanation"] || Math.max(1, Math.floor(source.card.mana_cost / 2)));
      profaner(source, owner, xP);
      return;
    }
    case "contresort": {
      armerGarde(source, "contresort", inst?.x ?? x);
      return;
    }
    case "exclusion": {
      armerGarde(source, "exclusion", inst?.x ?? x);
      return;
    }
    case "maitre_darme": {
      equiperMaitreDArme(source, owner, opponent);
      return;
    }
    case "transformation": {
      transformer(source, owner, opponent, inst?.linkedCardIds?.[0]);
      return;
    }
    case "solidarite": {
      if (!source.card.race) return;
      const sameRace = owner.board.filter(a => a.instanceId !== source.instanceId && sharesRace(a.card, source.card)).length;
      if (sameRace >= 2) {
        const xS = inst?.x ?? (parseXValuesFromEffectText(source.card.effect_text)["solidarite"] || Math.max(1, Math.floor(source.card.mana_cost / 3)));
        for (let i = 0; i < xS; i++) drawCard(owner);
      }
      return;
    }
    case "appel_supreme": {
      appelSupreme(owner);
      return;
    }
    case "faveur": {
      // Même résolution sur TOUS les déclencheurs, y compris "attack" et "draw"
      // — les deux flux synchrones qui forcent les Sélections au tirage
      // aveugle. Faveur tire déjà au hasard par nature : il n'y a rien à
      // dégrader, donc aucune branche à écrire.
      resolveFaveur(owner, inst?.x ?? 0, inst?.randomX === true, source.card,
        undefined, source.instanceId, inst?.minX);
      return;
    }
    case "forge": {
      // Mêmes règles sur tous les déclencheurs : aucun choix, rien à différer.
      resolveForge(owner, inst?.x ?? undefined, inst?.minX, source.card);
      return;
    }
    case "rassemblement": {
      if (!source.card.race || owner.deck.length === 0) return;
      const xR = inst?.x ?? (parseXValuesFromEffectText(source.card.effect_text)["rassemblement"] || Math.max(1, Math.floor(source.card.mana_cost / 2)));
      const count = Math.min(xR, owner.deck.length);
      const revealed = owner.deck.splice(0, count);
      for (const c of revealed) {
        if (sharesRace(c.card, source.card) && c.card.card_type === "creature" && owner.hand.length < MAX_HAND_SIZE) {
          owner.hand.push(c);
        } else {
          owner.graveyard.push(c);
        }
      }
      return;
    }
    case "instinct_de_meute": {
      const xI = inst?.x ?? (parseXValuesFromEffectText(source.card.effect_text)["instinct_de_meute"] || Math.max(1, Math.floor(source.card.mana_cost / 3)));
      source.instinctDeMeuteX = xI;
      const died = source.card.alliance
        ? owner.graveyard.some(g => g.instanceId !== source.instanceId && g.diedOnTurn === currentTurnNumber && g.card.alliance === source.card.alliance)
          || allieDevoreCeTour(owner, source.card.alliance)
        : false;
      if (died) {
        source.instinctDeMeuteATKBonus += xI;
        source.currentAttack += xI;
        source.currentHealth += xI;
        source.maxHealth += xI;
      }
      return;
    }
    case "convocation_simple": {
      if (!placeLibreUnite(owner)) return;
      const tmplS = findTokenTemplate(source.card.convocation_token_id);
      if (!tmplS) return;
      let tokenCardS: Card = {
        id: -1, name: `Token ${tmplS.race}`.trim(),
        mana_cost: 0, card_type: "creature",
        attack: tmplS.attack, health: tmplS.health,
        effect_text: "",
        keywords: [], spell_keywords: null, spell_effects: null, image_url: null,
        race: tmplS.race,
        alliance: allianceDeJeton(tmplS.race, source.card.alliance),
        faction: source.card.faction,
      };
      tokenCardS = applyTokenTemplate(tokenCardS, tmplS);
      const tokenS = createCardInstance(tokenCardS);
      tokenS.hasSummoningSickness = !hasKw(tokenS, "charge");
      owner.board.push(tokenS);
      return;
    }
    case "domination": {
      // Prend le contrôle PERMANENT d'une unité ennemie au hasard (comme
      // l'effet d'invocation — déjà aléatoire, aucun picker à différer).
      if (opponent.board.length === 0 || !placeLibreUnite(owner)) return;
      // Cible explicite : celle de la portée « toutes ».
      // Domination X : coût ≤ X (X vide ⇒ tout coût).
      const xDom = coutMaxDeclenche(source, kw, inst);
      const prenables = opponent.board.filter(c => respecteCoutMax(c.card, xDom));
      if (prenables.length === 0) return;
      const prise = targetInstanceId
        ? prenables.find(c => c.instanceId === targetInstanceId)
        : prenables[Math.floor(rng() * prenables.length)];
      const idxD = prise ? opponent.board.indexOf(prise) : -1;
      if (idxD < 0) return;
      const stolen = opponent.board.splice(idxD, 1)[0];
      stolen.hasSummoningSickness = true;
      stolen.trueOwnerId = proprietaireApresVol(stolen, owner, opponent);
      owner.board.push(stolen);
      return;
    }
    case "corruption": {
      // Vole une unité ennemie AU HASARD (le fallback aléatoire existe déjà à
      // l'invocation) ; elle gagne Traque et l'agressivité immédiate.
      if (opponent.board.length === 0 || !placeLibreUnite(owner)) return;
      // Corruption X : coût ≤ X (X vide ⇒ tout coût).
      const xCorr = coutMaxDeclenche(source, kw, inst);
      const convertibles = opponent.board.filter(c => respecteCoutMax(c.card, xCorr));
      if (convertibles.length === 0) return;
      const stealTarget = targetInstanceId
        ? convertibles.find(c => c.instanceId === targetInstanceId)
        : convertibles[Math.floor(rng() * convertibles.length)];
      if (!stealTarget) return;
      opponent.board = opponent.board.filter(c => c !== stealTarget);
      stealTarget.originalOwnerId = opponent.id;
      stealTarget.trueOwnerId = proprietaireApresVol(stealTarget, owner, opponent);
      resetTurnStateForNewController(stealTarget);
      poserTraqueDeCorruption(stealTarget);
      owner.board.push(stealTarget);
      return;
    }
    case "exhumation": {
      // Ressuscite une unité du cimetière (coût ≤ X) au hasard — la source est
      // toujours EXCLUE (sinon une Exhumation-mort à X élevé se ressusciterait
      // elle-même en boucle à chaque mort).
      // `inst.x` d'abord, puis le X déclaré dans les capabilities : une capacité
      // portée uniquement par `capabilities` (sans keyword_instances) tombait
      // sinon sur la dérivation `coût - 1`, même défaut que le chemin d'entrée.
      const xE = inst?.x ?? getCardKwX(source.card, "exhumation", inst?.mode, 0);
      const resurrectable = owner.graveyard.filter(c => c.instanceId !== source.instanceId && c.card.card_type === "creature" && respecteCoutMax(c.card, xE));
      if (resurrectable.length === 0 || !placeLibreUnite(owner)) return;
      const targetE = resurrectable[Math.floor(rng() * resurrectable.length)];
      owner.graveyard = owner.graveyard.filter(c => c !== targetE);
      returnInstanceToPlay(targetE);
      targetE.instanceId = generateInstanceId();
      targetE.hasSummoningSickness = !targetE.card.keywords.includes("charge");
      owner.board.push(targetE);
      return;
    }
    case "rappel": {
      // Renvoie une carte du cimetière en main, au hasard, source exclue
      // (le retour-de-soi à la mort est le rôle de Remontée/Résurrection).
      const xR = inst?.x ?? getCardKwX(source.card, "rappel", inst?.mode, 0);
      const recallPool = owner.graveyard.filter(c => c.instanceId !== source.instanceId && respecteCoutMax(c.card, xR));
      if (recallPool.length === 0 || owner.hand.length >= MAX_HAND_SIZE) return;
      const targetR = recallPool[Math.floor(rng() * recallPool.length)];
      owner.graveyard = owner.graveyard.filter(c => c !== targetR);
      returnInstanceToPlay(targetR);
      targetR.instanceId = generateInstanceId();
      owner.hand.push(targetR);
      if (targetR.card.card_type === "creature") triggerReturnToHand(targetR, owner, opponent);
      return;
    }
    case "heritage_du_cimetiere": {
      // Copie les capacités d'une unité du cimetière au hasard (source exclue).
      const graveCreatures = owner.graveyard.filter(c => c.instanceId !== source.instanceId && c.card.card_type === "creature");
      if (graveCreatures.length === 0) return;
      const graveTarget = graveCreatures[Math.floor(rng() * graveCreatures.length)];
      const hKeywords = [...new Set([...source.card.keywords, ...graveTarget.card.keywords])];
      const hInstances = mergeKeywordInstances(source.card.keyword_instances, graveTarget.card.keyword_instances);
      const hCapabilities = mergeComposedCapabilities(source.card.capabilities, graveTarget.card.capabilities);
      source.card = { ...source.card, keywords: hKeywords, keyword_instances: hInstances, capabilities: hCapabilities };
      return;
    }
    case "divination": {
      // Révèle les 3 cartes du dessus, en garde une AU HASARD sur le dessus,
      // replace les autres dessous (pas de modale hors invocation).
      resolveDivination(owner, undefined);
      return;
    }
    case "traque_du_destin": {
      // Révèle X cartes, en ajoute une AU HASARD en main, replace le reste
      // dessous dans un ordre aléatoire. Hors invocation, seules les phases de
      // fin/début de tour du contrôleur ouvrent la modale (déclencheur
      // `deckPick`, cf. advanceTurnPhase) ; ailleurs (mort, attaque, tour
      // adverse) personne ne peut choisir.
      resolveTraqueDuDestin(owner, inst?.x ?? getTraqueDuDestinX(source.card), undefined);
      return;
    }
    case "selection":
    case "selection_magique":
    case "renfort_royal":
    case "tresor": {
      // Sélection « 1 parmi 3 » : la modale s'ouvre TOUJOURS chez le
      // propriétaire, à la fin de l'action qui l'a déclenchée — tour adverse,
      // attaque et pioche compris. Les options sont tirées ICI (RNG semée, donc
      // identiques chez les deux clients) ; le choix n'influe pas sur l'action
      // en cours, la carte part simplement en main. À l'expiration du chrono,
      // autoResolvePendingTriggers tire parmi ces mêmes options.
      const selState = {
        allianceCardPool: currentCardPools.allianceCardPool,
        allSpellsPool: currentCardPools.allSpellsPool,
        players: [owner, opponent],
        currentPlayerIndex: 0,
        // `turnNumber` EST load-bearing : c'est la seule part du germe de tirage
        // qui bouge d'une activation à l'autre. Absent, `state.turnNumber * 1000`
        // vaut NaN, et `NaN & 0xfffffff` vaut 0 — le pseudo-RNG rend alors 0 à
        // chaque appel et propose éternellement les 3 MÊMES cartes, sans la
        // moindre erreur pour le signaler.
        turnNumber: currentTurnNumber,
      } as unknown as GameState;
      const options = selectionCardsForKeyword(kw, selState, inst?.x ?? 0, source.card, undefined, source.instanceId, inst?.randomX === true, inst?.minX);
      if (options.length === 0) return;
      pendingTriggerSink.push({
        id: `${source.instanceId}#${kw}`,
        controllerId: owner.id,
        sourceInstanceId: source.instanceId,
        selectionType: kw,
        selectionOptionIds: options.map(c => c.id),
      });
      return;
    }
    case "affaiblissement": {
      const ax = inst?.x ?? 0;
      const ay = inst?.y ?? 0;
      const resolveAff = (tid: string) => {
        const t = opponent.board.find(c => c.instanceId === tid);
        if (t) applyAffaiblissement(t, ax, ay);
      };
      if (targetInstanceId) { resolveAff(targetInstanceId); return; }
      const tidA = deferOrRandomTarget(kw, source, owner, opponent, inst, ax, ay);
      if (tidA) resolveAff(tidA);
      return;
    }
    case "benediction": {
      const resolveBen = (tid: string) => {
        const t = owner.board.find(c => c.instanceId === tid);
        if (t) { t.currentHealth = t.maxHealth; t.isPoisoned = false; delete t.isPlagued; }
      };
      if (targetInstanceId) { resolveBen(targetInstanceId); return; }
      const tidB = deferOrRandomTarget(kw, source, owner, opponent, inst);
      if (tidB) resolveBen(tidB);
      return;
    }
    case "tactique": {
      // Mort / activation / attaque / fin de tour… : même règle qu'à l'entrée.
      // « Sur elle-même » : la porteuse ; sinon l'alliée désignée, ou un repli.
      if (kwInstanceSoi(inst)) { appliquerTactique(source, x); return; }
      const resolveTac = (tid: string) => {
        const t = owner.board.find(c => c.instanceId === tid && c.instanceId !== source.instanceId);
        if (t) appliquerTactique(t, x);
      };
      if (targetInstanceId) { resolveTac(targetInstanceId); return; }
      const tidT = deferOrRandomTarget(kw, source, owner, opponent, inst);
      if (tidT) resolveTac(tidT);
      return;
    }
    case "sacrifice": {
      // Détruit un allié ciblé, la source gagne ses ATK/PV. Restreint aux
      // déclencheurs « sur plateau » (la source doit profiter du gain).
      const resolveSac = (tid: string) => {
        const t = owner.board.find(c => c.instanceId === tid && c.instanceId !== source.instanceId);
        if (!t) return;
        source.summonBonusATK += t.currentAttack;
        source.currentAttack += t.currentAttack;
        source.currentHealth += t.currentHealth;
        source.maxHealth += t.currentHealth;
        owner.board = owner.board.filter(c => c !== t);
        owner.graveyard.push(t);
        processDeathTriggers([t], owner, opponent);
      };
      if (targetInstanceId) { resolveSac(targetInstanceId); return; }
      const tidS = deferOrRandomTarget(kw, source, owner, opponent, inst);
      if (tidS) resolveSac(tidS);
      return;
    }
    case "permutation": {
      // Échange les PV (courants + max) de la source et d'une unité ennemie.
      // Restreint aux déclencheurs « sur plateau » (l'échange n'a de sens que
      // si la source est vivante).
      const resolvePerm = (tid: string) => {
        const t = opponent.board.find(c => c.instanceId === tid);
        if (!t) return;
        const tempHP = source.currentHealth;
        const tempMaxHP = source.maxHealth;
        source.currentHealth = t.currentHealth;
        source.maxHealth = t.maxHealth;
        t.currentHealth = tempHP;
        t.maxHealth = tempMaxHP;
      };
      if (targetInstanceId) { resolvePerm(targetInstanceId); return; }
      const tidP = deferOrRandomTarget(kw, source, owner, opponent, inst);
      if (tidP) resolvePerm(tidP);
      return;
    }
    case "malediction": {
      // Marque une unité ennemie (exil différé porté par la source — la source
      // doit rester en jeu, d'où la restriction aux déclencheurs sur plateau).
      const resolveMal = (tid: string) => {
        const t = opponent.board.find(c => c.instanceId === tid);
        if (t) maudire(source, t);
      };
      if (targetInstanceId) { resolveMal(targetInstanceId); return; }
      const tidM = deferOrRandomTarget(kw, source, owner, opponent, inst);
      if (tidM) resolveMal(tidM);
      return;
    }
    case "mimique": {
      // Copie les capacités d'une unité ciblée sur la source (sur plateau).
      const resolveMim = (tid: string) => {
        const t = findCreatureOnBoard(owner, tid) ?? findCreatureOnBoard(opponent, tid);
        if (!t || t.instanceId === source.instanceId) return;
        const mKeywords = [...new Set([...source.card.keywords, ...t.card.keywords])];
        const mInstances = mergeKeywordInstances(source.card.keyword_instances, t.card.keyword_instances);
        const mCapabilities = mergeComposedCapabilities(source.card.capabilities, t.card.capabilities);
        source.card = { ...source.card, keywords: mKeywords, keyword_instances: mInstances, capabilities: mCapabilities };
        if (t.hasDivineShield) source.hasDivineShield = true;
      };
      if (targetInstanceId) { resolveMim(targetInstanceId); return; }
      const tidMi = deferOrRandomTarget(kw, source, owner, opponent, inst);
      if (tidMi) resolveMim(tidMi);
      return;
    }
    case "metamorphose": {
      // La source devient une copie exacte d'une unité ciblée (sur plateau).
      const resolveMet = (tid: string) => {
        const t = findCreatureOnBoard(owner, tid) ?? findCreatureOnBoard(opponent, tid);
        if (!t || t.instanceId === source.instanceId) return;
        source.card = { ...t.card };
        source.currentAttack = t.currentAttack;
        source.currentHealth = t.currentHealth;
        source.maxHealth = t.maxHealth;
        source.hasDivineShield = t.hasDivineShield;
      };
      if (targetInstanceId) { resolveMet(targetInstanceId); return; }
      const tidMe = deferOrRandomTarget(kw, source, owner, opponent, inst);
      if (tidMe) resolveMet(tidMe);
      return;
    }
    default:
      // No-op for keywords not yet supported in non-play modes. The
      // Card Forge UI gates which keywords admins can put in death/tap
      // mode, so unsupported entries shouldn't appear in practice.
      break;
  }
}

/** Pool de cibles éligibles d'un mot-clé curé DIFFÉRÉ (picker interactif ou
 *  tirage aléatoire). Partagé par resolveCuratedKeywordEffect (décision différer
 *  vs hasard), autoResolvePendingTriggers (repli chrono), applyOnePendingTrigger
 *  et l'overlay du store (cibles cliquables). */
export function deferredKwTargetIds(
  kw: Keyword | undefined,
  controller: PlayerState,
  other: PlayerState,
  sourceInstanceId: string | null,
): string[] {
  const targetable = (c: CardInstance) => !hasKw(c, "invisible") && !(hasKw(c, "ombre") && !c.ombreRevealed);
  switch (kw) {
    case "remontee":
      return remonteeTargetIds(controller, other, sourceInstanceId);
    case "impact":
      return impactTargetIds(controller, other);
    case "execution": {
      // Exécution X : le plafond se lit sur la créature source.
      const src = sourceInstanceId ? controller.board.find(c => c.instanceId === sourceInstanceId) : undefined;
      return actionCibleeTargetIds(kw, controller, other, sourceInstanceId, src ? coutMaxCible(src.card, kw, false) : undefined);
    }
    case "silence":
    case "guerison":
    case "entrave":
      return actionCibleeTargetIds(kw, controller, other, sourceInstanceId);
    case "malediction": {
      // Malédiction X : seules les créatures de coût ≤ X sont désignables.
      const src = sourceInstanceId ? controller.board.find(c => c.instanceId === sourceInstanceId) : undefined;
      const xMax = src ? maledictionCoutMax(src.card, false) : undefined;
      return other.board.filter(targetable).filter(c => respecteCoutMax(c.card, xMax)).map(c => c.instanceId);
    }
    case "affaiblissement":
    case "permutation":
      return other.board.filter(targetable).map(c => c.instanceId);
    case "benediction":
      return controller.board.map(c => c.instanceId);
    case "tactique":
    case "sacrifice":
    case "renforcement":
    case "discipline":
    case "usurpation":
      return controller.board.filter(c => c.instanceId !== sourceInstanceId).map(c => c.instanceId);
    case "mimique":
    case "metamorphose":
      return [
        ...controller.board.filter(c => c.instanceId !== sourceInstanceId),
        ...other.board.filter(c => targetable(c) && c.instanceId !== sourceInstanceId),
      ].map(c => c.instanceId);
    default:
      return [];
  }
}

/** Décision « différer ou tirer au hasard » d'un mot-clé curé ciblé déclenché
 *  sans cible explicite. Hors mode attaque → pousse un déclencheur interactif
 *  au PROPRIÉTAIRE (quel que soit le tour) et renvoie null. En mode attaque,
 *  la cible aurait dû être pré-désignée (AttackAction.targetMap) : à défaut,
 *  cible au hasard (rng semée). Aucune cible possible → undefined (fizzle). */
function deferOrRandomTarget(
  kw: Keyword,
  source: CardInstance,
  owner: PlayerState,
  opponent: PlayerState,
  inst: KeywordInstance | undefined,
  x?: number,
  y?: number,
): string | null | undefined {
  const pool = deferredKwTargetIds(kw, owner, opponent, source.instanceId);
  if (pool.length === 0) return undefined;
  // Depuis la MAIN ou le CIMETIÈRE (modes de zone conférés), aucun sélecteur ne
  // peut s'ancrer sur la source : tirage au hasard, comme à l'attaque.
  const horsPlateau = inst?.mode === "end_of_turn_in_hand" || inst?.mode === "start_of_turn_in_hand"
    || inst?.mode === "end_of_turn_in_graveyard";
  if (inst?.mode !== "attack" && !horsPlateau) {
    pendingTriggerSink.push({
      id: `${source.instanceId}#${kw}`,
      kw,
      controllerId: owner.id,
      sourceInstanceId: source.instanceId,
      x,
      y,
    });
    return null;
  }
  return pool[Math.floor(rng() * pool.length)];
}

// ============================================================
// TAP ACTIVATION
// ============================================================

export function tapActivate(state: GameState, action: TapActivateAction): GameState {
  const pool = state.allianceCardPool;
  const allPool = state.allSpellsPool;
  const newState = cloneStateForAction(state);
  newState.allianceCardPool = pool;
  newState.allSpellsPool = allPool;

  const player = newState.players[newState.currentPlayerIndex];
  const opponent = newState.players[newState.currentPlayerIndex === 0 ? 1 : 0];
  const source = player.board.find(c => c.instanceId === action.sourceInstanceId);
  if (!source) return state;
  if (!peutActiverPouvoir(source)) return state;

  // Un pouvoir activé fait parler les emblèmes qui guettent l'activation.
  fireEmblemsForEvent("on_activation", player, opponent);

  // Effet composé activable (on_activation) — référencé par uid.
  if (action.composedUid) {
    const cap = getCapabilities(source.card).find(
      c => composeExecutable(c) && c.trigger === "on_activation" && c.uid === action.composedUid,
    );
    if (!cap?.composed) return state;
    engagerPourActivation(source);
    let chosen: string[] | undefined;
    if (action.targetMap) {
      const multi: string[] = [];
      for (let i = 0; action.targetMap[`${cap.uid}#${i}`] != null; i++) multi.push(action.targetMap[`${cap.uid}#${i}`]);
      if (multi.length) chosen = multi;
    }
    if (!chosen && action.targetInstanceId) chosen = [action.targetInstanceId];
    resolveComposedEffect(cap.composed, source, player, opponent, chosen, false,
      { trigger: cap.trigger, capUid: cap.uid });
    settleDeathsBothSides(player, opponent);
    recalculateAuras(player, opponent);
    newState.lastAction = action;
    checkWinCondition(newState);
    return newState;
  }

  const instances = source.card.keyword_instances ?? [];
  const instance = instances[action.instanceIdx];
  if (!instance || instance.mode !== "tap") return state;

  engagerPourActivation(source);
  if (instance.id === "divination") {
    // Divination AU TAP : même règle qu'à l'invocation — le joueur garde la
    // carte de son choix sur le dessus, les autres passent dessous. Le
    // résolveur curé, lui, tire au hasard (« pas de modale hors invocation ») ;
    // c'était indiscernable d'un pouvoir qui ne fait rien, et contraire au
    // texte du mot-clé, qui promet « dans l'ordre choisi ».
    // Index absent (client sans modale, deck trop court) → 0 : on garde la
    // première carte. Déterministe, donc rejouable à l'identique par le pair.
    resolveDivination(player, action.divinationChoiceIndex ?? 0);
  } else if (instance.id === "apprentissage") {
    // Apprentissage AU TAP : le joueur désigne le sort. Sans cette branche le
    // résolveur curé tirerait au hasard — inacceptable ici, la carte retirée de
    // la main est un vrai choix stratégique.
    resolveApprentissage(source, player, action.learnSpellInstanceId);
  } else if (instance.id === "presage") {
    // Présage AU TAP : même règle qu'à l'invocation — le joueur désigne. Sans
    // cette branche le résolveur curé tirerait au hasard, ce qui priverait la
    // capacité de son seul intérêt (reconnaître la carte qu'on vient de
    // remonter). Index absent (client sans modale) → 0, donc désignation juste :
    // déterministe, et rejouable à l'identique par le pair.
    resolvePresage(player, action.divinationChoiceIndex ?? 0);
  } else if (instance.id === "selection" || instance.id === "selection_magique" || instance.id === "renfort_royal" || instance.id === "tresor") {
    // Sélection au tap : la carte choisie (modale « 1 parmi 3 ») est ajoutée en
    // main. Lookup dans les deux pools comme pour l'invocation.
    if (action.selectionCardId != null && player.hand.length < MAX_HAND_SIZE) {
      // Même contrôle qu'à l'entrée en jeu : la carte doit être dans l'offre,
      // recalculée sur l'état d'avant l'action avec les arguments du client.
      const offre = selectionCardsForKeyword(instance.id, state, instance.x ?? 0, source.card, undefined, undefined,
        instance.randomX === true, instance.minX);
      const chosenCard = offre.find(c => c.id === action.selectionCardId);
      if (chosenCard) player.hand.push(createCardInstance(chosenCard));
    }
  } else {
    resolveCuratedKeywordEffect(instance.id, instance.x ?? 1, source, player, opponent, action.targetInstanceId, instance);
  }

  // Le pouvoir curé peut TUER (Impact, Souffle de feu, Douleur…). La branche
  // composée ci-dessus réglait ses morts, pas celle-ci : une unité abattue par
  // une Baliste à Répétition restait affichée à 0 PV.
  settleDeathsBothSides(player, opponent);
  recalculateAuras(player, opponent);
  newState.lastAction = action;
  checkWinCondition(newState);
  return newState;
}

// ============================================================
// PENDING TRIGGER RESOLUTION
// ============================================================

// Résout un déclencheur interactif en attente (le contrôleur a choisi une cible).
// Retire le déclencheur de la file, exécute l'effet (Remontée pour l'instant) ;
// d'éventuels enchaînements s'empilent dans pendingTriggerSink (rattaché par
// applyAction).
/** Dépense du compteur d'Épargne : accorde la carte choisie et remet le
 *  compteur à zéro.
 *
 *  TOUT est re-validé ici, sans exception : cette fonction s'exécute aussi chez
 *  l'ADVERSAIRE au rejeu de l'action, et il n'existe aucune validation serveur
 *  dans ce jeu (le moteur tourne en double, Supabase ne fait que transporter).
 *  Un client modifié pourrait donc réclamer n'importe quelle carte ; les gardes
 *  ci-dessous sont la seule barrière.
 *
 *  Chaque refus renvoie `state` inchangé — en particulier le compteur n'est
 *  JAMAIS remis à zéro sur un refus : une épargne perdue sans contrepartie
 *  serait le pire des échecs silencieux. */
export function spendEpargne(state: GameState, action: SpendEpargneAction): GameState {
  const player = state.players[state.currentPlayerIndex];
  const level = player.epargne ?? 0;
  // Compteur vide (ou capacité jamais déclenchée) : rien à dépenser.
  if (level < 1) return state;
  // Main pleine : on refuse AVANT de consommer, sinon l'épargne partirait en
  // fumée pour une carte que le joueur ne recevrait pas.
  if (player.hand.length >= MAX_HAND_SIZE) return state;

  const pool = state.allianceCardPool;
  if (!pool || pool.length === 0) return state;
  const card = pool.find(c => c.id === action.selectionCardId);
  if (!card) return state;

  // Mêmes règles de pool que l'offre construite côté client
  // (getSelectionCards, dont le coût EXACT est le régime par défaut) : rareté,
  // alignement, et coût exactement égal au compteur.
  if (card.rarity !== "Commune") return state;
  if (card.mana_cost !== level) return state;
  const heroSource = { alliance: player.hero.heroDefinition?.alliance ?? null };
  if (!card.alliance || !alliancesForSelectionAlignment(heroSource, player).has(card.alliance)) return state;

  const newState = cloneStateForAction(state);
  newState.allianceCardPool = pool;
  newState.allSpellsPool = state.allSpellsPool;

  const me = newState.players[newState.currentPlayerIndex];
  me.hand.push(createCardInstance(card));
  me.epargne = 0; // reste à 0 (visible), ne redevient jamais null.
  newState.lastAction = action;
  return newState;
}

/** Coût qu'une DÉCOUVERTE par la Foi retire du compteur : le coût imprimé de
 *  la carte. Une carte du deck ne porte aucune remise (Concentration ne grave
 *  ses réductions que sur les sorts de la MAIN), et les remises de plateau
 *  (Canalisation, Entraide) s'appliquent au moment de JOUER la carte, pas de
 *  la découvrir. */
function foiCostOf(inst: CardInstance): number {
  return Math.max(0, inst.card.mana_cost);
}

/** OFFRE de la Foi : jusqu'à 3 cartes du DECK du joueur courant, de coût ≤ Foi.
 *
 *  Tirage semé sur l'état visible, comme `getSelectionCards` : les deux clients
 *  calculent la même offre sans toucher à la RNG partagée, et le moteur peut la
 *  RECALCULER au rejeu pour vérifier que la carte réclamée en faisait partie.
 *  Le sel (+4242) la distingue d'une Sélection ouverte sur le même état.
 *
 *  Vide dès que le compteur est < 1 : un compteur à 0 ne découvre rien, même
 *  une carte gratuite — sinon un deck plein de 0 se viderait en main sans
 *  jamais rien payer. */
export function getFoiOffer(state: GameState): CardInstance[] {
  const player = state.players[state.currentPlayerIndex];
  const foi = player.foi ?? 0;
  if (foi < 1) return [];
  const eligibles = player.deck.filter(c => foiCostOf(c) <= foi);
  if (eligibles.length === 0) return [];

  const entropy = player.hand.length * 7 + player.board.length * 13 + player.deck.length * 3 + player.graveyard.length * 17 + player.mana * 11;
  let hash = state.turnNumber * 1000 + state.currentPlayerIndex * 100 + entropy + 4242 + graineDePartie(state);
  const pseudoRng = () => {
    hash = (hash * 16807 + 12345) & 0x7fffffff;
    return (hash & 0xfffffff) / 0x10000000;
  };
  const melange = [...eligibles];
  for (let i = melange.length - 1; i > 0; i--) {
    const j = Math.floor(pseudoRng() * (i + 1));
    [melange[i], melange[j]] = [melange[j], melange[i]];
  }
  return melange.slice(0, Math.min(SELECTION_OFFER_COUNT, melange.length));
}

/** Dépense du compteur de FOI : la carte désignée quitte le deck pour la main,
 *  et SEUL son coût est défalqué — le reste du compteur est conservé.
 *
 *  Mêmes principes que `spendEpargne` : tout est re-validé ici parce que la
 *  fonction rejoue aussi chez l'adversaire, et chaque refus renvoie `state`
 *  inchangé (la Foi n'est jamais consommée sans contrepartie). La garde
 *  décisive est l'appartenance à l'offre recalculée : elle couvre à la fois
 *  « la carte est dans mon deck » et « son coût tient dans mon compteur ».
 *
 *  La carte est POUSSÉE en main sans passer par `drawCard` : c'est une
 *  découverte, pas une pioche — les effets « à la pioche » ne s'y déclenchent
 *  pas, et l'ordre du reste du deck n'est pas touché. */
export function spendFoi(state: GameState, action: SpendFoiAction): GameState {
  const player = state.players[state.currentPlayerIndex];
  const foi = player.foi ?? 0;
  if (foi < 1) return state;
  // Main pleine : refus AVANT de consommer, comme pour l'Épargne.
  if (player.hand.length >= MAX_HAND_SIZE) return state;

  const choisie = getFoiOffer(state).find(c => c.instanceId === action.cardInstanceId);
  if (!choisie) return state;
  const cout = foiCostOf(choisie);
  if (cout > foi) return state;

  const newState = cloneStateForAction(state);
  newState.allianceCardPool = state.allianceCardPool;
  newState.allSpellsPool = state.allSpellsPool;

  const me = newState.players[newState.currentPlayerIndex];
  const idx = me.deck.findIndex(c => c.instanceId === choisie.instanceId);
  if (idx < 0) return state;
  const [inst] = me.deck.splice(idx, 1);
  me.hand.push(inst);
  me.foi = foi - cout; // peut rester > 0 ; ne redevient jamais null.
  newState.lastAction = action;
  return newState;
}

/** OFFRE de la Conquête : jusqu'à 3 cartes du deck ADVERSE, sans condition de
 *  coût.
 *
 *  Vide tant que le compteur n'est pas au palier : le seul passage à
 *  MAX_CONQUETE ouvre la découverte. Même tirage semé sur l'état visible que la
 *  Foi (`getFoiOffer`), avec son propre sel (+7777) : les deux clients calculent
 *  la même offre sans toucher à la RNG partagée, et le moteur la RECALCULE au
 *  rejeu pour vérifier que la carte réclamée en faisait partie.
 *
 *  L'entropie mêle les deux camps : le deck adverse est la zone tirée, mais un
 *  état où SEULE ma main a changé doit aussi donner une autre offre. */
export function getConqueteOffer(state: GameState): CardInstance[] {
  const player = state.players[state.currentPlayerIndex];
  const opponent = state.players[1 - state.currentPlayerIndex];
  if ((player.conquete ?? 0) < MAX_CONQUETE) return [];
  if (opponent.deck.length === 0) return [];

  const entropy = player.hand.length * 7 + player.board.length * 13 + player.deck.length * 3 + player.graveyard.length * 17 + player.mana * 11
    + opponent.deck.length * 19 + opponent.hand.length * 23 + opponent.board.length * 29;
  let hash = state.turnNumber * 1000 + state.currentPlayerIndex * 100 + entropy + 7777 + graineDePartie(state);
  const pseudoRng = () => {
    hash = (hash * 16807 + 12345) & 0x7fffffff;
    return (hash & 0xfffffff) / 0x10000000;
  };
  const melange = [...opponent.deck];
  for (let i = melange.length - 1; i > 0; i--) {
    const j = Math.floor(pseudoRng() * (i + 1));
    [melange[i], melange[j]] = [melange[j], melange[i]];
  }
  return melange.slice(0, Math.min(SELECTION_OFFER_COUNT, melange.length));
}

/** Dépense du compteur de CONQUÊTE : la carte désignée quitte le deck ADVERSE
 *  pour MA main, définitivement, et le compteur repart à 0.
 *
 *  Mêmes principes que `spendFoi` : tout est re-validé ici parce que la fonction
 *  rejoue aussi chez l'adversaire, et chaque refus renvoie `state` inchangé. La
 *  garde décisive est l'appartenance à l'offre recalculée, qui couvre à la fois
 *  « le compteur est au palier » et « la carte est bien dans le deck adverse ».
 *
 *  Propriété : la carte n'a AUCUN `trueOwnerId` — le conquérant en est le
 *  propriétaire pour le reste de la partie (cimetière, retours en main, sous le
 *  deck : tout le renvoie chez lui). Seul `conqueredFromId` garde la trace, pour
 *  le marqueur visuel. Les deux cartes non retenues restent à leur place : le
 *  deck adverse n'est pas remélangé, une Divination adverse en cours de tour
 *  reste vraie. */
export function spendConquete(state: GameState, action: SpendConqueteAction): GameState {
  const player = state.players[state.currentPlayerIndex];
  if ((player.conquete ?? 0) < MAX_CONQUETE) return state;
  // Main pleine : refus AVANT de consommer, comme pour l'Épargne et la Foi.
  if (player.hand.length >= MAX_HAND_SIZE) return state;

  const choisie = getConqueteOffer(state).find(c => c.instanceId === action.cardInstanceId);
  if (!choisie) return state;

  const newState = cloneStateForAction(state);
  newState.allianceCardPool = state.allianceCardPool;
  newState.allSpellsPool = state.allSpellsPool;

  const me = newState.players[newState.currentPlayerIndex];
  const them = newState.players[1 - newState.currentPlayerIndex];
  const idx = them.deck.findIndex(c => c.instanceId === choisie.instanceId);
  if (idx < 0) return state;
  const [inst] = them.deck.splice(idx, 1);
  inst.conqueredFromId = them.id;
  inst.originalOwnerId = null;
  inst.trueOwnerId = null;
  me.hand.push(inst);
  me.conquete = 0; // le cycle repart ; à 0 l'UI masque le compteur.
  newState.lastAction = action;
  return newState;
}

/** PRISE EN MAIN de la machine : la carte est fabriquée à partir de l'état
 *  (`buildMachineCard`), poussée en main, et la construction repart d'une
 *  machine vierge (le compteur reste visible, à 0).
 *
 *  Re-validé ici (la fonction rejoue chez l'adversaire) ; chaque refus renvoie
 *  `state` inchangé — la machine n'est jamais perdue sans contrepartie. Le
 *  joueur concerné est `players[currentPlayerIndex]` : « seulement à son tour »
 *  découle de la structure. */
export function takeMachine(state: GameState, action: TakeMachineAction): GameState {
  const player = state.players[state.currentPlayerIndex];
  if (!player.machine || player.machine.inventions < 1) return state;
  if (player.hand.length >= MAX_HAND_SIZE) return state;

  const newState = cloneStateForAction(state);
  newState.allianceCardPool = state.allianceCardPool;
  newState.allSpellsPool = state.allSpellsPool;

  const me = newState.players[newState.currentPlayerIndex];
  const carte = buildMachineCard(me.machine!, me.hero.heroDefinition?.alliance ?? null, newState.machineTemplates);
  me.hand.push(createCardInstance(carte));
  me.machine = machineVierge();
  newState.lastAction = action;
  return newState;
}

/** ÉVEIL — mise en éveil : la carte quitte la MAIN pour la zone d'éveil, avec
 *  autant de points que son `eveil_cost`.
 *
 *  Ne coûte AUCUN mana, volontairement : ce que le joueur engage ici, c'est la
 *  carte (elle devient injouable normalement tant qu'elle est en éveil) et une
 *  place sous le plafond `MAX_EVEIL`. Faire payer l'entrée en plus reviendrait
 *  à taxer deux fois la même décision.
 *
 *  Aucune vérification d'arrivée à ce stade — c'est tout l'intérêt du
 *  mécanisme : on met en éveil une carte qu'on ne peut PAS jouer aujourd'hui.
 *  Le plateau plein, les cibles absentes et les coûts additionnels sont
 *  l'affaire du dernier point (cf. `canArriveFromEveil`). */
export function suspendEveil(state: GameState, action: SuspendEveilAction): GameState {
  const player = state.players[state.currentPlayerIndex];
  if ((player.eveil ?? []).length >= MAX_EVEIL) return state;
  const carte = player.hand.find(c => c.instanceId === action.cardInstanceId);
  if (!carte) return state;
  const cout = getEveilCost(carte.card);
  if (cout < 1) return state;

  const pool = state.allianceCardPool;
  const allPool = state.allSpellsPool;
  const newState = cloneStateForAction(state);
  newState.allianceCardPool = pool;
  newState.allSpellsPool = allPool;

  const me = newState.players[newState.currentPlayerIndex];
  const idx = me.hand.findIndex(c => c.instanceId === action.cardInstanceId);
  if (idx === -1) return state;
  const [instance] = me.hand.splice(idx, 1);
  me.eveil = [...(me.eveil ?? []), { instance, remaining: cout }];
  eveilSink.push({ ownerId: me.id, kind: "suspend", card: instance.card, remaining: cout });
  newState.lastAction = action;
  return newState;
}

/** ÉVEIL — plus gros versement possible EN UNE FOIS sur cette carte.
 *
 *  Deux plafonds, et le second est structurel : le mana disponible, et
 *  `remaining - 1`. Un versement ne peut jamais achever l'éveil, parce que le
 *  dernier point est aussi l'entrée en jeu — le moment où le joueur désigne
 *  les cibles, la place sur le plateau et les coûts additionnels. Le fondre
 *  dans un versement en gros lui retirerait ces choix.
 *
 *  Renvoie 0 quand rien ne peut être versé (plus de mana, ou il ne reste
 *  justement que le dernier point). Source UNIQUE : le moteur borne l'action
 *  avec, l'interface borne son sélecteur avec. */
export function maxEveilPayment(state: GameState, cardInstanceId: string): number {
  const player = state.players[state.currentPlayerIndex];
  const entree = (player.eveil ?? []).find(e => e.instance.instanceId === cardInstanceId);
  if (!entree) return 0;
  return Math.max(0, Math.min(player.mana, entree.remaining - 1));
}

/** ÉVEIL — versement de N points (N mana), N valant 1 par défaut.
 *
 *  Ne descend jamais à 0 : le dernier point passe par `playCard` avec
 *  `fromEveil`, parce qu'il fait aussi entrer la carte en jeu. La borne
 *  `amount <= remaining - 1` ici est donc la moitié d'un couple — l'autre
 *  moitié est la garde `remaining !== 1` de `playCard`. Ensemble, elles rendent
 *  impossible l'état « en éveil à zéro point », qui aurait demandé ses propres
 *  règles.
 *
 *  Le versement est TOUT OU RIEN : un montant trop grand est refusé, jamais
 *  écrêté en silence. Écrêter reviendrait à payer autre chose que ce que le
 *  joueur a demandé — et sur une ressource qu'il ne récupère pas. */
export function payEveil(state: GameState, action: PayEveilAction): GameState {
  const montant = action.amount ?? 1;
  if (!Number.isInteger(montant) || montant < 1) return state;
  if (montant > maxEveilPayment(state, action.cardInstanceId)) return state;

  const pool = state.allianceCardPool;
  const allPool = state.allSpellsPool;
  const newState = cloneStateForAction(state);
  newState.allianceCardPool = pool;
  newState.allSpellsPool = allPool;

  const me = newState.players[newState.currentPlayerIndex];
  const cible = (me.eveil ?? []).find(e => e.instance.instanceId === action.cardInstanceId);
  if (!cible) return state;
  me.mana -= montant;
  cible.remaining -= montant;
  eveilSink.push({ ownerId: me.id, kind: "pay", card: cible.instance.card, remaining: cible.remaining });
  newState.lastAction = action;
  return newState;
}

export function resolvePendingTrigger(state: GameState, action: ResolvePendingTriggerAction): GameState {
  const pool = state.allianceCardPool;
  const allPool = state.allSpellsPool;
  const newState = cloneStateForAction(state);
  newState.allianceCardPool = pool;
  newState.allSpellsPool = allPool;

  const queue = newState.pendingTriggers ?? [];
  const idx = queue.findIndex(t => t.id === action.triggerId);
  if (idx === -1) return state; // déclencheur introuvable → no-op
  const trigger = queue[idx];
  // Une carte qui ne fait pas partie de l'offre est refusée : sans ce contrôle,
  // n'importe quelle carte du vivier pouvait être réclamée.
  if (trigger.selectionOptionIds && action.selectionCardId != null
    && !trigger.selectionOptionIds.includes(action.selectionCardId)) return state;
  queue.splice(idx, 1);
  newState.pendingTriggers = queue;

  applyOnePendingTrigger(newState, trigger, {
    targetInstanceId: action.targetInstanceId,
    targetInstanceIds: action.targetInstanceIds,
    selectionCardId: action.selectionCardId,
    deckChoiceIndex: action.deckChoiceIndex,
    alternativeCapUid: action.alternativeCapUid,
    abilityId: action.abilityId,
  });

  // BALAYAGE DES MORTS. Un choix tranché peut TUER — un Impact de fin de tour
  // désigné sur une créature à 1 PV, une Remontée qui renvoie, un effet composé
  // ciblé. Rien ne le faisait ici : l'effet s'appliquait, les PV tombaient à 0,
  // et la dépouille restait sur le plateau jusqu'à ce qu'une action SUIVANTE
  // (jouer une carte, attaquer) la balaie au passage. C'est le « cadavre qui ne
  // disparaît pas » vu en partie.
  //
  // Le cas se produit surtout hors file de fin de tour : les mots-clés curés
  // interactifs (Impact, Remontée) déposent leur déclencheur SANS suspendre la
  // file, si bien que `finalizeEndOfTurn` — le seul autre balayeur — passe
  // AVANT que les dégâts n'aient eu lieu.
  //
  // `processDeathTriggers` et non un simple retrait : les râles d'agonie de la
  // victime doivent partir, et c'est lui qui pose la frontière d'animation.
  {
    const j0 = newState.players[0];
    const j1 = newState.players[1];
    const morts0 = cleanDeadCreatures(j0);
    const morts1 = cleanDeadCreatures(j1);
    processDeathTriggers(morts0, j0, j1);
    processDeathTriggers(morts1, j1, j0);
  }

  recalculateAuras(newState.players[0], newState.players[1]);
  newState.lastAction = action;
  checkWinCondition(newState);
  // Le choix qui vient d'être tranché a pu vider le pool du choix SUIVANT — ou,
  // par un râle, en déposer un NOUVEAU dans le puits : on le rapatrie avant de
  // décider d'une bascule (même garde que finalizeEndOfTurn), sinon le tour
  // passait par-dessus et le choix du sortant se posait au tour de l'entrant.
  rapatrierLePuits(newState);
  pruneUnresolvableTriggers(newState);

  // Reprise de la séquence de fin de tour dans l'ordre strict du plateau : s'il
  // reste des effets fin-de-tour en file, on les traite (automatiques compris)
  // jusqu'au prochain interactif ou la finalisation. `endOfTurnQueue` défini ⇒
  // on est encore dans la phase d'effets ; undefined ⇒ file épuisée (on est dans
  // la queue de finalisation / Remontée mort), on garde l'ancien comportement.
  if (newState.endTurnPending && newState.endOfTurnQueue !== undefined) {
    return advanceEndOfTurn(newState);
  }
  if (newState.endTurnPending && (newState.pendingTriggers?.length ?? 0) === 0) {
    return finishEndTurn(newState);
  }
  // Reprise de la séquence de DÉBUT de tour, même logique : la file persiste
  // tant qu'un choix la suspend, et se vide (automatiques compris) jusqu'au
  // prochain interactif ou à la finalisation.
  if (newState.startOfTurnQueue !== undefined) {
    return advanceStartOfTurn(newState);
  }
  return newState;
}

/** Cibles désignées d'un déclencheur en attente : la LISTE si l'effet en
 *  demandait plusieurs, sinon la cible unique. `undefined` quand rien n'a été
 *  choisi — et surtout jamais un tableau vide, que `selectComposedTargets`
 *  interpréterait comme « choix fourni », court-circuitant son repli. */
function pendingChoiceIds(
  choice: { targetInstanceId?: string; targetInstanceIds?: string[] },
): string[] | undefined {
  if (choice.targetInstanceIds?.length) return choice.targetInstanceIds;
  return choice.targetInstanceId ? [choice.targetInstanceId] : undefined;
}

/** Résout UN déclencheur interactif sur un choix donné (cible / carte). Partagé
 *  par la résolution manuelle (resolvePendingTrigger) et le repli automatique
 *  (autoResolvePendingTriggers). `newState` est déjà cloné, pools rattachés. */
function applyOnePendingTrigger(
  newState: GameState,
  trigger: import("./types").PendingTrigger,
  choice: { targetInstanceId?: string; targetInstanceIds?: string[]; selectionCardId?: number; deckChoiceIndex?: number; alternativeCapUid?: string; abilityId?: string },
): void {
  const controller = newState.players.find(p => p.id === trigger.controllerId);
  const other = newState.players.find(p => p.id !== trigger.controllerId);

  // SYNERGIE : la réponse est la CAPACITÉ choisie, gravée sur la créature.
  // Réponse absente ou hors liste (délai écoulé, bot, client d'une autre
  // version) ⇒ tirage semé, pour ne jamais laisser la file bloquée.
  if (trigger.kw === "synergie") {
    const porteuse = newState.players.flatMap(p => p.board).find(c => c.instanceId === trigger.sourceInstanceId);
    if (!porteuse || porteuse.synergieAbilityId) return;
    porteuse.synergieAbilityId = choice.abilityId && CAPACITES_SYNERGISABLES.has(choice.abilityId)
      ? choice.abilityId
      : tirerCapaciteSynergie(newState);
    return;
  }

  // « OU » : la réponse ne résout rien par elle-même — elle DÉSIGNE la branche
  // qui reste sur la pile. La résolution suit, par le drainStack de fin
  // d'action, exactement comme si l'auteur n'avait déclaré qu'un seul effet.
  // C'est ce qui préserve l'ordre d'auteur : la branche garde sa place au
  // milieu des autres effets de la carte, elle n'est pas rejouée à la fin.
  if (trigger.alternativeOptions?.length) {
    const stack = newState.effectStack ?? [];
    const groupe = stack.filter(f => f.alternative && !f.alternativeSettled && `${f.originTag}#ou` === trigger.id);
    if (groupe.length === 0) return; // pile déjà vidée (resync, double réponse) → rien à faire
    const gagnante = groupe.find(f => f.capUid === choice.alternativeCapUid)
      // Réponse absente ou inconnue (client d'une autre version, rejeu d'un
      // journal) : on tranche au hasard plutôt que d'abandonner la pile
      // suspendue — un blocage total serait pire qu'une branche imprévue.
      ?? groupe[Math.floor(rng() * groupe.length)];
    trancherLeChoixOu(stack, groupe, gagnante);
    drainStack(newState);
    return;
  }

  // FRAME SUSPENDUE : la cible désignée est gravée dans la frame, qui se
  // résout ensuite à SA place dans la pile. Réponse absente (repli, client
  // d'une autre version) ⇒ tirage parmi les cibles encore valides : laisser la
  // pile suspendue bloquerait tout le plateau.
  if (trigger.frameId) {
    const frame = frameEnAttente(newState, trigger.frameId);
    if (!frame) return; // déjà résolue ou fizzlée (resync, double réponse)
    const pool = endOfTurnTriggerTargets(newState, trigger);
    const valides = (pendingChoiceIds(choice) ?? []).filter(id => pool.includes(id));
    frame.chosenTargetIds = valides.length > 0
      ? valides
      : pool.length > 0 ? [pool[Math.floor(rng() * pool.length)]] : undefined;
    frame.awaitingChoice = false;
    // Plus aucune cible : la frame n'a plus rien à suspendre — noSuspend la
    // laisse se résoudre (à vide) au lieu de reposer la question.
    if (!frame.chosenTargetIds) frame.noSuspend = true;
    drainStack(newState);
    return;
  }

  // EMBLÈME composé « au choix » : même résolution qu'une capacité de créature,
  // mais l'effet se lit sur l'emblème et la source est nulle — il n'y en a plus.
  if (trigger.emblemIndex != null) {
    if (controller && other) {
      const emblem = (controller.emblems ?? [])[trigger.emblemIndex];
      if (emblem?.composed) {
        // Cadence de l'emblème lui-même (fin OU début de tour) : couleur de la
        // flèche et déclencheur transmis à l'effet.
        const cadence = emblem.trigger ?? "on_end_of_turn";
        noterEmblemeDeclenche(controller.id, trigger.emblemIndex);
        withComposedMode(triggerToKeywordMode(cadence), () =>
          resolveComposedEffect(emblem.composed!, null, controller, other,
            pendingChoiceIds(choice), false,
            { trigger: cadence, noSuspend: true }));
        const deadC = cleanDeadCreatures(controller);
        const deadO = cleanDeadCreatures(other);
        processDeathTriggers(deadC, controller, other);
        processDeathTriggers(deadO, other, controller);
      }
    }
  } else if (trigger.delayedSpell) {
    // SORT RETARDÉ : la cible vient d'être désignée, le sort se résout.
    if (controller && other) {
      resolveDelayedSpellWithTargets(newState, controller, other, trigger.delayedSpell, pendingChoiceIds(choice));
    }
  } else if (trigger.capUid) {
    // Variante « fin de tour » : résout l'effet composé sur la cible choisie.
    if (controller && other) {
      const source = controller.board.find(c => c.instanceId === trigger.sourceInstanceId);
      const cap = source ? getCapabilities(source.card).find(c => c.uid === trigger.capUid && c.composed) : undefined;
      if (cap?.composed) {
        withComposedMode(triggerToKeywordMode(cap.trigger), () =>
          // noSuspend : on résout DÉJÀ un choix en attente — un contenu qui
          // voudrait suspendre à son tour (Sélection) doit retomber sur le
          // tirage aléatoire plutôt que d'empiler un second déclencheur.
          resolveComposedEffect(cap.composed!, source ?? null, controller, other,
            // Liste d'abord (effet à plusieurs cibles), repli sur la cible
            // unique historique. Vide ⇒ undefined, pour que selectComposedTargets
            // retombe sur son chemin « choix sans désignation » au lieu de
            // croire qu'on lui a passé une liste de zéro cible.
            pendingChoiceIds(choice), false,
            { trigger: cap.trigger, capUid: trigger.capUid, noSuspend: true }));
        const deadC = cleanDeadCreatures(controller);
        const deadO = cleanDeadCreatures(other);
        processDeathTriggers(deadC, controller, other);
        processDeathTriggers(deadO, other, controller);
      }
    }
  } else if (trigger.deckPick) {
    // Variante « Traque du destin » de fin/début de tour : la carte désignée
    // parmi les X du dessus va en main. Index absent ⇒ tirage au hasard.
    // Variante « Divination » (curée en début/fin de tour, ou composée) : la
    // carte désignée reste dessus, les autres passent dessous. Même repli.
    if (controller && trigger.deckPick === "divination") resolveDivination(controller, choice.deckChoiceIndex);
    // Variante « Présage » hors entrée en jeu : la carte désignée part en main
    // si c'était celle du sommet, puis le deck est remélangé.
    else if (controller && trigger.deckPick === "presage") resolvePresage(controller, choice.deckChoiceIndex);
    else if (controller) resolveTraqueDuDestin(controller, trigger.x ?? 1, choice.deckChoiceIndex);
  } else if (trigger.selectionType) {
    // Variante « Sélection en fin de tour » : la carte choisie va en main.
    if (controller && choice.selectionCardId != null && controller.hand.length < MAX_HAND_SIZE) {
      const chosenCard = newState.allianceCardPool?.find(c => c.id === choice.selectionCardId)
        ?? newState.allSpellsPool?.find(c => c.id === choice.selectionCardId);
      if (chosenCard) controller.hand.push(createCardInstance(chosenCard));
    }
  } else if (trigger.kw === "remontee") {
    if (controller && other) {
      resolveRemonteeMultiple([choice.targetInstanceId], trigger.x ?? 1, trigger.sourceInstanceId, controller, other);
    }
  } else if (trigger.kw === "impact") {
    // X porté par le trigger (la source est au cimetière en mode mort). Source
    // null : pas de vol de vie sur Impact.
    if (controller && other) {
      applyImpactTo(choice.targetInstanceId, trigger.x ?? 0, null, controller, other);
    }
  } else if (trigger.kw) {
    // Mots-clés curés ciblés génériques (Affaiblissement, Bénédiction,
    // Tactique, Sacrifice, Permutation, Malédiction, Mimique, Métamorphose…).
    // La source est relocalisée plateau → cimetière → main (elle a pu mourir
    // entre le déclenchement et le choix) ; introuvable ⇒ fizzle silencieux.
    // La cible explicite court-circuite le defer dans resolveCuratedKeywordEffect.
    if (controller && other && choice.targetInstanceId) {
      const src = controller.board.find(c => c.instanceId === trigger.sourceInstanceId)
        ?? controller.graveyard.find(c => c.instanceId === trigger.sourceInstanceId)
        ?? controller.hand.find(c => c.instanceId === trigger.sourceInstanceId);
      if (src) {
        resolveCuratedKeywordEffect(
          trigger.kw, trigger.x ?? 1, src, controller, other, choice.targetInstanceId,
          { id: trigger.kw, x: trigger.x, y: trigger.y } as KeywordInstance,
        );
        const deadC = cleanDeadCreatures(controller);
        const deadO = cleanDeadCreatures(other);
        processDeathTriggers(deadC, controller, other);
        processDeathTriggers(deadO, other, controller);
      }
    }
  }
}

/** Repli à l'expiration de la fenêtre de choix : tranche au hasard (rng semée
 *  → déterministe entre les deux clients) les choix en tête de file qui
 *  appartiennent au joueur de la tête, en reprenant la séquence de phase entre
 *  chacun. S'arrête dès que la tête appartient à l'AUTRE joueur : il a droit à
 *  sa propre fenêtre. */
export function autoResolvePendingTriggers(state: GameState, action?: AutoResolvePendingTriggersAction): GameState {
  // Idempotence : la tête a changé depuis l'expiration (choix tranché, repli
  // déjà appliqué par l'autre client) ⇒ rien à faire.
  if (action?.headTriggerId && state.pendingTriggers?.[0]?.id !== action.headTriggerId) return state;

  const pool = state.allianceCardPool;
  const allPool = state.allSpellsPool;
  const newState = cloneStateForAction(state);
  newState.allianceCardPool = pool;
  newState.allSpellsPool = allPool;

  newState.lastAction = { type: "auto_resolve_pending_triggers", ...(action?.headTriggerId ? { headTriggerId: action.headTriggerId } : {}) };
  let guard = 0;
  pruneUnresolvableTriggers(newState);
  const proprietaire = newState.pendingTriggers?.[0]?.controllerId;
  // ⚠️ `st` est RÉASSIGNÉ : `advanceEndOfTurn` peut aboutir à `finishEndTurn`,
  // qui termine par `return startTurn(...)` — et `startTurn` CLONE l'état.
  // Ignorer ce retour revenait à jeter tout le début de tour du joueur entrant
  // (ni incrément de tour, ni mana, ni pioche, ni remise à zéro du chrono) : le
  // « il rejoue un tour, et encore, et encore » rapporté en partie.
  let st = newState;
  while ((st.pendingTriggers?.length ?? 0) > 0
    && st.pendingTriggers![0].controllerId === proprietaire && guard++ < 500) {
    const trigger = st.pendingTriggers!.shift()!;
    // Traque du destin / frame suspendue : choice vide ⇒ le résolveur tire
    // lui-même au hasard. Rien à préparer ici.
    let choice: { targetInstanceId?: string; selectionCardId?: number; alternativeCapUid?: string } = {};
    if (trigger.alternativeOptions?.length) {
      const opts = trigger.alternativeOptions;
      choice = { alternativeCapUid: opts[Math.floor(rng() * opts.length)].capUid };
    } else if (trigger.selectionType) {
      const opts = trigger.selectionOptionIds ?? [];
      if (opts.length > 0) choice = { selectionCardId: opts[Math.floor(rng() * opts.length)] };
    } else if (trigger.frameId) {
      // cf. ci-dessus : applyOnePendingTrigger tire parmi les cibles valides.
    } else if (trigger.capUid || trigger.emblemIndex != null || trigger.delayedSpell) {
      // Même pool pour les deux provenances. Un emblème laissé sans choix
      // retombait sur `pool.slice(0, n)` dans selectComposedTargets, c'est-à-
      // dire toujours la première unité du plateau : un repli AUTOMATIQUE
      // déguisé en tirage, et une divergence potentielle avec le client.
      const targets = endOfTurnTriggerTargets(st, trigger);
      if (targets.length > 0) choice = { targetInstanceId: targets[Math.floor(rng() * targets.length)] };
    } else if (trigger.kw) {
      // Pool générique par mot-clé (Remontée, Impact, et tous les curés
      // ciblés du chantier multi-déclencheurs) — cf. deferredKwTargetIds.
      const controller = st.players.find(p => p.id === trigger.controllerId);
      const other = st.players.find(p => p.id !== trigger.controllerId);
      if (controller && other) {
        const targets = deferredKwTargetIds(trigger.kw, controller, other, trigger.sourceInstanceId);
        if (targets.length > 0) choice = { targetInstanceId: targets[Math.floor(rng() * targets.length)] };
      }
    }
    applyOnePendingTrigger(st, trigger, choice);
    // Même balayage que la résolution MANUELLE (cf. resolvePendingTrigger) : un
    // choix tranché au hasard tue tout aussi bien qu'un choix du joueur, et la
    // dépouille resterait sur le plateau jusqu'à l'action suivante.
    {
      const j0 = st.players[0];
      const j1 = st.players[1];
      const morts0 = cleanDeadCreatures(j0);
      const morts1 = cleanDeadCreatures(j1);
      processDeathTriggers(morts0, j0, j1);
      processDeathTriggers(morts1, j1, j0);
    }
    recalculateAuras(st.players[0], st.players[1]);
    checkWinCondition(st);
    rapatrierLePuits(st);
    pruneUnresolvableTriggers(st);
    // Tant qu'un choix du même joueur attend encore, la séquence de phase
    // reste en pause : on ne la reprend qu'une fois sa part de file vidée.
    if ((st.pendingTriggers?.length ?? 0) > 0) continue;
    // Reprise de la file fin-de-tour : résout les automatiques suivants et met
    // éventuellement le prochain interactif en file (nouvelle itération) ou
    // finalise + bascule le tour (finishEndTurn).
    st = st.endTurnPending && st.endOfTurnQueue !== undefined
      ? advanceEndOfTurn(st)
      : st;
    // Même reprise pour un DÉBUT de tour en pause — y compris celui que la
    // bascule ci-dessus vient d'ouvrir (finishEndTurn → startTurn peut lui-même
    // suspendre sur un choix du joueur entrant, que la boucle tranchera s'il
    // s'agit du même joueur, ou laissera à SA fenêtre sinon).
    if (st.startOfTurnQueue !== undefined) st = advanceStartOfTurn(st);
  }

  // Sécurité : plus aucun choix en attente mais la bascule n'est pas faite. Deux
  // situations, et l'ancienne version n'en couvrait qu'une : `endOfTurnQueue`
  // encore DÉFINIE (fût-elle vide) signifie qu'on est au milieu de la séquence
  // d'effets — il faut la reprendre, pas la court-circuiter. Le test
  // `=== undefined` ratait ce cas et laissait le tour en pause pour toujours dès
  // que la file se vidait par PURGE plutôt que par résolution.
  if (st.endTurnPending && (st.pendingTriggers?.length ?? 0) === 0) {
    return st.endOfTurnQueue !== undefined
      ? advanceEndOfTurn(st)
      : finishEndTurn(st);
  }
  // File de DÉBUT de tour encore définie sans choix en attente (vidée par purge
  // plutôt que par résolution) : on la reprend, même raison qu'au-dessus.
  if (st.startOfTurnQueue !== undefined && (st.pendingTriggers?.length ?? 0) === 0) {
    return advanceStartOfTurn(st);
  }
  return st;
}

/** Whether the tap-mode activation of `kw` requires a target. Mirrors
 *  the switch in `getTapActivateTargets` but operates without a state
 *  reference — used by UI shortcuts (double-click activates a tap kw
 *  only when no picker is needed). */
export function tapKeywordNeedsTarget(kw: Keyword, inst?: KeywordInstance): boolean {
  switch (kw) {
    // Selon l'instance : sur elle-même, rien à désigner.
    case "renforcement":
    case "discipline":
    case "usurpation":
    case "tactique":
      return bonusVersAutre(inst);
    // Elle-même (« S ») : rien à désigner.
    case "silence":
    case "guerison":
      return !kwInstanceSoi(inst);
    case "execution":
    case "entrave":
    case "vampirisme":
    case "remontee":
    case "impact":
    case "affaiblissement":
    case "benediction":
    case "sacrifice":
    case "permutation":
    case "malediction":
    case "mimique":
    case "metamorphose":
    case "enterrement":
      return true;
    default:
      return false;
  }
}

/** Targets eligible for a tap-mode activation of `kw`. Returns null when
 *  the keyword doesn't need a picker (auto-resolves on activation). */
export function getTapActivateTargets(state: GameState, kw: Keyword, sourceInstanceId?: string, inst?: KeywordInstance): string[] | null {
  const player = state.players[state.currentPlayerIndex];
  const opponent = state.players[state.currentPlayerIndex === 0 ? 1 : 0];
  // Activation d'une capacité de créature (tap) : Transcendance (immunité aux
  // sorts) ne protège pas la cible ici — seuls Invisible / Ombre non révélée.
  const filterTargetable = (creatures: CardInstance[]) =>
    creatures.filter(c =>
      !hasKw(c, "invisible")
      && !(hasKw(c, "ombre") && !c.ombreRevealed)
    );
  // Portée « toutes » ou « elle-même » : l'activation part sans cible (le bot
  // aléatoire désignait sinon une cible, qui court-circuitait la portée).
  if (inst && (porteeValide(inst.targetScope, creatureScopes(inst.id)) || kwInstanceSoi(inst))) return null;
  switch (kw) {
    case "enterrement":
      // Le joueur dont le deck est enterré : un des deux héros.
      return ["friendly_hero", "enemy_hero"];
    case "vampirisme":
      return filterTargetable(opponent.board).map(c => c.instanceId);
    case "execution":
    case "silence":
    case "guerison":
    case "entrave":
      return actionCibleeTargetIds(kw, player, opponent, sourceInstanceId ?? null,
        kw === "execution" ? (inst?.x ?? undefined) : undefined);
    case "remontee":
      // N'importe quelle unité des deux plateaux (hors source / Ancré / non-ciblable).
      return [...player.board, ...opponent.board]
        .filter(c => canBeRemonteed(c, sourceInstanceId ?? null))
        .map(c => c.instanceId);
    case "impact":
      // Unité ou héros ENNEMI.
      return impactTargetIds(player, opponent);
    case "renforcement":
    case "discipline":
    case "usurpation":
      return bonusVersAutre(inst)
        ? deferredKwTargetIds(kw, player, opponent, sourceInstanceId ?? null)
        : null;
    case "affaiblissement":
    case "benediction":
    case "tactique":
    case "sacrifice":
    case "permutation":
    case "malediction":
    case "mimique":
    case "metamorphose":
      // Mots-clés curés ciblés du chantier multi-déclencheurs : même pool que
      // le picker différé (mort/fin de tour) pour une UX cohérente.
      return deferredKwTargetIds(kw, player, opponent, sourceInstanceId ?? null);
    default:
      return null;
  }
}

// ============================================================
// HERO POWER
// ============================================================

// HeroPowerEffect V2 — see plan and src/lib/game/types.ts for the contract.
//
// 3 modes :
//   - "grant_keyword" : add effect.keywordId to a target creature's keywords.
//   - "spell_trigger" : run resolveSpellKeywords with the matching SpellKeywordInstance.
//   - "aura"          : push a stack onto player.hero.activeAuras and let
//                        recalculateAuras propagate the effect.
//
// Validations run in this order: definition exists, not already used this
// turn, usage limit not exhausted, enough mana. All gated by silent return
// of the unchanged input state on failure (mirrors legacy useHeroPower).
/** Carte « sort » synthétique portant l'effet composé n°`i` d'un pouvoir de
 *  héros en une unique capacité spell_resolution. Utilisée par le calcul des
 *  slots de ciblage ET par la résolution — source unique pour qu'ils ne
 *  divergent pas. uid `hp_<i>` (l'effet 0 garde l'historique "hp_0") → les clés
 *  targetMap concordent entre store et moteur, et les déclencheurs de deux
 *  effets composés ne se confondent pas. Null si cet effet n'est pas composé. */
export function heroPowerSyntheticCard(heroDef: HeroDefinition, i = 0): Card | null {
  const effect = effetsDuPouvoir(heroDef)[i];
  if (!effect || effect.mode !== "composed" || !effect.composed) return null;
  return {
    id: -1, name: heroDef.powerName ?? "Pouvoir", mana_cost: heroDef.powerCost,
    card_type: "spell", attack: 0, health: 0,
    effect_text: heroDef.powerDescription ?? "",
    keywords: [], spell_keywords: null, spell_effects: null, image_url: null,
    capabilities: [{
      uid: uidEffetPouvoir(i), trigger: "spell_resolution", effectKind: "immediate",
      abilityId: "_composed", composed: effect.composed,
    }],
  } as Card;
}

/** Descripteur des slots à CHOISIR par le joueur pour l'effet composé n°`i`
 *  (homogène : une seule capacité, N cibles de même type). Null quand aucun
 *  picker n'est requis (self / hero-only / random / automatic / all / scatter /
 *  effet sur le contrôleur) — résolu alors avec un targetMap vide. */
export function heroPowerComposedChoice(
  heroDef: HeroDefinition,
  i = 0,
): { uid: string; count: number; type: SpellTargetType } | null {
  const synth = heroPowerSyntheticCard(heroDef, i);
  if (!synth) return null;
  const SELECTABLE: SpellTargetType[] = ["any", "any_creature", "friendly_creature", "enemy_creature", "friendly_graveyard_to_board"];
  const slots = getSpellTargetSlots(synth).filter(s => SELECTABLE.includes(s.type));
  if (!slots.length) return null;
  return { uid: slots[0].slot.split("#")[0], count: slots.length, type: slots[0].type };
}

/** Résout l'effet n°`i` du pouvoir — le corps historique de useHeroPower, un
 *  mode à la fois. Les réponses du joueur sont lues PAR EFFET (hero-power.ts). */
function resoudreEffetPouvoir(
  newState: GameState, player: PlayerState, opponent: PlayerState,
  heroDef: HeroDefinition, effect: HeroPowerEffect, i: number, action: HeroPowerAction,
): void {
  switch (effect.mode) {
    case "grant_keyword": {
      // Mode 1 : add the keyword to the targeted creature. Target can be any
      // creature on either board (per design); heroes are not valid targets.
      const targetId = cibleEffetPouvoir(action, i);
      if (!targetId) break;
      const target =
        findCreatureOnBoard(player, targetId)
        ?? findCreatureOnBoard(opponent, targetId);
      if (!target) break;
      applyGrantedKeyword(target, effect.keywordId, effect.params, true);
      break;
    }

    case "spell_trigger": {
      // Mode 2 : prefer the keyword's spell side (resolveSpellKeywords). If
      // that doesn't exist, fall back to creature-only keywords that have a
      // sensible on-play effect we can replay as a hero power (corruption,
      // malediction, …).

      // Ni "convocation" (creature only) ni "convocation_simple" (creature+
      // spell mais avec card.convocation_token_id, pas un tokenId hero) ne
      // disposent d'un chemin SPELL_KEYWORDS qui consommerait le tokenId
      // stocké sur le power_effect du héros. On gère donc les deux ici, avant
      // le lookup générique. La seule différence : "convocation" applique le
      // X (params.amount → token X/X) ; "convocation_simple" garde toujours
      // les stats par défaut du token template.
      if (effect.keywordId === "convocation" || effect.keywordId === "convocation_simple") {
        if (!effect.tokenId) {
          console.warn(
            `[engine] Hero power ${effect.keywordId}: tokenId manquant sur le pouvoir de "${heroDef.name}".`,
          );
        } else if (placeLibreUnite(player)) {
          const tmpl = findTokenTemplate(effect.tokenId);
          if (!tmpl) {
            console.warn(
              `[engine] Hero power ${effect.keywordId}: template introuvable pour tokenId=${effect.tokenId} sur "${heroDef.name}". Available ids:`,
              currentTokenTemplates.map(t => t.id),
            );
          } else {
            const useX = effect.keywordId === "convocation";
            const x = useX ? effect.params?.amount : undefined;
            const atk = x && x > 0 ? x : tmpl.attack;
            const hp = x && x > 0 ? x : tmpl.health;
            let tokenCard: Card = {
              id: -1, name: `Token ${tmpl.race}`.trim(),
              mana_cost: 0, card_type: "creature",
              attack: atk, health: hp,
              effect_text: "",
              keywords: [], spell_keywords: null, spell_effects: null, image_url: null,
              race: tmpl.race,
              alliance: getAllianceForRace(tmpl.race) ?? undefined,
            };
            tokenCard = applyTokenTemplate(tokenCard, tmpl);
            const token = createCardInstance(tokenCard);
            token.hasSummoningSickness = !hasKw(token, "charge");
            player.board.push(token);
          }
        }
        break;
      }

      const spellDef = SPELL_KEYWORDS[effect.keywordId as keyof typeof SPELL_KEYWORDS];
      if (spellDef) {
        const instance: SpellKeywordInstance = {
          id: effect.keywordId as SpellKeywordInstance["id"],
          amount: effect.params?.amount,
          attack: effect.params?.attack,
          health: effect.params?.health,
          // Capacités portant une race/faction (Appel Suprême, Renforcement
          // multiple…) : sans ce passage, le résolveur ne reçoit pas la race
          // et l'effet est un no-op.
          race: effect.race,
          faction: effect.faction,
        };
        // resolveSpellKeywords reads the target from `targetMap["kw_<i>"]`
        // (or `target_0`), not from a key named after the keyword id. The
        // keyword is at index 0 here since the hero power resolves a single
        // instance. Set both for safety.
        const targetMap: Record<string, string> = {};
        const cible = cibleEffetPouvoir(action, i);
        if (cible) {
          targetMap.kw_0 = cible;
          targetMap.target_0 = cible;
        }
        // Selection / Renfort Royal / Sélection magique : the picker stores
        // the chosen card id in `selectionCardId` ; mirror it into every slot
        // the resolver might read so any of the three keywords resolves.
        const selection = selectionEffetPouvoir(action, i);
        if (selection != null) {
          const sid = String(selection);
          targetMap.selection_0 = sid;
          targetMap.renfort_royal_0 = sid;
          targetMap.selection_magique_0 = sid;
          targetMap.tresor_0 = sid;
        }
        // Divination / Présage / Creuser : l'index retenu dans la modale de
        // deck, dans le créneau que lit la forme sort (même conversion que
        // playCard). Sans réponse, le résolveur tire au hasard comme avant.
        const choixDeck = choixDeckEffetPouvoir(action, i);
        if (choixDeck != null) {
          targetMap.divination_0 = String(choixDeck);
          targetMap.presage_0 = String(choixDeck);
          targetMap.creuser_0 = String(choixDeck);
        }
        const ctx: SpellResolutionContext = {
          state: newState,
          caster: player,
          opponent,
          card: {
            id: -1,
            name: heroDef.powerName ?? "Hero power",
            mana_cost: heroDef.powerCost,
            card_type: "spell",
            attack: 0,
            health: 0,
            effect_text: heroDef.powerDescription ?? "",
            keywords: [],
            spell_keywords: [instance],
            spell_effects: null,
            image_url: null,
          },
          targetMap,
          results: {},
          // Un pouvoir de héros n'est pas une carte : son « coût réel » est son
          // coût d'activation, que ni Canalisation ni Concentration ne touchent.
          // C'est donc lui que Discipline compare au plateau si un héros la porte.
          realManaCost: heroDef.powerCost,
        };
        resolveSpellKeywords(ctx, [instance]);
      } else {
        resolveCreatureKeywordAsHeroPower(player, opponent, effect.keywordId, cibleEffetPouvoir(action, i), effect.params);
      }
      // Spell-side effects can kill creatures — clean up deaths so death
      // triggers fire and the board is consistent.
      const pDead = cleanDeadCreatures(player);
      const oDead = cleanDeadCreatures(opponent);
      processDeathTriggers(pDead, player, opponent);
      processDeathTriggers(oDead, opponent, player);
      break;
    }

    case "aura": {
      // Mode 3 : le pouvoir de héros pose un EMBLÈME sur son joueur. Depuis
      // l'ouverture du concept aux cartes, c'est un producteur d'emblème parmi
      // d'autres — même empilement, même stockage (cf. placeEmblem).
      placeEmblem(player, {
        abilityId: effect.keywordId,
        params: effect.params,
        stacks: 1,
        sourceName: player.hero.heroDefinition?.powerName,
      });
      break;
    }

    case "composed": {
      // Mode 4 : effet composé résolu comme un sort lancé par le héros. On
      // réutilise EXACTEMENT le chemin sort (carte synthétique → interpréteur
      // composé via targetMap), suivi du même nettoyage post-sort (morts +
      // râles d'agonie ; recalculateAuras ci-dessous complète la parité).
      const synth = heroPowerSyntheticCard(heroDef, i);
      if (synth) {
        runComposedCapsForCard(synth, "spell_resolution", null, player, opponent, action.targetMap);
        const pDead = cleanDeadCreatures(player);
        const oDead = cleanDeadCreatures(opponent);
        processDeathTriggers(pDead, player, opponent);
        processDeathTriggers(oDead, opponent, player);
      }
      break;
    }
  }

}

export function useHeroPower(state: GameState, action: HeroPowerAction): GameState {
  const pool = state.allianceCardPool;
  const allPool = state.allSpellsPool;
  const newState = cloneStateForAction(state);
  newState.allianceCardPool = pool;
  newState.allSpellsPool = allPool;
  const player = newState.players[newState.currentPlayerIndex];
  const opponent = newState.players[newState.currentPlayerIndex === 0 ? 1 : 0];
  const heroDef = player.hero.heroDefinition;

  if (!heroDef) return state;
  const effets = effetsDuPouvoir(heroDef);
  if (effets.length === 0) return state;
  if (player.hero.heroPowerUsedThisTurn) return state;
  const limit = heroDef.powerUsageLimit ?? null;
  if (limit !== null && (player.hero.heroPowerActivationsUsed ?? 0) >= limit) return state;
  if (player.mana < heroDef.powerCost) return state;
  // Coûts additionnels : tout ou rien, comme pour une carte. Une désignation
  // qui ne correspond pas exactement aux coûts du pouvoir refuse l'activation.
  const couts = coutsDuPouvoir(heroDef);
  if (!coutsPouvoirPayables(player, heroDef)) return state;
  const defausses = action.discardInstanceIds ?? [];
  const replis = action.topdeckInstanceIds ?? [];
  const sacrifices = action.sacrificeInstanceIds ?? [];
  const retraites = action.retreatInstanceIds ?? [];
  if (defausses.length !== couts.discard || replis.length !== couts.topdeck) return state;
  if (sacrifices.length !== couts.sacrifice || retraites.length !== couts.retreat) return state;
  // Défausse et repli puisent dans la même main, sacrifice et retraite dans le
  // même plateau : aucune carte ne paie deux fois.
  const enMain = [...defausses, ...replis];
  const surPlateau = [...sacrifices, ...retraites];
  if (new Set(enMain).size !== enMain.length || new Set(surPlateau).size !== surPlateau.length) return state;
  if (enMain.some(id => !player.hand.some(c => c.instanceId === id))) return state;
  if (surPlateau.some(id => !player.board.some(c => c.instanceId === id))) return state;
  const retraitantes = retraites.map(id => player.board.find(c => c.instanceId === id)!);
  if (retraitantes.some(c => !peutPayerRetraite(c))) return state;
  const retourEnMain = retraitantes.filter(c => !c.trueOwnerId || c.trueOwnerId === player.id).length;
  if (player.hand.length - enMain.length + retourEnMain > MAX_HAND_SIZE) return state;

  player.mana -= heroDef.powerCost;
  // Même ordre de paiement qu'une carte : PV, exil, défausse, repli,
  // sacrifice, retraite.
  if (couts.life > 0) { player.hero.hp -= couts.life; noterBlessureDeSoi(player); }
  if (couts.exile > 0) {
    player.deck.splice(0, couts.exile);
    exileCostSink.push({ ownerId: player.id, count: couts.exile });
  }
  for (const id of defausses) {
    const idx = player.hand.findIndex(c => c.instanceId === id);
    if (idx !== -1) discardFromHand(player, idx, [player, opponent]);
  }
  // Repli à REBOURS : la première carte désignée finit sur le dessus.
  let replies = 0;
  for (let k = replis.length - 1; k >= 0; k--) {
    const idx = player.hand.findIndex(c => c.instanceId === replis[k]);
    if (idx === -1) continue;
    const [carte] = player.hand.splice(idx, 1);
    player.deck.unshift(carte);
    replies++;
  }
  if (replies > 0) topdeckCostSink.push({ ownerId: player.id, count: replies });
  if (sacrifices.length > 0) {
    const sacrifiees: CardInstance[] = [];
    for (const id of sacrifices) {
      const idx = player.board.findIndex(c => c.instanceId === id);
      if (idx === -1) continue;
      const [creature] = player.board.splice(idx, 1);
      player.graveyard.push(creature);
      sacrifiees.push(creature);
    }
    if (sacrifiees.length > 0) processDeathTriggers(sacrifiees, player, opponent);
  }
  for (const id of retraites) {
    const creature = player.board.find(c => c.instanceId === id);
    if (creature) moveBoardUnitToOwnerHand(creature, player, opponent);
  }
  player.hero.heroPowerUsedThisTurn = true;
  player.hero.heroPowerActivationsUsed = (player.hero.heroPowerActivationsUsed ?? 0) + 1;

  // Un coût, puis chaque effet dans l'ordre d'auteur. Morts et râles d'agonie
  // sont réglés APRÈS CHAQUE effet, comme entre deux effets d'un sort : le
  // second voit le plateau que le premier a laissé.
  effets.forEach((effect, i) => {
    resoudreEffetPouvoir(newState, player, opponent, heroDef, effect, i, action);
    const pDead = cleanDeadCreatures(player);
    const oDead = cleanDeadCreatures(opponent);
    processDeathTriggers(pDead, player, opponent);
    processDeathTriggers(oDead, opponent, player);
    recalculateAuras(player, opponent);
  });

  recalculateAuras(player, opponent);
  newState.lastAction = action;
  checkWinCondition(newState);
  return newState;
}

/** L'effet n°`i` demande-t-il une cible au joueur ? */
export function effetPouvoirACible(heroDef: HeroDefinition, i: number): boolean {
  const effect = effetsDuPouvoir(heroDef)[i];
  if (!effect) return false;
  if (effect.mode === "grant_keyword") return true;
  if (effect.mode === "spell_trigger") {
    const spellDef = SPELL_KEYWORDS[effect.keywordId as keyof typeof SPELL_KEYWORDS];
    if (spellDef?.needsTarget) return true;
    // Creature-only keywords with a known on-play effect (corruption, …).
    const creatureTarget = CREATURE_KEYWORD_HERO_POWER_TARGET[effect.keywordId];
    return creatureTarget != null && creatureTarget !== "none";
  }
  if (effect.mode === "composed") return heroPowerComposedChoice(heroDef, i) != null;
  return false; // aura → no target
}

/** Cibles possibles de l'effet n°`i` (pour le joueur actif). */
export function ciblesEffetPouvoir(state: GameState, heroDef: HeroDefinition, i: number): string[] {
  const ids = ciblesEffetPouvoirBrutes(state, heroDef, i);
  // PLAFOND DE COÛT : un pouvoir de héros qui porte Domination X, Exécution X…
  // ne propose que les créatures et objets de coût ≤ X.
  const effect = effetsDuPouvoir(heroDef)[i];
  if (effect?.mode !== "spell_trigger" || !CAPACITES_A_COUT_MAX_CIBLE.has(effect.keywordId ?? "")) return ids;
  return ids.filter((id) => idSousPlafond(id, effect.params?.amount, state.players[0], state.players[1]));
}
function ciblesEffetPouvoirBrutes(state: GameState, heroDef: HeroDefinition, i: number): string[] {
  const player = state.players[state.currentPlayerIndex];
  const opponent = state.players[state.currentPlayerIndex === 0 ? 1 : 0];
  const effect = effetsDuPouvoir(heroDef)[i];
  if (!effect) return [];

  if (effect.mode === "grant_keyword") {
    // Any creature, friendly or enemy. Heroes excluded.
    return [...player.board.map(c => c.instanceId), ...opponent.board.map(c => c.instanceId)];
  }
  if (effect.mode === "spell_trigger") {
    const spellDef = SPELL_KEYWORDS[effect.keywordId as keyof typeof SPELL_KEYWORDS];
    if (spellDef?.needsTarget) {
      switch (spellDef.targetType) {
        case "any":
          return [...player.board.map(c => c.instanceId), ...opponent.board.map(c => c.instanceId), "enemy_hero", "friendly_hero"];
        case "enemy_any":
          return [...opponent.board.map(c => c.instanceId), "enemy_hero"];
        case "enemy_creature":
          return opponent.board.map(c => c.instanceId);
        case "friendly_creature":
          return player.board.map(c => c.instanceId);
        case "friendly_any":
          return [...player.board.map(c => c.instanceId), "friendly_hero"];
        case "any_creature":
          return [...player.board.map(c => c.instanceId), ...opponent.board.map(c => c.instanceId)];
        case "any_creature_or_item":
          return [
            ...player.board.map(c => c.instanceId), ...opponent.board.map(c => c.instanceId),
            ...objetsDe(player).map(o => o.instanceId), ...objetsDe(opponent).map(o => o.instanceId),
          ];
        default:
          return [];
      }
    }
    // Creature-only keyword fallback (corruption / malediction / …).
    const creatureTarget = CREATURE_KEYWORD_HERO_POWER_TARGET[effect.keywordId];
    if (creatureTarget === "enemy_creature") return opponent.board.map(c => c.instanceId);
    if (creatureTarget === "friendly_creature") return player.board.map(c => c.instanceId);
    if (creatureTarget === "any_creature") {
      return [...player.board.map(c => c.instanceId), ...opponent.board.map(c => c.instanceId)];
    }
    return [];
  }
  if (effect.mode === "composed") {
    const choice = heroPowerComposedChoice(heroDef, i);
    const synth = heroPowerSyntheticCard(heroDef, i);
    if (!choice || !synth) return [];
    // Exhumation composée : cibles cimetière filtrées par coût (getSpellTargets
    // ne filtrerait pas). Sinon chemin plateau/héros standard.
    if (choice.type === "friendly_graveyard_to_board") return getComposedGraveyardTargets(state, synth, choice.uid);
    return getSpellTargets(state, synth, choice.type);
  }
  return []; // aura → no target
}

/** Le joueur peut-il payer INTÉGRALEMENT les coûts additionnels du pouvoir ?
 *  Mêmes règles que pour une carte : les PV ne tuent pas le héros, défausse et
 *  repli puisent dans la même main, sacrifice et retraite dans le même plateau,
 *  et la main doit pouvoir accueillir les unités qui battent en retraite. */
export function coutsPouvoirPayables(player: PlayerState, heroDef: HeroDefinition): boolean {
  const c = coutsDuPouvoir(heroDef);
  if (c.life > 0 && player.hero.hp - c.life <= 0) return false;
  if (c.exile > player.deck.length) return false;
  if (player.hand.length < c.discard + c.topdeck) return false;
  if (player.board.length < c.sacrifice + c.retreat) return false;
  // Les unités sacrifiées ne peuvent pas aussi battre en retraite : il faut
  // assez d'unités non Ancrées une fois les sacrifices mis de côté.
  const mobiles = player.board.filter(peutPayerRetraite).length;
  if (mobiles < c.retreat) return false;
  return retraitePossible(player, c.retreat, player.hand.length - c.discard - c.topdeck);
}

export function canUseHeroPower(state: GameState): boolean {
  const player = state.players[state.currentPlayerIndex];
  const heroDef = player.hero.heroDefinition;
  if (!heroDef) return false;
  const effets = effetsDuPouvoir(heroDef);
  if (effets.length === 0) return false;
  if (player.hero.heroPowerUsedThisTurn) return false;
  const limit = heroDef.powerUsageLimit ?? null;
  if (limit !== null && (player.hero.heroPowerActivationsUsed ?? 0) >= limit) return false;
  if (player.mana < heroDef.powerCost) return false;
  if (!coutsPouvoirPayables(player, heroDef)) return false;
  // Arbitrage auteur : un effet ciblé SANS aucune cible bloque le pouvoir —
  // on ne paie jamais pour un effet perdu.
  for (let i = 0; i < effets.length; i++) {
    if (effetPouvoirACible(heroDef, i) && ciblesEffetPouvoir(state, heroDef, i).length === 0) return false;
  }
  return true;
}

/** Au moins un effet du pouvoir demande-t-il une cible ? */
export function heroPowerNeedsTarget(heroDef: HeroDefinition): boolean {
  return effetsDuPouvoir(heroDef).some((_, i) => effetPouvoirACible(heroDef, i));
}

/** Cibles du PREMIER effet ciblé (façade historique, mono-effet). */
export function getHeroPowerTargets(state: GameState, heroDef: HeroDefinition): string[] {
  const i = effetsDuPouvoir(heroDef).findIndex((_, k) => effetPouvoirACible(heroDef, k));
  return i < 0 ? [] : ciblesEffetPouvoir(state, heroDef, i);
}

// ============================================================
// MULLIGAN
// ============================================================

export function applyMulligan(state: GameState, action: MulliganAction): GameState {
  const pool = state.allianceCardPool;
  const allPool = state.allSpellsPool;
  const newState = cloneStateForAction(state);
  newState.allianceCardPool = pool;
  newState.allSpellsPool = allPool;
  const playerIndex = newState.players.findIndex(p => p.id === action.playerId);
  if (playerIndex === -1) return state;

  if (action.replacedInstanceIds && action.replacedInstanceIds.length > 0) {
    const player = newState.players[playerIndex];
    const kept = player.hand.filter(c => !action.replacedInstanceIds.includes(c.instanceId));
    const replaced = player.hand.filter(c => action.replacedInstanceIds.includes(c.instanceId));
    const drawn = player.deck.splice(0, replaced.length);
    player.deck.push(...replaced);
    player.hand = [...kept, ...drawn];
  }

  newState.mulliganReady[playerIndex] = true;

  if (newState.mulliganReady[0] && newState.mulliganReady[1]) {
    newState.players[0].deck = shuffleArray(newState.players[0].deck);
    newState.players[1].deck = shuffleArray(newState.players[1].deck);

    const secondPlayerIndex = newState.currentPlayerIndex === 0 ? 1 : 0;
    // Étincelle de Mana depuis le pool (porte l'illustration et le nom FR de la
    // base) ; sinon repli dégradé. Voir mana-spark.ts pour la tolérance aux
    // variantes d'écriture — une égalité stricte sur "Mana Spark" échouait.
    const poolManaSpark = newState.allianceCardPool?.find(isManaSpark);
    const manaSpark: Card = poolManaSpark ?? MANA_SPARK_FALLBACK;
    newState.players[secondPlayerIndex].hand.push(createCardInstance(manaSpark));
    newState.phase = "playing";
    return startTurn(newState);
  }

  return newState;
}

// ============================================================
// ACTION DISPATCH
// ============================================================

export function applyAction(state: GameState, action: GameAction): GameState {
  // Make token templates available to all engine functions
  currentTokenTemplates = state.tokenTemplates ?? [];
  currentTurnNumber = state.turnNumber;
  tourNeutralisation = state.turnNumber;
  currentPlayerIds = state.players.map(p => p.id);
  // Vidé ici, repositionné par cloneStateForAction dans chaque handler : jamais
  // de référence héritée de l'action précédente (cf. la déclaration).
  currentBoardPlayers = [];
  // Filet : le try/finally de triggerOnDraw le ramène déjà à 0, mais une action
  // qui jetterait en plein enchaînement laisserait sinon le compteur en l'air
  // et brûlerait la marge de la SUIVANTE.
  drawTriggerDepth = 0;
  currentCardPools = { allianceCardPool: state.allianceCardPool, allSpellsPool: state.allSpellsPool, mutationPool: state.mutationPool, linkedCardPool: state.linkedCardPool };
  currentFormatCode = state.formatCode ?? null;
  pendingTriggerSink = [];
  frameSink = [];
  sequentialHitsSink = [];
  damageLedgerSink = [];
  drawTriggerSink = [];
  faveurSink = [];
  devorationSink = [];
  explorationSink = [];
  emblemFireSink = [];
  disciplineSink = [];
  disciplineEnCours = null;
  fureurEnAttente = [];
  abilitySfxSink = [];
  exileCostSink = [];
  topdeckCostSink = [];
  eveilSink = [];
  animationCheckpointSink = [];
  currentActionState = null;
  // Après la remise à zéro des registres séquentiel / dégâts, que l'empreinte lit.
  empreinteDepart = empreinteVisible(state);
  deckEffectSink = [];
  compagnonsSink = [];
  enterrementSink = [];
  eclosionSink = [];
  lethalSpellActive = false;
  trampleSpellCasterId = null;
  woundSink = [];
  reponseBlessureEnCours = 0;
  damageOriginCtx = null;
  powerStrikeSink = [];
  composedStrikeMode = undefined;
  pacteMortel = false;
  // GARDES DE PHASE — le moteur est la seule barrière commune aux deux clients
  // et au rejeu serveur ; les gardes du store ne valent que pour le client local.
  // Une partie terminée n'accepte plus rien (un second abandon inversait le
  // vainqueur) ; un mulligan hors phase, ou rejoué par le même joueur,
  // remélangeait les decks et relançait le tour ; la phase mulligan n'accepte
  // qu'un mulligan ou un abandon.
  if (state.phase === "finished") return state;
  if (action.type === "mulligan") {
    const idx = state.players.findIndex(p => p.id === action.playerId);
    if (state.phase !== "mulligan" || idx === -1 || state.mulliganReady[idx]) return state;
  } else if (state.phase === "mulligan" && action.type !== "concede") {
    return state;
  }
  // Indice cosmétique (hors hash) : on efface la provenance de buff sur toutes
  // les instances pour que le popup « +X/+Y » de CETTE action ne soit teinté
  // que par un effet déclenché MAINTENANT — sinon un mode périmé d'une action
  // précédente pourrait mal colorer un buff non-composé (aura, mot-clé) ultérieur.
  for (const p of state.players) {
    for (const c of p.board) c.lastBuffMode = undefined;
    for (const c of p.hand) c.lastBuffMode = undefined;
  }
  // Annonces de sorts relancés (hors hash) : registre porté par l'ÉTAT, pas par
  // un puits de module — il n'était donc jamais remis à zéro ici. Un état
  // engagé qui le portait encore le faisait REJOUER par l'action suivante : le
  // sort retardé de début de tour se ré-annonçait à la première carte jouée.
  state.recastEvents = undefined;
  // Load the RNG position carried in the state so this action's random draws
  // continue the exact stream both clients share (rather than a module
  // singleton that can drift). Written back into `result` below.
  if (state.rngState !== undefined) rngState = state.rngState;

  let result: GameState;
  switch (action.type) {
    case "mulligan": result = applyMulligan(state, action); break;
    case "play_card": result = playCard(state, action); break;
    case "attack": result = attack(state, action); break;
    case "end_turn": {
      const forfait = forfaitPourInactivite(state, action);
      if (forfait) { result = forfait; break; }
      // Attaque restée suspendue (reprise jamais émise — client déconnecté) :
      // son combat se joue avant la fin du tour. S'il pose à son tour un choix,
      // la fin de tour attendra la prochaine demande.
      if (!state.attaqueSuspendue || (state.pendingTriggers?.length ?? 0) > 0) {
        result = endTurn(state);
        break;
      }
      const repris = attack(state, { type: "attack", ...state.attaqueSuspendue, reprise: true });
      result = pendingTriggerSink.length > 0 ? repris : endTurn(repris);
      break;
    }
    case "hero_power": result = useHeroPower(state, action); break;
    case "tap_activate": result = tapActivate(state, action); break;
    case "equip_item": result = equipItem(state, action); break;
    case "sacrifice_item": result = sacrificeItem(state, action); break;
    case "concede": result = concede(state, action); break;
    case "resolve_pending_trigger": result = resolvePendingTrigger(state, action); break;
    case "spend_epargne": result = spendEpargne(state, action); break;
    case "spend_foi": result = spendFoi(state, action); break;
    case "spend_conquete": result = spendConquete(state, action); break;
    case "take_machine": result = takeMachine(state, action); break;
    case "suspend_eveil": result = suspendEveil(state, action); break;
    case "pay_eveil": result = payEveil(state, action); break;
    case "mutate_card": result = mutateCard(state, action); break;
    case "auto_resolve_pending_triggers": result = autoResolvePendingTriggers(state, action); break;
    default: result = state;
  }

  if (result !== state && state.regles?.forfaitInactivite && result.finPar !== "inactivite") noterActivite(state, action, result);

  // Fureurs réveillées par des dégâts HORS combat pendant l'action.
  if (result !== state) resoudreFureursEnAttente(result);

  // Pacte du Démon : pactes rompus pendant l'action, et morts qui en découlent.
  // Avant les balayages ci-dessous, pour que leurs effets de mort y passent.
  if (result !== state && result.phase === "playing") reglerPactesRompus(result);

  // « Sous 15 PV » : balayage post-action (couvre dégâts au héros, coût en
  // vie, fatigue… quel que soit le handler). Les frames poussées sont résolues
  // par le drainStack juste en dessous.
  if (result !== state) checkLowHpTriggers(result);
  // Blessure : règle les blessures posées par les chemins EN LIGNE de l'action
  // (combat, sort, fin de tour, tick de Poison).
  if (result !== state) checkWoundTriggers(result);

  // Branches d'un « OU » émises par les chemins EN LIGNE : elles rejoignent la
  // pile juste avant le drain, pour que la question se pose comme pour un effet
  // d'entrée en jeu.
  if (frameSink.length > 0 && result !== state) {
    pushFrames(result, frameSink);
    frameSink = [];
  }

  // Vide la pile d'effets LIFO produite pendant l'action (interruption +
  // résolution des morts via settleDeaths). No-op tant qu'aucun producteur n'a
  // poussé de frame (migration incrémentale). Suspend si un choix joueur reste
  // requis (la pile persiste alors dans l'état).
  if (result !== state) drainStack(result);
  if (result !== state) rendreAuxCimetieresDOrigine(result);

  // Un effet « Sous 15 PV » résolu dans ce drain peut avoir tué un héros — les
  // handlers ont déjà tranché AVANT ce drain, il faut re-vérifier après.
  if (result !== state && result.phase === "playing") checkWinCondition(result);

  // SYNERGIE — armement à l'arrivée. Toute créature en jeu qui porte Synergie
  // sans capacité choisie reçoit un choix en attente, quelle que soit la façon
  // dont elle est arrivée (jouée, invoquée, ressuscitée, jeton) : les créatures
  // invoquées ne déclenchent aucun effet d'entrée, un balayage est le seul
  // point de passage commun.
  if (result !== state && result.phase === "playing") {
    for (const p of result.players) {
      for (const c of p.board) {
        if (c.synergieAbilityId || c.currentHealth <= 0 || !hasKw(c, "synergie" as Keyword)) continue;
        const id = `${c.instanceId}#synergie`;
        if ((result.pendingTriggers ?? []).some(t => t.id === id) || pendingTriggerSink.some(t => t.id === id)) continue;
        pendingTriggerSink.push({ id, kw: "synergie" as Keyword, controllerId: p.id, sourceInstanceId: c.instanceId });
      }
    }
  }

  // Rattache les déclencheurs interactifs créés pendant cette action (mort /
  // retour de Remontée au tour du contrôleur) à l'état retourné.
  if (pendingTriggerSink.length > 0 && result !== state) {
    result.pendingTriggers = [...(result.pendingTriggers ?? []), ...pendingTriggerSink];
  }
  // Rattache les points séquentiels (scatter/Tempête) émis pendant l'action,
  // dans l'ordre, pour que le store anime un popup + un burst par point.
  if (sequentialHitsSink.length > 0 && result !== state) {
    result.sequentialHits = [...(result.sequentialHits ?? []), ...sequentialHitsSink];
  }
  // Rattache le registre des dégâts appliqués : le store s'en sert UNIQUEMENT
  // pour les créatures mortes pendant l'action (les survivantes restent
  // couvertes par le diff de PV, qui gère aussi les baisses non-dégât).
  if (damageLedgerSink.length > 0 && result !== state) {
    result.damageLedger = [...(result.damageLedger ?? []), ...damageLedgerSink];
  }
  // Rattache les cartes dont l'effet « à la pioche » a résolu, dans l'ordre de
  // pioche, pour que le store les révèle comme des sorts lancés.
  if (drawTriggerSink.length > 0 && result !== state) {
    result.drawTriggerEvents = [...(result.drawTriggerEvents ?? []), ...drawTriggerSink];
  }
  // Rattache les cartes offertes par une Faveur, dans l'ordre où elles ont été
  // tirées, pour que le store les révèle aux DEUX joueurs.
  if (faveurSink.length > 0 && result !== state) {
    result.faveurEvents = [...(result.faveurEvents ?? []), ...faveurSink];
  }
  // Rattache les unités dévorées hors du terrain, pour que le store les montre.
  if (devorationSink.length > 0 && result !== state) {
    result.devorationEvents = [...(result.devorationEvents ?? []), ...devorationSink];
  }
  // Rattache les gains d'Exploration, dans l'ordre : le store ne peut pas les
  // déduire d'un diff, le palier ayant déjà fait redescendre le compteur.
  if (explorationSink.length > 0 && result !== state) {
    result.explorationEvents = [...(result.explorationEvents ?? []), ...explorationSink];
  }
  if (emblemFireSink.length > 0 && result !== state) {
    result.emblemFireEvents = [...(result.emblemFireEvents ?? []), ...emblemFireSink];
  }
  if (disciplineSink.length > 0 && result !== state) {
    result.disciplineEvents = [...(result.disciplineEvents ?? []), ...disciplineSink];
  }
  // SINGULIER : dernier alignement de l'action. Couvre les changements de
  // contrôle (Conquête, Corruption, Domination) et toute carte créée depuis le
  // dernier recalcul d'auras, pour que l'état publié — hashé, affiché — soit
  // cohérent pour les deux clients.
  if (result !== state) {
    // Même ordre qu'en tête de recalculateAuras : lever, Singulier, poser.
    const [p0, p1] = result.players;
    leverNeutralisations(p0, p1, tourNeutralisation);
    syncSingulier(result);
    poserNeutralisations(p0, p1, tourNeutralisation);
  }
  // Rattache les capacités qui ont sonné (bruitage par capacité).
  if (abilitySfxSink.length > 0 && result !== state) {
    result.abilitySfxEvents = [...(result.abilitySfxEvents ?? []), ...abilitySfxSink];
  }
  // Rattache l'exil payé pendant l'action (animation de déchirure au deck).
  if (exileCostSink.length > 0 && result !== state) {
    result.exileCostEvents = [...(result.exileCostEvents ?? []), ...exileCostSink];
  }
  // Rattache les points de passage de l'animation (une vague par intervalle).
  //
  // On REMPLACE, là où les autres indices s'ajoutent : un instantané n'a de sens
  // que pour l'action qui l'a posé. Le clone d'entrée recopie l'état précédent,
  // sa file comprise — sans cet écrasement, une action en héritait, et comme un
  // instantané pèse un état ENTIER, la chaîne grossissait à chaque tour et le
  // store risquait de rejouer une vague périmée.
  if (result !== state) {
    result.animationCheckpoints = animationCheckpointSink.length > 0
      ? animationCheckpointSink.map(({ label, state, sequentialHitsBefore, recastsBefore, powerStrikesBefore, abilitySfxBefore }) =>
        ({
          label, state, sequentialHitsBefore, recastsBefore,
          // Rangs relatifs aux registres de CETTE action ; décalés de ce que les
          // listes de l'état portaient déjà (bruitages : déjà rattachés plus
          // haut ; flèches : rattachées plus bas).
          powerStrikesBefore: powerStrikesBefore + (result.powerStrikes?.length ?? 0),
          abilitySfxBefore: abilitySfxBefore + (result.abilitySfxEvents?.length ?? 0) - abilitySfxSink.length,
        }))
      : undefined;
  }
  // Rattache le repli payé pendant l'action (dos de carte qui file vers le deck).
  if (topdeckCostSink.length > 0 && result !== state) {
    result.topdeckCostEvents = [...(result.topdeckCostEvents ?? []), ...topdeckCostSink];
  }
  // Rattache les mouvements d'éveil (carte qui file vers la pile, point versé,
  // arrivée en jeu).
  if (eveilSink.length > 0 && result !== state) {
    result.eveilEvents = [...(result.eveilEvents ?? []), ...eveilSink];
  }
  // Rattache les effets « deck » silencieux (badge sur la pile).
  if (deckEffectSink.length > 0 && result !== state) {
    result.deckEffectEvents = [...(result.deckEffectEvents ?? []), ...deckEffectSink];
  }
  // Rattache les Compagnons mélangés au deck (cartes qui filent vers la pile).
  if (enterrementSink.length > 0 && result !== state) {
    result.enterrementEvents = [...(result.enterrementEvents ?? []), ...enterrementSink];
  }
  if (eclosionSink.length > 0 && result !== state) {
    result.eclosionEvents = [...(result.eclosionEvents ?? []), ...eclosionSink];
  }
  if (compagnonsSink.length > 0 && result !== state) {
    result.compagnonsEvents = [...(result.compagnonsEvents ?? []), ...compagnonsSink];
  }
  // Rattache les frappes de pouvoir déclenchées (flèches source→cible colorées
  // par mode) émises pendant l'action.
  if (powerStrikeSink.length > 0 && result !== state) {
    result.powerStrikes = [...(result.powerStrikes ?? []), ...powerStrikeSink];
  }
  // Horloge du CHOIX en cours. Posée ici, au seul endroit qui voit TOUS les
  // producteurs de déclencheurs (fin de tour, râle d'agonie, sort…), plutôt
  // qu'à chaque site d'empilage. Remise à zéro dès que la tête de file change :
  // chaque choix repart avec sa fenêtre pleine, y compris le 3ᵉ d'affilée.
  // Heure murale locale, comme turnStartedAt — exclue du hash de synchro.
  //
  // La fenêtre de choix SUSPEND le chrono de tour : quand une fenêtre se ferme
  // (tête tranchée ou remplacée), sa durée est rendue au tour en avançant
  // `turnStartedAt` d'autant. Le joueur actif retrouve donc son temps intact,
  // que le choix ait été le sien ou celui de son adversaire. Sauf si le tour a
  // basculé pendant l'action : startTurn vient d'en poser un neuf.
  if (result !== state) {
    const head = result.pendingTriggers?.[0]?.id;
    const prevHead = state.pendingTriggers?.[0]?.id;
    const now = Date.now();
    if (prevHead && head !== prevHead && state.choiceStartedAt
      && result.turnStartedAt === state.turnStartedAt) {
      result.turnStartedAt += Math.max(0, now - state.choiceStartedAt);
    }
    if (head && head !== prevHead) result.choiceStartedAt = now;
    else if (!head) result.choiceStartedAt = undefined;
  }
  // TRANSFORMATION : toute instance transformée qui a quitté le plateau (morte,
  // renvoyée en main, mise dans le deck) reprend sa forme d'origine. Balayage
  // unique en fin d'action plutôt qu'à chacun des dizaines de chemins qui
  // retirent une créature du plateau : ses effets « à la mort » sont donc bien
  // ceux de la forme sous laquelle elle est morte.
  if (result !== state) restaurerFormesDOrigine(result);
  if (result !== state) oublierRevelationsHorsMain(result);
  // Persist the advanced RNG position into the returned state so the next
  // action (here or on the other client) resumes the same stream.
  if (result !== state) result.rngState = rngState;
  return result;
}

// ── RÈGLE D'INACTIVITÉ ──────────────────────────────────────────────────────
//
// Un joueur parti (ou un compte qui laisse filer le temps) imposait 90 secondes
// d'attente par tour à son adversaire, sans fin : c'était au joueur PRÉSENT
// d'abandonner. Désormais, TOURS_INACTIFS_FORFAIT (2) tours consécutifs terminés par
// le chrono sans la moindre action font perdre la partie.
//
// « Sans la moindre action » : un joueur lent qui pose une carte puis laisse le
// temps finir n'est pas absent. Et cliquer soi-même sur « Fin de tour » est une
// action — seule la fin de tour émise par le CHRONO (`chrono: true`) compte.
//
// Tout vit dans l'état, donc dans le rejeu serveur : c'est lui qui désigne le
// vainqueur.

/** L'état de défaite par inactivité si CETTE fin de tour est la goutte de trop,
 *  sinon null. */
function forfaitPourInactivite(state: GameState, action: { chrono?: boolean }): GameState | null {
  if (!state.regles?.forfaitInactivite || !action.chrono) return null;
  // Fin de tour déjà en pause sur un choix : ce tour a déjà été compté.
  if (state.endTurnPending || state.tourAgi === state.turnNumber) return null;
  const idx = state.currentPlayerIndex;
  if ((state.players[idx].toursInactifs ?? 0) + 1 < TOURS_INACTIFS_FORFAIT) return null;
  const next = deepClone(state);
  next.players[idx].toursInactifs = TOURS_INACTIFS_FORFAIT;
  next.winner = next.players[idx === 0 ? 1 : 0].id;
  next.phase = "finished";
  next.finPar = "inactivite";
  return next;
}

/** Tient le compte des tours inactifs. `avant` : l'état d'avant l'action ;
 *  `apres` : celui qu'elle a produit (muté ici). */
function noterActivite(avant: GameState, action: GameAction, apres: GameState): void {
  const idx = avant.currentPlayerIndex;
  const actif = apres.players[idx];
  switch (action.type) {
    case "mulligan": case "concede": case "auto_resolve_pending_triggers":
      return;
    case "end_turn": {
      // Le tour ne s'est pas terminé (reprise d'un début de tour en pause,
      // combat suspendu qui pose un choix) : rien à compter, la fin de tour
      // sera redemandée.
      if (!apres.endTurnPending && apres.turnNumber === avant.turnNumber) return;
      if (action.chrono && avant.tourAgi !== avant.turnNumber) actif.toursInactifs = (actif.toursInactifs ?? 0) + 1;
      else delete actif.toursInactifs;
      return;
    }
    case "resolve_pending_trigger": {
      // Un choix tranché À LA MAIN prouve la présence de son propriétaire,
      // quel que soit le tour.
      const proprio = avant.pendingTriggers?.[0]?.controllerId ?? avant.players[idx].id;
      const joueur = apres.players.find((p) => p.id === proprio);
      if (joueur) delete joueur.toursInactifs;
      if (proprio === avant.players[idx].id) apres.tourAgi = avant.turnNumber;
      return;
    }
    case "attack":
      // La reprise d'une attaque suspendue est émise par le client, pas par le joueur.
      if (action.reprise) return;
    // falls through
    default:
      delete actif.toursInactifs;
      apres.tourAgi = avant.turnNumber;
  }
}

function concede(state: GameState, action: { playerId: string }): GameState {
  // Un abandon signé d'un inconnu terminait la partie SANS vainqueur.
  if (!state.players.some((p) => p.id === action.playerId)) return state;
  const next = deepClone(state);
  const conceder = next.players.findIndex((p) => p.id === action.playerId);
  next.winner = next.players[conceder === 0 ? 1 : 0].id;
  next.phase = "finished";
  return next;
}

// ============================================================
// QUERY HELPERS (for UI)
// ============================================================

/** Coût en mana RÉELLEMENT payé pour jouer cette carte depuis la main, toutes
 *  réductions appliquées : Concentration (gravée sur l'instance), Canalisation
 *  (sorts, plancher à 1) puis Entraide (créatures). Source unique — le moteur
 *  la déduit, la main l'affiche et la jauge la réserve pendant un ciblage :
 *  trois surfaces qui divergeaient dès qu'une règle changeait. */
export function effectiveManaCost(
  // Volontairement STRUCTUREL et non `CardInstance` : la condition de Discipline
  // doit chiffrer un SORT en cours de résolution, or le contexte de résolution
  // ne porte que la `Card` — l'instance a déjà quitté la main. Toute
  // `CardInstance` reste acceptée telle quelle.
  cardInstance: { card: Card; manaCostReduction?: number },
  player: PlayerState,
): number {
  const card = cardInstance.card;
  // Tokens (token_id != null) : la base en main est floor((atk+pv)/2), pas le 0
  // du plateau — un token rebondi en main ne doit pas être gratuit à rejouer.
  let manaCost = Math.max(0, getTokenManaCost(card) - (cardInstance.manaCostReduction ?? 0));
  if (card.card_type === "spell") {
    const canalisationCount = player.board.filter(c => hasKw(c, "canalisation")).length;
    // Canalisation ne peut jamais faire descendre un sort sous 1 mana. Le
    // plancher est min(1, coût) pour ne pas *augmenter* un sort déjà à 0
    // (ex. réduit par Concentration) tout en bloquant la réduction à 1 sinon.
    manaCost = Math.max(Math.min(1, manaCost), manaCost - canalisationCount);
  }
  if (card.card_type === "creature") {
    manaCost = Math.max(0, manaCost - getEntraideReduction(card, player.board));
  }
  return manaCost;
}

export function canPlayCard(state: GameState, cardInstanceId: string): boolean {
  const player = state.players[state.currentPlayerIndex];
  const card = player.hand.find(c => c.instanceId === cardInstanceId);
  if (!card) return false;
  // Concentration baseline reduction (see playCard for full rationale).
  // Token baseline override (see getTokenManaCost): in-hand tokens cost
  // floor((attack+health)/2) instead of the on-board 0.
  const manaCost = effectiveManaCost(card, player);
  if (manaCost > player.mana) return false;
  // Alternative costs — non-reducible. Note: canPlayCard checks the raw life
  // cost only; cumulative drains (e.g. life_cost + Douleur on the same card)
  // can still kill the hero — coherent with Douleur's existing behaviour.
  const lifeCost = getLifeCost(card.card);
  if (lifeCost > 0 && player.hero.hp - lifeCost <= 0) return false;
  const discardCost = getDiscardCost(card.card);
  const topdeckCost = getTopdeckCost(card.card);
  // Défausse et REPLI puisent dans la même main, et la carte jouée ne peut
  // financer ni l'une ni l'autre : le test porte donc sur leur SOMME, main
  // diminuée de la carte jouée. Les tester séparément laissait passer une carte
  // à « défausser 1 + replier 1 » avec deux cartes en main — le moteur la
  // refusait ensuite en silence, et le joueur voyait une carte jouable qui ne
  // partait jamais.
  if (player.hand.length - 1 < discardCost + topdeckCost) return false;
  const sacrificeCost = getSacrificeCost(card.card);
  if (player.board.length < sacrificeCost) return false;
  const retreatCost = getRetreatCost(card.card);
  if (!retraitePossible(player, retreatCost, player.hand.length - 1)) return false;
  // Même règle que dans playCard : sans assez de cartes à exiler, injouable.
  if (getExileCost(card.card) > player.deck.length) return false;
  // Sacrifices and retreats free up board slots, so the test compares the final
  // board size.
  if (!placeLibrePour(player, card.card, sacrificeCost + retreatCost)) return false;
  // Un SORT qui réclame une cible et n'en trouve AUCUNE ne partirait que dans le
  // vide : il se consumerait sans effet, et le joueur perdrait carte et mana
  // sans rien obtenir. Vu en partie avec « Marque de Faiblesse » (Affaiblissement
  // sur une créature ennemie) alors que la seule unité adverse était tapie dans
  // l'Ombre, donc intargetable.
  //
  // On exige que TOUS les slots soient vides : un sort à plusieurs cibles dont
  // une seule est servie reste jouable, son effet partiel valant mieux que rien.
  //
  // Restreint aux SORTS : une créature garde son corps même si son effet
  // d'invocation ne trouve personne — la poser reste un jeu légitime.
  //
  // Garde d'INTERFACE seulement. `playCard` ne la reprend pas volontairement :
  // il rejoue aussi les actions journalisées chez l'adversaire, et une Ombre
  // révélée à un instant différent des deux côtés y ferait diverger le verdict.
  if (card.card.card_type === "spell") {
    const slots = getSpellTargetSlots(card.card);
    if (slots.length > 0
      && slots.every(sl => {
        // Créneau composé « en main » : son type de sélecteur est celui du
        // cimetière, mais ses cibles sont dans la main.
        const uid = sl.slot.includes("#") ? sl.slot.split("#")[0] : null;
        const visee = uid ? getCapabilities(card.card).find(c => c.uid === uid)?.composed : undefined;
        const enMain = !!uid && (visee?.target?.location === "hand" || !!invocationDeZone(visee));
        // Un créneau HÉROS n'a rien à désigner : sa cible existe toujours. Il
        // n'apparaît dans aucune liste de cibles à choisir, et passait donc
        // pour « vide » — une action qui ne vise que le héros adverse
        // (« Piétinement Coordonné ») était injouable.
        if (!requiresPlayerSelection(sl.type)) return false;
        return (enMain
          ? getComposedGraveyardTargets(state, card.card, uid!, card.instanceId)
          : getSpellSlotTargets(state, card.card, sl)).length === 0;
      })) {
      return false;
    }
  }
  return true;
}

/** APPRENTISSAGE — la créature peut-elle lancer son sort mémorisé MAINTENANT ?
 *
 *  Source UNIQUE du moteur (qui refuse l'action) et de l'interface (qui grise
 *  le bouton) : un écart entre les deux laisserait une activation proposée puis
 *  refusée en silence, indiscernable d'un pouvoir cassé.
 *
 *  Reprend `canPlayCard` avec TROIS différences, et elles comptent :
 *    · les gardes d'ACTIVATION s'ajoutent (engagée, paralysée, mal d'invocation) ;
 *    · aucun test de mana : le sort appris se lance gratuitement (Apprentissage X) ;
 *    · le test défausse/repli perd son `-1`. Ce `-1` compte la carte jouée, qui
 *      quitte la main — or un sort mémorisé n'y est pas. Le garder refuserait
 *      un sort à « défausser 1 » alors qu'une carte attend en main. */
export function creatureCanCastLearnedSpell(state: GameState, creatureInstanceId: string): boolean {
  const player = state.players[state.currentPlayerIndex];
  const source = player.board.find(c => c.instanceId === creatureInstanceId);
  if (!source) return false;
  if (!peutActiverPouvoir(source)) return false;
  const spell = source.apprentissageSpell;
  if (!spell) return false;

  // Pas de test de mana : le sort appris se lance gratuitement (Apprentissage X).
  const lifeCost = getLifeCost(spell.card);
  if (lifeCost > 0 && player.hero.hp - lifeCost <= 0) return false;
  // Sans le `-1` : le sort mémorisé ne puise pas dans la main.
  if (player.hand.length < getDiscardCost(spell.card) + getTopdeckCost(spell.card)) return false;
  if (player.board.length < getSacrificeCost(spell.card)) return false;
  if (!retraitePossible(player, getRetreatCost(spell.card), player.hand.length)) return false;
  if (getExileCost(spell.card) > player.deck.length) return false;

  // Même garde que pour un sort joué depuis la main : un sort qui ne trouve
  // AUCUNE cible se consumerait dans le vide. Ici la conséquence serait pire —
  // le joueur y perdrait le tour d'activation de sa créature.
  const slots = getSpellTargetSlots(spell.card);
  if (slots.length > 0 && slots.every(sl => requiresPlayerSelection(sl.type) && getSpellSlotTargets(state, spell.card, sl).length === 0)) {
    return false;
  }
  return true;
}

/** ÉVEIL — la carte peut-elle être mise en éveil MAINTENANT ?
 *
 *  Source UNIQUE du moteur (qui refuse l'action) et de l'interface (qui grise
 *  la pastille) : un écart laisserait une pastille cliquable dont le clic ne
 *  ferait rien, indiscernable d'un bouton cassé. */
/** MUTATION X — la carte peut-elle muter maintenant ? Source UNIQUE du moteur
 *  et de l'interface : à son tour, partie en cours, aucun choix en attente,
 *  créature en main portant Mutation X (X ≥ 1). Gratuit, et une seule fois par
 *  carte (Mutation disparaît en mutant). */
export function canMutate(state: GameState, cardInstanceId: string): boolean {
  if (state.phase !== "playing" || (state.pendingTriggers?.length ?? 0) > 0) return false;
  const player = state.players[state.currentPlayerIndex];
  const carte = player.hand.find(c => c.instanceId === cardInstanceId);
  if (!carte || carte.card.card_type !== "creature") return false;
  return mutationXInstance(carte) >= 1;
}

/** MUTATION X — réécrit la carte en main (cf. lib/game/mutation.ts). Les offres
 *  sont RECALCULÉES ici : un choix hors offre laisse l'état inchangé. */
export function mutateCard(state: GameState, action: import("./types").MutateCardAction): GameState {
  if (!canMutate(state, action.cardInstanceId)) return state;
  const player = state.players[state.currentPlayerIndex];
  const carte = player.hand.find(c => c.instanceId === action.cardInstanceId)!;
  const choix = resoudreChoixMutation(state.mutationPool, carte.card, carte.instanceId, {
    creatureIds: action.creatureIds, capUids: action.capUids,
  }, carte.grantedKeywordX?.mutation);
  if (!choix) return state;

  const newState = cloneStateForAction(state);
  const me = newState.players[newState.currentPlayerIndex];
  const inst = me.hand.find(c => c.instanceId === action.cardInstanceId);
  if (!inst) return state;
  const card = carteMutante(inst.card, choix.a, choix.capA, choix.b, choix.capB);
  inst.card = card;
  // Espionnage : la mutante est une autre carte, que l'adversaire n'a pas vue.
  delete inst.revelee;
  // Mutation CONFÉRÉE : son X vivait sur l'instance — il part avec elle.
  if (inst.grantedKeywordX?.mutation != null) {
    const { mutation: _m, ...reste } = inst.grantedKeywordX;
    void _m;
    inst.grantedKeywordX = reste;
  }
  // Les stats de la mutante REMPLACENT celles de la carte (bonus reçus en main
  // compris) ; elles deviennent aussi sa base, celle que Silence restaure.
  inst.baseAttack = card.attack ?? 0;
  inst.baseHealth = card.health ?? 1;
  inst.currentAttack = card.attack ?? 0;
  inst.currentHealth = card.health ?? 1;
  inst.maxHealth = card.health ?? 1;
  inst.hasDivineShield = card.keywords.includes("divine_shield");
  poserPesteNative(inst);
  stampKeywordXValues(inst);
  newState.lastAction = action;
  return newState;
}

export function canSuspendToEveil(state: GameState, cardInstanceId: string): boolean {
  const player = state.players[state.currentPlayerIndex];
  if ((player.eveil ?? []).length >= MAX_EVEIL) return false;
  const carte = player.hand.find(c => c.instanceId === cardInstanceId);
  if (!carte) return false;
  return getEveilCost(carte.card) >= 1;
}

/** ÉVEIL — pourquoi le DERNIER point ne peut-il pas être versé ?
 *
 *  Renvoie `null` quand l'arrivée est possible, sinon une raison stable que
 *  l'interface traduit. Pendant de `canPlayCard` pour une carte en éveil, et
 *  source UNIQUE des deux côtés : le moteur refuse `playCard` sur les mêmes
 *  critères, et l'écran doit pouvoir DIRE pourquoi le bouton est gris — un
 *  refus muet sur la dernière marche, après plusieurs tours d'attente, serait
 *  la pire des frustrations.
 *
 *  Deux différences avec `canPlayCard`, et elles comptent :
 *    · le coût en mana n'est pas celui de la carte mais 1, le dernier point ;
 *    · le test défausse/repli perd son `-1`. Ce `-1` compte la carte jouée, qui
 *      quitte la main — or une carte en éveil n'y est pas. Le garder refuserait
 *      « défausser 1 » alors qu'une carte attend justement en main. (Même piège
 *      que `creatureCanCastLearnedSpell`.) */
export type EveilBlocage =
  | "mana"
  | "board_plein"
  | "vie"
  | "main"
  | "plateau"
  | "deck"
  | "sans_cible";

export function eveilArrivalBlocker(state: GameState, cardInstanceId: string): EveilBlocage | null {
  const player = state.players[state.currentPlayerIndex];
  const entree = (player.eveil ?? []).find(e => e.instance.instanceId === cardInstanceId);
  if (!entree || entree.remaining !== 1) return "mana";
  const card = entree.instance.card;

  if (player.mana < 1) return "mana";
  const lifeCost = getLifeCost(card);
  if (lifeCost > 0 && player.hero.hp - lifeCost <= 0) return "vie";
  // Sans le `-1` : la carte en éveil ne puise pas dans la main.
  if (player.hand.length < getDiscardCost(card) + getTopdeckCost(card)) return "main";
  const sacrificeCost = getSacrificeCost(card);
  if (player.board.length < sacrificeCost) return "plateau";
  const retreatCost = getRetreatCost(card);
  if (!retraitePossible(player, retreatCost, player.hand.length)) return "plateau";
  if (getExileCost(card) > player.deck.length) return "deck";
  if (!placeLibrePour(player, card, sacrificeCost + retreatCost)) return "board_plein";
  if (card.card_type === "spell") {
    const slots = getSpellTargetSlots(card);
    if (slots.length > 0 && slots.every(sl => getSpellSlotTargets(state, card, sl).length === 0)) {
      return "sans_cible";
    }
  }
  return null;
}

/** ÉVEIL — le joueur peut-il verser un point sur cette carte maintenant ?
 *
 *  Couvre les DEUX cas d'un seul appel, parce que l'interface n'a qu'un bouton :
 *  un point intermédiaire ne demande que du mana, le dernier exige que
 *  l'arrivée soit possible. */
export function canPayEveil(state: GameState, cardInstanceId: string): boolean {
  const player = state.players[state.currentPlayerIndex];
  const entree = (player.eveil ?? []).find(e => e.instance.instanceId === cardInstanceId);
  if (!entree) return false;
  if (entree.remaining > 1) return maxEveilPayment(state, cardInstanceId) >= 1;
  return eveilArrivalBlocker(state, cardInstanceId) === null;
}

/** APPRENTISSAGE — la carte doit-elle ouvrir le picker « quel sort apprendre ? »
 *  à son entrée en jeu ? Gaté sur le mode on-play : un Apprentissage réglé en
 *  fin de tour ou à l'attaque tire au sort à son déclenchement, sans modale. */
export function creatureNeedsApprentissage(card: Card): boolean {
  return card.card_type === "creature" && cardHasKwOnPlay(card, "apprentissage" as Keyword);
}

export function canAttack(state: GameState, attackerInstanceId: string): boolean {
  const player = state.players[state.currentPlayerIndex];
  const attacker = player.board.find(c => c.instanceId === attackerInstanceId);
  if (!attacker) return false;
  if (attacker.attacksRemaining <= 0) return false;
  if (estNeutralisee(attacker)) return false;
  // MTG-strict: a tapped creature (tap-mode keyword fired this turn)
  // can't also attack.
  if (attacker.tapped) return false;
  // Raid: can attack creatures even with summoning sickness
  if (attacker.hasSummoningSickness && !hasKw(attacker, "raid")) return false;
  if (attacker.currentAttack <= 0) return false;
  return true;
}

export function getValidTargets(state: GameState, attackerInstanceId: string): string[] {
  const player = state.players[state.currentPlayerIndex];
  const opponent = state.players[state.currentPlayerIndex === 0 ? 1 : 0];
  const attacker = player.board.find(c => c.instanceId === attackerInstanceId);
  if (!attacker) return [];

  // Vol : ignore TOUTES les provocations adverses (cf. attackCreature).
  const attackerFlies2 = hasKw(attacker, "ranged") || hasKw(attacker, "vol");
  // Provocation tapie dans l'ombre : ignorée tant qu'elle n'est pas révélée
  // (cf. attackCreature — sinon plus aucune cible n'était proposée).
  const relevantTaunts2 = attackerFlies2
    ? []
    : opponent.board.filter(c => hasKw(c, "taunt") && !isHiddenShadow(c));

  // Filter out Ombre (stealth) units that haven't acted yet
  const targetableEnemies = opponent.board.filter(c => !isHiddenShadow(c));

  if (relevantTaunts2.length > 0) {
    return relevantTaunts2.map(c => c.instanceId);
  }

  // Raid with summoning sickness: can only target creatures, not hero
  const canHitHero = !(attacker.hasSummoningSickness && hasKw(attacker, "raid"));
  const targets = [...targetableEnemies.map(c => c.instanceId)];
  if (canHitHero) targets.push("enemy_hero");
  return targets;
}

export function needsTarget(card: Card): boolean {
  if (card.card_type === "spell") {
    // New system
    const slots = getSpellTargetSlots(card);
    if (slots.some(s => requiresPlayerSelection(s.type))) return true;
    // Legacy fallback
    if (card.spell_effect) {
      const target = card.spell_effect.target;
      return target === "any" || target === "any_creature" || target === "friendly_creature" || target === "enemy_creature";
    }
    return false;
  }
  return creatureNeedsTarget(card);
}

const CREATURE_TARGETING_KEYWORDS: Keyword[] = [
  "neutralisation",
  "sacrifice", "corruption", "malediction", "affaiblissement", "impact",
  "permutation", "vampirisme", "mimique", "metamorphose",
  // Tactique : ciblage selon l'instance (cf. BONUS_A_BENEFICIAIRE).
  "benediction", "remontee", "conferer",
  // Dévoration : `getCreatureTargets` savait DÉJÀ bâtir sa liste de cibles,
  // mais son absence ici rendait `creatureNeedsTarget` faux — le picker ne
  // s'ouvrait jamais et le moteur retombait sur le tirage au sort. Deux listes
  // à tenir d'accord, une seule mise à jour.
  "devoration",
  // Même panne, deux mots-clés de plus, constatés en partie : Incinération
  // recyclait TOUJOURS le cimetière adverse (repli `incinerationVictim`), et
  // Retour différé renvoyait une unité AU HASARD des deux plateaux (repli de
  // `resolveRetourDiffere`). Les deux savaient pourtant se faire cibler.
  // `creature-targeting-coverage.test.ts` interdit désormais la récidive.
  "incineration", "retour_differe",
  // Enterrement désigne un CAMP (héros), comme Incinération.
  "enterrement",
];

/** Première capacité composée à l'entrée demandant un ciblage interactif :
 *  désignation "au choix", N cibles (1 ou plus), unité, sur le plateau. */
function firstOnPlayComposedChoiceCap(card: Card): import("./types").Capability | undefined {
  return getCapabilities(card).find((c) => {
    const t = c.composed?.target;
    return composeExecutable(c) && c.trigger === "on_play" && !!t
      && t.designation === "choice" && typeof t.count === "number" && t.count >= 1
      && (visesUnites(t.entity) || visesObjets(t.entity)) && t.location === "board";
  });
}

/** Première capacité composée à l'entrée demandant un ciblage CIMETIÈRE
 *  interactif (exhumation composée) : au choix, 1 unité, cimetière allié.
 *  Volontairement DISJOINTE de firstOnPlayComposedChoiceCap (plateau-only) pour
 *  ne pas ré-router les picks cimetière dans le picker plateau. */
function firstOnPlayComposedGraveyardChoiceCap(card: Card): import("./types").Capability | undefined {
  return getCapabilities(card).find((c) => {
    const t = c.composed?.target;
    return composeExecutable(c) && c.trigger === "on_play" && !!t
      && t.designation === "choice" && typeof t.count === "number" && t.count >= 1
      && (t.entity === "unit" || visesObjets(t.entity)) && t.side === "ally"
      && (t.location === "graveyard" || t.location === "hand" || !!invocationDeZone(c.composed));
  });
}

/** True si la créature ouvre un picker cimetière composé à l'entrée. */
export function creatureNeedsComposedGraveyardTarget(card: Card): boolean {
  return card.card_type === "creature" && !!firstOnPlayComposedGraveyardChoiceCap(card);
}

/** uid + nombre de cibles de la capacité composée cimetière à l'entrée, ou null. */
export function getCreatureComposedGraveyardChoice(card: Card): { uid: string; count: number } | null {
  const cap = firstOnPlayComposedGraveyardChoiceCap(card);
  const count = cap?.composed?.target?.count;
  return cap && typeof count === "number" ? { uid: cap.uid, count } : null;
}

/** Descripteur de ciblage composé d'une créature à l'entrée (pour le store :
 *  uid de la capacité, nombre de cibles, type de cible). null si aucun. */
/** uid du premier effet composé activable (on_activation) d'une créature, ou null. */
export function getCreatureTapComposedUid(card: Card): string | null {
  if (card.card_type !== "creature") return null;
  const cap = getCapabilities(card).find(c => composeExecutable(c) && c.trigger === "on_activation");
  return cap?.uid ?? null;
}

/** Un pouvoir activable d'une créature : mot-clé en mode « tap » (par son rang
 *  dans `keyword_instances`, ce qu'attend `tap_activate.instanceIdx`), effet
 *  composé `on_activation` (par uid), ou sort mémorisé par Apprentissage. */
export type PouvoirActivable =
  | { kind: "keyword"; instanceIdx: number; instance: KeywordInstance }
  | { kind: "composed"; uid: string; cap: import("./types").Capability }
  | { kind: "learned" };

/** TOUS les pouvoirs activables de la créature, dans l'ordre d'affichage de la
 *  carte : mots-clés, puis effets composés, puis le sort appris. Une seule
 *  activation par tour (l'activation engage la créature) : quand il y en a
 *  plusieurs, le joueur choisit lequel utiliser.
 *
 *  Le sort appris n'est listé que si `creatureCanCastLearnedSpell` l'autorise
 *  (mana, coûts, cible) — sinon le menu proposerait un choix refusé. */
export function pouvoirsActivables(state: GameState | null, inst: CardInstance): PouvoirActivable[] {
  const out: PouvoirActivable[] = [];
  (inst.card.keyword_instances ?? []).forEach((instance, instanceIdx) => {
    if (instance.mode === "tap") out.push({ kind: "keyword", instanceIdx, instance });
  });
  if (inst.card.card_type === "creature") {
    for (const cap of getCapabilities(inst.card)) {
      if (composeExecutable(cap) && cap.trigger === "on_activation") out.push({ kind: "composed", uid: cap.uid, cap });
    }
  }
  if (state && inst.apprentissageSpell && creatureCanCastLearnedSpell(state, inst.instanceId)) out.push({ kind: "learned" });
  return out;
}

/** Cibles valides pour l'activation d'un effet composé (uid) en désignation
 *  "au choix", 1 cible unité plateau. null = pas de ciblage interactif requis
 *  (hasard / toutes / héros / multi → résolus côté moteur). */
export function getComposedTapTargets(state: GameState, card: Card, uid: string): string[] | null {
  const player = state.players[state.currentPlayerIndex];
  const opponent = state.players[state.currentPlayerIndex === 0 ? 1 : 0];
  const cap = getCapabilities(card).find(c => c.uid === uid && composeExecutable(c) && c.trigger === "on_activation");
  const t = cap?.composed?.target;
  if (!t || t.designation !== "choice" || (t.entity !== "unit" && t.entity !== "both") || t.location !== "board" || t.count !== 1) return null;
  return composedChoiceTargetIds(t, player, opponent, false); // effet composé de créature (tap)
}

export function getCreatureComposedChoice(
  card: Card,
): { uid: string; count: number; type: SpellTargetType } | null {
  if (card.card_type !== "creature") return null;
  const cap = firstOnPlayComposedChoiceCap(card);
  const t = cap?.composed?.target;
  // Remontée X (X ≥ 2) à l'entrée en jeu : même saisie « N cibles » que les
  // effets composés au choix, sous une clé à elle. Un composé au choix sur la
  // même carte garde la priorité (une seule collecte multiple par carte).
  if (!cap && cardHasKwOnPlay(card, "remontee") && !porteeOnPlay(card, "remontee")) {
    const xRem = getCardKwX(card, "remontee", undefined, 1);
    if (xRem >= 2) return { uid: REMONTEE_CHOIX_UID, count: xRem, type: "any_creature" };
  }
  if (!cap || !t || typeof t.count !== "number") return null;
  const type = composedSlotType(t, cap.composed?.content);
  if (!type) return null;
  return { uid: cap.uid, count: t.count, type };
}

export function creatureNeedsTarget(card: Card): boolean {
  if (card.card_type !== "creature") return false;
  // Only request an on-play target if the targeting keyword actually
  // fires on play. A vampirisme entry that lives only in tap/death mode
  // shouldn't trigger the on-summon picker.
  // Portée « toutes » : la capacité se passe de cible, le picker ne s'ouvre pas pour elle.
  if (card.keywords.some(kw => CREATURE_TARGETING_KEYWORDS.includes(kw) && cardHasKwOnPlay(card, kw) && !porteeOnPlay(card, kw))) return true;
  // Renforcement / Discipline ne ciblent que tournés vers une AUTRE unité.
  if ([...BONUS_A_BENEFICIAIRE].some(kw => cardHasKwOnPlay(card, kw as Keyword) && bonusVersAutre(instanceOnPlay(card, kw as Keyword)))) return true;
  // Exécution / Silence / Guérison : sauf « toutes » et « elle-même ».
  if (ACTIONS_CIBLEES_DE_CREATURE.some(kw => cardHasKwOnPlay(card, kw) && !porteeOnPlay(card, kw) && !kwInstanceSoi(instanceOnPlay(card, kw)))) return true;
  // Effet composé à l'entrée en désignation "au choix" (1 cible unité, plateau).
  return !!firstOnPlayComposedChoiceCap(card);
}

// ─── "À l'attaque" composed power (trigger on_attack) ──────────────────────

/** True if the card carries any on_attack composed cap — the engine fires it
 *  before combat and the store animates it as a first wave. */
export function hasOnAttackComposed(card: Card): boolean {
  return getCapabilities(card).some((c) => composeExecutable(c) && c.trigger === "on_attack");
}

/** First on_attack composed cap whose target is player-chosen (designation
 *  "choice", count number). null when the power is auto/random/all (no picker). */
function firstOnAttackComposedChoiceCap(card: Card): import("./types").Capability | undefined {
  return getCapabilities(card).find((c) => {
    const t = c.composed?.target;
    return !!c.composed && c.trigger === "on_attack" && !!t
      && t.designation === "choice" && typeof t.count === "number" && t.count >= 1;
  });
}

/** Targeting descriptor for an on_attack choice power (store picker): cap uid,
 *  number of targets, SpellTargetType. null if none / not player-chosen. */
export function getOnAttackComposedChoice(
  card: Card,
): { uid: string; count: number; type: SpellTargetType } | null {
  if (card.card_type !== "creature") return null;
  const cap = firstOnAttackComposedChoiceCap(card);
  const t = cap?.composed?.target;
  if (!cap || !t || typeof t.count !== "number") return null;
  const type = composedSlotType(t, cap.composed?.content);
  if (!type) return null;
  return { uid: cap.uid, count: t.count, type };
}

/** Désignations à faire en DÉCLARANT une attaque, dans l'ordre : chaque entrée
 *  = UN clic, avec la clé de `AttackAction.targetMap` qu'il remplit et les
 *  cibles valides. Couvre le pouvoir composé « au choix » (une entrée par cible
 *  de son `count`, clés `${uid}#i`) puis les mots-clés curés ciblés en mode
 *  attaque (clé `kw_${i}`, i = rang dans keyword_instances). Vide ⇒ l'attaque
 *  part sans sélecteur. */
export function getOnAttackChoiceSlots(
  state: GameState,
  attacker: CardInstance,
): { key: string; targets: string[]; kw?: Keyword }[] {
  const player = state.players[state.currentPlayerIndex];
  const opponent = state.players[state.currentPlayerIndex === 0 ? 1 : 0];
  const slots: { key: string; targets: string[]; kw?: Keyword }[] = [];
  const composed = getOnAttackComposedChoice(attacker.card);
  if (composed) {
    const targets = getOnAttackTargets(state, attacker.card);
    for (let i = 0; i < Math.min(composed.count, targets.length); i++) {
      slots.push({ key: `${composed.uid}#${i}`, targets });
    }
  }
  (attacker.card.keyword_instances ?? []).forEach((inst, i) => {
    if (inst.mode !== "attack") return;
    // Renforcement / Discipline ne désignent quelqu'un que tournés vers une
    // autre unité (ni « elle-même », ni « toutes »).
    if (BONUS_A_BENEFICIAIRE.has(inst.id) && !bonusVersAutre(inst)) return;
    // Portée « toutes » ou « elle-même » : personne à désigner — une cible
    // explicite court-circuiterait la portée et ne frapperait qu'une unité.
    if (porteeValide(inst.targetScope, creatureScopes(inst.id)) || kwInstanceSoi(inst)) return;
    const targets = deferredKwTargetIds(inst.id, player, opponent, attacker.instanceId);
    // Remontée X : un clic par unité à renvoyer (clés `kw_${i}#k`, le « # »
    // interdit au store de proposer deux fois la même), sans dépasser le
    // nombre de cibles possibles.
    const n = inst.id === "remontee" ? Math.min(Math.max(1, inst.x ?? 1), targets.length) : 1;
    if (n >= 2) {
      for (let k = 0; k < n; k++) slots.push({ key: `kw_${i}#${k}`, targets, kw: inst.id });
    } else if (targets.length > 0) slots.push({ key: `kw_${i}`, targets, kw: inst.id });
  });
  return slots;
}

/** Valid target ids for an on_attack choice power (store picker). */
export function getOnAttackTargets(state: GameState, card: Card): string[] {
  const player = state.players[state.currentPlayerIndex];
  const opponent = state.players[state.currentPlayerIndex === 0 ? 1 : 0];
  const cap = firstOnAttackComposedChoiceCap(card);
  if (!cap?.composed?.target) return [];
  return composedChoiceTargetIds(cap.composed.target, player, opponent, false); // effet composé de créature (à l'attaque)
}

/** Cibles d'Impact (unité OU héros ENNEMI) : instanceIds des créatures
 *  des deux plateaux (hors invisible / ombre non révélée) + sentinelles héros.
 *  Les sentinelles "enemy_hero"/"friendly_hero" sont relatives au `controller`. */
export function impactTargetIds(_controller: PlayerState, other: PlayerState): string[] {
  const targetable = (c: CardInstance) => !hasKw(c, "invisible") && !(hasKw(c, "ombre") && !c.ombreRevealed);
  return [...other.board.filter(targetable).map(c => c.instanceId), "enemy_hero"];
}

/** Applique X dégâts d'Impact à une cible (créature OU héros). Les sentinelles
 *  héros sont testées AVANT toute recherche sur les plateaux (sinon un hit héros
 *  serait silencieusement perdu). Capacité de créature : isSpellDamage=true,
 *  fromSpell=false → non bloquée par Transcendance (comme Cataclysme/Tempête). */
function applyImpactTo(targetId: string | undefined, x: number, source: CardInstance | null, controller: PlayerState, other: PlayerState): void {
  if (!targetId || x <= 0) return;
  if (targetId === "enemy_hero") { dealDamageToHero(other.hero, x, source); return; }
  if (targetId === "friendly_hero") { dealDamageToHero(controller.hero, x, source, controller); return; }
  const target = findCreatureOnBoard(controller, targetId) ?? findCreatureOnBoard(other, targetId);
  if (target) dealDamageToCreature(target, x, false, true, source, false);
}

/** Formes CRÉATURE des actions ciblées Exécution, Silence et Guérison X
 *  (2026-10-27), puis Entrave X (2026-12-31). Capacités d'unité :
 *  Transcendance, qui ne protège que des actions, n'y fait rien — Invisible et
 *  Ombre écartent seulement du CIBLAGE. */
const ACTIONS_CIBLEES_DE_CREATURE = ["execution", "silence", "guerison", "entrave"] as const;

/** Cibles désignables : Exécution et Entrave, une unité ennemie ; Silence, une autre unité
 *  de n'importe quel camp ; Guérison, une autre unité alliée ou le héros allié.
 *  Les objets ne se visent qu'en portée « toutes » (ciblesDePortee). */
export function actionCibleeTargetIds(
  kw: Keyword, controller: PlayerState, other: PlayerState, sourceInstanceId: string | null,
  /** Exécution X : coût maximum de la cible (vide ⇒ tout coût). */
  coutMax?: number,
): string[] {
  const targetable = (c: CardInstance) => !hasKw(c, "invisible") && !(hasKw(c, "ombre") && !c.ombreRevealed);
  const autresAllies = controller.board.filter(c => c.instanceId !== sourceInstanceId).map(c => c.instanceId);
  switch (kw) {
    case "execution": return other.board.filter(targetable).filter(c => respecteCoutMax(c.card, coutMax)).map(c => c.instanceId);
    case "silence": return [...autresAllies, ...other.board.filter(targetable).map(c => c.instanceId)];
    case "guerison": return [...autresAllies, "friendly_hero"];
    case "entrave": return other.board.filter(targetable).map(c => c.instanceId);
    default: return [];
  }
}

/** Applique l'effet à UNE cible : unité (des deux camps), objet en jeu (portée
 *  « toutes »), ou héros allié pour Guérison. */
function applyActionCibleeDeCreature(
  kw: Keyword, targetId: string | undefined, x: number, controller: PlayerState, other: PlayerState,
  /** Exécution X : coût maximum de la créature ou de l'objet détruit. */
  coutMax?: number,
): void {
  if (!targetId) return;
  if (kw === "guerison") { applyGuerisonTo(targetId, x, controller); return; }
  const target = findCreatureOnBoard(controller, targetId) ?? findCreatureOnBoard(other, targetId);
  if (kw === "entrave") {
    // Entrave X : X tours de paralysie (X absent ⇒ 1), comme la forme action.
    if (target) paralyser(target, x);
    return;
  }
  if (kw === "execution") {
    if (!idSousPlafond(targetId, coutMax, controller, other)) return;
    // Mise à 0 des PV : la mort suit son traitement normal, râles compris.
    if (target) target.currentHealth = 0;
    else detruireObjet(controller, other, targetId);
    return;
  }
  if (kw === "silence") {
    if (target) { appliquerSilence(target); recalculateAuras(controller, other); }
    else silencierObjet(controller, other, targetId);
  }
}

/** Guérison X, action comme capacité : camp ALLIÉ seulement — le héros allié
 *  ("friendly_hero", relatif à `controller`) ou une unité alliée. */
function applyGuerisonTo(targetId: string | undefined, x: number, controller: PlayerState): void {
  if (!targetId || x <= 0) return;
  if (targetId === "friendly_hero") { soignerHeros(controller.hero, x); return; }
  const target = findCreatureOnBoard(controller, targetId);
  if (target) target.currentHealth = Math.min(target.maxHealth, target.currentHealth + x);
}

export function getCreatureTargets(state: GameState, card: Card): string[] {
  const player = state.players[state.currentPlayerIndex];
  const opponent = state.players[state.currentPlayerIndex === 0 ? 1 : 0];

  // PLAFOND DE COÛT tel qu'il vaudra À L'ENTRÉE EN JEU. La carte est encore en
  // main : son X n'a pas reçu la prime de tempo (Lune, Soleil), que
  // `stampTempoBonus` ne grave qu'à la pose — et c'est la carte gravée que lit
  // la résolution. Sans cette prime, une Dévoration 2 jouée sous Lune 1
  // dévorait bien jusqu'au coût 3, mais ne PROPOSAIT que les coûts ≤ 2. Même
  // règle que la gravure : un X absent reste absent (aucun plafond).
  const prime = tempoBonusForCard(state, card);
  const plafond = (kw: Keyword): number | undefined => {
    const x = coutMaxCible(card, kw, true);
    return x == null ? x : x + prime;
  };

  // Capacités de créature (Corruption, Malédiction, Permutation, Vampirisme,
  // Mimique, Métamorphose…) : Transcendance n'immunise que les sorts, donc elle
  // n'exclut PAS la cible ici (à la différence d'Invisible / Ombre non révélée).
  const filterEnemyTargetable2 = (creatures: CardInstance[]) =>
    creatures.filter(c =>
      !hasKw(c, "invisible")
      && !(hasKw(c, "ombre") && !c.ombreRevealed)
    );

  // Determine target pool based on the first targeting keyword that's
  // actually firing on play (skip ones that live only in tap/death mode).
  for (const kw of card.keywords) {
    // Portée « toutes » : la capacité ne cible pas, elle ne dicte pas le pool.
    if (!cardHasKwOnPlay(card, kw) || porteeOnPlay(card, kw)) continue;
    switch (kw) {
      case "execution":
      case "silence":
      case "guerison":
      case "entrave":
        // Sur elle-même : aucune cible, on passe au mot-clé suivant.
        if (kwInstanceSoi(instanceOnPlay(card, kw))) continue;
        return actionCibleeTargetIds(kw, player, opponent, null, kw === "execution" ? plafond(kw) : undefined);
      case "neutralisation":
        // Toute unité ennemie désignable : la neutralisation paralyse et rend
        // muettes TOUTES ses capacités, elle n'a plus à en porter une précise.
        return filterEnemyTargetable2(opponent.board).map(c => c.instanceId);
      case "sacrifice":
      case "benediction":
        return player.board.map(c => c.instanceId);
      case "renforcement":
      case "discipline":
      case "usurpation":
      case "tactique":
        // Sur elle-même : aucune cible, on passe au mot-clé suivant.
        if (!bonusVersAutre(instanceOnPlay(card, kw))) continue;
        return player.board.map(c => c.instanceId);
      case "malediction": {
        // Malédiction X : seules les créatures de coût ≤ X sont désignables.
        const xMax = plafond("malediction");
        return filterEnemyTargetable2(opponent.board).filter(c => respecteCoutMax(c.card, xMax)).map(c => c.instanceId);
      }
      case "corruption": {
        // Corruption X : seules les créatures de coût ≤ X sont désignables.
        const xMax = plafond("corruption");
        return filterEnemyTargetable2(opponent.board).filter(c => respecteCoutMax(c.card, xMax)).map(c => c.instanceId);
      }
      case "affaiblissement":
      case "permutation":
      case "vampirisme":
        return filterEnemyTargetable2(opponent.board).map(c => c.instanceId);
      case "impact":
        // Unité ou héros ENNEMI.
        return impactTargetIds(player, opponent);
      case "mimique":
      case "metamorphose":
        return [
          ...player.board.map(c => c.instanceId),
          ...filterEnemyTargetable2(opponent.board).map(c => c.instanceId),
        ];
      case "remontee":
        // Toute unité des deux plateaux (la source n'est pas encore en jeu),
        // hors Ancré / non-ciblable.
        return [...player.board, ...opponent.board]
          .filter(c => canBeRemonteed(c, null))
          .map(c => c.instanceId);
      case "retour_differe": {
        // Mêmes règles de ciblage que Remontée : seule la destination diffère
        // (dessous du deck plutôt que la main). Retour différé X : coût ≤ X.
        const xMax = plafond("retour_differe");
        return [...player.board, ...opponent.board]
          .filter(c => canBeRemonteed(c, null))
          .filter(c => respecteCoutMax(c.card, xMax))
          .map(c => c.instanceId);
      }
      case "devoration":
        // Toute unité des deux plateaux. La source n'est pas encore en jeu, elle
        // ne peut donc pas figurer dans la liste : rien à exclure.
        // Dévoration X : coût ≤ X.
        return [...player.board, ...filterEnemyTargetable2(opponent.board)]
          .filter(c => respecteCoutMax(c.card, plafond("devoration")))
          .map(c => c.instanceId);
      case "incineration":
        // La cible désigne un CAMP, pas une carte. Les deux héros l'expriment,
        // mais cliquer une carte DU cimetière convoité est le geste que les
        // joueurs tentent d'eux-mêmes — on l'accepte donc aussi, comme sur la
        // forme SORT. `incinerationVictim` en déduit le camp via
        // `graveyardOwnerOf`.
        return [
          "friendly_hero", "enemy_hero",
          ...player.graveyard.map(c => c.instanceId),
          ...opponent.graveyard.map(c => c.instanceId),
        ];
      case "enterrement":
        // La cible désigne le joueur dont le deck est enterré : un héros.
        return ["friendly_hero", "enemy_hero"];
    }
  }
  // Repli : cible d'un effet composé à l'entrée "au choix" (unité et/ou héros).
  const cap = firstOnPlayComposedChoiceCap(card);
  if (cap?.composed?.target) {
    return composedChoiceTargetIds(cap.composed.target, player, opponent, false); // effet composé de créature (à l'entrée)
  }
  return [];
}

const GRAVEYARD_TARGETING_KEYWORDS: Keyword[] = ["rappel", "heritage_du_cimetiere", "exhumation"];

export function creatureNeedsGraveyardTarget(card: Card): boolean {
  if (card.card_type !== "creature") return false;
  // Mode-aware : un Rappel/Exhumation/Héritage en mode non-invocation ne doit
  // pas ouvrir le sélecteur de cimetière à l'entrée en jeu.
  return card.keywords.some(kw => GRAVEYARD_TARGETING_KEYWORDS.includes(kw) && cardHasKwOnPlay(card, kw));
}

export function getGraveyardTargets(state: GameState, card: Card): string[] {
  return prochainChoixCimetiere(state, card)?.targets ?? [];
}

/** Cartes du cimetière qu'un mot-clé d'entrée en jeu peut prendre. */
function ciblesCimetiereDe(state: GameState, card: Card, kw: Keyword): string[] {
  const player = state.players[state.currentPlayerIndex];
  if (kw === "rappel") {
    const x = getCardKwX(card, "rappel", undefined, 0);
    return player.graveyard.filter(c => respecteCoutMax(c.card, x)).map(c => c.instanceId);
  }
  if (kw === "heritage_du_cimetiere") {
    return player.graveyard.filter(c => c.card.card_type === "creature").map(c => c.instanceId);
  }
  if (kw === "exhumation") {
    // Même plafond que la résolution (cf. hasKwOnPlay "exhumation") : un écart
    // ici proposerait au cimetière des créatures que le moteur refusera, ou
    // — comme c'était le cas — en proposerait de trop chères.
    const x = getCardKwX(card, "exhumation", undefined, 0);
    return player.graveyard.filter(c => c.card.card_type === "creature" && respecteCoutMax(c.card, x)).map(c => c.instanceId);
  }
  return [];
}

/** Le PROCHAIN choix de cimetière d'une unité : un par mot-clé qu'elle porte
 *  à l'entrée en jeu, dans l'ordre où le moteur les applique (Exhumation,
 *  Héritage, Rappel). `pris` : ce qui est déjà désigné (mot-clé → carte) — une
 *  carte retenue n'est pas reproposée. Un mot-clé sans carte possible est
 *  sauté. null = plus rien à choisir.
 *
 *  Avant, UN seul choix servait tous ces mots-clés : la carte allait au
 *  premier, et les suivants prenaient d'office la dernière carte du cimetière
 *  (« Hiérophante Highantler » : on choisissait l'unité ranimée, jamais la
 *  carte rappelée en main). */
export function prochainChoixCimetiere(
  state: GameState, card: Card, pris: Partial<Record<string, string>> = {},
): { kw: Keyword; targets: string[] } | null {
  const dejaPrises = new Set(Object.values(pris));
  for (const kw of effetsDuChoixCimetiere(card)) {
    if (pris[kw]) continue;
    const targets = ciblesCimetiereDe(state, card, kw).filter(id => !dejaPrises.has(id));
    if (targets.length > 0) return { kw, targets };
  }
  return null;
}

// ─── Pour quel(s) effet(s) le joueur choisit-il ? ───────────────────────────
//
// Sur une UNITÉ, un seul choix sert tous ses effets du même genre : la carte
// désignée au cimetière va à l'Exhumation, puis à l'Héritage, puis au Rappel
// (cf. playCard), et la cible désignée sur le plateau sert tous ses mots-clés
// ciblés. L'interface doit pouvoir le DIRE (« pour quel effet je choisis »)
// sans recopier ces listes privées : ces trois fonctions les lui exposent.

/** Mots-clés d'entrée en jeu que sert le choix du CIMETIÈRE, dans l'ordre où
 *  le moteur les applique : le premier reçoit la carte choisie. */
export function effetsDuChoixCimetiere(card: Card): Keyword[] {
  if (card.card_type !== "creature") return [];
  const ordreDuMoteur: Keyword[] = ["exhumation", "heritage_du_cimetiere", "rappel"];
  return ordreDuMoteur.filter(kw => card.keywords.includes(kw) && cardHasKwOnPlay(card, kw));
}

/** Ce que sert la CIBLE désignée à l'entrée en jeu d'une unité : ses mots-clés
 *  ciblés, dans l'ordre de la carte (le premier dicte les cibles proposées,
 *  cf. getCreatureTargets), ou à défaut sa capacité composée « au choix ». */
export function effetsDeLaCibleDUnite(card: Card): { motsCles: Keyword[]; compose: import("./types").Capability | null } {
  if (card.card_type !== "creature") return { motsCles: [], compose: null };
  const motsCles = card.keywords.filter((kw) => {
    if (!cardHasKwOnPlay(card, kw)) return false;
    if (BONUS_A_BENEFICIAIRE.has(kw)) return bonusVersAutre(instanceOnPlay(card, kw));
    if (porteeOnPlay(card, kw)) return false;
    if ((ACTIONS_CIBLEES_DE_CREATURE as readonly string[]).includes(kw)) return !kwInstanceSoi(instanceOnPlay(card, kw));
    return CREATURE_TARGETING_KEYWORDS.includes(kw);
  });
  return { motsCles: [...new Set(motsCles)], compose: motsCles.length ? null : firstOnPlayComposedChoiceCap(card) ?? null };
}

/** L'effet d'une ACTION qu'alimente un créneau de cible : son mot-clé
 *  (`kw_i`, `kw_i:k`), sa capacité composée (`uid#i`), le don d'un mot-clé
 *  (`grant_target`), ou un créneau hérité des anciens effets. */
export function effetDuCreneau(card: Card, slot: SpellTargetSlot):
  | { genre: "motcle"; instance: SpellKeywordInstance }
  | { genre: "compose"; capacite: import("./types").Capability }
  | { genre: "don" }
  | { genre: "herite"; label: string | null } {
  const kw = /^kw_(\d+)(?::\d+)?$/.exec(slot.slot);
  if (kw) {
    // `kw_${i}` indexe la vue IMMÉDIATE (les effets à Retard en sont écartés).
    const instance = immediateSpellView(card).spell_keywords?.[Number(kw[1])];
    if (instance) return { genre: "motcle", instance };
  }
  if (slot.slot === "grant_target") return { genre: "don" };
  const uid = /^(.+)#\d+$/.exec(slot.slot)?.[1];
  const capacite = uid ? getCapabilities(card).find(c => c.uid === uid) : undefined;
  if (capacite) return { genre: "compose", capacite };
  return { genre: "herite", label: slot.label ?? null };
}

export function creatureNeedsDivination(card: Card): boolean {
  // Gaté sur le mode on-play : une Divination en tap/mort/etc. ne doit pas
  // ouvrir la modale à l'invocation (elle se résout au hasard au déclenchement).
  return card.card_type === "creature" && cardHasKwOnPlay(card, "divination" as Keyword);
}

/** SECONDE VIE X — coût alternatif pour rejouer cette instance depuis le
 *  cimetière. Source unique, partagée par l'interface (qui grise ce qui n'est
 *  pas payable) et par le moteur (qui débite) : un écart entre les deux
 *  laisserait proposer des créatures injouables. */
export function secondeVieCost(inst: CardInstance): number {
  // Lecture SANS déclencheur : sur une créature la capacité vit sous
  // `on_play`, sur un sort sous `spell_resolution`. `getKwX` ne regarde que le
  // premier et rendait 1 (le défaut) pour tout sort, quel que soit son X.
  const cap = getCapabilities(inst.card).find(c => c.abilityId === "seconde_vie" && c.effectKind !== "emblem");
  return cap?.params?.x ?? 1;
}

/** La carte porte-t-elle encore Seconde vie ? Lecture unifiée (créature ou
 *  sort, quel que soit le support) — l'interface ne doit pas relire
 *  `card.keywords` à la main, ce qui ignorait les sorts. */
export function hasSecondeVie(inst: CardInstance): boolean {
  return hasKw(inst, "seconde_vie");
}

/** SECONDE VIE — cette carte de MON cimetière est-elle jouable MAINTENANT ?
 *
 *  Pendant de `canPlayCard` pour la provenance cimetière, et source UNIQUE des
 *  deux côtés : `playCard` refuse l'action sur les mêmes critères, et
 *  l'interface ne surligne que ce qui partira vraiment. Trois différences avec
 *  `canPlayCard`, et elles comptent :
 *    · le coût en mana est le X de Seconde vie, sans les remises de main ;
 *    · le test défausse/repli perd son `-1` : la carte jouée n'est pas en main ;
 *    · une carte SANS Seconde vie n'est jamais jouable d'ici, quel que soit
 *      son coût. */
export function canPlayFromGraveyard(state: GameState, cardInstanceId: string): boolean {
  const player = state.players[state.currentPlayerIndex];
  const inst = player.graveyard.find(c => c.instanceId === cardInstanceId);
  if (!inst) return false;
  if (!hasKw(inst, "seconde_vie")) return false;
  if (secondeVieCost(inst) > player.mana) return false;
  const card = inst.card;
  const lifeCost = getLifeCost(card);
  if (lifeCost > 0 && player.hero.hp - lifeCost <= 0) return false;
  if (player.hand.length < getDiscardCost(card) + getTopdeckCost(card)) return false;
  const sacrificeCost = getSacrificeCost(card);
  if (player.board.length < sacrificeCost) return false;
  const retreatCost = getRetreatCost(card);
  if (!retraitePossible(player, retreatCost, player.hand.length)) return false;
  if (getExileCost(card) > player.deck.length) return false;
  if (!placeLibrePour(player, card, sacrificeCost + retreatCost)) return false;
  // Même garde que depuis la main : un sort sans AUCUNE cible se consumerait
  // dans le vide, et ici la carte n'aurait même plus de Seconde vie à retenter.
  if (card.card_type === "spell") {
    const slots = getSpellTargetSlots(card);
    if (slots.length > 0 && slots.every(sl => getSpellSlotTargets(state, card, sl).length === 0)) {
      return false;
    }
  }
  return true;
}

/** CREUSER X — la carte doit-elle ouvrir le picker « 1 parmi X » à son entrée ?
 *  Vaut pour les CRÉATURES (mot-clé en mode invocation) comme pour les SORTS.
 *  Gaté sur le mode on-play : un Creuser réglé en mort/tap se résout tout seul. */
export function cardNeedsCreuser(card: Card): boolean {
  if (card.card_type === "spell") {
    return (card.spell_keywords ?? []).some(kw => kw.id === "creuser");
  }
  return cardHasKwOnPlay(card, "creuser" as Keyword);
}

/** Les X cartes du DESSOUS du deck, dans l'ordre où le picker doit les montrer
 *  (le fond du deck en premier) — même ordre que la tranche lue par
 *  resolveCreuser, sans quoi l'index choisi désignerait une autre carte. */
export function getCreuserCards(player: PlayerState, x: number): CardInstance[] {
  if (x <= 0 || player.deck.length === 0) return [];
  const count = Math.min(x, player.deck.length);
  return player.deck.slice(player.deck.length - count);
}

/** PRÉSAGE — la carte doit-elle ouvrir le picker « désigne la carte du dessus »
 *  à son entrée ? Vaut pour les CRÉATURES comme pour les SORTS, sur le modèle de
 *  `cardNeedsCreuser`. Gaté sur le mode on-play : un Présage réglé en mort/tap
 *  se résout au hasard à son déclenchement, sans modale. */
export function cardNeedsPresage(card: Card): boolean {
  if (card.card_type === "spell") {
    return (card.spell_keywords ?? []).some(kw => kw.id === "presage");
  }
  return cardHasKwOnPlay(card, "presage" as Keyword);
}

export function creatureNeedsTraqueDuDestin(card: Card): boolean {
  return card.card_type === "creature" && cardHasKwOnPlay(card, "traque_du_destin" as Keyword);
}

/** Compute X for Traque du destin from the card's effect_text bracket
 *  notation, falling back to `floor(mana_cost / 2)` (minimum 1). Mirrors
 *  the calculation used by the engine when resolving the on-summon trigger
 *  so the UI shows exactly as many revealed cards as the player will
 *  receive a choice over. */
export function getTraqueDuDestinX(card: Card): number {
  const xVals = parseXValuesFromEffectText(card.effect_text);
  return xVals["traque_du_destin"] || Math.max(1, Math.floor(card.mana_cost / 2));
}

// Ces helpers gouvernent l'ouverture de la modale « 1 parmi 3 » À L'INVOCATION.
// Ils doivent donc être gatés sur le mode on_play : une Sélection réglée en
// tap/fin de tour ne doit PAS proposer de carte à l'entrée.
/** Les trois Sélections « 1 parmi 3 » d'une créature, dans l'ordre de repli
 *  historique (celui des anciens blocs du store). L'ordre d'AUTEUR, quand la
 *  carte le donne (`keyword_instances`), prime côté client — cf.
 *  ordreSelectionsCreature. */
export const SELECTION_KWS_CREATURE = ["selection", "renfort_royal", "selection_magique", "tresor"] as const;
export type SelectionKwCreature = typeof SELECTION_KWS_CREATURE[number];

/** Sélections d'une créature qui s'ouvrent à l'ENTRÉE, dans l'ordre d'auteur
 *  (`keyword_instances`) — les mots-clés hors de cette liste suivent, dans
 *  l'ordre de repli. Le client ouvre un sélecteur par entrée, dans cet ordre. */
export function ordreSelectionsCreature(card: Card): SelectionKwCreature[] {
  const presentes = SELECTION_KWS_CREATURE.filter((kw) => card.card_type === "creature" && cardHasKwOnPlay(card, kw));
  const auteur = (card.keyword_instances ?? [])
    .map((i) => i.id as string)
    .filter((id): id is SelectionKwCreature => (presentes as readonly string[]).includes(id));
  const vues = new Set<string>();
  const out: SelectionKwCreature[] = [];
  for (const kw of [...auteur, ...presentes]) {
    if (vues.has(kw)) continue;
    vues.add(kw);
    out.push(kw);
  }
  return out;
}

export function creatureNeedsSelection(card: Card): boolean {
  return card.card_type === "creature" && cardHasKwOnPlay(card, "selection" as Keyword);
}

export function creatureNeedsRenfortRoyal(card: Card): boolean {
  return card.card_type === "creature" && cardHasKwOnPlay(card, "renfort_royal" as Keyword);
}

export function creatureNeedsTresor(card: Card): boolean {
  return card.card_type === "creature" && cardHasKwOnPlay(card, "tresor" as Keyword);
}

export function creatureNeedsMagicalSelection(card: Card): boolean {
  return card.card_type === "creature" && cardHasKwOnPlay(card, "selection_magique" as Keyword);
}

/** Contribution de la SOURCE au germe d'un tirage de Sélection.
 *
 *  Sans elle, deux exemplaires de la même carte résolus au même instant tirent
 *  le même germe — donc la même offre. Vu en partie : deux « Esprit aux Mille
 *  Perles » proposant les trois mêmes cartes. Le germe ne repose que sur l'état
 *  du joueur (tour, main, plateau, deck, cimetière, mana), identique pour les
 *  deux, et la file de fin de tour ne met PAS le tour en pause sur une Sélection
 *  (son effet composé n'a pas de `target`) : les deux offres sont calculées coup
 *  sur coup, sur un état rigoureusement inchangé.
 *
 *  `instanceId` est produit par la RNG semée à la création de l'instance : il
 *  est donc identique chez les deux clients, et le tirage reste reproductible. */
/** Composante PROPRE À LA PARTIE des graines d'offre (Sélections, Foi,
 *  Conquête…) : la position de la RNG portée par l'état. Identique chez les deux
 *  clients et constante pendant toute une action (le champ n'est réécrit qu'en
 *  fin d'`applyAction`), donc le moteur recalcule la même offre que le client.
 *  Sans elle, tour + main + deck + mana se répétaient d'une partie à l'autre
 *  avec les mêmes decks ⇒ mêmes offres. Masquée sur 30 bits pour que la somme
 *  reste un entier sûr dans le LCG. */
function graineDePartie(state: GameState): number {
  return ((state.rngState ?? 0) >>> 2) & 0x3fffffff;
}

function saltDeSource(seedSalt: string | undefined): number {
  if (!seedSalt) return 0;
  let h = 0;
  for (let i = 0; i < seedSalt.length; i++) h = (h * 31 + seedSalt.charCodeAt(i)) & 0x7fffffff;
  return h;
}

// Sélection X / Renfort Royal X always offer up to this many cards. X is
// now a mana-cost ceiling on the offered pool — see getSelectionCards.
const SELECTION_OFFER_COUNT = 3;

/** Alliances éligibles à un tirage d'alignement, réparties en DEUX paniers.
 *
 *  `propre` = les alliances du même alignement que la source ; `neutre` = les
 *  alliances neutres, ouvertes en RENFORT aux alignements tranchés.
 *
 *  Pourquoi ce renfort : bon et maléfique ne comptent que 2 alliances chacun
 *  quand le neutre en compte 5 — les camps tranchés étaient de loin les plus
 *  pauvres, au point qu'une Invocation X pouvait ne rien trouver au coût
 *  demandé. Le neutre, lui, ne gagne rien : c'est le terrain commun, pas un
 *  camp. L'asymétrie est assumée.
 *
 *  Les deux paniers restent SÉPARÉS parce que le tirage est pondéré : une carte
 *  de l'alignement propre pèse deux fois une neutre. Fondus en un seul pool, la
 *  Découverte d'une carte maléfique afficherait ~73 % de neutre et cesserait de
 *  « sentir » l'alliance.
 *
 *  Mercenaires (alignement « spéciale ») n'entre dans AUCUN panier : il reste
 *  atteignable par le seul repli hors-alignement. Choix assumé, pas un oubli.
 *
 *  Repli (source sans alignement déterminable) : alliances du deck +
 *  Mercenaires, comportement historique — tout va dans `propre`, la pondération
 *  n'a alors aucun effet. */
function selectionAllianceBuckets(
  source: { alliance?: string | null; card_alignment?: string | null } | null,
  player: PlayerState,
): { propre: Set<string>; neutre: Set<string> } {
  const alignment = source ? getEffectiveAlignment(source) : null;
  if (alignment) {
    const propre = new Set<string>();
    const neutre = new Set<string>();
    for (const [allianceId, def] of Object.entries(ALLIANCES)) {
      if (def.alignment === alignment) propre.add(allianceId);
      // Le neutre n'est un renfort que pour les alignements TRANCHÉS : pour une
      // source neutre, ses alliances sont déjà dans `propre`.
      else if (def.alignment === "neutre") neutre.add(allianceId);
    }
    // Universel : proposé à TOUS, quel que soit l'alignement — dans le panier
    // de renfort (poids simple), pour que l'alignement propre reste dominant.
    neutre.add(ALLIANCE_UNIVERSELLE);
    return { propre, neutre };
  }
  // Fallback : deck alliances + Mercenaires
  const propre = new Set<string>();
  propre.add("Mercenaires");
  propre.add(ALLIANCE_UNIVERSELLE);
  for (const c of [...player.hand, ...player.board, ...player.deck, ...player.graveyard]) {
    if (c.card.alliance && c.card.alliance !== "Mercenaires") propre.add(c.card.alliance);
  }
  return { propre, neutre: new Set<string>() };
}

/** Union des deux paniers — pour les simples tests d'APPARTENANCE (« cette
 *  carte est-elle atteignable ? »), qui n'ont pas à connaître la pondération.
 *  Seul consommateur aujourd'hui : la validation de `spendEpargne`. */
function alliancesForSelectionAlignment(
  source: { alliance?: string | null; card_alignment?: string | null } | null,
  player: PlayerState,
): Set<string> {
  const { propre, neutre } = selectionAllianceBuckets(source, player);
  return new Set([...propre, ...neutre]);
}

/** Répartit des candidats déjà filtrés selon les deux paniers d'alignement. */
function partitionParAlignement<T extends { alliance?: string | null }>(
  candidats: T[],
  buckets: PaniersAlignement,
): { propre: T[]; neutre: T[] } {
  const propre: T[] = [];
  const neutre: T[] = [];
  for (const c of candidats) {
    const estNeutre = buckets.estNeutre
      ? buckets.estNeutre(c as unknown as Card)
      : !!c.alliance && buckets.neutre.has(c.alliance);
    if (estNeutre) neutre.push(c);
    else propre.push(c);
  }
  return { propre, neutre };
}

/** Paniers d'alignement d'une offre. Par défaut, le tri se fait par ALLIANCE
 *  (`neutre` = alliances neutres). `estNeutre`, quand il est fourni, trie carte
 *  par carte — Trésor en a besoin : ses objets portent leur PROPRE alignement,
 *  distinct de celui de leur alliance (des objets « neutres » de l'alliance
 *  Elfes, par exemple). */
type PaniersAlignement = { propre: Set<string>; neutre: Set<string>; estNeutre?: (c: Card) => boolean };

/** Nombre de cartes NEUTRES tolérées dans une offre de `n` cartes : une sur
 *  trois, soit le ratio 2:1 de la règle. Toujours ≥ 1 dès qu'on propose au
 *  moins une carte, sinon le renfort neutre n'apparaîtrait jamais. */
function quotaNeutre(n: number): number {
  return Math.max(1, Math.floor(n / SELECTION_OFFER_COUNT));
}

/** OFFRE pondérée (familles « révèle N, garde 1 »). Au plus `quotaNeutre(n)`
 *  cartes neutres ; le reste vient de l'alignement propre, et le neutre COMBLE
 *  si le propre n'a pas assez de candidats — on ne rend jamais moins de cartes
 *  qu'avant l'ouverture du pool.
 *
 *  `melanger` est injecté : les appelants tirent avec le pseudo-RNG semé sur
 *  l'état, PAS avec `rng()`. C'est ce qui permet aux deux clients de voir la
 *  même offre sans consommer la RNG partagée. */
function offrePonderee<T extends { alliance?: string | null }>(
  candidats: T[],
  buckets: PaniersAlignement,
  n: number,
  melanger: (arr: T[]) => T[],
): T[] {
  const { propre, neutre } = partitionParAlignement(candidats, buckets);
  if (neutre.length === 0) return melanger(propre).slice(0, n);

  const maxNeutre = Math.min(quotaNeutre(n), neutre.length);
  const propreMelange = melanger(propre);
  const neutreMelange = melanger(neutre);
  const retenus = propreMelange.slice(0, n - maxNeutre);
  retenus.push(...neutreMelange.slice(0, n - retenus.length));
  // Alignement propre trop pauvre : le neutre comble le reliquat.
  if (retenus.length < n) {
    const dejaPris = new Set(retenus);
    for (const c of [...propreMelange, ...neutreMelange]) {
      if (retenus.length >= n) break;
      if (!dejaPris.has(c)) { retenus.push(c); dejaPris.add(c); }
    }
  }
  return retenus;
}

/** TIRAGE DIRECT pondéré (Invocation X, Déchainement) : une carte de
 *  l'alignement propre a deux fois plus de chances qu'une neutre.
 *
 *  Consomme EXACTEMENT un `rng()`, quel que soit le contenu des paniers : le
 *  nombre d'appels doit être identique chez les deux clients, sinon leurs flux
 *  aléatoires se décalent pour tout le reste de la partie. */
function tirageUniquePondere<T extends { alliance?: string | null }>(
  candidats: T[],
  buckets: { propre: Set<string>; neutre: Set<string> },
): T | undefined {
  if (candidats.length === 0) return undefined;
  const { propre, neutre } = partitionParAlignement(candidats, buckets);
  if (propre.length === 0 || neutre.length === 0) {
    return candidats[Math.floor(rng() * candidats.length)];
  }
  const poids = propre.length * 2 + neutre.length;
  const tir = rng() * poids;
  return tir < propre.length * 2
    ? propre[Math.floor(tir / 2)]
    : neutre[Math.min(neutre.length - 1, Math.floor(tir - propre.length * 2))];
}

/** Invocation X : invoque une créature aléatoire de coût EXACTEMENT X issue de
 *  la « collection » du joueur — toutes les communes + les éditions limitées
 *  qu'il possède réellement (ownedLimitedCardIds, même définition que Renfort
 *  Royal : carte datée hors set) — restreinte aux alliances du même alignement
 *  que la carte source (repli : alliances du deck + Mercenaires, comme
 *  Sélection) et aux cartes légales dans le format du match. Tirage via le RNG
 *  seedé partagé : la résolution a lieu dans applyAction, donc les deux clients
 *  tirent la même carte. La créature arrive avec le mal d'invocation et SANS
 *  déclencher ses effets d'arrivée (précédent Appel de la faction). No-op si le
 *  plateau est plein ou si aucun candidat au coût exact — pas de repli ≤ X. */
/** Invocations multiples : liste des coûts portée par la carte (keyword_instances
 *  côté créature, spell_keywords côté sort) — lue via le modèle unifié pour ne
 *  pas dupliquer les deux chemins. Vide si la capacité n'est pas sur la carte. */
function invocationSetupOf(card: Card, costBonus = 0): { costs: number[]; race?: string; alliance?: string; faction?: string } {
  const cap = getCapabilities(card).find((c) => c.abilityId === "invocations_multiples");
  return {
    // `costs` est le SEUL X de sort qui ne transite pas par
    // `spellResolutionInstances` (il est lu directement sur la capacité, en
    // tableau) : Chant devait donc être appliqué ici en plus. Le filtre
    // « > 0 » porte sur la valeur d'ORIGINE — un coût laissé à 0 dans la forge
    // reste une entrée vide, ce n'est pas au bonus de le réveiller.
    costs: (cap?.costs ?? [])
      .filter((n) => typeof n === "number" && n > 0)
      .map((n) => n + costBonus),
    race: cap?.race || undefined,
    alliance: cap?.alliance || undefined,
    faction: cap?.faction || undefined,
  };
}

/** Compagnons : crée une instance de chaque carte LIÉE (linkedCardIds, choisis
 *  à la création dans la forge), les ajoute au deck du contrôleur puis
 *  REMÉLANGE tout le deck (shuffleArray semé — les deux clients tirent le même
 *  ordre). Les cartes liées sont résolues par id dans les pools du match
 *  (allianceCardPool + allSpellsPool, complétés au chargement du match par les
 *  cartes liées hors pool — cf. page du match) ; un id introuvable est sauté
 *  avec un warn, sans bloquer les autres. La garde « une seule fois »
 *  (compagnonsFired) appartient aux APPELANTS : côté sort il n'y a pas
 *  d'instance durable à marquer. */
function resolveCompagnons(
  owner: PlayerState,
  sourceCard: Card,
  alliancePool: Card[] | undefined,
  spellsPool: Card[] | undefined,
): void {
  const cap = getCapabilities(sourceCard).find((c) => c.abilityId === "compagnons");
  const ids = (cap?.linkedCardIds ?? []).filter((n) => typeof n === "number" && n > 0);
  if (ids.length === 0) {
    console.warn(
      `[engine] Compagnons : aucune carte liée configurée pour « ${sourceCard.name} » — vérifiez la forge.`,
    );
    return;
  }
  const byId = viviersParId(alliancePool, spellsPool);
  const added: CardInstance[] = [];
  for (const id of ids) {
    const def = byId.get(id);
    if (!def) {
      // Un pool incomplet serait sinon un no-op TOTALEMENT silencieux (même
      // leçon que le renfort neutre de Sélection) : autant que ça se voie.
      console.warn(
        `[engine] Compagnons : carte liée id=${id} introuvable dans les pools du match pour « ${sourceCard.name} » — entrée sautée.`,
      );
      continue;
    }
    added.push(createCardInstance(def));
  }
  if (added.length === 0) return;
  owner.deck.push(...added);
  owner.deck = shuffleArray(owner.deck);
  // Après l'ajout : une liste vide (aucune carte liée résolue) n'anime rien.
  compagnonsSink.push({ ownerId: owner.id, cards: added.map((i) => i.card) });
}

/** INFESTATION — plafond du deck : au-delà, plus aucune copie n'est ajoutée.
 *  Les copies gardent Infestation (effet boule de neige voulu par l'auteur) ;
 *  ce plafond empêche seulement l'état de grossir sans fin. */
export const INFESTATION_DECK_CAP = 60;

/** INFESTATION X — mélange X copies de `source` dans le deck de `owner`.
 *  Copies de l'état ACTUEL (bonus permanents compris, comme Dédoublement), un
 *  objet carte par copie (des copies qui partageraient leur `card` se
 *  modifieraient ensemble). */
function resolveInfestation(source: CardInstance, owner: PlayerState, x: number): void {
  const n = Math.min(Math.max(0, x), INFESTATION_DECK_CAP - owner.deck.length);
  if (n <= 0) return;
  const added: CardInstance[] = [];
  for (let i = 0; i < n; i++) {
    const copie = createCardInstance({ ...source.card });
    copie.infestationAutoSummon = true;
    added.push(copie);
  }
  owner.deck.push(...added);
  owner.deck = shuffleArray(owner.deck);
  compagnonsSink.push({ ownerId: owner.id, cards: added.map((i) => i.card), variant: "infestation" });
}

/** Enchaîne une Invocation par coût listé, dans l'ordre. Chaque entrée suit les
 *  règles d'Invocation X (créature aléatoire de la collection au coût EXACT,
 *  alignement de la source, format du match) ; un coût sans candidat est sauté
 *  sans bloquer les suivants. */
function resolveMultipleInvocations(
  owner: PlayerState,
  sourceCard: Card,
  pool: Card[] | undefined,
  formatCode: FormatCode | null,
  // Bonus d'amplification (Chant + tempo), passé EXPLICITEMENT par le chemin
  // sort. On ne lit pas les drapeaux ici : ce résolveur sert aussi les créatures
  // (entrée en jeu, râle d'agonie…), qui peuvent se résoudre PENDANT un sort —
  // elles hériteraient alors d'un bonus qui ne les concerne pas. La face
  // créature du tempo n'en a de toute façon pas besoin : son bonus est déjà gravé
  // dans les `costs[]` de sa propre carte.
  costBonus = 0,
): void {
  const { costs, race, alliance, faction } = invocationSetupOf(sourceCard, costBonus);
  if (costs.length === 0) {
    console.warn(
      `[engine] Invocations multiples : aucun coût configuré pour « ${sourceCard.name} » — vérifiez l'onglet Capacités.`,
    );
    return;
  }
  for (const cost of costs) {
    if (!placeLibreUnite(owner)) break;
    resolveInvocationSummon(owner, sourceCard, cost, pool, formatCode, { race, alliance, faction });
  }
}

function resolveInvocationSummon(
  owner: PlayerState,
  sourceCard: Card,
  x: number,
  pool: Card[] | undefined,
  formatCode: FormatCode | null,
  // Restriction explicite du pool (Invocations multiples, Invocation composée).
  // Renseignée, elle REMPLACE le filtre d'alignement : « race Loups » doit
  // pouvoir piocher hors de l'alignement de la carte source. Vide ⇒ comportement
  // historique d'Invocation X (alliances du même alignement).
  restrict?: ComposedPoolFilter,
  // Invocation composée « X au hasard » : X devient un PLAFOND (coût 1 à X)
  // au lieu d'un coût exact, et le hasard porte sur la créature tirée.
  plafond = false,
  // Plancher A de ce plafond : coût A à X (1 par défaut).
  minX = 1,
): void {
  if (!placeLibreUnite(owner)) return;
  if (!pool || pool.length === 0) return;
  // X absent / ≤ 0 ⇒ n'importe quel coût (chaque carte à chances égales).
  const libre = coutLibre(x);
  const plancher = plancherAleatoire(minX, x);
  const restricted = !!(restrict?.race || restrict?.alliance || restrict?.faction || restrict?.keywordId);
  const buckets = selectionAllianceBuckets(sourceCard, owner);
  const allowedAlliances = new Set([...buckets.propre, ...buckets.neutre]);
  const legal = formatCode ? getFormatFilterByCode(formatCode) : null;
  const ownedLimited = new Set(owner.ownedLimitedCardIds ?? []);
  const candidates = pool.filter(c =>
    c.card_type === "creature"
    && (libre || (plafond ? (c.mana_cost >= plancher && c.mana_cost <= x) : c.mana_cost === x))
    && (restricted
      // matchesPoolFilter : même prédicat que les Sélections composées, donc
      // faction et « mot-clé porté » deviennent utilisables ici aussi.
      ? matchesPoolFilter(c, restrict)
      : (!!c.alliance && allowedAlliances.has(c.alliance)))
    && ((c.rarity ?? "Commune") === "Commune"
      || (c.card_year != null && c.set_id == null && ownedLimited.has(c.id)))
    && (!legal || legal(c)),
  );
  if (candidates.length === 0) {
    // Un tirage vide est un no-op TOTALEMENT silencieux en partie (Renaissance
    // de l'Aube Immémoriale : « race Phoenix, coût 6 » quand aucun phénix ne
    // coûte 6) : autant que ça se voie en console, comme pour Compagnons et
    // l'Invocation désignée.
    console.warn(
      `[engine] Invocation : aucune créature au coût ${libre ? "(libre)" : plafond ? `${plancher} à ${x}` : x}`
      + (restricted ? ` pour le filtre ${JSON.stringify(restrict)}` : "")
      + ` dans la collection pour « ${sourceCard.name} » — rien n'est invoqué.`,
    );
    return;
  }
  // Pondération 2:1 en faveur de l'alignement propre — sauf quand `restrict`
  // a REMPLACÉ le filtre d'alignement : « invoque un Loup » ne doit pas se voir
  // réintroduire une préférence d'alignement par la bande.
  const chosen = restricted
    ? candidates[Math.floor(rng() * candidates.length)]
    : tirageUniquePondere(candidates, buckets)!;
  mettreEnJeuInvoquee(owner, chosen);
}

/** INVOCATION DEPUIS UNE ZONE : met en jeu une unité de la main ou du deck de
 *  `owner`. C'est la CARTE ELLE-MÊME qui arrive, pas une copie : elle garde ce
 *  qu'elle a reçu hors du plateau (bonus d'Entrainement, capacité conférée en
 *  main, blessures) et son identité.
 *
 *  Simple mise en jeu, comme l'Appel depuis le deck : elle n'est pas JOUÉE,
 *  donc ni ses effets « à l'arrivée en jeu » ni ses Retards ne partent, et
 *  Exclusion ne la voit pas. Mal d'invocation sauf Traque.
 *
 *  Sans effet si le plateau est plein, ou si la carte n'est plus dans une de
 *  ces deux zones (désignée, puis partie avant la résolution). */
function mettreEnJeuDepuisZone(u: CardInstance, owner: PlayerState): boolean {
  if (u.card.card_type !== "creature" || !placeLibreUnite(owner)) return false;
  const zone = owner.hand.includes(u) ? owner.hand : owner.deck.includes(u) ? owner.deck : null;
  if (!zone) return false;
  zone.splice(zone.indexOf(u), 1);
  // Marques de retour automatique posées sur une carte du deck : elle n'y est plus.
  u.cycleEternelAutoPlay = false;
  u.infestationAutoSummon = false;
  u.hasSummoningSickness = !hasKw(u, "charge");
  u.hasAttacked = false;
  u.attacksRemaining = maxAttacksFor(u);
  u.tapped = false;
  owner.board.push(u);
  return true;
}

/** Met en jeu une créature INVOQUÉE (Invocation aléatoire ou désignée).
 *  Mal d'invocation par défaut (précédent Appel de la faction), MAIS la créature
 *  invoquée garde ses propres mots-clés : une Traque (id moteur `charge`) doit
 *  pouvoir attaquer le tour de son arrivée, comme quand elle est jouée depuis
 *  la main ou ressuscitée par Exhumation. `hasKw` plutôt que
 *  `keywords.includes` : il lit le modèle unifié, donc aussi une Traque portée
 *  par `keyword_instances` / `capabilities` seuls. */
function mettreEnJeuInvoquee(owner: PlayerState, card: Card): void {
  const summoned = createCardInstance(card);
  summoned.hasSummoningSickness = !hasKw(summoned, "charge");
  owner.board.push(summoned);
}

/** INVOCATION DÉSIGNÉE (effet composé, `composed.cardId`) : met en jeu la
 *  carte choisie à la création, résolue par id dans les pools du match —
 *  complétés au chargement par les cartes désignées hors pool, comme pour
 *  Compagnons. Un id introuvable, ou un sort, est un no-op signalé par un warn :
 *  un silence total serait indiscernable d'un effet cassé. */
function resolveDesignatedSummon(
  owner: PlayerState,
  cardId: number,
  alliancePool: Card[] | undefined,
  spellsPool: Card[] | undefined,
  sourceName: string,
): void {
  const def = viviersParId(alliancePool, spellsPool).get(cardId);
  if (!def) {
    console.warn(`[engine] Invocation désignée : carte id=${cardId} introuvable dans les pools du match pour « ${sourceName} » — no-op.`);
    return;
  }
  // OBJET désigné : posé sur la table, non équipé, sans ses effets d'arrivée —
  // comme l'objet d'une Invocation aléatoire.
  if (def.card_type === "item") {
    if (!placeLibreObjet(owner)) return;
    owner.items = [...objetsDe(owner), createCardInstance(def)];
    return;
  }
  if (def.card_type !== "creature") {
    console.warn(`[engine] Invocation désignée : la carte id=${cardId} n'est ni une créature ni un objet (« ${sourceName} ») — no-op.`);
    return;
  }
  if (!placeLibreUnite(owner)) return;
  mettreEnJeuInvoquee(owner, def);
}

/** TUTEUR (effet composé, `composed.cardId`) : ajoute à la main du contrôleur
 *  la carte désignée à la création — créature OU sort — résolue par id dans
 *  les pools du match (complétés au chargement par les cartes désignées hors
 *  pool, cf. page du match). Id absent ou introuvable : no-op signalé par un
 *  warn, un silence total serait indiscernable d'un effet cassé. Main pleine :
 *  rien, comme une pioche sur main pleine. */
function resolveTuteur(
  owner: PlayerState,
  cardIds: number[],
  alliancePool: Card[] | undefined,
  spellsPool: Card[] | undefined,
  sourceName: string,
): void {
  if (cardIds.length === 0) {
    console.warn(`[engine] Tuteur : aucune carte désignée sur « ${sourceName} » — no-op.`);
    return;
  }
  const byId = viviersParId(alliancePool, spellsPool);
  // Dans l'ORDRE d'auteur, une instance NEUVE par entrée (deux fois le même id
  // = deux exemplaires) ; on s'arrête à la main pleine, les suivantes sont
  // perdues comme une pioche sur main pleine.
  for (const id of cardIds) {
    const def = byId.get(id);
    if (!def) {
      console.warn(`[engine] Tuteur : carte id=${id} introuvable dans les pools du match pour « ${sourceName} » — entrée sautée.`);
      continue;
    }
    if (owner.hand.length >= MAX_HAND_SIZE) return;
    owner.hand.push(createCardInstance(def));
  }
}

/** TUTEUR (forme curée, créature ou sort) : lit les cartes liées sur la
 *  capacité (`linkedCardIds`, même annexe que Compagnons) et les ajoute à la
 *  main via resolveTuteur — le même résolveur que le contenu composé. */
function resolveTuteurLie(
  owner: PlayerState,
  sourceCard: Card,
  alliancePool: Card[] | undefined,
  spellsPool: Card[] | undefined,
): void {
  const cap = getCapabilities(sourceCard).find((c) => c.abilityId === "tuteur");
  const ids = (cap?.linkedCardIds ?? []).filter((n) => typeof n === "number" && n > 0);
  resolveTuteur(owner, ids, alliancePool, spellsPool, sourceCard.name);
}

/** Déchainement X/Y : lance X sorts aléatoires de coût EXACTEMENT Y issus de
 *  la « collection » du joueur — mêmes règles de pool qu'Invocation X (toutes
 *  les communes + les éditions limitées possédées, alliances du même alignement
 *  que la carte source, cartes légales dans le format du match) mais sur
 *  `allSpellsPool` (sorts, toutes alliances — le pool de Concentration /
 *  Sélection magique). Chaque sort est lancé avec des cibles aléatoires via la
 *  machinerie de Relancer X (castSpellWithRandomTargets) ; tirages AVEC remise
 *  via le RNG semé partagé → déterministe sur les deux clients. Les sorts
 *  porteurs de Déchainement (récursion infinie) ou de Relancer (rejouerait
 *  l'historique — même garde que recastSpells) sont exclus du pool. No-op si
 *  aucun candidat au coût exact — pas de repli ≤ Y. */
function resolveDechainement(
  state: GameState,
  player: PlayerState,
  opponent: PlayerState,
  sourceCard: Card,
  x: number,
  y: number,
  // « ? » sur Y : le coût devient un PLAFOND, chaque sort est tiré parmi ceux
  // de coût 1 à Y — un sort par tirage, donc un coût effectif variable d'un
  // lancement à l'autre. Sans le drapeau, coût EXACTEMENT Y (règle d'origine).
  randomY = false,
): void {
  const pool = state.allSpellsPool;
  if (!pool || pool.length === 0 || x <= 0) return;
  // Y absent / ≤ 0 ⇒ actions de n'importe quel coût (un coût tiré par action).
  const libre = coutLibre(y);
  const buckets = selectionAllianceBuckets(sourceCard, player);
  const allowedAlliances = new Set([...buckets.propre, ...buckets.neutre]);
  const legal = state.formatCode ? getFormatFilterByCode(state.formatCode) : null;
  const ownedLimited = new Set(player.ownedLimitedCardIds ?? []);
  const candidates = pool.filter(c =>
    c.card_type === "spell"
    && (libre || (randomY ? (c.mana_cost >= 1 && c.mana_cost <= y) : c.mana_cost === y))
    && !!c.alliance && allowedAlliances.has(c.alliance)
    && ((c.rarity ?? "Commune") === "Commune"
      || (c.card_year != null && c.set_id == null && ownedLimited.has(c.id)))
    && (!legal || legal(c))
    // Modèle unifié, et non `spell_keywords` : la RÉSOLUTION passe par
    // `getCapabilities`, donc un Déchainement backfillé qui ne vivrait que dans
    // `capabilities` franchissait ce filtre puis se relançait quand même. Le
    // trou n'était que théorique tant que les sorts imbriqués étaient amputés
    // de leurs capacités ; il devient réel dès qu'ils les résolvent.
    && !getCapabilities(c).some(k => k.abilityId === "dechainement" || k.abilityId === "relancer"),
  );
  if (candidates.length === 0) return;
  for (let i = 0; i < x; i++) {
    // Un `rng()` par sort, pondéré — le COMPTE d'appels reste identique chez
    // les deux clients, ce qui préserve la synchro du flux aléatoire.
    const chosen = tirageUniquePondere(candidates, buckets)!;
    castSpellWithRandomTargets(state, player, opponent, chosen);
  }
}

/** Filtre de pool d'une Sélection COMPOSÉE (race / alliance / faction / type de
 *  carte / mot-clé porté). Cumulatif avec les règles de base (rareté, coût, alignement) : un
 *  champ absent ne filtre rien, un champ présent restreint. Le mot-clé est lu
 *  via le modèle unifié, donc une ability portée par `keyword_instances` ou
 *  `capabilities` seuls compte aussi. */
function matchesPoolFilter(card: Card, filter?: ComposedPoolFilter): boolean {
  if (!filter) return true;
  if (filter.race && !hasRace(card, filter.race)) return false;
  if (filter.alliance && card.alliance !== filter.alliance) return false;
  if (filter.faction && card.faction !== filter.faction) return false;
  if (filter.cardType && card.card_type !== filter.cardType) return false;
  if (filter.minCost && card.mana_cost < filter.minCost) return false;
  if (filter.keywordId && !getCapabilities(card).some(c => c.abilityId === filter.keywordId)) return false;
  return true;
}

/** PLANCHER A d'un coût « au hasard » (A à X). Borné à [1, X] : un A absent,
 *  nul ou supérieur au plafond ne doit jamais vider le tirage en silence — au
 *  pire il vaut X, et le coût redevient exact. */
export function plancherAleatoire(minX: number | undefined, plafond: number): number {
  const a = Math.floor(minX ?? 1);
  return Math.min(Math.max(1, a), Math.max(1, plafond));
}

/** OFFRE d'une Sélection selon son RÉGIME DE COÛT.
 *
 *  COÛT EXACT (défaut) : les trois cartes valent précisément X. C'était
 *  auparavant un PLAFOND (« coût ≤ X ») — une Sélection 6 offrait surtout des
 *  cartes à 1 ou 2, les seules nombreuses, et le X ne se lisait plus dans
 *  l'offre. Le coût exact rend le nombre saisi par l'auteur lisible sur la
 *  table. Épargne, qui désignait déjà un coût exact, rejoint la règle commune.
 *
 *  « ? » (randomX) et COÛT LIBRE (X ≤ 0) : chaque emplacement tire une carte
 *  UNIFORMÉMENT parmi celles du vivier comprises entre A et X (tout le vivier
 *  en coût libre) — trois tirages indépendants, sans doublon de carte. Chaque
 *  carte éligible a donc la même chance : un coût sort en proportion du nombre
 *  de cartes qui le portent. (Auparavant le COÛT était tiré à chances égales,
 *  ce qui sur-représentait les gros coûts, peu peuplés — arbitrage de l'auteur,
 *  2026-10-24.) Plusieurs cartes du même coût dans une offre sont permises.
 *
 *  Le QUOTA D'ALIGNEMENT tient dans les deux régimes : au plus une neutre sur
 *  trois. En régime aléatoire les cartes se choisissent une à une, le quota est
 *  donc décompté à la main — sans quoi trois tirages indépendants pouvaient
 *  rendre trois neutres, et la règle 2:1 sautait dès qu'on cochait « ? ».
 *
 *  `melanger` et `tirage` viennent du pseudo-RNG SEMÉ SUR L'ÉTAT de l'appelant :
 *  les deux clients voient la même offre sans consommer la RNG partagée. */
function offreSelection(
  vivier: Card[],
  x: number,
  randomX: boolean | undefined,
  buckets: PaniersAlignement,
  melanger: (arr: Card[]) => Card[],
  // Plancher A du « ? » : les cartes se tirent entre A et X (1 par défaut).
  minX = 1,
): Card[] {
  // X absent / ≤ 0 ⇒ N'IMPORTE QUEL COÛT : même régime que « ? », sur tout le
  // vivier.
  const libre = x <= 0;
  if (!randomX && !libre) {
    const exact = vivier.filter(c => c.mana_cost === x);
    return offrePonderee(exact, buckets, Math.min(SELECTION_OFFER_COUNT, exact.length), melanger);
  }
  const plafond = libre ? Infinity : Math.max(1, x);
  const plancher = libre ? -Infinity : plancherAleatoire(minX, plafond);
  const eligibles = vivier.filter(c => c.mana_cost >= plancher && c.mana_cost <= plafond);
  if (eligibles.length === 0) return [];

  const retenus: Card[] = [];
  const dejaPris = new Set<number>();
  let neutresRestants = quotaNeutre(SELECTION_OFFER_COUNT);
  for (let i = 0; i < SELECTION_OFFER_COUNT; i++) {
    const candidats = eligibles.filter(c => !dejaPris.has(c.id));
    if (candidats.length === 0) break;
    const { propre, neutre } = partitionParAlignement(candidats, buckets);
    // Quota épuisé : on n'ouvre le neutre que si l'alignement propre n'a plus
    // rien — mieux vaut une neutre de plus qu'une carte de moins.
    const source = neutresRestants > 0 ? candidats : (propre.length > 0 ? propre : neutre);
    const [choisie] = melanger(source);
    if (!choisie) continue;
    if (neutre.includes(choisie)) neutresRestants--;
    retenus.push(choisie);
    dejaPris.add(choisie.id);
  }
  return retenus;
}

/** Sous-viviers de découverte d'un joueur : Communes de son alliance de
 *  référence (objets exclus), celles de sa faction et celles des AUTRES factions.
 *  Faction trop maigre : il se complète par les cartes sans faction de l'alliance. */
type ViviersDecouverte = {
  duFaction: Card[];
  autreFaction: Card[];
  /** Variante 2 seulement : Communes des AUTRES alliances, en deux paniers. Deck
   *  neutre : tout est dans `neutre`, `memeAlignement` reste vide. */
  autreAlliance?: { memeAlignement: Card[]; neutre: Card[] };
};

function viviersDecouverte(state: GameState, player: PlayerState): ViviersDecouverte | null {
  const id = player.identite;
  const pool = state.allianceCardPool;
  if (!id || !pool?.length) return null;
  const communes = pool.filter(c => c.rarity === "Commune" && c.alliance === id.alliance && c.card_type !== "item");
  let duFaction = id.faction ? communes.filter(c => c.faction === id.faction) : communes;
  if (duFaction.length < 2) duFaction = communes.filter(c => !id.faction || c.faction === id.faction || !c.faction);
  const autreFaction = id.faction ? communes.filter(c => c.faction && c.faction !== id.faction) : [];
  if (state.regles?.decouverteVariante !== 2) return { duFaction, autreFaction };

  // VARIANTE 2 — autres alliances : même alignement que le deck, ou neutres
  // (deck neutre : autres neutres seulement). Jamais de Mercenaires (alliance
  // « spéciale »), jamais l'alliance du deck. Le pool du match contient déjà
  // ces alliances (cf. selectionAlliances, page de match).
  const alignementDeck = ALLIANCES[id.alliance]?.alignment;
  const memeAlignement: Card[] = [];
  const neutre: Card[] = [];
  for (const c of pool) {
    if (c.rarity !== "Commune" || c.card_type === "item" || !c.alliance || c.alliance === id.alliance) continue;
    const al = ALLIANCES[c.alliance]?.alignment;
    // Universel : proposé à tous, dans le panier neutre.
    if (al === "neutre" || c.alliance === ALLIANCE_UNIVERSELLE) neutre.push(c);
    else if (al && al !== "spéciale" && al === alignementDeck) memeAlignement.push(c);
  }
  return { duFaction, autreFaction, autreAlliance: { memeAlignement, neutre } };
}

/** Le coût C tient-il pour ces viviers ?
 *  Variante 1 : 2 cartes de la faction à C, et 1 d'une autre faction à C+1 — sauf
 *  alliance sans autre faction, où la faction fournit tout.
 *  Variante 2 : 1 de la faction à C et 1 d'une autre faction à C (sans autre faction : 2 du
 *  faction à C), plus 1 d'une autre alliance à C+1 dans l'un des deux paniers —
 *  sauf si aucune autre alliance n'est disponible du tout. */
function coutDecouverteValide(v: ViviersDecouverte, c: number): boolean {
  const duFactionAC = v.duFaction.filter(x => x.mana_cost === c).length;
  if (!v.autreAlliance) {
    if (duFactionAC < 2) return false;
    return v.autreFaction.length === 0 || v.autreFaction.some(x => x.mana_cost === coutAutreFaction(c));
  }
  if (v.autreFaction.length > 0) {
    if (duFactionAC < 1 || !v.autreFaction.some(x => x.mana_cost === c)) return false;
  } else if (duFactionAC < 2) return false;
  const { memeAlignement, neutre } = v.autreAlliance;
  if (memeAlignement.length === 0 && neutre.length === 0) return true;
  const cf = coutAutreAlliance(c);
  return memeAlignement.some(x => x.mana_cost === cf) || neutre.some(x => x.mana_cost === cf);
}

/** Coût C de la découverte qui s'ouvre, et REPLI des factions incomplets.
 *  1. C tiré dans la table du rang (decouverte.ts), le même pour les deux ;
 *  2. s'il ne tient pas, le coût le plus proche qui tient pour les DEUX joueurs
 *     — la symétrie est l'objet même de la règle ;
 *  3. faute de coût commun, le plus proche qui tient pour CE joueur ;
 *  4. faute de tout, `null` : l'offre retombe sur le tirage libre d'avant. */
export function coutDeDecouverte(state: GameState, player: PlayerState): number | null {
  const tire = tirerCoutDecouverte(rangDeDecouverte(state.turnNumber), state.regles?.graineDecouverte ?? 0);
  const mien = viviersDecouverte(state, player);
  if (!mien) return null;
  const autres = state.players.filter(p => p !== player).map(p => viviersDecouverte(state, p))
    .filter((v): v is NonNullable<typeof v> => v != null);
  return coutValideLePlusProche(tire, c => coutDecouverteValide(mien, c) && autres.every(v => coutDecouverteValide(v, c)))
    ?? coutValideLePlusProche(tire, c => coutDecouverteValide(mien, c));
}

/** OFFRE DE DÉCOUVERTE (variante, cf. decouverte.ts) : 2 Communes de la faction de
 *  référence au coût C, 1 Commune d'un AUTRE faction de l'alliance au coût C+1
 *  (cf. coutDeDecouverte). Alliance sans autre faction : 3 cartes de la faction à C.
 *
 *  Aucun coût ne tient (vivier presque vide) : tirage libre d'avant la refonte,
 *  chaque carte uniformément dans son sous-vivier.
 *
 *  Germe semé sur le tour et le joueur, sans consommer la RNG partagée. */
export function offreDecouverte(state: GameState, player: PlayerState): Card[] {
  const v = viviersDecouverte(state, player);
  if (!v) return [];
  const { duFaction, autreFaction } = v;

  // Graine propre à la PARTIE : l'état du RNG semé (synchronisé entre les deux
  // clients, lu sans être consommé). Sans lui, tour + siège + joueur étaient
  // identiques d'une partie à l'autre : mêmes decks ⇒ mêmes offres, à chaque
  // partie (« celle-ci arrive toujours en premier »).
  let hash = (state.turnNumber * 1000 + state.players.indexOf(player) * 100 + 4999 + saltDeSource(player.id)
    + (rngState >>> 1)) & 0x7fffffff;
  const pseudoRng = () => {
    hash = (hash * 16807 + 12345) & 0x7fffffff;
    return (hash & 0xfffffff) / 0x10000000;
  };
  const melanger = (arr: Card[]): Card[] => {
    const out = [...arr];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(pseudoRng() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };

  const c = coutDeDecouverte(state, player);
  if (v.autreAlliance) return offreDecouverteVariante2(v, c, pseudoRng, melanger);
  if (c != null) {
    const autre = melanger(autreFaction.filter(x => x.mana_cost === coutAutreFaction(c))).slice(0, 1);
    const faction = melanger(duFaction.filter(x => x.mana_cost === c)).slice(0, SELECTION_OFFER_COUNT - autre.length);
    return [...faction, ...autre];
  }
  const sansPaniers = { propre: new Set<string>(), neutre: new Set<string>() };
  const faction = offreSelection(duFaction, 0, true, sansPaniers, melanger);
  const autre = offreSelection(autreFaction, 0, true, sansPaniers, melanger).slice(0, 1);
  return [...faction.slice(0, SELECTION_OFFER_COUNT - autre.length), ...autre];
}

/** OFFRE DE DÉCOUVERTE — VARIANTE 2 (cf. decouverte.ts), dans l'ordre
 *  [faction, autre faction de l'alliance, autre alliance] :
 *    • 1 Commune de la faction au coût C ;
 *    • 1 Commune d'un AUTRE faction de l'alliance au coût C (alliance sans autre
 *      faction : une 2e carte de la faction) ;
 *    • 1 Commune d'une AUTRE alliance au coût C+1 : panier « même alignement »
 *      ou « neutre » tiré à pile ou face (l'autre si celui-ci est vide).
 *  Aucun coût ne tient (`c` null) : tirage libre dans chaque sous-vivier.
 *  Même germe semé que la variante 1 : la RNG partagée n'est pas consommée. */
function offreDecouverteVariante2(
  v: ViviersDecouverte,
  c: number | null,
  pseudoRng: () => number,
  melanger: (arr: Card[]) => Card[],
): Card[] {
  const paniers = v.autreAlliance!;
  const auCout = (arr: Card[], cout: number | null) => cout == null ? arr : arr.filter(x => x.mana_cost === cout);
  const tirer = (arr: Card[], cout: number | null, n: number): Card[] => {
    if (n <= 0) return [];
    if (cout != null) return melanger(auCout(arr, cout)).slice(0, n);
    const sansPaniers = { propre: new Set<string>(), neutre: new Set<string>() };
    return offreSelection(arr, 0, true, sansPaniers, melanger).slice(0, n);
  };

  // Case 3 : le panier d'abord, puis la carte. Pile ou face seulement si les
  // deux paniers ont une carte au coût visé — sinon l'autre, sans tirage.
  const coutAutre = c == null ? null : coutAutreAlliance(c);
  const meme = auCout(paniers.memeAlignement, coutAutre);
  const neutre = auCout(paniers.neutre, coutAutre);
  const panier = meme.length > 0 && neutre.length > 0
    ? (pseudoRng() < 0.5 ? paniers.memeAlignement : paniers.neutre)
    : (meme.length > 0 ? paniers.memeAlignement : paniers.neutre);
  const autreAlliance = tirer(panier, coutAutre, 1);

  const alliance = v.autreFaction.length > 0 ? tirer(v.autreFaction, c, 1) : [];
  const faction = tirer(v.duFaction, c, SELECTION_OFFER_COUNT - alliance.length - autreAlliance.length);
  return [...faction, ...alliance, ...autreAlliance];
}

/** Dépose la découverte du joueur actif dans le puits. Faux si l'offre est vide
 *  (l'appelant pioche alors normalement). */
function poserDecouverte(state: GameState, player: PlayerState): boolean {
  const offre = offreDecouverte(state, player);
  if (offre.length === 0) return false;
  pendingTriggerSink.push({
    id: `decouverte#${state.turnNumber}`,
    controllerId: player.id,
    sourceInstanceId: null,
    selectionType: "decouverte",
    selectionOptionIds: offre.map(c => c.id),
  });
  return true;
}

/** Poids d'une carte NON commune dans le tirage de la Sélection Royale. */
export const POIDS_ROYAL_NON_COMMUNE = 3;

/** Sélection Royale : jusqu'à 3 cartes de la ALLIANCE de la source, parmi
 *  celles que le joueur possède — toutes les Communes, plus ses éditions
 *  limitées (même définition que Déchainement et Invocation). Chaque carte non
 *  commune a 3 fois plus de chances de sortir qu'une Commune (arbitrage de
 *  l'auteur, 2026-12-26 ; auparavant : limitées possédées seules, à partir de
 *  30, sinon une Sélection ordinaire).
 *
 *  Alliance : celle du filtre de pool s'il en impose une, sinon celle de la
 *  source. Source sans alliance (rien à quoi rattacher l'offre) : Sélection
 *  ordinaire. Coût : exactement X, ou tiré entre A et X avec « ? », comme les
 *  autres Sélections. */
export function getRenfortRoyalCards(
  state: GameState,
  maxManaCost: number,
  source?: { alliance?: string | null; card_alignment?: string | null } | null,
  filter?: ComposedPoolFilter,
  // Identifiant de la source : distingue deux exemplaires de la MÊME carte
  // résolus au même instant (cf. saltDeSource).
  seedSalt?: string,
  // « ? » : un coût tiré par carte, entre A et X (cf. offreSelection).
  randomX = false,
  minX = 1,
): Card[] {
  const pool = state.allianceCardPool;
  if (!pool || pool.length === 0) return [];
  const alliance = filter?.alliance ?? source?.alliance ?? null;
  if (!alliance) return getSelectionCards(state, maxManaCost, source, filter, randomX, seedSalt, minX);
  const player = state.players[state.currentPlayerIndex];
  const possedees = new Set(player.ownedLimitedCardIds ?? []);
  const commune = (c: Card) => (c.rarity ?? "Commune") === "Commune";
  const libre = coutLibre(maxManaCost);
  const plafond = Math.max(1, maxManaCost);
  const plancher = plancherAleatoire(minX, plafond);
  const candidats = pool
    .filter(c => c.alliance === alliance
      && (commune(c) || (c.card_year != null && c.set_id == null && possedees.has(c.id)))
      && (libre || (randomX ? c.mana_cost >= plancher && c.mana_cost <= plafond : c.mana_cost === maxManaCost))
      && matchesPoolFilter(c, filter))
    // Ordre stable : le tirage pondéré ne doit pas dépendre de l'ordre du vivier.
    .sort((a, b) => a.id - b.id);
  if (candidats.length === 0) return [];
  // Tirage semé sur l'état visible, comme getSelectionCards : les deux clients
  // voient la même offre sans consommer la RNG partagée.
  const entropy = player.hand.length * 7 + player.board.length * 13 + player.deck.length * 3 + player.graveyard.length * 17 + player.mana * 11;
  let hash = state.turnNumber * 1000 + state.currentPlayerIndex * 100 + entropy + 999 + saltDeSource(seedSalt) + graineDePartie(state);
  const pseudoRng = () => {
    hash = (hash * 16807 + 12345) & 0x7fffffff;
    return (hash & 0xfffffff) / 0x10000000;
  };
  const poids = (c: Card) => (commune(c) ? 1 : POIDS_ROYAL_NON_COMMUNE);
  const offre: Card[] = [];
  let restants = candidats;
  while (offre.length < SELECTION_OFFER_COUNT && restants.length > 0) {
    let tire = pseudoRng() * restants.reduce((t, c) => t + poids(c), 0);
    const choisie = restants.find(c => (tire -= poids(c)) < 0) ?? restants[restants.length - 1];
    offre.push(choisie);
    restants = restants.filter(c => c !== choisie);
  }
  return offre;
}

/** Sélection : propose jusqu'à 3 cartes communes partageant l'alignement de
 *  la carte source (bon/neutre/maléfique) — pool élargi à toutes les
 *  alliances du même alignement pour augmenter la variété. Si `source` n'est
 *  pas fourni ou son alignement est indéterminable, on retombe sur les
 *  alliances présentes dans le deck du joueur (comportement historique).
 *  X agit comme un plafond sur le coût en mana (mana_cost ≤ X) ; si X ≤ 0,
 *  aucun filtre mana. Le tirage est déterministe (seed basé sur l'état
 *  visible) pour que les deux clients voient la même proposition.
 */
export function getSelectionCards(
  state: GameState,
  maxManaCost: number,
  source?: { alliance?: string | null; card_alignment?: string | null } | null,
  filter?: ComposedPoolFilter,
  // « ? » : chaque carte tire son propre coût entre 1 et X (cf. offreSelection).
  // Absent ⇒ coût EXACTEMENT X — la règle commune depuis qu'Épargne et les
  // Sélections partagent le même régime.
  randomX = false,
  // Identifiant de la source : distingue deux exemplaires de la MÊME carte
  // résolus au même instant (cf. saltDeSource).
  seedSalt?: string,
  // Plancher A du « ? » (coûts tirés entre A et X).
  minX = 1,
): Card[] {
  const pool = state.allianceCardPool;
  if (!pool || pool.length === 0) return [];

  const player = state.players[state.currentPlayerIndex];
  const buckets = selectionAllianceBuckets(source ?? null, player);
  const allowedAlliances = new Set([...buckets.propre, ...buckets.neutre]);
  const filtered = pool.filter(c =>
    c.alliance
    && allowedAlliances.has(c.alliance)
    && c.rarity === "Commune"
    && matchesPoolFilter(c, filter),
  );
  if (filtered.length === 0) return [];

  // Deterministic seed based on game state — varies each time within a turn
  const entropy = player.hand.length * 7 + player.board.length * 13 + player.deck.length * 3 + player.graveyard.length * 17 + player.mana * 11;
  const seed = state.turnNumber * 1000 + state.currentPlayerIndex * 100 + entropy + saltDeSource(seedSalt) + graineDePartie(state);
  let hash = seed;
  const pseudoRng = () => {
    hash = (hash * 16807 + 12345) & 0x7fffffff;
    return (hash & 0xfffffff) / 0x10000000;
  };
  // Mélange déterministe semé sur l'état : les deux clients voient la MÊME
  // offre sans consommer la RNG partagée. L'offre est PONDÉRÉE — au plus une
  // carte neutre sur trois, le reste de l'alignement propre.
  const melanger = (arr: Card[]): Card[] => {
    const out = [...arr];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(pseudoRng() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };
  return offreSelection(filtered, maxManaCost, randomX, buckets, melanger, minX);
}

/** FAVEUR X : UNE carte commune, tirée au hasard, de l'alignement de la source
 *  (ou neutre). Même vivier exactement que Sélection X — `selectionAllianceBuckets`
 *  puis rareté Commune et `matchesPoolFilter` — et le même régime de coût :
 *  X EXACT par défaut, « 1 à X » quand `randomX` est levé.
 *
 *  Ce qui diffère de `getSelectionCards`, et pourquoi c'est une fonction à part
 *  plutôt qu'un `.slice(0, 1)` de celle-ci :
 *
 *  1. Le QUOTA D'ALIGNEMENT 2:1 n'a aucun sens sur une carte unique — il dit
 *     « au plus une neutre sur trois ». Sur un tirage isolé, l'appliquer
 *     reviendrait à interdire purement et simplement le neutre. Faveur tire
 *     donc UNIFORMÉMENT sur l'union des deux paniers : une commune neutre est
 *     exactement aussi probable qu'une commune de l'alignement propre, à
 *     effectif de vivier égal.
 *  2. En régime « 1 à X », `offreSelection` tire un coût PAR CARTE ; ici il n'y
 *     a qu'une carte, donc un seul tirage de coût, et il doit porter sur les
 *     coûts RÉELLEMENT peuplés (tirer un coût vide rendrait `null` en silence,
 *     et la Faveur fizzlerait sans que rien ne l'explique).
 *
 *  Le germe reste semé sur l'état visible (+2999, distinct des autres tirages)
 *  pour que les deux clients désignent la MÊME carte sans consommer la RNG
 *  partagée. Rend `null` quand aucune carte ne répond. */
export function getFaveurCard(
  state: GameState,
  x: number,
  source?: { alliance?: string | null; card_alignment?: string | null } | null,
  filter?: ComposedPoolFilter,
  // « ? » : le coût est tiré entre 1 et X au lieu de valoir exactement X.
  randomX = false,
  // Identifiant de la source : distingue deux exemplaires de la MÊME carte
  // résolus au même instant (cf. saltDeSource).
  seedSalt?: string,
  // Plancher A du « ? » (coût tiré entre A et X).
  minX = 1,
): Card | null {
  const pool = state.allianceCardPool;
  if (!pool || pool.length === 0) return null;

  const player = state.players[state.currentPlayerIndex];
  const buckets = selectionAllianceBuckets(source ?? null, player);
  const allowedAlliances = new Set([...buckets.propre, ...buckets.neutre]);
  const vivier = pool.filter(c =>
    c.alliance
    && allowedAlliances.has(c.alliance)
    && c.rarity === "Commune"
    && matchesPoolFilter(c, filter),
  );
  if (vivier.length === 0) return null;

  const entropy = player.hand.length * 7 + player.board.length * 13 + player.deck.length * 3 + player.graveyard.length * 17 + player.mana * 11;
  const seed = state.turnNumber * 1000 + state.currentPlayerIndex * 100 + entropy + 2999 + saltDeSource(seedSalt) + graineDePartie(state);
  let hash = seed;
  const pseudoRng = () => {
    hash = (hash * 16807 + 12345) & 0x7fffffff;
    return (hash & 0xfffffff) / 0x10000000;
  };

  // Régime de coût. X ≤ 0 : aucun filtre (une carte sans amplitude saisie tire
  // dans tout le vivier) — même repli historique que les Sélections.
  let candidats: Card[];
  // Une carte tirée UNIFORMÉMENT parmi les éligibles (chaque carte a la même
  // chance, cf. offreSelection).
  if (x <= 0) {
    candidats = vivier;
  } else if (!randomX) {
    candidats = vivier.filter(c => c.mana_cost === x);
  } else {
    const plancher = plancherAleatoire(minX, x);
    candidats = vivier.filter(c => c.mana_cost >= plancher && c.mana_cost <= Math.max(1, x));
  }
  if (candidats.length === 0) return null;
  return candidats[Math.floor(pseudoRng() * candidats.length)];
}

/** Alignement PROPRE d'une carte : son `card_alignment` s'il en déclare un,
 *  sinon celui de son alliance. Un objet peut être « neutre » tout en appartenant
 *  à une alliance tranchée — c'est le cas des objets de l'alliance Elfes. */
function alignementDeLaCarte(c: { alliance?: string | null; card_alignment?: string | null }): string | null {
  // Universel : sans alignement, donc compatible avec tous — lu comme neutre
  // par les viviers d'objets (Trésor, Forge, Invocation d'objet).
  if (c.alliance === ALLIANCE_UNIVERSELLE) return "neutre";
  if (c.card_alignment && c.card_alignment !== "spéciale") return c.card_alignment;
  return getEffectiveAlignment(c);
}

/** TRÉSOR X : 3 OBJETS communs de l'alignement de la source + objets neutres.
 *
 *  Vivier distinct de la Sélection parce que l'alignement s'y lit sur l'OBJET
 *  lui-même et non sur son alliance (cf. alignementDeLaCarte) : trier par alliance
 *  rangeait les objets neutres de l'alliance Elfes dans le camp « bon », et une
 *  carte maléfique n'en trouvait jamais aucun.
 *
 *  Toutes les alliances sont éligibles — seul l'alignement compte. Le reste suit
 *  la Sélection : rareté Commune, filtre de pool composé (le type « objet » est
 *  imposé PAR-DESSUS, il ne s'élargit pas), coût exact / « ? » / plancher A,
 *  au plus un neutre sur trois quand l'alignement propre a de quoi remplir.
 *  Source sans alignement (héros neutre sans alliance…) : tous les objets. */
export function getTresorCards(
  state: GameState,
  maxManaCost: number,
  source?: { alliance?: string | null; card_alignment?: string | null } | null,
  filter?: ComposedPoolFilter,
  randomX = false,
  seedSalt?: string,
  minX = 1,
): Card[] {
  const pool = state.allianceCardPool;
  if (!pool || pool.length === 0) return [];
  const player = state.players[state.currentPlayerIndex];
  const aligne = source ? alignementDeLaCarte(source) : null;
  const tranche = aligne === "bon" || aligne === "maléfique";
  const filtre = { ...(filter ?? {}), cardType: "item" as const };
  const vivier = pool.filter(c => {
    if (c.rarity !== "Commune" || !matchesPoolFilter(c, filtre)) return false;
    if (!tranche) return true;
    const a = alignementDeLaCarte(c);
    return a === aligne || a === "neutre";
  });
  if (vivier.length === 0) return [];

  const entropy = player.hand.length * 7 + player.board.length * 13 + player.deck.length * 3 + player.graveyard.length * 17 + player.mana * 11;
  const seed = state.turnNumber * 1000 + state.currentPlayerIndex * 100 + entropy + 3999 + saltDeSource(seedSalt) + graineDePartie(state);
  let hash = seed;
  const pseudoRng = () => {
    hash = (hash * 16807 + 12345) & 0x7fffffff;
    return (hash & 0xfffffff) / 0x10000000;
  };
  const melanger = (arr: Card[]): Card[] => {
    const out = [...arr];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(pseudoRng() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };
  // Paniers carte par carte : « neutre » = objet d'alignement neutre, et
  // seulement quand la source est tranchée (pour une source neutre, tout est
  // son propre alignement).
  const paniers: PaniersAlignement = {
    propre: new Set(), neutre: new Set(),
    estNeutre: (c) => tranche && alignementDeLaCarte(c) === "neutre",
  };
  return offreSelection(vivier, maxManaCost, randomX, paniers, melanger, minX);
}

/** Sélection magique : propose jusqu'à 3 sorts communs partageant
 *  l'alignement de la carte source (bon/neutre/maléfique). Le pool est lu
 *  dans state.allSpellsPool (chargé une fois au démarrage du match). Si la
 *  source ou son alignement est indéterminable, on retombe sur les
 *  alliances du deck + Mercenaires. X agit comme un plafond sur le coût en
 *  mana (mana_cost ≤ X) ; si X ≤ 0, aucun filtre mana. Le shuffle est
 *  déterministe (entropy +1999 pour différencier des autres tirages). */
export function getMagicalSelectionCards(
  state: GameState,
  maxManaCost: number,
  source?: { alliance?: string | null; card_alignment?: string | null } | null,
  filter?: ComposedPoolFilter,
  // Identifiant de la source : distingue deux exemplaires de la MÊME carte
  // résolus au même instant (cf. saltDeSource).
  seedSalt?: string,
  // « ? » : un coût tiré par carte, entre A et X (cf. offreSelection).
  randomX = false,
  minX = 1,
): Card[] {
  const pool = state.allSpellsPool;
  if (!pool || pool.length === 0) return [];

  const player = state.players[state.currentPlayerIndex];
  const buckets = selectionAllianceBuckets(source ?? null, player);
  const allowedAlliances = new Set([...buckets.propre, ...buckets.neutre]);
  const filtered = pool.filter(c =>
    c.card_type === "spell"
    && c.alliance
    && allowedAlliances.has(c.alliance)
    && c.rarity === "Commune"
    && matchesPoolFilter(c, filter),
  );
  if (filtered.length === 0) return [];

  const entropy = player.hand.length * 7 + player.board.length * 13 + player.deck.length * 3 + player.graveyard.length * 17 + player.mana * 11;
  const seed = state.turnNumber * 1000 + state.currentPlayerIndex * 100 + entropy + 1999 + saltDeSource(seedSalt) + graineDePartie(state);
  let hash = seed;
  const pseudoRng = () => {
    hash = (hash * 16807 + 12345) & 0x7fffffff;
    return (hash & 0xfffffff) / 0x10000000;
  };
  // Mélange déterministe semé sur l'état : les deux clients voient la MÊME
  // offre sans consommer la RNG partagée. L'offre est PONDÉRÉE — au plus une
  // carte neutre sur trois, le reste de l'alignement propre.
  const melanger = (arr: Card[]): Card[] => {
    const out = [...arr];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(pseudoRng() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };
  return offreSelection(filtered, maxManaCost, randomX, buckets, melanger, minX);
}

/** Amplitude d'une Sélection curée à l'ENTRÉE EN JEU, lue dans le modèle
 *  unifié (donc `keyword_instances` d'abord, repli sur la notation
 *  [Sélection X] de effect_text). Point de lecture unique pour le client, qui
 *  lisait effect_text à la main — et n'aurait jamais vu le drapeau `randomX`,
 *  qui ne vit que sur l'instance. */
export function selectionAmplitudeOnPlay(
  card: Card,
  id: import("./types").SelectionFamilyId | "faveur",
): { x: number; randomX: boolean; minX: number } {
  const cap = getCapabilities(card).find(c => c.abilityId === id && c.trigger === "on_play" && c.effectKind !== "emblem");
  return { x: cap?.params?.x ?? 0, randomX: cap?.params?.randomX === true, minX: cap?.params?.minX ?? 1 };
}

/** Aiguille vers le bon builder de cartes selon la famille de Sélection.
 *  Exporté : le client ouvre ses modales sur le MÊME vivier que le moteur. */
export function selectionCardsForKeyword(
  id: import("./types").SelectionFamilyId,
  state: GameState,
  maxManaCost: number,
  source?: { alliance?: string | null; card_alignment?: string | null } | null,
  filter?: ComposedPoolFilter,
  seedSalt?: string,
  // « ? » : un coût tiré PAR CARTE, entre 1 et X. Le drapeau descend jusqu'aux
  // viviers au lieu d'être converti en plafond par l'appelant — c'est là, et
  // là seulement, qu'on sait quels coûts existent réellement.
  randomX = false,
  minX = 1,
): Card[] {
  if (id === "selection_magique") return getMagicalSelectionCards(state, maxManaCost, source, filter, seedSalt, randomX, minX);
  if (id === "renfort_royal") return getRenfortRoyalCards(state, maxManaCost, source, filter, seedSalt, randomX, minX);
  // TRÉSOR : le vivier de Sélection (communes, alignement, quota de neutres,
  // coût exact / « ? » / plancher A), restreint aux OBJETS. Le type est imposé
  // PAR-DESSUS un éventuel filtre composé, qui ne peut donc pas l'élargir.
  if (id === "tresor") return getTresorCards(state, maxManaCost, source, filter, randomX, seedSalt, minX);
  return getSelectionCards(state, maxManaCost, source, filter, randomX, seedSalt, minX);
}

/** Ce créneau de cible est-il celui d'une Incinération ?
 *
 *  `kw_${i}` indexe `spell_keywords` — l'alignement est garanti par
 *  `getSpellTargetSlots`, qui numérote dans le même ordre. On lit l'id du mot-clé
 *  plutôt que le libellé du créneau : le libellé est localisé et change. */
export function isIncinerationSlot(card: Card, slot: SpellTargetSlot): boolean {
  const m = /^kw_(\d+)$/.exec(slot.slot);
  if (!m) return false;
  card = immediateSpellView(card); // `kw_${i}` indexe la vue immédiate
  return card.spell_keywords?.[Number(m[1])]?.id === "incineration";
}

/** Cette CRÉATURE désigne-t-elle un camp d'Incinération à son entrée en jeu ?
 *
 *  Pendant de `isIncinerationSlot` pour la forme créature (« Porte-flamme du
 *  Matin »). Exporté pour l'UI seule : c'est ce qui lui permet de rendre les
 *  cartes du cimetière cliquables pendant le ciblage, `cardHasKwOnPlay` restant
 *  interne au moteur. */
export function creatureTargetsIncinerationCamp(card: Card): boolean {
  return card.card_type === "creature" && cardHasKwOnPlay(card, "incineration");
}

/** Restreint les cibles d'un créneau `${uid}#${i}` (effet COMPOSÉ porté par un
 *  sort) au pool réellement accepté par la résolution.
 *
 *  `composedSlotType` ne sait traduire un `TargetSpec` qu'en type de créneau
 *  grossier (« créature ennemie »…) : les filtres du bloc CIBLES — appartenance
 *  et plafond de coût — s'y perdaient. Le picker proposait donc des cibles que
 *  `selectComposedTargets` refusait ensuite (il valide les ids désignés contre
 *  son propre pool), et l'effet fizzlait EN SILENCE au clic. C'est ce désaccord
 *  picker/moteur que cette fonction ferme, comme `getComposedGraveyardTargets`
 *  le fait déjà pour le plafond de coût d'une Exhumation.
 *
 *  Sans filtre déclaré, on rend la liste telle quelle : aucun créneau non
 *  restreint ne change de comportement. */
function restreindreCreneauCompose(
  state: GameState,
  card: Card,
  slot: SpellTargetSlot,
  base: string[],
): string[] {
  const m = /^(.+)#\d+$/.exec(slot.slot);
  if (!m) return base;
  const t = getCapabilities(card).find((c) => c.uid === m[1] && c.composed)?.composed?.target;
  if (!t) return base;
  const memb = t.membership;
  const restreint = t.maxCost != null || visesObjets(t.entity) || !!t.keywordId
    || !!(memb && (memb.alliance?.length || memb.race?.length || memb.faction?.length));
  if (!restreint) return base;
  const player = state.players[state.currentPlayerIndex];
  const opponent = state.players[state.currentPlayerIndex === 0 ? 1 : 0];
  const admis = new Set(composedChoiceTargetIds(t, player, opponent, true));
  return base.filter((id) => admis.has(id));
}

/** Cibles valides d'un CRÉNEAU de sort.
 *
 *  Identique à `getSpellTargets` pour le type du créneau, PLUS les cartes des
 *  deux cimetières quand le créneau est celui d'une Incinération : sa cible
 *  désigne un camp, et cliquer une carte du cimetière convoité est le geste
 *  naturel (cf. `incinerationVictim`, qui en déduit le camp). Les héros et les
 *  unités restent proposés — les deux gestes mènent au même résultat. */
export function getSpellSlotTargets(state: GameState, card: Card, slot: SpellTargetSlot): string[] {
  // RAPPEL composé : son créneau est typé « cimetière → plateau », qui ne
  // propose que des créatures — les actions du cimetière n'étaient jamais
  // désignables, même en « actions seulement ». Le pool du TargetSpec fait foi,
  // comme pour la forme créature.
  const uid = /^(.+)#\d+$/.exec(slot.slot)?.[1];
  const contenu = uid ? getCapabilities(card).find((c) => c.uid === uid)?.composed?.content : undefined;
  if (contenu === "rappel" || contenu === "exhumation" || contenu === "invocation") {
    return getComposedGraveyardTargets(state, card, uid!);
  }
  let base = restreindreCreneauCompose(state, card, slot, getSpellTargets(state, card, slot.type));
  // PLAFOND DE COÛT (Malédiction X, Domination X, Corruption X, Exécution X,
  // Retour différé X) : seules les créatures — et les objets — de coût ≤ X sont
  // désignables.
  const iKw = /^kw_(\d+)$/.exec(slot.slot)?.[1];
  const kwDuCreneau = iKw != null ? immediateSpellView(card).spell_keywords?.[+iKw] : undefined;
  if (kwDuCreneau && CAPACITES_A_COUT_MAX_CIBLE.has(kwDuCreneau.id)) {
    base = base.filter((id) => idSousPlafond(id, kwDuCreneau.amount, state.players[0], state.players[1]));
  }
  if (!isIncinerationSlot(card, slot)) return base;
  const player = state.players[state.currentPlayerIndex];
  const opponent = state.players[state.currentPlayerIndex === 0 ? 1 : 0];
  return [
    ...base,
    ...player.graveyard.map(c => c.instanceId),
    ...opponent.graveyard.map(c => c.instanceId),
  ];
}

export function getSpellTargets(state: GameState, card: Card, slotType?: SpellTargetType): string[] {
  const player = state.players[state.currentPlayerIndex];
  const opponent = state.players[state.currentPlayerIndex === 0 ? 1 : 0];

  const filterEnemyTargetable = (creatures: CardInstance[]) =>
    creatures.filter(c =>
      !hasKw(c, "invisible")
      && !hasKw(c, "transcendance")
      && !(hasKw(c, "ombre") && !c.ombreRevealed)
    );

  // Determine target type: explicit param > first slot from new system > legacy
  const targetType = slotType
    ?? getSpellTargetSlots(card)[0]?.type
    ?? card.spell_effect?.target;

  if (!targetType) return [];

  switch (targetType) {
    case "any":
      return [
        ...player.board.map(c => c.instanceId),
        ...filterEnemyTargetable(opponent.board).map(c => c.instanceId),
        "enemy_hero", "friendly_hero",
      ];
    case "enemy_any":
      return [
        ...filterEnemyTargetable(opponent.board).map(c => c.instanceId),
        "enemy_hero",
      ];
    case "friendly_any":
      return [
        ...player.board.map(c => c.instanceId),
        "friendly_hero",
      ];
    case "any_creature":
      return [
        ...player.board.map(c => c.instanceId),
        ...filterEnemyTargetable(opponent.board).map(c => c.instanceId),
      ];
    case "any_creature_or_item":
      // Les objets n'ont ni Ombre ni Invisible : ils sont toujours visables.
      return [
        ...player.board.map(c => c.instanceId),
        ...filterEnemyTargetable(opponent.board).map(c => c.instanceId),
        ...objetsDe(player).map(o => o.instanceId),
        ...objetsDe(opponent).map(o => o.instanceId),
      ];
    case "friendly_creature":
      return player.board.map(c => c.instanceId);
    case "enemy_creature":
      return filterEnemyTargetable(opponent.board).map(c => c.instanceId);
    case "friendly_graveyard":
      // Rappel (seul utilisateur de ce type) : toute carte du cimetière, sort
      // compris — comme la forme créature, qui n'a jamais filtré.
      return player.graveyard.map(c => c.instanceId);
    case "friendly_graveyard_to_board":
      return player.graveyard
        .filter(c => c.card.card_type === "creature")
        .map(c => c.instanceId);
    default:
      return [];
  }
}

export function getSpellGraveyardTargets(state: GameState, card: Card, slotIndex: number): string[] {
  card = immediateSpellView(card); // `kw_${i}` indexe la vue immédiate
  if (card.card_type !== "spell" || !card.spell_keywords) return [];
  const player = state.players[state.currentPlayerIndex];
  const kw = card.spell_keywords[slotIndex];
  if (!kw) return [];

  if (kw.id === "rappel") {
    // Sorts compris. Plafond = X + amplificateurs ; X absent ⇒ aucun plafond
    // (un bonus de Chant ne doit pas en inventer un).
    const cap = kw.amount == null ? 0 : kw.amount + chantBonusForSpell(state, card) + tempoBonusForCard(state, card);
    return player.graveyard.filter(c => respecteCoutMax(c.card, cap)).map(c => c.instanceId);
  }
  if (kw.id === "exhumation") {
    // Plafond de coût = X du mot-clé + bonus de Chant. Le moteur applique déjà
    // le bonus (via spellResolutionInstances) : sans le même calcul ici, le
    // picker proposait strictement moins que ce que la résolution acceptait.
    const maxCost = kw.amount == null ? 0 : kw.amount + chantBonusForSpell(state, card) + tempoBonusForCard(state, card);
    return player.graveyard
      .filter(c => c.card.card_type === "creature" && respecteCoutMax(c.card, maxCost))
      .map(c => c.instanceId);
  }
  return [];
}

/** Cibles cimetière (instanceIds) d'un effet composé « exhumation » au choix :
 *  créatures du cimetière du joueur courant de coût ≤ magnitude.x. Provider
 *  filtré-par-coût partagé par tous les sites d'ouverture du picker — les pools
 *  composés génériques (composedTargetPool / getSpellTargets) n'appliquent AUCUN
 *  filtre de coût, d'où ce helper dédié. */
export function getComposedGraveyardTargets(
  state: GameState,
  card: Card,
  capUid: string,
  // Carte en cours de lancement : encore en main pendant le choix, elle ne peut
  // pas se désigner elle-même.
  sourceInstanceId?: string | null,
): string[] {
  const player = state.players[state.currentPlayerIndex];
  const cap = getCapabilities(card).find(c => c.uid === capUid && c.composed);
  // La FRAME SUSPENDUE fait autorité quand elle existe : c'est là qu'une
  // amplitude aléatoire a été figée en un nombre concret (cf.
  // figerAmplitudeAleatoire). Relire la carte rendrait le PLAFOND et ouvrirait
  // un pool plus large que ce que la résolution acceptera — exactement le
  // désaccord picker/moteur que cette fonction existe pour éviter.
  const frame = state.effectStack?.find(f => f.awaitingChoice && f.capUid === capUid && f.composed);
  const composed = frame?.composed ?? cap?.composed;
  // RAPPEL composé : pas de plafond X — le pool est celui du TargetSpec
  // (nature de carte, coût, appartenance), exactement ce que la résolution lit.
  if (composed?.content === "rappel") {
    const opponent = state.players[state.currentPlayerIndex === 0 ? 1 : 0];
    const spec = composed.target ?? { entity: "unit" as const, count: 1 as const, side: "ally" as const, location: "graveyard" as const, designation: "choice" as const };
    return composedTargetPool({ ...spec, side: "ally", location: "graveyard" }, player, opponent).map(c => c.instanceId);
  }
  // INVOCATION depuis la main / le deck : le vivier de la résolution, tel quel
  // (zones, appartenance, mot-clé, coût max). La carte en cours de lancement,
  // encore en main, ne se désigne pas elle-même.
  const zone = composed ? invocationDeZone(composed) : undefined;
  if (composed && zone) {
    const opponent = state.players[state.currentPlayerIndex === 0 ? 1 : 0];
    return composedTargetPool(cibleComposee(composed)!, player, opponent)
      .filter(c => c.instanceId !== sourceInstanceId)
      .map(c => c.instanceId);
  }
  // Tout AUTRE contenu visant le cimetière (Conférer une capacité, buff…) :
  // X est une amplitude, pas un plafond de coût. Appliquer le plafond
  // d'Exhumation vidait la liste — « Grâce du Phénix Blanc » (Conférer Seconde
  // vie 1 à une unité du cimetière) n'offrait aucune cible. Pool du TargetSpec
  // (appartenance, coût, nature), unités seulement.
  if (composed && composed.content !== "exhumation") {
    const opponent = state.players[state.currentPlayerIndex === 0 ? 1 : 0];
    const spec = composed.target ?? { entity: "unit" as const, count: 1 as const, side: "ally" as const, location: "graveyard" as const, designation: "choice" as const };
    const location = spec.location === "hand" ? "hand" as const : "graveyard" as const;
    return composedTargetPool({ ...spec, side: "ally", location }, player, opponent)
      .filter(c => c.card.card_type === "creature" && c.instanceId !== sourceInstanceId)
      .map(c => c.instanceId);
  }
  // EXHUMATION : même plafond que la résolution, bonus de Chant compris (cf.
  // chantBonusForSpell / tempoBonusForCard) — sinon le picker et le moteur ne
  // s'accordent pas.
  const x = (composed?.magnitude?.x ?? 0)
    + (card.card_type === "spell" ? chantBonusForSpell(state, card) + tempoBonusForCard(state, card) : 0);
  if (composed?.content === "exhumation") {
    const opponent = state.players[state.currentPlayerIndex === 0 ? 1 : 0];
    return vivierExhumation(composed, player, opponent, x).map(c => c.instanceId);
  }
  return player.graveyard
    .filter(c => c.card.card_type === "creature" && respecteCoutMax(c.card, x))
    .map(c => c.instanceId);
}

// ============================================================
// HELPERS
// ============================================================

function findCreatureOnBoard(player: PlayerState, instanceId: string): CardInstance | undefined {
  return player.board.find(c => c.instanceId === instanceId);
}

function checkWinCondition(state: GameState) {
  const p1Dead = state.players[0].hero.hp <= 0;
  const p2Dead = state.players[1].hero.hp <= 0;
  if (p1Dead && p2Dead) {
    state.winner = state.players[state.currentPlayerIndex === 0 ? 1 : 0].id;
    state.phase = "finished";
  } else if (p1Dead) {
    state.winner = state.players[1].id;
    state.phase = "finished";
  } else if (p2Dead) {
    state.winner = state.players[0].id;
    state.phase = "finished";
  }
}

function deepClone<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj));
}
