// DECK AU HASARD — tirage d'un deck légal de 50 cartes dans UNE faction.
//
// Pur : aucune lecture, aucun hasard caché (la RNG est injectée). L'appelant
// fournit les cartes UTILISABLES — déjà filtrées sur la possession du joueur,
// le statut et le format — et les héros utilisables. Le tirage respecte les
// règles du constructeur de deck : 50 cartes, une faction, emplacements de
// rareté du format Expert, exemplaires, plafond par capacité, ni objet ni
// carte hors deck, ni Mercenaires ni Universel.
//
// Décisions de l'auteur (2027-01-01) :
//  · courbe de mana FIXE, coûts 1→10 ; un coût à court de cartes se complète
//    par le coût voisin ;
//  · environ deux tiers d'unités, et des unités aux petits coûts ;
//  · rareté AU HASARD : une carte prend un emplacement de sa rareté ou d'une
//    rareté supérieure, sans chercher à placer les plus rares ;
//  · héros tiré au hasard parmi ceux de la faction.
import type { Card } from "./types";
import { estAllianceTransverse } from "@/lib/card-engine/constants";
import { CAPABILITY_LIMIT_EXEMPT, DECK_SIZE, capabilityLimitFor } from "./constants";
import { estAjoutableAuDeck, namedCreatureCapabilityIds } from "./deck-rules";

/** Cartes visées par coût (index 0 = coût 1 … index 9 = coût 10). Total 50. */
export const COURBE_DECK_HASARD: readonly number[] = [6, 9, 9, 8, 6, 5, 3, 2, 1, 1];
/** Dont unités, par coût. Total 32 ; le reste (18) sont des actions. */
export const UNITES_DECK_HASARD: readonly number[] = [4, 6, 6, 5, 4, 3, 2, 1, 1, 0];

/** Emplacements de rareté du format Expert, de la plus rare à la plus commune. */
const PALIERS = ["Légendaire", "Épique", "Rare", "Peu Commune", "Commune"] as const;
const EMPLACEMENTS: Record<string, number> = { "Légendaire": 2, "Épique": 4, "Rare": 6, "Peu Commune": 8, "Commune": 30 };

export interface HerosTirable { id: number; faction: string | null }
export interface DeckTire { heroId: number; faction: string; cards: { card_id: number; quantity: number }[] }

const rangRarete = (c: Card) => Math.max(0, PALIERS.indexOf((c.rarity ?? "Commune") as typeof PALIERS[number]));
const exemplairesMax = (c: Card) => ((c.rarity ?? "Commune") === "Commune" ? 3 : 1);
/** Coût ramené à la courbe : 0 compte pour 1, au-delà de 10 pour 10. */
const trancheDeCout = (c: Card) => Math.min(10, Math.max(1, c.mana_cost ?? 1));
const auHasard = <T,>(liste: readonly T[], rng: () => number): T => liste[Math.min(liste.length - 1, Math.floor(rng() * liste.length))];

/** Cartes d'une faction qui peuvent entrer dans un deck au hasard. */
function vivierDeFaction(cartes: readonly Card[], faction: string): Card[] {
  return cartes.filter((c) =>
    c.faction === faction && !estAllianceTransverse(c.alliance) && estAjoutableAuDeck(c)
    && (c.card_type === "creature" || c.card_type === "spell"));
}

/** Tire un deck de `faction`, ou null si 50 cartes légales sont impossibles
 *  (vivier trop mince, aucun héros). */
export function genererDeckAuHasard(args: {
  cartes: readonly Card[];
  heros: readonly HerosTirable[];
  faction: string;
  rng: () => number;
}): DeckTire | null {
  const { faction, rng } = args;
  const herosDeFaction = args.heros.filter((h) => h.faction === faction);
  if (herosDeFaction.length === 0) return null;
  const vivier = vivierDeFaction(args.cartes, faction);

  const quantites = new Map<number, number>();
  const occupes: number[] = PALIERS.map(() => 0);
  const capacites = new Map<string, number>();
  const idsDe = new Map<number, string[]>();
  const capacitesDe = (c: Card) => {
    let ids = idsDe.get(c.id);
    if (!ids) { ids = namedCreatureCapabilityIds(c).filter((id) => !CAPABILITY_LIMIT_EXEMPT.has(id)); idsDe.set(c.id, ids); }
    return ids;
  };
  /** Palier qui accueillerait la carte : le sien, sinon un plus rare ; -1 = aucun. */
  const palierLibre = (c: Card): number => {
    for (let i = rangRarete(c); i >= 0; i--) if (occupes[i] < EMPLACEMENTS[PALIERS[i]]) return i;
    return -1;
  };
  const admissible = (c: Card): boolean =>
    (quantites.get(c.id) ?? 0) < exemplairesMax(c)
    && palierLibre(c) !== -1
    && capacitesDe(c).every((id) => (capacites.get(id) ?? 0) < capabilityLimitFor(id));
  const ajouter = (c: Card) => {
    quantites.set(c.id, (quantites.get(c.id) ?? 0) + 1);
    occupes[palierLibre(c)]++;
    for (const id of capacitesDe(c)) capacites.set(id, (capacites.get(id) ?? 0) + 1);
  };

  /** Une carte pour (coût, type) ; à défaut le coût voisin, puis l'autre type,
   *  en s'éloignant pas à pas. */
  const tirer = (cout: number, unite: boolean): Card | null => {
    const candidats = (k: number, u: boolean) =>
      k < 1 || k > 10 ? [] : vivier.filter((c) => trancheDeCout(c) === k && (c.card_type === "creature") === u && admissible(c));
    for (let d = 0; d <= 9; d++) {
      for (const u of [unite, !unite]) {
        // À distance 0, l'autre type passe APRÈS le coût voisin du même type.
        if (d === 0 && u !== unite) continue;
        const lot = d === 0 ? candidats(cout, u) : [...candidats(cout - d, u), ...candidats(cout + d, u)];
        if (lot.length > 0) return auHasard(lot, rng);
        if (d === 1 && u === unite) {
          const memeCout = candidats(cout, !unite);
          if (memeCout.length > 0) return auHasard(memeCout, rng);
        }
      }
    }
    return null;
  };

  // Unités d'abord, coût par coût : ce sont elles qui rendent le deck jouable.
  for (const unite of [true, false]) {
    for (let k = 1; k <= 10; k++) {
      const voulues = unite ? UNITES_DECK_HASARD[k - 1] : COURBE_DECK_HASARD[k - 1] - UNITES_DECK_HASARD[k - 1];
      for (let n = 0; n < voulues; n++) {
        const carte = tirer(k, unite);
        if (!carte) return null;
        ajouter(carte);
      }
    }
  }

  const cards = [...quantites].map(([card_id, quantity]) => ({ card_id, quantity }));
  if (cards.reduce((s, c) => s + c.quantity, 0) !== DECK_SIZE) return null;
  return { heroId: auHasard(herosDeFaction, rng).id, faction, cards };
}

/** Factions où un deck au hasard est possible avec ces cartes et ces héros. */
export function factionsTirables(cartes: readonly Card[], heros: readonly HerosTirable[]): string[] {
  const factions = [...new Set(heros.map((h) => h.faction).filter((f): f is string => !!f))];
  // RNG fixe : la faisabilité ne doit pas dépendre d'un tirage chanceux à
  // l'affichage puis malchanceux au lancement — l'appelant retente au besoin.
  return factions
    .filter((faction) => { let g = 1; return genererDeckAuHasard({ cartes, heros, faction, rng: () => ((g = (g * 16807) % 2147483647) - 1) / 2147483646 }) !== null; })
    .sort((a, b) => a.localeCompare(b, "fr"));
}
