// ENCHÈRES À BUDGET MAXIMUM — la règle du duel, en fonction pure.
//
// Tout montant déposé est un PLAFOND : le joueur dit jusqu'où il accepte de
// monter, et le prix affiché ne grimpe que du strict nécessaire pour qu'il
// garde (ou prenne) la tête.
//
// Ce fichier est la JUMELLE de la fonction SQL `place_bid`
// (supabase-migration-encheres-budget.sql), qui seule déplace l'argent et fait
// foi. Il existe pour deux raisons : la règle se teste ici cas par cas, et
// l'écran s'en sert pour borner la saisie avant l'appel. Toute retouche de
// l'une doit être reportée dans l'autre.
//
// Règles arbitrées avec l'auteur (2026-12-29) :
//   · un rival ne passe devant que s'il bat le plafond du meneur d'AU MOINS un
//     incrément ; à égalité ou en deçà, le premier arrivé garde la tête ;
//   · le prix s'établit juste au-dessus du perdant, jamais au plafond du
//     gagnant par principe ;
//   · le meneur peut relever son plafond, jamais le baisser ;
//   · un plafond reste strictement sous le prix d'achat immédiat.

export interface EtatEnchere {
  /** Mise de départ. */
  startingBid: number;
  /** Prix affiché ; null tant que personne n'a misé. */
  currentBid: number | null;
  /** Incrément minimum (réglage du marché). */
  increment: number;
  /** Prix d'achat immédiat, s'il y en a un. */
  buyoutPrice: number | null;
  /** Le meneur et son plafond ; null tant que personne n'a misé. */
  leader: { id: string; max: number } | null;
}

export type RefusBudget =
  | { code: "below_start"; minimum: number }
  | { code: "too_low"; minimum: number }
  | { code: "not_raised"; minimum: number }
  | { code: "reaches_buyout"; maximum: number };

export type IssueBudget =
  /** Premier budget de l'enchère : mène à la mise de départ. */
  | { kind: "first"; price: number }
  /** Le meneur relève son propre plafond : le prix ne bouge pas. */
  | { kind: "raised"; price: number; complement: number }
  /** Le rival prend la tête ; l'ancien meneur est remboursé. */
  | { kind: "leads"; price: number; beatenLeaderId: string }
  /** Le plafond du meneur tient : le rival est remboursé, le prix a monté. */
  | { kind: "beaten"; price: number; leaderId: string };

/** Le plus petit budget que ce joueur peut déposer maintenant. */
export function budgetMinimum(etat: EtatEnchere, bidderId: string): number {
  if (!etat.leader || etat.currentBid === null) return etat.startingBid;
  if (etat.leader.id === bidderId) return etat.leader.max + 1;
  return etat.currentBid + etat.increment;
}

/** Le plus grand budget déposable : un cran sous l'achat immédiat. `null` =
 *  pas de borne. */
export function budgetMaximum(etat: EtatEnchere): number | null {
  return etat.buyoutPrice === null ? null : etat.buyoutPrice - 1;
}

export function resoudreBudget(
  etat: EtatEnchere,
  bidderId: string,
  amount: number,
): { refus: RefusBudget } | { issue: IssueBudget } {
  const minimum = budgetMinimum(etat, bidderId);
  const maximum = budgetMaximum(etat);
  const leader = etat.leader;

  if (amount < minimum) {
    if (!leader || etat.currentBid === null) return { refus: { code: "below_start", minimum } };
    if (leader.id === bidderId) return { refus: { code: "not_raised", minimum } };
    return { refus: { code: "too_low", minimum } };
  }
  if (maximum !== null && amount > maximum) {
    return { refus: { code: "reaches_buyout", maximum } };
  }

  if (!leader || etat.currentBid === null) {
    return { issue: { kind: "first", price: etat.startingBid } };
  }
  if (leader.id === bidderId) {
    return { issue: { kind: "raised", price: etat.currentBid, complement: amount - leader.max } };
  }
  if (amount >= leader.max + etat.increment) {
    return { issue: { kind: "leads", price: leader.max + etat.increment, beatenLeaderId: leader.id } };
  }
  return {
    issue: {
      kind: "beaten",
      price: Math.min(leader.max, amount + etat.increment),
      leaderId: leader.id,
    },
  };
}
