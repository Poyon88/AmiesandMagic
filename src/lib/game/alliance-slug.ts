// Adresses des pages d'alliance.
//
// Le slug est DÉRIVÉ de l'id d'alliance, jamais du nom affiché : ce dernier est
// traduit dans les 8 locales, et une URL qui change avec la langue du visiteur
// casse les liens partagés autant que l'indexation.
//
//   Humains          → /alliances/humains
//   EmpireDuMilieu   → /alliances/empire-du-milieu
//   Hommes-Bêtes     → /alliances/hommes-betes
//   Élémentaires     → /alliances/elementaires

import { ALLIANCES } from "@/lib/card-engine/constants";

/** `EmpireDuMilieu` → `empire-du-milieu`, accents et espaces compris. */
export function allianceSlug(allianceId: string): string {
  return allianceId
    // Coupe le chameau AVANT de tout passer en minuscules.
    .replace(/([a-zà-ÿ])([A-ZÀ-Þ])/g, "$1-$2")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Slug → id d'alliance. Table construite à partir de `ALLIANCES`, donc une
 *  alliance ajoutée est adressable sans qu'on touche à ce fichier. */
const PAR_SLUG: Record<string, string> = (() => {
  const out: Record<string, string> = {};
  for (const id of Object.keys(ALLIANCES)) out[allianceSlug(id)] = id;
  return out;
})();

export function allianceFromSlug(slug: string): string | null {
  return PAR_SLUG[slug] ?? null;
}

/** Les slugs des alliances PRÉSENTÉES — les mêmes que la page de garde, donc
 *  sans Mercenaires, qui est un vivier partagé et non une armée. */
export function showcaseAllianceSlugs(): string[] {
  return Object.entries(ALLIANCES)
    .filter(([, def]) => def.alignment !== "spéciale")
    .map(([id]) => allianceSlug(id));
}
