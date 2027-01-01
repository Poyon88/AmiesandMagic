// Règles de composition de deck portant sur les capacités.
// Helpers purs (sans React) partagés par la validation live (canAddCard) et la
// validation de sauvegarde (deckStats.violations) du DeckBuilder.

import type { Card, CardStatus } from "./types";
import { ABILITIES } from "./abilities";
import { getCapabilities } from "./capability-adapter";
import { composedIcon } from "./composed-display";
import { CAPABILITY_LIMIT_EXEMPT, capabilityLimitFor } from "./constants";

/** Ids de capacités NOMMÉES portées par une carte, dédupliqués. Une capacité est
 *  « nommée » si son `abilityId` existe dans le registre ABILITIES.
 *
 *  Un EFFET COMPOSÉ compte sous le nom qu'il AFFICHE (décision de l'auteur,
 *  2027-01-01). La carte le présente avec l'icône et le nom d'une capacité
 *  simple — un soin composé s'intitule « Guérison », une Double Attaque
 *  conférée « Double Attaque » — et c'est ce nom que le joueur lit dans son
 *  deck. Le laisser hors décompte permettait de dépasser le plafond : 15
 *  Invocation simples, plus autant d'Invocations composées qu'on voulait.
 *  L'id vient de `composedIcon`, la source même du nom affiché, donc le
 *  décompte ne peut pas diverger de ce que montre la carte. Un effet composé
 *  sans nom résoluble (icône générique) ne compte pour rien.
 *
 *  Les OBJETS comptent, au même titre que les créatures. La limite par capacité
 *  borne combien de fois une même capacité peut apparaître dans un deck ; or un
 *  objet la délivre exactement comme une créature — il la TRANSFÈRE à son
 *  porteur. Les en exempter aurait ouvert la porte de derrière : dix objets
 *  conférant Vol pour contourner un plafond que dix créatures n'auraient pas eu
 *  le droit de franchir.
 *
 *  Les ACTIONS comptent aussi : leurs pouvoirs (`spell_keywords`) portent le
 *  même id que la capacité d'unité (Invention, Rappel, Impact…) et
 *  `getCapabilities` les rend comme tels. Les en exempter laissait dépasser le
 *  plafond sans limite — 12 unités Invention + autant d'actions Invention
 *  qu'on voulait, le badge n'en affichant que 12. */
export function namedCreatureCapabilityIds(card: Card): string[] {
  const ids = new Set<string>();
  for (const cap of getCapabilities(card)) {
    if (ABILITIES[cap.abilityId]) ids.add(cap.abilityId);
    else if (cap.composed) {
      // `spell_guerison` → `guerison` : même capacité, vocabulaire des actions.
      const id = composedIcon(cap).keyword.replace(/^spell_/, "");
      if (id && ABILITIES[id]) ids.add(id);
    }
  }
  return [...ids];
}

/** Total d'occurrences par capacité nommée sur l'ensemble du deck, pondéré par
 *  la quantité de chaque carte. Les capacités exemptées (Vol/ranged) sont
 *  ignorées. */
export function creatureCapabilityCounts(
  entries: Iterable<{ card: Card; quantity: number }>,
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const { card, quantity } of entries) {
    for (const id of namedCreatureCapabilityIds(card)) {
      if (CAPABILITY_LIMIT_EXEMPT.has(id)) continue;
      counts.set(id, (counts.get(id) ?? 0) + quantity);
    }
  }
  return counts;
}

/** Capacités dépassant LEUR plafond, avec un libellé lisible et le plafond en
 *  question — les messages d'erreur doivent citer la valeur réellement
 *  appliquée, qui n'est plus la même pour toutes (cf. capabilityLimitFor). */
export function capabilityLimitViolations(
  counts: Map<string, number>,
): { id: string; label: string; count: number; max: number }[] {
  const out: { id: string; label: string; count: number; max: number }[] = [];
  for (const [id, count] of counts) {
    const max = capabilityLimitFor(id);
    if (count > max) out.push({ id, label: ABILITIES[id]?.label ?? id, count, max });
  }
  return out;
}


/** Ids des sets « spéciaux ». Chargé une fois par match ; `undefined` ⇒ aucun. */
export type SpecialSetIds = ReadonlySet<number>;

/** Écarte des POOLS DE COLLECTION les cartes issues d'un set spécial.
 *
 *  Point de passage UNIQUE, appliqué à la CONSTRUCTION des pools plutôt qu'aux
 *  ~8 résolveurs qui y puisent (Sélection ×3, Invocation, Invocations
 *  multiples, Déchainement, Concentration, Épargne). Un résolveur ajouté
 *  demain hérite donc de la règle sans qu'on ait à y penser — c'est exactement
 *  le genre d'inventaire dupliqué qui a déjà dérivé plusieurs fois ici.
 *
 *  Ce filtre ne touche QUE les tirages : une carte de set spécial reste
 *  collectionnable, deck-able, piochable et jouable. Seules les offres que le
 *  joueur n'a pas construites lui-même l'ignorent. */
export function excludeSpecialSets<T extends { set_id?: number | null }>(
  cards: T[],
  specialSetIds: SpecialSetIds | undefined,
): T[] {
  if (!specialSetIds || specialSetIds.size === 0) return cards;
  return cards.filter((c) => c.set_id == null || !specialSetIds.has(c.set_id));
}

/** Écarte des POOLS DE TIRAGE les cartes marquées NON DÉCOUVRABLES.
 *
 *  Même intention que `excludeSpecialSets`, à la carte plutôt qu'au set, et même
 *  point de passage : la CONSTRUCTION des pools, pas les ~8 résolveurs qui y
 *  puisent. Un résolveur ajouté demain hérite de la règle sans qu'on y pense.
 *
 *  Ce filtre ne touche QUE les tirages : une carte non découvrable reste
 *  collectionnable, deck-able, piochable et jouable. Seules les offres que le
 *  joueur n'a pas construites lui-même l'ignorent.
 *
 *  `undefined` vaut DÉCOUVRABLE : les cartes chargées par un chemin qui ne
 *  sélectionne pas encore la colonne ne doivent pas disparaître des pools en
 *  silence. Seul un `false` explicite exclut. */
export function excludeNonDiscoverable<T extends { discoverable?: boolean | null }>(
  cards: T[],
): T[] {
  return cards.filter((c) => c.discoverable !== false);
}

/** Écarte des POOLS DE TIRAGE les cartes HORS DECK (`deckable === false`).
 *
 *  Une carte hors deck n'arrive en partie que DÉSIGNÉE par une autre (Invocation
 *  désignée, Tuteur, Transformation, Compagnons) : elle n'a sa place dans aucun
 *  tirage. Même point de passage que les filtres voisins — la construction des
 *  pools — et même convention : `undefined` vaut constructible. */
export function excludeHorsDeck<T extends { deckable?: boolean | null }>(cards: T[]): T[] {
  return cards.filter((c) => c.deckable !== false);
}

/** Les cartes qu'un TIRAGE peut proposer : hors sets spéciaux, découvrables,
 *  constructibles en deck et jouables. Composition UNIQUE des quatre filtres,
 *  appelée partout où un vivier se construit (match, rejeu, simulation) — une
 *  règle ajoutée ici vaut pour tous, sans site à retrouver. */
export function tirables<T extends { set_id?: number | null; discoverable?: boolean | null; deckable?: boolean | null; status?: CardStatus | null }>(
  cards: T[],
  specialSetIds: SpecialSetIds | undefined,
): T[] {
  return onlyPlayable(excludeHorsDeck(excludeNonDiscoverable(excludeSpecialSets(cards, specialSetIds))));
}

/** Une carte peut-elle entrer dans un deck construit ?
 *
 *  Les OBJETS n'y entrent jamais : on les trouve EN JEU (Trésor, Compagnons,
 *  Tuteur, Sélection, Faveur, Épargne…). Règle appliquée à trois étages — le
 *  constructeur (canAddCard, violations), le lancement de partie, et un
 *  déclencheur Postgres sur `deck_cards` (supabase-migration-deck-sans-objets.sql),
 *  l'enregistrement d'un deck se faisant depuis le navigateur.
 *
 *  Les cartes HORS DECK (`deckable === false`) non plus, pour la même raison et
 *  par les mêmes trois étages (supabase-migration-cards-hors-deck.sql) — sans
 *  exception pour les comptes admin ou testeur. */
export function estAjoutableAuDeck(card: Pick<Card, "card_type"> & { deckable?: boolean | null }): boolean {
  return card.card_type !== "item" && card.deckable !== false;
}

/** Nombre d'exemplaires d'objets dans un deck (quantités comprises). Sert aux
 *  decks enregistrés AVANT la règle : ils restent intacts en base, mais sont
 *  signalés et bloqués jusqu'à ce que le joueur retire ses objets. */
export function objetsDansLeDeck(
  entries: Iterable<{ card: Pick<Card, "card_type">; quantity: number }>,
): number {
  let n = 0;
  // Le TYPE seul : une carte hors deck qui n'est pas un objet est comptée avec
  // les cartes indisponibles (cf. cartesIndisponiblesDansLeDeck), pas ici.
  for (const { card, quantity } of entries) if (card.card_type === "item") n += quantity;
  return n;
}

/** Statut effectif d'une carte : `undefined`/`null` vaut JOUABLE (cf. `Card.status`). */
export function cardStatusOf(card: { status?: CardStatus | null }): CardStatus {
  return card.status ?? "playable";
}

/** Carte retirée ou exclue : injouable pour TOUS, y compris admin/testeur. */
export function estIndisponible(card: { status?: CardStatus | null }): boolean {
  const s = cardStatusOf(card);
  return s === "retired" || s === "excluded";
}

/** Écarte des POOLS DE TIRAGE toute carte non jouable (brouillon, retirée,
 *  exclue). Même point de passage que `excludeSpecialSets` /
 *  `excludeNonDiscoverable` : la CONSTRUCTION des pools. Les cartes LIÉES
 *  explicitement (jetons, Compagnons, Tuteur, Transformation, Invocation
 *  désignée) ne passent PAS par ce filtre : elles suivent leur carte mère. */
export function onlyPlayable<T extends { status?: CardStatus | null }>(cards: T[]): T[] {
  return cards.filter((c) => cardStatusOf(c) === "playable");
}

/** Le statut autorise-t-il cette carte dans un deck ? Retirée/Exclue : jamais ;
 *  Brouillon : comptes admin/testeur seulement. Miroir client du déclencheur
 *  `deck_cards_refuse_indisponibles` (supabase-migration-card-status.sql). */
export function statutPermetLeDeck(
  card: { status?: CardStatus | null },
  isAdminOrTester: boolean,
): boolean {
  const s = cardStatusOf(card);
  if (s === "playable") return true;
  if (s === "draft") return isAdminOrTester;
  return false;
}

/** Nombre d'exemplaires d'un deck que le statut interdit (quantités comprises).
 *  Un deck qui en contient est INVALIDE, mais reste intact en base : il redevient
 *  valide tout seul si la carte redevient jouable. */
export function cartesIndisponiblesDansLeDeck(
  entries: Iterable<{ card: { status?: CardStatus | null; deckable?: boolean | null }; quantity: number }>,
  isAdminOrTester: boolean,
): number {
  let n = 0;
  // Une carte passée HORS DECK après coup compte ici aussi, et pour tous les
  // comptes : même sort qu'une carte retirée — deck invalide, mais intact.
  for (const { card, quantity } of entries) {
    if (card.deckable === false || !statutPermetLeDeck(card, isAdminOrTester)) n += quantity;
  }
  return n;
}
