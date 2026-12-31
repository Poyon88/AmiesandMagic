import type { SafeT } from "@/i18n/config";

// ─── RARITIES ────────────────────────────────────────────────────────────────

export const RARITIES = [
  { id: "Commune",     label: "Commune",     code: "C", multiplier: 1.00, color: "#aaaaaa", glow: "#888888", tier: 0 },
  { id: "Peu Commune", label: "Peu Commune", code: "U", multiplier: 1.05, color: "#4caf50", glow: "#43a047", tier: 1 },
  { id: "Rare",        label: "Rare",        code: "R", multiplier: 1.10, color: "#4fc3f7", glow: "#0288d1", tier: 2 },
  { id: "Épique",      label: "Épique",      code: "É", multiplier: 1.15, color: "#ce93d8", glow: "#8e24aa", tier: 3 },
  { id: "Légendaire",  label: "Unique",      code: "L", multiplier: 1.20, color: "#ffd54f", glow: "#ffb300", tier: 4 },
];

export const RARITY_MAP = Object.fromEntries(RARITIES.map(r => [r.id, r]));

// Nombre d'exemplaires par rareté pour les séries limitées (cartes forgées avec date)
export const LIMITED_PRINT_COUNTS: Record<string, number> = {
  "Légendaire": 1,
  "Épique": 10,
  "Rare": 100,
  "Peu Commune": 1000,
};

// ─── KEYWORDS ────────────────────────────────────────────────────────────────
// Single source of truth lives in `src/lib/game/abilities.ts` (unified
// registry shared with spell keywords). The map below is re-exported under
// the legacy KEYWORDS name so engine code (`hasKw`, balance calc) keeps
// working unchanged.

export type { KeywordZone } from "@/lib/game/abilities";
export { KEYWORDS, KEYWORD_DESC_BY_ID, CREATURE_LABEL_TO_ENGINE_ID } from "@/lib/game/abilities";

// FR-label → set of trigger modes that keyword can opt into beyond the
// default on-play. The engine (resolveCuratedKeywordEffect) mirrors this:
// when an admin assigns a mode, the effect is routed to the matching
// pipeline (on-death rattle or tap-activated). Keywords missing from this
// map can only be on-play. Shared by the Forge and the card Editor so both
// surfaces gate the picker identically.
// Les modes "return" (retour en main), "end_of_turn" (fin du tour) et
// "attack" (à l'attaque d'une créature) sont ouverts à TOUS les mots-clés
// curés « à effet », en plus de leurs modes existants. Le moteur
// (engine.ts, boucle du flux d'attaque) exécute n'importe quel mot-clé curé
// en mode "attack" de façon générique ; l'appartenance à ce map est le seul
// verrou côté picker.
type CuratedMode = "death" | "tap" | "return" | "end_of_turn" | "start_of_turn" | "attack" | "draw" | "low_hp" | "wound" | "delay";
// Chantier « tous déclencheurs » : tous les effets d'invocation sont
// authorables sur les 5 modes supplémentaires. Règles transverses :
//   - Pouvoirs CIBLÉS déclenchés pendant le tour adverse → cible AU HASARD
//     (rng semée). Sur le tour du contrôleur → picker différé (pendingTriggers).
//   - Mode "attack" (flux synchrone, sans pause) → toujours cible/choix au
//     hasard, même sur son propre tour.
//   - Les effets exigeant la source EN JEU (auto-transformation, gain de
//     stats, marqueur porté…) n'offrent ni mort ni retour en main.
// "draw" rejoint ALL_MODES et PAS ONBOARD_MODES : à la pioche la source est en
// MAIN, pas en jeu — même restriction que "return" et "death".
// "low_hp" (« Sous 15 PV ») rejoint LES DEUX : la source est en jeu au moment
// du déclenchement (le sweep ne balaye que le plateau).
// "wound" (Blessure) rejoint LES DEUX, comme "low_hp" : la porteuse est en jeu
// et EN VIE au moment du déclenchement — c'est la définition même du pouvoir.
// "start_of_turn" (début du tour) rejoint LES DEUX, en miroir exact de
// "end_of_turn" : la porteuse est en jeu, réveillée et vivante au moment où la
// file de début de tour la lit.
// "delay" (Retard X) rejoint LES DEUX, comme "start_of_turn" : il part dans la
// même file de début de tour, et seulement si la porteuse est encore en jeu.
const ALL_MODES = new Set<CuratedMode>(["death", "tap", "return", "end_of_turn", "start_of_turn", "attack", "draw", "low_hp", "wound", "delay"]);
const ONBOARD_MODES = new Set<CuratedMode>(["tap", "end_of_turn", "start_of_turn", "attack", "low_hp", "wound", "delay"]);
export const CURATED_KEYWORD_MODES: Record<string, ReadonlySet<CuratedMode>> = {
  "Convocation X": ALL_MODES,
  "Convocations multiples": ALL_MODES,
  "Appel de la faction X": ALL_MODES,
  "Inspiration X": ALL_MODES,
  "Afflux X": ALL_MODES,
  // Espionnage : effet sur la main ADVERSE, la source n'a pas besoin d'être en
  // jeu → tous les déclencheurs.
  "Espionnage": ALL_MODES,
  "Pillage X": ALL_MODES,
  // Vampirisme à l'attaque : draine une créature ennemie au hasard (héros à
  // défaut) — le flux d'attaque ne peut pas ouvrir de picker.
  "Vampirisme X": ALL_MODES,
  "Tempête X": ALL_MODES,
  "Canon X": ALL_MODES,
  "Infestation X": ALL_MODES,
  "Enterrement X": ALL_MODES,
  "Cataclysme X": ALL_MODES,
  "Déferlement X": ALL_MODES,
  "Renforcement +X/+Y": ALL_MODES,
  // Discipline et Esprit de corps sont des Renforcements conditionnés : le
  // moteur les résout sur les 7 modes (CURATED_MULTIMODE_IDS), et c'est cette
  // entrée — et elle seule — qui ouvre le picker de déclencheurs. Discipline
  // avait été livrée sans, donc authorable à l'invocation UNIQUEMENT alors que
  // le moteur savait déjà tout faire.
  "Discipline +X/+Y": ALL_MODES,
  "Usurpation +X/+Y": ALL_MODES,
  "Lien du sang X": ALL_MODES,
  "Esprit de corps": ALL_MODES,
  // Tuteur : effet « main », la source n'a pas besoin d'être en jeu → tous.
  "Tuteur": ALL_MODES,
  // Impact / Remontée à l'attaque : cible au hasard (pas de picker possible
  // dans le flux synchrone) ; les autres modes gardent leur picker différé.
  "Impact X": ALL_MODES,
  // Formes créature des actions ciblées (2026-10-27) : picker différé hors
  // entrée, cible au hasard à l'attaque, comme Impact.
  "Exécution X": ALL_MODES,
  "Entrave X": ALL_MODES,
  "Silence": ALL_MODES,
  "Guérison X": ALL_MODES,
  "Prescience X": ALL_MODES,
  "Suprématie": ALL_MODES,
  "Ombre du passé": ALL_MODES,
  "Savant": ALL_MODES,
  "Combustion": ALL_MODES,
  "Remontée X": ALL_MODES,
  "Entrainement X": ALL_MODES,
  // Effets « deck » (Fortifier / Préincanter) : la cible vit dans le deck du
  // contrôleur, aucun ciblage ni source en jeu requise → tous les déclencheurs.
  "Fortifier +X/+Y": ALL_MODES,
  // Présage lit et remélange le deck du contrôleur : même famille, mêmes
  // déclencheurs. Hors invocation et hors activation il désigne au hasard,
  // comme Divination — aucune fenêtre de choix n'est ouvrable ailleurs.
  "Présage": ALL_MODES,
  // Apprentissage : le sort mémorisé est un pouvoir ACTIVABLE de la créature,
  // qui doit donc être EN JEU. Ni mort, ni remontée en main, ni pioche.
  "Apprentissage X": ONBOARD_MODES,
  "Préincanter X": ALL_MODES,
  "Dédoublement": ALL_MODES,
  // Sélections : modale « 1 parmi 3 » sur le tour du contrôleur (picker
  // différé) ; tirage au hasard parmi les options révélées pendant le tour
  // adverse (mort/retour) et à l'attaque.
  "Sélection X": ALL_MODES,
  "Sélection magique X": ALL_MODES,
  "Sélection Royale X": ALL_MODES,
  "Trésor X": ALL_MODES,
  "Forge X": ALL_MODES,
  // Nouveaux entrants du chantier (effets sans ciblage ou à repli aléatoire).
  "Concentration X": ALL_MODES,
  // Épargne alimente un compteur : aucun ciblage, aucune source en jeu requise
  // → tous les déclencheurs sont ouverts.
  "Épargne X": ALL_MODES,
  // Foi : même contrat que l'Épargne (compteur du contrôleur, sans cible).
  "Foi X": ALL_MODES,
  // Conquête : même contrat (compteur du contrôleur, sans cible).
  "Conquête X": ALL_MODES,
  // Exploration : même contrat. C'est le déclencheur d'ATTAQUE qui lui donne
  // son sens — un point par assaut, une carte tous les trois.
  "Exploration X": ALL_MODES,
  // Invention : pièce ajoutée à la machine du contrôleur, sans cible ni source
  // en jeu requise → tous les déclencheurs.
  "Invention +X/+Y": ALL_MODES,
  "Incinération X": ALL_MODES,
  "Creuser X": ALL_MODES,
  "Retour différé X": ALL_MODES,
  // Dévoration absorbe les stats de sa victime : la source doit être EN JEU,
  // donc ni mort ni retour en main (cf. CURATED_ONBOARD_ONLY_IDS).
  "Dévoration X": ONBOARD_MODES,
  "Loyauté": ALL_MODES,
  "Catalyse": ALL_MODES,
  "Solidarité X": ALL_MODES,
  "Appel Suprême": ALL_MODES,
  "Rassemblement X": ALL_MODES,
  "Instinct de meute X": ALL_MODES,
  "Convocation": ALL_MODES,
  // Invocation X (créature) : invoque une créature aléatoire de la collection
  // — tirage déjà aléatoire, aucun picker nécessaire quel que soit le mode.
  "Invocation X": ALL_MODES,
  "Domination X": ALL_MODES,
  "Corruption X": ALL_MODES,
  "Exhumation X": ALL_MODES,
  "Rappel X": ALL_MODES,
  "Divination": ALL_MODES,
  "Traque du destin X": ALL_MODES,
  "Affaiblissement -X/-Y": ALL_MODES,
  "Bénédiction": ALL_MODES,
  "Tactique X": ALL_MODES,
  // Effets exigeant la source en jeu → déclencheurs « sur plateau » seulement.
  "Sacrifice": ONBOARD_MODES,
  "Permutation": ONBOARD_MODES,
  "Malédiction X": ONBOARD_MODES,
  "Mimique": ONBOARD_MODES,
  "Métamorphose": ONBOARD_MODES,
  "Contresort X": ONBOARD_MODES,
  "Exclusion X": ONBOARD_MODES,
  "Maître d'arme": ONBOARD_MODES,
  // Transformation : mort comprise, mais ni retour en main ni pioche.
  "Transformation": new Set<CuratedMode>(["death", "tap", "end_of_turn", "start_of_turn", "attack", "low_hp", "wound", "delay"]),
  "Profanation X": ONBOARD_MODES,
  "Héritage du cimetière": ONBOARD_MODES,
};

// ─── ALLIANCES ────────────────────────────────────────────────────────────────

export interface AllianceSubType {
  threshold: number;       // mana >= threshold → sous-type haut
  name?: string;           // nom du sous-type haut (ex: "Homme-arbre", "Orc")
  emoji?: string;          // emoji du sous-type haut
  descOverride?: string;   // description pour le prompt IA
  lowName?: string;        // nom du sous-type bas (ex: "Gobelin")
  lowEmoji?: string;       // emoji du sous-type bas
}

export type Alignment = "bon" | "neutre" | "maléfique" | "spéciale";

export interface AllianceFaction {
  names: string[];
  appliesTo: string | "all"; // race name or "all" for transversal factions
}

// Répartition de la race RÉELLEMENT stockée d'une carte selon son coût en mana,
// pour les factions « à sous-races » (ex. Cohortes Sanglantes : Gobelins/Orcs·Vargs/
// Trolls, faction Hobbits : Hobbits/Hommes-Arbres). Les bandes sont évaluées par
// mana croissant ; dans la bande retenue, la race est tirée au sort de façon
// pondérée. `maxMana: null` = bande fourre-tout (mana au-delà des seuils).
export interface RaceBand {
  maxMana: number | null;
  races: { race: string; weight: number }[];
}

// A alliance can declare several faction groups, each targeting a different race
// (or "all"). E.g. the Elfes have race-specific factions for Elfes, Fées and
// Aigles Géants. Resolve with getFactionNamesForRace / getAllFactionNames below.

export const ALLIANCES: Record<string, {
  displayName: string;
  color: string; accent: string; emoji: string; bg: string;
  alignment: Alignment;
  races: string[];
  factions?: AllianceFaction[];
  // Races « libres » : disponibles dans TOUS les factions de l'alliance, quelle que
  // soit la contrainte `appliesTo` (ex. Aigles Géants chez les Elfes).
  freeRaces?: string[];
  statWeights: { atk: number; def: number };
  guaranteedKeywords: string[];
  likelyKeywords: Record<string, number>;
  forbiddenKeywords: string[];
  description: string;
  subType?: AllianceSubType;
  // `statWeights` y est OPTIONNEL, pour la raison exacte qui l'a rendu optionnel
  // sur les factions : la cascade choisit un OBJET ENTIER (`factionStatW ?? raceStatW`).
  // Une race logée dans une faction qui déclare les siens ne peut donc pas peser sur
  // les stats — poser un gabarit ici le rendrait mort-né sans le moindre
  // avertissement. L'omettre est la façon de le DIRE (cf. les Nagas).
  //
  // `actionKeywords` : poids des capacités de SORT pour les Actions de cette
  // race, par libellé (comme `likelyKeywords`). `likelyKeywords` ne pèse que sur
  // les Unités ; une Action ne voyait jusqu'ici que l'ombrelle d'alliance. Seules
  // les races qui le déclarent changent de tirage (les Potions, 2026-12-19).
  raceProfiles?: Record<string, { statWeights?: { atk: number; def: number }; likelyKeywords?: Record<string, number>; actionKeywords?: Record<string, number> }>;
  // Per-faction tuning, same shape as raceProfiles. Used by alliances whose
  // playstyle differentiation lives on the faction rather than the race (the
  // Élémentaires: one race "Élémentaire", four elemental factions). The
  // generator prefers a matching raceProfile, then a factionProfile, then the
  // alliance-level weights.
  //
  // `statWeights` est OPTIONNEL : une faction qui héberge PLUSIEURS races ne peut
  // pas leur imposer une statline commune sans effacer ce qui les distingue.
  // L'omettre fait retomber la cascade sur le profil de RACE — ce que le
  // commentaire du générateur annonçait déjà (« le profil de race comble »),
  // mais que le choix d'objet entier rendait inatteignable tant que la faction
  // déclarait les deux champs. Le profil de MOTS-CLÉS de la faction, lui, cascade
  // par mot-clé et reste pleinement en vigueur.
  factionProfiles?: Record<string, { statWeights?: { atk: number; def: number }; likelyKeywords?: Record<string, number> }>;
  // Sous-races déterminées par le mana, par faction (cf. RaceBand). Consommé par
  // deriveRaceForFaction (constants) et le générateur (race persistée).
  factionRaceBands?: Record<string, RaceBand[]>;
}> = {
  Elfes: {
    displayName: "L'Alliance Céleste",
    color: "#3a7d44", accent: "#55efc4", emoji: "🌿", bg: "#0a1f0a", alignment: "bon",
    races: ["Elfes", "Fées", "Aigles Géants", "Hobbits", "Hommes-Arbres", "Farfadets", "Korrigans", "Faunes", "Dryades"],
    freeRaces: ["Aigles Géants"],
    factions: [
      { names: ["Les Sylvains", "Les Elfes de Lumière"], appliesTo: "Elfes" },
      { names: ["La Forêt d'Émeraude"], appliesTo: "Fées" },
      { names: ["La Forêt d'Émeraude"], appliesTo: "Farfadets" },
      { names: ["La Forêt d'Émeraude"], appliesTo: "Korrigans" },
      { names: ["La Forêt d'Émeraude"], appliesTo: "Faunes" },
      { names: ["La Forêt d'Émeraude"], appliesTo: "Dryades" },
      { names: ["La Combe Verte"], appliesTo: "Hobbits" },
      { names: ["La Combe Verte"], appliesTo: "Hommes-Arbres" },
    ],
    statWeights: { atk: 1.05, def: 0.85 },
    guaranteedKeywords: [],
    likelyKeywords: { "Traque": 0.50, "Esquive": 0.50, "Précision": 0.45, "Divination": 0.45, "Augure": 0.40, "Canalisation": 0.40, "Invisible": 0.40, "Contresort X": 0.35, "Première Frappe": 0.35, "Loyauté": 0.35, "Bénédiction": 0.30, "Vol": 0.20 },
    forbiddenKeywords: ["Armure", "Nécrophagie", "Pillage X", "Carnage X"],
    description: "L'alliance du bon peuple des bois : elfes furtifs, fées mages, hobbits rusés et leurs colosses Hommes-Arbres.",
    raceProfiles: {
      "Aigles Géants": { statWeights: { atk: 1.20, def: 0.70 }, likelyKeywords: { "Vol": 0.90, "Traque": 0.60, "Première Frappe": 0.50, "Augure": 0.40 } },
      "Fées": { statWeights: { atk: 0.75, def: 0.65 }, likelyKeywords: { "Vol": 0.85, "Invisible": 0.70, "Esquive": 0.65, "Augure": 0.55, "Divination": 0.50, "Canalisation": 0.60, "Drain de vie": 0.45, "Contresort X": 0.40 } },
      "Hommes-Arbres": { statWeights: { atk: 0.90, def: 1.50 }, likelyKeywords: { "Provocation": 0.60, "Ancré": 0.55, "Régénération X": 0.40, "Riposte X": 0.35 } },
      // Farfadets : la chance et le tour joué — il se dérobe plus qu'il ne
      // frappe, d'où une part d'attaque sous les 50 %.
      // Esquive (0.50) et Traque (0.50)
      // doivent DÉPASSER l'ombrelle pour valoir quelque chose. Pillage X, le
      // registre évident du voleur d'or, est INTERDIT dans cette alliance :
      // Richesse X en tient lieu.
      "Farfadets": { statWeights: { atk: 0.80, def: 0.85 }, likelyKeywords: { "Esquive": 0.60, "Mimique": 0.55, "Traque": 0.55, "Richesse X": 0.50, "Permutation": 0.45, "Métamorphose": 0.35 } },
      // Korrigans : le petit peuple qui s'entête. Seul corps DÉFENSIF de la faction —
      // il ne fuit pas, il rend les coups et maudit.
      "Korrigans": { statWeights: { atk: 0.80, def: 0.95 }, likelyKeywords: { "Malédiction X": 0.55, "Paralysie": 0.50, "Riposte X": 0.45, "Provocation": 0.45, "Résistance X": 0.40, "Ancré": 0.35 } },
      // Faunes : le seul FRAPPEUR de la faction, et la musique. Ratios choisis avec
      // soin : `statWeights` ne décide que du PARTAGE atk/déf, jamais de la
      // taille. Un 1.10/0.95 « gros » donnait 53,7 % d'attaque, soit MOINS que
      // le farfadet — un satyre qui cognait moins fort qu'un lutin. 1.20/0.80
      // met la part à 60 %, et c'est là que se lit la brute.
      // Inspiration X porte la flûte ; Piétinement, les sabots.
      "Faunes": { statWeights: { atk: 1.20, def: 0.80 }, likelyKeywords: { "Double Attaque": 0.55, "Inspiration X": 0.50, "Piétinement": 0.50, "Fureur": 0.50, "Bravoure": 0.45, "Solidarité X": 0.35 } },
      // Dryades : l'arbre plutôt que l'esprit — corps le plus DÉFENSIF de la faction
      // (part d'attaque 41,7 %, sous le korrigan), et registre de croissance et
      // de lien. Armure, la lecture évidente de l'écorce, est INTERDITE dans
      // cette alliance : Ancré et Régénération en tiennent lieu.
      "Dryades": { statWeights: { atk: 0.75, def: 1.05 }, likelyKeywords: { "Régénération X": 0.60, "Bénédiction": 0.50, "Liaison de vie": 0.45, "Solidarité X": 0.40, "Ancré": 0.35, "Provocation": 0.30 } },
    },
    factionProfiles: {
      "Les Sylvains": { statWeights: { atk: 1.15, def: 0.80 }, likelyKeywords: { "Traque": 0.55, "Esquive": 0.55, "Invisible": 0.45, "Première Frappe": 0.45, "Précision": 0.45, "Combustion": 0.30 } },
      "Les Elfes de Lumière": { statWeights: { atk: 0.95, def: 0.90 }, likelyKeywords: { "Canalisation": 0.55, "Divination": 0.50, "Contresort X": 0.45, "Augure": 0.45, "Prescience X": 0.40, "Précision": 0.35, "Suprématie": 0.35 } },
      // La faction passe de UNE à QUATRE races et CÈDE ses `statWeights`. Le
      // critère des Ghoules est satisfait sans rien avoir à inventer : les Fées
      // déclarent DÉJÀ leur propre gabarit (0.75/0.65), jusqu'ici mort-né dans
      // cette faction puisque la cascade choisit un objet entier. Le céder le rend
      // enfin effectif — c'est la seule dérive du lot, et elle va dans le sens
      // de ce que ce profil disait déjà.
      //
      // Le FAUNE est la raison du don : un satyre à sabots n'est pas un lutin,
      // et 0.75/0.75 en aurait fait un feu follet de plus.
      "La Forêt d'Émeraude": { likelyKeywords: { "Vol": 0.85, "Invisible": 0.60, "Canalisation": 0.55, "Divination": 0.50, "Augure": 0.50, "Drain de vie": 0.40, "Contresort X": 0.40 } },
      "La Combe Verte": { statWeights: { atk: 0.85, def: 1.05 }, likelyKeywords: { "Esquive": 0.55, "Loyauté": 0.55, "Bravoure": 0.45, "Invisible": 0.40, "Bénédiction": 0.40, "Régénération X": 0.35, "Ancré": 0.35, "Provocation": 0.35, "Résistance X": 0.35 } },
    },
    factionRaceBands: {
      "La Combe Verte": [
        { maxMana: 5, races: [{ race: "Hobbits", weight: 1 }] },
        { maxMana: null, races: [{ race: "Hommes-Arbres", weight: 1 }] },
      ],
    },
  },
  Nains: {
    displayName: "Les Armées des Montagnes",
    color: "#b87333", accent: "#ff9f43", emoji: "⚒️", bg: "#2a1a0a", alignment: "bon",
    races: ["Nains", "Golems", "Gnomes", "Machines", "Kobolds", "Géants", "Mammouths"],
    // Une faction par race « peuple ». Les constructs (Golems, Machines) n'ont pas
    // de faction propre : déclarés `freeRaces`, ils sont accueillis par TOUS les
    // factions de l'alliance — même mécanisme que les Aigles Géants chez les Elfes.
    factions: [
      { names: ["La Forge Ardente"], appliesTo: "Nains" },
      { names: ["Les Inventeurs du Sous-Monde"], appliesTo: "Gnomes" },
      { names: ["Les Mille Tunnels"], appliesTo: "Kobolds" },
      { names: ["Les Premiers Géants"], appliesTo: "Géants" },
      // Mammouths : SECONDE race de la faction des Géants, et non une race libre.
      // `appliesTo` ne prend qu'une race, d'où cette entrée jumelle qui répète
      // le nom de la faction — `getFactionNamesForRace` et `getAllFactionNames` dédoublonnent
      // par Set, si bien que la faction reste unique côté joueur.
      //
      // Pourquoi ce rattachement plutôt qu'une race libre : les Mammouths ne
      // sont pas des constructs d'atelier comme les Golems et les Machines,
      // qu'on trouve partout dans l'alliance. Ce sont les bêtes des colosses
      // des cimes, et elles n'ont rien à faire dans une forge naine ou un
      // atelier gnome.
      { names: ["Les Premiers Géants"], appliesTo: "Mammouths" },
    ],
    freeRaces: ["Golems", "Machines"],
    statWeights: { atk: 0.85, def: 1.40 },
    guaranteedKeywords: [],
    likelyKeywords: { "Armure": 0.70, "Résistance X": 0.65, "Bouclier": 0.50, "Riposte X": 0.50, "Ancré": 0.45, "Provocation": 0.40, "Bravoure": 0.40, "Catalyse": 0.40, "Tactique X": 0.25 },
    forbiddenKeywords: ["Vol", "Invisible", "Esquive", "Ombre", "Traque", "Pillage X"],
    description: "Solides et résistants : défense, ténacité, forge, ingénierie gnome et colosses des cimes.",
    raceProfiles: {
      "Golems": { statWeights: { atk: 0.90, def: 1.60 }, likelyKeywords: { "Ancré": 0.80, "Armure": 0.75, "Provocation": 0.60, "Indestructible": 0.30, "Riposte X": 0.45 } },
      // Machines : constructs d'atelier, plus offensifs et mobiles que les
      // Golems (qui restent les murs de l'alliance), plus robustes que les
      // Gnomes. Aucun mot-clé interdit de l'alliance n'est sollicité.
      "Machines": { statWeights: { atk: 1.05, def: 1.25 }, likelyKeywords: { "Armure": 0.70, "Riposte X": 0.50, "Résistance X": 0.45, "Convocation X": 0.45, "Catalyse": 0.40, "Ancré": 0.35, "Indestructible": 0.25 } },
      // Kobolds : l'exception fragile d'une alliance bâtie sur la défense. Ils
      // ne tiennent pas seuls (def sous la moyenne) et compensent par le
      // nombre — d'où les mots-clés de groupe plutôt que de blindage.
      "Kobolds": { statWeights: { atk: 0.95, def: 0.85 }, likelyKeywords: { "Rassemblement X": 0.60, "Solidarité X": 0.55, "Instinct de meute X": 0.50, "Convocation X": 0.45, "Bravoure": 0.40, "Fureur": 0.35, "Combustion": 0.30 } },
      // Géants : profil repris tel quel des Mercenaires, qu'ils quittent. Aucun
      // de ses mots-clés ne figure dans les interdits de l'alliance.
      "Géants": { statWeights: { atk: 1.15, def: 1.30 }, likelyKeywords: { "Provocation": 0.65, "Résistance X": 0.60, "Armure": 0.55, "Indestructible": 0.45, "Terreur X": 0.40, "Carnage X": 0.30 } },
      // Mammouths : le CONTRE-POIDS des Géants dans leur propre faction. Les
      // Géants tiennent le terrain (Provocation, Résistance, Indestructible) ;
      // les Mammouths le traversent — plus d'attaque, moins de défense, et des
      // mots-clés de percée plutôt que d'ancrage. Deux races d'une même faction qui
      // se doubleraient n'apporteraient rien : celle-ci ouvre à la faction le seul
      // registre que son alliance, toute en blindage, ne joue jamais.
      //
      // Reste sous la moyenne d'attaque des alliances offensives : c'est une
      // charge lourde, pas un assassin. Aucun mot-clé interdit de l'alliance
      // (Vol, Invisible, Esquive, Ombre, Traque, Pillage) n'est sollicité.
      "Mammouths": { statWeights: { atk: 1.35, def: 1.10 }, likelyKeywords: { "Piétinement": 0.70, "Bravoure": 0.55, "Carnage X": 0.50, "Fureur": 0.45, "Terreur X": 0.35, "Armure": 0.30 } },
    },
    factionProfiles: {
      "La Forge Ardente": { statWeights: { atk: 1.15, def: 1.05 }, likelyKeywords: { "Combustion": 0.50, "Fureur": 0.45, "Riposte X": 0.40, "Catalyse": 0.40, "Bravoure": 0.35 } },
      "Les Mille Tunnels": { statWeights: { atk: 0.95, def: 0.90 }, likelyKeywords: { "Rassemblement X": 0.60, "Solidarité X": 0.55, "Instinct de meute X": 0.50, "Convocation X": 0.45, "Bravoure": 0.35, "Combustion": 0.30 } },
      // SANS statWeights, et c'est délibéré : cette faction héberge DEUX races aux
      // corps opposés — les Géants qui tiennent le terrain, les Mammouths qui
      // le traversent. Une statline de faction les aurait ramenés au même gabarit,
      // et la seconde race n'aurait plus été qu'un habillage. Chacune pilote
      // donc ses propres poids ; les mots-clés de la faction, eux, s'appliquent aux
      // deux (c'est là que vit l'identité commune de la faction).
      "Les Premiers Géants": { likelyKeywords: { "Provocation": 0.65, "Résistance X": 0.60, "Armure": 0.55, "Ancré": 0.45, "Indestructible": 0.40, "Terreur X": 0.35 } },
      "Les Inventeurs du Sous-Monde": { statWeights: { atk: 0.80, def: 1.00 }, likelyKeywords: { "Convocation X": 0.55, "Catalyse": 0.50, "Divination": 0.45, "Tactique X": 0.40, "Inspiration X": 0.40, "Contresort X": 0.35, "Riposte X": 0.30 } },
    },
  },
  EmpireDuMilieu: {
    displayName: "L'Empire du Milieu",
    color: "#a83232", accent: "#e8b923", emoji: "🏯", bg: "#1a0d0a", alignment: "neutre",
    races: ["Humains", "Nagas", "Tengu", "Oni", "Qilins"],
    // Deux groupes plutôt qu'un seul « all » : les quatre factions restent ouverts
    // aux Humains, tandis que les Nagas n'ouvrent que les Défenseurs d'Ivoire —
    // les trois autres factions leur restent fermés. Même patron que les Esprits
    // des Royaumes du Soleil.
    //
    // Le groupe transversal DEVAIT disparaître : `appliesTo: "all"` se résout
    // sur `alliance.races`, si bien que déclarer la race sans toucher aux factions
    // l'aurait ouverte aux quatre d'un coup. Conséquence voulue, la même que
    // dans les Royaumes du Soleil : sans race choisie, le sélecteur de faction de
    // cette alliance reste vide jusqu'à ce qu'on en désigne une.
    factions: [
      { names: ["Les Hordes des Steppes", "La Dynastie du Lotus", "Les Lames de l'Ombre", "Les Défenseurs d'Ivoire"], appliesTo: "Humains" },
      { names: ["Les Défenseurs d'Ivoire"], appliesTo: "Nagas" },
      // Yōkai du Japon féodal : chacun n'ouvre que Les Lames de l'Ombre. Un
      // groupe PAR race, comme pour les Nagas — c'est ce qui tient fermés les
      // trois autres factions.
      { names: ["Les Lames de l'Ombre"], appliesTo: "Tengu" },
      { names: ["Les Lames de l'Ombre"], appliesTo: "Oni" },
      // La licorne céleste de la Chine antique : n'ouvre que La Dynastie du Lotus.
      { names: ["La Dynastie du Lotus"], appliesTo: "Qilins" },
    ],
    statWeights: { atk: 0.95, def: 1.10 },
    guaranteedKeywords: [],
    likelyKeywords: { "Tactique X": 0.50, "Divination": 0.45, "Contresort X": 0.40, "Provocation": 0.40, "Première Frappe": 0.40, "Augure": 0.35, "Convocation X": 0.35, "Double Attaque": 0.30, "Traque": 0.30 },
    forbiddenKeywords: ["Poison", "Corruption X", "Maléfice", "Pacte de sang", "Nécrophagie"],
    description: "Stratégie et contrôle : discipline, formations, mysticisme, furtivité, les gardiens naga des temples, les yōkai — tengu et oni — des montagnes et le qilin, présage des règnes justes.",
    raceProfiles: {
      // Nagas : les serpents gardiens des temples khmers, seconde race des
      // Défenseurs d'Ivoire — deuxième faction du jeu à en héberger deux, après le
      // Les Premiers Géants.
      //
      // SANS statWeights, et c'est délibéré : la faction déclare les siens, et la
      // cascade `factionStatW ?? raceStatW` choisit un objet ENTIER. Un gabarit posé
      // ici serait donc mort-né en silence (leçon des Mammouths, qui avaient
      // exigé que LEUR faction cède les siens). Cette faction les garde : les céder aurait
      // rendu leur statline aux Humains d'Ivoire, qui n'ont pas de profil de race
      // — ils seraient retombés sur l'ombrelle d'alliance (0.95/1.10), et leur
      // donner ce profil aurait déplacé du même coup toutes les cartes de la
      // alliance SANS faction. Les Nagas partagent donc le corps équilibré de la faction
      // (1.15/1.15) et se distinguent par les MOTS-CLÉS, qui cascadent eux mot
      // par mot et comblent tout ce que la faction ne dit pas.
      //
      // Le registre est précisément celui que la faction ne joue jamais : les
      // éléphants enfoncent et tiennent (Piétinement, Provocation, Armure,
      // Résistance) ; les nagas veillent, esquivent et contre-lancent. Aucun
      // mot-clé de cette table ne figure dans celle de la faction — sinon la faction
      // gagnerait et la race n'ajouterait rien. Poison, l'évidence pour un
      // serpent, est INTERDIT dans cette alliance : la magie des eaux en tient
      // lieu. Les poids dépassent ceux de l'ombrelle d'alliance là où ils la
      // recoupent (Divination 0.50 contre 0.45, Contresort 0.55 contre 0.40),
      // sans quoi la ligne serait inerte.
      // Tengu et Oni : les yōkai des Lames de l'Ombre, qui passe de une à trois
      // races. MÊME arbitrage que les Nagas, et pour la même raison, ici plus
      // nette encore : « Humains » est partagée par les QUATRE factions de la
      // alliance, et une race partagée interdit à sa faction de céder ses
      // `statWeights` (règle des Primordiaux) — les ninjas humains retomberaient
      // sur l'ombrelle 0.95/1.10 et cesseraient d'être des lames. Les deux yōkai
      // prennent donc le corps de la faction (1.20/0.80) sans en déclarer aucun, et
      // les poids ne faisant QUE le partage atk/déf, c'est assumé jusque pour
      // l'Oni : dans cette faction il n'est pas un rempart mais la massue qu'on lâche.
      //
      // Ils se séparent aux pouvoirs, chacun dans un registre que ni la faction ni
      // l'autre ne joue. La faction se cache et frappe le premier (Ombre,
      // Invisible, Esquive, Première Frappe) : aucun de ses huit mots-clés ne
      // reparaît ici, sinon la faction gagnerait et la ligne serait morte.
      //
      //  • TENGU — le corbeau maître d'armes des cimes : il VOLE (GARANTI par la
      //    liste en dur du générateur, comme les Chiroptères — le poids 0.85
      //    ci-dessous, relatif entre ~130 mots-clés, n'y suffirait pas ; il ne
      //    sert plus qu'à documenter l'intention), il ENSEIGNE
      //    (Tactique X, transmettre ses capacités, est littéralement la légende
      //    du tengu instruisant Yoshitsune), il rend coup pour coup (Riposte X),
      //    lève le vent de son éventail de plumes (Tempête X) et égare les
      //    voyageurs (Permutation, Mimique). Tactique X recoupe l'ombrelle de
      //    alliance (0.50) et la dépasse donc (0.55).
      //  • ONI — l'ogre au kanabō : il TERRIFIE, s'enrage (Fureur), enfonce
      //    (Piétinement), grandit de chaque combat auquel il survit (Gloire),
      //    s'acharne (Persécution X), se referme (Régénération X) et ravage en
      //    tombant (Carnage X). Rien de furtif : c'est le contrepoint de la faction.
      // QILINS — la bête de bon augure de La Dynastie du Lotus, qui passe de une à
      // deux races. Même arbitrage, même raison : la faction GARDE son corps
      // (0.90/1.20, le plus défensif de l'alliance — il sied à une créature qui
      // ne foule ni l'herbe ni l'insecte) et la race n'en déclare aucun.
      //
      // La faction COMMANDE et CALCULE (Tactique, Divination, Contresort,
      // Commandement) ; le qilin, lui, BÉNIT. Aucun des sept mots-clés de la faction ne
      // reparaît ici, aucun de ceux de l'ombrelle non plus — le registre est
      // entièrement neuf dans l'alliance, y compris face aux Nagas, l'autre
      // race mystique (eux veillent et contre-lancent ; lui soigne et protège).
      //
      // Il guérit (Bénédiction), porte une protection sacrée (Bouclier), reste
      // hors d'atteinte des sortilèges (Transcendance) ; sa force tient à ce
      // qu'aucun sang n'ait coulé — Pureté +X/+Y, « tant que votre cimetière est
      // vide », est la règle du jeu qui DIT le qilin. Il annonce (Présage : il
      // n'apparaît qu'à la naissance d'un sage), crache le feu sur les seuls
      // méchants (Souffle de feu X) et apporte la prospérité (Afflux X).
      "Qilins": { likelyKeywords: { "Bénédiction": 0.60, "Pureté +X/+Y": 0.55, "Bouclier": 0.50, "Présage": 0.45, "Transcendance": 0.40, "Souffle de feu X": 0.35, "Afflux X": 0.30 } },
      "Tengu": { likelyKeywords: { "Vol": 0.85, "Tactique X": 0.55, "Riposte X": 0.45, "Tempête X": 0.40, "Permutation": 0.40, "Mimique": 0.35 } },
      "Oni": { likelyKeywords: { "Terreur X": 0.60, "Fureur": 0.55, "Piétinement": 0.50, "Persécution X": 0.40, "Régénération X": 0.35, "Carnage X": 0.30 } },
      "Nagas": { likelyKeywords: { "Contresort X": 0.55, "Régénération X": 0.55, "Esquive": 0.50, "Divination": 0.50, "Canalisation": 0.45, "Augure": 0.40, "Liaison de vie": 0.35, "Prescience X": 0.30 } },
    },
    factionProfiles: {
      "Les Hordes des Steppes": { statWeights: { atk: 1.15, def: 0.90 }, likelyKeywords: { "Double Attaque": 0.55, "Traque": 0.55, "Raid": 0.50, "Première Frappe": 0.45, "Persécution X": 0.40, "Pillage X": 0.35 } },
      // GARDE ses statWeights alors qu'il héberge deux races (Humains, Qilins)
      // — voir le profil des Qilins plus haut.
      "La Dynastie du Lotus": { statWeights: { atk: 0.90, def: 1.20 }, likelyKeywords: { "Tactique X": 0.55, "Divination": 0.50, "Contresort X": 0.45, "Provocation": 0.45, "Commandement X": 0.40, "Convocation X": 0.40, "Augure": 0.35 } },
      // GARDE ses statWeights alors qu'il héberge trois races (Humains, Tengu,
      // Oni) — voir le profil des deux yōkai plus haut.
      "Les Lames de l'Ombre": { statWeights: { atk: 1.20, def: 0.80 }, likelyKeywords: { "Ombre": 0.60, "Invisible": 0.55, "Traque": 0.55, "Esquive": 0.50, "Double Attaque": 0.45, "Première Frappe": 0.45, "Précision": 0.40, "Remontée X": 0.35 } },
      // GARDE ses statWeights, à l'inverse des Premiers Géants : cette faction
      // héberge lui aussi deux races (Humains, Nagas), mais les céder ici aurait
      // fait retomber les Humains sur l'ombrelle d'alliance — voir le profil des
      // Nagas ci-dessus, où l'arbitrage est détaillé. Les deux races partagent
      // donc ce corps, et se séparent par les mots-clés.
      "Les Défenseurs d'Ivoire": { statWeights: { atk: 1.15, def: 1.15 }, likelyKeywords: { "Piétinement": 0.60, "Provocation": 0.55, "Armure": 0.50, "Résistance X": 0.50, "Bravoure": 0.40, "Riposte X": 0.40, "Commandement X": 0.35, "Indestructible": 0.25 } },
    },
  },
  RoyaumesDuSoleil: {
    displayName: "Les Royaumes du Soleil",
    color: "#e1a100", accent: "#ffd54f", emoji: "☀️", bg: "#1a1206", alignment: "neutre",
    races: ["Humains", "Esprits"],
    // Deux groupes plutôt qu'un seul « all » : les quatre factions restent ouverts
    // aux Humains, tandis que les Esprits ne s'ouvrent qu'aux factions nommés ici
    // — le Royaume des Masques et les Fils du Volcan. Même patron que les Elfes
    // (factions par race). Conséquence voulue : sans race choisie, le sélecteur de
    // faction reste vide jusqu'à ce qu'on en désigne une — il n'y a plus de faction
    // transversal dans cette alliance.
    factions: [
      { names: ["Les Enfants du Soleil", "Les Seigneurs des Dunes", "Le Royaume des Masques", "Les Fils du Volcan"], appliesTo: "Humains" },
      { names: ["Le Royaume des Masques", "Les Fils du Volcan"], appliesTo: "Esprits" },
    ],
    statWeights: { atk: 1.02, def: 1.03 },
    guaranteedKeywords: [],
    likelyKeywords: { "Bénédiction": 0.45, "Convocation X": 0.45, "Bravoure": 0.40, "Sacrifice": 0.35, "Résistance X": 0.35, "Divination": 0.30, "Pillage X": 0.30 },
    forbiddenKeywords: ["Poison", "Corruption X", "Maléfice", "Pacte de sang", "Nécrophagie"],
    description: "Soleil, désert et esprits : brasier rituel, nomades pilleurs et invocateurs.",
    // Les Esprits COMPLÈTENT le profil de la faction, ils ne le remplacent pas : la
    // cascade des mots-clés est faction > race > alliance, comblée MOT-CLÉ PAR
    // MOT-CLÉ. Le Royaume des Masques garde donc la main sur Convocation,
    // Divination, Prescience, Augure, Totem et Régénération ; les Fils du
    // Volcan sur Combustion, Fureur et Souffle de feu ; la race ajoute
    // par-dessus ce que la faction ne dit pas — l'incorporel.
    // Les `statWeights` de race restent en revanche INERTES : sur les stats la
    // cascade prend le profil de faction EN BLOC, sans jamais mélanger. Un Esprit
    // des Fils du Volcan hérite donc du gabarit offensif de la faction (1.25/0.85) et
    // non du gabarit fragile de la race — c'est voulu : la faction prime.
    raceProfiles: {
      "Esprits": {
        statWeights: { atk: 0.85, def: 0.95 },
        likelyKeywords: { "Invisible": 0.55, "Ombre": 0.50, "Esquive": 0.50, "Vol": 0.45, "Transcendance": 0.30, "Contresort X": 0.30 },
      },
    },
    factionProfiles: {
      "Les Enfants du Soleil": { statWeights: { atk: 1.10, def: 0.95 }, likelyKeywords: { "Sacrifice": 0.55, "Bravoure": 0.45, "Bénédiction": 0.40, "Convocation X": 0.40 } },
      "Les Seigneurs des Dunes": { statWeights: { atk: 1.05, def: 1.00 }, likelyKeywords: { "Pillage X": 0.55, "Traque": 0.50, "Esquive": 0.50, "Double Attaque": 0.45, "Résistance X": 0.45, "Persécution X": 0.40 } },
      "Le Royaume des Masques": { statWeights: { atk: 0.90, def: 1.15 }, likelyKeywords: { "Convocation X": 0.60, "Divination": 0.50, "Prescience X": 0.45, "Augure": 0.45, "Bénédiction": 0.40, "Totem": 0.40, "Régénération X": 0.35 } },
      "Les Fils du Volcan": { statWeights: { atk: 1.25, def: 0.85 }, likelyKeywords: { "Combustion": 0.60, "Fureur": 0.55, "Souffle de feu X": 0.45, "Bravoure": 0.45, "Raid": 0.40, "Sacrifice": 0.40, "Double Attaque": 0.35 } },
    },
  },
  Humains: {
    displayName: "Les Royaumes Libres",
    color: "#2c5f8a", accent: "#74b9ff", emoji: "⚔️", bg: "#0a0f2a", alignment: "neutre",
    races: ["Humains", "Griffons", "Faucons", "Pégases", "Sphinx", "Yétis"],
    // Groupe transversal SCINDÉ le 2026-09-20, à l'arrivée des Pégases et des
    // Sphinx : tant qu'il portait `appliesTo: "all"` — qui se résout sur
    // `alliance.races` — déclarer ces deux races les aurait ouvertes aux QUATRE
    // factions d'un coup, en silence (le piège des Nagas). `appliesTo` ne prend
    // qu'une race, d'où une entrée par race : Humains, Griffons et Faucons
    // gardent exactement les quatre factions qu'ils avaient ; les deux créatures du
    // mythe grec n'ouvrent que Les Guerrières du Vent (ex-Amazones).
    //
    // Conséquence, la même que dans l'Empire du Milieu et les Royaumes du
    // Soleil : sans race choisie, le sélecteur de faction de cette alliance reste
    // vide jusqu'à ce qu'on en désigne une.
    factions: [
      { names: ["Le Royaume du Nord", "L'Ordre de l'Aube", "Les Guerrières du Vent", "La Sublime Porte"], appliesTo: "Humains" },
      { names: ["Le Royaume du Nord", "L'Ordre de l'Aube", "Les Guerrières du Vent", "La Sublime Porte"], appliesTo: "Griffons" },
      { names: ["Le Royaume du Nord", "L'Ordre de l'Aube", "Les Guerrières du Vent", "La Sublime Porte"], appliesTo: "Faucons" },
      { names: ["Les Guerrières du Vent"], appliesTo: "Pégases" },
      { names: ["Les Guerrières du Vent"], appliesTo: "Sphinx" },
      // Le Yéti, géant des neiges du Nord : rattaché au SEUL Royaume du Nord.
      { names: ["Le Royaume du Nord"], appliesTo: "Yétis" },
    ],
    statWeights: { atk: 1.00, def: 1.00 },
    guaranteedKeywords: [],
    likelyKeywords: { "Loyauté": 0.55, "Commandement X": 0.55, "Bravoure": 0.50, "Bénédiction": 0.45, "Bouclier": 0.45, "Première Frappe": 0.45, "Tactique X": 0.35, "Provocation": 0.30, "Convocation X": 0.30 },
    forbiddenKeywords: ["Poison", "Corruption X", "Maléfice", "Pacte de sang", "Nécrophagie"],
    description: "Le vieux continent : honneur, acier, champions héroïques et leurs fiers alliés ailés — griffons, faucons, et les pégases et sphinx des Guerrières du Vent.",
    // Bestiaire ailé des Royaumes Libres : le griffon, monture noble et
    // frappeur loyal ; le faucon, éclaireur véloce mais fragile. Vol garanti
    // côté générateur (cf. generator.ts, même règle que les Aigles Géants).
    raceProfiles: {
      "Griffons": { statWeights: { atk: 1.25, def: 1.00 }, likelyKeywords: { "Vol": 0.90, "Première Frappe": 0.50, "Bravoure": 0.45, "Loyauté": 0.40, "Double Attaque": 0.35 } },
      "Faucons": { statWeights: { atk: 1.15, def: 0.65 }, likelyKeywords: { "Vol": 0.90, "Double Attaque": 0.60, "Traque": 0.55, "Esquive": 0.50, "Précision": 0.45, "Augure": 0.35 } },
      // Pégases et Sphinx : le bestiaire du mythe grec, rattaché aux SEULES
      // Guerrières du Vent. SANS statWeights, et c'est délibéré — arbitrage des
      // Nagas et des Tengu/Oni : « Humains » est partagée par les quatre factions,
      // donc la faction ne peut pas céder son corps (1.15/0.85), et la cascade
      // `factionStatW ?? raceStatW` choisissant un objet ENTIER, un gabarit posé ici
      // serait mort-né. (Griffons et Faucons en déclarent un parce qu'ils
      // précèdent les factions ; il ne vit plus que sur leurs cartes SANS faction.)
      //
      // La faction est une cavalerie légère d'archères — il vise, esquive, frappe le
      // premier. Aucun de ses six mots-clés ne reparaît ici (la faction gagnerait,
      // la ligne serait morte), et tout poids qui recoupe l'ombrelle d'alliance
      // la DÉPASSE (Loyauté 0.60 > 0.55, Bénédiction 0.50 > 0.45, Provocation
      // 0.40 > 0.30).
      //
      //  • PÉGASES — le coursier ailé : il VOLE (garanti par la liste en dur du
      //    générateur — un poids, relatif entre ~130 mots-clés, n'y suffit pas),
      //    fond du ciel sur une créature dès son arrivée (Raid), vit en harde
      //    (Loyauté), guérit (Bénédiction), et son sabot a fait jaillir
      //    l'Hippocrène, la source des Muses (Inspiration X).
      //  • SPHINX — la gardienne à énigmes : elle pose la question (Présage,
      //    littéralement « devinez la carte du sommet »), lit l'avenir
      //    (Divination), condamne qui échoue (Malédiction), défait les sortilèges
      //    (Contresort), barre le passage (Provocation, Ancré) et glace
      //    (Terreur). Pas de Vol : ailée dans le mythe, mais assise sur son
      //    rocher — le contrepoint immobile du pégase.
      "Pégases": { likelyKeywords: { "Vol": 0.90, "Loyauté": 0.60, "Raid": 0.55, "Bénédiction": 0.50, "Inspiration X": 0.40, "Piétinement": 0.35 } },
      "Sphinx": { likelyKeywords: { "Présage": 0.55, "Divination": 0.50, "Malédiction X": 0.50, "Contresort X": 0.45, "Provocation": 0.40, "Terreur X": 0.40, "Ancré": 0.35 } },
      // YÉTIS (2026-10-31) — le géant des neiges, rattaché au SEUL Royaume du
      // Nord. Même arbitrage que Pégases et Sphinx : SANS statWeights, la faction
      // garde son corps (1.15/0.90), qui sied déjà à une brute des cimes.
      // La faction razzie et conquiert ; le yéti est la MONTAGNE elle-même : il
      // glace sa proie (Paralysie), épouvante (Terreur — l'abominable homme
      // des neiges), écrase (Piétinement), s'enrage (Fureur), cicatrise sous sa
      // fourrure (Régénération X) et encaisse le froid (Résistance X). Aucun
      // mot-clé de la faction, et aucun recoupement avec l'ombrelle d'alliance.
      "Yétis": { likelyKeywords: { "Paralysie": 0.55, "Terreur X": 0.50, "Piétinement": 0.50, "Fureur": 0.45, "Régénération X": 0.40, "Résistance X": 0.35 } },
    },
    factionProfiles: {
      // Conquête X en tête : signature de la faction (compteur dépensé en découvertes
      // dans le deck ADVERSE).
      "Le Royaume du Nord": { statWeights: { atk: 1.15, def: 0.90 }, likelyKeywords: { "Conquête X": 0.65, "Bravoure": 0.50, "Raid": 0.50, "Première Frappe": 0.45, "Double Attaque": 0.40, "Pillage X": 0.35, "Combustion": 0.30, "Commandement X": 0.30 } },
      // Foi X en tête : c'est la signature de la faction (compteur dépensé en
      // découvertes dans le deck).
      "L'Ordre de l'Aube": { statWeights: { atk: 0.90, def: 1.20 }, likelyKeywords: { "Foi X": 0.65, "Bouclier": 0.60, "Bénédiction": 0.55, "Provocation": 0.50, "Résistance X": 0.50, "Première Frappe": 0.40, "Commandement X": 0.40, "Bravoure": 0.35 } },
      // GARDE ses statWeights alors qu'il héberge cinq races (Humains, Griffons,
      // Faucons, Pégases, Sphinx) — voir le profil des deux dernières plus haut.
      "Les Guerrières du Vent": { statWeights: { atk: 1.15, def: 0.85 }, likelyKeywords: { "Précision": 0.55, "Esquive": 0.55, "Traque": 0.50, "Première Frappe": 0.45, "Double Attaque": 0.45, "Bravoure": 0.40 } },
      "La Sublime Porte": { statWeights: { atk: 1.10, def: 1.05 }, likelyKeywords: { "Commandement X": 0.60, "Première Frappe": 0.50, "Combustion": 0.50, "Précision": 0.45, "Bravoure": 0.45, "Tactique X": 0.40, "Bouclier": 0.35 } },
    },
  },
  "Hommes-Bêtes": {
    displayName: "La Meute",
    color: "#7B5B3A", accent: "#CD853F", emoji: "🐺", bg: "#1a1008", alignment: "neutre",
    races: ["Hommes-Loups", "Hommes-Ours", "Hommes-Félins", "Centaures", "Mimis", "Hommes-Chiens", "Hommes-Renards", "Hommes-Cerfs", "Hommes-Singes", "Hommes-Poissons", "Hommes-Oiseaux", "Insectes"],
    factions: [
      { names: ["Les Seigneurs Fauves"], appliesTo: "Hommes-Félins" },
      { names: ["Les Enfants de la Lune"], appliesTo: "Hommes-Ours" },
      { names: ["Les Enfants de la Lune"], appliesTo: "Hommes-Loups" },
      { names: ["Le Pacte des Griffes"], appliesTo: "all" },
      { names: ["La Harde Sauvage"], appliesTo: "Centaures" },
      { names: ["La Harde Sauvage"], appliesTo: "Hommes-Cerfs" },
      { names: ["La Forêt Enchantée"], appliesTo: "Mimis" },
      // Insectes (2026-09-13) : l'essaim de la forêt enchantée, aux côtés des
      // Mimis. La faction GARDE ses statWeights (arbitrage des Ghoules : les Mimis
      // n'ont aucun profil de race, céder les renverrait à l'ombrelle) ; la
      // race ne porte qu'une table de pouvoirs — cf. raceProfiles.
      { names: ["La Forêt Enchantée"], appliesTo: "Insectes" },
    ],
    statWeights: { atk: 1.20, def: 1.00 },
    guaranteedKeywords: [],
    likelyKeywords: { "Traque": 0.65, "Fureur": 0.55, "Première Frappe": 0.45, "Régénération X": 0.40, "Bravoure": 0.40, "Combustion": 0.35, "Esquive": 0.35, "Persécution X": 0.30, "Augure": 0.30, "Vol": 0.20 },
    forbiddenKeywords: ["Armure", "Commandement X", "Invisible", "Ancré", "Canalisation", "Contresort X"],
    description: "Sauvages et féroces : attaquent vite, régénèrent, entrent en rage.",
    // Première (et seule) race de la Meute à porter un profil : l'alliance et
    // ses factions suffisaient jusqu'ici aux hommes-bêtes, qui partagent un corps.
    // L'insecte, lui, ne mord pas comme un loup : il empoisonne, pullule,
    // vole et se dérobe. AUCUN statWeights (la faction les garde) ; aucun pouvoir
    // de la faction n'est repris (le poids de faction gagne pouvoir par pouvoir, un
    // doublon serait une ligne morte) ; Vol et Esquive, présents à l'ombrelle
    // d'alliance, y sont DÉPASSÉS (0.20 → 0.45, 0.35 → 0.40), sinon la ligne
    // ne vaudrait rien.
    raceProfiles: {
      "Insectes": { likelyKeywords: { "Poison": 0.55, "Convocations multiples": 0.50, "Double Attaque": 0.45, "Vol": 0.45, "Esquive": 0.40, "Paralysie": 0.35 } },
    },
    factionProfiles: {
      "Les Seigneurs Fauves": { statWeights: { atk: 1.30, def: 0.85 }, likelyKeywords: { "Persécution X": 0.55, "Double Attaque": 0.50, "Traque": 0.50, "Bravoure": 0.45, "Première Frappe": 0.45, "Dégâts doublés": 0.40 } },
      "Les Enfants de la Lune": { statWeights: { atk: 1.25, def: 1.00 }, likelyKeywords: { "Lycanthropie X": 0.55, "Fureur": 0.50, "Traque": 0.45, "Régénération X": 0.40, "Résistance X": 0.40 } },
      "Le Pacte des Griffes": { statWeights: { atk: 1.15, def: 0.95 }, likelyKeywords: { "Sang mêlé": 0.60, "Solidarité X": 0.50, "Loyauté": 0.45, "Instinct de meute X": 0.45, "Bravoure": 0.40, "Traque": 0.40 } },
      "La Harde Sauvage": { statWeights: { atk: 1.20, def: 0.95 }, likelyKeywords: { "Double Attaque": 0.50, "Raid": 0.50, "Piétinement": 0.45, "Précision": 0.45, "Traque": 0.45, "Bravoure": 0.40 } },
      "La Forêt Enchantée": { statWeights: { atk: 0.85, def: 0.90 }, likelyKeywords: { "Loyauté": 0.55, "Combustion": 0.40, "Régénération X": 0.40, "Solidarité X": 0.40, "Bénédiction": 0.35 } },
    },
  },
  "Élémentaires": {
    displayName: "Les Primordiaux",
    color: "#E67E22", accent: "#F39C12", emoji: "🌀", bg: "#1a1008", alignment: "neutre",
    races: ["Élémentaire", "Ondins", "Sirènes", "Léviathans", "Cristallins", "Troglodytes", "Bêtes Chtoniennes", "Salamandres", "Sylphes", "Néphélides"],
    // Groupe transversal SCINDÉ le 2026-08-28 : tant qu'il portait `appliesTo:
    // "all"`, `getRacesForFaction` rendait TOUTES les races de l'alliance pour
    // CHAQUE faction — les trois races d'eau se seraient ouvertes au feu, à la terre
    // et à l'air en silence (le piège des Nagas). « Élémentaire » garde ses quatre
    // factions, les trois nouvelles n'ouvrent que l'eau. Contrepartie assumée et
    // identique à l'Empire du Milieu : sans race choisie, le sélecteur de faction de
    // cette alliance reste vide.
    factions: [
      { names: ["La Colère des Flammes", "Le Socle du Monde", "La Vague Sans Fin", "Le Souffle des Cimes"], appliesTo: "Élémentaire" },
      { names: ["La Vague Sans Fin"], appliesTo: "Ondins" },
      { names: ["La Vague Sans Fin"], appliesTo: "Sirènes" },
      { names: ["La Vague Sans Fin"], appliesTo: "Léviathans" },
      { names: ["Le Socle du Monde"], appliesTo: "Cristallins" },
      { names: ["Le Socle du Monde"], appliesTo: "Troglodytes" },
      { names: ["Le Socle du Monde"], appliesTo: "Bêtes Chtoniennes" },
      { names: ["La Colère des Flammes"], appliesTo: "Salamandres" },
      { names: ["Le Souffle des Cimes"], appliesTo: "Sylphes" },
      { names: ["Le Souffle des Cimes"], appliesTo: "Néphélides" },
    ],
    statWeights: { atk: 1.10, def: 1.10 },
    guaranteedKeywords: [],
    likelyKeywords: { "Fureur": 0.40, "Résistance X": 0.40, "Régénération X": 0.35, "Esquive": 0.35,
      "Canalisation": 0.45, "Permutation": 0.30, "Métamorphose": 0.35, "Mimique": 0.30, "Carnage X": 0.30 },
    forbiddenKeywords: ["Loyauté", "Commandement X", "Bouclier", "Pillage X"],
    description: "Forces primordiales de la nature. Chaque élément a son propre style de combat.",
    // The four elements are now factions of the single race "Élémentaire";
    // their distinct playstyles live in factionProfiles (consumed by the
    // generator). "Le Souffle des Cimes" was formerly the race "Air/Tempête".
    //
    // ARBITRAGE INVERSE des trois lots de la Nécropole : La Vague Sans Fin GARDE
    // ses `statWeights`, et les trois races d'eau n'en déclarent aucun.
    //
    // La raison est plus forte que le critère des Ghoules, et elle est propre à
    // cette alliance : « Élémentaire » appartient aux QUATRE factions, donc son corps
    // dépend légitimement de la faction choisi. Un profil de race ne sait pas exprimer
    // ça — il vaudrait pour les quatre à la fois. Céder aurait donc cassé quelque
    // chose des deux côtés : donner 0.90/1.10 à « Élémentaire » aurait attribué le
    // corps de l'EAU à un élémentaire SANS faction (aujourd'hui 1.10/1.10), et ne
    // rien lui donner aurait renvoyé l'élémentaire d'eau à cette même ombrelle.
    //
    // RÈGLE À RETENIR : une race partagée par plusieurs factions ne peut pas porter
    // de gabarit, donc une faction qui l'héberge ne peut jamais céder le sien.
    //
    // Le Léviathan n'y perd rien : `statTotal` vient du mana et de la rareté
    // (`mana*2+1`), les poids ne décident que du PARTAGE ATK/DEF. À 0.90/1.10 il
    // reste un colosse, simplement tourné vers l'encaissement.
    raceProfiles: {
      // Ondins : la phalange du récif — il tient la ligne et rend les coups.
      "Ondins": { likelyKeywords: { "Provocation": 0.55, "Première Frappe": 0.50, "Armure": 0.45, "Riposte X": 0.45, "Solidarité X": 0.40, "Précision": 0.35 } },
      // Sirènes : le chant qui commande. Canalisation monte à 0.55 pour DÉPASSER
      // l'ombrelle (0.45), sans quoi la ligne ne dirait rien.
      "Sirènes": { likelyKeywords: { "Domination X": 0.60, "Canalisation": 0.55, "Malédiction X": 0.50, "Contresort X": 0.45, "Augure": 0.40, "Ombre": 0.30 } },
      // Léviathans : le colosse des abysses. Fureur (0.40) et Carnage X (0.30)
      // doivent eux aussi dépasser l'ombrelle.
      "Léviathans": { likelyKeywords: { "Piétinement": 0.60, "Terreur X": 0.55, "Dévoration X": 0.50, "Fureur": 0.50, "Carnage X": 0.40, "Indestructible": 0.35 } },
      // Le Socle du Monde suit la MÊME règle que l'Eau, et pour la même raison :
      // il héberge « Élémentaire », donc il ne peut pas céder ses `statWeights`.
      // Les trois races partagent son corps 0.85/1.50 et se séparent aux pouvoirs.
      // Cristallins : le conduit et le miroir — Canalisation monte à 0.55 et
      // Permutation à 0.40 pour DÉPASSER l'ombrelle (0.45 et 0.30).
      "Cristallins": { likelyKeywords: { "Canalisation": 0.55, "Contresort X": 0.50, "Précision": 0.45, "Permutation": 0.40, "Première Frappe": 0.35, "Bénédiction": 0.30 } },
      // Troglodytes : ils vivent SOUS le monde — Creuser X lit le dessous du deck,
      // ce qu'aucune autre race du jeu ne fait.
      "Troglodytes": { likelyKeywords: { "Creuser X": 0.60, "Traque": 0.55, "Ombre": 0.50, "Invisible": 0.45, "Instinct de meute X": 0.40, "Double Attaque": 0.30 } },
      // Bêtes Chtoniennes : ce qui remonte de la roche. Fureur (0.40) et Carnage X
      // (0.30) doivent dépasser l'ombrelle.
      "Bêtes Chtoniennes": { likelyKeywords: { "Piétinement": 0.60, "Fureur": 0.55, "Terreur X": 0.50, "Convocation X": 0.50, "Carnage X": 0.45, "Persécution X": 0.35 } },
      // Salamandres : même règle encore une fois — La Colère des Flammes héberge
      // « Élémentaire », donc elle garde son corps 1.40/0.75 et la race n'en
      // déclare aucun. Son registre est celui de ce qui SURVIT au feu là où le
      // faction est celui de ce qui brûle : elle repousse, elle file, et elle brûle
      // qui la saisit. Régénération (0.35) et Esquive (0.35) doivent dépasser
      // l'ombrelle d'alliance pour valoir quelque chose.
      "Salamandres": { likelyKeywords: { "Régénération X": 0.55, "Double Attaque": 0.50, "Esquive": 0.45, "Riposte X": 0.40, "Première Frappe": 0.35, "Traque": 0.30 } },
      // Le Souffle des Cimes complète les quatre éléments, sur la même règle : il
      // héberge « Élémentaire », donc il garde son corps 1.15/0.85.
      // À NOTER : le générateur accorde le Vol GARANTI à tout ce qui porte cette faction
      // (`factionId === "Le Souffle des Cimes"`), donc les deux races volent sans
      // rien déclarer. Poser "Vol" dans leurs tables serait doublement mort — le
      // faction le porte déjà à 0.80, et la garantie court-circuite le tirage.
      // Sylphes : l'esprit de l'air, insaisissable et farceur — il se dérobe et
      // il échange. Permutation (0.30), Mimique (0.30) et Métamorphose (0.35)
      // doivent dépasser l'ombrelle.
      "Sylphes": { likelyKeywords: { "Invisible": 0.55, "Permutation": 0.50, "Mimique": 0.45, "Métamorphose": 0.40, "Contresort X": 0.35, "Précision": 0.30 } },
      // Néphélides : les nymphes des nuées — l'orage, pas la brise. Canalisation
      // (0.45) et Régénération (0.35) doivent dépasser l'ombrelle.
      "Néphélides": { likelyKeywords: { "Paralysie": 0.55, "Canalisation": 0.55, "Régénération X": 0.40, "Malédiction X": 0.40, "Bénédiction": 0.35 } },
    },
    factionProfiles: {
      "La Colère des Flammes": { statWeights: { atk: 1.40, def: 0.75 }, likelyKeywords: { "Fureur": 0.70, "Souffle de feu X": 0.60, "Sacrifice": 0.35, "Combustion": 0.50, "Carnage X": 0.40 } },
      "Le Socle du Monde": { statWeights: { atk: 0.85, def: 1.50 }, likelyKeywords: { "Provocation": 0.70, "Armure": 0.65, "Ancré": 0.60, "Résistance X": 0.55, "Indestructible": 0.30, "Riposte X": 0.45 } },
      "La Vague Sans Fin": { statWeights: { atk: 0.90, def: 1.10 }, likelyKeywords: { "Régénération X": 0.65, "Drain de vie": 0.55, "Esquive": 0.50, "Résistance X": 0.40, "Paralysie": 0.50, "Bénédiction": 0.35 } },
      "Le Souffle des Cimes": { statWeights: { atk: 1.15, def: 0.85 }, likelyKeywords: { "Vol": 0.80, "Traque": 0.65, "Double Attaque": 0.50, "Esquive": 0.45, "Première Frappe": 0.40, "Augure": 0.35 } },
    },
  },
  Mercenaires: {
    displayName: "Mercenaires",
    color: "#8B8B00", accent: "#D4D400", emoji: "💰", bg: "#1a1a08", alignment: "spéciale",
    races: ["Ogres", "Dragons", "Chiens", "Phoenix", "Anges", "Ours", "Loups", "Fauves", "Éléphants"],
    statWeights: { atk: 1.05, def: 1.05 },
    guaranteedKeywords: [],
    likelyKeywords: { "Traque": 0.40, "Première Frappe": 0.40, "Précision": 0.35, "Esquive": 0.30, "Bouclier": 0.25, "Fureur": 0.25, "Vol": 0.15,
      "Mimique": 0.40, "Métamorphose": 0.40, "Bravoure": 0.30, "Combustion": 0.25 },
    forbiddenKeywords: ["Commandement X", "Loyauté", "Domination X", "Corruption X"],
    description: "Soldats de fortune sans allégeance. Polyvalents et disponibles pour tous les decks.",
    raceProfiles: {
      "Ogres": { statWeights: { atk: 1.25, def: 1.10 }, likelyKeywords: { "Fureur": 0.50, "Provocation": 0.40, "Résistance X": 0.35, "Pillage X": 0.30 } },
      "Dragons": { statWeights: { atk: 1.40, def: 0.90 }, likelyKeywords: { "Vol": 0.90, "Souffle de feu X": 0.70, "Terreur X": 0.60, "Fureur": 0.50, "Indestructible": 0.40, "Transcendance": 0.35, "Vampirisme X": 0.25 } },
      "Chiens": { statWeights: { atk: 1.10, def: 0.80 }, likelyKeywords: { "Raid": 0.70, "Traque": 0.55, "Instinct de meute X": 0.60, "Loyauté": 0.50, "Esquive": 0.40, "Première Frappe": 0.30 } },
      "Phoenix": { statWeights: { atk: 1.20, def: 0.95 }, likelyKeywords: { "Vol": 0.80, "Résurrection": 0.70, "Souffle de feu X": 0.55, "Régénération X": 0.50, "Bouclier": 0.40, "Fureur": 0.30, "Cycle éternel": 0.45 } },
      "Anges": { statWeights: { atk: 1.10, def: 1.15 }, likelyKeywords: { "Vol": 0.85, "Bouclier": 0.60, "Bénédiction": 0.55, "Commandement X": 0.50, "Première Frappe": 0.45, "Drain de vie": 0.40, "Provocation": 0.35, "Résistance X": 0.30 } },
      "Ours": { statWeights: { atk: 1.20, def: 1.25 }, likelyKeywords: { "Provocation": 0.55, "Résistance X": 0.45, "Fureur": 0.40, "Régénération X": 0.35, "Lycanthropie X": 0.45 } },
      "Loups": { statWeights: { atk: 1.15, def: 0.90 }, likelyKeywords: { "Traque": 0.60, "Raid": 0.55, "Instinct de meute X": 0.50, "Esquive": 0.40, "Lycanthropie X": 0.45 } },
      "Fauves": { statWeights: { atk: 1.20, def: 0.95 }, likelyKeywords: { "Traque": 0.65, "Esquive": 0.55, "Première Frappe": 0.50, "Précision": 0.45, "Bravoure": 0.40, "Raid": 0.30, "Invisible": 0.25 } },
    },
  },
  // UNIVERSEL (2026-12-24) : pas une alliance mais un RÉSERVOIR sans alliance —
  // actions et objets seulement, jamais d'unité — que tout deck peut utiliser,
  // sans quota ni alignement (cf. ALLIANCE_UNIVERSELLE, estAllianceTransverse).
  // Entrée de ALLIANCES pour hériter de la forge, de la validation, des viviers
  // et de l'affichage ; alignement « spéciale » pour rester hors des pages de
  // alliances, de l'inscription et de la boutique, comme les Mercenaires.
  Universel: {
    displayName: "Universel",
    color: "#5d6d7e", accent: "#d5dde5", emoji: "⚗️", bg: "#12161b", alignment: "spéciale",
    races: ["Potions"],
    statWeights: { atk: 1, def: 1 },
    guaranteedKeywords: [],
    likelyKeywords: {},
    forbiddenKeywords: ["Commandement X", "Loyauté", "Domination X", "Corruption X"],
    description: "Objets et potions sans allégeance : tout deck peut y puiser.",
    raceProfiles: {
      // Potions (2026-12-19) : la seule race d'ACTIONS. Chaque carte est l'effet
      // d'une potion magique — on ne la génère jamais en Unité (cf.
      // RACES_ACTIONS_SEULEMENT), d'où ni `statWeights` ni `likelyKeywords`.
      //
      // Quatre registres : le soin (Guérison, Bénédiction, Renforcement), le
      // poison et les maléfices (Affaiblissement, Peste, Poison, Malédiction),
      // la transformation (Silence qui dissout, Entrave qui pétrifie, Afflux,
      // la potion de mana) et la fiole qui éclate (Déferlement, Tempête). Aucun
      // sort de métamorphose n'est tirable par le générateur : Mimique et
      // Métamorphose restent à poser à la main dans la forge.
      "Potions": { actionKeywords: {
        "Guérison X": 0.60, "Bénédiction": 0.55, "Renforcement +X/+Y": 0.55,
        "Affaiblissement -X/-Y": 0.50, "Peste": 0.40, "Poison": 0.40, "Malédiction X": 0.35,
        "Silence": 0.40, "Entrave X": 0.35, "Afflux X": 0.40,
        "Déferlement X": 0.50, "Tempête X": 0.45,
      } },
    },
  },
  "Morts-Vivants": {
    displayName: "La Nécropole",
    color: "#6c3483", accent: "#a29bfe", emoji: "💀", bg: "#1a0a2a", alignment: "maléfique",
    races: ["Squelettes", "Zombies", "Ghoules", "Spectres", "Vampires", "Lich", "Banshees", "Homuncules de Sang", "Gargouilles", "Dhampirs", "Chiroptères", "Momies", "Chimères nécrotiques", "Vermines mortuaires", "Poltergeists", "Dullahans", "Sluaghs"],
    factions: [
      { names: ["Les Rangs Silencieux"], appliesTo: "Squelettes" },
      { names: ["Les Rangs Silencieux"], appliesTo: "Zombies" },
      { names: ["Les Rangs Silencieux"], appliesTo: "Ghoules" },
      { names: ["Le Voile Hurlant"], appliesTo: "Spectres" },
      { names: ["Le Voile Hurlant"], appliesTo: "Banshees" },
      { names: ["Le Voile Hurlant"], appliesTo: "Poltergeists" },
      { names: ["Le Voile Hurlant"], appliesTo: "Dullahans" },
      { names: ["Le Voile Hurlant"], appliesTo: "Sluaghs" },
      { names: ["La Cour Écarlate"], appliesTo: "Vampires" },
      { names: ["La Cour Écarlate"], appliesTo: "Homuncules de Sang" },
      { names: ["La Cour Écarlate"], appliesTo: "Gargouilles" },
      { names: ["La Cour Écarlate"], appliesTo: "Dhampirs" },
      { names: ["La Cour Écarlate"], appliesTo: "Chiroptères" },
      { names: ["Le Cénacle Nécromant"], appliesTo: "Lich" },
      { names: ["Le Cénacle Nécromant"], appliesTo: "Momies" },
      { names: ["Le Cénacle Nécromant"], appliesTo: "Chimères nécrotiques" },
      { names: ["Le Cénacle Nécromant"], appliesTo: "Vermines mortuaires" },
    ],
    statWeights: { atk: 1.05, def: 0.95 },
    guaranteedKeywords: [],
    likelyKeywords: { "Poison": 0.65, "Drain de vie": 0.60, "Nécrophagie": 0.55, "Terreur X": 0.55, "Rappel X": 0.55, "Exhumation X": 0.55, "Maléfice": 0.50, "Ombre du passé": 0.50, "Profanation X": 0.50, "Vampirisme X": 0.50, "Régénération X": 0.45, "Héritage du cimetière": 0.45, "Résurrection": 0.40, "Pacte de sang": 0.40, "Convocation X": 0.40, "Liaison de vie": 0.35, "Corruption X": 0.30, "Domination X": 0.30, "Vol": 0.15 },
    forbiddenKeywords: ["Loyauté", "Commandement X", "Bouclier", "Bénédiction", "Bravoure"],
    description: "Insatiables et corrompus : résurrection, drain de vie et magie du cimetière.",
    // La Cour Écarlate héberge CINQ races (la faction le plus peuplé du jeu) : elle
    // a donc cédé ses `statWeights` (cf. les Premiers Géants), et sa
    // table de mots-clés a été ramenée au NOYAU commun aux cinq — le sang. Tout
    // ce qui n'appartenait qu'aux Vampires (Double Attaque, Régénération, Terreur,
    // Vol) est redescendu sur leur profil de race, à l'identique : sans quoi le
    // faction aurait plafonné le Vol des Chiroptères et des Gargouilles à 0.30, le
    // poids de faction gagnant mot-clé par mot-clé.
    raceProfiles: {
      // Ghoules : AUCUN `statWeights`, et c'est l'arbitrage inverse de celui de
      // la Cour Écarlate juste en dessous — celui des Nagas. Les Rangs Silencieux
      // déclarent les leurs (1.00/0.90) : un gabarit posé ici serait mort-né, la
      // cascade choisissant un objet entier. Le corps est donc partagé avec les
      // Squelettes et les Zombies, et c'est la table de pouvoirs — qui, elle, se
      // comble pouvoir par pouvoir — qui porte la différence. Nécrophagie, la
      // signature évidente de la goule, est déjà le premier poids de la faction : elle
      // lui vient de là, et la re-déclarer ici en ferait une ligne morte.
      "Ghoules": { likelyKeywords: { "Double Attaque": 0.55, "Paralysie": 0.50, "Dévoration X": 0.45, "Fureur": 0.45, "Traque": 0.40, "Persécution X": 0.35, "Carnage X": 0.30 } },
      // Vampires : reprise EXACTE des lignes retirées de la faction, pour que la
      // génération d'un Vampire de la Cour Écarlate reste identique au bit près.
      "Vampires": { statWeights: { atk: 1.25, def: 0.90 }, likelyKeywords: { "Double Attaque": 0.45, "Régénération X": 0.45, "Terreur X": 0.35, "Vol": 0.30 } },
      "Homuncules de Sang": { statWeights: { atk: 1.10, def: 0.80 }, likelyKeywords: { "Sacrifice": 0.55, "Catalyse": 0.45, "Liaison de vie": 0.45, "Solidarité X": 0.40, "Corruption X": 0.35 } },
      "Gargouilles": { statWeights: { atk: 0.95, def: 1.35 }, likelyKeywords: { "Armure": 0.65, "Ancré": 0.55, "Provocation": 0.55, "Résistance X": 0.50, "Riposte X": 0.45, "Vol": 0.40, "Indestructible": 0.25 } },
      "Dhampirs": { statWeights: { atk: 1.20, def: 1.00 }, likelyKeywords: { "Traque": 0.60, "Première Frappe": 0.55, "Précision": 0.50, "Sang mêlé": 0.50, "Esquive": 0.45, "Dégâts doublés": 0.35 } },
      "Chiroptères": { statWeights: { atk: 1.15, def: 0.70 }, likelyKeywords: { "Vol": 0.90, "Esquive": 0.55, "Traque": 0.50, "Convocation X": 0.50, "Instinct de meute X": 0.45, "Double Attaque": 0.40 } },
      // Lich : reprise EXACTE de ce que le Cénacle a cédé, pour qu'une liche du
      // faction se génère à l'identique. Seule dérive assumée, la même que pour les
      // Vampires : une liche SANS faction quitte l'ombrelle d'alliance (1.05/0.95)
      // pour son vrai corps de nécromancienne.
      "Lich": { statWeights: { atk: 0.85, def: 1.00 }, likelyKeywords: { "Savant": 0.45, "Canalisation": 0.45, "Divination": 0.35 } },
      // Momies : le corps le plus dur de la Nécropole après la gargouille, mais
      // sans ses ailes — elle avance et ne tombe pas. Malédiction, absente de
      // l'ombrelle qui ne connaît que Maléfice, porte le tombeau violé.
      // Paralysie lui irait, mais elle reste RÉSERVÉE à la Ghoule : c'est un des
      // trois verbes qui la distinguent (courir, figer, dévorer), et un test le
      // verrouille pour toute la Nécropole.
      "Momies": { statWeights: { atk: 0.90, def: 1.25 }, likelyKeywords: { "Armure": 0.60, "Malédiction X": 0.55, "Résistance X": 0.50, "Provocation": 0.45, "Ancré": 0.45, "Indestructible": 0.30 } },
      // Chimères nécrotiques : cousues de plusieurs cadavres, donc le seul gros
      // frappeur de la faction. Régénération monte à 0.55 pour DÉPASSER l'ombrelle
      // (0.45), sans quoi la ligne ne dirait rien. Sang mêlé est le seul clin
      // d'œil littéral du lot : elle gagne à ce que la table soit dépareillée.
      "Chimères nécrotiques": { statWeights: { atk: 1.30, def: 1.05 }, likelyKeywords: { "Fureur": 0.60, "Régénération X": 0.55, "Dégâts doublés": 0.50, "Carnage X": 0.45, "Persécution X": 0.40, "Sang mêlé": 0.35 } },
      // Vermines mortuaires : la nuée. Corps le plus fragile de la faction, et trois
      // poids qui doivent DÉPASSER l'ombrelle pour exister — Poison (0.65),
      // Nécrophagie (0.55) et Convocation X (0.40) y figurent déjà.
      "Vermines mortuaires": { statWeights: { atk: 0.95, def: 0.70 }, likelyKeywords: { "Poison": 0.70, "Instinct de meute X": 0.65, "Nécrophagie": 0.60, "Convocation X": 0.55, "Double Attaque": 0.45, "Esquive": 0.45, "Traque": 0.35 } },
      // Spectres et Banshees : reprise EXACTE de ce que Le Voile Hurlant a cédé —
      // gabarit ET paquet incorporel. Les deux tables sont volontairement
      // identiques : elles ne font que rendre explicite ce que les deux races
      // héritaient déjà de la faction. Les différencier est possible désormais, mais
      // c'est un autre sujet que l'arrivée des trois nouvelles.
      "Spectres": { statWeights: { atk: 1.05, def: 0.75 }, likelyKeywords: { "Ombre": 0.55, "Invisible": 0.50, "Esquive": 0.50 } },
      "Banshees": { statWeights: { atk: 1.05, def: 0.75 }, likelyKeywords: { "Ombre": 0.55, "Invisible": 0.50, "Esquive": 0.50 } },
      // Poltergeists : il ne combat pas, il harcèle — le corps le plus faible du
      // faction, et un registre d'objets projetés (Douleur X, Pillage X, Carnage X)
      // qu'aucune autre race de la Nécropole ne joue.
      "Poltergeists": { statWeights: { atk: 0.90, def: 0.70 }, likelyKeywords: { "Invisible": 0.55, "Esquive": 0.50, "Pillage X": 0.45, "Ombre": 0.40, "Carnage X": 0.35 } },
      // Dullahans : le seul corps solide de la faction, et la raison du don. Son
      // registre est celui de l'exécuteur monté — il n'a délibérément NI Ombre NI
      // Invisible : on le voit venir, c'est tout l'effroi.
      "Dullahans": { statWeights: { atk: 1.35, def: 0.85 }, likelyKeywords: { "Touché mortel": 0.60, "Première Frappe": 0.55, "Double Attaque": 0.50, "Précision": 0.45, "Raid": 0.40, "Persécution X": 0.35 } },
      // Sluaghs : la horde volante des morts sans repos. Trois poids doivent
      // DÉPASSER l'ombrelle pour exister — Vol (0.15), Rappel (0.55) et
      // Convocation X (0.40) y figurent déjà.
      "Sluaghs": { statWeights: { atk: 1.10, def: 0.65 }, likelyKeywords: { "Vol": 0.80, "Instinct de meute X": 0.60, "Rappel X": 0.60, "Convocation X": 0.55, "Esquive": 0.45, "Ombre": 0.35 } },
    },
    factionProfiles: {
      "Les Rangs Silencieux": { statWeights: { atk: 1.00, def: 0.90 }, likelyKeywords: { "Nécrophagie": 0.55, "Exhumation X": 0.55, "Rappel X": 0.50, "Convocation X": 0.50, "Poison": 0.40, "Sacrifice": 0.35, "Pacte de sang": 0.35 } },
      // Le Voile Hurlant passe de DEUX à CINQ races et cède ses `statWeights`
      // (quatrième faction du jeu). Le Dullahan est la raison : cavalier décapiteur,
      // c'est le seul corps SOLIDE d'une faction d'intangibles, et 1.05/0.75 en
      // aurait fait un feu follet. Spectres et Banshees reçoivent donc chacun une
      // copie exacte du gabarit cédé (cf. Lich et les Vampires).
      // Dégraissage PARTIEL, et c'est délibéré : seul le paquet INCORPOREL
      // (Ombre, Invisible, Esquive) redescend sur les races, parce qu'un cavalier
      // sans tête n'est ni invisible ni insaisissable. Terreur, Maléfice,
      // Malédiction et Paralysie RESTENT à la faction : ce sont les quatre traits du
      // présage de mort, que le Dullahan porte autant que la Banshee. Garder
      // Paralysie ici évite en prime de la faire apparaître dans un profil de
      // RACE, où un test la réserve à la Ghoule pour toute la Nécropole.
      "Le Voile Hurlant": { likelyKeywords: { "Terreur X": 0.60, "Maléfice": 0.45, "Malédiction X": 0.40, "Paralysie": 0.35 } },
      // Pas de `statWeights` : chacune de ses cinq races porte le sien (cf. le
      // commentaire ci-dessus). Ne PAS les remettre — la cascade choisit un
      // objet entier et les quatre nouvelles races redeviendraient mort-nées.
      "La Cour Écarlate": { likelyKeywords: { "Drain de vie": 0.60, "Vampirisme X": 0.55, "Pacte de sang": 0.40 } },
      // Le Cénacle passe de UNE à QUATRE races et cède à son tour ses
      // `statWeights` (troisième faction du jeu à le faire, après le Faction des
      // Premiers Géants et La Cour Écarlate) : une momie, une chimère et une
      // vermine ne peuvent pas partager le corps d'une liche. Le critère des
      // Ghoules — « les races en place ont-elles un profil ? » — se règle ici en
      // DONNANT un profil à Lich, recopié au bit près depuis cette ligne.
      // Sa table est ramenée au noyau NÉCROMANTIQUE commun aux quatre ; ce qui
      // n'appartenait qu'à la liche (Savant, Canalisation, Divination) est
      // redescendu sur son profil de race, à l'identique — sans quoi la faction
      // ferait de la vermine une érudite, le poids de faction gagnant mot par mot.
      "Le Cénacle Nécromant": { likelyKeywords: { "Héritage du cimetière": 0.55, "Résurrection": 0.50, "Ombre du passé": 0.50, "Domination X": 0.40 } },
    },
  },
  "LegionsDechues": {
    displayName: "Les Légions Déchues",
    color: "#4A0E4E", accent: "#9B59B6", emoji: "🔮", bg: "#150520", alignment: "maléfique",
    races: ["Elfes Corrompus", "Araignées Géantes", "Démons", "Rejetons du Néant", "Bêtes Abyssales", "Orcs", "Gobelins", "Trolls", "Vargs", "Humains"],
    factions: [
      { names: ["Les Cohortes Sanglantes"], appliesTo: "Orcs" },
      { names: ["Les Cohortes Sanglantes"], appliesTo: "Gobelins" },
      { names: ["Les Cohortes Sanglantes"], appliesTo: "Trolls" },
      { names: ["Les Cohortes Sanglantes"], appliesTo: "Vargs" },
      { names: ["Les Princes des Abîmes"], appliesTo: "Démons" },
      // Ce qui suit la cour démoniaque : rattachés aux SEULS Princes des Abîmes.
      { names: ["Les Princes des Abîmes"], appliesTo: "Rejetons du Néant" },
      { names: ["Les Princes des Abîmes"], appliesTo: "Bêtes Abyssales" },
      { names: ["La Forêt Maudite"], appliesTo: "Elfes Corrompus" },
      { names: ["La Forêt Maudite"], appliesTo: "Araignées Géantes" },
      // Les humains passés aux Légions : l'ancienne race « Guerriers du Chaos »,
      // fondue dans « Humains » le 2026-12-28.
      { names: ["La Garde Damnée"], appliesTo: "Humains" },
    ],
    statWeights: { atk: 1.15, def: 0.90 },
    guaranteedKeywords: [],
    likelyKeywords: { "Fureur": 0.50, "Traque": 0.50, "Poison": 0.45, "Sacrifice": 0.45, "Terreur X": 0.45, "Invisible": 0.40, "Ombre": 0.40, "Malédiction X": 0.40, "Pillage X": 0.40, "Persécution X": 0.40, "Carnage X": 0.35, "Maléfice": 0.35, "Pacte de sang": 0.35, "Drain de vie": 0.35, "Corruption X": 0.30, "Convocation X": 0.30, "Domination X": 0.30, "Vol": 0.20 },
    forbiddenKeywords: ["Loyauté", "Commandement X", "Bouclier", "Bénédiction", "Bravoure"],
    description: "Toutes les forces du Chaos unies : horde organisée, cour démoniaque, corrompus du poison et élite déchue.",
    raceProfiles: {
      "Démons": { statWeights: { atk: 1.35, def: 0.80 }, likelyKeywords: { "Fureur": 0.65, "Sacrifice": 0.55, "Terreur X": 0.50, "Ombre": 0.45, "Vol": 0.30, "Carnage X": 0.40, "Persécution X": 0.45 } },
      "Araignées Géantes": { statWeights: { atk: 1.10, def: 0.90 }, likelyKeywords: { "Poison": 0.75, "Esquive": 0.50, "Invisible": 0.45 } },
      // REJETONS DU NÉANT et BÊTES ABYSSALES (2026-12-01) — les deux autres
      // peuples des Princes des Abîmes, qui passe de 1 à 3 races. Même arbitrage
      // que les Yétis : SANS statWeights, la faction garde son corps (1.35/0.80).
      // Aucun pouvoir de la faction ni de l'ombrelle d'alliance : c'est la table qui
      // les distingue du Démon (fureur, sacrifice, terreur).
      //   · Rejeton du Néant — un lambeau de vide : insaisissable (Éthérée,
      //     Esquive), il se scinde (Dédoublement), efface ce qu'il touche
      //     (Silence), ronge les morts (Profanation X, Nécrophagie).
      //   · Bête Abyssale — la masse de la fosse : elle écrase (Piétinement),
      //     engloutit (Dévoration), se referme (Régénération X), encaisse
      //     (Résistance X), chasse en meute (Instinct de meute X) et frappe
      //     deux fois (Dégâts doublés).
      "Rejetons du Néant": { likelyKeywords: { "Éthérée": 0.55, "Esquive": 0.50, "Dédoublement": 0.45, "Profanation X": 0.45, "Silence": 0.40, "Nécrophagie": 0.35 } },
      "Bêtes Abyssales": { likelyKeywords: { "Piétinement": 0.60, "Dévoration X": 0.50, "Régénération X": 0.45, "Résistance X": 0.40, "Instinct de meute X": 0.40, "Dégâts doublés": 0.35 } },
    },
    factionProfiles: {
      "Les Cohortes Sanglantes": { statWeights: { atk: 1.25, def: 0.90 }, likelyKeywords: { "Traque": 0.55, "Entrainement X": 0.50, "Fureur": 0.45, "Catalyse": 0.45, "Convocation X": 0.40, "Entraide (Race)": 0.40, "Régénération X": 0.35, "Provocation": 0.35, "Double Attaque": 0.35, "Sacrifice": 0.30 } },
      "Les Princes des Abîmes": { statWeights: { atk: 1.35, def: 0.80 }, likelyKeywords: { "Fureur": 0.65, "Sacrifice": 0.55, "Terreur X": 0.50, "Persécution X": 0.45, "Pacte de sang": 0.40, "Carnage X": 0.40, "Vol": 0.30 } },
      "La Forêt Maudite": { statWeights: { atk: 1.10, def: 0.90 }, likelyKeywords: { "Poison": 0.65, "Invisible": 0.55, "Ombre": 0.50, "Malédiction X": 0.50, "Esquive": 0.45, "Drain de vie": 0.40 } },
      "La Garde Damnée": { statWeights: { atk: 1.10, def: 1.15 }, likelyKeywords: { "Armure": 0.60, "Résistance X": 0.55, "Fureur": 0.45, "Provocation": 0.45, "Maléfice": 0.40, "Riposte X": 0.40 } },
    },
    factionRaceBands: {
      "Les Cohortes Sanglantes": [
        { maxMana: 2, races: [{ race: "Gobelins", weight: 1 }] },
        { maxMana: 5, races: [{ race: "Orcs", weight: 0.7 }, { race: "Vargs", weight: 0.3 }] },
        { maxMana: null, races: [{ race: "Trolls", weight: 1 }] },
      ],
    },
  },
};

// Reverse map race → alliance id, derived from ALLIANCES. Each race lives in
// exactly one alliance so the lookup is unambiguous. Used for tokens, where
// the canonical alliance is implied by the chosen race rather than carried
// as a separate stored field.
const RACE_TO_ALLIANCE: Record<string, string> = (() => {
  const out: Record<string, string> = {};
  for (const [allianceId, def] of Object.entries(ALLIANCES)) {
    for (const race of def.races) out[race] = allianceId;
  }
  // Une race déclarée par plusieurs alliances revient à celle qui porte son
  // nom : « Humains » est partagée par quatre alliances, son alliance
  // d'origine reste les Royaumes Libres (id `Humains`), quel que soit l'ordre
  // de déclaration.
  for (const race of Object.keys(out)) if (ALLIANCES[race]?.races.includes(race)) out[race] = race;
  return out;
})();

export function getAllianceForRace(race: string | null | undefined): string | null {
  if (!race) return null;
  return RACE_TO_ALLIANCE[race] ?? null;
}

// Every faction name a alliance declares, across all of its faction groups (hence
// across all races). Use for validation and "show every faction" surfaces.
export function getAllFactionNames(allianceId: string | null | undefined): string[] {
  if (!allianceId) return [];
  const groups = ALLIANCES[allianceId]?.factions;
  if (!groups) return [];
  return [...new Set(groups.flatMap((g) => g.names))];
}

// Faction names applicable to a given race within a alliance. A faction group applies
// when its `appliesTo` is "all" (or empty), or matches the race. With a
// null/empty race, only the transversal ("all") groups apply.
export function getFactionNamesForRace(
  allianceId: string | null | undefined,
  race: string | null | undefined,
): string[] {
  if (!allianceId) return [];
  const def = ALLIANCES[allianceId];
  const groups = def?.factions;
  if (!groups) return [];
  // Race libre (ex. Aigles Géants) : accède à TOUS les factions de l'alliance,
  // quelle que soit la contrainte `appliesTo`.
  if (race && (def?.freeRaces?.includes(race) || RACES_SANS_ALLIANCE.includes(race))) return getAllFactionNames(allianceId);
  const out = new Set<string>();
  for (const g of groups) {
    if (g.appliesTo === "all" || !g.appliesTo || (race && g.appliesTo === race)) {
      for (const n of g.names) out.add(n);
    }
  }
  return [...out];
}

// Races déclarées d'une alliance, dans l'ordre (principales d'abord). Pour
// l'affichage : libellés de filtre « Alliance (Race1, Race2…) ».
export function getRacesForAlliance(allianceId: string | null | undefined): string[] {
  if (!allianceId) return [];
  return ALLIANCES[allianceId]?.races ?? [];
}

/** Races ASSIGNABLES à une carte de cette alliance : les siennes, plus le pool
 *  NEUTRE des Mercenaires (Géants, Ogres, Dragons, Chiens, Phoenix, Anges,
 *  Ours, Loups, Fauves) — des races d'usage transverse, déjà employées hors
 *  Mercenaires (ex. Fauves sur une carte de l'Empire du Milieu).
 *
 *  Sans ce pool, une race d'une AUTRE alliance n'était proposée que si une carte
 *  l'utilisait déjà : la toute première carte d'une telle race ne pouvait donc
 *  jamais être créée depuis l'éditeur (« Chiens », déclarée mais portée par
 *  zéro carte, restait invisible). Sans alliance, on retombe sur toutes les races. */
export function getAssignableRaces(allianceId: string | null | undefined): string[] {
  const neutral = ALLIANCES_TRANSVERSES.flatMap((f) => ALLIANCES[f]?.races ?? []);
  if (!allianceId || !ALLIANCES[allianceId]) return getAllRaces();
  return [...new Set([...(ALLIANCES[allianceId]?.races ?? []), ...neutral, ...RACES_TRANSVERSES, ...RACES_SANS_ALLIANCE])];
}

/** Races SANS ALLIANCE d'origine : assignables à une carte de N'IMPORTE quelle
 *  alliance et accueillies par tous ses factions (comme une race libre), mais
 *  absentes de `ALLIANCES[*].races` — le générateur, qui tire dans ces listes,
 *  ne les produit donc jamais : elles ne s'attribuent qu'à la main (forge,
 *  éditeur). Bâtiments (2026-09-27) : portes, murailles, tours… */
export const RACES_SANS_ALLIANCE: readonly string[] = ["Bâtiments"];

/** Races dont le générateur ne fait QUE des Actions (jamais d'Unité). Potions
 *  (2026-12-19) : chaque carte symbolise l'effet d'une potion magique. La forge
 *  reste libre : un auteur peut poser la race à la main sur un autre type. */
export const RACES_ACTIONS_SEULEMENT: readonly string[] = ["Potions"];

/** La carte compte-t-elle dans la limite de Mercenaires du deck ? */
export function compteCommeMercenaire(card: { alliance?: string | null }): boolean {
  return card.alliance === "Mercenaires";
}

/** UNIVERSEL : le réservoir sans alliance (actions et objets), jouable par tout
 *  deck sans quota ni alignement. */
export const ALLIANCE_UNIVERSELLE = "Universel";

/** Alliances TRANSVERSES : elles ne sont l'alliance d'aucun deck ni d'aucun
 *  héros, ne s'achètent pas, et leurs cartes s'ajoutent à n'importe quel deck.
 *  Mercenaires (4 par deck, alignement par carte) et Universel (sans limite ni
 *  alignement). */
export const ALLIANCES_TRANSVERSES: readonly string[] = ["Mercenaires", ALLIANCE_UNIVERSELLE];
export function estAllianceTransverse(alliance: string | null | undefined): boolean {
  return !!alliance && ALLIANCES_TRANSVERSES.includes(alliance);
}

/** TOUTES les races connues : celles des alliances, plus les races sans alliance.
 *  Source unique des listes « toutes les races » (filtres, sélecteurs). */
export function getAllRaces(): string[] {
  return [...new Set([...Object.values(ALLIANCES).flatMap((f) => f.races), ...RACES_SANS_ALLIANCE])];
}

/** Races TRANSVERSES : déclarées dans UNE alliance d'origine (profil, factions,
 *  icône), mais assignables à une carte de N'IMPORTE quelle alliance depuis
 *  l'éditeur — comme le pool neutre des Mercenaires, sans en être. Insectes
 *  (2026-09-13) : un essaim n'a pas de patrie, une alliance morte-vivante ou
 *  chaotique doit pouvoir en aligner. Hors de son alliance d'origine, la race
 *  n'ouvre que les factions `appliesTo: "all"` de l'alliance hôte, et son profil
 *  de pouvoirs est repris via RACE_PROFILES_TRANSVERSES (cf. generator). */
export const RACES_TRANSVERSES: readonly string[] = ["Insectes"];

/** Profil de pouvoirs d'une race transverse, servi par le générateur quand la
 *  alliance hôte n'en déclare pas pour elle (toutes sauf l'alliance d'origine).
 *  Source unique : la table de l'alliance d'origine. */
export function getTransverseRaceProfile(race: string | null | undefined): { statWeights?: { atk: number; def: number }; likelyKeywords?: Record<string, number> } | undefined {
  if (!race || !RACES_TRANSVERSES.includes(race)) return undefined;
  const home = getAllianceForRace(race);
  return home ? ALLIANCES[home]?.raceProfiles?.[race] : undefined;
}

// Races « principales » d'une faction, pour l'affichage. Les noms de faction étant
// uniques, on cherche la faction dans toutes les alliances :
//   - faction à bandes de mana (factionRaceBands) → les races de ses bandes ;
//   - groupe `appliesTo: "all"` (faction transversal) → toutes les races de l'alliance ;
//   - sinon → la/les race(s) ciblée(s) par les `appliesTo` correspondants.
export function getRacesForFaction(factionId: string | null | undefined): string[] {
  if (!factionId) return [];
  for (const def of Object.values(ALLIANCES)) {
    const bands = def.factionRaceBands?.[factionId];
    if (bands && bands.length) {
      return [...new Set(bands.flatMap((b) => b.races.map((r) => r.race)))];
    }
    const groups = (def.factions ?? []).filter((g) => g.names.includes(factionId));
    if (groups.length === 0) continue;
    const out = new Set<string>();
    for (const g of groups) {
      if (g.appliesTo === "all" || !g.appliesTo) def.races.forEach((r) => out.add(r));
      else out.add(g.appliesTo);
    }
    return [...out];
  }
  return [];
}

// Race RÉELLEMENT stockée d'une carte de `faction` selon son coût en `mana`, pour
// les factions « à sous-races » (cf. ALLIANCES[].factionRaceBands). Les bandes sont
// évaluées par mana croissant ; la race est tirée de façon pondérée dans la
// bande retenue (Math.random — la génération de cartes n'est pas semée).
// Renvoie null si la faction n'a pas de bandes (race choisie normalement ailleurs).
export function deriveRaceForFaction(
  allianceId: string | null | undefined,
  factionId: string | null | undefined,
  mana: number,
): string | null {
  if (!allianceId || !factionId) return null;
  const bands = ALLIANCES[allianceId]?.factionRaceBands?.[factionId];
  if (!bands || bands.length === 0) return null;
  const band =
    bands.find((b) => b.maxMana === null || mana <= b.maxMana) ?? bands[bands.length - 1];
  if (!band || band.races.length === 0) return null;
  if (band.races.length === 1) return band.races[0].race;
  const total = band.races.reduce((s, r) => s + r.weight, 0);
  let r = Math.random() * total;
  for (const rc of band.races) {
    r -= rc.weight;
    if (r <= 0) return rc.race;
  }
  return band.races[band.races.length - 1].race;
}

// Human-readable alliance label. Internal ids (e.g. "Elfes") stay stable in code
// and DB; this maps them to the player-facing name (e.g. "L'Alliance Céleste").
// Falls back to the raw value for ids not in ALLIANCES.
//
// i18n : avec un traducteur `t` (SafeT), tente `vocab.alliances.{id}.displayName`
// puis retombe sur le `displayName` FR source. Sans `t` (moteur / SSR sans
// provider), renvoie le FR — tout le code existant compile inchangé.
export function getAllianceDisplayName(
  alliance: string | null | undefined,
  t?: SafeT,
): string {
  if (!alliance) return "";
  return (
    t?.(`vocab.alliances.${alliance}.displayName`) ??
    ALLIANCES[alliance]?.displayName ??
    alliance
  );
}

// Libellé de rareté localisé, keyé par l'id de rareté (qui reste la chaîne FR,
// ex. "Commune", stable en DB). Fallback FR via RARITY_MAP.
export function getRarityLabel(
  rarity: string | null | undefined,
  t?: SafeT,
): string {
  if (!rarity) return "";
  return t?.(`vocab.rarities.${rarity}`) ?? RARITY_MAP[rarity]?.label ?? rarity;
}

/** Noms de faction AFFICHÉS qui diffèrent de l'id stocké. Vide aujourd'hui : les
 *  deux exceptions d'origine (« Clan des… ») ont vu leur id renommé en base fin
 *  2026-12. Le mécanisme reste, pour rebaptiser une faction à l'écran sans
 *  migration. Source du repli FR de `getFactionName` et de `vocab.factions.*`
 *  (scripts/generate-vocab-fr.mjs). */
export const FACTION_DISPLAY_FR: Record<string, string> = {};

// Nom de faction localisé. Les ids de faction restent les chaînes FR (ex. "Montagnes"),
// stables en DB ; seul l'affichage est traduit.
export function getFactionName(
  faction: string | null | undefined,
  t?: SafeT,
): string {
  if (!faction) return "";
  return t?.(`vocab.factions.${faction}`) ?? FACTION_DISPLAY_FR[faction] ?? faction;
}

// Nom de race localisé (identité FR = valeur data). Fallback : la valeur brute.
export function getRaceName(
  race: string | null | undefined,
  t?: SafeT,
): string {
  if (!race) return "";
  return t?.(`vocab.races.${race}`) ?? race;
}

// Libellé d'alignement localisé (id moteur stable). Fallback : le libellé FR
// déclaré dans ALIGNMENTS, puis l'id.
export function getAlignmentLabel(
  alignment: string | null | undefined,
  t?: SafeT,
): string {
  if (!alignment) return "";
  return (
    t?.(`vocab.alignments.${alignment}`) ??
    ALIGNMENTS.find((a) => a.id === alignment)?.label ??
    alignment
  );
}

// « Artefact » RETIRÉ du sélecteur le 2026-09-20. Il produisait un SORT (pure
// étiquette de saveur : le type n'est ni stocké ni affiché, « Sort », « Artefact »
// et « Magie » donnaient exactement la même carte). Posé à côté d'« Objet », il
// devenait un piège — l'auteur a cliqué dessus en croyant fabriquer un objet, et
// s'est retrouvé devant un panneau « Effets du sort » sans champ d'équipement.
//
// La cohabitation avait été justifiée par des brouillons en localStorage : cette
// justification était FAUSSE, la forge n'en enregistre aucun (`type` est un
// simple useState). Le libellé reste mappé vers `spell` dans
// `FORGE_TO_GAME_TYPE` — filet pour une sortie du générateur IA, rien de plus.
export const TYPES = ["Unité", "Action", "Objet", "Magie"];

/** Types que le générateur ALÉATOIRE (masse) peut tirer. « Objet » en est
 *  exclu : le générateur ne sait pas doter un objet d'un coût d'équipement, ni
 *  choisir des capacités qui aient un sens une fois transférées à un porteur.
 *  Il produirait des objets gratuits à équiper et à moitié inertes. */
export const TYPES_ALEATOIRES = TYPES.filter((t) => t !== "Objet");

export const ALIGNMENTS: { id: Alignment; label: string; emoji: string; color: string }[] = [
  { id: "bon", label: "Bon", emoji: "✨", color: "#4caf50" },
  { id: "neutre", label: "Neutre", emoji: "⚖️", color: "#ffd54f" },
  { id: "maléfique", label: "Maléfique", emoji: "💀", color: "#e74c3c" },
  { id: "spéciale", label: "Spéciale", emoji: "💰", color: "#D4D400" },
];

// Résout l'alignement effectif d'une carte pour l'affichage du descriptif.
// L'alignement vient TOUJOURS de l'alliance sauf pour Mercenaires (alliance
// "spéciale") où le champ override `card_alignment` sert à choisir parmi
// bon/neutre/maléfique à la création de la carte.
//
// Note : on ignore volontairement `card_alignment` pour les cartes non-
// Mercenaires — le CardEditor remplit ce champ par défaut à "neutre" même
// pour des alliances clairement bonnes ou maléfiques, donc s'y fier
// donnerait des badges incohérents (Orc affiché Neutre, etc.).
export function getEffectiveAlignment(
  card: { alliance?: string | null; card_alignment?: string | null },
): Exclude<Alignment, "spéciale"> | null {
  if (!card.alliance) return null;
  const fac = ALLIANCES[card.alliance];
  if (!fac) return null;
  if (card.alliance === ALLIANCE_UNIVERSELLE) return null;
  if (fac.alignment === "spéciale") {
    // Mercenaires : l'alignement effectif est porté par le champ card.
    if (card.card_alignment && card.card_alignment !== "spéciale") {
      return card.card_alignment as Exclude<Alignment, "spéciale">;
    }
    return null;
  }
  return fac.alignment;
}

/** Valeur de `card_alignment` à ENREGISTRER. L'alignement suit l'alliance —
 *  c'est elle qui fait autorité (cf. getEffectiveAlignment) — sauf pour les
 *  Mercenaires (alliance « spéciale ») où l'auteur le choisit carte par carte,
 *  `neutre` par défaut. Alliance inconnue : le choix est conservé tel quel.
 *
 *  Sans cette règle, l'éditeur enregistrait `neutre` par défaut (Elfes et Nains
 *  « neutres » en base) et la forge `null` (331 cartes vides, corrigées le
 *  2026-09-27). */
export function alignementAEnregistrer(
  alliance: string | null | undefined,
  choisi: string | null | undefined,
): string | null {
  // Universel : jamais d'alignement — ses cartes entrent dans tout deck.
  if (alliance === ALLIANCE_UNIVERSELLE) return null;
  const fac = alliance ? ALLIANCES[alliance] : undefined;
  if (fac && fac.alignment !== "spéciale") return fac.alignment;
  const valide = choisi === "bon" || choisi === "neutre" || choisi === "maléfique";
  if (fac) return valide ? choisi! : "neutre";
  return choisi || null;
}

// ─── CALIBRATION ─────────────────────────────────────────────────────────────

// 1 SE ≈ 4.5 pts · ATK légèrement plus chère (valeur tempo)
export const STAT_COST = { atk: 5, def: 4 };

/** COÛTS ADDITIONNELS — points RENDUS au budget de la carte.
 *
 *  Un coût additionnel se paie EN PLUS du mana : il dessert son porteur, donc il
 *  finance le reste de la carte. Même logique que Douleur X (−3) et Pauvreté X
 *  (−8), les deux seules capacités à coût négatif du registre.
 *
 *  Deux valeurs sont ANCRÉES sur une capacité existante, au point près :
 *   · `life`    −3  ⇒ Douleur X vaut exactement −3 par dégât à votre héros.
 *   · `discard` −5  ⇒ Inspiration X et Pillage X valent tous deux +5 par carte
 *                     (piocher, ou faire défausser l'adversaire) ; défausser
 *                     soi-même est la même quantité, de l'autre côté.
 *
 *  Trois sont EXTRAPOLÉES — cohérentes entre elles, mais rien dans le moteur ne
 *  les confirme :
 *   · `topdeck`  −3 ⇒ la carte n'est pas perdue, elle repart sur le dessus du
 *                     deck : seul le tempo est payé, d'où moins qu'une défausse.
 *   · `exile`    −2 ⇒ perte sèche mais AVEUGLE (cartes du deck, non choisies,
 *                     peut-être jamais vues) : moins qu'une carte en main.
 *   · `sacrifice` −12 ⇒ le plus lourd : une unité DÉJÀ en jeu, avec le tempo
 *                     qu'elle a coûté. Suppose qu'on sacrifie le moins cher de
 *                     ses alliés, pas une créature au prix de ses stats.
 *
 *  L'ÉVEIL est volontairement ABSENT. C'est un coût ALTERNATIF : il remplace le
 *  mana au lieu de s'y ajouter, or c'est le mana qui fixe le budget
 *  (`mana × MANA_BUDGET_BASE × multiplicateur`). Il déplace donc la formule
 *  entière ; lui donner une valeur négative le compterait deux fois. */
export const ADDITIONAL_COST_POINTS: {
  life: number; discard: number; sacrifice: number; exile: number; topdeck: number; retreat: number; equip: number;
} = {
  life: -3,
  discard: -5,
  sacrifice: -12,
  exile: -2,
  topdeck: -3,
  // Même famille que le repli : du tempo, rien de perdu. Provisoire.
  retreat: -3,
  // OBJETS. Le coût d'équipement n'est pas un coût additionnel comme les
  // autres : c'est un SECOND coût en mana, sans lequel la carte ne fait
  // strictement rien. Un objet à 2 mana avec un équipement à 3 en demande donc
  // 5 pour servir, et son budget doit s'en ressentir.
  //
  // −4 par point, entre le repli (−3) et la défausse (−5) : plus cher que le
  // tempo pur parce qu'il se repaie à chaque déplacement, moins qu'une carte
  // perdue parce que le mana est la monnaie la moins rare. Volontairement
  // CONSERVATEUR — un objet reste moins doté que la créature de mana équivalent,
  // ce qui est juste : il lui faut encore un porteur. À revoir après essai.
  equip: -4,
};

/** Total des points rendus par les coûts additionnels d'une carte. Toujours ≤ 0.
 *  Les valeurs absentes ou nulles ne comptent pas ; l'éveil est ignoré (cf.
 *  ADDITIONAL_COST_POINTS). */
export function additionalCostPoints(c: {
  lifeCost?: number | null;
  discardCost?: number | null;
  sacrificeCost?: number | null;
  exileCost?: number | null;
  topdeckCost?: number | null;
  retreatCost?: number | null;
  equipCost?: number | null;
}): number {
  const total = (c.lifeCost ?? 0) * ADDITIONAL_COST_POINTS.life
    + (c.discardCost ?? 0) * ADDITIONAL_COST_POINTS.discard
    + (c.sacrificeCost ?? 0) * ADDITIONAL_COST_POINTS.sacrifice
    + (c.exileCost ?? 0) * ADDITIONAL_COST_POINTS.exile
    + (c.topdeckCost ?? 0) * ADDITIONAL_COST_POINTS.topdeck
    + (c.retreatCost ?? 0) * ADDITIONAL_COST_POINTS.retreat
    + (c.equipCost ?? 0) * ADDITIONAL_COST_POINTS.equip;
  // `0 * -3` vaut −0 en JavaScript, et une carte SANS coût additionnel aurait
  // affiché « −0 » dans la jauge. `|| 0` le ramène à zéro positif.
  return total || 0;
}
/** Base du budget : `mana × BASE × multiplicateur de rareté`.
 *  Objet et non nombre nu : le barème de la forge peut le surcharger à chaud
 *  (cf. `balance.ts`), ce qu'une constante primitive interdirait. */
/** `base` : points par mana. `scopeAll` : coefficient appliqué au coût d'une
 *  capacité de créature réglée sur la portée « toutes les créatures » au lieu
 *  d'une cible (cf. lib/game/target-scope.ts). Tous deux réglables au barème. */
export const BUDGET = { base: 10, scopeAll: 2 };
/** @deprecated Lire `BUDGET.base`, seul champ que le barème peut surcharger. */
export const MANA_BUDGET_BASE = 10;

// Distribution pondérée du mana — courbe en cloche penchée vers le bas
// Fallback uniquement si aucune rareté n'est spécifiée
export const MANA_WEIGHTS = [
  0.10, 0.16, 0.18, 0.16, 0.14, 0.10, 0.07, 0.05, 0.03, 0.01
];

// Distribution globale des raretés pour le bulk
// Basé sur Hearthstone : ~46% C, 25% R, 15% É, 15% L
// Adapté avec Peu Commune intercalé
//                    C     U     R     É     L
export const RARITY_WEIGHTS_GLOBAL = [0.35, 0.25, 0.20, 0.12, 0.08];

// Distribution du mana par rareté — forge simple
// Basé sur les données réelles d'Hearthstone (7886 cartes analysées)
// Le mana 0 de HS est redistribué dans 1-2 (AoL commence à 1 mana)
// Peu Commune interpolé entre Commune et Rare
//                 1     2     3     4     5     6     7     8     9    10
export const MANA_WEIGHTS_BY_RARITY: Record<string, number[]> = {
  "Commune":     [0.26, 0.25, 0.22, 0.14, 0.06, 0.03, 0.02, 0.01, 0.005, 0.005],
  "Peu Commune": [0.20, 0.23, 0.23, 0.15, 0.08, 0.05, 0.03, 0.02, 0.005, 0.005],
  "Rare":        [0.13, 0.21, 0.24, 0.19, 0.11, 0.06, 0.03, 0.02, 0.005, 0.005],
  "Épique":      [0.08, 0.16, 0.18, 0.16, 0.14, 0.08, 0.07, 0.05, 0.04, 0.04],
  "Légendaire":  [0.05, 0.05, 0.11, 0.13, 0.14, 0.14, 0.14, 0.12, 0.08, 0.04],
};

// Probabilités de rareté par coût de mana [C, U, R, É, L]
export const RARITY_WEIGHTS_BY_MANA = [
  [0.45, 0.30, 0.15, 0.07, 0.03], // 1
  [0.45, 0.30, 0.15, 0.07, 0.03], // 2
  [0.35, 0.28, 0.22, 0.10, 0.05], // 3
  [0.28, 0.28, 0.25, 0.13, 0.06], // 4
  [0.20, 0.24, 0.28, 0.18, 0.10], // 5
  [0.15, 0.22, 0.30, 0.22, 0.11], // 6
  [0.10, 0.17, 0.28, 0.28, 0.17], // 7
  [0.07, 0.15, 0.27, 0.31, 0.20], // 8
  [0.04, 0.10, 0.22, 0.36, 0.28], // 9
  [0.03, 0.08, 0.20, 0.37, 0.32], // 10
];
