// GÉNÉRATEUR PILOTÉ PAR BRIEF (Création assistée) — fonctions PURES.
//
//   planBatch(brief, rng)  → la répartition du lot, carte par carte : type,
//                            rareté, mana, race/faction, genre, capacités,
//                            déclencheurs, coût additionnel. Quotas EXACTS
//                            (méthode du plus fort reste), pas un tirage libre.
//   equilibrer(plan)       → ATK/DEF et X ajustés pour que la carte tombe sur
//                            le barème calibré (scoreCarte ≈ budgetCarte).
//
// Le code CONÇOIT la carte ; Claude n'en écrit que le nom, le texte et le
// prompt d'illustration (route generate-text). Rien ici ne touche au réseau.
import type { Capability, Card, CardType, Keyword, KeywordMode, SpellKeywordInstance } from "@/lib/game/types";
import { ABILITIES, AUTOMATIC_ABILITY_IDS } from "@/lib/game/abilities";
import { deriveCapabilities } from "@/lib/game/capability-adapter";
import { buildKeywordInstances, FORGE_TO_GAME_KEYWORD } from "@/lib/card-forge/keyword-instances";
import {
  CURATED_KEYWORD_MODES, ALLIANCES, KEYWORDS, MANA_WEIGHTS, MANA_WEIGHTS_BY_RARITY,
  RACES_ACTIONS_SEULEMENT, deriveRaceForFaction, getFactionNamesForRace, getAllianceForRace, getRacesForFaction,
} from "./constants";
import { getAvailableKeywords, getStatWeights, POIDS_HORS_PROFIL, resserrerProfil } from "./generator";
import { regleRace } from "./race-abilities";
import { aUnX, avecX, partComposeParCout, tirerCompose } from "./composed-generator";
import { getBareme, type Bareme } from "./bareme";
import { scoreCarte, type ScoreCarte } from "./card-points";
import {
  COST_FREQ_SHARE, TRIGGER_FREQ_WEIGHT, TRIGGER_NON_CITE,
  signatureMecanique, type BriefCost, type BriefTrigger, type BriefType, type CardBrief,
} from "./brief";

// ─── Aléa reproductible ─────────────────────────────────────────────────────

export type Rng = () => number;
export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffle<T>(a: T[], rng: Rng): T[] {
  const out = [...a];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
function pickWeighted<T>(items: T[], weight: (t: T) => number, rng: Rng): T | null {
  const total = items.reduce((s, t) => s + Math.max(0, weight(t)), 0);
  if (total <= 0) return items.length ? items[Math.floor(rng() * items.length)] : null;
  let r = rng() * total;
  for (const t of items) { r -= Math.max(0, weight(t)); if (r <= 0) return t; }
  return items[items.length - 1];
}

/** Répartit `n` éléments selon des parts relatives (méthode du plus fort reste). */
export function largestRemainder<K extends string>(partsIn: Partial<Record<K, number>>, n: number): Record<K, number> {
  const entries = Object.entries(partsIn).filter(([, v]) => (v as number) > 0) as [K, number][];
  const out = {} as Record<K, number>;
  const total = entries.reduce((s, [, v]) => s + v, 0);
  if (!total || n <= 0) return out;
  const brut = entries.map(([k, v]) => ({ k, exact: (v / total) * n }));
  let reste = n;
  for (const e of brut) { out[e.k] = Math.floor(e.exact); reste -= out[e.k]; }
  brut.sort((a, b) => (b.exact - Math.floor(b.exact)) - (a.exact - Math.floor(a.exact)));
  for (let i = 0; i < reste; i++) out[brut[i % brut.length].k] += 1;
  return out;
}
function expand<K extends string>(counts: Record<K, number>, rng: Rng): K[] {
  const out: K[] = [];
  for (const [k, c] of Object.entries(counts) as [K, number][]) for (let i = 0; i < c; i++) out.push(k);
  return shuffle(out, rng);
}

// ─── Capacités générables ───────────────────────────────────────────────────

/** Capacités qui exigent un réglage que le générateur ne sait pas faire
 *  (jeton, carte liée, race visée, capacité conférée, effet composé…) : jamais
 *  tirées au hasard, ni posées depuis un brief. */
export const CAPACITES_A_REGLAGE: ReadonlySet<string> = new Set([
  "entraide", "transformation", "convocation", "convocation_simple", "invocation_multiple", "invocations_multiples",
  "lycanthropie", "compagnons", "tuteur", "conferer", "neutralisation", "declenchement", "invention",
  "pauvrete",
]);

/** Côté SORT, ces capacités ne font qu'amplifier les AUTRES valeurs de l'action
 *  (« cette action inflige X dégâts supplémentaires ») : seules, elles ne font
 *  rien. Le générateur ne les pose jamais sur une Action. */
export const MODIFICATEURS_DE_SORT: ReadonlySet<string> = new Set(["seuil_colere", "lune", "soleil", "chant"]);

/** Côté sort, modifient les DÉGÂTS de l'action : n'ont de sens qu'avec une
 *  capacité qui en inflige. */
export const MODIFICATEURS_DE_DEGATS: ReadonlySet<string> = new Set(["precision", "touche_mortel", "poison", "pietinement"]);
export const SORTS_DE_DEGATS: ReadonlySet<string> = new Set(["impact", "deferlement", "siphon", "tempete", "cataclysme"]);
/** Côté sort, agissent sur l'action elle-même (rejouée, mélangée) : jamais seules. */
export const META_DE_SORT: ReadonlySet<string> = new Set(["boomerang", "seconde_vie"]);
/** Côté sort, n'apportent que de l'INFORMATION (Espionnage) : une action qui
 *  ne ferait que ça serait une carte morte. Le générateur peut les poser, mais
 *  jamais comme seul effet — un effet principal est alors ajouté. */
export const SORTS_D_APPOINT: ReadonlySet<string> = new Set(["espionnage"]);
const estEffetPrincipal = (id: string) => !MODIFICATEURS_DE_DEGATS.has(id) && !META_DE_SORT.has(id) && !SORTS_D_APPOINT.has(id);

/** Libellé de forge (clé de KEYWORDS) d'une capacité d'Unité, ou null. */
export function labelUnite(id: string): string | null {
  const a = ABILITIES[id];
  if (!a?.creature || CAPACITES_A_REGLAGE.has(id)) return null;
  const label = a.creature.label ?? a.label;
  return KEYWORDS[label] && FORGE_TO_GAME_KEYWORD[label] ? label : null;
}

/** Capacité de sort générable : paramètres réduits à un montant X, ou +X/+Y. */
export function sortGenerable(id: string): boolean {
  const a = ABILITIES[id];
  if (!a?.spell || CAPACITES_A_REGLAGE.has(id) || MODIFICATEURS_DE_SORT.has(id)) return false;
  const p = a.spell.params;
  return p.every((x) => x === "amount") || (p.length === 2 && p.includes("attack") && p.includes("health"));
}

export function capaciteCompatible(id: string, type: BriefType): boolean {
  return type === "Unité" ? labelUnite(id) != null : sortGenerable(id);
}

const ID_PAR_LABEL: Record<string, string> = Object.fromEntries(
  Object.values(ABILITIES).filter((a) => a.creature).map((a) => [a.creature!.label ?? a.label, a.id]),
);
export const idDeLabel = (label: string): string | undefined => ID_PAR_LABEL[label];

/** Une capacité d'unité à X/Y (Gloire +X/+Y, Renforcement +X/+Y…). */
const aDeuxValeurs = (label: string) => /[+-]X\/[+-]Y|X\/Y/.test(label);

// ─── Plan du lot ────────────────────────────────────────────────────────────

export type CardGender = "homme" | "femme" | "neutre";
const GENRE: Record<"M" | "F" | "O", CardGender> = { M: "homme", F: "femme", O: "neutre" };

export interface PlannedCard {
  index: number;
  type: BriefType;
  rarity: string;
  mana: number;
  alliance: string;
  race: string | null;
  faction: string | null;
  gender: CardGender;
  /** Capacités, par id de registre, dans l'ordre de pose. */
  abilities: string[];
  /** Ids issus des quotas du brief ou obligatoires de race (non retirables à l'équilibrage). */
  locked: string[];
  /** Déclencheur par capacité d'unité (absent = à l'entrée en jeu / passif). */
  modes: Record<string, KeywordMode>;
  cost: { kind: BriefCost; n: number } | null;
  /** Effets composés tirés (cf. composed-generator.ts) ; X ajusté par `equilibrer`. */
  composes: Capability[];
}

export interface BatchPlan {
  cards: PlannedCard[];
  /** Capacités privilégiées : demandé vs posé (écart quand trop peu de cartes compatibles). */
  quotas: { id: string; demande: number; pose: number }[];
  warnings: string[];
}

/** Nombre de capacités d'une carte selon sa rareté (≥ 1 : les cartes sans
 *  capacité ont été retirées du jeu en Brouillon le 2026-10-11). */
const NB_CAPACITES: Record<string, [number, number]> = {
  "Commune": [1, 1], "Peu Commune": [1, 2], "Rare": [2, 2], "Épique": [2, 3], "Légendaire": [3, 3],
};

function nombreCapacites(type: BriefType, rarity: string, max: number | undefined, rng: Rng): number {
  const [lo, hi] = NB_CAPACITES[rarity] ?? [1, 2];
  let n = lo + Math.floor(rng() * (hi - lo + 1));
  if (type === "Action") n = Math.min(n, rarity === "Commune" ? 1 : 2);
  return Math.max(1, Math.min(n, max ?? 4));
}

function piocheMana(rarity: string, brief: CardBrief, rng: Rng): number {
  const w = MANA_WEIGHTS_BY_RARITY[rarity] ?? MANA_WEIGHTS;
  const lo = brief.constraints.minMana ?? 1, hi = brief.constraints.maxMana ?? 10;
  const choix = w.map((p, i) => ({ m: i + 1, p })).filter((x) => x.m >= lo && x.m <= hi);
  return pickWeighted(choix, (x) => x.p, rng)?.m ?? lo;
}

const TRIGGER_TO_MODE: Record<BriefTrigger, KeywordMode | null> = {
  entry: null, death: "death", tap: "tap", return: "return", attack: "attack", end_of_turn: "end_of_turn",
  start_of_turn: "start_of_turn", draw: "draw", low_hp: "low_hp", wound: "wound",
};

/** Déclencheur d'une capacité d'unité selon les préférences du brief. */
export function pickTrigger(label: string, brief: CardBrief, rng: Rng): KeywordMode | null {
  const autorises = CURATED_KEYWORD_MODES[label];
  const exact = brief.modele?.triggers;
  if (!autorises || (brief.triggers.length === 0 && !exact)) return null;
  const options: BriefTrigger[] = ["entry", ...(Object.keys(TRIGGER_TO_MODE) as BriefTrigger[])
    .filter((t) => t !== "entry" && autorises.has(TRIGGER_TO_MODE[t] as never))];
  const poids = (t: BriefTrigger) => {
    // Modèle d'une faction : ses proportions, telles quelles (absent = jamais).
    if (exact) return exact[t] ?? 0;
    const cite = brief.triggers.find((x) => x.trigger === t);
    if (cite) return TRIGGER_FREQ_WEIGHT[cite.freq];
    return t === "entry" ? 1 : TRIGGER_NON_CITE;
  };
  if (exact && !options.some((o) => poids(o) > 0)) return null;
  const t = pickWeighted(options, poids, rng) ?? "entry";
  return TRIGGER_TO_MODE[t];
}

function valeurCout(kind: BriefCost, mana: number): number {
  switch (kind) {
    case "life": return 2 + Math.floor(mana / 3);
    case "exile": return 1 + Math.floor(mana / 4);
    default: return 1;
  }
}

export function planBatch(brief: CardBrief, rng: Rng): BatchPlan {
  const warnings: string[] = [];
  const n = brief.count;
  const fac = ALLIANCES[brief.alliance];
  if (!fac) return { cards: [], quotas: [], warnings: ["Alliance inconnue"] };

  const types = expand(largestRemainder<BriefType>(Object.keys(brief.types).length ? brief.types : { "Unité": 1 }, n), rng);
  const rarities = expand(largestRemainder<string>(Object.keys(brief.rarities).length ? brief.rarities : { "Commune": 1 }, n), rng);
  const manas = Object.keys(brief.manaCurve).length ? expand(largestRemainder<string>(brief.manaCurve, n), rng).map(Number) : null;
  // Le genre ne concerne que les Unités (personnages, voix d'entrée en jeu) :
  // une Action est « neutre », et les pourcentages portent sur les Unités.
  const nbUnites = types.filter((t) => t === "Unité").length;
  const genres = expand(largestRemainder<"M" | "F" | "O">(brief.gender, nbUnites), rng);
  let iGenre = 0;

  // Races : celles du brief, sinon celles de l'alliance (hors Bâtiments, jamais générés).
  const racesPossibles = (brief.races.length ? brief.races : fac.races).filter((r) => r !== "Bâtiments");
  const racesLot = racesPossibles.length ? shuffle(Array.from({ length: n }, (_, i) => racesPossibles[i % racesPossibles.length]), rng) : [];
  // Races d'actions (Potions) : jamais sur une Unité. L'Unité tombée sur l'une
  // d'elles reprend une autre race du lot ; s'il n'y en a pas, elle reste sans race.
  const racesUnites = racesPossibles.filter((r) => !RACES_ACTIONS_SEULEMENT.includes(r));
  let unitesSansRace = 0;
  const cards: PlannedCard[] = [];
  for (let i = 0; i < n; i++) {
    const type = types[i] ?? "Unité";
    const rarity = rarities[i] ?? "Commune";
    let mana = manas?.[i] ?? piocheMana(rarity, brief, rng);
    mana = Math.max(brief.constraints.minMana ?? 1, Math.min(brief.constraints.maxMana ?? 10, mana));
    let race: string | null = racesLot[i] ?? null;
    if (type === "Unité" && race && RACES_ACTIONS_SEULEMENT.includes(race)) {
      race = racesUnites.length ? racesUnites[Math.floor(rng() * racesUnites.length)] : null;
      if (!race) unitesSansRace++;
    }
    let faction: string | null = null;
    // Faction : parmi ceux du brief compatibles avec la race, sinon au hasard parmi ceux de la race.
    const factionsRace = race ? getFactionNamesForRace(brief.alliance, race) : [];
    const voulus = brief.factions.length ? brief.factions.filter((c) => factionsRace.includes(c) || getRacesForFaction(c).includes(race ?? "")) : [];
    if (voulus.length) faction = voulus[Math.floor(rng() * voulus.length)];
    else if (brief.factions.length && !race) faction = brief.factions[Math.floor(rng() * brief.factions.length)];
    else if (!brief.factions.length && factionsRace.length) faction = factionsRace[Math.floor(rng() * factionsRace.length)];
    race = deriveRaceForFaction(brief.alliance, faction, mana) ?? race;
    cards.push({
      index: i, type, rarity, mana, alliance: brief.alliance, race, faction,
      gender: type === "Unité" ? GENRE[genres[iGenre++] ?? "O"] : "neutre", abilities: [], locked: [], modes: {}, cost: null, composes: [],
    });
  }

  // Remplissage de brouillons vides : la carte i EST le brouillon i — son
  // type, son coût et sa race ne se tirent pas.
  const emplacements = brief.modele?.emplacements;
  if (emplacements) {
    cards.forEach((c, i) => {
      const e = emplacements[i];
      if (!e) return;
      Object.assign(c, { type: e.type, mana: e.mana, race: e.race, faction: brief.factions[0] ?? c.faction });
      if (e.type !== "Unité") c.gender = "neutre";
    });
  }

  // Modèle d'une faction : la répartition de SES races (quota exact, par type),
  // la race la plus rare servie d'abord, aux coûts où la faction la joue.
  const racesModele = emplacements ? undefined : brief.modele?.races;
  if (racesModele) {
    const proche = (r: string, mana: number) => [0, 1, 2].reduce((s, d) =>
      s + ((racesModele[r][String(mana - d)] ?? 0) + (d ? racesModele[r][String(mana + d)] ?? 0 : 0)) / (1 + 2 * d), 0);
    for (const type of ["Unité", "Action"] as BriefType[]) {
      let libres = cards.filter((c) => c.type === type);
      const quota = largestRemainder<string>(
        Object.fromEntries(Object.entries(racesModele).map(([r, m]) => [r, Object.values(m).reduce((s, v) => s + v, 0)])), libres.length);
      for (const [race, nb] of Object.entries(quota).sort((x, y) => x[1] - y[1])) {
        for (let k = 0; k < nb && libres.length; k++) {
          const c = pickWeighted(libres, (x) => proche(race, x.mana) + 0.05, rng)!;
          c.race = race;
          if (brief.factions.length === 1) c.faction = brief.factions[0];
          libres = libres.filter((x) => x !== c);
        }
      }
    }
  }

  // Modèle d'une faction : genre réparti PAR RACE (une race de bêtes reste neutre,
  // une faction de guerrières reste féminin), quota exact dans chaque race.
  for (const [race, parts] of Object.entries(brief.modele?.genres ?? {})) {
    const groupe = cards.filter((c) => c.type === "Unité" && c.race === race);
    const tires = expand(largestRemainder<"M" | "F" | "O">(parts, groupe.length), rng);
    groupe.forEach((c, i) => { c.gender = GENRE[tires[i] ?? "O"]; });
  }

  if (unitesSansRace) warnings.push(`${unitesSansRace} Unité(s) sans race : ${RACES_ACTIONS_SEULEMENT.join(", ")} ne se génère(nt) qu'en Action.`);

  // Emplacements de capacités, puis obligatoires de race (Unités).
  const exclues = new Set(brief.constraints.excludedAbilities ?? []);
  const slots = cards.map((c) => nombreCapacites(c.type, c.rarity, brief.constraints.maxAbilitiesPerCard, rng));
  for (const c of cards) {
    if (c.type !== "Unité") continue;
    for (const l of regleRace(c.race, c.faction).obligatoires) {
      const id = idDeLabel(l);
      if (id && !c.abilities.includes(id)) { c.abilities.push(id); c.locked.push(id); }
    }
  }
  const libre = (i: number) => slots[i] - cards[i].abilities.length;
  const totalSlots = cards.reduce((s, c, i) => s + Math.max(slots[i], c.abilities.length), 0);

  // Quotas exacts des capacités privilégiées (part de TOUTES les capacités posées).
  const pcts = Object.fromEntries(brief.abilities.map((a) => [a.id, a.pct])) as Record<string, number>;
  const resteP = Math.max(0, 100 - brief.abilities.reduce((s, a) => s + a.pct, 0));
  const quotasBruts = largestRemainder<string>({ ...pcts, ...(resteP > 0 ? { __hasard: resteP } : {}) }, totalSlots);
  const quotas: BatchPlan["quotas"] = [];
  const compatibles = (id: string) => cards.filter((c, i) => capaciteCompatible(id, c.type) && !regleRace(c.race, c.faction).interdits.includes(labelUnite(id) ?? "") && !c.abilities.includes(id) && libre(i) > 0);
  // Les capacités les plus difficiles à placer d'abord.
  const ordre = brief.abilities.map((a) => a.id).sort((a, b) => compatibles(a).length - compatibles(b).length);
  for (const id of ordre) {
    const demande = quotasBruts[id] ?? 0;
    let pose = cards.filter((c) => c.abilities.includes(id)).length; // déjà obligatoire
    // Les races qui portent le mieux la capacité d'abord (Vol → Chiroptères
    // avant Homuncules), puis les cartes qui ont le plus de place. Le mélange
    // préalable départage les ex æquo au hasard.
    const cibles = shuffle(compatibles(id), rng)
      .sort((a, b) => affinite(b, id) - affinite(a, id) || libre(b.index) - libre(a.index));
    for (const c of cibles) {
      if (pose >= demande) break;
      c.abilities.push(id); c.locked.push(id); pose++;
    }
    quotas.push({ id, demande, pose });
    if (pose < demande) warnings.push(`${ABILITIES[id]?.label ?? id} : ${pose} posée(s) sur ${demande} demandée(s) (pas assez de cartes compatibles).`);
  }

  // Complément au hasard, cohérent avec la race (profils likelyKeywords).
  // Les capacités à quota en sont exclues : leur quota est EXACT, un tirage
  // de complément ne doit pas le dépasser.
  const horsQuota = new Set([...exclues, ...brief.abilities.map((a) => a.id)]);
  for (const c of cards) {
    while (libre(c.index) > 0) {
      const id = tirerComplement(c, horsQuota, rng);
      if (!id) break;
      c.abilities.push(id);
    }
  }

  // Une Action garde toujours un effet principal ; un modificateur de dégâts
  // appelle une capacité qui inflige des dégâts.
  for (const c of cards) if (c.type === "Action") garantirEffetPrincipal(c, exclues, rng);

  // Déclencheurs.
  for (const c of cards) {
    if (c.type !== "Unité") continue;
    for (const id of c.abilities) {
      const label = labelUnite(id);
      const mode = label ? pickTrigger(label, brief, rng) : null;
      if (label && mode) c.modes[label] = mode;
    }
  }

  // Coûts additionnels : part des cartes par fréquence, un seul par carte.
  const parts = (brief.modele?.costs
    ? { ...brief.modele.costs }
    : Object.fromEntries(brief.additionalCosts.map((x) => [x.cost, COST_FREQ_SHARE[x.freq]]))) as Record<BriefCost, number>;
  const totalPart = Object.values(parts).reduce((s, v) => s + v, 0);
  const echelle = totalPart > 1 ? 1 / totalPart : 1;
  const nbCouts = largestRemainder<string>(
    { ...Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, v * echelle])), __aucun: Math.max(0, 1 - totalPart * echelle) },
    n,
  );
  const ordreCartes = shuffle(cards, rng);
  let k = 0;
  for (const [kind, nb] of Object.entries(nbCouts)) {
    if (kind === "__aucun") continue;
    for (let j = 0; j < nb && k < ordreCartes.length; j++, k++) {
      const c = ordreCartes[k];
      c.cost = { kind: kind as BriefCost, n: valeurCout(kind as BriefCost, c.mana) };
    }
  }

  // Effets composés, tirés EN DERNIER : les tirages précédents (et donc les
  // lots déjà planifiés sous une seed) restent identiques. L'effet prend la
  // place d'une capacité de complément quand il y en a une à céder.
  // Modèle d'une faction : la part de SES cartes à effet composé (nombre exact),
  // d'abord sur les cartes qui ont un complément à céder, et ses contenus.
  const modeleCompose = brief.modele?.composed;
  const elues = modeleCompose
    ? (() => {
      // Tirage sans remise, pondéré par le coût (un effet composé pèse trop
      // lourd sur une carte bon marché) ; à poids proches, d'abord les cartes
      // qui ont un complément à lui céder. Jamais à 1 ou 2 mana : même au
      // plus petit X, l'effet y dépasse le budget de la carte.
      const out = new Set<number>();
      let reste = cards.filter((x) => x.mana >= 3);
      for (let k = Math.round(modeleCompose.part * n); k > 0 && reste.length; k--) {
        const c = pickWeighted(reste, (x) => (partComposeParCout(x.mana) + 0.02) * (complementCedable(x) ? 2 : 1), rng)!;
        out.add(c.index);
        reste = reste.filter((x) => x !== c);
      }
      return out;
    })()
    : null;
  for (const c of cards) {
    if (elues ? !elues.has(c.index) : rng() >= partComposeParCout(c.mana)) continue;
    c.composes = [tirerCompose(c, rng, donnables(c, exclues), modeleCompose)];
    const cedee = complementCedable(c);
    if (cedee) {
      c.abilities = c.abilities.filter((id) => id !== cedee);
      const l = labelUnite(cedee);
      if (l) delete c.modes[l];
    }
  }

  // Quota de cartes « à choix » (arbitrage 2026-10-17) : au moins 30 % du lot
  // porte une capacité qui fait CHOISIR le joueur (découverte, compteur à
  // décision, main/cimetière). Posé en dernier, comme les effets composés, et
  // à la place d'un complément quand il y en a un à céder.
  const aChoix = (c: PlannedCard) => c.abilities.some((id) => CAPACITES_A_CHOIX.has(id))
    || c.composes.some((cap) => CONTENUS_A_CHOIX.has(cap.composed?.content ?? ""));
  let manque = Math.round(n * PART_A_CHOIX) - cards.filter(aChoix).length;
  for (const c of shuffle(cards, rng)) {
    if (manque <= 0) break;
    if (aChoix(c)) continue;
    const interdits = regleRace(c.race, c.faction).interdits;
    const options = [...CAPACITES_A_CHOIX].filter((id) => capaciteCompatible(id, c.type) && !exclues.has(id)
      && !interdits.includes(labelUnite(id) ?? "") && !ALLIANCES[c.alliance]?.forbiddenKeywords.includes(ABILITIES[id]?.creature?.label ?? ABILITIES[id]?.label ?? ""));
    // Affinité de race + socle commun : les capacités typiques passent devant
    // sans éclipser les Sélections, présentes dans toutes les alliances.
    const id = pickWeighted(options, (x) => affinite(c, x) + 0.3, rng);
    if (!id) continue;
    const cedee = complementCedable(c);
    if (cedee) {
      c.abilities = c.abilities.filter((x) => x !== cedee);
      const l = labelUnite(cedee);
      if (l) delete c.modes[l];
    }
    c.abilities.push(id);
    c.locked.push(id);
    const label = c.type === "Unité" ? labelUnite(id) : null;
    const mode = label ? pickTrigger(label, brief, rng) : null;
    if (label && mode) c.modes[label] = mode;
    manque--;
  }
  if (manque > 0) warnings.push(`Cartes à choix : ${manque} manquante(s) sur ${Math.round(n * PART_A_CHOIX)} (pas assez de capacités compatibles).`);

  // Anti-doublon (modèle d'une faction) : jamais deux cartes de même type, de même
  // coût et de mêmes capacités — ni dans le lot, ni face à la faction. On retire
  // d'abord un complément ; si tout est verrouillé (quota), la carte échange
  // ses capacités avec une carte d'un autre coût ; en dernier recours elle
  // reçoit une capacité de plus.
  if (brief.modele?.signatures) {
    const vues = new Set(brief.modele.signatures);
    // Signature et écart au barème se lisent sur la carte ÉQUILIBRÉE : à coût
    // figé, l'équilibrage retire ou ajoute des capacités, et deux plans
    // différents peuvent aboutir à la même carte. Une carte qu'il laisserait
    // sans capacité (elles pèsent plus que son budget) compte hors budget.
    const bareme = getBareme();
    const finale = (c: PlannedCard, mana = c.mana) => {
      const b = equilibrer(mana === c.mana ? c : { ...c, mana }, bareme, { minMana: mana, maxMana: mana });
      const ids = b.cardType === "spell" ? b.spellKeywords.map((k) => k.id as string) : b.labels.map((l) => idDeLabel(l) ?? l);
      // Vide, ou Action réduite à un effet d'appoint (Espionnage seul) : carte morte.
      const vide = ids.length + b.composes.length === 0
        || (b.cardType === "spell" && !b.composes.length && !ids.some(estEffetPrincipal));
      return {
        sig: signatureMecanique(c.type, mana, ids, b.composes.map((k) => ({ content: k.composed?.content, trigger: k.trigger }))),
        ratio: vide ? Number.POSITIVE_INFINITY : b.score.ratio,
      };
    };
    const sig = (c: PlannedCard, mana = c.mana) => finale(c, mana).sig;
    const permis = (c: PlannedCard, ids: readonly string[]) => {
      const interdits = regleRace(c.race, c.faction).interdits;
      return ids.every((id) => !interdits.includes(labelUnite(id) ?? ""));
    };
    const poserModes = (c: PlannedCard) => {
      if (c.type !== "Unité") return;
      for (const id of c.abilities) {
        const label = labelUnite(id);
        if (!label || c.modes[label]) continue;
        const mode = pickTrigger(label, brief, rng);
        if (mode) c.modes[label] = mode;
      }
    };
    // Le coût est figé par la courbe : une carte dont les capacités dépassent
    // son budget même aux plus petites valeurs (fréquent à 1 mana) en change.
    const plafond = (c: PlannedCard) => (c.mana <= 1 ? 1.25 : 1.12);
    const ratio = (c: PlannedCard) => finale(c).ratio;
    const obligatoires = (c: PlannedCard) => new Set(regleRace(c.race, c.faction).obligatoires.map((l) => idDeLabel(l)));
    const retirer = (c: PlannedCard, id: string) => {
      const l = labelUnite(id);
      if (l) delete c.modes[l];
      c.abilities = c.abilities.filter((x) => x !== id);
      c.locked = c.locked.filter((x) => x !== id);
    };
    let restants = 0, tropCheres = 0;
    for (const c of cards) {
      const essayees = new Set<string>();
      let meilleur: { r: number; etat: Pick<PlannedCard, "abilities" | "locked" | "modes"> } | null = null;
      for (let essai = 0; essai < 24; essai++) {
        const r = ratio(c);
        const doublon = vues.has(sig(c));
        if (!doublon && (!meilleur || r < meilleur.r)) meilleur = { r, etat: { abilities: [...c.abilities], locked: [...c.locked], modes: { ...c.modes } } };
        const cher = r > plafond(c);
        if (!doublon && !cher) break;
        const fixes = obligatoires(c);
        const retirables = [...c.abilities].reverse().filter((id) => !fixes.has(id));
        // Trop chère avec plusieurs capacités : on en retire une (un complément d'abord).
        if (cher && c.abilities.length > 1 && retirables.length) {
          retirer(c, retirables.find((id) => !c.locked.includes(id)) ?? retirables[0]);
          continue;
        }
        // Un complément se remplace ; une capacité à quota aussi, si elle ne tient pas dans le budget.
        const cible = retirables.find((id) => !c.locked.includes(id)) ?? (cher ? retirables[0] : undefined);
        if (cible) {
          essayees.add(cible);
          const nouvelle = tirerComplement({ ...c, abilities: c.abilities.filter((x) => x !== cible) }, new Set([...exclues, ...essayees, ...brief.abilities.map((a) => a.id)]), rng);
          if (!nouvelle) break;
          retirer(c, cible);
          c.abilities.push(nouvelle);
          if (c.type === "Action") garantirEffetPrincipal(c, exclues, rng);
          poserModes(c);
          continue;
        }
        if (!doublon) break;
        const autre = shuffle(cards, rng).find((o) => o !== c && o.type === c.type && o.mana !== c.mana
          && permis(o, c.abilities) && permis(c, o.abilities)
          && (!c.composes.length || o.mana >= 3) && (!o.composes.length || c.mana >= 3)
          && !vues.has(sig(o, c.mana)) && sig(c, o.mana) !== sig(o) && (!vues.has(sig(c, o.mana)) || cards.indexOf(o) > cards.indexOf(c)));
        if (autre) {
          const avait = vues.delete(sig(autre));
          const copie = { abilities: c.abilities, locked: c.locked, modes: c.modes, composes: c.composes };
          Object.assign(c, { abilities: autre.abilities, locked: autre.locked, modes: autre.modes, composes: autre.composes });
          Object.assign(autre, copie);
          if (avait) vues.add(sig(autre));
          continue;
        }
        const ajout = tirerComplement(c, new Set([...exclues, ...essayees, ...brief.abilities.map((a) => a.id)]), rng);
        if (!ajout || c.abilities.length >= 2) break;
        c.abilities.push(ajout); poserModes(c);
      }
      // Les tirages n'ont rien donné : recherche EXHAUSTIVE d'une capacité
      // seule qui tienne dans le budget sans doublonner (à 1 mana, très peu
      // d'effets passent ; un tirage pondéré peut tous les manquer).
      if (vues.has(sig(c)) || ratio(c) > plafond(c)) {
        const nue: PlannedCard = { ...c, abilities: [], locked: [], modes: {}, composes: c.mana >= 3 ? c.composes : [] };
        const tenables = complementsPossibles(nue, new Set(exclues))
          .filter((k) => c.type === "Unité" || estEffetPrincipal(k.id))
          .map((k) => ({ ...k, f: finale({ ...nue, abilities: [k.id] }) }))
          .filter((k) => k.f.ratio <= plafond(c));
        // Faute de capacité inédite qui tienne, mieux vaut un doublon jouable
        // (signalé) qu'une carte hors barème que l'équilibrage viderait.
        const inedites = tenables.filter((k) => !vues.has(k.f.sig));
        const elue = pickWeighted(inedites.length ? inedites : tenables, (k) => k.w, rng);
        if (elue) {
          Object.assign(c, { abilities: [elue.id], locked: [], modes: {}, composes: nue.composes });
          poserModes(c);
          meilleur = null;
        }
      }
      // Rien ne tient : on garde l'essai le moins cher parmi ceux qui ne doublonnent pas.
      if ((vues.has(sig(c)) || ratio(c) > plafond(c)) && meilleur) Object.assign(c, meilleur.etat);
      if (vues.has(sig(c))) restants++;
      else if (ratio(c) > plafond(c)) tropCheres++;
      vues.add(sig(c));
    }
    if (tropCheres) warnings.push(`Cartes au-dessus du barème : ${tropCheres} (aucune capacité assez légère à ce coût).`);
    if (restants) warnings.push(`Doublons de mécanique restants : ${restants} (pas assez de capacités distinctes à ce coût).`);
  }

  return { cards, quotas, warnings };
}

/** Part MINIMALE du lot qui porte une capacité à choix. */
export const PART_A_CHOIX = 0.3;
/** Capacités qui font CHOISIR le joueur : découverte (1 parmi N, ordre),
 *  compteurs à décision, choix dans la main ou le cimetière. Le simple choix
 *  de cible n'en fait pas partie. */
export const CAPACITES_A_CHOIX: ReadonlySet<string> = new Set([
  "selection", "selection_magique", "renfort_royal", "tresor", "traque_du_destin", "presage", "creuser", "divination",
  "epargne", "foi", "conquete",
  "rappel", "exhumation", "heritage_du_cimetiere", "apprentissage", "combustion",
]);
/** Contenus d'effet composé équivalents. */
const CONTENUS_A_CHOIX: ReadonlySet<string> = new Set(["selection", "selection_magique", "renfort_royal", "tresor", "epargne", "foi", "conquete", "rappel", "exhumation"]);

/** Capacités qu'un `grant_keyword` peut conférer : profil de la race, hors
 *  interdits et exclusions, et PASSIVES seulement — conférée à une unité déjà
 *  en jeu, une capacité d'entrée en jeu (Domination…) ne partirait jamais. */
function donnables(c: PlannedCard, exclues: Set<string>): string[] {
  if (!c.alliance || !ALLIANCES[c.alliance]) return [];
  return getAvailableKeywords(c.alliance, c.rarity, c.race ?? undefined, c.faction ?? undefined)
    .filter((k) => k.profiled && AUTOMATIC_ABILITY_IDS.has(FORGE_TO_GAME_KEYWORD[k.id] ?? ""))
    .map((k) => idDeLabel(k.id))
    .filter((id): id is string => !!id && !!labelUnite(id) && !exclues.has(id));
}

/** Complément que l'effet composé remplace : le dernier non verrouillé, sauf
 *  si l'Action en deviendrait incohérente (modificateur sans dégâts, méta seul). */
function complementCedable(c: PlannedCard): string | undefined {
  for (const id of [...c.abilities].reverse()) {
    if (c.locked.includes(id)) continue;
    if (c.type === "Action") {
      const reste = c.abilities.filter((x) => x !== id);
      if (reste.some((x) => MODIFICATEURS_DE_DEGATS.has(x)) && !reste.some((x) => SORTS_DE_DEGATS.has(x))) continue;
      if (reste.length && reste.every((x) => META_DE_SORT.has(x))) continue;
    }
    return id;
  }
  return undefined;
}

function garantirEffetPrincipal(c: PlannedCard, exclues: Set<string>, rng: Rng): void {
  const aDegats = c.abilities.some((id) => SORTS_DE_DEGATS.has(id));
  const veutDegats = c.abilities.some((id) => MODIFICATEURS_DE_DEGATS.has(id)) && !aDegats;
  if (!veutDegats && c.abilities.some(estEffetPrincipal)) return;
  const dispo = Object.values(ABILITIES)
    .filter((a) => sortGenerable(a.id) && estEffetPrincipal(a.id) && !exclues.has(a.id) && !c.abilities.includes(a.id))
    .filter((a) => !veutDegats || SORTS_DE_DEGATS.has(a.id));
  const id = pickWeighted(dispo, (a) => poidsAction(c, a.creature?.label ?? a.label) ?? 0.12, rng)?.id;
  if (id) c.abilities.unshift(id);
}

/** Poids d'une capacité de sort pour une Action : profil d'actions de la race
 *  (`actionKeywords`, ex. Potions), puis ombrelle d'alliance — qui ne compte
 *  qu'à moitié quand la race a son propre profil, comme pour les Unités. Sans
 *  profil d'actions de race, c'est exactement l'ombrelle d'avant. */
export function poidsAction(c: Pick<PlannedCard, "alliance" | "race">, label: string): number | undefined {
  const fac = ALLIANCES[c.alliance];
  // Le profil d'actions suit la race hors de son alliance (une Potion posée dans
  // un lot elfe reste une potion) : alliance de la carte, sinon alliance d'origine.
  const propre = c.race
    ? fac?.raceProfiles?.[c.race]?.actionKeywords ?? ALLIANCES[getAllianceForRace(c.race) ?? ""]?.raceProfiles?.[c.race]?.actionKeywords
    : undefined;
  const ombrelle = fac?.likelyKeywords[label];
  return propre?.[label] ?? (ombrelle !== undefined && propre ? ombrelle * 0.5 : ombrelle);
}

/** Capacités de complément possibles pour cette carte, avec leur poids de tirage. */
function complementsPossibles(c: PlannedCard, exclues: Set<string>): { id: string; w: number }[] {
  const interdits = new Set(regleRace(c.race, c.faction).interdits);
  if (c.type === "Unité") {
    return getAvailableKeywords(c.alliance, c.rarity, c.race ?? undefined, c.faction ?? undefined)
      .map((k) => ({ id: idDeLabel(k.id), label: k.id, weight: k.weight }))
      .filter((k): k is { id: string; label: string; weight: number } => !!k.id && labelUnite(k.id) === k.label)
      .filter((k) => !exclues.has(k.id) && !interdits.has(k.label) && !c.abilities.includes(k.id))
      .map((k) => ({ id: k.id, w: k.weight }));
  }
  const fac = ALLIANCES[c.alliance];
  const aDegats = c.abilities.some((id) => SORTS_DE_DEGATS.has(id));
  const dispo = Object.values(ABILITIES)
    .filter((a) => sortGenerable(a.id) && !exclues.has(a.id) && !c.abilities.includes(a.id))
    .filter((a) => (MODIFICATEURS_DE_DEGATS.has(a.id) ? aDegats : META_DE_SORT.has(a.id) ? c.abilities.length > 0 : true))
    .filter((a) => !fac.forbiddenKeywords.includes(a.creature?.label ?? a.label));
  const profil = (a: (typeof dispo)[number]) => poidsAction(c, a.creature?.label ?? a.label);
  return resserrerProfil(
    dispo.map((a) => ({ a, w: profil(a) ?? POIDS_HORS_PROFIL, profiled: profil(a) !== undefined })),
    (x) => x.w, (x) => x.profiled, (x, w) => ({ ...x, w }),
  ).map((x) => ({ id: x.a.id, w: x.w }));
}

function tirerComplement(c: PlannedCard, exclues: Set<string>, rng: Rng): string | null {
  return pickWeighted(complementsPossibles(c, exclues), (x) => x.w, rng)?.id ?? null;
}

// ─── Échange de capacité au concept ─────────────────────────────────────────
// Au moment du concept, Claude peut remplacer UNE capacité de complément d'une
// Unité par une capacité typique de sa race (liste fermée, coût proche) :
// le nom et le visuel peuvent ainsi corriger une mécanique qui jure avec eux.

export interface EchangeCapacite { de: string; vers: string; raison: string }

/** Capacités qu'un échange peut retirer : ni verrouillées (quota du brief,
 *  obligatoire de race), ni porteuses d'un déclencheur. Unités seulement. */
export function echangeables(c: PlannedCard): string[] {
  if (c.type !== "Unité") return [];
  return c.abilities.filter((id) => {
    const l = labelUnite(id);
    return !!l && !c.locked.includes(id) && !c.modes[l];
  });
}

/** Remplaçantes possibles : profil race/faction, tirables, absentes de la carte,
 *  de coût proche (±1) d'une capacité échangeable ; les 6 plus typiques. */
export function candidatsEchange(c: PlannedCard, exclues: readonly string[] = []): { id: string; label: string; cout: number }[] {
  const couts = echangeables(c).map((id) => KEYWORDS[labelUnite(id)!]?.cost ?? 0);
  if (!couts.length) return [];
  return getAvailableKeywords(c.alliance, c.rarity, c.race ?? undefined, c.faction ?? undefined)
    .filter((k) => k.profiled)
    .map((k) => ({ id: idDeLabel(k.id), label: k.id, cout: k.cost, poids: k.weight }))
    .filter((k): k is { id: string; label: string; cout: number; poids: number } => !!k.id && labelUnite(k.id) === k.label)
    .filter((k) => !exclues.includes(k.id) && !c.abilities.includes(k.id))
    .filter((k) => couts.some((x) => Math.abs(k.cout - x) <= 1))
    .sort((a, b) => b.poids - a.poids)
    .slice(0, 6)
    .map(({ id, label, cout }) => ({ id, label, cout }));
}

/** La carte avec l'échange appliqué (la remplaçante est verrouillée pour que
 *  l'équilibrage ne la retire pas). Échange devenu invalide ⇒ carte inchangée. */
export function appliquerEchange(c: PlannedCard, e: Pick<EchangeCapacite, "de" | "vers"> | null | undefined, exclues: readonly string[] = []): PlannedCard {
  if (!e || !echangeables(c).includes(e.de) || !candidatsEchange(c, exclues).some((k) => k.id === e.vers)) return c;
  return {
    ...c,
    abilities: c.abilities.map((id) => (id === e.de ? e.vers : id)),
    locked: [...c.locked, e.vers],
  };
}

/** Affinité d'une carte pour une capacité : son poids de tirage selon le
 *  profil faction > race > alliance (0 si la capacité ne lui est pas tirable). */
export function affinite(c: PlannedCard, id: string): number {
  if (c.type === "Unité") {
    const label = labelUnite(id);
    if (!label) return 0;
    const k = getAvailableKeywords(c.alliance, c.rarity, c.race ?? undefined, c.faction ?? undefined).find((k) => k.id === label);
    // Poids BRUT (non resserré) : comparable à celui d'une Action.
    return !k ? 0 : k.profiled ? k.weight : POIDS_HORS_PROFIL;
  }
  const a = ABILITIES[id];
  return poidsAction(c, a?.creature?.label ?? a?.label ?? "") ?? POIDS_HORS_PROFIL;
}

// ─── Équilibrage au barème ──────────────────────────────────────────────────

export interface BalancedCard {
  plan: PlannedCard;
  cardType: CardType;
  attack: number | null;
  health: number | null;
  /** Unité : libellés de forge posés et leurs X. */
  labels: string[];
  xValues: Record<string, number>;
  yValues: Record<string, number>;
  /** Action : capacités de sort. */
  spellKeywords: SpellKeywordInstance[];
  score: ScoreCarte;
  /** Capacités retirées faute de budget. */
  retirees: string[];
  /** Effets composés, X ajusté au barème. */
  composes: Capability[];
}

const CHAMP_COUT: Record<BriefCost, keyof Card> = {
  life: "life_cost", discard: "discard_cost", sacrifice: "sacrifice_cost", exile: "exile_cost", topdeck: "topdeck_cost",
};

/** Champs « carte » communs au score et à l'enregistrement. */
export function champsCarte(b: Omit<BalancedCard, "score" | "retirees">) {
  const isSpell = b.cardType === "spell";
  const keyword_instances = isSpell ? [] : buildKeywordInstances({
    labels: b.labels, xValues: b.xValues, yValues: b.yValues, modes: b.plan.modes, isSpellCard: false,
    extras: {
      rfY: b.yValues["Renforcement +X/+Y"], afY: b.yValues["Affaiblissement -X/-Y"],
      fdaY: b.yValues["Force des ancêtres +X/+Y"], dcY: b.yValues["Déchainement X/Y"],
    },
  });
  const keywords = isSpell ? [] : b.labels.map((l) => FORGE_TO_GAME_KEYWORD[l]).filter((k): k is Keyword => !!k);
  const couts = { life_cost: 0, discard_cost: 0, sacrifice_cost: 0, exile_cost: 0, topdeck_cost: 0, eveil_cost: 0 } as Record<string, number>;
  if (b.plan.cost) couts[CHAMP_COUT[b.plan.cost.kind] as string] = b.plan.cost.n;
  return {
    card_type: b.cardType,
    mana_cost: b.plan.mana,
    attack: b.attack,
    health: b.health,
    rarity: b.plan.rarity,
    keywords,
    keyword_instances: keyword_instances.length ? keyword_instances : null,
    spell_keywords: isSpell && b.spellKeywords.length ? b.spellKeywords : null,
    spell_effects: null,
    ...couts,
  };
}

function noter(bareme: Bareme, b: Omit<BalancedCard, "score" | "retirees">): ScoreCarte {
  const brouillon = { ...champsCarte(b), effect_text: "" } as unknown as Card;
  let caps: ReturnType<typeof deriveCapabilities> = [];
  try { caps = deriveCapabilities(brouillon); } catch { caps = []; }
  return scoreCarte(bareme, { ...brouillon, capabilities: [...caps, ...b.composes] });
}

const TOLERANCE = 0.05;
/** Clé de l'X des effets composés parmi les X ajustés par l'équilibrage. */
const CLE_COMPOSE = "_compose";
/** Au-delà de cet écart seulement, on touche à la STRUCTURE de la carte
 *  (retirer une capacité, monter X). En deçà, l'écart vient de la granularité
 *  des stats — un point d'ATK vaut ~13 % du budget d'une carte à 3 mana — et
 *  on garde la carte telle que planifiée. */
const TOLERANCE_STRUCTURE = 0.10;

/** ATK/DEF puis X ajustés pour approcher le barème (±5 %). En dernier
 *  recours, le coût en mana bouge de ±1 puis ±2 (dans les bornes du brief),
 *  et une carte encore trop faible (Action sans X : Boomerang, Silence)
 *  reçoit une capacité de complément — sans dépasser 2 capacités sur une
 *  Commune, 3 au-delà. */
export function equilibrer(
  plan: PlannedCard,
  bareme: Bareme = getBareme(),
  bornes: { minMana?: number; maxMana?: number } = {},
): BalancedCard {
  let best = equilibrerBorne(plan, bareme, bornes);
  const plafond = plan.type === "Action" ? (["Épique", "Légendaire"].includes(plan.rarity) ? 3 : 2) : plan.rarity === "Commune" ? 2 : 3;
  const rng = seededRng(plan.index * 7919 + plan.mana);
  let enrichi = plan;
  while (best.score.ratio < 1 - TOLERANCE && enrichi.abilities.length < plafond) {
    const id = tirerComplement(enrichi, new Set(), rng);
    if (!id) break;
    enrichi = { ...enrichi, abilities: [...enrichi.abilities, id] };
    const r = equilibrerBorne(enrichi, bareme, bornes);
    if (Math.abs(r.score.ratio - 1) < Math.abs(best.score.ratio - 1)) best = r;
  }
  if (ecartBareme(best) > TOLERANCE) best = retoucherStructure(plan, best, bareme, bornes);
  return best;
}

const ecartBareme = (b: BalancedCard) => Math.abs(b.score.ratio - 1);

/** Bornes d'équilibrage d'une carte du lot : un brief qui fixe une COURBE de
 *  mana fige le coût (combler une courbe n'a de sens qu'au coût demandé) ;
 *  sinon, le coût peut bouger dans les bornes du brief. */
export function bornesEquilibrage(brief: CardBrief, c: PlannedCard): { minMana?: number; maxMana?: number } {
  return Object.keys(brief.manaCurve).length ? { minMana: c.mana, maxMana: c.mana } : brief.constraints;
}

/** Remplaçantes envisagées par la retouche : les plus typiques de la carte. */
function candidatsRetouche(c: PlannedCard, n = 10): string[] {
  if (c.type === "Unité") {
    if (!ALLIANCES[c.alliance]) return [];
    return getAvailableKeywords(c.alliance, c.rarity, c.race ?? undefined, c.faction ?? undefined)
      .sort((a, b) => b.weight - a.weight)
      .map((k) => idDeLabel(k.id))
      .filter((id): id is string => !!id && labelUnite(id) != null && !c.abilities.includes(id))
      .slice(0, n);
  }
  const fac = ALLIANCES[c.alliance];
  return Object.values(ABILITIES)
    .filter((a) => sortGenerable(a.id) && !c.abilities.includes(a.id) && !MODIFICATEURS_DE_DEGATS.has(a.id) && !META_DE_SORT.has(a.id))
    .filter((a) => !fac?.forbiddenKeywords.includes(a.creature?.label ?? a.label))
    .sort((a, b) => (fac?.likelyKeywords[b.creature?.label ?? b.label] ?? POIDS_HORS_PROFIL) - (fac?.likelyKeywords[a.creature?.label ?? a.label] ?? POIDS_HORS_PROFIL) || a.id.localeCompare(b.id))
    .slice(0, n * 2)
    .map((a) => a.id);
}

/** Une Action reste jouable : un effet principal (ou un effet composé), et
 *  pas de modificateur de dégâts sans dégâts. */
function actionValide(c: PlannedCard): boolean {
  if (c.type !== "Action") return true;
  const principal = c.composes.length > 0 || c.abilities.some((id) => !MODIFICATEURS_DE_DEGATS.has(id) && !META_DE_SORT.has(id));
  const modOk = !c.abilities.some((id) => MODIFICATEURS_DE_DEGATS.has(id)) || c.abilities.some((id) => SORTS_DE_DEGATS.has(id));
  return principal && modOk;
}

/** Retouche de STRUCTURE quand ATK/DEF, X et le coût n'ont pas suffi (cas
 *  typique : coût figé par une courbe). Jusqu'à 3 pas, chacun gardant la
 *  meilleure variante : remplacer une capacité de complément par une plus
 *  typique, la retirer (trop forte : une Commune à 1 mana peut être sans
 *  capacité), ou ajouter une capacité / un effet composé (trop faible).
 *  Déterministe : les concepts et le lancement retombent sur la même carte. */
function retoucherStructure(plan: PlannedCard, depart: BalancedCard, bareme: Bareme, bornes: { minMana?: number; maxMana?: number }): BalancedCard {
  let cur = plan, res = depart;
  for (let pas = 0; pas < 3 && ecartBareme(res) > TOLERANCE; pas++) {
    const trop = res.score.ratio > 1;
    const cands = candidatsRetouche(cur);
    const libres = cur.abilities.filter((id) => !cur.locked.includes(id));
    const variantes: PlannedCard[] = [];
    const sans = (id: string) => {
      const modes = { ...cur.modes };
      const l = labelUnite(id);
      if (l) delete modes[l];
      return modes;
    };
    for (const id of libres) {
      for (const k of cands) variantes.push({ ...cur, abilities: cur.abilities.map((x) => (x === id ? k : x)), modes: sans(id) });
      if (trop) variantes.push({ ...cur, abilities: cur.abilities.filter((x) => x !== id), modes: sans(id) });
    }
    if (!trop) {
      for (const k of cands) variantes.push({ ...cur, abilities: [...cur.abilities, k] });
      if (!cur.composes.length && cur.mana >= 4) variantes.push({ ...cur, composes: [tirerCompose(cur, seededRng(cur.index * 31 + cur.mana))] });
    }
    let meilleure: { v: PlannedCard; r: BalancedCard } | null = null;
    for (const v of variantes) {
      if (!actionValide(v)) continue;
      const r = equilibrerBorne(v, bareme, bornes);
      if (!meilleure || ecartBareme(r) < ecartBareme(meilleure.r)) meilleure = { v, r };
    }
    if (!meilleure || ecartBareme(meilleure.r) >= ecartBareme(res)) break;
    cur = meilleure.v;
    res = meilleure.r;
  }
  return res;
}

function equilibrerBorne(plan: PlannedCard, bareme: Bareme, bornes: { minMana?: number; maxMana?: number }): BalancedCard {
  const lo = Math.max(1, bornes.minMana ?? 1), hi = Math.min(10, bornes.maxMana ?? 10);
  let best = equilibrerAMana(plan, bareme);
  if (Math.abs(best.score.ratio - 1) <= TOLERANCE) return best;
  for (const d of [1, -1, 2, -2]) {
    const mana = plan.mana + d;
    if (mana < lo || mana > hi) continue;
    const r = equilibrerAMana({ ...plan, mana }, bareme);
    if (Math.abs(r.score.ratio - 1) < Math.abs(best.score.ratio - 1)) best = r;
    if (Math.abs(best.score.ratio - 1) <= TOLERANCE) break;
  }
  return best;
}

function equilibrerAMana(plan: PlannedCard, bareme: Bareme): BalancedCard {
  const isUnit = plan.type === "Unité";
  const retirees: string[] = [];
  let abilities = [...plan.abilities];
  // Au-delà, X ne veut plus dire grand-chose (Rappel 10, Conquête 10…).
  const xMax = Math.min(10, plan.mana + 2);

  const construire = (atk: number | null, def: number | null, xs: Record<string, number>) => {
    const labels = isUnit ? abilities.map(labelUnite).filter((l): l is string => !!l) : [];
    const xValues: Record<string, number> = {};
    const yValues: Record<string, number> = {};
    const spellKeywords: SpellKeywordInstance[] = [];
    if (isUnit) {
      for (const l of labels) if (KEYWORDS[l]?.scalable) {
        xValues[l] = xs[l] ?? 1;
        if (aDeuxValeurs(l)) yValues[l] = xs[l] ?? 1;
      }
    } else {
      for (const id of abilities) {
        const p = ABILITIES[id]?.spell?.params ?? [];
        const x = xs[id] ?? 1;
        const inst: SpellKeywordInstance = { id: id as SpellKeywordInstance["id"] };
        if (p.includes("amount")) inst.amount = x;
        if (p.includes("attack")) { inst.attack = x; inst.health = x; }
        spellKeywords.push(inst);
      }
    }
    const composes = plan.composes.map((cap) => (aUnX(cap) ? avecX(cap, xs[CLE_COMPOSE] ?? 1) : cap));
    return { plan: { ...plan, abilities }, cardType: (isUnit ? "creature" : "spell") as CardType, attack: atk, health: def, labels, xValues, yValues, spellKeywords, composes };
  };
  const composeX = plan.composes.some(aUnX) ? [CLE_COMPOSE] : [];
  const scalables = () => [
    ...(isUnit
      ? abilities.map(labelUnite).filter((l): l is string => !!l && !!KEYWORDS[l]?.scalable)
      : abilities.filter((id) => (ABILITIES[id]?.spell?.params ?? []).length > 0)),
    ...composeX,
  ];
  const xs: Record<string, number> = {};
  for (const k of scalables()) xs[k] = Math.max(1, Math.floor(plan.mana / 3));

  const w = isUnit ? getStatWeights(plan.alliance, plan.race, plan.faction) : { atk: 1, def: 1 };
  const maxRatio = w.atk > 1.3 || w.def > 1.3 ? 3.0 : 2.5;
  const statsDe = (total: number): [number, number] => {
    let atk = Math.max(1, Math.round(total * (w.atk / (w.atk + w.def))));
    let def = Math.max(1, total - atk);
    if (Math.max(atk, def) / Math.min(atk, def) > maxRatio) {
      if (atk > def) atk = Math.floor(def * maxRatio); else def = Math.floor(atk * maxRatio);
    }
    return [atk, def];
  };

  /** Meilleur total de stats pour les X courants. */
  const meilleur = () => {
    if (!isUnit) { const c = construire(null, null, xs); return { c, s: noter(bareme, c) }; }
    let best: { c: ReturnType<typeof construire>; s: ScoreCarte } | null = null;
    for (let total = 2; total <= plan.mana * 3 + 8; total++) {
      const [atk, def] = statsDe(total);
      const c = construire(atk, def, xs);
      const s = noter(bareme, c);
      if (!best || Math.abs(s.ratio - 1) < Math.abs(best.s.ratio - 1)) best = { c, s };
      if (s.ratio > 1 + TOLERANCE) break; // au-delà, ça ne fait qu'empirer
    }
    return best!;
  };

  let res = meilleur();
  for (let iter = 0; iter < 40 && Math.abs(res.s.ratio - 1) > TOLERANCE; iter++) {
    const trop = res.s.ratio > 1;
    const sc = scalables();
    if (Math.abs(res.s.ratio - 1) <= TOLERANCE_STRUCTURE) {
      // Seule retouche permise : baisser un X au-dessus de 1 si ça rapproche.
      const k = trop ? sc.filter((x) => (xs[x] ?? 1) > 1)[0] : undefined;
      if (!k) break;
      xs[k] -= 1;
      const r2 = meilleur();
      if (Math.abs(r2.s.ratio - 1) < Math.abs(res.s.ratio - 1)) { res = r2; continue; }
      xs[k] += 1;
      break;
    }
    if (trop) {
      const k = sc.filter((x) => (xs[x] ?? 1) > 1).sort((a, b) => (xs[b] ?? 1) - (xs[a] ?? 1))[0];
      if (k) { xs[k] -= 1; res = meilleur(); continue; }
      // Retire d'abord une capacité de COMPLÉMENT, jamais un quota ni un obligatoire.
      const retirable = [...abilities].reverse().find((id) => !plan.locked.includes(id));
      if (retirable && abilities.length > 1) { abilities = abilities.filter((x) => x !== retirable); retirees.push(retirable); res = meilleur(); continue; }
      break;
    } else {
      const k = sc.filter((x) => (xs[x] ?? 1) < xMax).sort((a, b) => (xs[a] ?? 1) - (xs[b] ?? 1))[0];
      if (k) { const avant = res.s.ratio; xs[k] += 1; res = meilleur(); if (res.s.ratio > 1 + TOLERANCE && avant < 1) { xs[k] -= 1; res = meilleur(); break; } continue; }
      break;
    }
  }
  return { ...res.c, score: res.s, retirees };
}

/** Règle de nom (arbitrage 2026-10-12) : au-dessus de Commune = édition
 *  limitée ⇒ nom propre ou unité spécifique ; Commune ⇒ jamais de nom propre. */
export function regleNom(rarity: string): "propre" | "generique" {
  return rarity === "Commune" ? "generique" : "propre";
}

