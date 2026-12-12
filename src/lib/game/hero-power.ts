// POUVOIR DE HÉROS À PLUSIEURS EFFETS.
//
// `HeroDefinition.powerEffect` porte soit UN effet (forme historique, celle des
// héros déjà en base), soit une LISTE d'effets résolus dans l'ordre d'auteur —
// ex. « Divination & Inspiration 2 ». Tout lecteur passe par `effetsDuPouvoir`,
// qui rend toujours une liste : un seul chemin, quelle que soit la forme stockée.
//
// Chaque effet a son propre créneau de cible (une cible PAR effet, désignées
// l'une après l'autre) :
//   - cible simple  : `HeroPowerAction.ciblesEffets[i]` (effet 0 : repli sur
//     `targetInstanceId`, la forme des anciens clients et des bots) ;
//   - effet composé : `targetMap["hp_<i>#<n>"]`, l'uid de sa capacité synthétique
//     étant `hp_<i>` — l'effet 0 garde donc l'uid historique `hp_0`.
import type { CoutsPouvoir, HeroDefinition, HeroPowerAction, HeroPowerEffect } from "./types";
import { SPELL_KEYWORDS } from "./spell-keywords";

/** Capacités d'UNITÉ (sans forme action) que le pouvoir de héros sait rejouer
 *  en mode « déclencher l'effet une fois » — celles qui ont leur cas dans
 *  `resolveCreatureKeywordAsHeroPower` (engine.ts). À tenir d'accord avec lui. */
const CAPACITES_UNITE_REJOUABLES: ReadonlySet<string> = new Set([
  "convocation", "convocation_simple", "corruption", "domination", "malediction", "sacrifice", "vampirisme", "prescience",
]);

/** Le mode « déclencher l'effet une fois » sait-il résoudre cette capacité ?
 *  Faux ⇒ le pouvoir serait payé (mana, utilisation) sans rien faire : c'est ce
 *  qui arrivait à « Renouveau » (Prescience) avant que son cas soit écrit. */
export function pouvoirDeclenchable(keywordId: string): boolean {
  return Object.hasOwn(SPELL_KEYWORDS, keywordId) || CAPACITES_UNITE_REJOUABLES.has(keywordId);
}

/** Plafond d'effets par pouvoir (arbitrage auteur). */
export const MAX_EFFETS_POUVOIR = 3;

/** Effet valide : un objet portant un mode connu. */
function estEffet(e: unknown): e is HeroPowerEffect {
  return !!e && typeof e === "object" && typeof (e as HeroPowerEffect).mode === "string";
}

/** Les effets du pouvoir, dans l'ordre d'auteur ; [] si le héros n'en a pas. */
export function effetsDuPouvoir(def: Pick<HeroDefinition, "powerEffect"> | null | undefined): HeroPowerEffect[] {
  const brut = def?.powerEffect as HeroPowerEffect | HeroPowerEffect[] | null | undefined;
  if (!brut) return [];
  const liste = Array.isArray(brut) ? brut : [brut];
  return liste.filter(estEffet).slice(0, MAX_EFFETS_POUVOIR);
}

/** Uid de la capacité synthétique d'un effet composé. */
export function uidEffetPouvoir(i: number): string {
  return `hp_${i}`;
}

/** Cible simple choisie pour l'effet `i`. */
export function cibleEffetPouvoir(action: HeroPowerAction, i: number): string | undefined {
  return action.ciblesEffets?.[i] ?? (i === 0 ? action.targetInstanceId : undefined);
}

/** Carte choisie dans une Sélection (et famille) pour l'effet `i`. */
export function selectionEffetPouvoir(action: HeroPowerAction, i: number): number | undefined {
  return action.selectionsEffets?.[i] ?? (i === 0 ? action.selectionCardId : undefined);
}

/** Index choisi dans une modale de deck (Divination, Présage, Creuser) pour l'effet `i`. */
export function choixDeckEffetPouvoir(action: HeroPowerAction, i: number): number | undefined {
  return action.choixDeckEffets?.[i];
}

/** Les six coûts additionnels, dans l'ordre d'affichage. */
export const CLES_COUTS_POUVOIR = ["life", "discard", "sacrifice", "exile", "topdeck", "retreat"] as const;
export type CleCoutPouvoir = (typeof CLES_COUTS_POUVOIR)[number];

/** Plafond d'un coût additionnel de pouvoir (saisie et validation serveur). */
export const MAX_COUT_POUVOIR = 10;

/** Coûts additionnels du pouvoir, NORMALISÉS : six entiers ≥ 0, quelle que soit
 *  la donnée stockée (absente, partielle, mal typée). */
export function coutsDuPouvoir(def: Pick<HeroDefinition, "powerExtraCosts"> | null | undefined): Required<CoutsPouvoir> {
  const brut = (def?.powerExtraCosts ?? {}) as Record<string, unknown>;
  const n = (cle: CleCoutPouvoir) => {
    const v = Number(brut?.[cle]);
    return Number.isFinite(v) && v > 0 ? Math.min(MAX_COUT_POUVOIR, Math.floor(v)) : 0;
  };
  return { life: n("life"), discard: n("discard"), sacrifice: n("sacrifice"), exile: n("exile"), topdeck: n("topdeck"), retreat: n("retreat") };
}

/** Forme STOCKÉE : seuls les coûts > 0, `null` s'il n'y en a aucun. */
export function coutsPouvoirStockes(couts: CoutsPouvoir | null | undefined): CoutsPouvoir | null {
  const c = coutsDuPouvoir({ powerExtraCosts: couts ?? null });
  const garde = Object.fromEntries(CLES_COUTS_POUVOIR.filter((k) => c[k] > 0).map((k) => [k, c[k]]));
  return Object.keys(garde).length > 0 ? garde : null;
}

/** Le pouvoir a-t-il au moins un coût additionnel ? */
export function pouvoirACoutAdditionnel(def: Pick<HeroDefinition, "powerExtraCosts"> | null | undefined): boolean {
  const c = coutsDuPouvoir(def);
  return CLES_COUTS_POUVOIR.some((k) => c[k] > 0);
}

/** Le pouvoir a-t-il un coût que le joueur doit DÉSIGNER (défausse, repli,
 *  sacrifice, retraite) ? PV et exil se paient d'office. */
export function pouvoirACoutADesigner(def: Pick<HeroDefinition, "powerExtraCosts"> | null | undefined): boolean {
  const c = coutsDuPouvoir(def);
  return c.discard + c.topdeck + c.sacrifice + c.retreat > 0;
}
