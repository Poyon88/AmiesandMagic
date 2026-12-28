"use client";

import { getClansForFaction } from "@/lib/card-engine/clans";
import { useState, useMemo } from "react";
import { useTranslations } from "next-intl";
import { CardStatusBadge } from "@/components/cards/CardStatusBadge";
import { cardStatusOf, estIndisponible } from "@/lib/game/deck-rules";
import { OBJET_RGB, OBJET_TEINTE } from "@/lib/game/objet-theme";
import { useRouter } from "next/navigation";
import type { Card, Keyword, CardSet, GameFormat } from "@/lib/game/types";
import { getFormatFilter } from "@/lib/game/format-legality";
import { isCardOwned, type Entitlements, type OwnershipContext } from "@/lib/game/collection";
import { getEffectiveAlignment } from "@/lib/card-engine/constants";
import { useVocab } from "@/i18n/useVocab";
import { useTriAlpha } from "@/i18n/useTriAlpha";
import { VirtuosoGrid } from "react-virtuoso";
import GameCard from "./GameCard";
import ExpertCardFrame from "./ExpertCardFrame";
import AmAtmosphere from "@/components/ui/AmAtmosphere";
import { AmButton } from "@/components/ui/AmButton";

// Sentinelle du filtre Faction : "" = toutes les factions, celle-ci = les cartes qui
// n'ont pas de faction. Même clé que TokenCascadePicker.
const NO_FACTION_KEY = "__no_faction__";

// Alignements filtrables. L'alignement n'est PAS une colonne : il est dérivé de
// l'alliance par getEffectiveAlignment (sauf Mercenaires, qui portent l'override
// `card_alignment`). « spéciale » est donc exclu — la fonction ne le renvoie
// jamais.
const ALIGNMENTS = ["bon", "neutre", "maléfique"] as const;

interface OwnedPrint {
  id: number;
  card_id: number;
  print_number: number;
  max_prints: number;
}

interface CollectionViewProps {
  cards: Card[];
  sets: CardSet[];
  formats: GameFormat[];
  collectedCardIds: number[];
  isTester: boolean;
  /** Droits issus de `profiles` : socle d'alliance et option payante. */
  entitlements: Entitlements;
  ownedPrints?: OwnedPrint[];
}

import { ALL_KEYWORDS, KEYWORD_LABELS } from "@/lib/game/keyword-labels";
import { ALL_SPELL_KEYWORDS } from "@/lib/game/spell-keywords";
import type { SpellKeywordInstance } from "@/lib/game/types";
import { cardHasAbility } from "@/lib/game/ability-filter";
import { cardRaces, hasRace } from "@/lib/game/races";
const KEYWORDS = [...ALL_KEYWORDS].sort((a, b) => KEYWORD_LABELS[a].localeCompare(KEYWORD_LABELS[b], "fr"));
// Mots-clés de SORT seuls (non partagés avec une forme créature) : les
// polymorphes (même id des deux côtés, ex. rassemblement) sont déjà couverts
// par la liste créature, le filtre teste `keywords` ET `spell_keywords`.
const CREATURE_KEYWORD_SET = new Set<string>(ALL_KEYWORDS);
const SPELL_ONLY_KEYWORDS = ALL_SPELL_KEYWORDS.filter((id) => !CREATURE_KEYWORD_SET.has(id));

const RARITIES = ["Commune", "Peu Commune", "Rare", "Épique", "Légendaire"];
const RARITY_COLORS: Record<string, string> = {
  "Commune": "#aaaaaa",
  "Peu Commune": "#4caf50",
  "Rare": "#4fc3f7",
  "Épique": "#ce93d8",
  "Légendaire": "#ffd54f",
};

// Shared classes for the gilded select inputs in the filter bar.
const SELECT_CLS =
  "am-gild-border rounded-lg bg-am-bg-2 px-3 py-1.5 text-[16px] sm:text-sm text-am-ink-soft transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-am-gold focus-visible:ring-offset-2 focus-visible:ring-offset-am-bg-0";
const FILTER_LABEL_CLS =
  "mr-1 font-[family-name:var(--font-crimson),serif] text-sm italic text-am-ink-faint";

export default function CollectionView({ cards, sets, formats, collectedCardIds, isTester, entitlements, ownedPrints = [] }: CollectionViewProps) {
  const ownedSet = useMemo(() => new Set(collectedCardIds), [collectedCardIds]);
  // Les cartes non possédées restent AFFICHÉES, grisées : sans elles un joueur
  // ne verrait jamais le reste du catalogue — ni ce que l'offre de déblocage
  // apporte. Le deck builder, lui, continue de les refuser : voir n'est pas
  // jouer.
  const [showLocked, setShowLocked] = useState(true);
  const ownership = useMemo<OwnershipContext>(
    () => ({ ownsEverything: isTester, collectedCardIds: ownedSet, ...entitlements }),
    [isTester, ownedSet, entitlements],
  );
  const vocab = useVocab();
  const trier = useTriAlpha();
  const t = useTranslations("deck");
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [manaCostFilter, setManaCostFilter] = useState<number | null>(null);
  const [typeFilter, setTypeFilter] = useState<"creature" | "spell" | "item" | null>(null);
  const [keywordFilter, setKeywordFilter] = useState<string | null>(null);
  const [allianceFilter, setAllianceFilter] = useState<string | null>(null);
  const [rarityFilter, setRarityFilter] = useState<string | null>(null);
  const [expertOnly, setExpertOnly] = useState(false);
  const [raceFilter, setRaceFilter] = useState<string | null>(null);
  const [factionFilter, setFactionFilterBrut] = useState<string | null>(null);
  // Clan : troisième niveau, proposé une fois la faction choisie. Changer de
  // faction le remet à zéro (ses clans ne sont plus dans le sélecteur).
  const [clanFilter, setClanFilter] = useState<string | null>(null);
  const setFactionFilter = (next: string | null) => { setFactionFilterBrut(next); setClanFilter(null); };
  const [alignmentFilter, setAlignmentFilter] = useState<string | null>(null);
  const [filterSet, setFilterSet] = useState("");
  const [filterYear, setFilterYear] = useState("");
  const [formatFilter, setFormatFilter] = useState<string>("");

  // Extract unique alliances, races, factions from cards
  const alliances = useMemo(() => {
    const set = new Set<string>();
    cards.forEach(c => { if (c.alliance) set.add(c.alliance); });
    return trier(Array.from(set), vocab.allianceNameWithRaces);
  }, [cards, trier, vocab]);

  const races = useMemo(() => {
    const set = new Set<string>();
    cards.forEach(c => { for (const r of cardRaces(c)) set.add(r); });
    return trier(Array.from(set), vocab.raceName);
  }, [cards, trier, vocab]);

  // Factions restreints à l'alliance sélectionnée : seuls les factions réellement
  // portés par des cartes de cette alliance sont proposés. Sans alliance, on
  // offre toutes les factions présents. Même principe que HeroesPage.
  const factions = useMemo(() => {
    const set = new Set<string>();
    cards.forEach(c => {
      if (!c.faction) return;
      if (allianceFilter !== null && c.alliance !== allianceFilter) return;
      set.add(c.faction);
    });
    return trier(Array.from(set), vocab.factionNameWithRaces);
  }, [cards, allianceFilter, trier, vocab]);

  // Changer d'alliance remet la faction à zéro : la faction précédent appartient
  // rarement à la nouvelle alliance, et la grille se viderait sans que le
  // sélecteur (qui ne propose plus cette faction) n'explique pourquoi. Piloté par
  // l'événement et non par un effet — la règle `set-state-in-effect` du lint
  // interdit le second, et un effet provoquerait un rendu en cascade.
  const selectAlliance = (next: string | null) => {
    setAllianceFilter(next);
    setFactionFilter(null);
  };

  const years = useMemo(() => {
    return [...new Set(cards.filter(c => c.card_year).map(c => String(c.card_year)))].sort();
  }, [cards]);

  const selectedFormat = useMemo(() => {
    if (!formatFilter) return null;
    return formats.find(f => String(f.id) === formatFilter) ?? null;
  }, [formatFilter, formats]);

  const formatPredicate = useMemo(() => {
    if (!selectedFormat) return null;
    return getFormatFilter(selectedFormat);
  }, [selectedFormat]);

  // Build a map of prints per card_id for normal players
  const printsByCard = useMemo(() => {
    const map = new Map<number, OwnedPrint[]>();
    for (const p of ownedPrints) {
      const list = map.get(p.card_id) ?? [];
      list.push(p);
      map.set(p.card_id, list);
    }
    return map;
  }, [ownedPrints]);

  const isNormalPlayer = !isTester && ownedPrints.length > 0;

  const filteredCards = useMemo(() => {
    return cards.filter((card) => {
      if (formatPredicate && !formatPredicate(card)) return false;
      if (search && !card.name.toLowerCase().includes(search.toLowerCase()))
        return false;
      if (manaCostFilter !== null && card.mana_cost !== manaCostFilter)
        return false;
      if (typeFilter !== null && card.card_type !== typeFilter) return false;
      if (keywordFilter !== null) {
        // Keywords live in two places: `keywords` text[] and `spell_keywords`
        // jsonb[] (id-tagged). Renfort Royal on a spell sits in the latter,
        // so the filter must consider both.
        // …et les effets COMPOSÉS qui en affichent l'icône (cf. ability-filter.ts).
        if (!cardHasAbility(card as never, keywordFilter)) return false;
      }
      if (allianceFilter !== null && card.alliance !== allianceFilter)
        return false;
      if (rarityFilter !== null && card.rarity !== rarityFilter)
        return false;
      if (expertOnly && (card.rarity ?? "Commune") === "Commune")
        return false;
      if (raceFilter !== null && !hasRace(card, raceFilter))
        return false;
      if (factionFilter === NO_FACTION_KEY) {
        if (card.faction) return false;
      } else if (factionFilter !== null && card.faction !== factionFilter)
        return false;
      if (clanFilter !== null && card.clan !== clanFilter)
        return false;
      if (alignmentFilter !== null && getEffectiveAlignment(card) !== alignmentFilter)
        return false;
      if (filterSet && card.set_id !== parseInt(filterSet))
        return false;
      if (filterYear && String(card.card_year) !== filterYear)
        return false;
      return true;
    });
  }, [cards, formatPredicate, search, manaCostFilter, typeFilter, keywordFilter, allianceFilter, rarityFilter, expertOnly, raceFilter, factionFilter, clanFilter, alignmentFilter, filterSet, filterYear]);

  // For normal players: expand cards to show each print separately
  type DisplayItem = {
    card: Card;
    printNumber: number | undefined;
    maxPrints: number | undefined;
    key: string;
    /** false ⇒ affichée grisée, non utilisable en deck. */
    owned: boolean;
  };

  const displayItems = useMemo<DisplayItem[]>(() => {
    const items: DisplayItem[] = [];
    for (const card of filteredCards) {
      if (!isCardOwned(card, ownership)) {
        // Une carte verrouillée n'a par définition aucun exemplaire : jamais
        // d'expansion par tirage, une seule vignette.
        if (showLocked) {
          items.push({ card, printNumber: undefined, maxPrints: undefined, key: `locked-${card.id}`, owned: false });
        }
        continue;
      }
      if (!isNormalPlayer) {
        items.push({ card, printNumber: undefined, maxPrints: undefined, key: `card-${card.id}`, owned: true });
        continue;
      }
      const prints = printsByCard.get(card.id);
      if (prints && prints.length > 0) {
        for (const p of prints) {
          items.push({ card, printNumber: p.print_number, maxPrints: p.max_prints, key: `print-${p.id}`, owned: true });
        }
      } else {
        items.push({ card, printNumber: undefined, maxPrints: undefined, key: `card-${card.id}`, owned: true });
      }
    }
    return items;
  }, [filteredCards, isNormalPlayer, printsByCard, ownership, showLocked]);

  // Compteur d'en-tête : ce que le joueur POSSÈDE. Les verrouillées sont
  // comptées à part dans la bannière — les mélanger gonflerait artificiellement
  // sa collection.
  const ownedCount = useMemo(() => displayItems.filter((i) => i.owned).length, [displayItems]);

  const lockedCount = useMemo(
    () => filteredCards.reduce((n, c) => (isCardOwned(c, ownership) ? n : n + 1), 0),
    [filteredCards, ownership],
  );

  function resetFilters() {
    setSearch("");
    setManaCostFilter(null);
    setTypeFilter(null);
    setKeywordFilter(null);
    setAllianceFilter(null);
    setRarityFilter(null);
    setExpertOnly(false);
    setRaceFilter(null);
    setFactionFilter(null);
    setAlignmentFilter(null);
    setFilterSet("");
    setFilterYear("");
    setFormatFilter("");
  }

  const hasActiveFilters =
    search || manaCostFilter !== null || typeFilter !== null || keywordFilter !== null || allianceFilter !== null || rarityFilter !== null || expertOnly || raceFilter !== null || factionFilter !== null || alignmentFilter !== null || filterSet !== "" || filterYear !== "" || formatFilter !== "";

  return (
    <div className="relative min-h-screen bg-am-bg-0 px-5 py-8 sm:px-8 sm:py-10">
      <AmAtmosphere />

      <div className="mx-auto">
        {/* Header */}
        <div className="am-animate-rise flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="font-[family-name:var(--font-cinzel),serif] text-xs font-bold uppercase tracking-[0.32em] text-am-arcane-bright">
              {t("admire_your_armies")}
            </p>
            <h1 className="am-foil-text mt-2 font-[family-name:var(--font-cinzel),serif] text-4xl font-bold sm:text-5xl">
              {t("card_collection")}
            </h1>
            <p className="mt-2 font-[family-name:var(--font-crimson),serif] text-sm italic text-am-ink-soft">
              {t("cards_count", { count: ownedCount })}{isNormalPlayer ? "" : t("cards_of_total", { total: cards.length })}
            </p>
          </div>
          <AmButton
            variant="ghost"
            size="sm"
            onClick={() => router.push("/")}
          >
            {t("back_to_menu")}
          </AmButton>
        </div>

        <div className="am-rule-diamond am-animate-fade my-8" style={{ animationDelay: "0.1s" }} />

        {/* Filters */}
        <div className="am-glass am-animate-rise mb-8 p-5" style={{ animationDelay: "0.12s" }}>
          <div className="flex flex-wrap items-center gap-4">
            {/* Search */}
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("search_by_name")}
              className="am-gild-border w-64 rounded-lg bg-am-bg-2 px-4 py-2 text-[16px] text-am-ink placeholder:text-am-ink-faint transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-am-gold focus-visible:ring-offset-2 focus-visible:ring-offset-am-bg-0"
            />

            {/* Mana cost filter */}
            <div className="flex flex-wrap items-center gap-1">
              <span className={FILTER_LABEL_CLS}>{t("mana_label")}</span>
              {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((cost) => (
                <button
                  key={cost}
                  onClick={() =>
                    setManaCostFilter(manaCostFilter === cost ? null : cost)
                  }
                  className={`h-7 w-7 rounded-full text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-am-arcane focus-visible:ring-offset-2 focus-visible:ring-offset-am-bg-0 ${
                    manaCostFilter === cost
                      ? "border border-am-arcane bg-am-arcane/20 text-am-arcane-bright"
                      : "am-gild-border bg-am-bg-2 text-am-ink-soft hover:text-am-ink"
                  }`}
                >
                  {cost}
                </button>
              ))}
            </div>

            {/* Type filter */}
            <div className="flex flex-wrap gap-1">
              <button
                onClick={() =>
                  setTypeFilter(typeFilter === "creature" ? null : "creature")
                }
                className={`rounded-lg px-3 py-1.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-am-gold focus-visible:ring-offset-2 focus-visible:ring-offset-am-bg-0 ${
                  typeFilter === "creature"
                    ? "border border-am-gold/60 bg-am-gold/15 text-am-gold-bright"
                    : "am-gild-border bg-am-bg-2 text-am-ink-soft hover:text-am-ink"
                }`}
              >
                {t("creatures")}
              </button>
              <button
                onClick={() =>
                  setTypeFilter(typeFilter === "spell" ? null : "spell")
                }
                className={`rounded-lg px-3 py-1.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-am-arcane focus-visible:ring-offset-2 focus-visible:ring-offset-am-bg-0 ${
                  typeFilter === "spell"
                    ? "border border-am-arcane bg-am-arcane/20 text-am-arcane-bright"
                    : "am-gild-border bg-am-bg-2 text-am-ink-soft hover:text-am-ink"
                }`}
              >
                {t("spells")}
              </button>
              {/* Objets : absents des decks, mais collectionnables — c'est ici
                  qu'on les retrouve. Teinte bronze des objets (objet-theme). */}
              <button
                onClick={() =>
                  setTypeFilter(typeFilter === "item" ? null : "item")
                }
                style={typeFilter === "item"
                  ? { borderColor: `rgba(${OBJET_RGB}, 0.7)`, background: `rgba(${OBJET_RGB}, 0.18)`, color: OBJET_TEINTE }
                  : undefined}
                className={`rounded-lg px-3 py-1.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-am-gold focus-visible:ring-offset-2 focus-visible:ring-offset-am-bg-0 ${
                  typeFilter === "item"
                    ? "border"
                    : "am-gild-border bg-am-bg-2 text-am-ink-soft hover:text-am-ink"
                }`}
              >
                {t("items")}
              </button>
            </div>

            {/* Reset */}
            {hasActiveFilters && (
              <button
                onClick={resetFilters}
                className="rounded-lg px-3 py-1.5 font-[family-name:var(--font-crimson),serif] text-sm italic text-am-ember transition-colors hover:text-am-ember/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-am-ember focus-visible:ring-offset-2 focus-visible:ring-offset-am-bg-0"
              >
                {t("reset_filters")}
              </button>
            )}
          </div>

          {/* Second row: Alliance, Rarity, Keyword */}
          <div className="mt-4 flex flex-wrap items-center gap-4 border-t border-am-gold/15 pt-4">
            {/* Alliance filter */}
            <div className="flex flex-wrap items-center gap-1">
              <span className={FILTER_LABEL_CLS}>{t("alliance_label")}</span>
              <select
                value={allianceFilter ?? ""}
                onChange={(e) => selectAlliance(e.target.value || null)}
                className={SELECT_CLS}
              >
                <option value="">{t("all_fem")}</option>
                {alliances.map((f) => (
                  <option key={f} value={f}>{vocab.allianceNameWithRaces(f)}</option>
                ))}
              </select>
            </div>

            {/* Rarity filter */}
            <div className="flex flex-wrap items-center gap-1">
              <span className={FILTER_LABEL_CLS}>{t("rarity_label")}</span>
              <div className="flex flex-wrap gap-1">
                {RARITIES.map((r) => (
                  <button
                    key={r}
                    onClick={() => setRarityFilter(rarityFilter === r ? null : r)}
                    style={{
                      borderColor: rarityFilter === r ? RARITY_COLORS[r] : undefined,
                      color: rarityFilter === r ? RARITY_COLORS[r] : undefined,
                      backgroundColor: rarityFilter === r ? `${RARITY_COLORS[r]}15` : undefined,
                    }}
                    className={`rounded-lg px-2 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-am-gold focus-visible:ring-offset-2 focus-visible:ring-offset-am-bg-0 ${
                      rarityFilter === r
                        ? "border"
                        : "am-gild-border bg-am-bg-2 text-am-ink-soft hover:text-am-ink"
                    }`}
                  >
                    {vocab.rarityLabel(r)}
                  </button>
                ))}
              </div>
            </div>

            {/* Expert mode filter — shows only non-Commune cards */}
            <button
              onClick={() => setExpertOnly((v) => !v)}
              title={t("expert_only_title")}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-am-gold focus-visible:ring-offset-2 focus-visible:ring-offset-am-bg-0 ${
                expertOnly
                  ? "border border-am-gold/60 bg-am-gold/15 text-am-gold-bright"
                  : "am-gild-border bg-am-bg-2 text-am-ink-soft hover:text-am-ink"
              }`}
            >
              {t("expert_only")}
            </button>

            {/* Keyword filter */}
            <div className="flex flex-wrap items-center gap-1">
              <span className={FILTER_LABEL_CLS}>{t("capability_label")}</span>
              <select
                value={keywordFilter ?? ""}
                onChange={(e) => setKeywordFilter(e.target.value || null)}
                className={SELECT_CLS}
              >
                <option value="">{t("all_fem")}</option>
                {trier([
                  ...KEYWORDS.map((kw) => ({ id: kw as string, label: vocab.keywordLabel(kw) })),
                  ...SPELL_ONLY_KEYWORDS.map((id) => ({ id: id as string, label: vocab.spellKeywordLabel({ id } as SpellKeywordInstance) })),
                ], (o) => o.label)
                  .map((o) => (
                    <option key={o.id} value={o.id}>{o.label}</option>
                  ))}
              </select>
            </div>

            {/* Race filter */}
            <div className="flex flex-wrap items-center gap-1">
              <span className={FILTER_LABEL_CLS}>{t("race_label")}</span>
              <select
                value={raceFilter ?? ""}
                onChange={(e) => setRaceFilter(e.target.value || null)}
                className={SELECT_CLS}
              >
                <option value="">{t("all_fem")}</option>
                {races.map((r) => (
                  <option key={r} value={r}>{vocab.raceName(r)}</option>
                ))}
              </select>
            </div>

            {/* Faction filter */}
            <div className="flex flex-wrap items-center gap-1">
              <span className={FILTER_LABEL_CLS}>{t("faction_label")}</span>
              <select
                value={factionFilter ?? ""}
                onChange={(e) => setFactionFilter(e.target.value || null)}
                className={SELECT_CLS}
              >
                <option value="">{t("all_masc")}</option>
                <option value={NO_FACTION_KEY}>{t("no_faction")}</option>
                {factions.map((c) => (
                  <option key={c} value={c}>{vocab.factionNameWithRaces(c)}</option>
                ))}
              </select>
            </div>

            {/* Clan filter — seulement quand une faction est choisie. */}
            {getClansForFaction(factionFilter).length > 0 && (
              <div className="flex flex-wrap items-center gap-1">
                <span className={FILTER_LABEL_CLS}>{t("clan_label")}</span>
                <select
                  value={clanFilter ?? ""}
                  onChange={(e) => setClanFilter(e.target.value || null)}
                  className={SELECT_CLS}
                >
                  <option value="">{t("all_masc")}</option>
                  {getClansForFaction(factionFilter).map((c) => (
                    <option key={c} value={c} title={vocab.clanPresentation(c)}>{vocab.clanName(c)}</option>
                  ))}
                </select>
              </div>
            )}

            {/* Alignment filter — dérivé de l'alliance, pas d'une colonne. */}
            <div className="flex flex-wrap items-center gap-1">
              <span className={FILTER_LABEL_CLS}>{t("alignment_label")}</span>
              <select
                value={alignmentFilter ?? ""}
                onChange={(e) => setAlignmentFilter(e.target.value || null)}
                className={SELECT_CLS}
              >
                <option value="">{t("all_masc")}</option>
                {ALIGNMENTS.map((a) => (
                  <option key={a} value={a}>{vocab.alignmentLabel(a)}</option>
                ))}
              </select>
            </div>

            {/* Format filter — sans objet tant qu'un seul format est proposé */}
            {formats.length > 1 && (
            <div className="flex flex-wrap items-center gap-1">
              <span className={FILTER_LABEL_CLS}>{t("format_label")}</span>
              <select
                value={formatFilter}
                onChange={(e) => setFormatFilter(e.target.value)}
                className={SELECT_CLS}
              >
                <option value="">{t("all_masc")}</option>
                {formats.map((f) => (
                  <option key={f.id} value={String(f.id)}>{vocab.formatName(f.code, f.name)}</option>
                ))}
              </select>
            </div>
            )}

            {/* Set filter */}
            <div className="flex flex-wrap items-center gap-1">
              <span className={FILTER_LABEL_CLS}>{t("set_label")}</span>
              <select
                value={filterSet}
                onChange={(e) => setFilterSet(e.target.value)}
                className={SELECT_CLS}
              >
                <option value="">{t("all_masc")}</option>
                {sets.map((s) => (
                  <option key={s.id} value={String(s.id)}>{s.icon} {vocab.setName(s.code, s.name)}</option>
                ))}
              </select>
            </div>

            {/* Year filter */}
            <div className="flex flex-wrap items-center gap-1">
              <span className={FILTER_LABEL_CLS}>{t("year_label")}</span>
              <select
                value={filterYear}
                onChange={(e) => setFilterYear(e.target.value)}
                className={SELECT_CLS}
              >
                <option value="">{t("all_fem")}</option>
                {years.map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Card Grid */}
        {lockedCount > 0 && (
          <div
            className="am-glass am-animate-rise mb-6 flex flex-wrap items-center justify-between gap-3 px-5 py-3"
            style={{ animationDelay: "0.14s" }}
          >
            <div className="min-w-0">
              <p className="font-[family-name:var(--font-cinzel),serif] text-sm font-bold text-am-ink">
                🔒 {t("locked_summary", { count: lockedCount })}
              </p>
              <p className="mt-0.5 font-[family-name:var(--font-crimson),serif] text-xs text-am-ink-faint">
                {t("locked_hint")}
              </p>
            </div>
            <label className="flex shrink-0 cursor-pointer items-center gap-2 text-xs text-am-ink-soft">
              <input
                type="checkbox"
                checked={showLocked}
                onChange={(e) => setShowLocked(e.target.checked)}
                className="h-4 w-4 cursor-pointer accent-[color:var(--am-gold)]"
              />
              {t("show_locked")}
            </label>
          </div>
        )}

        {displayItems.length === 0 ? (
          <div className="am-glass am-animate-rise px-6 py-20 text-center font-[family-name:var(--font-crimson),serif] text-xl italic text-am-ink-soft">
            {t("no_cards_match")}
          </div>
        ) : (
          // Grille VIRTUALISÉE sur le défilement de la fenêtre : seules les
          // rangées visibles existent dans le DOM. Un compte qui voit tout le
          // catalogue rendait ~3 000 GameCard d'un coup (167 000 nœuds), de
          // quoi geler un téléphone. Sur écran étroit, la grille passe à deux
          // colonnes de cartes réduites (cf. .am-collection-grid).
          <>
          <style>{`
            .am-collection-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); justify-items: center; gap: 20px; }
            .am-collection-item { position: relative; z-index: 0; }
            .am-collection-item:hover { z-index: 30; }
            @media (max-width: 600px) {
              .am-collection-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 6px; }
              .am-collection-item > * { zoom: 0.6; }
            }
          `}</style>
          <VirtuosoGrid
            useWindowScroll
            data={displayItems}
            // Rangées tenues prêtes hors écran : sans cette marge, un défilement
            // rapide au doigt montrait des cases vides.
            increaseViewportBy={{ top: 600, bottom: 1200 }}
            computeItemKey={(_, item) => item.key}
            listClassName="am-collection-grid"
            itemClassName="am-collection-item"
            itemContent={(_, item) => {
              const rarity = item.card.rarity ?? "Commune";
              const isExpert = rarity !== "Commune";
              // Le survol remonte la cellule (.am-collection-item:hover) pour
              // que le zoom 1.5× passe devant les cartes voisines.
              const animProps = {};
              const inner = isExpert ? (
                <ExpertCardFrame rarity={rarity}>
                  <GameCard
                    card={item.card}
                    size="md"
                    printNumber={item.printNumber}
                    maxPrints={item.maxPrints}
                    disableHoverZoom
                  />
                </ExpertCardFrame>
              ) : (
                <GameCard
                  card={item.card}
                  size="md"
                  printNumber={item.printNumber}
                  maxPrints={item.maxPrints}
                />
              );

              if (!item.owned) {
                // Désaturée et assombrie plutôt que masquée. `pointer-events-none`
                // coupe le zoom au survol : la carte se regarde, elle ne se
                // manipule pas.
                return (
                  <div {...animProps} aria-disabled>
                    <div className="relative">
                      <div className="pointer-events-none opacity-40 grayscale">{inner}</div>
                      <span
                        className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-widest"
                        style={{
                          background: "rgba(8,7,15,0.82)",
                          border: "1px solid var(--am-line-strong)",
                          color: "var(--am-ink-soft)",
                        }}
                      >
                        🔒 {t("locked_badge")}
                      </span>
                    </div>
                  </div>
                );
              }

              // Carte Retirée/Exclue : toujours visible (le joueur comprend
              // pourquoi son deck est invalide), grisée, avec sa pastille et son
              // motif en infobulle. Le brouillon n'apparaît qu'aux admin/testeur.
              if (cardStatusOf(item.card) !== "playable") {
                return (
                  <div {...animProps}>
                    <div className="relative">
                      <div className={estIndisponible(item.card) ? "opacity-50 grayscale" : undefined}>{inner}</div>
                      <CardStatusBadge
                        card={item.card}
                        overlay
                        style={{ position: "absolute", top: "16%", left: 8, zIndex: 5, fontSize: 10 }}
                      />
                    </div>
                  </div>
                );
              }

              return <div {...animProps}>{inner}</div>;
            }}
          />
          </>
        )}
      </div>
    </div>
  );
}
