// Les illustrations des tuiles du hub : de vraies cartes du catalogue, une par
// alliance, qui changent chaque jour. Fonction pure — la page serveur lui passe
// les lignes et le jour, le test aussi.

export interface LigneIllustration {
  id: number;
  alliance: string | null;
  image_url: string | null;
}

/** Numéro du jour (UTC) : la sélection tourne à minuit, pas à chaque visite. */
export function jourCourant(maintenant: number = Date.now()): number {
  return Math.floor(maintenant / 86_400_000);
}

/**
 * `n` illustrations d'alliances toutes différentes. Le jour décale à la fois
 * l'alliance de départ et la carte retenue dans chaque alliance : deux jours
 * de suite ne montrent pas le même hub. Moins de `n` alliances illustrées ⇒
 * moins de `n` résultats, à l'appelant de prévoir un repli.
 */
export function choisirAffiches(
  lignes: LigneIllustration[],
  alliancesAdmises: (alliance: string) => boolean,
  jour: number,
  n: number,
): string[] {
  const parAlliance = new Map<string, string[]>();
  for (const l of [...lignes].sort((a, b) => a.id - b.id)) {
    if (!l.alliance || !l.image_url || !alliancesAdmises(l.alliance)) continue;
    const liste = parAlliance.get(l.alliance) ?? [];
    liste.push(l.image_url);
    parAlliance.set(l.alliance, liste);
  }
  const alliances = [...parAlliance.keys()].sort();
  if (alliances.length === 0) return [];
  const j = Math.abs(Math.trunc(jour));
  const out: string[] = [];
  for (let i = 0; i < Math.min(n, alliances.length); i++) {
    const images = parAlliance.get(alliances[(j + i) % alliances.length])!;
    out.push(images[j % images.length]);
  }
  return out;
}
