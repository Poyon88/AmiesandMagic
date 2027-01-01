import { SupabaseClient } from '@supabase/supabase-js';
import { didPlayerStart } from "@/lib/game/first-player";
import { fetchAllRows } from '@/lib/supabase/fetchAllRows';
import { cardRaces } from '@/lib/game/races';
import { ALLIANCE_UNIVERSELLE } from '@/lib/card-engine/constants';

export type Period = '7d' | '30d' | '90d' | 'all';

/** Parties RÉELLES (`match_deck_snapshots`) ou SIMULÉES par les bots
 *  (`sim_deck_snapshots`). Jamais mélangées : une ligne simulée parmi les vraies
 *  fausserait en silence les taux des joueurs. */
/** `real` écarte les parties jouées avec un DECK AU HASARD (decks.is_random) :
 *  tiré sans intention, il fausserait les taux des decks construits.
 *  `real+hasard` les garde. */
export type Source = 'real' | 'sim' | 'real+hasard';

export function sourceOf(searchParams: URLSearchParams): Source {
  if (searchParams.get('source') === 'sim') return 'sim';
  return searchParams.get('hasard') === '1' ? 'real+hasard' : 'real';
}

export function periodStart(period: Period): string | null {
  if (period === 'all') return null;
  const days = period === '7d' ? 7 : period === '30d' ? 30 : 90;
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString();
}

export interface EntityStat {
  key: string;
  label: string;
  wins: number;
  losses: number;
  winrate: number;
  games_count: number;
  copies_total: number;
  image_url?: string | null;
}

export interface DeckSnapshot {
  id: number;
  match_id: string;
  player_id: string;
  deck_id: string | null;
  hero_id: string | null;
  is_winner: boolean;
  cards: Array<{ card_id: number; copies: number }>;
  primary_alliance: string | null;
  created_at: string;
  /** Parties simulées seulement : ce camp a-t-il commencé ? */
  went_first?: boolean;
}

export interface CardRow {
  id: number;
  name: string;
  alliance: string | null;
  race: string | null;
  /** Seconde race (unité bi-race) : la carte compte pour ses DEUX races. */
  race2?: string | null;
  faction: string | null;
  keywords: string[] | null;
  // Chaque entrée de la colonne `spell_keywords` est un SpellKeywordInstance :
  // la clé est `id`. Le type déclarait `keyword`, un champ qui n'existe pas —
  // les lectures ne renvoyaient donc jamais rien (cf. aggregateByAbility).
  spell_keywords: Array<{ id: string }> | null;
  image_url: string | null;
}

export interface HeroRow {
  id: string;
  name: string;
  alliance: string | null;
  race: string | null;
  faction: string | null;
  thumbnail_url?: string | null;
}

/** Toutes les lectures de ce module sont PAGINÉES. Sans `.range()`, PostgREST
 *  s'arrête à 1 000 lignes : le module d'Équilibrage rendait alors des
 *  pourcentages parfaitement crédibles calculés sur une fraction arbitraire des
 *  parties — le pire des modes de panne, puisque rien ne paraît cassé.
 *  `match_deck_snapshots` est la plus exposée : elle grossit à chaque partie
 *  jouée, deux lignes par match. */
export async function fetchSnapshots(
  supabase: SupabaseClient,
  period: Period,
  source: Source = 'real',
): Promise<DeckSnapshot[]> {
  const start = periodStart(period);
  const table = source === 'sim' ? 'sim_deck_snapshots' : 'match_deck_snapshots';
  // Simulé : le DERNIER lot seulement. Deux lots joués par des bots différents
  // (v1 sans compteurs, v2 avec) ne se comparent pas : les additionner
  // mélangerait deux politiques dans un même taux.
  // Lot sur DECKS EXISTANTS (sim_tests) : ses lignes ne recopient pas les
  // cartes (`cards` = []) — on les recompose depuis les decks figés du test.
  let run: string | null = null;
  let cartesDesDecks: Map<number, Array<{ card_id: number; copies: number }>> | null = null;
  if (source === 'sim') {
    const { data, error } = await supabase.from('sim_deck_snapshots').select('run_id').order('id', { ascending: false }).limit(1);
    if (error) throw new Error(error.message);
    run = (data?.[0] as { run_id?: string } | undefined)?.run_id ?? null;
    if (!run) return [];
    const testId = run.startsWith('test-') ? Number(run.slice(5)) : NaN;
    if (Number.isFinite(testId)) {
      const { data: t, error: e2 } = await supabase.from('sim_tests').select('decks').eq('id', testId).maybeSingle();
      if (e2) throw new Error(e2.message);
      const decks = ((t?.decks ?? []) as Array<{ id: number; cards: Array<{ card_id: number; quantity: number }> }>);
      cartesDesDecks = new Map(decks.map((d) => [d.id, d.cards.map((c) => ({ card_id: c.card_id, copies: c.quantity }))]));
    }
  }
  const rows = await fetchAllRows<DeckSnapshot>(
    (from, to) => {
      const colonnes: string = source === 'sim'
        ? 'id, match_id, player_id, deck_id, hero_id, is_winner, cards, primary_alliance, created_at, went_first'
        : '*';
      let q = supabase.from(table).select(colonnes);
      if (start) q = q.gte('created_at', start);
      if (run) q = q.eq('run_id', run);
      return q.order('id').range(from, to).returns<DeckSnapshot[]>();
    },
    { label: 'Lecture des instantanés de parties' },
  );
  if (source === 'real') {
    const auHasard = await fetchAllRows<{ id: number }>(
      (from, to) => supabase.from('decks').select('id').eq('is_random', true).order('id').range(from, to),
      { label: 'Lecture des decks au hasard' },
    );
    if (auHasard.length > 0) {
      const ids = new Set(auHasard.map((d) => String(d.id)));
      // Le MATCH entier sort : garder la seule moitié « deck construit »
      // compterait une victoire ou une défaite sans adversaire.
      const matchs = new Set(rows.filter((r) => r.deck_id != null && ids.has(String(r.deck_id))).map((r) => r.match_id));
      return rows.filter((r) => !matchs.has(r.match_id));
    }
  }
  if (cartesDesDecks) {
    for (const r of rows) {
      if ((!r.cards || r.cards.length === 0) && r.deck_id != null) r.cards = cartesDesDecks.get(Number(r.deck_id)) ?? [];
    }
  }
  return rows;
}

export async function fetchCards(supabase: SupabaseClient): Promise<Map<number, CardRow>> {
  const rows = await fetchAllRows<CardRow>(
    (from, to) =>
      supabase
        .from('cards')
        .select('id, name, alliance, race, race2, faction, keywords, spell_keywords, image_url')
        .order('id')
        .range(from, to),
    { label: 'Lecture du catalogue' },
  );
  const map = new Map<number, CardRow>();
  for (const c of rows) map.set(c.id, c);
  return map;
}

export async function fetchHeroes(supabase: SupabaseClient): Promise<Map<string, HeroRow>> {
  const rows = await fetchAllRows<HeroRow>(
    (from, to) =>
      supabase
        .from('heroes')
        .select('id, name, alliance, race, faction, thumbnail_url')
        .order('id')
        .range(from, to),
    { label: 'Lecture des héros' },
  );
  const map = new Map<string, HeroRow>();
  for (const h of rows) map.set(h.id, h);
  return map;
}

function finalize(map: Map<string, EntityStat>, minGames: number): EntityStat[] {
  const arr = Array.from(map.values()).filter((s) => s.games_count >= minGames);
  for (const s of arr) {
    const total = s.wins + s.losses;
    s.winrate = total > 0 ? s.wins / total : 0;
  }
  return arr.sort((a, b) => b.winrate - a.winrate);
}

/** Bucket cards by alliance / race / faction and compute weighted winrates. */
export function aggregateByCardAttribute(
  snapshots: DeckSnapshot[],
  cards: Map<number, CardRow>,
  attribute: 'alliance' | 'race' | 'faction',
  minGames: number
): EntityStat[] {
  const map = new Map<string, EntityStat>();
  for (const snap of snapshots) {
    const seenInThisDeck = new Set<string>();
    for (const entry of snap.cards) {
      const card = cards.get(entry.card_id);
      if (!card) continue;
      const values = attribute === 'race' ? cardRaces(card) : (card[attribute] ? [card[attribute]!] : []);
      for (const value of values) {
        let stat = map.get(value);
        if (!stat) {
          stat = { key: value, label: value, wins: 0, losses: 0, winrate: 0, games_count: 0, copies_total: 0 };
          map.set(value, stat);
        }
        stat.copies_total += entry.copies;
        if (snap.is_winner) stat.wins += entry.copies;
        else stat.losses += entry.copies;
        seenInThisDeck.add(value);
      }
    }
    for (const value of seenInThisDeck) {
      map.get(value)!.games_count += 1;
    }
  }
  return finalize(map, minGames);
}

/** Per-card winrate. */
export function aggregateByCard(
  snapshots: DeckSnapshot[],
  cards: Map<number, CardRow>,
  minGames: number
): EntityStat[] {
  const map = new Map<string, EntityStat>();
  for (const snap of snapshots) {
    for (const entry of snap.cards) {
      const card = cards.get(entry.card_id);
      if (!card) continue;
      const key = String(card.id);
      let stat = map.get(key);
      if (!stat) {
        stat = {
          key,
          label: card.name,
          wins: 0,
          losses: 0,
          winrate: 0,
          games_count: 0,
          copies_total: 0,
          image_url: card.image_url,
        };
        map.set(key, stat);
      }
      stat.copies_total += entry.copies;
      stat.games_count += 1;
      if (snap.is_winner) stat.wins += entry.copies;
      else stat.losses += entry.copies;
    }
  }
  return finalize(map, minGames);
}

/** Per-hero winrate. */
export function aggregateByHero(
  snapshots: DeckSnapshot[],
  heroes: Map<string, HeroRow>,
  minGames: number
): EntityStat[] {
  const map = new Map<string, EntityStat>();
  for (const snap of snapshots) {
    if (!snap.hero_id) continue;
    const hero = heroes.get(snap.hero_id);
    if (!hero) continue;
    let stat = map.get(snap.hero_id);
    if (!stat) {
      stat = {
        key: snap.hero_id,
        label: hero.name,
        wins: 0,
        losses: 0,
        winrate: 0,
        games_count: 0,
        copies_total: 0,
        image_url: hero.thumbnail_url ?? null,
      };
      map.set(snap.hero_id, stat);
    }
    stat.copies_total += 1;
    stat.games_count += 1;
    if (snap.is_winner) stat.wins += 1;
    else stat.losses += 1;
  }
  return finalize(map, minGames);
}

/** Winrate par capacité. Agrège la colonne `keywords` (créatures) ET
 *  `spell_keywords[].id` (sorts). Une capacité POLYMORPHE partage le même id
 *  des deux côtés (poison, invocation, domination…) : ses deux formes sont donc
 *  comptées sous une seule ligne — c'est bien « la capacité » que l'on mesure. */
export function aggregateByAbility(
  snapshots: DeckSnapshot[],
  cards: Map<number, CardRow>,
  minGames: number
): EntityStat[] {
  const map = new Map<string, EntityStat>();
  for (const snap of snapshots) {
    const seenInDeck = new Set<string>();
    for (const entry of snap.cards) {
      const card = cards.get(entry.card_id);
      if (!card) continue;
      const keywords = new Set<string>();
      for (const k of card.keywords ?? []) if (k) keywords.add(k);
      for (const sk of card.spell_keywords ?? []) if (sk?.id) keywords.add(sk.id);
      for (const k of keywords) {
        let stat = map.get(k);
        if (!stat) {
          stat = { key: k, label: k, wins: 0, losses: 0, winrate: 0, games_count: 0, copies_total: 0 };
          map.set(k, stat);
        }
        stat.copies_total += entry.copies;
        if (snap.is_winner) stat.wins += entry.copies;
        else stat.losses += entry.copies;
        seenInDeck.add(k);
      }
    }
    for (const k of seenInDeck) map.get(k)!.games_count += 1;
  }
  return finalize(map, minGames);
}

export interface MatchupCell {
  alliance_a: string;
  alliance_b: string;
  wins_a: number;
  total: number;
  winrate_a: number;
}

/**
 * Clé principale (alliance/race/faction le plus représenté en copies) d'un snapshot,
 * dérivée de ses cartes. Reproduit la logique SQL de `primary_alliance`
 * (somme des quantités, on garde le plus présent) pour les attributs non stockés.
 */
export function primaryAttributeOf(
  snap: DeckSnapshot,
  cards: Map<number, CardRow>,
  attribute: 'alliance' | 'race' | 'faction'
): string | null {
  const counts = new Map<string, number>();
  for (const e of snap.cards) {
    const value = cards.get(e.card_id)?.[attribute];
    if (!value) continue;
    // Universel n'est pas une alliance : jamais l'alliance principale d'un deck.
    if (attribute === 'alliance' && value === ALLIANCE_UNIVERSELLE) continue;
    counts.set(value, (counts.get(value) ?? 0) + e.copies);
  }
  let best: string | null = null;
  let max = 0;
  for (const [value, n] of counts) {
    if (n > max) { max = n; best = value; }
  }
  return best;
}

/**
 * Heatmap : pour chaque paire (clé A, clé B), winrate de A face à B.
 * `keyOf` extrait la clé de regroupement d'un snapshot (alliance stockée par défaut,
 * ou faction/race dérivés via {@link primaryAttributeOf}).
 */
export function aggregateMatchups(
  snapshots: DeckSnapshot[],
  keyOf: (s: DeckSnapshot) => string | null = (s) => s.primary_alliance
): MatchupCell[] {
  const byMatch = new Map<string, DeckSnapshot[]>();
  for (const s of snapshots) {
    const arr = byMatch.get(s.match_id) ?? [];
    arr.push(s);
    byMatch.set(s.match_id, arr);
  }
  const key = (a: string, b: string) => `${a}__VS__${b}`;
  const map = new Map<string, MatchupCell>();
  for (const [, pair] of byMatch) {
    if (pair.length !== 2) continue;
    const [p, q] = pair;
    const winner = p.is_winner ? p : q;
    const loser = p.is_winner ? q : p;
    const fa = keyOf(winner);
    const fb = keyOf(loser);
    if (!fa || !fb) continue;
    // Cell (fa, fb) : fa a gagné
    const k1 = key(fa, fb);
    let c1 = map.get(k1);
    if (!c1) { c1 = { alliance_a: fa, alliance_b: fb, wins_a: 0, total: 0, winrate_a: 0 }; map.set(k1, c1); }
    c1.wins_a += 1;
    c1.total += 1;
    // Cell symétrique (fb, fa) : fb a perdu (donc 0 win sur 1 game)
    if (fa !== fb) {
      const k2 = key(fb, fa);
      let c2 = map.get(k2);
      if (!c2) { c2 = { alliance_a: fb, alliance_b: fa, wins_a: 0, total: 0, winrate_a: 0 }; map.set(k2, c2); }
      c2.total += 1;
    }
  }
  const arr = Array.from(map.values());
  for (const c of arr) c.winrate_a = c.total > 0 ? c.wins_a / c.total : 0;
  return arr;
}

/** Évolution temporelle d'une entité : bucket par semaine. */
export function evolutionFor(
  snapshots: DeckSnapshot[],
  cards: Map<number, CardRow>,
  heroes: Map<string, HeroRow>,
  entityType: 'card' | 'hero' | 'alliance' | 'race' | 'faction' | 'ability',
  entityKey: string
): Array<{ week: string; wins: number; losses: number; winrate: number; games: number }> {
  const buckets = new Map<string, { wins: number; losses: number; games: number }>();
  for (const snap of snapshots) {
    const week = isoWeek(new Date(snap.created_at));
    let contribution = 0;
    let appears = false;
    if (entityType === 'card') {
      const id = Number(entityKey);
      for (const e of snap.cards) {
        if (e.card_id === id) { contribution += e.copies; appears = true; }
      }
    } else if (entityType === 'hero') {
      if (snap.hero_id === entityKey) { contribution = 1; appears = true; }
    } else if (entityType === 'alliance' || entityType === 'race' || entityType === 'faction') {
      for (const e of snap.cards) {
        const card = cards.get(e.card_id);
        if (card && card[entityType] === entityKey) {
          contribution += e.copies;
          appears = true;
        }
      }
    } else if (entityType === 'ability') {
      for (const e of snap.cards) {
        const card = cards.get(e.card_id);
        if (!card) continue;
        const set = new Set<string>();
        for (const k of card.keywords ?? []) if (k) set.add(k);
        for (const sk of card.spell_keywords ?? []) if (sk?.id) set.add(sk.id);
        if (set.has(entityKey)) { contribution += e.copies; appears = true; }
      }
    }
    if (!appears) continue;
    let bucket = buckets.get(week);
    if (!bucket) { bucket = { wins: 0, losses: 0, games: 0 }; buckets.set(week, bucket); }
    if (snap.is_winner) bucket.wins += contribution;
    else bucket.losses += contribution;
    bucket.games += 1;
  }
  // void heroes (unused param ok)
  void heroes;
  return Array.from(buckets.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([week, b]) => ({
      week,
      wins: b.wins,
      losses: b.losses,
      games: b.games,
      winrate: b.wins + b.losses > 0 ? b.wins / (b.wins + b.losses) : 0,
    }));
}

function isoWeek(d: Date): string {
  // YYYY-Www
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((target.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
  return `${target.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

// ─── Initiative : qui commence gagne-t-il plus souvent ? ─────────────────────
//
// La question que ce bloc sert à trancher : le fait de commencer avantage-t-il
// ou désavantage-t-il ? Elle est devenue mesurable le jour où le premier joueur
// a cessé de recevoir autant de cartes que le second.
//
// Aucune colonne n'a été ajoutée pour cela. Le premier joueur se DÉRIVE de
// l'identifiant de la partie (cf. firstPlayerIndexForMatch), donc la statistique
// se calcule rétroactivement sur toutes les parties déjà enregistrées.

export interface MatchSides {
  id: string;
  player1_id: string;
  player2_id: string;
}

export interface TurnOrderStat {
  /** "first" = a commencé, "second" = a joué en second. */
  key: 'first' | 'second';
  label: string;
  wins: number;
  losses: number;
  winrate: number;
  games_count: number;
}

export interface TurnOrderReport {
  stats: TurnOrderStat[];
  /** Parties exploitables : celles dont les deux camps ont été identifiés. */
  total_matches: number;
  /** Instantanés écartés faute de partie correspondante ou de camp reconnu.
   *  Exposé et non tu : une statistique d'équilibrage qui masque ce qu'elle
   *  ignore est pire qu'une absence de statistique. */
  skipped_snapshots: number;
}

/** Winrate selon l'ordre de jeu.
 *
 *  Fonction PURE : elle prend les instantanés et les camps, et ne va rien
 *  chercher. C'est ce qui la rend testable sans base.
 */
export function aggregateByTurnOrder(
  snapshots: DeckSnapshot[],
  matches: MatchSides[],
): TurnOrderReport {
  const sides = new Map(matches.map((m) => [m.id, m]));
  // Parties simulées : l'ordre de jeu est consigné (`went_first`), il n'y a pas
  // de ligne `matches` d'où le dériver.
  const commence = (snap: DeckSnapshot): boolean | null => {
    if (typeof snap.went_first === 'boolean') return snap.went_first;
    const m = sides.get(snap.match_id);
    return m ? didPlayerStart(snap.match_id, snap.player_id, m.player1_id, m.player2_id) : null;
  };
  const tally = {
    first: { wins: 0, losses: 0 },
    second: { wins: 0, losses: 0 },
  };
  const seenMatches = new Set<string>();
  let skipped = 0;

  for (const snap of snapshots) {
    const started = commence(snap);
    if (started === null) { skipped += 1; continue; }

    const bucket = started ? tally.first : tally.second;
    if (snap.is_winner) bucket.wins += 1;
    else bucket.losses += 1;
    seenMatches.add(snap.match_id);
  }

  const build = (key: 'first' | 'second', label: string): TurnOrderStat => {
    const b = tally[key];
    const games = b.wins + b.losses;
    return { key, label, wins: b.wins, losses: b.losses, games_count: games,
             winrate: games > 0 ? b.wins / games : 0 };
  };

  return {
    stats: [build('first', 'Commence'), build('second', 'Joue en second')],
    total_matches: seenMatches.size,
    skipped_snapshots: skipped,
  };
}
