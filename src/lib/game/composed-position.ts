// ORDRE D'AUTEUR entre mots-clés et effets COMPOSÉS.
//
// Jusqu'ici un effet composé était toujours rangé en QUEUE : trié après les
// mots-clés à la lecture (`orderCreatureCapsByKeywords`), résolu après la
// cascade des mots-clés curés, affiché après eux. L'auteur ne pouvait donc
// jamais dire « d'abord l'effet composé, puis le mot-clé ».
//
// Le modèle : chaque effet composé porte `Capability.position`, l'index — dans
// la liste d'auteur des mots-clés de la carte — du mot-clé DEVANT lequel il se
// place. Liste d'auteur : `keywords[]` pour une créature, `spell_keywords[]`
// pour un sort. Absent ⇒ en queue, exactement l'ancien comportement : aucune
// carte existante ne bouge, aucune migration.
//
// Une seule fonction de tri sert le moteur (getCapabilities), l'affichage (les
// icônes et le détail des cartes, via `order` CSS) et les éditeurs — sans quoi
// les trois divergeraient un à un, comme keywords[] et keyword_instances
// avaient divergé avant `orderedKeywordSlots`.
import type { Capability, Card } from "./types";

// (types en tête : `CarteOrdonnee` sert à tout le fichier)
type CarteOrdonnee = Pick<Card, "card_type" | "keywords"> & Partial<Pick<Card, "spell_keywords">>;

/** Nombre de CRÉNEAUX de la liste d'auteur : les mots-clés devant lesquels un
 *  composé peut se placer. Unité : `keywords[]`. Action : ses mécaniques
 *  (`spell_keywords[]`) puis ses dons (`keywords[]`), dans cet ordre — le même
 *  décompte que le moteur (`nbCreneaux` de resolveSpellCard). */
export function authorSlotCount(card: CarteOrdonnee): number {
  const kws = (card.keywords ?? []).length;
  return card.card_type === "spell" ? (card.spell_keywords?.length ?? 0) + kws : kws;
}

/** Rang EFFECTIF d'un composé. Une position qui ne désigne aucun mot-clé
 *  existant (`>= slots`) ne place le composé devant rien : il est EN QUEUE,
 *  exactement comme un composé sans position, et se départage alors par son
 *  ordre de création.
 *
 *  Sans cette règle, deux composés d'une carte SANS mot-clé — l'un sans
 *  position, l'autre en position 0 parce qu'il a été ajouté par l'éditeur
 *  unifié — se rangeaient à l'envers : le « 0 » fantôme passait devant, et le
 *  second effet créé se résolvait avant le premier (vu sur « Temple en
 *  Marche » : les dégâts partaient avant l'Invocation). */
export function effectiveComposedRank(position: number | undefined, slots: number): number {
  return position != null && position < slots ? position : Number.POSITIVE_INFINITY;
}

/** Rang d'auteur d'une capacité. Fini pour un mot-clé déclaré et pour un
 *  composé placé devant un mot-clé existant ; `Infinity` pour tout le reste
 *  (mot-clé conféré au runtime, don d'un sort, composé sans position ou dont
 *  la position ne désigne rien), qui reste en queue. */
export function authorRankOfCap(card: CarteOrdonnee, cap: Capability): number {
  if (cap.composed) return effectiveComposedRank(cap.position, authorSlotCount(card));
  if (card.card_type === "spell") {
    const m = /^sk_(\d+)$/.exec(cap.uid);
    return m ? Number(m[1]) : Number.POSITIVE_INFINITY;
  }
  const i = ((card.keywords ?? []) as unknown as string[]).indexOf(cap.abilityId);
  return i === -1 ? Number.POSITIVE_INFINITY : i;
}

/** Clé de tri : un composé positionné en `p` passe AVANT le mot-clé de rang
 *  `p` (clé paire), le mot-clé prend la clé impaire suivante. `Infinity` reste
 *  `Infinity` : les capacités hors liste se départagent par leur index
 *  d'origine (tri stable). */
export function orderKey(rank: number, composed: boolean): number {
  if (!Number.isFinite(rank)) return Number.POSITIVE_INFINITY;
  return rank * 2 + (composed ? 0 : 1);
}

/** Tri STABLE des capacités d'une carte dans l'ordre d'auteur. Vaut pour les
 *  créatures (mots-clés selon `keywords[]`) comme pour les sorts (mécaniques
 *  selon `spell_keywords[]`, dons en queue). */
export function orderCapabilitiesByAuthor(card: CarteOrdonnee, caps: Capability[]): Capability[] {
  if (caps.length < 2) return caps;
  return caps
    .map((c, i) => ({ c, i, k: orderKey(authorRankOfCap(card, c), !!c.composed) }))
    // Comparaison et non soustraction : `Infinity - Infinity` vaut NaN.
    .sort((a, b) => (a.k === b.k ? a.i - b.i : a.k < b.k ? -1 : 1))
    .map((x) => x.c);
}

// ─── Affichage ──────────────────────────────────────────────────────────────
// Les rangées de cartes sont des conteneurs flex : chaque pastille reçoit un
// `order` CSS calculé ici, ce qui intercale les composés sans réécrire les
// boucles de rendu. Valeurs FINIES (le CSS ne connaît pas Infinity) et bornées
// sous `POWER_ORDER_LAST`, réservé aux éléments qui doivent rester derrière
// (les stats, poussées à droite).

const RANK_CAP = 9_999;
/** `order` des éléments qui suivent tous les pouvoirs (stats…). */
export const POWER_ORDER_LAST = 99_999;

function finiteKey(rank: number, composed: boolean): number {
  return orderKey(Math.min(Number.isFinite(rank) ? rank : RANK_CAP, RANK_CAP), composed);
}

/** `order` d'un mot-clé de CRÉATURE (rang dans `keywords[]`). */
export function keywordDisplayOrder(card: Pick<Card, "keywords">, kw: string): number {
  const i = ((card.keywords ?? []) as unknown as string[]).indexOf(kw);
  return finiteKey(i === -1 ? RANK_CAP : i, false);
}

/** `order` d'une mécanique de SORT (index dans `spell_keywords[]`). */
export function spellKeywordDisplayOrder(index: number): number {
  return finiteKey(index, false);
}

/** `order` d'un mot-clé CONFÉRÉ par un sort : après toutes les mécaniques du
 *  sort, dans l'ordre de `keywords[]` — la place qu'il a toujours eue. */
export function grantedKeywordDisplayOrder(card: Pick<Card, "keywords" | "spell_keywords">, kw: string): number {
  const i = ((card.keywords ?? []) as unknown as string[]).indexOf(kw);
  return finiteKey((card.spell_keywords?.length ?? 0) + (i === -1 ? RANK_CAP : i), false);
}

/** `order` d'un effet composé : sa `position` si elle désigne un mot-clé de la
 *  carte (`slots` = authorSlotCount), en queue sinon. Deux composés en queue
 *  ont le même `order` : le flex les laisse dans l'ordre du tableau, celui de
 *  leur création — le même départage que le moteur. */
export function composedDisplayOrder(cap: Capability, slots: number): number {
  return finiteKey(effectiveComposedRank(cap.position, slots), true);
}

/** Position à donner à un composé AJOUTÉ maintenant pour qu'il reste APRÈS les
 *  mots-clés déjà saisis et AVANT ceux qui viendront : « ajouté en premier ⇒
 *  résolu en premier », c'est le contrat de la forge. */
export function positionAfterExisting(keywordCount: number): number {
  return Math.max(0, keywordCount);
}
