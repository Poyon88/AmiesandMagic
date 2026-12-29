// Choix des cartes d'une leçon dans le catalogue RÉEL. Fonctions pures : le
// serveur leur donne les cartes, elles rendent le rôle → carte.
import type { Card } from "@/lib/game/types";
import {
  cardNeedsCreuser, cardNeedsPresage, creatureNeedsComposedGraveyardTarget, creatureNeedsDivination,
  creatureNeedsGraveyardTarget, creatureNeedsMagicalSelection, creatureNeedsRenfortRoyal, creatureNeedsSelection,
  creatureNeedsTarget, creatureNeedsTraqueDuDestin, creatureNeedsTresor,
  getDiscardCost, getEveilCost, getExileCost, getLifeCost, getRetreatCost, getSacrificeCost, getTopdeckCost,
} from "@/lib/game/engine";
import type { ChoixCarte, CritereCarte, Lecon } from "./types";

/** Une carte qu'un débutant peut poser d'UN geste : ni coût additionnel, ni
 *  cible, ni modale à l'entrée en jeu. */
export function seJoueDUnGeste(c: Card): boolean {
  if (getLifeCost(c) + getDiscardCost(c) + getSacrificeCost(c) + getExileCost(c) + getTopdeckCost(c) + getRetreatCost(c) + getEveilCost(c) > 0) return false;
  if (c.card_type !== "creature") return false;
  return !(
    creatureNeedsTarget(c) || creatureNeedsGraveyardTarget(c) || creatureNeedsComposedGraveyardTarget(c)
    || creatureNeedsDivination(c) || cardNeedsCreuser(c) || cardNeedsPresage(c)
    || creatureNeedsSelection(c) || creatureNeedsRenfortRoyal(c) || creatureNeedsTresor(c)
    || creatureNeedsMagicalSelection(c) || creatureNeedsTraqueDuDestin(c)
  );
}

/** Capacités qui changent l'issue d'un combat ou peuplent le terrain : une
 *  leçon des premiers pas, qui compte les unités et annonce le résultat d'une
 *  attaque, doit les éviter. La liste n'a pas à être exacte — le vérificateur
 *  (`npm run tutoriel:verifier`) rejoue chaque leçon contre le catalogue. */
const PERTURBATEURS = new Set<string>([
  "taunt", "divine_shield", "esquive", "resistance", "armure", "premiere_frappe", "riposte", "touche_mortel", "poison",
  "peste", "paralysie", "indestructible", "etheree", "ombre", "invisible", "resurrection", "seconde_vie", "terreur",
  "charge", "raid", "celerite", "double_attaque", "regeneration", "malefice", "souffle_de_feu", "persecution", "carnage",
  "drain_de_vie", "vampirisme", "liaison_de_vie", "combustion", "convocation", "convocation_simple",
  "convocations_multiples", "invocation", "invocations_multiples", "invocation_multiple", "appel_de_la_faction",
  "appel_supreme", "dedoublement", "compagnons", "mimique", "tempete", "impact", "canon", "cataclysme", "deferlement",
  "entrave", "execution", "silence", "affaiblissement", "domination", "corruption", "remontee", "pietinement", "fureur", "vol",
  // Statistiques qui bougent toutes seules : la leçon annonce des chiffres.
  "purete", "discipline", "bravoure", "loyaute", "sang_mele", "instinct_de_meute", "force_des_ancetres", "commandement",
  "fierte_de_la_faction", "solidarite", "entraide", "esprit_de_corps", "usurpation", "serment_du_sang", "positionnement",
  "lune", "soleil", "chant", "necrophagie", "richesse", "pauvrete", "devoration", "renforcement", "entrainement", "fortifier",
]);

/** 0 : aucune capacité ; 1 : capacités sans incidence connue sur le déroulé ;
 *  2 : capacité perturbatrice ou effet composé. La plus simple est préférée. */
export function complexite(c: Card): number {
  const ids = [...(c.keywords ?? []), ...(c.capabilities ?? []).map((k) => k.abilityId)] as string[];
  if (ids.length === 0) return 0;
  return ids.some((id) => PERTURBATEURS.has(id) || id.startsWith("_")) ? 2 : 1;
}

function convient(c: Card, k: CritereCarte): boolean {
  if (c.card_type !== k.type) return false;
  if (c.rarity !== "Commune" || !c.image_url) return false;
  if ((c as { status?: string }).status && (c as { status?: string }).status !== "playable") return false;
  if ((c as { deckable?: boolean | null }).deckable === false) return false;
  const a = c.attack ?? 0, h = c.health ?? 0;
  if (k.atkMin != null && a < k.atkMin) return false;
  if (k.atkMax != null && a > k.atkMax) return false;
  if (k.pvMin != null && h < k.pvMin) return false;
  if (k.pvMax != null && h > k.pvMax) return false;
  return k.type !== "creature" || seJoueDUnGeste(c);
}

export class CarteIntrouvable extends Error {
  constructor(public role: string) { super(`[tutoriel] aucune carte pour le rôle « ${role} »`); }
}

/** Résout les rôles d'une leçon. `parAlliance` : les cartes de chaque alliance
 *  en jeu ; `parId` : les cartes désignées par identifiant. Deux rôles ne
 *  reçoivent jamais la même carte. Déterministe : simplicité, puis id. */
export function choisirCartes(
  lecon: Pick<Lecon, "cartes">,
  alliances: { joueur: string; ordinateur: string },
  parAlliance: Record<string, Card[]>,
  parId: Map<number, Card>,
): Record<string, Card> {
  const prises = new Set<number>();
  const res: Record<string, Card> = {};
  const roles = Object.entries(lecon.cartes) as [string, ChoixCarte][];
  // Les cartes désignées d'abord : un critère ne doit pas les leur prendre.
  for (const [role, choix] of roles) {
    if (!("id" in choix)) continue;
    const c = parId.get(choix.id);
    if (!c) throw new CarteIntrouvable(role);
    res[role] = c; prises.add(c.id);
  }
  for (const [role, choix] of roles) {
    if ("id" in choix) continue;
    const vivier = parAlliance[alliances[choix.camp]] ?? [];
    const couts = Array.isArray(choix.cout) ? choix.cout : [choix.cout];
    const rang = (x: Card) => couts.indexOf(x.mana_cost);
    const nb = (x: Card) => Math.max(x.keywords?.length ?? 0, x.capabilities?.length ?? 0);
    const c = vivier
      .filter((x) => !prises.has(x.id) && rang(x) >= 0 && convient(x, choix))
      .sort((x, y) => rang(x) - rang(y) || complexite(x) - complexite(y) || nb(x) - nb(y) || x.id - y.id)[0];
    if (!c) throw new CarteIntrouvable(role);
    res[role] = c; prises.add(c.id);
  }
  return res;
}
