import { ALLIANCES, estAllianceTransverse } from "@/lib/card-engine/constants";

// Alliances proposées au choix de départ — partagé par l'écran d'onboarding et
// la route qui l'enregistre, pour qu'aucun des deux ne puisse dériver.
//
// « Mercenaires » en est EXCLUE : c'est l'alliance neutre, déjà offerte à tout
// le monde et exemptée de la règle mono-alliance du deck builder. La proposer
// reviendrait à vendre du vide et à priver le joueur de son vrai choix.

export const STARTER_ALLIANCE_IDS: readonly string[] = Object.keys(ALLIANCES)
  // Idem « Universel », le réservoir sans alliance (actions et objets).
  .filter((id) => !estAllianceTransverse(id))
  .sort((a, b) => a.localeCompare(b, "fr"));

export function isValidStarterAlliance(id: unknown): id is string {
  return typeof id === "string" && STARTER_ALLIANCE_IDS.includes(id);
}
