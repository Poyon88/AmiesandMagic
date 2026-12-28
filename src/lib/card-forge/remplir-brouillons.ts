// REMPLIR LES BROUILLONS VIDES — après le tirage (planBatch, une carte du lot
// par brouillon), on rapproche les capacités tirées du NOM et de l'IMAGE de
// chaque carte, sans rien changer au tirage lui-même :
//   1. réaffectation : deux brouillons de même coût peuvent échanger leurs
//      capacités (si la race de chacun les permet) ;
//   2. échange : une capacité de complément d'une Unité peut céder la place à
//      une capacité typique de sa race, de coût proche (même mécanisme que la
//      Création assistée).
// Chaque proposition est VÉRIFIÉE ici — barème, carte morte, doublon — et
// abandonnée si elle casse quoi que ce soit. Fonctions PURES.
import { getBareme } from "@/lib/card-engine/bareme";
import { signatureMecanique, type CardBrief } from "@/lib/card-engine/brief";
import {
  appliquerEchange, equilibrer, idDeLabel, labelUnite, META_DE_SORT, MODIFICATEURS_DE_DEGATS, planBatch, seededRng, SORTS_D_APPOINT,
  type BalancedCard, type BatchPlan, type PlannedCard,
} from "@/lib/card-engine/brief-generator";
import { regleRace } from "@/lib/card-engine/race-abilities";

const fige = (c: PlannedCard) => ({ minMana: c.mana, maxMana: c.mana });
const idsDe = (b: BalancedCard): string[] =>
  b.cardType === "spell" ? b.spellKeywords.map((k) => k.id as string) : b.labels.map((l) => idDeLabel(l) ?? l);

export const signatureDe = (b: BalancedCard): string =>
  signatureMecanique(b.plan.type, b.plan.mana, idsDe(b), b.composes.map((k) => ({ content: k.composed?.content, trigger: k.trigger })));

/** Sans capacité, ou Action réduite à un modificateur / un effet d'appoint. */
export function estMorte(b: BalancedCard): boolean {
  const ids = idsDe(b);
  if (ids.length + b.composes.length === 0) return true;
  return b.cardType === "spell" && !b.composes.length
    && !ids.some((id) => !MODIFICATEURS_DE_DEGATS.has(id) && !META_DE_SORT.has(id) && !SORTS_D_APPOINT.has(id));
}

/** Même tolérance que l'anti-doublon du tirage. */
const plafond = (mana: number) => (mana <= 1 ? 1.25 : 1.12);

/** Tire le lot et l'équilibre à coût figé : `cartes[i]` est le brouillon i. */
export function tirerRemplissage(brief: CardBrief, seed: number): { plan: BatchPlan; cartes: BalancedCard[] } {
  const plan = planBatch(brief, seededRng(seed));
  const bareme = getBareme();
  return { plan, cartes: plan.cards.map((c) => equilibrer(c, bareme, fige(c))) };
}

const permis = (race: string | null, faction: string | null, abilities: readonly string[]) => {
  const r = regleRace(race, faction);
  const labels = abilities.map((id) => labelUnite(id) ?? "");
  return !labels.some((l) => r.interdits.includes(l)) && r.obligatoires.every((l) => labels.includes(l));
};

/** Tirages que le brouillon i peut recevoir : même coût, capacités permises à sa race. */
export function tiragesPermis(cartes: readonly BalancedCard[], i: number): number[] {
  const moi = cartes[i].plan;
  return cartes.map((b, j) => j).filter((j) => {
    const p = cartes[j].plan;
    return j === i || (p.type === moi.type && p.mana === moi.mana && (p.type !== "Unité" || permis(moi.race, moi.faction, p.abilities)));
  });
}

/** Réaffectation : `choix[i] = j` donne au brouillon i les capacités du tirage
 *  j. Traitée coût par coût ; un coût dont la proposition n'est pas une
 *  permutation permise, ou dont une carte sortirait morte, hors barème ou en
 *  doublon, garde son tirage d'origine. Renvoie les coûts refusés. */
export function reaffecter(
  cartes: readonly BalancedCard[], choix: Readonly<Record<number, number>>, signaturesFaction: readonly string[],
): { cartes: BalancedCard[]; refuses: number[] } {
  const bareme = getBareme();
  const out = [...cartes];
  const refuses: number[] = [];
  const prises = new Set(signaturesFaction);
  for (const mana of [...new Set(cartes.map((b) => b.plan.mana))].sort((a, b) => a - b)) {
    const groupe = cartes.map((_, i) => i).filter((i) => cartes[i].plan.mana === mana);
    const cible = groupe.map((i) => choix[i] ?? i);
    const valide = new Set(cible).size === groupe.length && cible.every((j, k) => tiragesPermis(cartes, groupe[k]).includes(j));
    let essai: BalancedCard[] | null = null;
    if (valide && cible.some((j, k) => j !== groupe[k])) {
      essai = groupe.map((i, k) => {
        const j = cible[k];
        if (j === i) return cartes[i];
        const plan: PlannedCard = { ...cartes[j].plan, index: cartes[i].plan.index, race: cartes[i].plan.race, gender: cartes[i].plan.gender };
        return equilibrer(plan, bareme, fige(plan));
      });
      const sigs = essai.map(signatureDe);
      const tient = essai.every((b, k) => !estMorte(b) && (cible[k] === groupe[k] || b.score.ratio <= Math.max(plafond(mana), cartes[cible[k]].score.ratio + 0.02)))
        && new Set(sigs).size === sigs.length && !sigs.some((s) => prises.has(s));
      if (!tient) essai = null;
    }
    if (essai) groupe.forEach((i, k) => { out[i] = essai![k]; });
    else if (cible.some((j, k) => j !== groupe[k])) refuses.push(mana);
    for (const i of groupe) prises.add(signatureDe(out[i]));
  }
  return { cartes: out, refuses };
}

/** Échanges de capacité (Unités) : `echanges[i] = { de, vers }`. Un échange
 *  invalide, ou qui donnerait une carte morte, hors barème ou en doublon, est
 *  ignoré. Renvoie les indices réellement échangés. */
export function echanger(
  cartes: readonly BalancedCard[], echanges: Readonly<Record<number, { de: string; vers: string }>>, signaturesFaction: readonly string[],
): { cartes: BalancedCard[]; faits: number[] } {
  const bareme = getBareme();
  const out = [...cartes];
  const faits: number[] = [];
  for (const [cle, e] of Object.entries(echanges)) {
    const i = Number(cle);
    const avant = out[i];
    if (!avant || avant.plan.type !== "Unité") continue;
    // Le plan tel qu'ÉQUILIBRÉ : une capacité retirée faute de budget ne s'échange pas.
    const posees = new Set(avant.labels.map((l) => idDeLabel(l)));
    const base: PlannedCard = { ...avant.plan, abilities: avant.plan.abilities.filter((id) => posees.has(id)) };
    const plan = appliquerEchange(base, e);
    if (plan === base) continue;
    const apres = equilibrer(plan, bareme, fige(plan));
    if (estMorte(apres) || !idsDe(apres).includes(e.vers) || apres.score.ratio > Math.max(plafond(plan.mana), avant.score.ratio + 0.02)) continue;
    const autres = new Set([...signaturesFaction, ...out.filter((_, k) => k !== i).map(signatureDe)]);
    if (autres.has(signatureDe(apres))) continue;
    out[i] = apres;
    faits.push(i);
  }
  return { cartes: out, faits };
}
