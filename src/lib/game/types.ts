// Card types matching database schema
// « item » = OBJET : une carte d'équipement. Elle se pose sur la table, occupe
// une des places du plateau, et reste INERTE tant qu'elle n'équipe personne —
// ni attaquable, ni détruite par les effets d'unité, jamais comptée comme allié
// par une aura. Voir `src/lib/game/items.ts` pour les prédicats partagés.
export type CardType = "creature" | "spell" | "item";

export type Keyword =
  // Legacy (backward compat with existing DB)
  | "charge" | "taunt" | "divine_shield" | "ranged"
  // Tier 0
  | "raid" | "loyaute" | "ancre" | "resistance" | "premiere_frappe"
  | "convocations_multiples"
  // Tier 1 — Terrain
  | "vol" | "precision" | "drain_de_vie" | "esquive" | "poison" | "peste" | "celerite"
  // Toute créature blessée par la source meurt (combat, capacité, ou sort
  // porteur du mot-clé). Modificateur, pas un effet à part entière.
  | "touche_mortel"
  | "augure" | "benediction" | "bravoure" | "pillage" | "riposte"
  // Tier 1 — Cimetière / Main
  | "rappel" | "combustion"
  // Tier 2 — Terrain
  | "terreur" | "armure" | "commandement" | "fureur" | "double_attaque" | "invisible"
  | "canalisation" | "contresort" | "exclusion" | "maitre_darme" | "neutralisation" | "transformation" | "convocation" | "convocation_simple" | "malediction" | "necrophagie"
  | "paralysie" | "permutation" | "persecution" | "pietinement"
  // Tier 2 — Cimetière / Main / Mixte
  | "catalyse" | "ombre_du_passe" | "profanation" | "prescience" | "suprematie" | "divination" | "savant"
  // Tier 3 — Terrain
  | "liaison_de_vie" | "ombre" | "sacrifice" | "malefice"
  | "indestructible" | "etheree" | "synergie" | "regeneration" | "corruption"
  | "carnage" | "mimique" | "metamorphose" | "dedoublement" | "tactique"
  // Tier 3 — Cimetière
  | "exhumation" | "heritage_du_cimetiere"
  // Tier 2 — Deck / Race / Faction
  | "traque_du_destin" | "sang_mele" | "fierte_de_la_faction" | "solidarite" | "lycanthropie" | "entraide"
  // Tier 3 — Deck / Race / Faction / Mixte
  | "cycle_eternel" | "instinct_de_meute" | "totem" | "appel_de_la_faction" | "appel_supreme" | "rassemblement"
  // Tier 4
  | "pacte_de_sang" | "souffle_de_feu" | "domination" | "resurrection" | "transcendance"
  | "vampirisme"
  // Tier 2 — Collection
  | "selection"
  // Tier 1 — Collection, SANS choix : une commune de coût X rejoint la main.
  | "faveur"
  // Tier 2 — Collection (spells of every alliance)
  | "selection_magique"
  // Tier 3 — Collection : Communes de l'alliance + éditions limitées possédées (×3)
  | "renfort_royal"
  // Trésor X : Sélection limitée aux OBJETS
  | "tresor"
  // Forge X : un objet de la collection (neutre ou de l'alignement de la carte,
  // coût ≤ X, ≥ A) mélangé dans le deck, au hasard, sans révélation.
  | "forge"
  // Tier 3 — Relancer
  | "relancer"
  // Polymorphic — cast X random collection spells of cost Y (same alignment,
  // current format), with random targets
  | "dechainement"
  // Passive aura — +X ATK / +Y PV while the owner's graveyard holds ≥7 creatures
  | "force_des_ancetres"
  // Miroir du précédent : +X/+Y tant que le cimetière du contrôleur est VIDE.
  | "purete"
  // +X/+Y tant que l'unité tient sa PLACE sur le plateau (gauche, droite ou
  // centre — cf. position.ts et KeywordInstance.position).
  | "positionnement"
  // Passive aura — +X ATK / +Y PV while the owner's DECK is down to the
  // threshold (SEUIL_DECK_THRESHOLD). Jumelle de force_des_ancetres, mais
  // adossée à la bibliothèque plutôt qu'au cimetière.
  | "seuil_sacrificiel"
  // Tier 2 — AoE random damage
  | "tempete"
  // X dégâts d'un bloc à UNE unité ennemie tirée au hasard (jamais le héros).
  // Résolu par le préréglage composé `canonPreset` : même mécanique que la
  // forme action et que l'effet composé de même forme.
  | "canon"
  // Tier 2 — AoE full damage to BOTH boards (allies + enemies)
  | "cataclysme"
  // Tier 2 — dégâts pleins à toutes les unités ENNEMIES (forme unité de l'action Déferlement)
  | "deferlement"
  // Tier 2 — targeted enemy debuff -X/-Y
  | "affaiblissement"
  // Conditionnel de plateau — marqueur côté CRÉATURE (aucun effet propre), et
  // côté SORT bonus X sur toutes les amplitudes si le lanceur contrôle une
  // créature portant Chant.
  | "chant"
  // Conditionnel de TEMPO, second amplificateur du jeu après Chant : à partir de
  // la DEUXIÈME carte jouée dans le tour, toutes les valeurs X/Y de la carte
  // porteuse gagnent X. Côté sort le bonus est un instantané de résolution ;
  // côté créature il est GRAVÉ à l'entrée en jeu et vaut pour toute sa vie.
  | "lune"
  // Le miroir exact de Lune : le bonus ne tombe QUE si la carte est la PREMIÈRE
  // jouée du tour. Les deux conditions s'excluant, une carte peut porter les
  // deux — une seule tombera.
  | "soleil"
  // Drawback — self ATK reduced by opponent's hand size (dynamic aura)
  | "pauvrete"
  // Reactive — gains +X/+X each time any player discards a card
  | "richesse"
  // Death — on death, distributes X cost reductions among Démons in hand
  | "sacrifice_demoniaque"
  // Polymorphic — draw X cards
  | "inspiration"
  // Polymorphe — gagne X mana ce tour (sort : à la résolution ; créature : à
  // l'entrée en jeu ou sur tout déclencheur curé).
  | "afflux"
  // ESPIONNAGE : révèle toute la main adverse à ce moment-là. Chaque carte
  // révélée porte `CardInstance.revelee` tant qu'elle reste en main.
  | "espionnage"
  | "epargne"
  // Alimente le compteur de Foi (plafond MAX_FOI) ; se dépense en découvrant
  // 1 carte parmi 3 du DECK de coût ≤ Foi, seul ce coût étant défalqué.
  | "foi"
  // Alimente le compteur de Conquête (palier MAX_CONQUETE) ; au palier, le
  // joueur découvre 1 carte parmi 3 du deck ADVERSE et la prend en main.
  | "conquete"
  // Alimente le compteur d'Exploration ; à chaque palier EXPLORATION_PALIER
  // franchi, le contrôleur PIOCHE une carte et le reste est conservé.
  | "exploration"
  // Ajoute +X/+Y et, au choix, une capacité (avec son déclencheur) à la
  // MACHINE en construction du contrôleur (cf. PlayerState.machine).
  | "invention"
  // Jouable depuis le cimetière pour un coût alternatif
  | "seconde_vie"
  // Recycle X cartes d'un cimetière sous le deck de son propriétaire
  | "incineration"
  // Place les X premières cartes du deck du joueur visé dans son cimetière
  | "enterrement"
  // Détruit une unité et absorbe définitivement ses stats
  | "devoration"
  // Regarde les X cartes du dessous du deck, en remonte une
  | "creuser"
  // Retire un sort de la main et le MÉMORISE : il devient un pouvoir activable
  // de la créature, relançable en payant ses coûts. Perdu si elle quitte le jeu.
  | "apprentissage"
  // Révèle les 3 premières cartes du deck DANS LE DÉSORDRE ; le joueur désigne
  // celle qu'il croit être au sommet et la gagne s'il vise juste, puis le deck
  // entier est remélangé.
  | "presage"
  // Place l'unité ciblée sous le deck de son propriétaire
  | "retour_differe"
  // Polymorphic — replace each spell in hand with a random higher-cost spell, discounted
  | "concentration"
  // Polymorphic — bounce a unit to its true owner's hand (4 trigger modes)
  | "remontee"
  // Polymorphic — X damage to a chosen creature OR hero (any side), multi-trigger
  | "impact"
  // Polymorphes (2026-10-27) — formes créature des actions ciblées : détruit une
  // unité ennemie ; réduit une unité au silence ; soigne X une unité alliée ou
  // le héros allié. Portée « toutes » et « elle-même » selon l'instance.
  | "execution"
  | "silence"
  | "guerison"
  // Polymorphe (2026-12-31) — forme créature d'Entrave X : paralyse une unité
  // ennemie pendant X tours ; portée « toutes » selon l'instance.
  | "entrave"
  // Polymorphic — summon a random collection creature of cost X (same alignment, current format)
  | "invocation"
  // Polymorphic — plusieurs Invocations d'un coup, le coût de CHACUNE étant fixé
  // à la création (liste `costs`). Convocations multiples fait le même travail
  // avec des tokens configurés ; ici ce sont de vraies cartes de la collection.
  | "invocations_multiples"
  // Polymorphic — self-buff +X/+Y (creature) / target ally (spell), multi-trigger
  | "renforcement"
  // Renforcement sous CONDITION de parité : le bonus ne tombe que si tous les
  // coûts RÉELS du plateau du déclencheur ont la même parité que le sien.
  | "discipline"
  // +1 ATK ou +1 PV au HASARD, autant de fois que le contrôleur a DÉJÀ
  // déclenché Esprit de corps pendant la partie.
  | "esprit_de_corps"
  // +X/+Y PAR CARTE ADVERSE (vrai propriétaire = l'adversaire) que le
  // contrôleur a jouée depuis la main pendant la partie. Bénéficiaire réglable
  // comme Renforcement ; gain figé au déclenchement.
  | "usurpation"
  // Activée EN MAIN : la carte devient une mutante de deux créatures communes
  // de coût X découvertes (cf. lib/game/mutation.ts).
  | "mutation"
  // Mélange X copies de la porteuse dans le deck du contrôleur ; une copie
  // PIOCHÉE est invoquée d'office et remplacée par une autre pioche.
  | "infestation"
  // +X/+X PERMANENT à la créature contre X PV de son propriétaire, si le héros
  // reste à 1 PV minimum ; sinon rien (multi-trigger, perte directe).
  | "lien_du_sang"
  // +X/+X PERMANENT à chaque blessure que son contrôleur inflige à son propre
  // héros (ses cartes, coût en vie, Lien du sang, fatigue) — plateau seulement.
  | "serment_du_sang"
  | "pacte_du_demon"
  // +X/+X aux créatures en main de la même alliance que la source (multi-trigger)
  | "entrainement"
  // Polymorphic — +X/+Y PERMANENT à la 1re créature du DECK du propriétaire en
  // partant du dessus (multi-trigger, silencieux — aucune révélation)
  | "fortifier"
  // Polymorphic — le 1er SORT du deck coûte X de moins (plancher : coût
  // effectif 1), via manaCostReduction (multi-trigger, silencieux)
  | "preincanter"
  // Confère une capacité choisie à une/aux unité(s) alliée(s) (mot-clé paramétrique)
  | "conferer"
  // Rejoue à l'entrée en jeu les effets composés déclenchés des AUTRES alliés,
  // pour un sous-ensemble figé de déclencheurs (cf. replayTriggers).
  | "declenchement"
  // Polymorphe — mélange dans le deck du contrôleur les cartes LIÉES (choisies
  // à la création, cf. linkedCardIds), puis remélange tout le deck. Une seule
  // fois par instance (CardInstance.compagnonsFired).
  | "compagnons"
  // TUTEUR (forme curée) : ajoute à la MAIN du contrôleur les cartes liées
  // choisies à la création (linkedCardIds, doublons = exemplaires). Même
  // annexe que Compagnons, destination différente ; rejoue à chaque
  // déclenchement (pas de garde « une seule fois »).
  | "tuteur";

export type SpellTargetType =
  | "any"
  | "any_creature"
  // Créature OU objet, des deux camps (Exécution) : un objet n'est pas une
  // unité, seuls les effets qui le disent explicitement peuvent le viser.
  | "any_creature_or_item"
  | "enemy_hero"
  | "friendly_hero"
  | "friendly_creature"
  | "enemy_creature"
  // Unité OU héros d'un camp donné (picker des effets composés « both » +
  // side). enemy_any = plateau ennemi + héros ennemi ; friendly_any = plateau
  // allié + héros allié. Évite qu'un effet offensif propose ses propres cibles.
  | "enemy_any"
  | "friendly_any"
  | "all_enemy_creatures"
  | "all_enemies"
  | "all_friendly_creatures"
  | "friendly_graveyard"
  | "friendly_graveyard_to_board";

// Legacy — kept temporarily for migration; will be removed
export interface SpellEffect {
  type:
    | "deal_damage"
    | "heal"
    | "buff"
    | "draw_cards"
    | "resurrect"
    | "grant_keyword"
    | "gain_mana";
  amount?: number;
  attack?: number;
  health?: number;
  keyword?: Keyword;
  target?: SpellTargetType;
}

// ============================================================
// NEW SPELL SYSTEM
// ============================================================

// --- Spell Keywords (predefined effects) ---

export type SpellKeywordId =
  | "impact"
  // X dégâts à UNE unité ennemie au hasard (pas de cible à désigner).
  | "canon"
  | "deferlement"
  // Modificateur global : après résolution, le sort est remélangé dans le deck
  // de son lanceur au lieu d'aller au cimetière (il n'y transite jamais).
  | "boomerang"
  | "siphon"
  | "entrave"
  | "execution"
  | "silence"
  | "renforcement"
  | "discipline"
  | "usurpation"
  // Savant côté SORT : +1/+1 à l'alliée ciblée par action au cimetière du
  // lanceur, calculé une fois à la résolution.
  | "savant"
  | "guerison"
  | "benediction"
  | "invocation"
  | "invocations_multiples"
  | "inspiration"
  | "epargne"
  | "foi"
  | "conquete"
  | "exploration"
  | "invention"
  | "incineration"
  | "enterrement"
  | "creuser"
  | "presage"
  | "retour_differe"
  | "afflux"
  // ESPIONNAGE : révèle toute la main adverse à ce moment-là. Chaque carte
  // révélée porte `CardInstance.revelee` tant qu'elle reste en main.
  | "espionnage"
  | "invocation_multiple"
  | "convocation_simple"
  | "rappel"
  | "exhumation"
  | "selection"
  | "faveur"
  | "renfort_royal"
  | "tresor"
  | "forge"
  | "relancer"
  | "tempete"
  | "appel_de_la_faction"
  | "appel_supreme"
  | "rassemblement"
  | "concentration"
  | "selection_magique"
  | "poison"
  | "peste"
  | "precision"
  | "seuil_colere"
  | "touche_mortel"
  | "pietinement"
  | "domination"
  | "corruption"
  | "malediction"
  | "remontee"
  | "pillage"
  | "entrainement"
  | "fortifier"
  | "preincanter"
  | "cataclysme"
  | "affaiblissement"
  | "chant"
  | "lune"
  | "soleil"
  | "dechainement"
  | "compagnons"
  // Tuteur côté SORT : cartes liées ajoutées à la main du lanceur.
  | "tuteur"
  // Seconde vie côté SORT : le sort se relance depuis le cimetière pour X mana,
  // puis perd la capacité. Marqueur inerte à la résolution (aucun `case`).
  | "seconde_vie"
  // Contresort X côté SORT : arme X contres chez le lanceur
  // (PlayerState.contresort), consommés un à un par les sorts adverses.
  | "contresort"
  // Exclusion X côté SORT : même principe, contre les INVOCATIONS d'unités
  // adverses (PlayerState.exclusion).
  | "exclusion"
  // Fierté de la faction X côté SORT : pose chez le lanceur un EMBLÈME de registre
  // (durée réglable, faction de l'action) lu à chaque pose d'unité.
  | "fierte_de_la_faction"
  // Divination côté SORT : même modale de deck que Creuser/Présage
  // (onPlayDeckPickers lit spell_keywords) ; l'index choisi voyage dans
  // targetMap["divination_0"].
  | "divination";

/** Trigger mode for a creature keyword (also reused to tint spell effects).
 *  Undefined = neutral default (passive / permanent effect, kept white).
 *  "entry" (on-play creature effect) and "spell" (spell resolution) share the
 *  same light-yellow tint — everything that fires "on cast / on summon" reads
 *  alike, distinct from an always-on passive (white). "tap" = tap-activated
 *  ability, tinted orange so it stays distinct from an on-play effect that may
 *  sit on the same creature. "death" = on-death rattle. Only a curated subset
 *  of keywords accept non-play modes — see plan. */
/** "delay" = RETARD X : l'effet part UNE fois, au début du X-ième tour suivant
 *  du contrôleur (X dans `KeywordInstance.delay`), cf. lib/game/retard.ts. */
export type KeywordMode = "entry" | "spell" | "death" | "tap" | "return" | "attack" | "end_of_turn" | "start_of_turn" | "draw" | "low_hp" | "wound" | "delay"
  // Zones hors plateau (capacités CONFÉRÉES) : la carte déclenche tant qu'elle
  // est en main / au cimetière (cf. buildTurnPhaseQueue).
  | "end_of_turn_in_hand" | "start_of_turn_in_hand" | "end_of_turn_in_graveyard";

/** Per-instance metadata for a creature keyword. Lives in
 *  `Card.keywordInstances` alongside the string `keywords` array so each
 *  visible icon can carry its own mode + X. Older cards without this field
 *  default every keyword to on-play mode with X parsed from effect_text. */
/** PORTÉE d'une capacité qui cible une créature : au lieu d'une cible choisie,
 *  elle frappe TOUTES les créatures du ou des camps désignés, chacune recevant
 *  l'effet entier. Absente ⇒ une cible, le comportement historique. Les camps
 *  ouverts à une capacité donnée vivent dans `target-scope.ts`. */
export type TargetScope = "all_enemies" | "all_allies" | "all";

export interface KeywordInstance {
  id: Keyword;
  mode?: KeywordMode; // undefined ⇒ on-play
  /** SINGULIER : condition AJOUTÉE au déclencheur. L'effet ne se résout que si
   *  le contrôleur de la carte a `PlayerState.singleton` (deck de départ sans
   *  doublon) ; sinon il est inerte. Mis en œuvre par retrait/restauration de
   *  l'élément dans la vue `card` de l'instance (cf. lib/game/singulier.ts). */
  singulier?: boolean;
  /** RETARD X (mode "delay") : nombre de tours avant le déclenchement (1–3). */
  delay?: number;
  x?: number;
  /** Second membre d'une paire +X/+Y (Renforcement, Discipline…). */
  y?: number;
  /** Race ciblée, pour les capacités qui en portent une. `faction` prime. */
  race?: string;
  /** Faction ciblé (prioritaire sur `race`). */
  faction?: string;
  /** Spell-only. When a creature keyword is carried by a SPELL, the spell
   *  CONFERS it to creature(s) on cast. `grantScope` chooses the recipients:
   *  "target" (default) = a single chosen allied creature; "all_allies" =
   *  every allied creature on the board at cast time. Ignored on creatures. */
  grantScope?: "target" | "all_allies";
  /** Capacité CIBLÉE d'une créature (Impact, Affaiblissement…) : portée
   *  « toutes » au lieu d'une cible choisie. Cf. TargetScope. */
  targetScope?: TargetScope;
  /** POSITIONNEMENT : la place exigée. Absent ⇒ gauche. Cf. position.ts. */
  position?: import("./position").Position;
  /** RENFORCEMENT / DISCIPLINE / SILENCE / GUÉRISON d'une créature : à qui va
   *  l'effet. Absent ⇒
   *  une AUTRE unité alliée désignée, comme la forme sort ; "self" ⇒ la
   *  créature elle-même (marqueur « S » sur la carte — c'était le seul
   *  comportement avant 2026-10-25, les cartes d'alors ont été migrées en
   *  "self"). La portée « toutes » (`targetScope: "all_allies"`) le donne à
   *  toutes les autres unités alliées et prime sur ce champ. */
  recipient?: "self";
  /** Mot-clé "conferer" : id de l'ability conférée à la/aux cible(s).
   *  Mot-clé "invention" : capacité ajoutée à la MACHINE (optionnelle). */
  grantAbilityId?: string;
  /** INVENTION : amplitude (X, et Y pour un couple) de la capacité ajoutée à la
   *  machine. `x`/`y` de l'instance portent, eux, les +ATQ/+PV. */
  grantX?: number;
  grantY?: number;
  /** INVENTION : déclencheur de la capacité ajoutée, UNE FOIS SUR LA MACHINE.
   *  Absent = à l'arrivée en jeu (ou permanente, pour un mot-clé passif). Ne pas
   *  confondre avec `mode`, le déclencheur de l'Invention elle-même.
   *
   *  CAPACITÉ DE CRÉATURE PORTÉE PAR UNE ACTION (don, cf. `grantScope`) :
   *  déclencheur qu'elle prendra CHEZ L'UNITÉ QUI LA REÇOIT — « confère Savant,
   *  qui se déclenchera à la fin du tour ». Absent = le mot-clé seul, comme
   *  avant : suffisant pour une passive, mais une capacité « à l'arrivée en
   *  jeu » conférée à une unité déjà posée ne se déclenche alors jamais. */
  grantMode?: KeywordMode;
  /** Mot-clé "invocations_multiples" : coût en mana de CHAQUE invocation, dans
   *  l'ordre (ex. [3, 5] = une créature à 3 puis une à 5). Stocké dans la
   *  colonne JSONB existante — aucune migration. */
  costs?: number[];
  /** Restriction de pool d'"invocations_multiples" : alliance imposée. `race`
   *  et `faction` (ci-dessus) jouent le même rôle, et les trois se cumulent.
   *  Toutes vides ⇒ repli sur les alliances de l'ALIGNEMENT de la carte source
   *  (comportement d'Invocation X). */
  alliance?: string;
  /** Mot-clé "declenchement" : sous-ensemble FIGÉ (à la création) de déclencheurs
   *  dont les capacités composées des AUTRES alliés sont rejouées une fois à
   *  l'entrée en jeu du porteur. ⊆ {on_play, on_death, on_end_of_turn, on_return}. */
  replayTriggers?: CapabilityTrigger[];
  /** Mots-clés "compagnons" et "tuteur" : ids des cartes LIÉES (table `cards`)
   *  — mélangées dans le deck (Compagnons) ou ajoutées à la main (Tuteur). Choisies à la création, doublons
   *  autorisés (ordre sans effet — le deck est remélangé). Stocké dans la
   *  colonne JSONB existante — aucune migration. */
  linkedCardIds?: number[];
  /** SÉLECTION (selection / selection_magique / renfort_royal) : le X saisi
   *  devient un PLAFOND, et le coût maximal de l'offre est tiré entre 1 et lui
   *  à chaque déclenchement. Même contrat que `ComposedEffect.magnitude.randomX`.
   *  Stocké dans la colonne JSONB existante — aucune migration. */
  randomX?: boolean;
  /** Plancher A du « ? » : le coût se tire entre A et X au lieu de 1 et X.
   *  Sans effet hors `randomX`, borné à [1, X] (cf. plancherAleatoire). */
  minX?: number;
  /** DÉCHAINEMENT X/Y : le coût Y devient un PLAFOND — chaque sort lancé est
   *  tiré parmi ceux de coût 1 à Y (et non exactement Y). */
  randomY?: boolean;
}

export interface SpellKeywordInstance {
  id: SpellKeywordId;
  /** Portée « toutes » au lieu d'une cible choisie. Cf. TargetScope. */
  targetScope?: TargetScope;
  amount?: number;   // X value for impact, deferlement, siphon, entrave (tours de paralysie), guerison, inspiration, afflux, pillage, cataclysme, invocation (coût de la créature invoquée)
  attack?: number;   // for renforcement — et repli legacy d'invocation (ex-token X/Y : X devient le coût)
  health?: number;   // for renforcement — legacy invocation (ignoré)
  race?: string;     // legacy invocation (race du token, ignoré) and race ciblée
  faction?: string;     // faction ciblé, prioritaire sur race
  token_id?: number | null; // legacy invocation — ancien id token_templates (ignoré depuis la refonte)
  /** invocations_multiples : coût en mana de CHAQUE invocation, dans l'ordre. */
  costs?: number[];
  /** invocations_multiples : alliance imposée au pool (voir `race`). */
  alliance?: string;
  /** compagnons : ids des cartes liées mélangées dans le deck du lanceur. */
  linkedCardIds?: number[];
  /** SINGULIER : même contrat que `KeywordInstance.singulier`. */
  singulier?: boolean;
  /** RETARD X : l'effet ne se résout pas au lancement mais au début du X-ième
   *  tour suivant du lanceur (1–3), cibles choisies à ce moment-là. */
  delay?: number;
  /** DURÉE D'EMBLÈME, en tours du lanceur, pour les effets qui en posent un
   *  (Fierté de la faction X). Absente ou ≤ 0 ⇒ permanent — même contrat que
   *  `Capability.duration`. */
  duration?: number;
  /** SÉLECTION au hasard : même contrat que `KeywordInstance.randomX`. */
  randomX?: boolean;
  /** Plancher A du « ? » : même contrat que `KeywordInstance.minX`. */
  minX?: number;
  /** DÉCHAINEMENT : même contrat que `KeywordInstance.randomY`. */
  randomY?: boolean;
  /** INVENTION (sort) : `attack`/`health` portent les +ATQ/+PV, ces trois
   *  champs la capacité ajoutée à la machine — même contrat que
   *  `KeywordInstance.grantAbilityId/grantX/grantY/grantMode`. */
  grantAbilityId?: string;
  grantX?: number;
  grantY?: number;
  grantMode?: KeywordMode;
}

// --- Convocation tokens config ---

// Each entry of `cards.convocation_tokens` (jsonb) — references a saved
// token template by id and may override its base atk/def stats.
export interface ConvocationTokenDef {
  token_id: number;
  attack?: number;
  health?: number;
}

// --- Token templates ---

export interface TokenTemplate {
  id: number;
  race: string;
  // Alliance explicite (optionnelle). Quand null/absente, l'alliance du token
  // invoqué est déduite de la race (getAllianceForRace) — rétro-compat tokens
  // créés avant l'ajout de la colonne.
  alliance?: string | null;
  faction: string | null;
  name: string;
  attack: number;
  health: number;
  image_url: string | null;
  keywords: Keyword[];
  /** Sidecar des capacités du token — même forme que `cards.keyword_instances` :
   *  X/Y par mot-clé (et, à terme, le mode/déclencheur). Recopié tel quel sur la
   *  carte de l'instance invoquée (cf. applyTokenTemplate), où l'adaptateur de
   *  capacités le lit comme pour n'importe quelle créature.
   *  Optionnel : les templates créés avant la colonne n'en ont pas — leurs
   *  mots-clés gardent alors leur déclencheur naturel et un X par défaut. */
  keyword_instances?: KeywordInstance[] | null;
  /** Effets COMPOSÉS du token — même contrat que `cards.capabilities`. Recopiés
   *  sur la carte de l'instance invoquée (cf. applyTokenTemplate), où
   *  `getCapabilities` les lit comme ceux de n'importe quelle créature.
   *
   *  Le déclencheur `on_play` y est SANS EFFET : un token n'entre jamais en jeu
   *  par `playCard`. L'éditeur ne le propose pas (cf. TOKEN_FIRING_MODES), et
   *  une capacité composée qui le porterait resterait muette. */
  capabilities?: Capability[] | null;
}

// --- Multi-target system ---

export interface SpellTargetSlot {
  slot: string;            // "target_0", "target_1", "kw_0", etc.
  type: SpellTargetType;
  label?: string;          // UI hint, e.g. "Créature à détruire"
}

// ============================================================
// UNIFIED CAPABILITY MODEL (refonte des capacités)
// ============================================================
//
// Modèle unique remplaçant à terme les trois structures historiques
// (`keywords[]`, `keyword_instances[]`, `spell_keywords[]`). Le « Contenant »
// (unité / sort / mixte) est implicite via `Card.card_type`. Chaque carte
// porte `capabilities: Capability[]`, où chaque capacité déclare son
// Déclencheur, son Type d'effet, l'ability concernée, ses paramètres et ses
// cibles. Déploiement phasé : la colonne reste nullable et le moteur retombe
// sur l'adaptateur (`deriveCapabilities`) tant qu'une carte n'est pas backfillée.

/** Déclencheur d'une capacité.
 *  Unités : on_play (entrée, défaut) · on_death (mort) · on_return (remontée en
 *  main) · on_activation (activation / tap) · automatic (passif / conditionnel /
 *  réactif au combat — set curé câblé dans le moteur).
 *  Sorts : toujours spell_resolution (à la résolution, si non contré). */
export type CapabilityTrigger =
  | "on_play"
  | "on_death"
  | "on_return"
  | "on_activation"
  | "on_attack"
  | "on_end_of_turn"
  /** À la fin du tour de son contrôleur, TANT QUE LA CARTE EST EN MAIN. La
   *  source est l'instance en main (comme `on_draw`) : l'usage attendu est un
   *  buff « self » qui s'accumule tour après tour tant que la carte attend, et
   *  qu'elle emporte en jeu (les bonus survivent aux zones). Ne part jamais
   *  depuis le plateau, et jamais sur un jeton (jamais en main). */
  | "on_end_of_turn_in_hand"
  /** À la fin du tour de son contrôleur, TANT QUE LA CARTE EST AU CIMETIÈRE.
   *  Même file que `on_end_of_turn_in_hand` (après la main, avant les emblèmes) ;
   *  la source est l'instance au cimetière. Créatures seulement, jamais sur un
   *  jeton (un jeton ne va pas au cimetière). */
  | "on_end_of_turn_in_graveyard"
  /** AU DÉBUT DU TOUR de son contrôleur, une fois la pioche faite, le plateau
   *  réveillé et le tic de Poison réglé (la porteuse est vivante et prête).
   *  Jumeau de `on_end_of_turn` : même file ordonnée gauche→droite, même pause
   *  sur une cible « au choix » — sauf qu'ici le joueur qui choisit est celui
   *  dont le tour COMMENCE (cf. `GameState.startOfTurnQueue`). */
  | "on_start_of_turn"
  /** Au début du tour de son contrôleur, TANT QUE LA CARTE EST EN MAIN. Miroir
   *  de `on_end_of_turn_in_hand`, y compris au tout premier tour sur la main de
   *  départ. */
  | "on_start_of_turn_in_hand"
  /** Au moment où la carte est PIOCHÉE — la source est alors en main, pas en
   *  jeu (même zone que `on_return`). Ne concerne que la carte tirée
   *  elle-même : ce n'est pas un réactif « chaque fois que vous piochez ». */
  | "on_draw"
  /** Quand le CONTRÔLEUR de la carte passe sous LOW_HP_TRIGGER_THRESHOLD PV
   *  (transition stricte < 15), quelle que soit la cause (dégâts, coût en vie).
   *  Une seule fois par instance (CardInstance.lowHpTriggerFired), jamais
   *  réarmé par un soin. Une carte posée alors que son contrôleur est déjà
   *  sous le seuil se déclenche immédiatement. */
  | "on_low_hp"
  /** BLESSURE : quand CETTE créature subit des dégâts et y SURVIT. À CHAQUE
   *  blessure, sans limite par source ni par tour (levée le 2026-11-21) : un
   *  sort qui frappe trois fois déclenche trois fois. Seule exception : les
   *  dégâts infligés par une réponse Blessure ne déclenchent rien. Blessure RÉELLE
   *  seulement (après Bouclier / immunités / réductions) ; comptent aussi le
   *  tick de Poison et le vol de PV de Vampirisme. Se règle à la frontière
   *  d'effet (balayage `checkWoundTriggers`), jamais au milieu d'un sort : une
   *  créature morte entre-temps ne déclenche rien. La source est EN JEU. */
  | "on_wound"
  /** RETARD X : une seule fois, au début du X-ième tour suivant du contrôleur
   *  (X = `Capability.delay`), si la créature est encore en jeu. Armé quand la
   *  carte est JOUÉE (comme on_play), cf. lib/game/retard.ts. */
  | "on_delay"
  | "automatic"
  | "spell_resolution";

/** Type d'effet : effet immédiat, capacité conférée à une unité, ou EMBLÈME —
 *  effet permanent posé sur un JOUEUR, qui survit à la disparition de la carte
 *  qui l'a créé. C'est cette survie qui distingue l'emblème d'une aura. */
export type CapabilityEffectKind = "immediate" | "grant" | "emblem";

/** Un slot de cible que la capacité demande au joueur de sélectionner. */
export interface CapabilityTargetSlot {
  type: SpellTargetType;
  label?: string;
}

export interface Capability {
  /** Identifiant unique au sein du `capabilities[]` de la carte. Permet au
   *  moteur et à la file de déclencheurs en attente de référencer une capacité
   *  précise (remplace l'ancien `instanceIdx` positionnel). */
  uid: string;
  trigger: CapabilityTrigger;
  effectKind: CapabilityEffectKind;
  /** Id de l'ability du registre ABILITIES.
   *  - immediate / automatic : l'id dont le handler s'exécute.
   *  - grant : l'id de la capacité CONFÉRÉE à l'unité. */
  abilityId: string;
  /** Paramètres numériques. `x` = scalaire générique (ancien
   *  KeywordInstance.x / SpellKeywordInstance.amount) ; `y` = second membre du
   *  couple quand `x` porte le premier (mots-clés créature à couple : Gloire
   *  +X/+Y — cf. XY_ABILITY_IDS, calqué sur KeywordInstance.x/y) ;
   *  `attack`/`health` = paire +X/+Y (renforcement,
   *  invocation). */
  params?: { x?: number; y?: number; attack?: number; health?: number; randomX?: boolean; randomY?: boolean; minX?: number };
  /** Race/faction ciblé (entraide, race du token). */
  race?: string;
  faction?: string;
  /** Référence token (convocation / invocation / convocation_simple). */
  tokenId?: number | null;
  /** Config multi-tokens (convocations_multiples / invocation_multiple). */
  tokens?: ConvocationTokenDef[];
  /** invocations_multiples : coût en mana de chaque invocation, dans l'ordre. */
  costs?: number[];
  /** invocations_multiples : alliance imposée au pool (`race` joue le même rôle). */
  alliance?: string;
  /** GRANT uniquement : destinataires de la capacité conférée. */
  grantScope?: "target" | "all_allies";
  /** effectKind "grant" : déclencheur que la capacité conférée portera chez
   *  l'unité qui la reçoit (cf. `KeywordInstance.grantMode`). */
  grantTrigger?: CapabilityTrigger;
  /** Capacité ciblée (mot-clé de sort ou de créature) : portée « toutes » au
   *  lieu d'une cible choisie. Cf. TargetScope. */
  targetScope?: TargetScope;
  /** POSITIONNEMENT : la place exigée, recopiée de `KeywordInstance.position`.
   *  Nommée `place` ici : `position` est déjà l'ordre d'auteur d'une capacité. */
  place?: import("./position").Position;
  /** SINGULIER : condition ajoutée au déclencheur (cf. KeywordInstance). Porté
   *  aussi par les capacités dérivées, pour que `capabilities` et
   *  `keyword_instances` se retirent ENSEMBLE chez un joueur non singleton. */
  singulier?: boolean;
  /** RETARD X (1–3). Créature : avec le déclencheur `on_delay`. Sort : sur une
   *  capacité `spell_resolution`, qui est alors différée de X tours. */
  delay?: number;
  /** Slots de cibles (0/1/N). Vide = aucun ciblage. Ordre = ordre du picker. */
  targets?: CapabilityTargetSlot[];
  /** « OU » — cette capacité est une BRANCHE du choix de la carte.
   *
   *  Une carte n'a qu'UN groupe : toutes les capacités marquées forment les
   *  options entre lesquelles le contrôleur tranche, et une seule se résout.
   *  Le groupe se forme par DÉCLENCHEUR (les frames se construisent déclencheur
   *  par déclencheur) : deux branches déclarées sur des moments différents ne
   *  se rencontrent jamais et redeviennent chacune un effet ordinaire — c'est
   *  la dégradation voulue, l'éditeur prévient l'auteur en amont.
   *
   *  Une seule branche marquée ⇒ aucun choix : l'effet se résout normalement.
   *  Absent partout ⇒ comportement d'avant, aucune migration. */
  alternative?: boolean;
  /** Effet COMPOSÉ (modèle hybride). Présent ⇒ la capacité est exécutée par
   *  l'interpréteur générique (`resolveComposedEffect`) au lieu du chemin curé
   *  via `abilityId`. Absent ⇒ comportement curé inchangé. */
  composed?: ComposedEffect;
  /** Mot-clé "declenchement" uniquement : cf. KeywordInstance.replayTriggers
   *  (reporté sur la capability backfillée pour survivre au modèle unifié). */
  replayTriggers?: CapabilityTrigger[];
  /** Mot-clé "compagnons" uniquement : ids des cartes liées mélangées dans le
   *  deck du contrôleur (cf. KeywordInstance.linkedCardIds). */
  linkedCardIds?: number[];
  /** Mot-clé de sort "invention" uniquement : capacité ajoutée à la machine
   *  (cf. SpellKeywordInstance.grantAbilityId/grantX/grantY/grantMode). */
  machinePart?: Pick<SpellKeywordInstance, "grantAbilityId" | "grantX" | "grantY" | "grantMode">;
  /** EMBLÈME uniquement (`effectKind: "emblem"`) : chez QUEL joueur l'emblème
   *  est rangé — et donc, puisque le camp est implicite, sur quel plateau il
   *  agit. `opponent` fait une malédiction. Défaut : `self`. */
  side?: "self" | "opponent";
  /** EMBLÈME uniquement : durée de vie en tours de son porteur. Absent ⇒
   *  permanent (cf. `Emblem.duration`). */
  duration?: number;
  /** COMPOSÉ uniquement : ORDRE D'AUTEUR. Index, dans la liste des mots-clés de
   *  la carte (`keywords[]` créature / `spell_keywords[]` sort), du mot-clé
   *  DEVANT lequel cet effet se place — donc s'affiche et se résout. `0` = avant
   *  tous. Absent ⇒ en queue, l'ancien comportement (aucune migration ; cf.
   *  composed-position.ts). Persisté avec la capacité dans la colonne
   *  `capabilities`. */
  position?: number;
}

// ─── Capacités composables (modèle hybride) ─────────────────────────────────
// Couche compositionnelle bornée : un interpréteur unique exécute ces contenus
// d'effet courants sur un `TargetSpec`. Les mécaniques singulières (Métamorphose,
// Totem, Cycle éternel, auras à périmètre dynamique…) restent curées via
// `Capability.abilityId`.

export type ComposedEffectContent =
  | "deal_damage"
  // SIPHON : les dégâts de `deal_damage`, plus X PV rendus au héros du contrôleur
  // pour chaque cible touchée (1 par point en répartition au hasard).
  | "siphon"
  // DOMINATION : prise de contrôle PERMANENTE de chaque unité ennemie visée,
  // dans la limite des places. Le plafond de coût est `target.maxCost` ; X n'a
  // aucun rôle.
  | "domination"
  | "heal"
  | "buff"
  | "debuff"
  | "draw_cards"
  | "discard"
  | "summon_token"
  | "gain_mana"
  | "destroy"
  | "bounce"
  | "paralyze"
  | "grant_keyword"
  // TRANSFORMATION : chaque unité visée devient une des cartes DÉSIGNÉES
  // (`cardIds`, tirage par unité s'il y en a plusieurs). Même mécanique que la
  // capacité de créature Transformation (`transformer`) : la forme d'origine
  // revient dès que l'unité quitte le plateau.
  | "transformation"
  // APPEL : met en jeu gratuitement, depuis le DECK du contrôleur, la première
  // unité de coût ≤ X qui satisfait le filtre de pool (race / alliance / faction /
  // mot-clé porté). Généralise « Appel de la faction », dont le résolveur curé ne sait
  // viser que la faction de sa PROPRE carte : ici la cible se déclare, ce qui rend
  // possible « un sort qui appelle une unité d'une autre race ».
  | "appel"
  // ÉTAT empoisonné posé sur la cible (−1 PV à chaque fin de tour), à distinguer
  // du DON du mot-clé Poison via grant_keyword (qui, lui, rend la cible
  // empoisonneuse). C'est l'équivalent composé du mot-clé de sort `poison`.
  | "poison"
  // MALÉDICTION composée : chaque unité visée est maudite — exilée au début du
  // prochain tour du contrôleur de l'effet (donc à la fin du prochain tour
  // adverse). Portée par le JOUEUR (PlayerState.maledictions), comme la forme
  // action : un emblème n'a pas de créature source. Plafond de coût :
  // `target.maxCost`, comme Domination ; X n'a aucun rôle.
  | "malediction"
  // NEUTRALISATION composée : chaque unité visée est NEUTRALISÉE pendant X
  // tours (paralysée, toutes ses capacités sans effet — cf. neutralisation.ts).
  // Portée par une CRÉATURE en jeu : tant qu'elle y reste, comme la capacité
  // (X ignoré). Action, emblème, râle : pas de porteuse, donc X tours (absent = 1).
  | "neutralise"
  | "exhumation"
  // RAPPEL composé : renvoie des cartes du cimetière du contrôleur dans sa
  // main. Contrairement au mot-clé (une carte, au choix ou au hasard), il se
  // paramètre : nombre, plafond de coût, et `target.cardKind` pour ne viser
  // que les unités ou que les sorts. X n'a aucun rôle.
  | "rappel"
  // Invoque une créature aléatoire de la collection au coût EXACT X. Comme les
  // Sélections, elle se paramètre par `pool` (race / alliance / faction / mot-clé).
  //
  // DEPUIS LA MAIN ET/OU LE DECK (cf. `invocationDeZone`) : dès qu'elle porte
  // une cible hors plateau, elle met en jeu de VRAIES cartes du contrôleur —
  // `target.count` unités de sa main, de son deck ou des deux (vivier commun,
  // `zonesCumulees`), au choix ou au hasard, filtrées par la cible elle-même
  // (appartenance, mot-clé porté, coût max). X, le filtre de pool et les
  // occurrences n'y jouent aucun rôle. Simple mise en jeu : les effets
  // « à l'arrivée en jeu » de l'unité ne partent pas, comme pour l'Appel.
  | "invocation"
  // APPEL SUPRÊME composé : cherche dans le DECK du contrôleur la carte au coût
  // le plus élevé qui satisfait le filtre de pool (race / alliance / faction /
  // mot-clé porté) et le plafond X (0 = sans plafond), et la met en MAIN (au
  // hasard si égalité). Le mot-clé curé, lui, prend simplement la plus chère.
  | "appel_supreme"
  // TUTEUR : ajoute à la MAIN du contrôleur la carte DÉSIGNÉE (`cardId`),
  // créature ou sort. Aucune cible, aucune amplitude : la carte est nommée à
  // la création. Résolue par id dans les pools du match, complétés au
  // chargement comme pour Compagnons et l'Invocation désignée. Rien si la
  // main est pleine.
  | "tuteur"
  // Révèle 3 cartes de la collection et en garde 1 en main. Comme exhumation,
  // ces deux contenus existent AUSSI en mot-clé curé : la variante composée
  // ajoute le filtre de pool (`ComposedEffect.pool`) et tous les déclencheurs.
  // Alimente le compteur d'Épargne du contrôleur (plafond MAX_EPARGNE). Aucune
  // cible : `magnitude.x` porte le montant ajouté.
  | "epargne"
  // Alimente le compteur de Foi du contrôleur (plafond MAX_FOI). Même contrat
  // que `epargne` : aucune cible, `magnitude.x` porte le montant.
  | "foi"
  // Alimente le compteur de Conquête du contrôleur (palier MAX_CONQUETE).
  // Même contrat : aucune cible, `magnitude.x` porte le montant.
  | "conquete"
  // Alimente le compteur d'Exploration du contrôleur (palier
  // EXPLORATION_PALIER, pioche automatique). Même contrat.
  | "exploration"
  // Arme X contres (actions adverses annulées) ou X exclusions (unités adverses
  // jouées annulées) chez le CONTRÔLEUR — `PlayerState.contresort` /
  // `.exclusion`, comme une action Contresort X / Exclusion X. Aucune cible,
  // aucune unité porteuse : la garde survit à la carte qui l'a posée.
  | "contresort"
  | "exclusion"
  // Divination : le contrôleur regarde les 3 cartes du dessus de son deck, en
  // garde une dessus, les autres passent dessous. Ni cible, ni amplitude.
  // Le joueur CHOISIT partout où une Sélection composée le laisserait choisir
  // (pose, début/fin de tour, emblème…) ; ailleurs la carte est tirée au sort.
  | "divination"
  // ENTRAINEMENT composé : +X/+X permanent aux unités EN MAIN du contrôleur qui
  // sont de la même alliance que la carte porteuse (unité, action, ou carte qui
  // a posé l'emblème). Aucune cible : même règle que la capacité homonyme, mais
  // ouverte à tous les déclencheurs composés, au « ? » sur X et à la case « OU ».
  | "entrainement"
  // USURPATION : +X/+Y à chaque unité visée, multiplié par le nombre de cartes
  // ADVERSES que le contrôleur a jouées depuis la main (cf. usurpationCount).
  | "usurpation"
  // Recycle X cartes du cimetière du camp VISÉ sous son deck. Le camp vient de
  // `target.side` (aucune unité n'est touchée individuellement).
  // ENTERREMENT : les X premières cartes du deck du camp visé partent au
  // cimetière ; avec un filtre de pool, les X premières cartes QUI LE
  // SATISFONT (le deck est parcouru depuis le dessus).
  | "enterrement"
  | "incineration"
  // Détruit l'unité ciblée ; la SOURCE absorbe définitivement ses stats. Sans
  // instance source (effet porté par un sort), l'effet ne fait rien.
  | "devoration"
  // PROFANATION : exile jusqu'à X cartes du cimetière du contrôleur ; la SOURCE
  // gagne +1/+1 par carte exilée. Aucune cible. Il faut une UNITÉ source (muet
  // sur un sort) ; au cimetière ou en main, elle ne s'exile jamais elle-même et
  // son gain est cuit dans la carte.
  | "profanation"
  // TACTIQUE : la SOURCE transmet X de ses capacités PERMANENTES (icône
  // blanche), tirées au hasard, à l'unité visée. Même règle et même code que le
  // mot-clé curé homonyme. Comme `devoration`, l'effet a besoin d'une instance
  // source pour avoir quelque chose à donner : porté par un sort, il ne fait
  // rien. Une cible qui EST la source ne reçoit rien non plus.
  | "tactique"
  // Place l'unité ciblée sous le deck de son propriétaire.
  | "retour_differe"
  // SILENCE : l'unité ciblée perd TOUT — mots-clés, capacités composées, sort
  // appris, boucliers et états — et retombe à ses ATK/PV imprimés. Même corps
  // que la mécanique de sort homonyme, mais ouvert à n'importe quelle cible
  // (« toutes les unités ennemies », « au hasard »…) et à tout déclencheur.
  | "silence"
  // DÉCHAINEMENT X/Y : lance X sorts aléatoires de coût Y de la collection, sur
  // des cibles au hasard. Aucune cible propre (X et Y vivent dans `magnitude`,
  // `randomY` faisant de Y un PLAFOND). L'alignement et le format viennent de
  // la carte source, comme pour la forme curée.
  | "dechainement"
  | "selection"
  // Même mécanique, pool restreint aux SORTS. Le filtre `pool` (race / alliance
  // / faction / mot-clé) ne sait pas exprimer un type de carte : c'est donc un
  // contenu distinct, comme `renfort_royal` l'est de `selection`.
  | "selection_magique"
  // FAVEUR : même vivier que `selection`, mais UNE carte tirée au hasard qui
  // rejoint la main sans passer par une fenêtre de choix. Contenu distinct et
  // non une option de `selection` : c'est le choix, pas le nombre de cartes,
  // qui fait la différence de puissance — et donc de barème.
  | "faveur"
  | "renfort_royal"
  // TRÉSOR : Sélection dont le vivier ne contient que des OBJETS. Contenu
  // distinct (et non `selection` + filtre `cardType`) pour porter son propre
  // nom, sa propre icône et son propre barème.
  | "tresor"
  // FORGE : un objet du vivier (neutre ou alignement de la source, coût ≤ X et
  // ≥ A, filtre de pool) MÉLANGÉ dans le deck du contrôleur, sans révélation.
  | "forge";

/** Spécification de cibles d'un effet composé. Le filtre de COÛT est en place
 *  (`maxCost`) ; les filtres par ATK/déf/rareté et par capacités possédées
 *  restent prévus pour la v2. */
export interface TargetSpec {
  /** Type de cible. "hero" = le héros du bord visé ; "both" = héros + unités ;
   *  "self" = la créature source elle-même (déterministe : ni bord, ni nombre,
   *  ni choix — les autres champs sont ignorés) ; "damage_source" = CE QUI A
   *  BLESSÉ la source, déterministe lui aussi et propre au déclencheur
   *  `on_wound` : la créature coupable si elle est encore en jeu, sinon le
   *  héros de son camp quand le contenu sait toucher un héros (dégâts, soin),
   *  sinon rien. Sous tout autre déclencheur, l'effet ne fait rien. */
  entity: "unit" | "hero" | "both" | "self" | "damage_source"
    // OBJETS (sur la table : la zone `items` ; ailleurs : les cartes objet de
    // la zone). « unit_or_item » = unités ET objets. Un objet n'est pas une
    // unité : seuls les contenus qui le prévoient le proposent (buff, renvoi,
    // retour différé, silence, exhumation, rappel).
    | "item" | "unit_or_item";
  /** Nombre d'unités impactées : un entier, ou "all" pour tout le pool filtré. */
  count: number | "all";
  /** Bord visé. */
  side: "ally" | "enemy" | "any";
  /** Appartenance, à DEUX niveaux :
   *   • dans une même liste, les valeurs sont ALTERNATIVES (race Elfes OU Nains) ;
   *   • entre les listes, elles se CUMULENT (race Elfes ET faction Les Sylvains).
   *  Une liste absente ou vide ne filtre rien. Cumulatif aussi avec `maxCost`. */
  membership?: { alliance?: string[]; race?: string[]; faction?: string[] };
  /** Coût maximum de la carte visée : ne gardent le pool que les cartes dont le
   *  `mana_cost` IMPRIMÉ est ≤ à cette valeur. Cumulatif avec `membership` (ET
   *  logique), et sans effet sur les héros — un héros n'a pas de coût.
   *
   *  Coût IMPRIMÉ et non coût payé : une fois en jeu, une unité n'a plus de coût
   *  courant (les remises de Concentration/Tempo vivent sur l'instance au moment
   *  où on la joue, pas après). C'est aussi le coût que lit déjà le plafond
   *  d'Exhumation, donc la même notion partout.
   *
   *  Absent ⇒ aucun plafond. `0` est une valeur LÉGITIME (ne garder que les
   *  jetons à coût nul) : la distinction se fait sur `undefined`, jamais sur la
   *  fausseté du nombre. */
  maxCost?: number;
  /** NATURE de la carte visée : ne garder que les unités, ou que les sorts.
   *  Absent ⇒ les deux. Pensé pour les zones hors plateau (cimetière, main,
   *  deck), où sorts et unités cohabitent ; sur le plateau il n'y a que des
   *  unités et le filtre est sans effet. Cumulatif avec le reste (ET logique). */
  cardKind?: "creature" | "spell";
  /** MOT-CLÉ porté : ne garde que les cartes qui ont cette capacité (id du
   *  registre ABILITIES — une unité, une action ou un objet la portent sous le
   *  même id). Absent ⇒ aucun filtre. Cumulatif avec le reste (ET logique). */
  keywordId?: string;
  /** Zone où chercher les cibles. */
  location: "board" | "hand" | "deck" | "graveyard";
  /** Zones visées EN PLUS de `location`, lues seulement quand `count` vaut
   *  "all" (cf. zonesDeCible) — ou quand `zonesCumulees` le demande. Absent ⇒
   *  `location` seule. */
  extraLocations?: ("board" | "hand" | "deck" | "graveyard")[];
  /** VIVIER COMMUN : les zones de `extraLocations` comptent aussi pour un
   *  NOMBRE de cibles (au choix ou au hasard), et plus seulement pour
   *  « toutes ». Posé par l'Invocation depuis la main ET le deck, dont chaque
   *  unité se prend indifféremment dans l'une ou l'autre. Un drapeau explicite
   *  plutôt que la seule présence de `extraLocations` : celle-ci peut survivre
   *  en base à un passage de « toutes » à un nombre. */
  zonesCumulees?: boolean;
  /** Désignation :
   *  - "choice"    : cibles choisies par le joueur (un slot de ciblage par cible) ;
   *  - "random"    : `count` cibles tirées au sort, chacune subit l'effet plein ;
   *  - "automatic" : le moteur applique l'effet à tout le pool filtré sans choix
   *                  ni hasard (pertinent pour count = "all") ;
   *  - "scatter"   : RÉPARTITION AU HASARD, passe par passe, avec REMISE — deux
   *                  passes peuvent retomber sur la même cible, si bien que le
   *                  nombre de cibles DISTINCTES varie de 1 au nombre de passes.
   *                  C'est là tout l'intérêt : « 1 à 2 créatures », pas « 2 ».
   *                  Le nombre de passes dépend du contenu, car `x` n'y désigne
   *                  pas la même chose :
   *                    • deal_damage / heal : `x` EST le total de points, servis
   *                      1 par passe (`count` ignoré) ;
   *                    • tout autre contenu : `x` est l'amplitude de l'effet
   *                      (buff +X/+Y…) ou n'a pas de sens (paralyze, destroy) —
   *                      le nombre de passes vient de `count`, et chaque passe
   *                      applique l'effet ENTIER. */
  designation: "choice" | "random" | "automatic" | "scatter";
}

export interface ComposedEffect {
  content: ComposedEffectContent;
  /** Amplitude : `x` (montant générique), `y` (PV pour buff/debuff +X/+Y).
   *
   *  `randomX` / `randomY` : la valeur est TIRÉE AU HASARD entre 1 et le nombre
   *  saisi, qui devient donc un PLAFOND. Le tirage a lieu une seule fois, au
   *  moment où l'effet entre dans la pile — jamais deux fois, sans quoi le
   *  sélecteur de cibles et la résolution verraient deux nombres différents
   *  (cf. `getComposedGraveyardTargets`, dont le pool dépend de X).
   *
   *  EXCEPTION — `content: "invocation"` : `randomX` ne tire pas X, il fait de
   *  X un PLAFOND de coût (créature au hasard parmi celles de coût 1 à X),
   *  comme le `randomY` de Déchainement. Un tirage de coût suivi d'un coût
   *  EXACT rendait l'effet muet dès qu'un palier n'a pas de candidat. */
  magnitude?: { x?: number; y?: number; randomX?: boolean; randomY?: boolean;
    /** Plancher A d'un coût « au hasard » (Sélections, Faveur, Invocation) :
     *  coût tiré entre A et X. Sans effet hors `randomX`. */
    minX?: number };
  /** Spécification de cibles. Absent ⇒ effet sur le contrôleur (pioche, mana…). */
  target?: TargetSpec;
  /** NOMBRE D'OCCURRENCES : combien de fois le contenu se REJOUE, d'affilée.
   *
   *  Réservé aux contenus « sans cible en jeu » qui n'agissaient qu'une fois —
   *  Appel, Appel Suprême, Invocation, Tuteur et les trois Sélections (cf.
   *  OCCURRENCE_CONTENTS). Les autres expriment déjà leur multiplicité par
   *  `target.count` : leur en donner une seconde n'aurait fait que semer le
   *  doute sur celle qui compte.
   *
   *  Absent ou ≤ 1 ⇒ une seule passe, exactement comme avant (aucune migration,
   *  et le premier passage reste rigoureusement identique — même germe de
   *  tirage, même id de déclencheur).
   *
   *  Chaque passe est INDÉPENDANTE : une Sélection ×3 ouvre trois fenêtres
   *  successives de trois cartes, et rien n'empêche une carte d'y reparaître.
   *  Sur les contenus qui puisent dans le DECK (Appel, Appel Suprême), la carte
   *  sortie ne peut évidemment plus ressortir — d'où « les N premières » et
   *  « les N plus chères ». Sur les formes à cartes NOMMÉES (Invocation
   *  désignée, Tuteur), c'est la liste ENTIÈRE qui se rejoue : [A, B] ×3 = A B
   *  A B A B.
   *
   *  On s'arrête en chemin dès qu'il n'y a plus de place (plateau, main) ou
   *  plus de candidat : une passe qui ne peut rien faire interrompt les
   *  suivantes plutôt que de tourner à vide. */
  occurrences?: number;
  /** content === "grant_keyword" : id de l'ability conférée. */
  grantAbilityId?: string;
  /** content === "grant_keyword" : déclencheur que la capacité conférée portera
   *  SUR SON NOUVEAU PORTEUR — « conférer Tempête X, qui partira à sa mort ».
   *
   *  Sans lui, une capacité curée conférée retombait sur son mode par défaut
   *  (entrée en jeu) alors que la cible est DÉJÀ en jeu : elle ne se déclenchait
   *  jamais. C'est ce qui limitait le don aux seules capacités passives.
   *
   *  Absent ⇒ déclencheur naturel de la capacité (`triggerForCreatureMode` avec
   *  un mode indéfini) : `automatic` pour les passives, `on_death` pour les
   *  râles d'agonie. Ignoré par celles qui n'ont qu'un seul déclencheur possible. */
  grantTrigger?: CapabilityTrigger;
  /** content === "grant_keyword" avec `grantAbilityId: "_composed"` : l'EFFET
   *  COMPOSÉ conféré, entier — son déclencheur chez la nouvelle porteuse, son
   *  contenu, son amplitude et SES cibles (« confère : à la fin du tour, dévore
   *  une unité au hasard du cimetière adverse »). Le moteur le recopie dans les
   *  capacités de la carte receveuse sous un nouvel uid ; `uid` est ignoré. */
  grantCapability?: Capability;
  /** RETARD X du don (`grantTrigger: "on_delay"`) : tours avant le
   *  déclenchement (1–3). Le décompte démarre AU DON. */
  grantDelay?: number;
  /** Don de POSITIONNEMENT : la place exigée chez la receveuse. Absent ⇒ gauche. */
  grantPosition?: import("./position").Position;
  /** content === "summon_token" : token à invoquer.
   *  content === "grant_keyword" + Convocation (X ou simple) : token que la
   *  Convocation CONFÉRÉE créera. Le moteur le lit sur la carte porteuse
   *  (`convocation_token_id`) ; sans lui, une créature qui n'a pas de
   *  Convocation à elle recevait une capacité muette. */
  tokenId?: number | null;
  /** content === "invocation" : carte DÉSIGNÉE à invoquer (id de la table
   *  `cards`), choisie à la création. Renseignée, elle REMPLACE le tirage
   *  aléatoire : X, le filtre de pool et l'alignement ne comptent plus. La
   *  carte est résolue par id dans les pools du match, complétés au chargement
   *  comme pour Compagnons (cf. page du match). Une créature seulement.
   *  content === "tuteur" : forme LEGACY à une seule carte (cf. `cardIds`). */
  cardId?: number | null;
  /** content === "tuteur" : cartes DÉSIGNÉES ajoutées à la main, dans l'ordre,
   *  DOUBLONS PERMIS (désigner deux fois la même carte en donne deux
   *  exemplaires) — même contrat que `linkedCardIds` des Compagnons.
   *  content === "invocation" : créatures DÉSIGNÉES invoquées dans l'ordre
   *  (une Invocation multiple désignée), jusqu'au plateau plein.
   *  Prime sur `cardId` quand renseignée ; lecture unique dans `tuteur.ts`. */
  cardIds?: number[];
  /** content === "selection" / "renfort_royal" : restriction du POOL de cartes
   *  révélées, EN PLUS des règles de base (rareté Commune, coût ≤ X, alliances de
   *  l'alignement de la carte source). Volontairement distinct de `target` : on
   *  ne désigne pas une entité en jeu mais on filtre des cartes candidates hors
   *  jeu — un `TargetSpec` ferait suspendre la pile d'effets sur un choix de
   *  cible plateau qui n'existe pas (cf. frameNeedsChoice). */
  pool?: ComposedPoolFilter;
  /** content === "discard" : QUI défausse. Absent ⇒ l'adversaire du porteur,
   *  comme toujours (aucune migration). `active` = le joueur dont c'est le tour
   *  au moment où l'effet se résout, quel que soit le propriétaire de la carte
   *  — « à la fin de chaque tour, le joueur actif défausse 1 carte ». `both` :
   *  chaque joueur défausse X cartes, le joueur actif d'abord. */
  discardVictim?: DiscardVictim;
}

export type DiscardVictim = "opponent" | "self" | "active" | "both";

/** Filtre du pool de cartes proposées par une Sélection composée. Champs
 *  cumulatifs (ET logique) ; un champ absent ne filtre rien. */
export interface ComposedPoolFilter {
  race?: string;
  alliance?: string;
  faction?: string;
  /** Id moteur d'une ability : ne garde que les cartes qui la portent. */
  keywordId?: string;
  /** Type de carte : ne garde que les unités, les sorts ou les objets.
   *  Proposé par l'éditeur pour les Sélections (1 parmi 3, Royale) et Faveur. */
  cardType?: CardType;
  /** Coût de mana imprimé minimum (inclus). Proposé pour la défausse composée. */
  minCost?: number;
}

// --- Composable effects ---
// @deprecated Arbre d'effets génériques typé mais non utilisé en jeu. Conservé
// le temps de la refonte (cf. plan), superseded par le modèle Capability
// ci-dessus ; sera supprimé en phase de nettoyage.

export type AtomicEffectType =
  | "deal_damage"
  | "heal"
  | "buff"
  | "debuff"
  | "draw_cards"
  | "discard"
  | "grant_keyword"
  | "remove_keyword"
  | "summon_token"
  | "resurrect"
  | "gain_mana"
  | "paralyze"
  | "destroy"
  | "steal"
  | "transform"
  | "bounce";

export interface AtomicEffect {
  type: AtomicEffectType;
  target_slot?: string;    // references SpellTargetSlot.slot
  amount?: number;
  attack?: number;
  health?: number;
  keyword?: Keyword;
  race?: string;           // for summon_token (legacy — token race, fallback when tokenId absent)
  tokenId?: number | null; // for summon_token — id from token_templates (preferred over race)
}

// --- Condition system ---

export type ConditionType =
  | "target_destroyed"
  | "board_count"
  | "hand_count"
  | "hero_hp_below"
  | "race_match"
  | "alliance_match"
  | "graveyard_count"
  | "mana_remaining"
  | "has_keyword";

export interface SimpleCondition {
  type: ConditionType;
  target_slot?: string;
  comparator?: ">=" | "<=" | "==" | ">";
  value?: number | string;
  side?: "allied" | "enemy";
}

export interface CompoundCondition {
  op: "AND" | "OR" | "NOT";
  conditions: SpellCondition[];
}

export type SpellCondition = SimpleCondition | CompoundCondition;

// --- Effect tree (if/then/else) ---

export interface ConditionalEffectNode {
  condition: SpellCondition;
  then: SpellEffectNode[];
  else?: SpellEffectNode[];
}

export type SpellEffectNode = AtomicEffect | ConditionalEffectNode;

// --- Top-level composable structure ---

export interface SpellComposableEffects {
  targets: SpellTargetSlot[];
  effects: SpellEffectNode[];
}

// --- Spell resolution context (engine internal) ---

export interface SpellResolutionContext {
  state: GameState;
  caster: PlayerState;
  opponent: PlayerState;
  card: Card;                          // the spell card being played
  targetMap: Record<string, string>;
  results: Record<string, boolean>;
  /** Coût en mana RÉELLEMENT payé pour ce sort, toutes réductions appliquées.
   *  Lu par Discipline, qui compare sa parité à celle du plateau du lanceur.
   *  Le `Card` seul ne suffit pas : Concentration grave sa réduction sur
   *  l'INSTANCE, laquelle a déjà quitté la main quand le sort se résout.
   *  Sur un sort relancé ou déchaîné, rien n'a été payé — c'est alors le coût
   *  qu'il aurait coûté depuis la main, sans réduction d'instance. */
  realManaCost: number;
}

/** Cycle de vie d'une carte (supabase-migration-card-status.sql).
 *  - `draft`    brouillon : invisible aux joueurs (RLS), réservé admin/testeur ;
 *  - `playable` publiée, active ;
 *  - `retired`  retirée provisoirement — visible grisée, injouable ;
 *  - `excluded` exclue définitivement — même effet que `retired`. */
export type CardStatus = "draft" | "playable" | "retired" | "excluded";

export const CARD_STATUSES: readonly CardStatus[] = ["draft", "playable", "retired", "excluded"];

export interface Card {
  id: number;
  name: string;
  mana_cost: number;
  card_type: CardType;
  attack: number | null;
  health: number | null;
  effect_text: string;
  flavor_text?: string | null;
  keywords: Keyword[];
  // Mode metadata for keywords that fire outside the default on-play trigger
  // (death rattle or tap-activated). Optional sidecar to `keywords`: when a
  // keyword appears here it is ALSO listed in `keywords` (icon/label
  // resolution stays driven by the string array). A keyword may appear
  // multiple times in different modes (e.g. Convocation X on-play AND
  // Convocation X on-tap). The field uses snake_case to match the
  // Supabase column name (`keyword_instances`) for direct row mapping.
  keyword_instances?: KeywordInstance[] | null;
  spell_effect?: SpellEffect | null;          // Legacy — will be removed
  /** @deprecated Superseded by `capabilities`. Lecture-fallback uniquement
   *  pendant le déploiement phasé (cf. plan refonte des capacités). */
  spell_keywords: SpellKeywordInstance[] | null;
  spell_effects: SpellComposableEffects | null;
  /** Modèle de capacité unifié (colonne JSONB `capabilities`). Source de vérité
   *  à partir de la phase D ; `null`/absent ⇒ carte non backfillée, le moteur
   *  retombe sur `deriveCapabilities(card)` à partir des structures legacy. */
  capabilities?: Capability[] | null;
  image_url: string | null;
  illustration_prompt?: string | null;
  alliance?: string;
  race?: string;
  /** Seconde race facultative (unité bi-race, ex. Elfes + Aigles Géants pour un
   *  elfe chevauchant un aigle). Peut venir d'une autre alliance que la carte.
   *  Toute mécanique de race la compte comme la première : lire les races via
   *  `cardRaces` / `hasRace` (races.ts), jamais `card.race` seul. */
  race2?: string | null;
  faction?: string;
  /** Troisième niveau, purement NARRATIF (docs/CLANS-PAR-FACTION.md) : aucune
   *  règle ne le lit. Sert au nom et à l'univers. Absent sur la plupart des
   *  cartes tant que le renommage faction par faction n'est pas terminé. */
  clan?: string | null;
  rarity?: string;
  card_alignment?: string;
  convocation_token_id?: number | null;
  convocation_tokens?: ConvocationTokenDef[] | null;
  lycanthropie_token_id?: number | null;
  // Entraide: race targeted by this card's "Entraide" keyword. While in hand,
  // mana cost is reduced by 1 per allied creature whose race matches this
  // value (recomputed dynamically). Null when the keyword isn't carried.
  entraide_race?: string | null;
  // Set on instance Cards spawned by the engine when a token is summoned —
  // points to the originating token_template so renderers can fetch the
  // visual / name without guessing by race.
  token_id?: number | null;
  /** Vrai sur la carte MACHINE construite par Invention (id -1, aucune ligne
   *  en base) : le rendu en tire son nom traduit. */
  machine?: boolean;
  /** Machine habillée par un modèle du set « Inventions » : id du modèle, pour
   *  en traduire le nom (la machine elle-même garde l'id -1). */
  machineTemplateId?: number;
  set_id?: number | null;
  /** Carte proposée par les TIRAGES (Sélection, Invocation X, Concentration…) ?
   *  `false` l'en écarte, sans cesser d'être collectionnable, deck-able,
   *  piochable ni jouable — cf. `excludeNonDiscoverable`. `undefined` vaut
   *  découvrable : un chemin qui ne sélectionne pas la colonne ne doit pas faire
   *  disparaître la carte des pools en silence. */
  discoverable?: boolean | null;
  /** Carte constructible en DECK ? `false` = « hors deck » : jamais dans un
   *  deck, ni dans la collection, ni dans un tirage — elle n'arrive en partie
   *  que désignée par une autre carte (Invocation désignée, Tuteur,
   *  Transformation, Compagnons), cf. `estAjoutableAuDeck` et `tirables`.
   *  `undefined` vaut constructible, comme pour `discoverable`. */
  deckable?: boolean | null;
  /** Cycle de vie (colonne `status`) — cf. `CardStatus`. `undefined` vaut
   *  JOUABLE : un chemin qui ne sélectionne pas la colonne ne doit pas rendre
   *  une carte injouable en silence. */
  status?: CardStatus | null;
  /** Motif du dernier changement de statut, affiché sur le badge. */
  status_reason?: string | null;
  status_changed_at?: string | null;
  card_year?: number | null;
  card_month?: number | null;
  sfx_play_url?: string | null;
  sfx_death_url?: string | null;
  /** Bruitage du paiement du coût d'EXIL (cartes déchirées au deck). */
  sfx_exile_url?: string | null;
  // Alternative costs (additional, cumulative with mana_cost). Null/0 = inactive.
  // Not reducible by Canalisation/Entraide — those touch only mana_cost.
  life_cost?: number | null;
  discard_cost?: number | null;
  sacrifice_cost?: number | null;
  /** EXIL : nombre de cartes retirées du dessus de VOTRE deck. Elles ne
   *  rejoignent pas le cimetière — ni Exhumation, ni Résurrection, ni Rappel ne
   *  peuvent les récupérer. Rapproche d'autant la fatigue. */
  exile_cost?: number | null;
  /** REPLI : nombre de cartes de VOTRE MAIN replacées sur le dessus de votre
   *  deck. Rien n'est perdu — on les repiochera : ce qui est payé, c'est le
   *  tempo (la main rétrécit tout de suite, et la prochaine pioche est déjà
   *  dépensée). La carte repliée n'est jamais révélée à l'adversaire. */
  topdeck_cost?: number | null;
  /** RETRAITE : créatures du plateau remontées en main. Null/0 = inactif. */
  retreat_cost?: number | null;
  /** ÉVEIL : coût ALTERNATIF au coût en mana, payé en PLUSIEURS TOURS.
   *
   *  Seul de sa famille : les cinq champs ci-dessus sont des coûts ADDITIONNELS
   *  (ils s'ajoutent au mana), celui-ci le REMPLACE. Jouer une carte pour son
   *  coût d'éveil, c'est la retirer du jeu avec ce nombre de points, puis y
   *  verser du mana tour après tour ; au dernier point elle entre en jeu comme
   *  si elle venait de la main. Ce n'est donc pas une remise : c'est du TEMPS
   *  échangé contre du mana immédiat.
   *
   *  Incompressible, comme les coûts additionnels : ni Canalisation, ni
   *  Entraide, ni Concentration, ni Chant n'y touchent — seul `mana_cost` est
   *  réductible.
   *
   *  Null/0 = pas d'éveil, la carte ne se joue que normalement. */
  eveil_cost?: number | null;
  /** OBJETS — coût d'ÉQUIPEMENT, en mana, distinct du coût de lancement
   *  (`mana_cost`) qui n'a servi qu'à poser l'objet sur la table.
   *
   *  Se paie à CHAQUE équipement, y compris pour déplacer l'objet d'une
   *  créature à une autre : c'est le levier tactique de la mécanique, pas un
   *  second paiement d'entrée. Un objet déséquipé (son porteur est mort) se
   *  rééquipe donc au même prix.
   *
   *  Null/0 = équipement GRATUIT, ce qui est un choix d'auteur légitime.
   *  N'a aucun sens hors d'une carte `item` ; le moteur l'ignore ailleurs. */
  equip_cost?: number | null;
}

/** Frontière temporelle À L'INTÉRIEUR d'une action, pour l'animation seule.
 *
 *  `mort` : les créatures tuées ont quitté le plateau, leurs RÂLES D'AGONIE
 *  n'ont pas encore résolu. Sans elle, les dégâts d'un râle étaient peints avec
 *  la salve qui avait tué son porteur, donc AVANT l'animation de mort qui les
 *  déclenche — alors que le SON du râle, lui, était déjà joué au bon moment :
 *  le même effet sortait en deux moitiés inversées.
 *
 *  `pioche` : la carte piochée a rejoint la main, son déclencheur « à la pioche »
 *  n'a pas encore résolu. Sépare ce qui précède la pioche (effets de fin de tour,
 *  d'invocation…) de ce que la pioche a provoqué.
 *
 *  `effet` : un effet d'un sort à effets multiples vient d'être entièrement
 *  résolu, morts et râles compris ; le suivant n'a pas commencé. C'est la règle
 *  « Tempête 3 se résout entièrement avant Déchainement », que le moteur applique
 *  depuis le 2026-08-01 mais que l'écran aplatissait encore.
 *
 *  Les frontières sont posées dans l'ORDRE CHRONOLOGIQUE de l'action, et le
 *  store déroule les intervalles dans cet ordre. `mort` et `effet` se RÉPÈTENT
 *  (un sort à trois effets en pose plusieurs) ; `pioche` reste unique — plusieurs
 *  cartes piochées dans la même action partagent une seule révélation. */
export type AnimationCheckpointLabel = "mort" | "effet" | "pioche";

/** Type de set. `special` = ses cartes sont écartées des tirages aléatoires et
 *  semi-aléatoires de la COLLECTION (Sélection, Invocation, Déchainement,
 *  Concentration, Épargne). Elles restent jouables et deck-ables : la
 *  restriction ne porte que sur les offres que le joueur n'a pas construites.
 *  D'autres particularités viendront — d'où un type plutôt qu'un booléen. */
export type CardSetType = "base" | "special";

export interface CardSet {
  id: number;
  name: string;
  code: string;
  icon: string;
  /** Absent sur les lignes antérieures à la migration ⇒ traité comme "base". */
  type?: CardSetType;
  /** Icône IMPORTÉE (URL publique). Prioritaire sur `icon` là où une image peut
   *  être rendue. Les `<option>` HTML n'acceptant que du texte, ils continuent
   *  d'afficher l'emoji — d'où la coexistence des deux champs. */
  icon_url?: string | null;
  released_at?: string | null;
}

// Matrice 2×2 : Mode (Classique/Expert) × Étendue (Standard/Étendu).
//  - Classique : uniquement les cartes Communes.
//  - Expert    : cartes non-communes autorisées (plafonnées par les slots de rareté).
//  - Standard  : rotation ~2 ans (par mois+année, cf. isWithinTwoYears).
//  - Étendu    : toutes les cartes depuis le début du jeu.
export type DeckMode = 'classique' | 'expert';
export type DeckExtent = 'standard' | 'etendu';
export type FormatCode = `${DeckMode}-${DeckExtent}`;

export interface GameFormat {
  id: number;
  code: FormatCode;
  name: string;
  description?: string | null;
  is_active: boolean;
}

export interface FormatSet {
  format_id: number;
  set_id: number;
}

// In-game card instance (a card on the board or in hand with runtime state)
export interface CardInstance {
  instanceId: string;
  card: Card;
  /** ESPIONNAGE : la carte, EN MAIN, a été révélée à l'adversaire. Elle le
   *  reste tant qu'elle ne quitte pas la main ; le balayage de fin d'action
   *  (`oublierRevelationsHorsMain`) l'efface partout ailleurs, et une carte qui
   *  revient en main est donc de nouveau cachée. Une mutation en main l'efface
   *  aussi (nouvelle carte). Absent ⇒ cachée. */
  revelee?: true;
  /** ATK / PV IMPRIMÉS de la carte, figés à la création de l'instance.
   *  Indispensables parce que `card.attack` / `card.health` NE SONT PAS la base :
   *  tous les buffs permanents (Renforcement, Gloire, Entrainement, buff composé,
   *  Affaiblissement) y sont cuits, si bien que la valeur d'origine serait sinon
   *  définitivement perdue. Seul consommateur aujourd'hui : le Silence, qui
   *  ramène l'unité à ces valeurs (cf. stripBoostsToBase).
   *  Optionnels : les snapshots `match_state` d'avant l'ajout ne les portent pas
   *  — tout lecteur doit se replier sur `card.attack` / `card.health`.
   *  NB : un clone de Dédoublement naît de la carte DÉJÀ buffée de sa source,
   *  donc sa « base » à lui inclut ces buffs — cohérent avec la règle du clone. */
  baseAttack?: number;
  baseHealth?: number;
  currentAttack: number;
  currentHealth: number;
  maxHealth: number;
  // Mode/couleur de l'effet composé ayant appliqué le DERNIER buff/debuff de
  // stats à cette instance (posé depuis composedStrikeMode). Purement cosmétique
  // (hors hash) : lu par le store pour teinter le popup « +X/+Y » / « -X/-Y »
  // avec la couleur de l'effet (ex. rose #E735F6 pour un buff « à l'attaque »).
  // Remis à undefined au début de chaque applyAction ; undefined ⇒ couleur par
  // défaut du popup.
  lastBuffMode?: KeywordMode;
  hasAttacked: boolean;
  hasSummoningSickness: boolean;
  hasDivineShield: boolean;
  // Keyword runtime state
  attacksRemaining: number;
  isPoisoned: boolean;
  /** PESTE : unité pestiférée. Perd 1 PV à la fin du tour de son contrôleur ; à
   *  sa mort, la maladie passe à une autre unité saine au hasard (deux camps).
   *  Posée par l'action Peste, ou native (carte qui porte la capacité). Retirée
   *  par Bénédiction et en quittant le plateau sans mourir. Absent ⇒ saine.
   *  Vérité de jeu — hachée. */
  isPlagued?: boolean;
  hasUsedResurrection: boolean;
  /** Déclencheur « Sous 15 PV » (on_low_hp) : une seule fois par instance,
   *  jamais réarmé (même si le héros est resoigné au-dessus du seuil). Champ
   *  optionnel : undefined ⇒ pas encore déclenché (snapshots antérieurs).
   *  Vérité de jeu durable — hashée, mutée uniquement sous applyAction. */
  lowHpTriggerFired?: boolean;
  /** SYNERGIE X — capacité choisie par le joueur à l'arrivée en jeu : chaque
   *  déclenchement de cette capacité (toute source, tout joueur) donne +X/+X à
   *  cette créature. Absent ⇒ pas encore choisie. Effacée par Silence, retour
   *  en main et mort. Vérité de jeu — hachée. */
  /** NEUTRALISATION composée : tours restants pendant lesquels cette unité est
   *  neutralisée par un EFFET (action, emblème, effet de créature), en plus de
   *  toute porteuse adverse. Décompté à chaque fin de tour de son contrôleur,
   *  comme la paralysie. Vérité de jeu — hachée. */
  neutralisationTurnsLeft?: number;
  /** NEUTRALISATION composée portée par une CRÉATURE : unités que cette
   *  créature-ci neutralise TANT QU'ELLE EST EN JEU (comme la capacité). Effacé
   *  quand elle quitte le plateau ou subit un Silence. Hachée. */
  neutralisationComposeIds?: string[];
  synergieAbilityId?: string;
  /** SYNERGIE X — clés des sources déjà comptées CE TOUR (`c:<instanceId>` créature, `s:<n>` lancement
   *  de sort, `h:<joueur>` héros, `e:<joueur>:<i>` emblème). Vidé à chaque bascule de tour. Hachée. */
  synergieSourcesThisTurn?: string[];
  // Tap state — true while the creature is "engaged" (MTG-style 45°
  // rotation). Set when the creature attacks OR when it tap-activates a
  // keyword; reset in startTurn for the outgoing player. Untapped state
  // is the only one that allows attacks and tap activations.
  tapped: boolean;
  fureurActive: boolean;
  fureurATKBonus: number;
  /** TEMPO (Lune, Soleil) : bonus DÉJÀ gravé dans la copie de carte que porte
   *  cette instance.
   *
   *  Un bonus de tempo ne peut pas vivre dans un drapeau de module comme celui
   *  de Chant : côté créature il dure toute la vie de l'unité. Il est donc
   *  écrit dans les valeurs elles-mêmes (`stampTempoBonus`), et ce champ garde
   *  la trace de ce qui a été écrit.
   *
   *  UN SEUL champ pour les deux capacités, et c'est suffisant : leurs
   *  conditions s'excluent, une carte n'en reçoit jamais qu'un à la fois.
   *
   *  CUMULATIF depuis le 2026-12-30 : chaque pose faite condition remplie
   *  ajoute son bonus au total ; une pose hors condition ne retire rien.
   *
   *  Optionnel : les instances sérialisées avant l'ajout du champ ne le portent
   *  pas (lire avec `?? 0`). */
  tempoApplied?: number;
  targetsAttackedThisTurn: string[];
  // Esquive: auto-dodge first attack each turn (reset at turn start)
  esquiveUsedThisTurn: boolean;
  // Ombre: stealth — untargetable until unit acts (attack or ability)
  ombreRevealed: boolean;
  // Corruption: IDs of units stolen (returned at end of turn)
  corruptionStolenIds: string[];
  // Contresort X : garde de l'UNITÉ. `contresortActive` dit si elle est armée,
  // `contresortCharges` combien de sorts adverses elle annule encore. Charges
  // absentes sur une garde armée ⇒ 1 (instances d'avant Contresort X). Ne
  // s'écrivent que par armerGarde / consommerGarde (engine.ts).
  contresortActive: boolean;
  contresortCharges?: number;
  // TRANSFORMATION : la carte d'ORIGINE, tant que l'instance joue sous une autre
  // forme. Restaurée dès que l'instance quitte le plateau (main, deck,
  // cimetière) — cf. restaurerFormesDOrigine. Absent ⇒ forme d'origine.
  formeOrigine?: Card;
  // Exclusion X : garde de l'UNITÉ contre les invocations d'unités adverses —
  // nombre d'invocations qu'elle annule encore (absent ou 0 ⇒ désarmée).
  exclusionCharges?: number;
  // Malédiction: instanceId of cursed enemy (exiled next turn)
  maledictionTargetId: string | null;
  // Malédiction à portée « toutes » : cibles SUPPLÉMENTAIRES exilées en même
  // temps que `maledictionTargetId` (qui garde la première).
  maledictionExtraIds?: string[];
  // Paralysie: is this unit paralyzed (can't attack next turn)
  isParalyzed: boolean;
  // Entrave X : nombre de tours de son CONTRÔLEUR pendant lesquels l'unité reste
  // paralysée, tour en cours compris (décrémenté à chaque fin de tour de son
  // camp). Absent ⇒ 1, la durée historique — cf. `paralyser` dans le moteur.
  paralysisTurnsLeft?: number;
  /** RETARD X en cours : capacités armées quand la carte a été JOUÉE, avec les
   *  tours restants (décomptés au début de chaque tour de son contrôleur).
   *  Effacé à toute remise en jeu (returnInstanceToPlay). */
  retards?: RetardEntry[];
  // Loyauté: permanent on-summon bonus
  loyauteATKBonus: number;
  loyautePVBonus: number;
  // Generic permanent on-summon ATK bonus (profanation, sacrifice, suprématie, ombre_du_passe, vampirisme)
  summonBonusATK: number;
  /** OBJET ÉQUIPÉ — porté par l'OBJET, et pointant vers sa créature.
   *
   *  Source de vérité UNIQUE du lien porteur↔objet. Le sens inverse (« que
   *  porte cette créature ? ») se dérive en balayant les objets du joueur, ce
   *  qui coûte au plus huit comparaisons. Deux pointeurs croisés auraient été
   *  plus rapides à lire et se seraient désynchronisés au premier chemin de
   *  retrait oublié — et il y en a beaucoup (mort, Remontée, métamorphose,
   *  Conquête, Domination…).
   *
   *  Le lien est d'ailleurs AUTO-RÉPARANT : `recalculateAuras` le coupe dès que
   *  le porteur n'est plus sur le plateau de son camp, quelle que soit la
   *  raison de son départ. Aucun chemin de retrait n'a donc à le savoir. */
  equippedToInstanceId?: string | null;
  /** PV apportés par l'objet équipé, côté PORTEUR. Comptabilité par
   *  DIFFÉRENTIEL, exactement comme `auraHealthBonus` : le champ mémorise ce
   *  qui est déjà intégré aux PV max, et seul l'écart est appliqué. Sans quoi
   *  poser puis retirer un objet soignerait la créature à chaque recalcul. */
  equipHealthBonus?: number;
  // Aura health bonus (commandement) — tracked to adjust HP when aura changes
  auraHealthBonus: number;
  // Aura health bonus (sang mêlé) — dynamic PV bonus, tracked separately from
  // auraHealthBonus so the two dynamic +PV auras don't clobber each other.
  sangMeleHealthBonus: number;
  // Aura health bonus (force des ancêtres) — +Y PV dynamique tant que le
  // cimetière du propriétaire compte ≥7 créatures. Optionnel : les instances
  // sérialisées avant l'ajout du champ n'en disposent pas (lire avec ?? 0).
  forceAncetresHealthBonus?: number;
  /** Bonus de PV de Seuil Sacrificiel, même comptabilité par différentiel que
   *  `forceAncetresHealthBonus`. Optionnel : les instances sérialisées avant
   *  l'ajout du champ n'en disposent pas (lire avec ?? 0). */
  seuilSacrificielHealthBonus?: number;
  /** Bonus de PV de Pureté, même comptabilité par différentiel que
   *  `forceAncetresHealthBonus`. Optionnel : les instances sérialisées avant
   *  l'ajout du champ n'en disposent pas (lire avec ?? 0). */
  pureteHealthBonus?: number;
  /** Bonus de PV de Positionnement, même comptabilité par différentiel. */
  positionnementHealthBonus?: number;
  /** @deprecated Ancien compteur d'Esprit de corps (créatures jouées), plus lu
   *  ni écrit : gardé pour les snapshots `match_state` qui le portent encore. */
  espritDeCorpsCounted?: boolean;
  /** USURPATION : cette instance, carte ADVERSE posée depuis la main, a
   *  elle-même incrémenté `PlayerState.usurpationPlayed`. Elle s'exclut donc de
   *  son propre décompte, à tous ses déclencheurs. Optionnel (lire avec `?? false`). */
  usurpationCounted?: boolean;
  /** APPRENTISSAGE — le sort que cette créature a MÉMORISÉ.
   *
   *  On garde l'INSTANCE retirée de la main, pas une `Card` nue : elle porte
   *  déjà un instanceId unique, et c'est ce qui permet de rejouer toute la
   *  machinerie de coûts et de ciblage de `playCard` sans en dupliquer une
   *  ligne (mêmes gardes de défausse, de repli, de sacrifice…).
   *
   *  ⚠️ Le sort n'existe QUE tant que la créature est sur le plateau : le champ
   *  est effacé à l'entrée en jeu, à la mort, au retour en main et par le
   *  Silence. Une instance au cimetière ou en main n'en porte jamais.
   *
   *  Vérité de jeu : hashé et snapshoté comme le reste de l'instance.
   *  Optionnel — les snapshots d'avant l'ajout ne le portent pas. */
  apprentissageSpell?: CardInstance;
  // Nécrophagie: permanent buff tracker
  necrophagieATKBonus: number;
  necrophagiePVBonus: number;
  // Richesse: permanent buff tracker (+X/+X per discard, any player)
  richesseATKBonus: number;
  richessePVBonus: number;
  /** DÉVORATION : ATK et PV absorbés définitivement sur les unités dévorées.
   *  Champs dédiés — et non une mutation directe de currentAttack — parce que
   *  recalculateAuras reconstruit les stats à chaque recalcul depuis
   *  `card.attack` + les bonus SUIVIS : un `currentAttack +=` serait effacé au
   *  premier recalcul d'aura. */
  devorationATKBonus: number;
  devorationPVBonus: number;
  /** PACTE DU DÉMON X : instanceId du Démon de la MAIN lié à l'entrée en jeu,
   *  et +X/+X reçu en échange. Le lien se VALIDE à chaque recalcul d'aura
   *  (cf. `equippedToInstanceId`) : dès que ce Démon n'est plus dans la main du
   *  contrôleur, les deux champs tombent et le bonus est retiré — blessures
   *  conservées, la créature peut donc en mourir. */
  pacteDemonId?: string;
  pacteBonus?: number;
  // Persécution X: damage to hero on attack
  persecutionX: number;
  // Riposte X: counter-damage
  riposteX: number;
  // Carnage X: death AoE
  carnageX: number;
  // Sacrifice démoniaque X: # of -1 cost reductions distributed to hand Démons on death
  sacrificeDemoniaqueX: number;
  // Instinct de meute X: X value resolved at summon (how much the on-play
  // trigger grants if a same-alliance ally has died this turn).
  instinctDeMeuteX: number;
  // Permanent ATK bonus once the on-play trigger fires. Tracked
  // separately so recalculateAuras() doesn't erase it on its next pass.
  instinctDeMeuteATKBonus: number;
  // Turn number on which this creature was put into a graveyard (set in
  // cleanDeadCreatures). null while the creature is still on the board /
  // in the deck / hand. Used by triggers like Instinct de meute that
  // need to know "did this die during the current turn?".
  diedOnTurn: number | null;
  /** DÉVORÉE (Dévoration) : posé à l'instant où elle est tuée. Elle meurt
   *  normalement (effets « à la mort ») mais quitte la partie au lieu de
   *  rejoindre le cimetière, et ne ressuscite pas. */
  devoree?: boolean;
  // Cycle éternel: flag for auto-play when drawn
  cycleEternelAutoPlay: boolean;
  /** INFESTATION : copie mélangée au deck par Infestation X. Piochée, elle est
   *  invoquée d'office (détruite si le plateau est plein) et remplacée par une
   *  autre pioche. Le marqueur tombe à ce moment-là. Optionnel (`?? false`). */
  infestationAutoSummon?: boolean;
  /** Compagnons : une seule fois par instance, jamais réarmé (même patron que
   *  `lowHpTriggerFired`). Optionnel : undefined ⇒ pas encore déclenché
   *  (snapshots antérieurs au champ). Hashé, muté uniquement sous applyAction. */
  compagnonsFired?: boolean;
  // Owner tracking (for Corruption end-of-turn return)
  originalOwnerId: string | null;
  // Vrai propriétaire d'origine, persistant à travers un changement de camp
  // PERMANENT (Domination / vol). null = la créature est chez son propriétaire.
  // Utilisé par Remontée pour renvoyer une unité dans la main de son
  // propriétaire initial, pas du contrôleur actuel.
  trueOwnerId: string | null;
  /** Traque posée par Corruption, retirée à la fin du vol. */
  traqueDeCorruption?: boolean;
  /** CONQUÊTE : id du joueur à qui cette carte a été PRISE (dans son deck).
   *  Le conquérant en devient le propriétaire pour toute la partie — d'où
   *  `trueOwnerId` laissé à null : Remontée, Retour différé et consorts la
   *  renvoient chez lui, pas chez l'adversaire. Ce champ ne sert qu'au marqueur
   *  visuel (main et plateau) : l'adversaire voit ce qu'on lui a pris.
   *  Optionnel : undefined ⇒ carte jamais conquise (snapshots antérieurs). */
  conqueredFromId?: string;
  /** SINGULIER : éléments (mots-clés, instances, capacités, effets de sort)
   *  RETIRÉS de la vue `card` parce que le contrôleur n'est pas singleton. Ils y
   *  sont remis si la carte passe sous le contrôle d'un joueur singleton
   *  (Conquête, Corruption…). Absent = rien de retiré. Cf. lib/game/singulier.ts. */
  singulierStash?: SingulierStash;
  /** NEUTRALISATION (victime) : capacités retirées de la vue `card` parce
   *  qu'une Neutralisation adverse en jeu les vise, avec les états armés
   *  suspendus. Rendus dès qu'aucune porteuse ne les vise plus. Absent = rien
   *  de neutralisé. Cf. lib/game/neutralisation.ts. */
  neutralisationStash?: NeutralisationStash;
  /** NEUTRALISATION (porteuse, mode ciblé) : l'unité ennemie visée. Le lien
   *  vit sur la porteuse, qui l'emporte en quittant le plateau. */
  neutralisationTargetId?: string;
  /** Tour où l'unité est arrivée sur le plateau, estampillé par le recalcul
   *  d'auras. Sert à savoir si une Traque neutralisée lui retire son attaque
   *  du tour d'arrivée. Absent hors plateau. */
  entreeTour?: number;
  // Lycanthropie: has already transformed
  hasTransformedLycanthropie: boolean;
  // Mots-clés accordés runtime par un pouvoir héroïque (mode grant_keyword)
  // avec leur valeur X. Lu en fallback par le résolveur combat et le rendu
  // du badge quand le keyword n'est pas inscrit dans card.effect_text.
  grantedKeywordX: Record<string, number>;
  /** Mots-clés que les EMBLÈMES de registre ont ajoutés à cette instance au
   *  dernier passage de `recalculateAuras`.
   *
   *  `applyGrantedKeyword` écrit dans `card.keywords` et ne retire JAMAIS rien :
   *  tant que les emblèmes étaient éternels (pouvoirs de héros), personne ne
   *  s'en apercevait. Dès qu'un emblème expire, son don doit partir avec lui,
   *  d'où cette trace — on ne purge que ce qu'on a soi-même posé, sans toucher
   *  aux mots-clés natifs de la carte ni aux dons ponctuels d'un sort. */
  emblemGrantedKeywords?: string[];
  /** Mots-clés COPIÉS par Totem sur les alliés de même race. Même comptabilité
   *  que les emblèmes : recalculée à chaque passe d'auras, pour que la copie
   *  tombe quand sa source quitte le plateau. */
  totemGrantedKeywords?: string[];
  /** Mots-clés que l'OBJET ÉQUIPÉ a ajoutés à cette créature au dernier passage
   *  de `recalculateAuras`. Suivi SÉPARÉ de celui des emblèmes : les deux
   *  sources donnent au même endroit et doivent pouvoir se retirer sans
   *  s'entre-purger. */
  itemGrantedKeywords?: string[];
  /** Instances de sidecar posées par l'objet équipé, identifiées par (id, mode).
   *
   *  Deux traces plutôt qu'une, parce que `applyGrantedKeyword` écrit à DEUX
   *  endroits : `card.keywords` et `card.keyword_instances`. Et parce que la
   *  seconde est celle qui compte vraiment — `buildEndOfTurnQueue` balaie les
   *  instances SANS consulter `keywords`. Ne purger que `keywords` laisserait
   *  une Tempête d'objet se déclencher à chaque fin de tour, indéfiniment, sur
   *  une créature qui ne porte plus rien. */
  itemGrantedInstances?: { id: string; mode?: KeywordMode }[];
  /** uid des capacités COMPOSÉES que l'objet équipé a greffées sur cette
   *  créature. Troisième trace, parce qu'un composé ne vit ni dans `keywords`
   *  ni dans `keyword_instances` : il n'existe que dans `capabilities`.
   *
   *  L'uid est DÉTERMINISTE (`obj_<instanceId de l'objet>_<uid d'origine>`) et
   *  non tiré au hasard : la greffe se rejoue à chaque recalcul, et un uid
   *  instable aurait empilé un doublon par passe — tout en cassant les
   *  déclencheurs en attente, qui référencent la capacité PAR son uid. */
  itemGrantedCapUids?: string[];
  // Second paramètre (Y = PV) des mots-clés accordés qui portent un couple
  // X/Y — Gloire +X/+Y aujourd'hui. Optionnel : les mots-clés à simple X
  // n'en produisent jamais, et les instances sérialisées antérieures restent
  // valides (repli sur 1 côté résolveur).
  grantedKeywordY?: Record<string, number>;
  /** Place exigée d'un Positionnement REÇU (don, objet, Totem) : elle voyage
   *  avec X et Y. La carte qui écrit sa propre position prime. */
  grantedKeywordPosition?: Record<string, import("./position").Position>;
  /** DONS TEMPORAIRES (emblème, objet) : ce que valait la capacité AVANT que
   *  la source continue ne la relève. Un don retient le plus élevé des deux X ;
   *  quand il vient d'une source qui peut disparaître, la créature doit
   *  retrouver sa valeur — d'où cet instantané, restauré puis vidé en tête de
   *  chaque `recalculateAuras`, juste avant que les sources encore présentes ne
   *  se reposent.
   *
   *  `propres` est indexé par capacité ET déclencheur (`regeneration|`,
   *  `epargne|attack`) : ce sont les valeurs gravées dans la carte. `conferes`
   *  l'est par capacité seule, comme `grantedKeywordX/Y` dont il est le reflet.
   *  Un don PONCTUEL reçu entre-temps met l'instantané à jour (cf.
   *  `applyGrantedKeyword`) : il est définitif, il doit survivre à la purge.
   *  Hashé : état durable, identique sur les deux clients. */
  donsTemporaires?: {
    propres: Record<string, { x?: number; y?: number }>;
    conferes: Record<string, { x?: number; y?: number }>;
  };
  // Concentration: persistent mana_cost reduction stamped on the card when
  // it materialises in hand as the result of a Concentration X transform.
  // Cumulable with Canalisation / Entraide (those reduce on top of this
  // baseline). Lives only on the instance — a fresh draw of the same card
  // template starts at 0.
  manaCostReduction: number;
}

// Hero power system — V2
//
// A hero power is now a (mode, keyword, params) triple that reuses the
// unified ABILITIES registry instead of an ad-hoc effect type. See plan
// /Users/encellefabrice/.claude/plans/tender-tickling-wilkes.md for the
// design rationale.
export type Race = "elves" | "dwarves" | "halflings" | "humans" | "beastmen" | "giants" | "dark_elves" | "orcs_goblins" | "undead";

export type HeroPowerMode =
  | "grant_keyword"   // pay cost → grant the keyword to a targeted creature
  | "spell_trigger"   // pay cost → fire the keyword's spell-side effect once
  | "aura"            // pay cost → activate a persistent aura (stackable)
  | "composed";       // pay cost → resolve a composed effect, like a spell cast by the hero

export interface HeroPowerEffect {
  mode: HeroPowerMode;
  keywordId: string;  // matches an entry in ABILITIES (src/lib/game/abilities.ts)
  // mode === "composed" : effet générique résolu par l'interpréteur composé
  // (resolveComposedEffect), comme un sort. keywordId vaut "_composed" (ignoré).
  composed?: ComposedEffect;
  // Optional numeric params for keywords that need them:
  //   amount → Impact X, Inspiration X, Convocation X, Renforcement (X part), …
  //   amountY → second membre des capacités à couple CONFÉRÉES (Gloire +X/+Y) ;
  //     `amount` porte le premier. Cf. XY_ABILITY_IDS.
  //   attack / health → Renforcement +X/+Y, summon_token override stats, …
  params?: { amount?: number; amountY?: number; attack?: number; health?: number };
  // FK to token_templates.id when keywordId === "convocation".
  tokenId?: number | null;
  // Race/faction ciblé pour les capacités qui en portent une (Appel Suprême…)
  // lorsqu'elles sont déclenchées par un pouvoir.
  race?: string;
  faction?: string;
}

/** COÛTS ADDITIONNELS d'un pouvoir de héros — payés EN PLUS du mana à chaque
 *  activation, mêmes six membres que ceux des cartes (`life_cost`,
 *  `discard_cost`…). Absent ou 0 ⇒ pas de coût. Toujours lire via
 *  `coutsDuPouvoir` (hero-power.ts), qui normalise. */
export interface CoutsPouvoir {
  /** PV du héros, payés d'office (l'armure ne les absorbe pas). */
  life?: number;
  /** Cartes de la main défaussées, au choix du joueur. */
  discard?: number;
  /** Unités alliées sacrifiées, au choix du joueur. */
  sacrifice?: number;
  /** Cartes exilées du dessus du deck, d'office. */
  exile?: number;
  /** Cartes de la main replacées sur le dessus du deck (la première désignée
   *  finit au-dessus). */
  topdeck?: number;
  /** Unités alliées remontées en main, au choix du joueur. */
  retreat?: number;
}

export interface HeroDefinition {
  id: number;
  name: string;
  // Race is a free-form string: either a legacy simplified ID ("humans",
  // "elves", …) for existing heroes, or a granular race name pulled from
  // ALLIANCES[alliance].races ("Aigles Géants", "Hommes-Loups", …) for new
  // heroes.
  race: string;
  alliance?: string | null;
  faction?: string | null;
  /** Clan du héros (narratif, aucune règle). Voir src/lib/card-engine/clans.ts. */
  clan?: string | null;
  powerName: string;
  // Activation cost in mana. Paid every activation (mode 3 included — each
  // payment adds another aura stack).
  powerCost: number;
  /** Un effet (forme historique) ou une LISTE d'effets résolus dans l'ordre
   *  (3 au plus). Toujours lire via `effetsDuPouvoir` (hero-power.ts). */
  powerEffect: HeroPowerEffect | HeroPowerEffect[];
  powerDescription: string;
  /** Coûts additionnels du pouvoir (colonne `power_extra_costs`). */
  powerExtraCosts?: CoutsPouvoir | null;
  // Max number of activations per game; null = unlimited.
  powerUsageLimit?: number | null;
  /** PV de départ — et maximum — du héros (colonne `starting_hp`, 20–40).
   *  Absent ⇒ HERO_MAX_HP (30), la valeur historique de tous les héros. */
  startingHp?: number | null;
  glbUrl?: string | null;
  thumbnailUrl?: string | null;
  /** Rareté du héros — affichage seul (aura des légendaires), hors moteur. */
  rarity?: string | null;
  powerImageUrl?: string | null;
  /** Bruitage du pouvoir de CE héros. Absent ⇒ repli sur le son global
   *  `hero_power`, commun à tous les héros. */
  powerSfxUrl?: string | null;
}

/** EMBLÈME — effet permanent porté par un JOUEUR, et non par une carte.
 *
 *  Né du `mode: "aura"` des pouvoirs de héros, il est désormais posable par
 *  n'importe quelle carte via `effectKind: "emblem"`. Ce qui le définit : il
 *  **survit à la disparition de sa source** (créature morte, sort résolu) et
 *  dure toute la partie ; il n'est effacé qu'au démarrage.
 *
 *  Le camp est IMPLICITE : l'emblème est rangé chez le joueur qu'il AFFECTE.
 *  C'est ce qui rend la malédiction gratuite — `recalculateAuras` applique déjà
 *  une aura au plateau de son porteur.
 *
 *  `abilityId` et `composed` sont EXCLUSIFS l'un de l'autre. */
export interface Emblem {
  /** Capacité du registre ABILITIES (Commandement, Terreur, Vol…). */
  abilityId?: string;
  params?: { amount?: number; amountY?: number; attack?: number; health?: number };
  /** Emblème COMPOSÉ : résolu à chaque fin de tour de son porteur, en queue de
   *  `endOfTurnQueue`. Les autres cadences viendront dans un second lot. */
  composed?: ComposedEffect;
  /** Poses cumulées du MÊME emblème. Un emblème composé à N piles se résout N
   *  fois ; un emblème de registre compte pour N exemplaires. */
  stacks: number;
  /** Alliance et alignement de la carte qui a POSÉ l'emblème.
   *
   *  Les contenus qui piochent dans la COLLECTION (Sélection, Sélection magique,
   *  Renfort Royal, Invocation) construisent leur pool à partir de ces deux
   *  champs. Un emblème n'a plus sa carte sous la main — c'était un sort, parti
   *  au cimetière — et sa Sélection abandonnait donc en silence, faute de source.
   *  On les fige à la pose, seul moment où la carte est encore là. */
  sourceAlliance?: string | null;
  sourceAlignment?: string | null;
  /** Faction de la carte qui a posé l'emblème, pour les emblèmes qui en dépendent
   *  (Fierté de la faction X : seules les unités de CE faction arrivent renforcées).
   *  Fait partie de l'identité de cumul : deux Fiertés de factions différents ne
   *  fusionnent pas. Absent pour tous les autres emblèmes. */
  sourceFaction?: string | null;
  /** Condition de DÉCLENCHEMENT permanente : l'emblème parle chaque fois que
   *  cet événement se produit chez SON PORTEUR (une de ses créatures attaque,
   *  meurt, revient en main, s'active, entre en jeu ; ou sa fin de tour ; ou son
   *  héros passe sous le seuil). Absent ⇒ `on_end_of_turn`.
   *
   *  À NE PAS CONFONDRE avec le déclencheur d'une capacité ordinaire, qui dit
   *  quand l'effet se produit UNE fois. Ici l'emblème est déjà posé — il est
   *  posé à l'arrivée de la carte — et ce champ dit à quoi il RÉAGIT, pour le
   *  reste de la partie.
   *
   *  Sans objet pour un emblème de REGISTRE (`abilityId`) : celui-là est une
   *  aura permanente, il n'a rien à déclencher. */
  trigger?: CapabilityTrigger;
  /** ÉPHÉMÈRE : nombre de fins de tour de son PORTEUR qu'il lui reste à vivre.
   *  Décrémenté une fois par tour, APRÈS s'être résolu — un emblème à 1 agit
   *  donc une dernière fois avant de disparaître. Absent ⇒ PERMANENT, le
   *  comportement d'origine et celui des pouvoirs de héros.
   *
   *  Conséquence sur le cumul : deux emblèmes identiques ne fusionnent que si
   *  leur durée RESTANTE coïncide. Sans cela, une pose au tour 3 relancerait
   *  celle du tour 1, ou expirerait avec elle — dans les deux cas une des deux
   *  poses serait faussée. */
  duration?: number;
  /** Emblème « sous 15 PV » : il a déjà parlé. Verrou à UN COUP, jamais réarmé
   *  — même resoigné au-dessus du seuil, le héros ne le redéclenche pas. Même
   *  doctrine que `CardInstance.lowHpTriggerFired`. */
  lowHpFired?: boolean;
  /** Emblème « début de tour » posé PENDANT LE TOUR DE SON PORTEUR : numéro de
   *  ce tour. Son début de tour est déjà passé, il n'a donc pas pu agir — ce
   *  tour-là ne compte pas dans sa durée (cf. finishEndTurn). Sans ça, un
   *  emblème « 2 tours » n'agissait qu'une fois. Absent dans tous les autres
   *  cas. Fait partie de l'identité de cumul, comme la durée restante. */
  poseAuTour?: number;
  /** MALÉDICTION : posé chez ce joueur par une carte ADVERSE. Absent ⇒ posé par
   *  le porteur lui-même. Affichage seul (liseré rouge de l'orbite) ; hors
   *  identité de cumul. */
  malediction?: true;
  /** Pour l'infobulle : d'où il vient, une fois la source disparue. */
  sourceCardId?: number;
  sourceName?: string;
}

export interface HeroState {
  hp: number;
  maxHp: number;
  armor: number;
  heroDefinition: HeroDefinition | null;
  heroPowerUsedThisTurn: boolean;
  // Total activations this game across all 3 modes — used to enforce
  // powerUsageLimit on the hero definition.
  heroPowerActivationsUsed: number;
}

/** Alliance et faction de RÉFÉRENCE d'un joueur (cf. identiteDuDeck, decouverte.ts). */
export interface IdentiteDeck { alliance: string; faction: string | null }

/** Variantes de règles d'une partie, fixées à l'initialisation. Absent ⇒ règles
 *  standard. Dans le hash : les deux clients doivent jouer les mêmes règles. */
export interface ReglesPartie {
  /** Défaite par inactivité : un joueur dont le chrono expire à TOURS_INACTIFS_FORFAIT
   *  tours consécutifs sans avoir rien joué perd la partie. Figée avec la partie :
   *  les parties lancées avant la règle se rejouent sans elle. */
  forfaitInactivite?: boolean;
  /** Chrono court (TURN_TIMER_OPENING_SECONDS) aux premiers tours de chaque
   *  joueur. Figée avec la partie, comme la règle d'inactivité. */
  chronoDebutCourt?: boolean;
  /** Découverte un tour sur deux à la place de la pioche (cf. decouverte.ts). */
  decouverteAlternee?: boolean;
  /** Graine de PARTIE de la découverte, figée à l'initialisation : elle tire le
   *  coût de chaque rang, identique pour les deux joueurs. Absente (partie
   *  commencée avant la refonte) ⇒ 0. */
  graineDecouverte?: number;
  /** Variante de l'OFFRE de découverte (cf. decouverte.ts). Absente ⇒ variante 1
   *  (2 de la faction à C + 1 d'une autre faction à C+1). 2 ⇒ 1 de la faction à C, 1 d'un autre
   *  faction de l'alliance à C, 1 d'une autre alliance à C+1. */
  decouverteVariante?: 2;
}

export interface PlayerState {
  /** Tours consécutifs que ce joueur a laissés filer jusqu'au chrono sans rien
   *  jouer (règle d'inactivité). Absent = 0. Toute action le remet à zéro. */
  toursInactifs?: number;
  id: string;
  hero: HeroState;
  /** Alliance et faction de référence, figés à l'initialisation. Ne sert qu'aux
   *  variantes qui en dépendent (découverte) ; absent sinon. */
  identite?: IdentiteDeck | null;
  /** Emblèmes actifs de CE joueur — posés par son héros, ses cartes, ou par une
   *  carte adverse (malédiction). Effacés au démarrage, conservés d'un tour à
   *  l'autre. Portés par le joueur et non par le héros : un sort n'a pas de
   *  héros pour source. */
  emblems: Emblem[];
  mana: number;
  maxMana: number;
  hand: CardInstance[];
  board: CardInstance[];
  /** OBJETS en jeu. Zone SÉPARÉE de `board`, et c'est délibéré.
   *
   *  Les objets partagent le plafond du plateau (`placesOccupees`) : côté
   *  RÈGLES, un objet occupe bien une des places. Mais les mettre dans `board`
   *  aurait exigé un garde `card_type` sur les ~135 balayages non filtrés de
   *  `engine.ts` — auras, comptages, ciblages, combat, nettoyage des morts — et
   *  un seul oubli suffisait à faire attaquer un objet, ou à le faire compter
   *  par Loyauté, EN SILENCE.
   *
   *  Ici, le pire qu'un oubli produise est une place mal comptée : visible et
   *  bénin. L'inertie des objets n'est plus une liste de gardes à maintenir,
   *  c'est une propriété de la structure.
   *
   *  OPTIONNEL à dessein : les parties en cours, les instantanés `match_state`
   *  déjà enregistrés et les constructeurs existants n'ont rien à changer. */
  items?: CardInstance[];
  deck: CardInstance[];
  graveyard: CardInstance[];
  spellHistory: { card: Card; targetMap: Record<string, string> }[];
  /** MALÉDICTION lancée par une ACTION : créatures adverses maudites par ce
   *  joueur, exilées au début de son prochain tour. La forme créature porte sa
   *  victime sur la créature source (`maledictionTargetId`) ; une action n'a
   *  pas de source en jeu, c'est donc le joueur qui la porte. Même canal pour la
   *  malédiction COMPOSÉE (emblème, effet de créature). Absent ⇒ aucune. */
  maledictions?: string[];
  fatigueDamage: number;
  /** IDs of the cards this player owns through `card_prints` (limited
   *  series). Entrent dans l'offre de la Sélection Royale (3 fois plus de
   *  chances qu'une Commune), dans Déchainement et dans Invocation. */
  ownedLimitedCardIds: number[];
  /** Compteur d'Épargne, plafonné à MAX_EPARGNE.
   *
   *  `null` = la capacité ne s'est JAMAIS déclenchée pour ce joueur : le
   *  compteur est alors masqué à l'écran. Dès le premier déclenchement il
   *  devient un nombre et le reste jusqu'à la fin de la partie, y compris à 0
   *  après avoir été dépensé — le joueur garde ainsi le repère visuel de sa
   *  ressource. Un seul champ porte donc la valeur ET la visibilité, sans
   *  booléen parallèle à tenir synchronisé.
   *
   *  Entre dans le hash de synchro comme tout champ de PlayerState : il est
   *  piloté exclusivement par des actions journalisées, donc identique sur les
   *  deux clients. */
  epargne: number | null;
  /** CONTRESORT armé par un SORT : nombre de contres en attente chez ce
   *  joueur. Chaque sort Contresort X en ajoute X ; chaque sort adverse en
   *  consomme un et est annulé. Distinct de `CardInstance.contresortActive`,
   *  la garde d'une UNITÉ, qui reste visible sur le plateau — celui-ci n'a
   *  pas d'autre logement que le joueur. Optionnel : absent vaut 0 (aucune
   *  migration d'état, les parties en cours restent valides). */
  contresort?: number;
  /** EXCLUSION armée par un SORT : nombre d'invocations d'unités adverses
   *  encore annulées. Même conventions que `contresort` (absent vaut 0). */
  exclusion?: number;
  /** Compteur de Foi, plafonné à MAX_FOI. Mêmes conventions que `epargne`
   *  (`null` = jamais déclenchée ⇒ masqué ; ne redevient jamais `null`).
   *
   *  Différence de DÉPENSE : la Foi ne se vide pas d'un coup. On découvre une
   *  carte de son DECK de coût ≤ Foi, et seul ce coût est retiré — le reste
   *  est conservé pour une découverte ultérieure. */
  foi: number | null;
  /** Compteur de Conquête (signature du Royaume du Nord), plafonné au palier
   *  MAX_CONQUETE. `null` = jamais alimenté ; contrairement à l'Épargne et à la
   *  Foi, l'UI le MASQUE aussi à 0 : il n'est visible qu'entre 1 et le palier.
   *
   *  Dépense : au palier seulement, le joueur découvre 1 carte parmi 3 du deck
   *  ADVERSE, la prend en main (définitivement), et le compteur repart à 0. */
  conquete: number | null;
  /** Compteur d'Exploration. `null` = jamais alimenté ; masqué à 0 comme la
   *  Conquête. Seul compteur SANS dépense : le palier EXPLORATION_PALIER se
   *  règle tout seul, à l'intérieur de `addExploration` — le contrôleur pioche
   *  et le palier est retranché (le reste est conservé). Il ne vaut donc jamais
   *  EXPLORATION_PALIER ou plus dans un état observable. */
  exploration: number | null;
  /** MACHINE en construction, alimentée par la capacité Invention.
   *
   *  `null`/absent = jamais alimentée ⇒ compteur masqué. Dès la première
   *  Invention elle existe et le reste, y compris remise à zéro après avoir été
   *  prise en main. Optionnel : les snapshots antérieurs restent valides. */
  machine?: MachineState | null;
  /** SINGULIER : le deck de DÉPART de ce joueur ne contenait aucune carte en
   *  double. Calculé UNE FOIS à l'initialisation, jamais modifié ensuite (cartes
   *  volées, jetons, copies n'y changent rien). Conditionne les capacités
   *  marquées `singulier` des cartes qu'il contrôle. */
  singleton: boolean;
  /** Vrai dès qu'une carte portant une capacité Singulier ACTIVE de ce joueur
   *  est devenue visible (plateau, cimetière, éveil). L'adversaire ne connaît
   *  l'état singleton d'un joueur qu'à partir de là. Jamais posé pour un joueur
   *  non singleton (rien ne se déclenche, rien n'est révélé). */
  singletonRevealed?: boolean;
  /** Esprit de corps : combien de fois ce joueur a DÉCLENCHÉ Esprit de corps
   *  depuis le début de la partie (toutes porteuses, tous déclencheurs, gain
   *  nul compris). Le gain d'un déclenchement = ce compteur AVANT incrément.
   *
   *  Historique : ne redescend jamais. Piloté exclusivement par
   *  `resolveEspritDeCorps`, donc identique sur les deux clients ; entre dans le
   *  hash de synchro comme tout champ de PlayerState. Optionnel : les snapshots
   *  d'avant l'ajout ne le portent pas (lire avec `?? 0`). */
  espritDeCorpsDeclenchements?: number;
  /** Unités de ce joueur mortes SANS rejoindre le cimetière (dévorées), pour
   *  « un allié est mort ce tour » (Instinct de meute). Seul le tour courant
   *  est conservé. Optionnel : absent des snapshots antérieurs. */
  mortsHorsCimetiere?: Array<{ turn: number; alliance: string | null }>;
  /** @deprecated Ancien compteur (créatures jouées par faction), plus lu ni écrit :
   *  gardé pour les snapshots `match_state` qui le portent encore. */
  espritDeCorpsPlayed?: Record<string, number>;
  /** USURPATION : nombre de cartes ADVERSES (vrai propriétaire = l'adversaire :
   *  conquises, volées puis renvoyées en main…) que ce joueur a JOUÉES depuis la
   *  main depuis le début de la partie, tous types confondus. Historique : ne
   *  redescend jamais. Même contrat de synchro qu'`espritDeCorpsDeclenchements`.
   *  Optionnel (lire avec `?? 0`). */
  usurpationPlayed?: number;
  /** TEMPO (Lune, Soleil) : combien de cartes ce joueur a-t-il JOUÉES depuis le
   *  début de SON tour. Remis à zéro par `startTurn` pour le joueur qui entre.
   *  Lune se déclenche quand ce compteur est non nul, Soleil quand il est nul.
   *
   *  « Jouée » = tout ce qui passe par `playCard` et dont le joueur paie le
   *  coût : depuis la main, depuis le cimetière (Seconde vie), l'arrivée d'une
   *  carte en Éveil, un sort lancé par Apprentissage. En sont exclus, comme
   *  pour Esprit de corps, tout ce qu'un effet met en jeu gratuitement (jetons,
   *  Invocation X, Appel de la faction, Résurrection, Exhumation, Dédoublement) et
   *  les sorts RELANCÉS (Relancer X, Déchainement) — aucun de ces chemins ne
   *  passe par `playCard`.
   *
   *  La carte en cours ne se compte pas elle-même : `playCard` LIT le compteur
   *  avant de l'incrémenter, si bien que « première carte du tour » désigne bien
   *  celle qu'on est en train de jouer.
   *
   *  Entre dans le hash de synchro comme tout champ de `PlayerState` : piloté
   *  exclusivement par `playCard` et `startTurn`, donc identique sur les deux
   *  clients. Optionnel : les snapshots `match_state` d'avant l'ajout ne le
   *  portent pas (lire avec `?? 0`). */
  cardsPlayedThisTurn?: number;
  /** ÉVEIL : les cartes que ce joueur paie en plusieurs tours.
   *
   *  C'est une ZONE à part entière, la première depuis le cimetière. Ni la main
   *  (l'adversaire les voit, et aucune défausse ne les atteint), ni le plateau
   *  (elles n'ont ni stats ni capacités actives), ni le deck : elles sont
   *  RETIRÉES DU JEU, et rien ne peut les cibler — c'est ce qui rend l'attente
   *  sûre, donc le pari jouable.
   *
   *  Plafonnée à `MAX_EVEIL`. Optionnel : les snapshots `match_state` d'avant
   *  l'ajout ne la portent pas (lire avec `?? []`). Vérité de jeu durable —
   *  hashée comme le reste de PlayerState, mutée uniquement sous applyAction. */
  eveil?: EveilEntry[];
  /** RETARD X des SORTS lancés par ce joueur : effets en attente, décomptés au
   *  début de chacun de ses tours. Optionnel (snapshots antérieurs). */
  delayedSpells?: DelayedSpell[];
}

/** Capacité d'une créature armée par Retard X. `key` : `kw:<id>` (mot-clé curé
 *  en mode "delay") ou `cap:<uid>` (capacité composée `on_delay`). */
export interface RetardEntry {
  key: string;
  turnsLeft: number;
}

/** Effet de sort différé par Retard X. `card` est une VUE du sort réduite à cet
 *  effet seul (sans son `delay`) : la résoudre avec `resolveSpellCard` rejoue
 *  exactement l'effet, cibles choisies au déclenchement. */
export interface DelayedSpell {
  id: string;
  card: Card;
  turnsLeft: number;
}

/** SINGULIER — ce qui a été retiré de la vue `card` d'une instance, avec la
 *  position d'origine de chaque élément pour le remettre au même rang (l'ordre
 *  de `keywords[]` est l'ordre de résolution). */
export interface SingulierStash {
  keywords: { id: Keyword; index: number }[];
  keyword_instances: { item: KeywordInstance; index: number }[];
  capabilities: { item: Capability; index: number }[];
  spell_keywords: { item: SpellKeywordInstance; index: number }[];
}

/** NEUTRALISATION — ce qu'une victime a perdu, pour le lui rendre au même rang
 *  (même contrat que SingulierStash), plus les ÉTATS armés suspendus. */
export interface NeutralisationStash {
  /** Ids moteur neutralisés, triés (l'état est haché). */
  ids: string[];
  keywords: { id: Keyword; index: number }[];
  keyword_instances: { item: KeywordInstance; index: number }[];
  capabilities: { item: Capability; index: number }[];
  /** États suspendus : rendus tels quels à la levée. */
  etats?: {
    hasDivineShield?: boolean;
    contresortCharges?: number;
    exclusionCharges?: number;
    /** Traque neutralisée le tour d'arrivée : mal d'invocation imposé. */
    malImpose?: boolean;
  };
}

/** Une carte en attente d'éveil, avec ce qu'il reste à payer. */
export interface EveilEntry {
  instance: CardInstance;
  /** Points d'éveil restants. TOUJOURS ≥ 1 : le dernier point et l'entrée en
   *  jeu sont une seule et même action (cf. `playCard` / `fromEveil`), si bien
   *  qu'une carte ne séjourne jamais ici à zéro. Sans cette invariante il
   *  faudrait des règles pour un état « payée mais pas jouée » — notamment
   *  quand l'arrivée est impossible (plateau plein, sort sans cible), cas que
   *  le refus du DERNIER paiement traite déjà. */
  remaining: number;
}

export type GamePhase = "mulligan" | "playing" | "finished";

export interface GameState {
  players: [PlayerState, PlayerState];
  /** Compteur de LANCEMENTS de sort de la partie — sert d'identité à chaque
   *  lancement pour le déclencheur Blessure (`s:<n>`), un sort relancé ou un
   *  second exemplaire étant une source de dégâts DISTINCTE. Dans l'état (et
   *  donc hashé) plutôt qu'en variable de module : un client resynchronisé
   *  depuis un instantané doit reprendre la numérotation au même point.
   *  Optionnel : undefined ⇒ 0 (instantanés antérieurs). */
  spellCastSeq?: number;
  currentPlayerIndex: 0 | 1;
  turnNumber: number;
  /** Wall-clock ms (`Date.now()`) at which the current turn began. Set by
   *  the engine in `startTurn`, broadcast as part of game state so both
   *  clients render the same countdown without drifting from their own
   *  setInterval timing. Initialized to 0 until the first turn starts. */
  turnStartedAt: number;
  /** Horloge du CHOIX en cours (`Date.now()` du client, comme turnStartedAt) :
   *  posée quand la file `pendingTriggers` reçoit une nouvelle tête, remise à
   *  zéro quand elle se vide. Le compte à rebours du choix en dérive.
   *
   *  Pourquoi une horloge à part : la pause survient le plus souvent parce que
   *  le chrono de tour vient d'expirer. S'en remettre à son reliquat laissait
   *  alors ~0 seconde — la modale s'affichait puis le repli aléatoire tranchait
   *  à la place du joueur. Hors hash (heure murale, propre à chaque client). */
  choiceStartedAt?: number;
  /** `turnNumber` du dernier tour où le joueur ACTIF a fait quelque chose
   *  (règle d'inactivité). Différent du tour courant ⇒ il n'a encore rien joué. */
  tourAgi?: number;
  /** Renseigné quand la partie s'est terminée autrement que par la mort d'un
   *  héros ou un abandon : ici, la défaite par inactivité. */
  finPar?: "inactivite";
  phase: GamePhase;
  winner: string | null;
  lastAction: GameAction | null;
  mulliganReady: [boolean, boolean];
  /** mulberry32 PRNG state, carried IN the game state so the random stream is
   *  part of what gets replayed/snapshotted. The engine loads it at the start
   *  of every `applyAction` and writes the advanced value back, so two clients
   *  replaying the same actions stay bit-identical — and a refetched snapshot
   *  restores the exact RNG position (no out-of-band module-singleton drift). */
  rngState: number;
  // File de déclencheurs interactifs en attente (ex. Remontée mort/retour au
  // tour du contrôleur). Tant qu'elle est non vide, le jeu attend que le
  // contrôleur de pendingTriggers[0] choisisse une cible (resolve_pending_trigger).
  pendingTriggers?: PendingTrigger[];
  tokenTemplates?: TokenTemplate[];
  /** MODÈLES de machine (set « Inventions », un par coût) : habillage de la
   *  carte que fabrique la prise en main d'une machine (cf. buildMachineCard).
   *  Statique, chargé au démarrage du match comme les viviers. */
  machineTemplates?: Card[];
  /** MUTATION X : toutes les créatures communes jouables et découvrables, toutes
   *  alliances (cf. buildMutationPool). Statique, hors clonage, hash et snapshot
   *  comme les autres viviers. */
  mutationPool?: Card[];
  /** Cartes LIÉES hors des viviers : désignées par id par une autre carte
   *  (Compagnons, Tuteur, Transformation, Invocation désignée, pouvoir de héros)
   *  mais absentes de `allianceCardPool` / `allSpellsPool` — autre alliance,
   *  brouillon, set spécial, non découvrable, HORS DECK. Lu par les seules
   *  recherches PAR ID (cf. `carteDesignee`) : rangées à part, elles ne peuvent
   *  sortir d'aucun tirage. Statique, comme les autres viviers. Absent des
   *  parties lancées avant le 2026-12-08, dont les cartes liées sont restées
   *  dans `allianceCardPool`. */
  linkedCardPool?: Card[];
  allianceCardPool?: Card[];  // cards from deck alliances + Mercenaires for Sélection X
  // Global pool of all spell cards (every alliance, every set). Loaded once
  // at match start and used by Concentration X to draw a random replacement
  // spell of higher cost. Kept separate from allianceCardPool because
  // Concentration must reach beyond the deck-alliance subset.
  allSpellsPool?: Card[];
  // Format du match (code du format des decks, ex. "expert-standard"). Sert à
  // restreindre le pool d'Invocation X aux cartes légales dans le format en
  // cours. Absent (parties historiques / decks sans format) ⇒ aucun filtre.
  formatCode?: FormatCode | null;
  /** Variantes de règles (cf. ReglesPartie). */
  regles?: ReglesPartie;
  // Transient: each Fureur trigger fired during the last action is pushed
  // here so the store can sequence a follow-up attack-lunge animation and
  // delay the damage popups on the random victim. Cleared by the store
  // after the animation is scheduled (one action ≠ one persisted entry).
  fureurStrikes?: Array<{
    attackerInstanceId: string;
    victimInstanceId: string;
  }>;
  // Transient: chaque point INDIVIDUEL d'une source de dégâts/soin séquentielle
  // (effets composés scatter, Tempête) est poussé ici dans l'ordre de résolution,
  // pour que le store rende un popup + un burst VFX décalés par point au lieu d'un
  // total agrégé par cible. Héros via le sentinel `__hero_<idx>__` (cf. fureurStrikes).
  // Vidé par le store après planification ; exclu du hash d'état.
  sequentialHits?: Array<{
    targetInstanceId: string;
    type: "damage" | "heal" | "buff";
    /** Texte du popup pour ce point précis (ex. « +1 ⚔ », « +1 ❤ »). Utile aux
     *  boosts, dont chaque point peut porter sur une stat différente : sans lui
     *  deux popups « +1 » consécutifs ne diraient pas CE qui a été gagné.
     *  Symboles plutôt que mots — ces libellés viennent du moteur, qui ne
     *  connaît pas la langue du joueur. */
    label?: string;
    /** PV réellement retirés par ce point quand ce n'est pas 1 (action sur une
     *  Éthérée : 2). Absent ⇒ 1. */
    amount?: number;
  }>;
  // Transient : chaque paquet de dégâts RÉELLEMENT appliqué à une créature
  // pendant l'action (après immunités / Bouclier / Résistance / Armure). Le
  // store n'en lit que les entrées des créatures MORTES : une créature tuée
  // quitte le plateau, donc le diff de PV ne la voit plus et son popup de
  // dégâts était perdu (plateau nettoyé par un Cataclysme = aucune animation).
  // Les survivantes restent couvertes par le diff. Un `destroy` n'y figure pas
  // (il met les PV à 0 sans passer par les dégâts) : pas de faux chiffre.
  // Vidé par le store après planification ; exclu du hash d'état.
  damageLedger?: Array<{
    targetInstanceId: string;
    amount: number;
  }>;
  // Transient : chaque carte dont le déclencheur « à la pioche » a résolu un
  // effet pendant l'action, dans l'ordre de pioche. La carte rejoint la MAIN
  // sans jamais être jouée : sans cet indice, rien à l'écran n'expliquait ses
  // dégâts / invocations, surtout pour l'adversaire (qui ne voit même pas la
  // carte). Le store la révèle avec l'overlay de lancement de sort.
  // Vidé par le store après planification ; exclu du hash d'état.
  drawTriggerEvents?: Array<{
    card: Card;
    ownerId: string;
  }>;
  // Transient : cartes tirées de la COLLECTION et offertes à une main par une
  // Faveur. Canal distinct de `drawTriggerEvents` — celui-ci ne décrit que les
  // cartes dont le déclencheur « à la pioche » a résolu, ce que Faveur ne fait
  // pas : la carte ne vient pas du deck et ne déclenche rien. Sans cet indice
  // la main grandit d'une carte que personne n'a vue arriver, y compris son
  // propriétaire (l'offre est tirée au hasard, il n'a rien choisi).
  // Vidé par le store après planification ; exclu du hash d'état.
  faveurEvents?: Array<{
    card: Card;
    ownerId: string;
  }>;
  // Transient : unités DÉVORÉES hors du terrain (main, deck, cimetière), pour
  // que le store les montre aux deux joueurs — sinon la dévoreuse grossit sans
  // que rien n'indique ce qu'elle a mangé. `ownerId` = joueur dont la zone a
  // perdu la carte. Vidé par le store après planification ; exclu du hash.
  devorationEvents?: Array<{
    card: Card;
    ownerId: string;
    zone: "hand" | "deck" | "graveyard";
  }>;
  // Transient : chaque gain d'Exploration de l'action, avec le nombre de
  // pioches qu'il a déclenchées. Les trois autres compteurs s'animent par un
  // DIFF d'état ; celui-ci ne le peut pas, parce que le palier le fait
  // REDESCENDRE dans la même action (2 + 2 ⇒ 1 : le diff verrait −1).
  // Vidé par le store après planification ; exclu du hash d'état.
  explorationEvents?: Array<{
    ownerId: string;
    amount: number;
    draws: number;
  }>;
  // Transient : emblèmes composés qui ont AGI pendant l'action (indice dans
  // `emblems` du porteur). Fait pulser leur losange dans l'orbite du héros.
  // Vidé par le store après planification ; exclu du hash d'état.
  emblemFireEvents?: Array<{
    ownerId: string;
    emblemIndex: number;
  }>;
  // Transient : Disciplines qui ont PORTÉ pendant l'action — le rang vérifié
  // (unités du plateau du contrôleur à cet instant) et les unités renforcées.
  // Le store en tire l'animation du rang ; exclu du hash d'état.
  disciplineEvents?: Array<{
    ownerId: string;
    unitIds: string[];
    beneficiaryIds: string[];
  }>;
  // Transient : capacités NOMMÉES ayant résolu pendant l'action, avec leur
  // déclencheur. Le store en tire un bruitage par capacité (table
  // `keyword_sfx`) ; le déclencheur décide de la phase d'animation où le son
  // s'enchaîne — après le son de pose pour une entrée en jeu, après le son de
  // mort pour un râle d'agonie, jamais par-dessus.
  // Vidé par le store après planification ; exclu du hash d'état.
  abilitySfxEvents?: Array<{
    abilityId: string;
    trigger: CapabilityTrigger;
  }>;
  // Transient : cartes retirées du dessus d'un deck pour payer un coût d'EXIL.
  // Elles ne rejoignent AUCUNE zone — ni cimetière, ni main — donc rien à
  // l'écran ne les montrait partir : seul le compteur du deck baissait, sans
  // que le joueur relie cette baisse à la carte qu'il venait de jouer.
  // Vidé par le store après planification ; exclu du hash d'état.
  exileCostEvents?: Array<{
    ownerId: string;
    count: number;
  }>;
  // Transient : cartes replacées de la main sur le dessus d'un deck pour payer
  // un coût de REPLI. Même besoin que l'exil — sans indice, la main rétrécit et
  // la pile grossit sans que rien ne relie les deux à la carte jouée. On ne
  // transmet que le NOMBRE : la carte repliée n'est jamais révélée, et le store
  // n'anime qu'un dos de carte.
  // Vidé par le store après planification ; exclu du hash d'état.
  topdeckCostEvents?: Array<{
    ownerId: string;
    count: number;
  }>;
  // Transient : mouvements de la zone d'ÉVEIL pendant l'action. Sans cet
  // indice, une carte disparaîtrait de la main pour réapparaître plusieurs
  // tours plus tard sur le plateau, sans que rien ne relie les deux —
  // l'adversaire, surtout, ne verrait qu'un compteur bouger dans un coin.
  // `suspend` = main → éveil, `pay` = un point versé, `arrive` = éveil → jeu.
  // La carte est transmise : l'éveil est PUBLIC, il n'y a rien à cacher.
  // Vidé par le store après planification ; exclu du hash d'état.
  eveilEvents?: Array<{
    ownerId: string;
    kind: "suspend" | "pay" | "arrive";
    card: Card;
    /** Points restants APRÈS le mouvement (0 sur `arrive`). */
    remaining: number;
  }>;
  // Transient : effets « deck » SILENCIEUX ayant réellement modifié une carte du
  // deck (Préincanter, Fortifier). Ces capacités préparent une carte que personne
  // ne voit : sans cet indice, rien à l'écran ne disait qu'elles avaient agi.
  // Le store en tire un badge qui s'élève de la pile de deck. On ne transmet
  // JAMAIS la carte visée — la capacité tient à ne pas divulguer le sommet du
  // deck. `x`/`y` portent l'amplitude réellement accordée (Préincanter est écrêté
  // au plancher de 1 mana).
  // Vidé par le store après planification ; exclu du hash d'état.
  deckEffectEvents?: Array<{
    ownerId: string;
    abilityId: "preincanter" | "fortifier";
    x: number;
    y: number;
  }>;
  // Transient : cartes liées qu'un COMPAGNONS vient de mélanger dans un deck.
  // Elles ne transitent par aucune zone visible — seul le compteur du deck monte.
  // Le store les fait filer vers la pile, comme Cycle éternel. Les révéler ne
  // divulgue rien : elles sont choisies par l'auteur de la carte, pas tirées du
  // deck du joueur.
  // Vidé par le store après planification ; exclu du hash d'état.
  /** ENTERREMENT : cartes passées du deck au cimetière pendant l'action, par
   *  propriétaire. Animation seule : vidé par le store, exclu du hash. */
  enterrementEvents?: Array<{ ownerId: string; cards: Card[]; variant?: "destruction" }>;
  /** ÉCLOSION : copies d'Infestation piochées et invoquées d'office pendant
   *  l'action, par propriétaire. Animation seule : vidé par le store, exclu du hash. */
  eclosionEvents?: Array<{ ownerId: string; cards: Card[] }>;
  compagnonsEvents?: Array<{
    ownerId: string;
    cards: Card[];
    /** Habillage de l'overlay : absent = Compagnons. */
    variant?: "infestation" | "forge";
  }>;
  // Transient: chaque dégât infligé par un effet composé DÉCLENCHÉ (mort/retour/
  // attaque/fin de tour — PAS tap/on-play) est poussé ici {source, cible, mode}
  // pour que le store trace une flèche source→cible colorée par mode (vert fin de
  // tour, rouge mort, violet attaque, bleu retour). Héros via `__hero_<idx>__`.
  // Vidé par le store après planification ; exclu du hash d'état.
  powerStrikes?: Array<{
    sourceId: string;
    targetId: string;
    mode: KeywordMode;
  }>;
  // Transient: chaque sort RELANCÉ par la capacité Relancer est poussé ici
  // {card, targetIds} — dans l'ordre de relance (plus récent d'abord) — pour que
  // le store l'anime comme un sort joué depuis la main : overlay du sort +
  // flèches vers ses cibles (choisies aléatoirement à la relance) + VFX de
  // ciblage. Cibles héros en sentinelles absolues `__hero_<idx>__` (traduites
  // par POV côté store, cf. fureurStrikes). Vidé par le store après
  // planification ; exclu du hash d'état.
  recastEvents?: Array<{
    card: Card;
    targetIds: string[];
  }>;
  // Transient: when an attack fires an "à l'attaque" composed power, the engine
  // attaches the post-power / pre-combat board here so the store can animate the
  // power in a first wave (its damage/deaths) then combat in a second wave.
  // Cleared by the store after scheduling, like fureurStrikes. Pools stripped.
  onAttackWave?: { intermediate: GameState; checkpointsBefore?: number } | null;
  /** Attaque SUSPENDUE entre ses effets « à l'attaque » et son combat : un de
   *  ces effets a posé un choix (Sélection…), qui se tranche AVANT les dégâts.
   *  Le joueur actif émet la reprise (`AttackAction.reprise`) dès la file vide ;
   *  à défaut, `end_turn` la termine d'office. Déterministe ⇒ dans le hash. */
  attaqueSuspendue?: { attackerInstanceId: string; targetInstanceId: string };
  // Transient : POINTS DE PASSAGE de l'animation — l'axe du temps INTERNE de
  // l'action, que le store ne pouvait pas deviner.
  //
  // Le store ne compare que deux états, celui d'avant et celui d'après l'action.
  // Il ignore donc QUAND, à l'intérieur de l'action, chaque point de vie a été
  // perdu : tous les dégâts partaient dans une seule salve et toutes les morts
  // dans une seule autre, quel que soit le nombre de moments que le moteur avait
  // réellement traversés. Une révélation « à la pioche » passait ainsi devant des
  // dégâts qui lui étaient ANTÉRIEURS (Diablotin Ricanant / Lances du Zénith).
  //
  // Le moteur pose donc un instantané ÉTIQUETÉ à chaque frontière connue, et le
  // store déroule la file : une vague d'animation par intervalle.
  // `onAttackWave` est l'ancêtre de ce mécanisme et reste tel quel — il porte
  // une frontière que le store traite déjà, et le fusionner ici ne se justifiera
  // que le jour où une action produira les deux.
  // Vidé par le store après planification ; exclu du hash d'état.
  animationCheckpoints?: Array<{
    label: AnimationCheckpointLabel;
    state: GameState;
    /** Nombre de points SÉQUENTIELS (scatter, Tempête) déjà émis à cet instant.
     *
     *  Ces points ne se lisent pas dans l'état : ils viennent d'un registre plat
     *  alimenté coup par coup, que comparer deux états ne permet donc pas de
     *  couper. Sans ce rang, les dégâts d'un effet « à la pioche » en scatter
     *  repartaient dans la PREMIÈRE vague — le défaut d'origine, déplacé d'un
     *  cran. Le store tranche la liste ici. */
    sequentialHitsBefore: number;
    /** Nombre de sorts RELANCÉS (recastEvents) déjà annoncés à cet instant.
     *
     *  Même besoin que le rang séquentiel : Relancer X et Déchainement X/Y
     *  annoncent chaque sort AVANT de le résoudre, et chaque sort imbriqué pose
     *  sa propre frontière « effet » APRÈS. Le store révèle donc le sort k dans
     *  l'intervalle que sa résolution a ouvert — « un sort est lancé, il se
     *  résout, puis le suivant » — au lieu d'enchaîner les sept révélations
     *  avant de peindre la première salve. */
    recastsBefore: number;
    /** Rang dans `powerStrikes` (flèches de pouvoir) à cet instant. Absent sur
     *  les états antérieurs ⇒ tout appartient à la première vague. */
    powerStrikesBefore?: number;
    /** Rang dans `abilitySfxEvents` (bruitages de capacité) à cet instant. */
    abilitySfxBefore?: number;
  }>;
  // Transient : un end_turn est en pause sur des déclencheurs « fin de tour »
  // interactifs (cibles au choix). Tant que c'est vrai et que des
  // pendingTriggers restent, la bascule de tour est différée ; finishEndTurn
  // s'exécute quand la file est vidée (cf. resolvePendingTrigger).
  endTurnPending?: boolean;
  // File ORDONNÉE des effets « fin de tour » restant à résoudre, dans l'ordre
  // strict gauche→droite du plateau du joueur sortant (curés puis composés par
  // créature). Persistée pour rendre la fin de tour RÉSUMABLE : dès qu'un effet
  // interactif est atteint, la séquence se met en pause (pendingTriggers) et
  // reprend ici — automatiques compris — après la résolution du joueur, pour que
  // l'ordre du plateau soit respecté tous régimes confondus. `undefined` = plus
  // aucun effet fin-de-tour à traiter (phase de finalisation / mort). État
  // durable (hashé/synchronisé comme pendingTriggers), pas un indice d'animation.
  endOfTurnQueue?: EndOfTurnStep[];
  // File ORDONNÉE des effets « début de tour » du joueur ENTRANT, mêmes pas et
  // même contrat d'ordre que `endOfTurnQueue`. Posée par `startTurn`, vidée en
  // ligne ; persiste tant qu'un choix de cible suspend la séquence, et reprend
  // dans `resolvePendingTrigger`. Ici la bascule est DÉJÀ faite : la pause ne
  // diffère rien, elle retient seulement le joueur entrant (aucune autre action
  // tant que `pendingTriggers` n'est pas vide). `undefined` = rien à traiter.
  // État durable (hashé/synchronisé comme pendingTriggers).
  startOfTurnQueue?: EndOfTurnStep[];
  // Pile d'effets LIFO unifiée (cf. plan « pile d'effets »). Vide entre deux
  // actions, SAUF si la résolution est suspendue sur un choix joueur : la frame
  // au sommet porte alors `awaitingChoice` et la pile persiste dans l'état
  // (hashée + snapshotée → survit au resync, comme pendingTriggers). Données
  // JSON pures (réf. créatures par instanceId, joueurs par id) pour survivre au
  // deepClone et au snapshot multijoueur.
  effectStack?: StackFrame[];
  // Compteur de débordements de la garde de pile (profondeur/boucle). Télémétrie
  // déterministe (les 2 clients le calculent à l'identique) mais classée volatile
  // (exclue du hash) pour ne jamais provoquer de verdict de désync.
  stackOverflowCount?: number;
}

export type GameActionType = "play_card" | "attack" | "end_turn" | "spell_target";

export interface PlayCardAction {
  type: "play_card";
  /** SECONDE VIE : la carte est jouée depuis le CIMETIÈRE, pour son coût
   *  alternatif, et non depuis la main. Le moteur re-valide qu'il s'agit bien
   *  d'une créature portant encore la capacité. */
  fromGraveyard?: boolean;
  /** ÉVEIL — QUATRIÈME provenance : la carte n'est ni en main, ni au cimetière,
   *  ni mémorisée par une créature ; elle attend dans la zone d'éveil du joueur
   *  avec exactement UN point restant. Cette action paie ce dernier point ET
   *  fait entrer la carte en jeu, en un seul geste indivisible.
   *
   *  Pourquoi indivisible : l'arrivée peut être impossible (plateau plein, sort
   *  sans cible valide, coût additionnel impayable). Les séparer laisserait la
   *  carte à zéro point sans pouvoir arriver — un état limbo qu'il faudrait
   *  régir à part. Ici, il suffit de refuser l'action : la carte reste en éveil
   *  avec son dernier point, et le joueur retentera plus tard. */
  fromEveil?: boolean;
  cardInstanceId: string;
  targetInstanceId?: string;
  targetMap?: Record<string, string>;  // multi-target: slot -> instanceId
  boardPosition?: number;
  graveyardTargetInstanceId?: string;
  /** Carte du cimetière choisie PAR mot-clé, quand l'unité en porte plusieurs
   *  à l'entrée en jeu (« Hiérophante Highantler » : Exhumation puis Rappel).
   *  Clés : `exhumation`, `heritage_du_cimetiere`, `rappel`. Un mot-clé absent
   *  retombe sur `graveyardTargetInstanceId` — les actions d'avant, qui n'ont
   *  que ce champ, se rejouent à l'identique. */
  graveyardTargets?: Partial<Record<string, string>>;
  divinationChoiceIndex?: number;
  /** Index de choix PAR mot-clé de deck, quand la carte en porte PLUSIEURS à
   *  l'entrée en jeu (« Veilleuse des Étoiles » : Divination puis Présage).
   *
   *  `divinationChoiceIndex` est un champ UNIQUE, partagé par Divination,
   *  Creuser et Présage. Tant qu'il était seul, deux mots-clés de deck sur la
   *  même carte lisaient forcément le même nombre : le joueur n'était consulté
   *  qu'une fois et le second effet consommait en silence le choix du premier.
   *  Cette table donne à chacun le sien, dans l'ordre composé par l'auteur.
   *
   *  `divinationChoiceIndex` reste le REPLI : les cartes à un seul mot-clé de
   *  deck continuent de ne remplir que lui, et les actions déjà journalisées
   *  (rejeu, resync) se relisent à l'identique. */
  deckChoiceIndices?: Partial<Record<"divination" | "creuser" | "presage", number>>;
  convocationRace?: string;  // chosen race for token
  selectionCardId?: number;  // chosen card ID from alliance pool
  /** Carte choisie PAR mot-clé de Sélection, quand la créature en porte
   *  PLUSIEURS à l'entrée en jeu (« Voyante des Quatre Horizons » : Sélection 3
   *  + Sélection magique 3 + Sélection Royale 5). `selectionCardId` est un
   *  champ UNIQUE : tant qu'il était seul, un seul sélecteur s'ouvrait et une
   *  seule carte était gagnée, les deux autres capacités restant muettes.
   *  Même patron que `deckChoiceIndices` ; `selectionCardId` reste le REPLI
   *  (cartes à une seule Sélection, actions déjà journalisées). */
  selectionCardIds?: Partial<Record<SelectionFamilyId, number>>;
  // Alternative-cost payments chosen by the player. discardInstanceIds picks
  // cards from the player's hand to discard (length must equal card.discard_cost);
  // sacrificeInstanceIds picks allied creatures to sacrifice (length must
  // equal card.sacrifice_cost). Distinct from `targetInstanceId` used by the
  // Sacrifice keyword to designate a buff target.
  discardInstanceIds?: string[];
  sacrificeInstanceIds?: string[];
  /** REPLI : cartes de la main replacées sur le dessus du deck (longueur égale
   *  à card.topdeck_cost). L'ORDRE COMPTE et fait partie de l'action : la
   *  première désignée finit sur le dessus, donc c'est elle qu'on repiochera en
   *  premier. Transmis tel quel à l'adversaire pour que les deux moteurs
   *  reconstruisent le même deck. */
  topdeckInstanceIds?: string[];
  /** RETRAITE : créatures du plateau à remonter en main (longueur égale à
   *  card.retreat_cost). */
  retreatInstanceIds?: string[];
  /** APPRENTISSAGE — le sort n'est PAS joué depuis la main : il est lancé par la
   *  créature qui l'a mémorisé, dont voici l'instanceId. Troisième source de
   *  `playCard`, sur le modèle de `fromGraveyard` : seule la provenance change,
   *  tout le flux de coûts, de ciblage et de résolution reste commun.
   *  `cardInstanceId` porte alors l'instance du sort mémorisé. */
  learnedFromInstanceId?: string;
  /** APPRENTISSAGE — sort de la main désigné par le joueur au moment d'APPRENDRE
   *  (à l'invocation). Un instanceId, et non un index : le champ
   *  `divinationChoiceIndex` est déjà partagé par Divination, Creuser et
   *  Présage, et une quatrième mécanique dessus deviendrait ambiguë. */
  learnSpellInstanceId?: string;
}

export interface AttackAction {
  type: "attack";
  attackerInstanceId: string;
  targetInstanceId: string;
  /** Cibles choisies pour un pouvoir composé « à l'attaque » (trigger
   *  on_attack, désignation choice). Mêmes clés que play_card : `${uid}#${i}`
   *  pour multi, `${uid}` pour cible unique. Porté par l'action ⇒ les deux
   *  clients résolvent le pouvoir à l'identique au rejeu. */
  targetMap?: Record<string, string>;
  /** Reprise d'une attaque suspendue (`GameState.attaqueSuspendue`) : ses
   *  effets « à l'attaque » sont déjà résolus, seul le combat reste à jouer. */
  reprise?: boolean;
}

export interface EndTurnAction {
  type: "end_turn";
  /** Fin de tour émise par le CHRONO arrivé à zéro, et non par un clic du
   *  joueur. Elle peut alors venir de l'un ou l'autre client (le joueur actif,
   *  ou son adversaire en secours s'il est parti) et compte pour la règle
   *  d'inactivité (cf. ReglesPartie.forfaitInactivite). */
  chrono?: boolean;
}

export interface MulliganAction {
  type: "mulligan";
  playerId: string;
  replacedInstanceIds: string[];
}

export interface HeroPowerAction {
  type: "hero_power";
  targetInstanceId?: string;
  // mode === "composed" : cibles choisies par slot `${uid}#${i}` (comme un
  // sort). Lu par runComposedCapsForCard via la carte synthétique du pouvoir.
  targetMap?: Record<string, string>;
  // Card chosen via the selection / renfort_royal / selection_magique
  // overlay when the hero power's keyword routes through a picker. The
  // engine looks the card up in allianceCardPool / allSpellsPool and adds
  // it to the caster's hand inside resolveSpellKeywords.
  selectionCardId?: number;
  /** Pouvoir à PLUSIEURS effets — une réponse par effet, clé = index de
   *  l'effet. L'effet 0 se rabat sur `targetInstanceId` / `selectionCardId`.
   *  Les cibles des effets composés vivent dans `targetMap` (`hp_<i>#<n>`). */
  ciblesEffets?: Record<number, string>;
  selectionsEffets?: Record<number, number>;
  /** Index retenu dans la modale de deck (Divination, Présage, Creuser). */
  choixDeckEffets?: Record<number, number>;
  /** Coûts additionnels du pouvoir désignés par le joueur (cf. CoutsPouvoir) :
   *  mêmes champs et mêmes règles que ceux d'une carte jouée. */
  discardInstanceIds?: string[];
  sacrificeInstanceIds?: string[];
  topdeckInstanceIds?: string[];
  retreatInstanceIds?: string[];
}

/** Activate one of the source creature's tap-mode keywords. The engine
 *  checks the creature is on the active player's board, untapped, free of
 *  summoning sickness, and that `instanceIdx` points at a KeywordInstance
 *  with `mode === "tap"`. Optional targeting payload mirrors the spell
 *  targeting flow for keywords that need to pick an opponent or ally. */
export interface TapActivateAction {
  type: "tap_activate";
  sourceInstanceId: string;
  instanceIdx: number;
  targetInstanceId?: string;
  targetMap?: Record<string, string>;
  /** Active un effet COMPOSÉ on_activation (par uid) au lieu d'un keyword tap
   *  positionnel (instanceIdx ignoré quand présent). */
  composedUid?: string;
  /** Carte choisie dans la modale « 1 parmi 3 » quand le keyword tap est une
   *  capacité Sélection (selection / selection_magique / renfort_royal). Le
   *  moteur la cherche dans allianceCardPool / allSpellsPool et l'ajoute en main. */
  selectionCardId?: number;
  /** APPRENTISSAGE au tap : sort de la main désigné par le joueur. Voir
   *  `PlayCardAction.learnSpellInstanceId` pour le choix d'un instanceId. */
  learnSpellInstanceId?: string;
  /** Index de la carte gardée sur le dessus quand le keyword tap est une
   *  Divination. Porté par l'action (et non tiré au sort) pour que les deux
   *  clients rejouent le même ordre de deck. */
  divinationChoiceIndex?: number;
  /** Index de choix PAR mot-clé de deck, quand la carte en porte PLUSIEURS à
   *  l'entrée en jeu (« Veilleuse des Étoiles » : Divination puis Présage).
   *
   *  `divinationChoiceIndex` est un champ UNIQUE, partagé par Divination,
   *  Creuser et Présage. Tant qu'il était seul, deux mots-clés de deck sur la
   *  même carte lisaient forcément le même nombre : le joueur n'était consulté
   *  qu'une fois et le second effet consommait en silence le choix du premier.
   *  Cette table donne à chacun le sien, dans l'ordre composé par l'auteur.
   *
   *  `divinationChoiceIndex` reste le REPLI : les cartes à un seul mot-clé de
   *  deck continuent de ne remplir que lui, et les actions déjà journalisées
   *  (rejeu, resync) se relisent à l'identique. */
  deckChoiceIndices?: Partial<Record<"divination" | "creuser" | "presage", number>>;
}

export interface ConcedeAction {
  type: "concede";
  playerId: string;
}

/** Résout un déclencheur interactif en attente (file `GameState.pendingTriggers`)
 *  dont le contrôleur doit choisir la cible — ex. Remontée à la mort / au retour
 *  pendant son propre tour. Dispatchée par le contrôleur (joueur actif). */
export interface ResolvePendingTriggerAction {
  type: "resolve_pending_trigger";
  triggerId: string;
  /** Cible choisie pour une remontée / un effet composé fin de tour. Absent pour
   *  une Sélection en fin de tour (qui passe par `selectionCardId`). */
  targetInstanceId?: string;
  /** Cibles choisies quand l'effet en demande PLUSIEURS (TargetSpec.count > 1
   *  en désignation « au choix »). Prime sur `targetInstanceId`, conservé pour
   *  les actions à cible unique — dont celles déjà journalisées d'une partie en
   *  cours, qu'un client à jour doit continuer à rejouer. */
  targetInstanceIds?: string[];
  /** Carte choisie pour une Sélection en fin de tour (selectionType présent). */
  selectionCardId?: number;
  /** Position choisie parmi les cartes révélées du deck (deckPick présent),
   *  0 = carte du sommet. */
  deckChoiceIndex?: number;
  /** Branche choisie pour un déclencheur « OU » (alternativeOptions présent) :
   *  uid de la capacité qui se résout, les autres sont abandonnées. */
  alternativeCapUid?: string;
  /** Capacité choisie pour un déclencheur SYNERGIE (`kw: "synergie"`) : id
   *  moteur, pris dans CAPACITES_SYNERGISABLES. */
  abilityId?: string;
}

/** Repli automatique à l'expiration de la fenêtre de choix : résout au hasard
 *  (RNG semée, déterministe) les déclencheurs en tête de file appartenant au
 *  MÊME joueur que la tête — chaque joueur garde ses propres 15 s pour ses
 *  propres choix. Émise par le propriétaire du choix (ou, en secours, par
 *  l'autre client). Le tirage est fait dans le moteur. */
export interface AutoResolvePendingTriggersAction {
  type: "auto_resolve_pending_triggers";
  /** Id de la tête de file au moment où la fenêtre a expiré. Si la tête a
   *  changé entre-temps (choix tranché, ou l'autre client a déjà replié),
   *  l'action est sans effet : c'est ce qui la rend IDEMPOTENTE quand les deux
   *  clients l'émettent. Absent (ancien client, simulation) ⇒ tête courante. */
  headTriggerId?: string;
}

/** Dépense du compteur d'Épargne : le joueur a cliqué son compteur, vu les 3
 *  cartes révélées et choisi celle qu'il garde.
 *
 *  Une seule action porte tout le choix — l'état intermédiaire du picker ne
 *  quitte jamais le client, comme pour le pouvoir de héros. Le joueur concerné
 *  est TOUJOURS `players[currentPlayerIndex]` : la règle « seulement à son
 *  tour » découle donc de la structure, sans champ à falsifier. */
export interface SpendEpargneAction {
  type: "spend_epargne";
  /** Carte choisie parmi les 3 révélées. Le moteur la re-valide (rareté,
   *  alignement, coût EXACTEMENT égal au compteur) avant de l'accorder. */
  selectionCardId: number;
}

/** Dépense du compteur de FOI : le joueur a désigné une carte parmi les 3 que
 *  `getFoiOffer` a révélées de son deck.
 *
 *  Comme pour l'Épargne, une seule action porte tout le choix et le joueur
 *  concerné est `players[currentPlayerIndex]`. L'offre est recalculée par le
 *  moteur (tirage semé sur l'état) : la carte doit en faire partie, sinon la
 *  demande est ignorée. */
export interface SpendFoiAction {
  type: "spend_foi";
  /** Instance de DECK choisie (et non un id de carte : le deck peut contenir
   *  plusieurs exemplaires de la même carte). */
  cardInstanceId: string;
}

/** Dépense du compteur de CONQUÊTE : le joueur a désigné une carte parmi les 3
 *  que `getConqueteOffer` a révélées du deck ADVERSE.
 *
 *  Même contrat que la Foi : une seule action, joueur = `players[currentPlayerIndex]`,
 *  offre recalculée par le moteur (tirage semé sur l'état) — la carte doit en
 *  faire partie et le compteur être au palier, sinon la demande est ignorée. */
export interface SpendConqueteAction {
  type: "spend_conquete";
  /** Instance du deck ADVERSE choisie. */
  cardInstanceId: string;
}

/** MACHINE en construction (cf. `PlayerState.machine`). Ce n'est PAS une
 *  carte : la carte est fabriquée à la prise en main (`buildMachineCard`), si
 *  bien que l'état ne transporte que ce qui varie.
 *
 *  `keywords` / `keyword_instances` suivent exactement le format d'une carte
 *  de la forge : une capacité par couple (id, mode), X/Y cumulés. */
export interface MachineState {
  attack: number;
  health: number;
  /** Inventions appliquées depuis la dernière prise en main. C'est aussi le
   *  coût en mana de la machine, et il est plafonné à MAX_INVENTIONS_MACHINE. */
  inventions: number;
  keywords: Keyword[];
  keyword_instances: KeywordInstance[];
}

/** PRISE EN MAIN de la machine : le joueur courant clique son compteur
 *  d'Invention. Aucune donnée — tout est dans l'état ; le moteur re-valide. */
export interface TakeMachineAction {
  type: "take_machine";
}

/** ÉVEIL — mise en éveil : la carte quitte la MAIN pour la zone d'éveil, avec
 *  autant de points que son `eveil_cost`. Ne coûte aucun mana : ce qu'on engage
 *  ici, c'est la carte elle-même et une place sous le plafond `MAX_EVEIL`. */
export interface SuspendEveilAction {
  type: "suspend_eveil";
  cardInstanceId: string;
}

/** ÉVEIL — versement de N points (N mana). N'est légale que tant qu'il reste
 *  STRICTEMENT plus d'un point APRÈS le versement : le dernier passe par
 *  `play_card` avec `fromEveil`, parce qu'il fait aussi entrer la carte en jeu.
 *
 *  Un versement ne peut donc jamais dépasser `remaining - 1`. Ce n'est pas une
 *  limite arbitraire : le dernier point est le moment où l'on choisit les
 *  cibles du sort, la place sur le plateau et les coûts additionnels. Le
 *  fondre dans un versement en gros priverait le joueur de ces choix. */
export interface PayEveilAction {
  type: "pay_eveil";
  cardInstanceId: string;
  /** Nombre de points versés. Absent ⇒ 1, pour que les actions journalisées
   *  d'avant l'ajout se rejouent à l'identique. */
  amount?: number;
}

/** ÉQUIPER un objet en jeu sur une créature alliée, contre son `equip_cost`.
 *
 *  Sert AUSSI au déplacement : équiper un objet déjà porté sur une autre
 *  créature le détache de la première. Il n'existe donc pas d'action
 *  « déséquiper » — elle ne rendrait service à personne, et l'objet libre se
 *  sacrifie (voir ci-dessous) plutôt qu'il ne se range. */
export interface EquipItemAction {
  type: "equip_item";
  itemInstanceId: string;
  targetInstanceId: string;
}

/** SACRIFIER un objet en jeu : il part au cimetière, GRATUITEMENT.
 *
 *  Cette action existe pour une raison précise. Un objet occupe une des huit
 *  places et n'est détruit par RIEN — ni attaque, ni effet d'unité, ni
 *  balayage. Sans elle, trois objets posés condamnaient leur propriétaire à
 *  jouer définitivement à cinq créatures, sans aucun recours, contre lui-même.
 *  Gratuite, parce qu'un joueur ne devrait pas avoir à payer pour réparer un
 *  encombrement qu'il s'est infligé. */
export interface SacrificeItemAction {
  type: "sacrifice_item";
  itemInstanceId: string;
}

/** MUTATION X — la carte en main devient une mutante. Toutes les réponses des
 *  modales voyagent ensemble : les deux créatures retenues (une par
 *  Découverte) et la capacité léguée par chacune (uid dans
 *  `getCapabilities` de la créature). Le moteur recalcule les offres et refuse
 *  tout ce qui en sort (cf. resoudreChoixMutation). */
export interface MutateCardAction {
  type: "mutate_card";
  cardInstanceId: string;
  creatureIds: [number, number];
  capUids: [string, string];
}

export type GameAction = EquipItemAction | SacrificeItemAction | PlayCardAction | AttackAction | EndTurnAction | MulliganAction | HeroPowerAction | TapActivateAction | ConcedeAction | ResolvePendingTriggerAction | AutoResolvePendingTriggersAction | SpendEpargneAction | SpendFoiAction | SpendConqueteAction | TakeMachineAction | SuspendEveilAction | PayEveilAction | MutateCardAction;

/** Déclencheur interactif en attente : le contrôleur doit choisir une cible
 *  avant que le jeu ne continue. Porté par l'état pour rester déterministe et
 *  rejouable côté réseau. */
/** Un effet « fin de tour » en attente de traitement dans la file ordonnée
 *  `GameState.endOfTurnQueue`. Identifie sa créature source + l'effet précis à
 *  résoudre : soit un mot-clé curé (mode end_of_turn), soit une capacité
 *  composée on_end_of_turn (par uid). Données 100% sérialisables → survit au
 *  clone/hash/resync (les références vives sont re-résolues via l'instanceId).
 *
 *  Même forme pour la file « DÉBUT de tour » (`GameState.startOfTurnQueue`) :
 *  les pas y désignent des mots-clés en mode start_of_turn et des capacités
 *  on_start_of_turn — la phase est portée par la file, pas par le pas. */
export interface EndOfTurnStep {
  /** Vide pour un pas d'EMBLÈME : un emblème n'a pas de source en jeu — c'est
   *  précisément ce qui le définit. */
  sourceInstanceId: string;
  /** Mot-clé curé en mode end_of_turn (l'instance complète : id, x, race…). */
  curated?: KeywordInstance;
  /** uid d'une capacité composée on_end_of_turn de la carte source. */
  capUid?: string;
  /** Pas « en main » (on_end_of_turn_in_hand) : la source se cherche dans la
   *  MAIN du joueur sortant, pas sur son plateau. */
  inHand?: true;
  /** Pas « au cimetière » (on_end_of_turn_in_graveyard) : la source se cherche
   *  dans le CIMETIÈRE du joueur sortant. */
  inGraveyard?: true;
  /** EMBLÈME composé : indice dans `PlayerState.emblems` du joueur sortant.
   *  Un pas d'emblème échappe au filtre « source absente ou morte » qui écarte
   *  les pas de créature — sans quoi tout emblème serait silencieusement sauté,
   *  sa source étant justement partie. */
  emblemIndex?: number;
  /** RETARD X d'une créature arrivé à terme : clé de l'entrée (cf. RetardEntry).
   *  La capacité doit encore exister sur la carte (un Silence l'annule). */
  retardKey?: string;
  /** Pas curé issu d'un Retard : sa capacité vient d'être relue sur la carte,
   *  elle n'a pas à l'être une seconde fois dans `keyword_instances`. */
  fromRetard?: true;
  /** RETARD X d'un SORT arrivé à terme : l'effet voyage avec le pas (le sort
   *  n'a pas de source en jeu, comme un emblème). */
  delayedSpell?: DelayedSpell;
}

/** Famille des « 1 parmi 3 » : même modale, mêmes déclencheurs différés, même
 *  repli au hasard — seul le VIVIER change (cf. selectionCardsForKeyword).
 *  Trésor = Sélection limitée aux OBJETS. */
export type SelectionFamilyId = "selection" | "selection_magique" | "renfort_royal" | "tresor";

export interface PendingTrigger {
  /** EMBLÈME composé en attente d'un choix de cible : indice dans
   *  `PlayerState.emblems` du contrôleur. Présent ⇒ `sourceInstanceId` est null,
   *  l'emblème n'ayant par nature aucune source en jeu. */
  emblemIndex?: number;
  /** SORT RETARDÉ arrivé à terme, en attente de sa ou ses cibles. La vue du sort
   *  voyage avec le déclencheur ; `slots` = créneaux à remplir, dans l'ordre. */
  delayedSpell?: { card: Card; slots: SpellTargetSlot[] };
  id: string;                       // déterministe (= sourceInstanceId, +uid pour les caps)
  kw?: Keyword;                     // ex. "remontee" (variante mot-clé) ; absent pour les caps
  controllerId: string;            // joueur qui choisit — PAS forcément le joueur actif (choix au tour adverse)
  sourceInstanceId: string | null; // source (exclusion de cible)
  /** Montant porté par le trigger (ex. Impact X en mode différé mort/fin de
   *  tour : la source est au cimetière, on ne peut pas relire X du plateau). */
  x?: number;
  /** Second membre d'un couple X/Y (ex. Affaiblissement -X/-Y différé). */
  y?: number;
  /** Présent ⇒ variante « effet composé fin de tour » : uid de la capability
   *  on_end_of_turn à résoudre sur la cible choisie. Absent ⇒ remontée. */
  capUid?: string;
  /** Présent ⇒ variante « Sélection en fin de tour » : famille de la capacité
   *  (selection / selection_magique / renfort_royal). Le contrôleur choisit une
   *  carte parmi `selectionOptionIds` via la modale de sélection ; la carte
   *  choisie est ajoutée à sa main. */
  selectionType?: SelectionFamilyId | "decouverte";
  /** Ids des cartes offertes (résolus en Card côté store via les pools). */
  selectionOptionIds?: number[];
  /** Présent ⇒ variante « pioche au choix dans le deck » (Traque du destin en
   *  fin/début de tour) : le contrôleur désigne une des `x` cartes du dessus de
   *  SON deck, lues à l'ouverture de la modale — le deck ne bouge pas tant que
   *  le choix est en attente. */
  deckPick?: "traque_du_destin" | "divination" | "presage";
  /** Présent ⇒ variante « OU » : le contrôleur choisit LAQUELLE de ces branches
   *  se résout. L'effet composé de chaque branche voyage AVEC le déclencheur
   *  (et non par référence à la carte) pour deux raisons : un sort n'a plus
   *  d'instance en jeu au moment du choix, et l'amplitude aléatoire a déjà été
   *  figée dans la frame — le client doit annoncer le nombre qui se résoudra,
   *  pas le plafond. */
  alternativeOptions?: { capUid: string; composed: ComposedEffect }[];
  /** Présent ⇒ variante « frame de pile suspendue » : une frame composée « au
   *  choix » (Blessure, Sous 15 PV…) attend sa cible au sommet de la pile. La
   *  réponse fixe ses `chosenTargetIds` et relance le drain — l'effet garde sa
   *  place dans l'ordre de résolution au lieu d'être rejoué à part. */
  frameId?: string;
}

/** Frame de la pile d'effets LIFO unifiée. UN frame = UN effet atomique (un
 *  `ComposedEffect`, ou un corps de mot-clé curated). Donnée JSON pure : les
 *  créatures sont référencées par `instanceId` et re-localisées à la résolution
 *  (la source peut être au cimetière), les joueurs par `id`. Voir le plan maître. */
export interface StackFrame {
  /** Id déterministe (`${sourceInstanceId}#${trigger}#${seq}`) — clé du sélecteur
   *  de cible quand la frame est suspendue sur un choix. */
  frameId: string;
  kind: "composed" | "curated" | "death_nature";
  /** Contrôleur de l'effet (owner/opponent résolus par id à la résolution). */
  ownerId: string;
  /** Source de l'effet ; null si sans source (re-localisée board+graveyard+hand). */
  sourceInstanceId: string | null;
  /** Déclencheur d'origine (cosmétique + routage du mode valeur). */
  trigger: CapabilityTrigger;
  /** kind === "composed" : snapshot inline de l'effet (pas re-lu depuis la carte,
   *  car Déclenchement rejoue l'effet d'un allié avec une autre source). */
  composed?: ComposedEffect;
  /** uid de la capability d'origine (reconstruction du sélecteur de choix). */
  capUid?: string;
  /** Carte D'ORIGINE de l'effet, en réduction.
   *
   *  Une frame re-localise sa source par `sourceInstanceId` — mais un SORT n'a
   *  plus d'instance en jeu quand il se résout, et c'est justement sa carte que
   *  lisent l'Invocation (alignement, alliance) et les Sélections (pool). Sans
   *  cette référence, un sort résolu par la pile abandonnait en silence.
   *  Réduction et non `Card` entière : la pile est sérialisée, hashée et
   *  transportée à chaque action. */
  sourceCardRef?: { id: number; name: string; alliance?: string | null; card_alignment?: string | null };
  /** Cibles choisies (pré-connues via targetMap, ou fixées après choix joueur). */
  chosenTargetIds?: string[];
  /** true ⇒ frame suspendue au sommet, en attente d'un choix de cible. */
  awaitingChoice?: boolean;
  /** « OU » : cette frame est une BRANCHE du choix (cf. Capability.alternative).
   *  Le groupe = les frames marquées qui partagent `originTag` ET `trigger` —
   *  elles sont poussées ensemble, par le même appel. */
  alternative?: boolean;
  /** Le choix est TRANCHÉ pour cette frame : elle se résout comme n'importe
   *  quelle autre. Les branches perdantes, elles, quittent la pile. Sans ce
   *  drapeau, la gagnante re-poserait la question à chaque tour de boucle. */
  alternativeSettled?: boolean;
  /** true ⇒ ne JAMAIS suspendre sur un choix : ciblage en repli déterministe
   *  (pool.slice) sans UI. Utilisé par Déclenchement pour rejouer les effets des
   *  alliés sans empiler N sélections interactives (évite l'explosion + desync). */
  noSuspend?: boolean;
  /** kind === "curated"/"death_nature" : mot-clé + X + instance à résoudre. */
  curatedKw?: Keyword;
  curatedX?: number;
  curatedInst?: KeywordInstance;
  /** Mode valeur (Déclenchement mort/retour) : rejoue le payoff sortant mais
   *  saute l'auto-suppression (self-bounce/destroy/deal_damage/debuff). */
  valueMode?: boolean;
  /** trigger === "on_wound" : ce qui a blessé la source de la frame — lu par la
   *  cible `damage_source`. `instanceId` = créature coupable ; `heroOwnerId` =
   *  joueur dont le héros sert de repli (lanceur du sort, porteur de
   *  l'emblème, héros lui-même). Les deux absents (Poison) ⇒ aucune cible. */
  woundOrigin?: { instanceId?: string; heroOwnerId?: string };
  /** Garde unifiée : profondeur depuis le déclencheur racine + id de la cause
   *  racine (détection de boucle par origine). */
  depth: number;
  originTag: string;
}

// Combat event for animations
export type CombatEventType = "damage" | "heal" | "buff" | "debuff" | "shield" | "poison" | "dodge" | "paralyze" | "resurrect" | "transform" | "empower";

export interface DamageEvent {
  targetId: string;
  amount: number;
  type: CombatEventType;
  label?: string;
  // Cosmetic override for the popup text colour. When set (e.g. the colour of
  // the effect that triggered a buff/debuff, via keywordModeColor), the overlay
  // uses it instead of the type's default palette colour. Absent ⇒ default.
  color?: string;
  x: number;
  y: number;
  delayMs?: number; // stagger delay when multiple targets share one action
  // Visual-only (cosmetic): attacker centre in viewport coords, stamped for
  // combat hits so the FX layer can shoot debris/shake along the strike
  // vector. Optional — absent for spell/ability damage (→ radial burst).
  // Computed identically on both clients from the same DOM, so it never
  // affects game state or multiplayer determinism.
  srcX?: number;
  srcY?: number;
}

// Visual-only: a creature died this action. Carries its last on-board position
// (viewport coords, captured before removal) so the FX layer can burst shards/
// ash there. Position is DOM-derived → identical on both clients, never touches
// game state.
export interface DeathFxEvent {
  instanceId: string;
  x: number;
  y: number;
  poisoned: boolean;
}

// Match data from database
export interface Match {
  id: string;
  player1_id: string;
  player2_id: string;
  winner_id: string | null;
  player1_deck_id: number;
  player2_deck_id: number;
  status: "waiting" | "active" | "finished" | "abandoned";
  created_at: string;
  finished_at: string | null;
}

// Deck from database
export interface Deck {
  id: number;
  user_id: string;
  name: string;
  hero_id: number | null;
  created_at: string;
  updated_at: string;
}

export interface DeckCard {
  id: number;
  deck_id: number;
  card_id: number;
  quantity: number;
}

// Profile from database
export interface Profile {
  id: string;
  username: string;
  role: string;
  created_at: string;
}

// User collection entry
export interface UserCollectionEntry {
  id: number;
  user_id: string;
  card_id: number;
  created_at: string;
}
