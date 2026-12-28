import { isCardOwned, type OwnershipContext } from "./collection";
import type { Card } from "./types";
import { estAllianceTransverse } from "@/lib/card-engine/constants";

/**
 * Ce qui manque à un deck pour être jouable.
 *
 * Le cas n'existe qu'après coup : un deck est TOUJOURS construit avec des
 * cartes possédées — le constructeur le vérifie à la sauvegarde. Il devient
 * injouable ensuite, quand une alliance est reprise à la suite d'un
 * remboursement Stripe.
 *
 * D'où le choix de GARDER le deck plutôt que de le supprimer : le joueur y a
 * passé du temps, et racheter l'alliance suffit à le rendre jouable tel quel.
 * Le supprimer transformerait un incident de paiement en perte définitive de
 * travail.
 *
 * Fonction pure, séparée de l'écran : c'est la même règle de possession
 * (`isCardOwned`) que la collection et le constructeur, et elle doit rester
 * testable sans base ni rendu.
 */
export interface DeckPlayability {
  playable: boolean;
  /** Nombre de cartes du deck que le joueur ne possède plus. */
  missingCount: number;
  /** Alliances à récupérer pour rendre le deck jouable, sans doublon et triées.
   *  C'est ce que la boutique doit proposer de racheter. */
  missingAlliances: string[];
}

export function deckPlayability(
  cards: Pick<Card, "id" | "alliance" | "rarity" | "set_id">[],
  ctx: OwnershipContext,
): DeckPlayability {
  const alliances = new Set<string>();
  let missingCount = 0;

  for (const card of cards) {
    if (isCardOwned(card as Card, ctx)) continue;
    missingCount++;
    // Une carte sans alliance ne se rachète pas en boutique : on la compte comme
    // manquante mais on ne promet pas un rachat qui n'existe pas.
    // Idem Mercenaires et Universel : aucune alliance à racheter.
    if (card.alliance && !estAllianceTransverse(card.alliance)) alliances.add(card.alliance);
  }

  return {
    playable: missingCount === 0,
    missingCount,
    missingAlliances: [...alliances].sort((a, b) => a.localeCompare(b, "fr")),
  };
}
