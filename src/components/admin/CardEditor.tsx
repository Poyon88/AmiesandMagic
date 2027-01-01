"use client";

import ClanOptions from "@/components/cards/ClanOptions";
import { getClansForFaction, getClanPresentation, isClanOfFaction } from "@/lib/card-engine/clans";
import DureeEmblemeInput from "@/components/card-forge/DureeEmblemeInput";
import StyleGuidePicker from "@/components/card-forge/StyleGuidePicker";
import { grantModesFor, LIBELLE_MODE_DON } from "@/lib/card-forge/keyword-instances";
import { useState, useEffect, useCallback, useMemo } from "react";
import { REPLI_TEINTE, REPLI_GLYPHE } from "@/lib/game/repli-theme";
import { EVEIL_TEINTE, EVEIL_GLYPHE } from "@/lib/game/eveil-theme";
import { clampRetard } from "@/lib/game/retard";
import ExileGlyph from "@/components/cards/ExileGlyph";
import Image from "next/image";
import GameCard from "@/components/cards/GameCard";
import CardThumb from "@/components/cards/CardThumb";
import { VirtuosoGrid } from "react-virtuoso";
import { ALL_KEYWORDS, KEYWORD_LABELS, KEYWORD_SYMBOLS } from "@/lib/game/keyword-labels";
import { getAllRaces, KEYWORDS as KEYWORD_DEFS, ALLIANCES, ALLIANCE_UNIVERSELLE, ALIGNMENTS, alignementAEnregistrer, getAllianceDisplayName, getAllFactionNames, getEffectiveAlignment, CURATED_KEYWORD_MODES, getAssignableRaces, getRarityLabel } from "@/lib/card-engine/constants";
import { cardRaces, formatRaces, hasRace } from "@/lib/game/races";
import { SPELL_KEYWORDS, ALL_SPELL_KEYWORDS, SPELL_KEYWORD_LABELS } from "@/lib/game/spell-keywords";
import KeywordIcon from "@/components/shared/KeywordIcon";
import { SEUIL_DECK_THRESHOLD } from "@/lib/game/constants";
import type { Card, Capability, Keyword, KeywordInstance, KeywordMode, SpellKeywordInstance, SpellComposableEffects, CardSet, TokenTemplate } from "@/lib/game/types";
import ComposedEffectsEditor, { BONUS_BENEFICIAIRE_FORGE, RecipientButtons, ScopeButtons } from "@/components/card-forge/ComposedEffectsEditor";
import PositionButtons from "@/components/card-forge/PositionButtons";
import { positionValide, type Position } from "@/lib/game/position";
import { useTranslations } from "next-intl";
import CostListEditor from "@/components/card-forge/CostListEditor";
import LinkedCardsPicker from "@/components/card-forge/LinkedCardsPicker";
import TokenCascadePicker from "@/components/admin/TokenCascadePicker";
import { CAPACITES_A_UN_MUET, COUT_OPTIONNEL, RANDOM_X_ABILITY_IDS } from "@/lib/game/abilities";
import PlancherAleatoireInput from "@/components/card-forge/PlancherAleatoireInput";
import BoutonCoutLibre from "@/components/card-forge/BoutonCoutLibre";
import { invalidateLinkedCardsCatalog } from "@/components/card-forge/LinkedCardsPicker";
import { movePowerUnified, unifiedPowerList } from "@/lib/card-forge/power-order";
import { positionAfterExisting } from "@/lib/game/composed-position";
import { describeComposedCap } from "@/lib/game/composed-display";
import { OBJET_GLYPHE, OBJET_TEINTE } from "@/lib/game/objet-theme";
import { AURA_SOI_OU_TOUTES, creatureScopes, porteeValide } from "@/lib/game/target-scope";
import type { TargetScope } from "@/lib/game/types";
import { cardHasAbility } from "@/lib/game/ability-filter";
import { correspondRecherche } from "@/lib/card-forge/recherche-capacites";
import MachinePartEditor, { type MachinePartValue } from "@/components/card-forge/MachinePartEditor";
import { CARD_STATUSES, type CardStatus } from "@/lib/game/types";
import { cardStatusOf } from "@/lib/game/deck-rules";
import { designatedCardIds } from "@/lib/game/tuteur";
import { CardStatusBadge, CARD_STATUS_COLORS } from "@/components/cards/CardStatusBadge";
import { scoreCarte, facteurBudget, type CarteNotee } from "@/lib/card-engine/card-points";
import { getBareme } from "@/lib/card-engine/bareme";
import BudgetDetail, { BudgetGauge, couleurBudget } from "@/components/card-forge/BudgetDetail";
import { auditCoherence, capacitesTypiques, resumeAudit, type AuditCoherence } from "@/lib/card-engine/race-audit";

const COULEUR_AUDIT = { rouge: "#c0392b", orange: "#e08a00" } as const;
/** Pastille d'audit race ↔ capacités (rien pour une carte cohérente). */
function PastilleAudit({ audit, style }: { audit?: AuditCoherence; style?: React.CSSProperties }) {
  if (!audit || audit.niveau === "ok") return null;
  return (
    <span title={`Cohérence avec la race : ${resumeAudit(audit)}`} style={{
      display: "inline-block", width: 12, height: 12, borderRadius: "50%", background: COULEUR_AUDIT[audit.niveau],
      border: "2px solid #fff", boxShadow: "0 0 2px #000", verticalAlign: "middle", ...style,
    }} />
  );
}

/** Libellés ADMIN du statut (la forge est en français ; côté joueur, cf.
 *  l'espace i18n `cardStatus`). */
const STATUS_LABELS: Record<CardStatus, string> = {
  draft: "Brouillon",
  playable: "Jouable",
  retired: "Retirée",
  excluded: "Exclue",
};

/** Libellé d'un `card_type`. Table plutôt que ternaire : l'ancien
 *  « creature ? Unité : Sort » rangeait d'office tout troisième type parmi les
 *  sorts — c'est ainsi que les objets sont restés invisibles ici. */
const LIBELLE_TYPE: Record<string, string> = { creature: "Unité", spell: "Action", item: "Objet" };

// Sentinelle du filtre Faction : "" = toutes les factions, celle-ci = les cartes qui
// n'ont pas de faction. Même clé que TokenCascadePicker.
const NO_FACTION_KEY = "__no_faction__";

// Alignements filtrables. L'alignement n'est PAS une colonne : il est dérivé de
// l'alliance par getEffectiveAlignment (sauf Mercenaires, qui portent l'override
// `card_alignment`). « spéciale » est donc exclu — la fonction ne le renvoie
// jamais.
const ALIGNMENT_FILTERS: { value: string; label: string }[] = [
  { value: "bon", label: "Bon" },
  { value: "neutre", label: "Neutre" },
  { value: "maléfique", label: "Maléfique" },
];

interface DbCard {
  id: number;
  created_at?: string | null;
  name: string;
  mana_cost: number;
  card_type: string;
  attack: number | null;
  health: number | null;
  effect_text: string;
  flavor_text: string | null;
  keywords: string[];
  keyword_instances: KeywordInstance[] | null;
  spell_keywords: SpellKeywordInstance[] | null;
  spell_effects: SpellComposableEffects | null;
  image_url: string | null;
  illustration_prompt: string | null;
  /** Charte graphique qui a servi au prompt (cf. style_guides). */
  style_guide_id?: number | null;
  alliance: string | null;
  race: string | null;
  /** Seconde race (unité bi-race), toutes alliances confondues. */
  race2?: string | null;
  faction: string | null;
  /** Clan (narratif, unités seulement). */
  clan?: string | null;
  rarity: string | null;
  card_alignment: string | null;
  convocation_token_id: number | null;
  convocation_tokens: { token_id: number; attack?: number; health?: number }[] | null;
  lycanthropie_token_id: number | null;
  entraide_race: string | null;
  set_id: number | null;
  discoverable?: boolean | null;
  deckable?: boolean | null;
  status?: CardStatus | null;
  status_reason?: string | null;
  status_changed_at?: string | null;
  card_year: number | null;
  card_month: number | null;
  life_cost: number | null;
  discard_cost: number | null;
  sacrifice_cost: number | null;
  exile_cost: number | null;
  /** Bruitage propre d'entrée en jeu (remplace le son générique de pose). */
  sfx_play_url?: string | null;
  topdeck_cost: number | null;
  retreat_cost?: number | null;
  eveil_cost: number | null;
  equip_cost?: number | null;
  capabilities: Capability[] | null;
}

const S = {
  label: { fontSize: 10, color: "#888", fontFamily: "'Cinzel',serif", letterSpacing: 0.5, marginBottom: 3 } as React.CSSProperties,
  input: { width: "100%", padding: "5px 8px", borderRadius: 5, border: "1px solid #e0e0e0", fontSize: 11, fontFamily: "'Crimson Text',serif" } as React.CSSProperties,
  select: { width: "100%", padding: "5px 8px", borderRadius: 5, border: "1px solid #e0e0e0", fontSize: 11, background: "#fff" } as React.CSSProperties,
  textarea: { width: "100%", padding: "5px 8px", borderRadius: 5, border: "1px solid #e0e0e0", fontSize: 11, fontFamily: "'Crimson Text',serif", resize: "vertical" as const, minHeight: 50 } as React.CSSProperties,
  btn: (bg: string, color = "#fff") => ({ padding: "6px 16px", borderRadius: 6, border: "none", background: bg, color, fontSize: 10, fontFamily: "'Cinzel',serif", fontWeight: 700, cursor: "pointer", letterSpacing: 0.5 }) as React.CSSProperties,
  filterBtn: (active: boolean) => ({ padding: "4px 10px", borderRadius: 5, border: `1px solid ${active ? "#333" : "#ddd"}`, background: active ? "#333" : "#fff", color: active ? "#fff" : "#888", fontSize: 9, fontFamily: "'Cinzel',serif", fontWeight: 700, cursor: "pointer", transition: "all 0.15s" }) as React.CSSProperties,
  manaBtn: (active: boolean) => ({ width: 26, height: 26, borderRadius: "50%", border: `2px solid ${active ? "#4a90d9" : "#ddd"}`, background: active ? "#4a90d9" : "#fff", color: active ? "#fff" : "#888", fontSize: 10, fontWeight: 700, cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center" }) as React.CSSProperties,
};

/** Liste des capacités de la fiche : colonnes régulières (le panneau s'élargit
 *  avec l'écran) et puces lisibles — l'ancienne nuée à 8 px se lisait mal. */
const GRILLE_CAPACITES: React.CSSProperties = {
  display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(165px, 1fr))", gap: 5, position: "relative",
};
const TAILLE_ICONE_PUCE = 24;
const PUCE_CAPACITE: React.CSSProperties = {
  flex: 1, minWidth: 0, padding: "4px 8px 4px 4px", borderRadius: 6, cursor: "pointer",
  fontSize: 11.5, fontFamily: "'Cinzel',serif", lineHeight: 1.2, textAlign: "left",
  display: "flex", alignItems: "center", gap: 2,
};

const RARITIES = ["Commune", "Peu Commune", "Rare", "Épique", "Légendaire"];
const SORTED_KEYWORDS = [...ALL_KEYWORDS].sort((a, b) => KEYWORD_LABELS[a].localeCompare(KEYWORD_LABELS[b], "fr"));
/** Capacités de sort dans l'ordre alphabétique FRANÇAIS de leur libellé
 *  (l'ordre du registre est celui de leur création, illisible à 50 entrées). */
const SORTED_SPELL_KEYWORDS = [...ALL_SPELL_KEYWORDS].sort((a, b) =>
  (SPELL_KEYWORD_LABELS[a] ?? a).localeCompare(SPELL_KEYWORD_LABELS[b] ?? b, "fr"));

/** Icône du jeu d'une capacité (override en base sous `iconKey`, emoji du
 *  registre à défaut), sur fond sombre : les PNG du jeu sont blancs et
 *  disparaîtraient sur le fond clair de l'éditeur. `iconKey` = id moteur pour
 *  une capacité de créature, `spell_<id>` pour une capacité de sort. */
function KwIcon({ iconKey, symbol, size = 16 }: { iconKey: string; symbol: string; size?: number }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: size, height: size, borderRadius: 4, background: "#2a2a3a", verticalAlign: "middle", marginRight: 4, flexShrink: 0, overflow: "hidden" }}>
      <KeywordIcon symbol={symbol || "✦"} size={Math.round(size * 0.62)} keyword={iconKey} fill />
    </span>
  );
}
function SpellKwIcon({ id, symbol, size }: { id: string; symbol: string; size?: number }) {
  return <KwIcon iconKey={`spell_${id}`} symbol={symbol} size={size} />;
}

/** Options du FILTRE « Mot-clé… » : union des mécaniques de créature et de
 *  sort. `SORTED_KEYWORDS` ne couvre que les premières, si bien que les
 *  mécaniques réservées aux sorts (Guérison, Déferlement, Entrave…) étaient
 *  introuvables au filtre — alors que `filteredCards` interroge DÉJÀ
 *  `spell_keywords` et savait donc les traiter. Ne pas réutiliser cette liste
 *  pour le picker de mots-clés de la fiche : lui reste volontairement créature. */
const FILTER_KEYWORDS: { id: string; label: string }[] = (() => {
  const byId = new Map<string, string>();
  for (const kw of ALL_KEYWORDS) byId.set(kw, KEYWORD_LABELS[kw]);
  // Les polymorphes (Impact, Invocation…) sont déjà présents : on garde le
  // libellé créature, qui fait foi côté forge.
  for (const id of ALL_SPELL_KEYWORDS) {
    if (!byId.has(id)) byId.set(id, SPELL_KEYWORD_LABELS[id] ?? id);
  }
  return [...byId]
    .map(([id, label]) => ({ id, label }))
    .sort((a, b) => a.label.localeCompare(b.label, "fr"));
})();

export default function CardEditor() {
  // Libellés du sélecteur de portée, partagés avec la forge.
  const tForge = useTranslations("forge");
  // Data
  const [cards, setCards] = useState<DbCard[]>([]);
  const [sets, setSets] = useState<CardSet[]>([]);
  const [tokenTemplates, setTokenTemplates] = useState<TokenTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [hoveredKw, setHoveredKw] = useState<Keyword | null>(null);
  // Action : liste des capacités CONFÉRÉES aux créatures, repliée par défaut.
  const [confereesOuvertes, setConfereesOuvertes] = useState(false);
  const [keywordXValues, setKeywordXValues] = useState<Record<string, number>>({});
  // Per-keyword trigger mode override, keyed by game keyword id. Missing
  // entry = on-play (default). Only curated keywords accept non-play modes.
  const [keywordModes, setKeywordModes] = useState<Record<string, KeywordMode>>({});
  // SINGULIER par id moteur (cf. keyword_instances[i].singulier).
  const [keywordSingulier, setKeywordSingulier] = useState<Record<string, boolean>>({});
  // RETARD X par id moteur (cf. keyword_instances[i].delay, mode "delay").
  const [keywordDelay, setKeywordDelay] = useState<Record<string, number>>({});
  // SÉLECTION AU HASARD (selection / selection_magique / renfort_royal) : le X
  // devient un plafond tiré entre 1 et lui à chaque déclenchement. Persisté
  // dans keyword_instances[i].randomX, comme la case « ? » des effets composés.
  const [keywordRandomX, setKeywordRandomX] = useState<Record<string, boolean>>({});
  // Plancher A du « ? », par id (cf. KeywordInstance.minX).
  const [keywordMinX, setKeywordMinX] = useState<Record<string, number>>({});
  // Spell-only: per-conferred-keyword grant scope. Missing entry = "target"
  // (single allied creature); "all_allies" = every allied creature on cast.
  const [keywordGrantScope, setKeywordGrantScope] = useState<Record<string, "all_allies">>({});
  // ACTION : déclencheur que la capacité conférée prendra chez l'unité qui la
  // reçoit (keyword_instances.grantMode). Absent = le mot-clé seul.
  const [keywordGrantMode, setKeywordGrantMode] = useState<Record<string, KeywordMode>>({});
  // Recherche dans la grille des capacités (plus d'une centaine de puces).
  const [rechercheKw, setRechercheKw] = useState("");
  // Unité : portée « toutes » d'une capacité CIBLÉE (id moteur → portée).
  const [keywordTargetScope, setKeywordTargetScope] = useState<Record<string, TargetScope>>({});
  // Unité : Renforcement / Discipline donnés à ELLE-MÊME (id moteur → "self").
  // Absent = à une autre unité désignée, comme le sort.
  const [keywordRecipient, setKeywordRecipient] = useState<Record<string, "self">>({});
  // Neutralisation : capacité rendue muette chez l'ennemi (grantAbilityId).
  const [neutraliseAbilityId, setNeutraliseAbilityId] = useState<string>("");

  // Filters
  const [search, setSearch] = useState("");
  const [manaCostFilter, setManaCostFilter] = useState<number | null>(null);
  const [typeFilter, setTypeFilter] = useState<"creature" | "spell" | "item" | null>(null);
  // `string` et non `Keyword` : le filtre accepte aussi les mécaniques
  // réservées aux sorts (cf. FILTER_KEYWORDS), qui ne sont pas des `Keyword`.
  const [keywordFilter, setKeywordFilter] = useState<string | null>(null);
  const [allianceFilter, setAllianceFilter] = useState<string | null>(null);
  const [rarityFilter, setRarityFilter] = useState<string | null>(null);
  const [raceFilter, setRaceFilter] = useState<string | null>(null);
  const [factionFilter, setFactionFilterBrut] = useState<string | null>(null);
  // Clan : remis à zéro quand la faction change (ses clans ne sont plus proposés).
  const [clanFilter, setClanFilter] = useState<string | null>(null);
  const setFactionFilter = (next: string | null) => { setFactionFilterBrut(next); setClanFilter(null); };
  const [alignmentFilter, setAlignmentFilter] = useState<string | null>(null);
  const [filterSet, setFilterSet] = useState("");
  const [filterYear, setFilterYear] = useState("");
  const [filterMonth, setFilterMonth] = useState("");
  const [statusFilter, setStatusFilter] = useState<CardStatus | null>(null);
  // Tri : par coût (défaut) ou par ÉCART AU BARÈME, en mana équivalent
  // (points utilisés − budget, ramenés au prix d'un mana de la carte) — la
  // même mesure que le rapport de calibrage, et la seule qui ait un sens pour
  // une carte à 0 mana, dont le ratio points/budget est indéfini. « recent » :
  // dernières créées en haut (date de création, puis id).
  const [sortMode, setSortMode] = useState<"cout" | "recent" | "ecart_desc" | "ecart_asc" | "coherence">("cout");
  // Audit race ↔ capacités : seulement les Unités signalées (rouge / orange).
  const [incoherentesSeules, setIncoherentesSeules] = useState(false);
  // Bloc Statut : enregistré À PART de la sauvegarde complète (mise à jour
  // partielle), pour qu'une exclusion passe toujours par sa confirmation.
  const [statusDraft, setStatusDraft] = useState<CardStatus>("draft");
  const [statusReasonDraft, setStatusReasonDraft] = useState("");
  const [statusImpact, setStatusImpact] = useState<{ decks: number; exemplairesDetenus: number; dons: number } | null>(null);
  // Hors deck : ce que la case toucherait sur une carte déjà en circulation.
  const [horsDeckImpact, setHorsDeckImpact] = useState<{ decks: number; exemplairesDetenus: number; dons: number } | null>(null);
  const [statusSaving, setStatusSaving] = useState(false);

  // View
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");

  // Edit
  const [selectedCard, setSelectedCard] = useState<DbCard | null>(null);
  const [editFields, setEditFields] = useState<Record<string, unknown>>({});
  // Une carte qui PORTE DES STATS et des mots-clés de créature : l'unité, et
  // l'OBJET (son ATK/DEF est le bonus qu'il donne à son porteur, ses mots-clés
  // ceux qu'il lui transfère). Même prédicat que la forge (`porteStats`).
  //
  // L'éditeur ne connaissait que « creature » : un objet y perdait ses champs
  // ATK/DEF, et — bien pire — la sauvegarde les écrivait à `null`, parce que
  // tout ce qui n'était pas une unité était traité comme un sort.
  const porteStats = editFields.card_type === "creature" || editFields.card_type === "item";
  const [saving, setSaving] = useState(false);
  const [saveResult, setSaveResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<number | null>(null);
  const [newImageFile, setNewImageFile] = useState<{ base64: string; mimeType: string; model?: string } | null>(null);
  const [newImagePreview, setNewImagePreview] = useState<string | null>(null);
  // Bruitage d'entrée en jeu — même contrat que le pouvoir de héros : un
  // fichier choisi remplace le son générique de pose ; sans fichier, la carte
  // garde le son qu'elle a (ou le générique). `clearSfxPlay` demande le retour
  // au générique à la prochaine sauvegarde.
  const [sfxPlayFile, setSfxPlayFile] = useState<{ base64: string; mimeType: string; name: string } | null>(null);
  const [clearSfxPlay, setClearSfxPlay] = useState(false);
  const [generatingPrints, setGeneratingPrints] = useState(false);
  const [printsResult, setPrintsResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const [generatingPrompt, setGeneratingPrompt] = useState(false);
  const [generatingImage, setGeneratingImage] = useState(false);
  // Renforcement +X/+Y (créature, self-buff) : le +PV (Y) dédié. Le +ATK (X)
  // réutilise keywordXValues ; sérialisé dans keyword_instances comme la Forge.
  const [rfY, setRfY] = useState<number>(1);
  // Discipline +X/+Y (créature) : Renforcement sous condition de parité. Même
  // couple ATK/PV, donc même panneau dédié — le +ATK (X) réutilise
  // keywordXValues, le +PV (Y) vit ici.
  const [dscY, setDscY] = useState<number>(1);
  // Usurpation +X/+Y (créature) : même couple que Discipline, PAR carte adverse
  // jouée. Le +ATK (X) réutilise keywordXValues, le +PV (Y) vit ici.
  const [usY, setUsY] = useState<number>(1);
  // Affaiblissement -X/-Y (créature) : le -PV (Y) dédié. Le -ATK (X) réutilise
  // keywordXValues ; sérialisé dans keyword_instances comme la Forge.
  const [afY, setAfY] = useState<number>(1);
  // Déchainement X/Y (créature) : le coût Y des sorts lancés. Le X (nombre de
  // sorts) réutilise keywordXValues ; sérialisé dans keyword_instances.
  // Y de Déchainement ; null = vidé ⇒ actions de n'importe quel coût.
  const [dcY, setDcY] = useState<number | null>(1);
  // Déchainement : « ? » sur Y (coût plafond 1 à Y). Persisté dans keyword_instances[i].randomY.
  const [dcRandomY, setDcRandomY] = useState<boolean>(false);
  // Force des ancêtres +X/+Y (créature) : le +PV (Y) dédié. Le +ATK (X)
  // réutilise keywordXValues ; sérialisé dans keyword_instances comme la Forge.
  const [fdaY, setFdaY] = useState<number>(1);
  // Jumeau de Force des ancêtres : même forme +X/+Y, même palier. Son champ Y
  // manquait aux QUATRE endroits (état, chargement, sauvegarde, rendu), si bien
  // que toute carte éditée ici repartait avec le défaut moteur (y = 1) — en
  // silence, puisque rien ne l'affichait.
  const [ssY, setSsY] = useState<number>(1);
  // Pureté +X/+Y — miroir de Force des ancêtres (cimetière VIDE).
  const [purY, setPurY] = useState<number>(1);
  // Positionnement +X/+Y : son Y, et la place exigée (absent = gauche).
  const [posY, setPosY] = useState<number>(1);
  const [positionExigee, setPositionExigee] = useState<Position>("gauche");
  // Invention : +PV (Y) de la pièce, et capacité ajoutée à la machine.
  const [invY, setInvY] = useState<number>(1);
  const [inventionPart, setInventionPart] = useState<MachinePartValue>({});
  // Fortifier +X/+Y (créature) : le +PV (Y) dédié — buff de la 1re créature du
  // deck. Le +ATK (X) réutilise keywordXValues ; sérialisé dans keyword_instances.
  const [foY, setFoY] = useState<number>(1);
  // Invocations multiples : liste des coûts (une invocation par entrée).
  const [invocCosts, setInvocCosts] = useState<number[]>([]);
  const [invocRace, setInvocRace] = useState<string>("");
  const [invocAlliance, setInvocAlliance] = useState<string>("");
  const [invocFaction, setInvocFaction] = useState<string>("");
  // Compagnons : ids des cartes liées mélangées dans le deck (doublons permis).
  const [compagnonsCardIds, setCompagnonsCardIds] = useState<number[]>([]);
  // Tuteur : ids des cartes liées ajoutées en main (doublons permis).
  const [tuteurCardIds, setTuteurCardIds] = useState<number[]>([]);
  // Transformation : la carte CIBLE (une seule).
  const [transformationCardIds, setTransformationCardIds] = useState<number[]>([]);
  // Effets composés (modèle hybride) de la carte en cours d'édition.
  const [composedCaps, setComposedCaps] = useState<Capability[]>([]);

  // Load data
  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [cardsRes, setsRes, tokensRes] = await Promise.all([
        fetch("/api/cards/save"),
        fetch("/api/sets"),
        fetch("/api/token-templates"),
      ]);
      const cardsData = await cardsRes.json();
      const setsData = await setsRes.json();
      const tokensData = await tokensRes.json();
      setCards(Array.isArray(cardsData) ? cardsData : []);
      setSets(Array.isArray(setsData) ? setsData : []);
      setTokenTemplates(Array.isArray(tokensData) ? tokensData : []);
    } catch (err) {
      console.error("Erreur chargement:", err);
    }
    setLoading(false);
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

  // Dynamic filter options
  const alliances = useMemo(() => [...new Set(cards.map(c => c.alliance).filter(Boolean) as string[])].sort(), [cards]);
  const races = useMemo(() => [...new Set(cards.flatMap(c => cardRaces(c)))].sort(), [cards]);
  // Tous les factions portés par au moins une carte, sans restriction. Sert de
  // filet à l'ÉDITION (`editFactions`) : une faction hors ALLIANCES resterait sinon
  // invisible.
  const allFactions = useMemo(() => [...new Set(cards.map(c => c.faction).filter(Boolean) as string[])].sort(), [cards]);
  // Factions du FILTRE : restreints à l'alliance filtrée, pour ne proposer que des
  // factions qui rendront des résultats. Distinct d'`allFactions` à dessein — narrower
  // ici, large à l'édition.
  const factions = useMemo(() => [...new Set(
    cards
      .filter(c => allianceFilter === null || c.alliance === allianceFilter)
      .map(c => c.faction)
      .filter(Boolean) as string[],
  )].sort(), [cards, allianceFilter]);
  // Factions proposés dans l'édition : ceux de l'alliance sélectionnée — les factions
  // canoniques déclarés dans ALLIANCES (un nouvelle faction apparaît donc avant
  // qu'une carte ne le porte), plus ceux que portent déjà des cartes de cette
  // alliance (noms historiques). L'union avec TOUS les factions en base proposait
  // jusqu'ici ceux des autres alliances. La faction actuel de la carte reste
  // affiché même hors liste, pour ne jamais vider le champ en silence.
  const editFactions = useMemo(() => {
    const editAlliance = (typeof editFields?.alliance === "string" ? editFields.alliance : null) as string | null;
    const actuel = typeof editFields?.faction === "string" && editFields.faction ? [editFields.faction] : [];
    if (!editAlliance) return [...new Set([...Object.keys(ALLIANCES).flatMap(getAllFactionNames), ...allFactions, ...actuel])].sort();
    const portes = cards.filter(c => c.alliance === editAlliance && c.faction).map(c => c.faction as string);
    return [...new Set([...getAllFactionNames(editAlliance), ...portes, ...actuel])].sort();
  }, [allFactions, cards, editFields]);
  const editRaces = useMemo(() => {
    const editAlliance = (typeof editFields?.alliance === "string" ? editFields.alliance : null) as string | null;
    // Races de l'alliance + pool neutre des Mercenaires (cf. getAssignableRaces),
    // dédoublonnées : sans le pool, une race déclarée ailleurs mais portée par
    // aucune carte restait à jamais invisible ici.
    const canonical: string[] = getAssignableRaces(editAlliance);
    return [...new Set([...canonical, ...races])].sort();
  }, [races, editFields]);
  // Seconde race : toutes les races connues, toutes alliances confondues.
  const allRaces = useMemo(() => [...new Set([...getAllRaces(), ...races])].sort(), [races]);
  const years = useMemo(() => [...new Set(cards.map(c => c.card_year).filter(Boolean) as number[])].sort((a, b) => b - a), [cards]);

  // Filtered cards
  const ecartBareme = useMemo(() => {
    const b = getBareme();
    const m = new Map<number, number>();
    for (const c of cards) {
      const n = c as unknown as CarteNotee;
      const sc = scoreCarte(b, n);
      m.set(c.id, (sc.utilise - sc.budget) / facteurBudget(b, n));
    }
    return m;
  }, [cards]);

  // Audit de cohérence race ↔ capacités des Unités (race-audit.ts).
  const audits = useMemo(() => {
    const m = new Map<number, AuditCoherence>();
    for (const c of cards) {
      const a = auditCoherence(c as never);
      if (a) m.set(c.id, a);
    }
    return m;
  }, [cards]);

  const filteredCards = useMemo(() => {
    const parCout = (a: DbCard, b: DbCard) => a.mana_cost - b.mana_cost || a.name.localeCompare(b.name, "fr");
    const ecart = (c: DbCard) => ecartBareme.get(c.id) ?? 0;
    return cards.filter(card => {
      if (search && !card.name.toLowerCase().includes(search.toLowerCase())) return false;
      if (manaCostFilter !== null && card.mana_cost !== manaCostFilter) return false;
      if (typeFilter !== null && card.card_type !== typeFilter) return false;
      if (keywordFilter !== null) {
        // Keywords can live in two places: the `keywords` text[] (creature
        // keywords, plus some shared ones like renfort_royal on creatures)
        // and `spell_keywords` jsonb[] (id-tagged spell keywords with
        // metadata). Renfort Royal on a spell sits in the latter, so the
        // filter must consider both lists.
        // …et les effets COMPOSÉS qui en affichent l'icône (cf. ability-filter.ts).
        if (!cardHasAbility(card as never, keywordFilter)) return false;
      }
      if (allianceFilter !== null && card.alliance !== allianceFilter) return false;
      if (rarityFilter !== null && card.rarity !== rarityFilter) return false;
      if (raceFilter !== null && !hasRace(card, raceFilter)) return false;
      if (factionFilter === NO_FACTION_KEY) { if (card.faction) return false; }
      else if (factionFilter !== null && card.faction !== factionFilter) return false;
      if (clanFilter !== null && card.clan !== clanFilter) return false;
      if (alignmentFilter !== null && getEffectiveAlignment(card) !== alignmentFilter) return false;
      if (filterSet && card.set_id !== parseInt(filterSet)) return false;
      if (filterYear && String(card.card_year) !== filterYear) return false;
      if (filterMonth && String(card.card_month) !== filterMonth) return false;
      if (statusFilter !== null && cardStatusOf(card) !== statusFilter) return false;
      if (incoherentesSeules && (audits.get(card.id)?.niveau ?? "ok") === "ok") return false;
      return true;
    }).sort((a, b) =>
      sortMode === "recent" ? (b.created_at ?? "").localeCompare(a.created_at ?? "") || b.id - a.id
      : sortMode === "ecart_desc" ? ecart(b) - ecart(a) || parCout(a, b)
      : sortMode === "ecart_asc" ? ecart(a) - ecart(b) || parCout(a, b)
      // Non notées (Actions, Objets) à la fin.
      : sortMode === "coherence" ? (audits.get(a.id)?.note ?? 101) - (audits.get(b.id)?.note ?? 101) || a.id - b.id
      : parCout(a, b));
  }, [cards, search, manaCostFilter, typeFilter, keywordFilter, allianceFilter, rarityFilter, raceFilter, factionFilter, clanFilter, alignmentFilter, filterSet, filterYear, filterMonth, statusFilter, sortMode, ecartBareme, incoherentesSeules, audits]);

  // Select card for editing
  const selectCard = useCallback((card: DbCard) => {
    setSelectedCard(card);
    setStatusDraft(cardStatusOf(card));
    setStatusReasonDraft(card.status_reason ?? "");
    setStatusImpact(null);
    setHorsDeckImpact(null);

    // Parse X values from effect_text suffix like [Riposte 2, Carnage 3]
    const xMatch = (card.effect_text || "").match(/\[([^\]]+)\]$/);
    const parsedX: Record<string, number> = {};
    if (xMatch) {
      for (const part of xMatch[1].split(",")) {
        const trimmed = part.trim();
        const lastSpace = trimmed.lastIndexOf(" ");
        if (lastSpace > 0) {
          const kwName = trimmed.slice(0, lastSpace);
          const val = parseInt(trimmed.slice(lastSpace + 1));
          if (!isNaN(val)) {
            // Find the game keyword ID from the forge label
            const fullName = `${kwName} X`;
            const entry = Object.entries(KEYWORD_LABELS).find(([, label]) => label === fullName);
            if (entry) parsedX[entry[0]] = val;
          }
        }
      }
    }
    // Trigger modes (and authoritative X) live in the keyword_instances
    // sidecar; the effect_text bracket is the legacy fallback for X.
    const modes: Record<string, KeywordMode> = {};
    const singuliers: Record<string, boolean> = {};
    const retards: Record<string, number> = {};
    const aleatoires: Record<string, boolean> = {};
    const planchers: Record<string, number> = {};
    const grantScopes: Record<string, "all_allies"> = {};
    const grantModes: Record<string, KeywordMode> = {};
    const targetScopes: Record<string, TargetScope> = {};
    const recipients: Record<string, "self"> = {};
    let neutraliseLoaded = "";
    let dcRandomYLoaded = false;
    // Sur une ACTION, ces quatre couples sont CONFÉRÉS : sans Y écrit, le moteur
    // donne +0 PV. Le champ doit montrer cette valeur-là, pas le 1 d'une unité —
    // sinon rouvrir puis enregistrer une carte ajouterait +1 PV en silence.
    const yConfere = card.card_type === "spell" ? 0 : 1;
    let posYLoaded = 1;
    let positionLoaded: Position = "gauche";
    let rfYLoaded = yConfere, afYLoaded = yConfere, dcYLoaded: number | null = 1, fdaYLoaded = 1, ssYLoaded = 1, purYLoaded = 1, foYLoaded = 1, dscYLoaded = yConfere, usYLoaded = yConfere;
    let invYLoaded = 1;
    let inventionLoaded: MachinePartValue = {};
    let invocCostsLoaded: number[] = [];
    let invocRaceLoaded = "", invocAllianceLoaded = "", invocFactionLoaded = "";
    let compagnonsLoaded: number[] = [];
    let tuteurLoaded: number[] = [];
    let transformationLoaded: number[] = [];
    for (const inst of card.keyword_instances ?? []) {
      if (inst.mode) modes[inst.id] = inst.mode;
      if (inst.singulier === true) singuliers[inst.id] = true;
      if (inst.mode === "delay" && inst.delay) retards[inst.id] = inst.delay;
      if (inst.randomX === true) aleatoires[inst.id] = true;
      // Forge : la borne basse A existe sans « ? ».
      if ((inst.randomX === true || inst.id === "forge") && (inst.minX ?? 1) > 1) planchers[inst.id] = inst.minX!;
      if (inst.x != null) parsedX[inst.id] = inst.x;
      if (inst.grantScope === "all_allies") grantScopes[inst.id] = "all_allies";
      // Sur une unité, `grantMode` appartient à l'Invention (pièce de machine).
      if (card.card_type === "spell" && inst.grantMode) grantModes[inst.id] = inst.grantMode;
      if (inst.targetScope) targetScopes[inst.id] = inst.targetScope;
      if (inst.recipient === "self") recipients[inst.id] = "self";
      if (inst.id === "neutralisation") neutraliseLoaded = inst.grantAbilityId ?? "";
      if (inst.id === "renforcement") rfYLoaded = inst.y ?? yConfere;
      if (inst.id === "discipline") dscYLoaded = inst.y ?? yConfere;
      if (inst.id === "usurpation") usYLoaded = inst.y ?? yConfere;
      if (inst.id === "affaiblissement") afYLoaded = inst.y ?? yConfere;
      if (inst.id === "dechainement") { dcYLoaded = inst.y ?? null; dcRandomYLoaded = inst.randomY === true; }
      if (inst.id === "force_des_ancetres") fdaYLoaded = inst.y ?? 1;
      if (inst.id === "seuil_sacrificiel") ssYLoaded = inst.y ?? 1;
      if (inst.id === "purete") purYLoaded = inst.y ?? 1;
      if (inst.id === "positionnement") { posYLoaded = inst.y ?? 1; positionLoaded = positionValide(inst.position); }
      if (inst.id === "invention") {
        invYLoaded = inst.y ?? 1;
        inventionLoaded = { grantAbilityId: inst.grantAbilityId, grantX: inst.grantX, grantY: inst.grantY, grantMode: inst.grantMode };
      }
      if (inst.id === "fortifier") foYLoaded = inst.y ?? 1;
      if (inst.id === "invocations_multiples") {
        invocCostsLoaded = inst.costs ?? [];
        invocRaceLoaded = inst.race ?? "";
        invocAllianceLoaded = inst.alliance ?? "";
        invocFactionLoaded = inst.faction ?? "";
      }
      if (inst.id === "compagnons") compagnonsLoaded = inst.linkedCardIds ?? [];
      if (inst.id === "tuteur") tuteurLoaded = inst.linkedCardIds ?? [];
      if (inst.id === "transformation") transformationLoaded = (inst.linkedCardIds ?? []).slice(0, 1);
    }
    setRfY(rfYLoaded); setAfY(afYLoaded); setDcY(dcYLoaded); setDcRandomY(dcRandomYLoaded); setFdaY(fdaYLoaded); setSsY(ssYLoaded); setPurY(purYLoaded); setPosY(posYLoaded); setPositionExigee(positionLoaded); setFoY(foYLoaded); setDscY(dscYLoaded); setUsY(usYLoaded); setInvY(invYLoaded); setInventionPart(inventionLoaded);
    setInvocCosts(invocCostsLoaded); setInvocRace(invocRaceLoaded); setInvocAlliance(invocAllianceLoaded); setInvocFaction(invocFactionLoaded);
    setCompagnonsCardIds(compagnonsLoaded);
    setTuteurCardIds(tuteurLoaded);
    setTransformationCardIds(transformationLoaded);
    setKeywordModes(modes);
    setKeywordSingulier(singuliers);
    setKeywordDelay(retards);
    setKeywordRandomX(aleatoires);
    setKeywordMinX(planchers);
    setKeywordXValues(parsedX);
    setKeywordGrantScope(grantScopes);
    setKeywordGrantMode(grantModes);
    setKeywordTargetScope(targetScopes);
    setKeywordRecipient(recipients);
    setNeutraliseAbilityId(neutraliseLoaded);
    setComposedCaps((card.capabilities ?? []).filter((c) => c.composed));

    // Strip X suffix from effect_text for editing
    const cleanEffectText = (card.effect_text || "").replace(/\s*\[[^\]]*\]$/, "").trim();

    setEditFields({
      name: card.name,
      mana_cost: card.mana_cost,
      card_type: card.card_type,
      attack: card.attack,
      health: card.health,
      effect_text: cleanEffectText,
      flavor_text: card.flavor_text || "",
      illustration_prompt: card.illustration_prompt || "",
      style_guide_id: card.style_guide_id ?? null,
      keywords: [...(card.keywords || [])],
      spell_keywords: card.spell_keywords ? JSON.parse(JSON.stringify(card.spell_keywords)) : [],
      spell_effects: card.spell_effects ? JSON.parse(JSON.stringify(card.spell_effects)) : null,
      alliance: card.alliance || "",
      race: card.race || "",
      race2: card.race2 || "",
      faction: card.faction || "",
      clan: card.clan || "",
      rarity: card.rarity || "Commune",
      // Alignement de l'alliance (choix libre pour les seuls Mercenaires).
      card_alignment: alignementAEnregistrer(card.alliance, card.card_alignment) ?? "neutre",
      convocation_token_id: card.convocation_token_id ?? null,
      convocation_tokens: card.convocation_tokens || [],
      lycanthropie_token_id: card.lycanthropie_token_id ?? null,
      entraide_race: card.entraide_race || null,
      set_id: card.set_id,
      // `?? true` : les cartes d'avant la colonne remontent `undefined` et
      // doivent rester découvrables, pas basculer en « non » par accident.
      discoverable: card.discoverable ?? true,
      deckable: card.deckable ?? true,
      card_year: card.card_year,
      card_month: card.card_month,
      life_cost: card.life_cost ?? 0,
      discard_cost: card.discard_cost ?? 0,
      sacrifice_cost: card.sacrifice_cost ?? 0,
      exile_cost: card.exile_cost ?? 0,
      topdeck_cost: card.topdeck_cost ?? 0,
      retreat_cost: card.retreat_cost ?? 0,
      eveil_cost: card.eveil_cost ?? 0,
      equip_cost: card.equip_cost ?? 0,
    });
    setNewImageFile(null);
    setNewImagePreview(null);
    setSfxPlayFile(null);
    setClearSfxPlay(false);
    setSaveResult(null);
    setDeleteConfirmId(null);
  }, []);

  const updateField = (key: string, value: unknown) => {
    setEditFields(prev => ({ ...prev, [key]: value }));
  };

  const toggleKeyword = (kw: string) => {
    const kws = (editFields.keywords as string[]) || [];
    if (kws.includes(kw)) {
      updateField("keywords", kws.filter(k => k !== kw));
      // Remove X value and trigger mode if keyword is removed
      setKeywordXValues(prev => { const n = { ...prev }; delete n[kw]; return n; });
      setKeywordModes(prev => { const n = { ...prev }; delete n[kw]; return n; });
      setKeywordSingulier(prev => { const n = { ...prev }; delete n[kw]; return n; });
    } else {
      updateField("keywords", [...kws, kw]);
      // Set default X=1 for scalable keywords
      const label = KEYWORD_LABELS[kw as Keyword];
      if (label && KEYWORD_DEFS[label]?.scalable) {
        setKeywordXValues(prev => ({ ...prev, [kw]: 1 }));
      }
    }
  };

  /** Déplace un pouvoir — mot-clé OU effet composé — d'un rang dans l'ordre de
   *  RÉSOLUTION. Le calcul vit dans `movePowerUnified` (fonction pure, testée) :
   *  il préserve les passifs intercalés, que le panneau n'affiche pas, et ne
   *  touche qu'à la `position` des composés quand c'est elle qui change. */
  const deplacerPouvoir = (cible: { kind: "keyword"; id: string } | { kind: "composed"; uid: string }, sens: -1 | 1, voisins: string[]) => {
    const kws = (editFields.keywords as string[]) || [];
    const r = movePowerUnified(kws, voisins, composedCaps, cible, sens);
    updateField("keywords", r.keywords);
    setComposedCaps(r.composed);
  };

  /** ORDRE D'AUTEUR : un composé qui vient d'être ajouté se place après les
   *  mots-clés déjà saisis (cf. positionAfterExisting). Sur un sort, la liste
   *  unifiée le positionne déjà elle-même — on ne touche pas à une position posée. */
  const positionnerNouveaux = (next: Capability[]): Capability[] => {
    const connus = new Set(composedCaps.map((c) => c.uid));
    const n = editFields.card_type === "spell"
      ? ((editFields.spell_keywords as SpellKeywordInstance[]) || []).length
      : ((editFields.keywords as string[]) || []).length;
    return next.map((c) => (!connus.has(c.uid) && c.position == null ? { ...c, position: positionAfterExisting(n) } : c));
  };

  // Save
  const handleSave = useCallback(async () => {
    if (!selectedCard) return;
    setSaving(true);
    setSaveResult(null);
    try {
      // Rebuild effect_text with X values appended
      const activeKeywords = (editFields.keywords as string[]) || [];

      // Required-token validation: matches CardForge — silently saving
      // these without a token would leave the keyword as a no-op at play
      // time.
      if (activeKeywords.includes("convocation") && !editFields.convocation_token_id) {
        setSaveResult({ ok: false, msg: "Convocation X : sélectionnez un token avant de sauvegarder." });
        setSaving(false);
        return;
      }
      if (activeKeywords.includes("convocation_simple") && !editFields.convocation_token_id) {
        setSaveResult({ ok: false, msg: "Convocation : sélectionnez un token avant de sauvegarder." });
        setSaving(false);
        return;
      }
      if (activeKeywords.includes("convocations_multiples") && !((editFields.convocation_tokens as unknown[]) || []).length) {
        setSaveResult({ ok: false, msg: "Convocations multiples : ajoutez au moins un token avant de sauvegarder." });
        setSaving(false);
        return;
      }
      // Spell side: same concept, `invocation_multiple` in spell_keywords.
      const spellKws = (editFields.spell_keywords as SpellKeywordInstance[]) || [];
      if (
        spellKws.some((k) => k.id === "invocation_multiple") &&
        !((editFields.convocation_tokens as unknown[]) || []).length
      ) {
        setSaveResult({ ok: false, msg: "Convocations multiples (action) : ajoutez au moins un token avant de sauvegarder." });
        setSaving(false);
        return;
      }
      if (
        spellKws.some((k) => k.id === "convocation_simple") &&
        !editFields.convocation_token_id
      ) {
        setSaveResult({ ok: false, msg: "Convocation (action) : sélectionnez un token avant de sauvegarder." });
        setSaving(false);
        return;
      }
      if (activeKeywords.includes("lycanthropie") && !editFields.lycanthropie_token_id) {
        setSaveResult({ ok: false, msg: "Lycanthropie X : sélectionnez un token de transformation avant de sauvegarder." });
        setSaving(false);
        return;
      }
      if (activeKeywords.includes("entraide") && !editFields.entraide_race) {
        setSaveResult({ ok: false, msg: "Entraide : sélectionnez la race cible avant de sauvegarder." });
        setSaving(false);
        return;
      }
      // Compagnons : sans carte liée le moteur n'aurait rien à mélanger
      // (no-op silencieux) — même famille de guards que les tokens requis.
      if (activeKeywords.includes("compagnons") && porteStats && compagnonsCardIds.length === 0) {
        setSaveResult({ ok: false, msg: "Compagnons : choisissez au moins une carte liée avant de sauvegarder." });
        setSaving(false);
        return;
      }
      if (activeKeywords.includes("tuteur") && porteStats && tuteurCardIds.length === 0) {
        setSaveResult({ ok: false, msg: "Tuteur : choisissez au moins une carte à ajouter en main avant de sauvegarder." });
        setSaving(false);
        return;
      }
      if (activeKeywords.includes("transformation") && porteStats) {
        if (transformationCardIds.length === 0) {
          setSaveResult({ ok: false, msg: "Transformation : choisissez la carte en laquelle la créature se transforme." });
          setSaving(false);
          return;
        }
        if (!keywordModes["transformation"]) {
          setSaveResult({ ok: false, msg: "Transformation : choisissez un déclencheur (mort, attaque, début de tour…) — l'entrée en jeu n'en est pas un." });
          setSaving(false);
          return;
        }
      }
      if (
        spellKws.some((k) => k.id === "tuteur") &&
        !spellKws.find((k) => k.id === "tuteur")?.linkedCardIds?.length
      ) {
        setSaveResult({ ok: false, msg: "Tuteur (action) : choisissez au moins une carte à ajouter en main avant de sauvegarder." });
        setSaving(false);
        return;
      }
      if (
        spellKws.some((k) => k.id === "compagnons") &&
        !spellKws.find((k) => k.id === "compagnons")?.linkedCardIds?.length
      ) {
        setSaveResult({ ok: false, msg: "Compagnons (action) : choisissez au moins une carte liée avant de sauvegarder." });
        setSaving(false);
        return;
      }

      const xParts = Object.entries(keywordXValues)
        .filter(([kw]) => activeKeywords.includes(kw))
        .map(([kw, x]) => `${KEYWORD_LABELS[kw as Keyword].replace(/ X$/, "")} ${x}`)
        .join(", ");
      const effectTextBase = (editFields.effect_text as string) || "";
      const effectTextFull = [effectTextBase, xParts ? `[${xParts}]` : ""].filter(Boolean).join(" ");

      // Sidecar carrying per-keyword trigger mode + X so the engine can route
      // on-death / tap effects. Mirror of the Forge's builder. Without this,
      // saving here would null out keyword_instances and reset every mode.
      const isSpellCard = editFields.card_type === "spell";
      const Y_CONFERE_PAR_ACTION: Record<string, number> = { renforcement: rfY, discipline: dscY, usurpation: usY, affaiblissement: afY };
      const keywordInstances = activeKeywords
        .map((id): KeywordInstance | null => {
          const mode = keywordModes[id];
          const x = keywordXValues[id];
          // On a spell, a conferred keyword set to "all_allies" must persist
          // its scope even with no mode/X. "target" is the default → no field.
          const grantScope = isSpellCard && keywordGrantScope[id] === "all_allies" ? "all_allies" as const : undefined;
          // Invention (créature) : +ATQ/+PV et la pièce de machine ; toujours
          // émise — sans cette branche, un enregistrement ici effacerait la
          // capacité choisie dans la forge.
          if (id === "invention" && !isSpellCard) {
            const p = inventionPart;
            return {
              id: id as Keyword, ...(mode ? { mode } : {}), x: x ?? 1, y: invY,
              ...(p.grantAbilityId ? { grantAbilityId: p.grantAbilityId } : {}),
              ...(p.grantAbilityId && p.grantX != null ? { grantX: p.grantX } : {}),
              ...(p.grantAbilityId && p.grantY != null ? { grantY: p.grantY } : {}),
              ...(p.grantAbilityId && p.grantMode ? { grantMode: p.grantMode } : {}),
            };
          }
          // Neutralisation : porte la capacité visée ; toujours émise (sans elle,
          // un enregistrement ici effacerait le choix fait dans la forge).
          if (id === "neutralisation" && !isSpellCard) {
            return { id: id as Keyword, ...(mode ? { mode } : {}), ...(neutraliseAbilityId ? { grantAbilityId: neutraliseAbilityId } : {}) };
          }
          // Couple +X/+Y CONFÉRÉ par une action : le Y saisi doit partir avec
          // le don. Sans cette branche il tombait dans le cas générique, qui
          // n'émet que X — l'unité recevait +X/+0 quelle que soit la saisie.
          if (isSpellCard && id in Y_CONFERE_PAR_ACTION) {
            return { id: id as Keyword, ...(mode ? { mode } : {}), x: x ?? 1, y: Y_CONFERE_PAR_ACTION[id], ...(grantScope ? { grantScope } : {}) };
          }
          // Renforcement +X/+Y (créature, self-buff) : porte +X (ATK) / +Y (PV) ; toujours émis.
          if (id === "renforcement" && !isSpellCard) {
            return { id: id as Keyword, ...(mode ? { mode } : {}), x: x ?? 0, y: rfY };
          }
          // Discipline +X/+Y (créature, self-buff conditionnel) : même couple
          // ATK/PV que Renforcement ; toujours émis.
          if (id === "discipline" && !isSpellCard) {
            return { id: id as Keyword, ...(mode ? { mode } : {}), x: x ?? 0, y: dscY };
          }
          // Usurpation +X/+Y (créature) : même couple, par carte adverse jouée.
          if (id === "usurpation" && !isSpellCard) {
            return { id: id as Keyword, ...(mode ? { mode } : {}), x: x ?? 0, y: usY };
          }
          // Affaiblissement -X/-Y (créature) : porte -X (ATK) / -Y (PV) ; toujours émis.
          if (id === "affaiblissement" && !isSpellCard) {
            return { id: id as Keyword, ...(mode ? { mode } : {}), x: x ?? 0, y: afY };
          }
          // Déchainement X/Y (créature) : porte X (nombre de sorts) / Y (coût) ; toujours émis.
          if (id === "dechainement" && !isSpellCard) {
            return { id: id as Keyword, ...(mode ? { mode } : {}), x: x ?? 1,
              ...(dcY != null ? { y: dcY } : {}), ...(dcRandomY && dcY != null ? { randomY: true } : {}) };
          }
          // Invocations multiples : porte la liste des coûts ; toujours émise.
          if (id === "invocations_multiples") {
            return {
              id: id as Keyword, ...(mode ? { mode } : {}),
              ...(invocCosts.length ? { costs: invocCosts } : {}),
              ...(invocRace ? { race: invocRace } : {}),
              ...(invocAlliance ? { alliance: invocAlliance } : {}),
              ...(invocFaction ? { faction: invocFaction } : {}),
            };
          }
          // Compagnons (créature) : porte la liste des cartes liées ; toujours
          // émis. Côté sort, la donnée vit dans spell_keywords[i].linkedCardIds.
          if (id === "compagnons" && !isSpellCard) {
            return {
              id: id as Keyword, ...(mode ? { mode } : {}),
              ...(compagnonsCardIds.length ? { linkedCardIds: compagnonsCardIds } : {}),
            };
          }
          if (id === "tuteur" && !isSpellCard) {
            return {
              id: id as Keyword, ...(mode ? { mode } : {}),
              ...(tuteurCardIds.length ? { linkedCardIds: tuteurCardIds } : {}),
            };
          }
          if (id === "transformation" && !isSpellCard) {
            return {
              id: id as Keyword, ...(mode ? { mode } : {}),
              ...(transformationCardIds.length ? { linkedCardIds: transformationCardIds.slice(0, 1) } : {}),
            };
          }
          // Force des ancêtres +X/+Y : porte +X (ATK) / +Y (PV) ; toujours émis
          // (sur sort aussi — capacité conférée, mêmes raisons que Gloire).
          if (id === "force_des_ancetres") {
            return { id: id as Keyword, ...(mode ? { mode } : {}), x: x ?? 1, y: fdaY, ...(grantScope ? { grantScope } : {}) };
          }
          // Seuil Sacrificiel +X/+Y : même traitement que Force des ancêtres,
          // sans la garde !isSpellCard — un sort peut la CONFÉRER, et son `y`
          // doit alors survivre à une ré-édition ici (cf. Gloire).
          if (id === "seuil_sacrificiel") {
            return { id: id as Keyword, ...(mode ? { mode } : {}), x: x ?? 1, y: ssY, ...(grantScope ? { grantScope } : {}) };
          }
          // Pureté +X/+Y : même traitement que ses jumelles (sans garde
          // !isSpellCard — un sort peut la conférer, son `y` doit survivre).
          if (id === "purete") {
            return { id: id as Keyword, ...(mode ? { mode } : {}), x: x ?? 1, y: purY, ...(grantScope ? { grantScope } : {}) };
          }
          // Positionnement +X/+Y : la place exigée est toujours écrite (même
          // contrat que buildKeywordInstances).
          // Sur une action, c'est un DON : la place et le Y voyagent avec lui.
          if (id === "positionnement") {
            return { id: id as Keyword, x: x ?? 1, y: posY, position: positionExigee, ...(grantScope ? { grantScope } : {}) };
          }
          // Fortifier +X/+Y (créature) : porte +X (ATK) / +Y (PV) ; toujours
          // émis. Garde !isSpellCard : côté sort, Fortifier passe par
          // spell_keywords (effet immédiat), pas par un don.
          if (id === "fortifier" && !isSpellCard) {
            return { id: id as Keyword, ...(mode ? { mode } : {}), x: x ?? 1, y: foY };
          }
          // Sélection au hasard : le drapeau seul justifie l'instance.
          const alea = RANDOM_X_ABILITY_IDS.has(id) && keywordRandomX[id] === true;
          // Forge : borne basse A sans « ? » (X plafond), même sans X.
          const plancherSeul = id === "forge" && (keywordMinX[id] ?? 1) > 1;
          if (!mode && x == null && !grantScope && !alea && !plancherSeul) return null;
          const plancher = plancherSeul ? (x != null ? Math.min(keywordMinX[id], x) : keywordMinX[id])
            : alea && x != null && (keywordMinX[id] ?? 1) > 1 ? Math.min(keywordMinX[id], x) : undefined;
          return { id: id as Keyword, ...(mode ? { mode } : {}), ...(x != null ? { x } : {}), ...(grantScope ? { grantScope } : {}), ...(alea ? { randomX: true } : {}), ...(plancher != null && plancher > 1 ? { minX: plancher } : {}) };
        })
        // SINGULIER : la condition s'ajoute à l'instance — et CRÉE l'instance
        // d'un mot-clé qui n'aurait sinon rien eu à stocker (même contrat que
        // buildKeywordInstances côté forge).
        // PORTÉE « toutes » (unité, capacité ciblée) : même contrat que
        // buildKeywordInstances — crée l'instance au besoin.
        .map((inst, i): KeywordInstance | null => {
          const id = activeKeywords[i];
          const scope = isSpellCard ? undefined : porteeValide(keywordTargetScope[id], creatureScopes(id));
          if (scope) return { ...(inst ?? { id: id as Keyword }), targetScope: scope };
          // Renforcement / Discipline donnés à elle-même (la portée prime).
          if (!isSpellCard && BONUS_BENEFICIAIRE_FORGE.has(id) && keywordRecipient[id] === "self") return { ...(inst ?? { id: id as Keyword }), recipient: "self" };
          return inst;
        })
        // Don d'une action : déclencheur conféré (crée l'instance au besoin).
        .map((inst, i): KeywordInstance | null => {
          const id = activeKeywords[i];
          const gm = isSpellCard ? keywordGrantMode[id] : undefined;
          if (!gm || !grantModesFor(id).includes(gm)) return inst;
          return { ...(inst ?? { id: id as Keyword }), grantMode: gm };
        })
        .map((inst, i): KeywordInstance | null => {
          const id = activeKeywords[i];
          if (keywordSingulier[id] !== true) return inst;
          return { ...(inst ?? { id: id as Keyword }), singulier: true };
        })
        // RETARD X : le nombre de tours voyage avec le mode "delay".
        .map((inst, i): KeywordInstance | null => {
          const id = activeKeywords[i];
          if (isSpellCard || keywordModes[id] !== "delay") return inst;
          return { ...(inst ?? { id: id as Keyword }), mode: "delay", delay: clampRetard(keywordDelay[id] ?? 1) };
        })
        .filter((k): k is KeywordInstance => k !== null);

      const cardData = {
        name: editFields.name,
        mana_cost: editFields.mana_cost,
        card_type: editFields.card_type,
        attack: porteStats ? editFields.attack : null,
        health: porteStats ? editFields.health : null,
        effect_text: effectTextFull || null,
        flavor_text: editFields.flavor_text || null,
        illustration_prompt: editFields.illustration_prompt || null,
        style_guide_id: (editFields.style_guide_id as number | null) ?? null,
        keywords: editFields.keywords || [],
        keyword_instances: keywordInstances.length > 0 ? keywordInstances : null,
        spell_keywords: (editFields.spell_keywords as SpellKeywordInstance[])?.length ? editFields.spell_keywords : null,
        spell_effects: editFields.spell_effects || null,
        alliance: editFields.alliance || null,
        race: editFields.race || null,
        // Une seconde race sans principale (ou identique) n'a pas de sens.
        race2: editFields.race && editFields.race2 !== editFields.race ? (editFields.race2 || null) : null,
        faction: editFields.faction || null,
        // Unités seulement ; le serveur revalide l'appartenance à la faction.
        clan: editFields.card_type === "creature" && isClanOfFaction(editFields.faction as string, editFields.clan as string) ? editFields.clan : null,
        rarity: editFields.rarity || null,
        card_alignment: alignementAEnregistrer(editFields.alliance as string, editFields.card_alignment as string),
        convocation_token_id: editFields.convocation_token_id ?? null,
        convocation_tokens: (editFields.convocation_tokens as unknown[])?.length ? editFields.convocation_tokens : null,
        lycanthropie_token_id: editFields.lycanthropie_token_id ?? null,
        entraide_race: activeKeywords.includes("entraide") ? (editFields.entraide_race || null) : null,
        set_id: editFields.set_id || null,
        discoverable: editFields.discoverable ?? true,
        deckable: (editFields.deckable as boolean | null | undefined) ?? true,
        card_year: editFields.card_year || null,
        card_month: editFields.card_month || null,
        life_cost: (editFields.life_cost as number) || 0,
        discard_cost: (editFields.discard_cost as number) || 0,
        sacrifice_cost: (editFields.sacrifice_cost as number) || 0,
        exile_cost: (editFields.exile_cost as number) || 0,
        topdeck_cost: (editFields.topdeck_cost as number) || 0,
        retreat_cost: (editFields.retreat_cost as number) || 0,
        eveil_cost: (editFields.eveil_cost as number) || 0,
        // Réservé aux objets : `null` ailleurs, comme l'écrit la forge.
        equip_cost: editFields.card_type === "item" ? ((editFields.equip_cost as number) || 0) : null,
      };

      const body: Record<string, unknown> = { card: cardData, updateId: selectedCard.id, composed_capabilities: composedCaps };
      if (newImageFile) {
        body.imageBase64 = newImageFile.base64;
        body.imageMimeType = newImageFile.mimeType;
        body.imageModel = newImageFile.model ?? null;
      }
      if (sfxPlayFile) {
        body.sfxPlayBase64 = sfxPlayFile.base64;
        body.sfxPlayMimeType = sfxPlayFile.mimeType;
      } else if (clearSfxPlay) {
        body.clearSfxPlay = true;
      }

      const res = await fetch("/api/cards/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);

      // Nom, coût ou stats ont pu changer : le sélecteur de Compagnons affiche
      // ces valeurs dans ses étiquettes, son cache doit repartir de zéro.
      invalidateLinkedCardsCatalog();
      setSaveResult({ ok: true, msg: "Carte mise à jour" });
      setNewImageFile(null);
      setNewImagePreview(null);
      setSfxPlayFile(null);
      setClearSfxPlay(false);
    } catch (err) {
      setSaveResult({ ok: false, msg: err instanceof Error ? err.message : "Erreur" });
      setSaving(false);
      return;
    }
    // Refresh cards in a separate try so a failed list-refresh (e.g.
    // oversized GET response) doesn't get reported as a save failure —
    // the save above already succeeded.
    try {
      const cardsRes = await fetch("/api/cards/save");
      const cardsData = await cardsRes.json();
      if (Array.isArray(cardsData)) {
        setCards(cardsData);
        const updated = cardsData.find((c: DbCard) => c.id === selectedCard.id);
        if (updated) setSelectedCard(updated);
      }
    } catch (err) {
      console.warn("[card-save] refresh failed after successful save:", err);
    }
    setSaving(false);
  }, [selectedCard, editFields, porteStats, newImageFile, sfxPlayFile, clearSfxPlay, keywordXValues, posY, positionExigee, keywordModes, keywordSingulier, keywordDelay, keywordRandomX, keywordMinX, keywordGrantScope, keywordGrantMode, keywordTargetScope, keywordRecipient, neutraliseAbilityId, rfY, dscY, usY, afY, dcY, dcRandomY, fdaY, ssY, purY, foY, invY, inventionPart, invocCosts, invocRace, invocAlliance, invocFaction, compagnonsCardIds, tuteurCardIds, transformationCardIds, composedCaps]);

  // Delete
  const handleDelete = useCallback(async (id: number) => {
    try {
      const res = await fetch("/api/cards/save", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setCards(prev => prev.filter(c => c.id !== id));
      if (selectedCard?.id === id) {
        setSelectedCard(null);
        setEditFields({});
      }
      setDeleteConfirmId(null);
      // Une carte supprimée ne doit plus être proposée comme Compagnon.
      invalidateLinkedCardsCatalog();
      setSaveResult({ ok: true, msg: "Carte supprimée" });
    } catch (err) {
      setSaveResult({ ok: false, msg: err instanceof Error ? err.message : "Erreur suppression" });
    }
  }, [selectedCard]);

  // Generate prints for a single card. Persist the current edit state
  // first (year / month / rarity etc.) — otherwise the generate API
  // reads stale DB values and bails out with "cette carte n'a pas
  // d'année définie" even when the admin just typed the year in the
  // form.
  const handleGeneratePrints = useCallback(async (cardId: number) => {
    setGeneratingPrints(true);
    setPrintsResult(null);
    try {
      // Lightweight pre-save: we only push the print-relevant fields so
      // we don't trip handleSave's validation gates (convocation token
      // requirements, entraide race, etc.) that may not be relevant
      // when the admin's only goal is to set a card_year.
      const preSaveBody = {
        card: {
          card_year: editFields.card_year || null,
          card_month: editFields.card_month || null,
          rarity: editFields.rarity || null,
          set_id: editFields.set_id || null,
          discoverable: editFields.discoverable ?? true,
          deckable: (editFields.deckable as boolean | null | undefined) ?? true,
        },
        updateId: cardId,
        partial: true,
      };
      const saveRes = await fetch("/api/cards/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(preSaveBody),
      });
      if (!saveRes.ok) {
        const saveData = await saveRes.json();
        throw new Error(saveData.error || `Erreur sauvegarde ${saveRes.status}`);
      }

      const res = await fetch("/api/card-prints/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cardId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setPrintsResult({ ok: true, msg: data.message });
    } catch (err) {
      setPrintsResult({ ok: false, msg: err instanceof Error ? err.message : "Erreur" });
    }
    setGeneratingPrints(false);
  }, [editFields]);

  // Batch generate prints for all eligible cards
  const handleBatchGeneratePrints = useCallback(async () => {
    setGeneratingPrints(true);
    setPrintsResult(null);
    try {
      const res = await fetch("/api/card-prints/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ batch: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setPrintsResult({ ok: true, msg: data.message });
    } catch (err) {
      setPrintsResult({ ok: false, msg: err instanceof Error ? err.message : "Erreur" });
    }
    setGeneratingPrints(false);
  }, []);

  const handleSfxPlayChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    // `currentTarget` est nul après le premier await : on capture l'input
    // avant toute lecture asynchrone (même précaution que HeroManager).
    const input = e.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { setSaveResult({ ok: false, msg: "Son trop volumineux (max 5 Mo)" }); return; }
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      setSfxPlayFile({ base64: result.split(",")[1], mimeType: file.type || "audio/mpeg", name: file.name });
      setClearSfxPlay(false);
    };
    reader.readAsDataURL(file);
  };

  // Aperçu d'un son : celui déjà enregistré (URL) ou celui qu'on vient de
  // choisir (data URL reconstruite depuis le base64).
  const ecouter = (src: string) => {
    const audio = new Audio(src);
    audio.play().catch(() => { /* lecture refusée sans geste utilisateur : rien à faire */ });
  };

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      setNewImageFile({ base64: result.split(",")[1], mimeType: file.type });
      setNewImagePreview(result);
    };
    reader.readAsDataURL(file);
  };

  // Régénère le prompt d'illustration depuis les métadonnées de la carte
  // (même route IA que la forge de création).
  const handleGeneratePrompt = useCallback(async () => {
    if (!selectedCard) return;
    setGeneratingPrompt(true);
    setSaveResult(null);
    try {
      const type = (editFields.card_type as string) || "creature";
      const kwIds = (editFields.keywords as string[]) ?? [];
      const stats = {
        attack: type !== "spell" ? (editFields.attack ?? null) : null,
        defense: type !== "spell" ? (editFields.health ?? null) : null,
        power: null,
        mana: editFields.mana_cost ?? 0,
        keywords: kwIds.map((k) => KEYWORD_LABELS[k as Keyword] ?? k),
      };
      const res = await fetch("/api/cards/generate-text", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          allianceId: editFields.alliance || null,
          type,
          rarityId: editFields.rarity || null,
          stats,
          raceId: editFields.race || undefined,
          factionId: editFields.faction || undefined,
          existingName: editFields.name || undefined,
          existingAbility: editFields.effect_text || undefined,
          styleGuideId: (editFields.style_guide_id as number | null) ?? undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Erreur ${res.status}`);
      if (data.illustrationPrompt) {
        setEditFields((f) => ({ ...f, illustration_prompt: data.illustrationPrompt, style_guide_id: typeof data.styleGuideId === "number" ? data.styleGuideId : null }));
        setSaveResult({ ok: true, msg: "Prompt régénéré" });
      }
    } catch (err) {
      setSaveResult({ ok: false, msg: err instanceof Error ? err.message : "Erreur prompt" });
    }
    setGeneratingPrompt(false);
  }, [selectedCard, editFields]);

  // Génère une nouvelle image depuis le prompt courant. L'image obtenue devient
  // `newImageFile` : elle est prévisualisée puis uploadée au clic sur Sauvegarder.
  const handleGenerateImage = useCallback(async () => {
    const prompt = ((editFields.illustration_prompt as string) || "").trim();
    if (!prompt) {
      setSaveResult({ ok: false, msg: "Renseigne d'abord un prompt d'illustration." });
      return;
    }
    setGeneratingImage(true);
    setSaveResult(null);
    try {
      const res = await fetch("/api/cards/generate-image", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // Même format que la forge : l'illustration d'une carte est verticale.
        body: JSON.stringify({ prompt, aspectRatio: "3:4", illustrationCarte: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Erreur ${res.status}`);
      setNewImageFile({ base64: data.imageBase64, mimeType: data.mimeType, model: data.model });
      setNewImagePreview(`data:${data.mimeType};base64,${data.imageBase64}`);
      setSaveResult({ ok: true, msg: "Image générée — sauvegarde pour l'enregistrer." });
    } catch (err) {
      setSaveResult({ ok: false, msg: err instanceof Error ? err.message : "Erreur image" });
    }
    setGeneratingImage(false);
  }, [editFields]);

  const clearFilters = () => {
    setSearch(""); setManaCostFilter(null); setTypeFilter(null); setKeywordFilter(null);
    setAllianceFilter(null); setRarityFilter(null); setRaceFilter(null); setFactionFilter(null);
    setAlignmentFilter(null);
    setFilterSet(""); setFilterYear(""); setFilterMonth(""); setStatusFilter(null);
    setIncoherentesSeules(false);
  };

  // Applique le statut choisi. Une EXCLUSION demande une confirmation qui
  // affiche ce qu'elle touche (1er clic : comptage, 2e clic : application).
  const applyStatus = async (confirmed = false) => {
    if (!selectedCard) return;
    setStatusSaving(true);
    try {
      if (statusDraft === "excluded" && cardStatusOf(selectedCard) !== "excluded" && !confirmed) {
        const r = await fetch(`/api/cards/status-impact?id=${selectedCard.id}`);
        const d = await r.json();
        if (!r.ok) throw new Error(d.error);
        setStatusImpact(d);
        return;
      }
      const res = await fetch("/api/cards/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          card: { status: statusDraft, status_reason: statusReasonDraft.trim() || null },
          updateId: selectedCard.id,
          partial: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      const maj = { ...selectedCard, status: statusDraft, status_reason: statusReasonDraft.trim() || null };
      setSelectedCard(maj);
      setCards(prev => prev.map(c => (c.id === maj.id ? maj : c)));
      setStatusImpact(null);
      setSaveResult({ ok: true, msg: `Statut : ${STATUS_LABELS[statusDraft]}` });
    } catch (err) {
      setSaveResult({ ok: false, msg: err instanceof Error ? err.message : "Erreur statut" });
    } finally {
      setStatusSaving(false);
    }
  };

  // Cartes LIÉES (Compagnons, Tuteur, Transformation, Invocation désignée)
  // encore en brouillon : elles fonctionneront en jeu (elles suivent leur
  // mère), mais une carte publiée qui pointe vers un brouillon est le plus
  // souvent un oubli de publication.
  const linkedDrafts = useMemo(() => {
    if (!selectedCard) return [];
    const ids = new Set<number>();
    for (const inst of selectedCard.keyword_instances ?? []) for (const id of inst.linkedCardIds ?? []) ids.add(id);
    for (const sk of (selectedCard.spell_keywords ?? []) as SpellKeywordInstance[]) for (const id of sk.linkedCardIds ?? []) ids.add(id);
    for (const cap of (selectedCard.capabilities ?? []) as Capability[]) {
      for (const id of cap.linkedCardIds ?? []) ids.add(id);
      for (const id of designatedCardIds(cap.composed)) ids.add(id);
    }
    return cards.filter(c => ids.has(c.id) && cardStatusOf(c) === "draft");
  }, [selectedCard, cards]);

  if (loading) {
    return <div style={{ padding: 40, textAlign: "center", color: "#888", fontFamily: "'Cinzel',serif" }}>Chargement...</div>;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: "#f5f5f5" }}>
      {/* ── FILTER BAR ── */}
      <div style={{ padding: "12px 16px", background: "#fff", borderBottom: "1px solid #e0e0e0", display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
        {/* Search */}
        <input
          type="text" placeholder="Rechercher..." value={search} onChange={e => setSearch(e.target.value)}
          style={{ ...S.input, width: 160, flex: "none" }}
        />

        {/* Mana */}
        <div style={{ display: "flex", gap: 2 }}>
          {Array.from({ length: 11 }, (_, i) => (
            <button key={i} onClick={() => setManaCostFilter(manaCostFilter === i ? null : i)} style={S.manaBtn(manaCostFilter === i)}>{i}</button>
          ))}
        </div>

        {/* Type */}
        <div style={{ display: "flex", gap: 3 }}>
          {(["creature", "spell", "item"] as const).map(t => (
            <button key={t} onClick={() => setTypeFilter(typeFilter === t ? null : t)} style={S.filterBtn(typeFilter === t)}>
              {LIBELLE_TYPE[t]}
            </button>
          ))}
        </div>

        {/* Keyword */}
        <select value={keywordFilter || ""} onChange={e => setKeywordFilter(e.target.value || null)} style={{ ...S.select, width: 130 }}>
          <option value="">Mot-clé...</option>
          {FILTER_KEYWORDS.map(({ id, label }) => (
            <option key={id} value={id}>{label}</option>
          ))}
        </select>

        {/* Alliance */}
        <select value={allianceFilter || ""} onChange={e => { setAllianceFilter(e.target.value || null); setFactionFilter(null); }} style={{ ...S.select, width: 110 }}>
          <option value="">Alliance...</option>
          {alliances.map(f => <option key={f} value={f}>{getAllianceDisplayName(f)}</option>)}
        </select>

        {/* Race */}
        <select value={raceFilter || ""} onChange={e => setRaceFilter(e.target.value || null)} style={{ ...S.select, width: 110 }}>
          <option value="">Race...</option>
          {races.map(r => <option key={r} value={r}>{r}</option>)}
        </select>

        {/* Faction */}
        <select value={factionFilter || ""} onChange={e => setFactionFilter(e.target.value || null)} style={{ ...S.select, width: 110 }}>
          <option value="">Faction...</option>
          <option value={NO_FACTION_KEY}>Sans faction</option>
          {factions.map(c => <option key={c} value={c}>{c}</option>)}
        </select>

        {/* Filtre clan — les clans de la faction choisie, sinon tous, par faction. */}
        <select value={clanFilter || ""} onChange={e => setClanFilter(e.target.value || null)} style={{ ...S.select, width: 110 }}>
          <option value="">Clan...</option>
          <ClanOptions faction={factionFilter === NO_FACTION_KEY ? null : factionFilter} factions={factionFilter === NO_FACTION_KEY ? [] : factions} clanTitle={getClanPresentation} />
        </select>

        {/* Alignement — dérivé de l'alliance, pas d'une colonne. */}
        <select value={alignmentFilter || ""} onChange={e => setAlignmentFilter(e.target.value || null)} style={{ ...S.select, width: 110 }}>
          <option value="">Alignement...</option>
          {ALIGNMENT_FILTERS.map(a => <option key={a.value} value={a.value}>{a.label}</option>)}
        </select>

        {/* Tri */}
        <select value={sortMode} onChange={e => setSortMode(e.target.value as typeof sortMode)} style={{ ...S.select, width: 170 }} title="Écart au barème en mana équivalent : points utilisés − budget">
          <option value="cout">Tri : coût</option>
          <option value="recent">Tri : plus récentes</option>
          <option value="ecart_desc">Tri : au-dessus du barème</option>
          <option value="ecart_asc">Tri : en dessous du barème</option>
          <option value="coherence">Tri : moins cohérentes d&apos;abord</option>
        </select>
        <button onClick={() => setIncoherentesSeules((v) => !v)} style={S.filterBtn(incoherentesSeules)}
          title="Unités dont les capacités jurent avec la race : interdites, obligatoires manquantes ou majorité hors profil">
          ⚠ Incohérentes
        </button>

        {/* Statut de cycle de vie */}
        <select value={statusFilter || ""} onChange={e => setStatusFilter((e.target.value || null) as CardStatus | null)} style={{ ...S.select, width: 110 }}>
          <option value="">Statut...</option>
          {CARD_STATUSES.map(st => <option key={st} value={st}>{STATUS_LABELS[st]}</option>)}
        </select>

        {/* Set */}
        <select value={filterSet} onChange={e => setFilterSet(e.target.value)} style={{ ...S.select, width: 110 }}>
          <option value="">Set...</option>
          {sets.map(s => <option key={s.id} value={s.id}>{s.icon} {s.name}</option>)}
        </select>

        {/* Year */}
        <select value={filterYear} onChange={e => setFilterYear(e.target.value)} style={{ ...S.select, width: 80 }}>
          <option value="">Année...</option>
          {years.map(y => <option key={y} value={y}>{y}</option>)}
        </select>

        {/* Month */}
        <select value={filterMonth} onChange={e => setFilterMonth(e.target.value)} style={{ ...S.select, width: 70 }}>
          <option value="">Mois...</option>
          {Array.from({ length: 12 }, (_, i) => i + 1).map(m => (
            <option key={m} value={m}>{String(m).padStart(2, "0")}</option>
          ))}
        </select>

        {/* Rarity */}
        <div style={{ display: "flex", gap: 3 }}>
          {RARITIES.map(r => (
            <button key={r} onClick={() => setRarityFilter(rarityFilter === r ? null : r)} style={S.filterBtn(rarityFilter === r)}>
              {r}
            </button>
          ))}
        </div>

        {/* View toggle + clear + count */}
        <div style={{ display: "flex", gap: 6, alignItems: "center", marginLeft: "auto" }}>
          <span style={{ fontSize: 10, color: "#888", fontFamily: "'Cinzel',serif" }}>{filteredCards.length} cartes</span>
          <button onClick={() => setViewMode(viewMode === "grid" ? "list" : "grid")} style={S.filterBtn(false)}>
            {viewMode === "grid" ? "Liste" : "Grille"}
          </button>
          <button onClick={clearFilters} style={S.filterBtn(false)}>Reset</button>
          <button onClick={handleBatchGeneratePrints} disabled={generatingPrints} style={{ ...S.filterBtn(false), background: "#e8f5e9", borderColor: "#a5d6a7", color: "#2e7d32", opacity: generatingPrints ? 0.5 : 1 }}>
            {generatingPrints ? "..." : "Générer exemplaires manquants"}
          </button>
          {printsResult && !selectedCard && (
            <span style={{ fontSize: 9, color: printsResult.ok ? "#2e7d32" : "#c62828", fontFamily: "'Cinzel',serif" }}>{printsResult.msg}</span>
          )}
        </div>
      </div>

      {/* ── MAIN AREA ── */}
      <div style={{ flex: 1, minHeight: 0, display: "flex", overflow: "hidden" }}>
        {/* Card list/grid.
            GRILLE VIRTUALISÉE : le catalogue compte ~2 600 cartes, et la grille
            les rendait TOUTES en `GameCard` complètes (écus en clip-path +
            drop-shadow, SVG à dégradés, container queries, overlay avec
            backdrop-filter) — un iPad mettait une minute à répondre. Désormais
            seules les rangées visibles (+ marge) existent dans le DOM, en
            vignettes allégées ; la carte SÉLECTIONNÉE seule reçoit le rendu
            complet. La liste (tableau) garde son défilement natif. */}
        <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: "flex", flexDirection: "column" }}>
          <style>{`
            .am-forge-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 12px; padding: 16px; }
            .am-forge-grid-item { display: flex; align-items: flex-start; }
          `}</style>
          {viewMode === "grid" ? (
            <VirtuosoGrid
              style={{ flex: 1, minHeight: 0, WebkitOverflowScrolling: "touch", overscrollBehavior: "contain" }}
              data={filteredCards}
              overscan={{ main: 600, reverse: 300 }}
              computeItemKey={(_, card) => card.id}
              listClassName="am-forge-grid"
              itemClassName="am-forge-grid-item"
              itemContent={(_, card) => (
                <div style={{ position: "relative" }}>
                {cardStatusOf(card) !== "playable" && (
                  <CardStatusBadge overlay card={card} style={{ position: "absolute", top: "16%", left: 6, zIndex: 2 }} />
                )}
                <PastilleAudit audit={audits.get(card.id)} style={{ position: "absolute", top: "16%", right: 8, zIndex: 2 }} />
                {selectedCard?.id === card.id ? (
                  <div onClick={() => selectCard(card)} style={{ cursor: "pointer" }}>
                    <GameCard
                      card={card as unknown as Card}
                      size="sm"
                      selected
                      tokens={tokenTemplates}
                    />
                  </div>
                ) : (
                  <CardThumb card={card as unknown as Card} onClick={() => selectCard(card)} />
                )}
                </div>
              )}
            />
          ) : (
          <div style={{ flex: 1, minHeight: 0, overflow: "auto", padding: 16, WebkitOverflowScrolling: "touch" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11, fontFamily: "'Crimson Text',serif" }}>
              <thead>
                <tr style={{ borderBottom: "2px solid #e0e0e0", textAlign: "left" }}>
                  <th style={{ padding: "6px 8px", fontFamily: "'Cinzel',serif", fontSize: 9, color: "#888" }}>Nom</th>
                  <th style={{ padding: "6px 8px", fontFamily: "'Cinzel',serif", fontSize: 9, color: "#888", width: 40 }}>Mana</th>
                  <th style={{ padding: "6px 8px", fontFamily: "'Cinzel',serif", fontSize: 9, color: "#888", width: 50 }}>Type</th>
                  <th style={{ padding: "6px 8px", fontFamily: "'Cinzel',serif", fontSize: 9, color: "#888", width: 50 }}>ATK/DEF</th>
                  <th style={{ padding: "6px 8px", fontFamily: "'Cinzel',serif", fontSize: 9, color: "#888" }}>Alliance</th>
                  <th style={{ padding: "6px 8px", fontFamily: "'Cinzel',serif", fontSize: 9, color: "#888" }}>Race</th>
                  <th style={{ padding: "6px 8px", fontFamily: "'Cinzel',serif", fontSize: 9, color: "#888" }}>Rareté</th>
                  <th style={{ padding: "6px 8px", fontFamily: "'Cinzel',serif", fontSize: 9, color: "#888", width: 60 }} title="Points utilisés / budget, selon le barème calibré">Budget</th>
                </tr>
              </thead>
              <tbody>
                {filteredCards.map(card => (
                  <tr
                    key={card.id}
                    onClick={() => selectCard(card)}
                    style={{
                      cursor: "pointer",
                      background: selectedCard?.id === card.id ? "#e3f2fd" : "transparent",
                      borderBottom: "1px solid #f0f0f0",
                    }}
                    onMouseEnter={e => { if (selectedCard?.id !== card.id) (e.currentTarget.style.background = "#fafafa"); }}
                    onMouseLeave={e => { if (selectedCard?.id !== card.id) (e.currentTarget.style.background = "transparent"); }}
                  >
                    <td style={{ padding: "6px 8px", fontWeight: 600 }}>{card.name} <CardStatusBadge card={card} /> <PastilleAudit audit={audits.get(card.id)} /></td>
                    <td style={{ padding: "6px 8px", color: "#4a90d9" }}>{card.mana_cost}</td>
                    <td style={{ padding: "6px 8px" }}>{LIBELLE_TYPE[card.card_type] ?? card.card_type}</td>
                    <td style={{ padding: "6px 8px" }}>{card.card_type === "spell" ? "—" : card.card_type === "item" ? `+${card.attack ?? 0}/+${card.health ?? 0}` : `${card.attack}/${card.health}`}</td>
                    <td style={{ padding: "6px 8px" }}>{card.alliance ? getAllianceDisplayName(card.alliance) : "—"}</td>
                    <td style={{ padding: "6px 8px" }}>{formatRaces(card) || "—"}</td>
                    <td style={{ padding: "6px 8px" }}>{card.rarity || "—"}</td>
                    {(() => {
                      const r = scoreCarte(getBareme(), card as unknown as CarteNotee).ratio;
                      const e = ecartBareme.get(card.id) ?? 0;
                      return (
                        <td style={{ padding: "6px 8px", fontWeight: 700, color: couleurBudget(r), whiteSpace: "nowrap" }}
                          title="Points / budget · écart en mana équivalent">
                          {card.mana_cost > 0 ? `${Math.round(r * 100)} %` : "—"} · {e >= 0 ? "+" : ""}{e.toFixed(1)}
                        </td>
                      );
                    })()}
                  </tr>
                ))}
              </tbody>
            </table>
            {filteredCards.length === 0 && (
              <div style={{ textAlign: "center", color: "#aaa", padding: 40, fontFamily: "'Cinzel',serif", fontSize: 12 }}>
                Aucune carte trouvée
              </div>
            )}
          </div>
          )}
          {viewMode === "grid" && filteredCards.length === 0 && (
            <div style={{ textAlign: "center", color: "#aaa", padding: 40, fontFamily: "'Cinzel',serif", fontSize: 12 }}>
              Aucune carte trouvée
            </div>
          )}
        </div>

        {/* ── EDIT PANEL ── */}
        {selectedCard && (
          <div style={{ width: "clamp(320px, 40vw, 620px)", borderLeft: "1px solid #e0e0e0", background: "#fff", overflow: "auto", WebkitOverflowScrolling: "touch", padding: "16px 14px", flexShrink: 0 }}>
            {/* Image preview. A freshly-picked upload (newImagePreview) is a
                local blob/data URL → render it raw (next/image can't optimise
                those). The saved illustration is a remote Supabase URL → run it
                through next/image so the panel fetches a ~320px-wide variant
                (q75) instead of the full-resolution original, which was the
                main source of slowness when selecting cards in this tab. */}
            {(newImagePreview || selectedCard.image_url) && (
              <div style={{ marginBottom: 12, borderRadius: 6, overflow: "hidden", border: "1px solid #e0e0e0", position: "relative", height: 160 }}>
                {newImagePreview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={newImagePreview} alt="" style={{ width: "100%", height: 160, objectFit: "cover", display: "block" }} />
                ) : (
                  <Image src={selectedCard.image_url!} alt="" fill sizes="320px" quality={75} style={{ objectFit: "cover" }} />
                )}
              </div>
            )}

            {/* Image upload + génération IA */}
            <div style={{ marginBottom: 12 }}>
              <div style={S.label}>Image</div>
              <input type="file" accept="image/*" onChange={handleImageChange} style={{ fontSize: 10, width: "100%" }} />
              <button
                onClick={handleGenerateImage}
                disabled={generatingImage || !((editFields.illustration_prompt as string) || "").trim()}
                style={{ ...S.btn("#7b3fb0"), marginTop: 6, width: "100%", opacity: generatingImage || !((editFields.illustration_prompt as string) || "").trim() ? 0.5 : 1 }}
              >
                {generatingImage ? "Génération…" : "🎨 Générer l'image depuis le prompt"}
              </button>
            </div>

            {/* Bruitage d'entrée en jeu — créatures seulement : côté sort le
                moteur joue `spell_cast`, cette colonne n'y sert pas. Le son
                générique de pose reste le repli (cf. onPlaySfxChain). */}
            {editFields.card_type === "creature" && (() => {
              const sonActuel = !clearSfxPlay && !sfxPlayFile ? (selectedCard.sfx_play_url ?? null) : null;
              return (
                <div style={{ marginBottom: 12 }}>
                  <div style={S.label}>Bruitage d&apos;entrée en jeu</div>
                  <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                    <label style={{ ...S.btn("#333"), cursor: "pointer" }}>
                      {sonActuel || sfxPlayFile ? "Remplacer" : "Choisir un son"}
                      <input type="file" accept="audio/*" style={{ display: "none" }} onChange={handleSfxPlayChange} />
                    </label>
                    {sonActuel && (
                      <>
                        <button type="button" onClick={() => ecouter(sonActuel)} style={S.btn("#4a90d9")}>▶ Écouter</button>
                        <button type="button" onClick={() => setClearSfxPlay(true)} style={S.btn("#e74c3c")}>Retirer</button>
                      </>
                    )}
                    {sfxPlayFile && (
                      <>
                        <button type="button" onClick={() => ecouter(`data:${sfxPlayFile.mimeType};base64,${sfxPlayFile.base64}`)} style={S.btn("#4a90d9")}>▶ Écouter</button>
                        <span style={{ fontSize: 10, color: "#666", fontFamily: "'Crimson Text',serif" }}>{sfxPlayFile.name}</span>
                        <button type="button" onClick={() => setSfxPlayFile(null)} style={S.btn("#e74c3c")}>Annuler</button>
                      </>
                    )}
                  </div>
                  <div style={{ fontSize: 9, color: "#999", fontStyle: "italic", fontFamily: "'Crimson Text',serif", marginTop: 4 }}>
                    {clearSfxPlay
                      ? "Le son sera retiré à l'enregistrement : la créature reprendra le bruitage générique de pose."
                      : sfxPlayFile
                        ? "Nouveau son : il remplacera le bruitage générique de pose à l'enregistrement."
                        : sonActuel
                          ? "Son propre en place : il remplace le bruitage générique de pose."
                          : "Sans son propre, la créature joue le bruitage générique de pose."}
                    {clearSfxPlay && (
                      <button type="button" onClick={() => setClearSfxPlay(false)} style={{ ...S.btn("#888"), marginLeft: 6, padding: "2px 8px" }}>Garder</button>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* Name */}
            <div style={{ marginBottom: 8 }}>
              <div style={S.label}>Nom</div>
              <input type="text" value={(editFields.name as string) || ""} onChange={e => updateField("name", e.target.value)} style={S.input} />
            </div>

            {/* Type */}
            <div style={{ marginBottom: 8 }}>
              <div style={S.label}>Type</div>
              <div style={{ display: "flex", gap: 4 }}>
                {(["creature", "spell", "item"] as const).filter(t => editFields.alliance !== ALLIANCE_UNIVERSELLE || t !== "creature").map(t => (
                  <button key={t} onClick={() => updateField("card_type", t)} style={S.filterBtn(editFields.card_type === t)}>
                    {LIBELLE_TYPE[t]}
                  </button>
                ))}
              </div>
            </div>

            {/* Mana / ATK / DEF */}
            <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
              <div style={{ flex: 1 }}>
                <div style={S.label}>Mana</div>
                <input type="number" min={0} max={10} value={(editFields.mana_cost as number) ?? 0} onChange={e => updateField("mana_cost", parseInt(e.target.value) || 0)} style={S.input} />
              </div>
              {porteStats && (
                <>
                  <div style={{ flex: 1 }}>
                    <div style={S.label}>{editFields.card_type === "item" ? "Bonus ATK" : "ATK"}</div>
                    <input type="number" min={0} value={(editFields.attack as number) ?? 0} onChange={e => updateField("attack", parseInt(e.target.value) || 0)} style={S.input} />
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={S.label}>{editFields.card_type === "item" ? "Bonus DEF" : "DEF"}</div>
                    <input type="number" min={0} value={(editFields.health as number) ?? 0} onChange={e => updateField("health", parseInt(e.target.value) || 0)} style={S.input} />
                  </div>
                </>
              )}
              {/* ÉQUIPEMENT — objets seulement, plafonné à 10 comme le mana
                  (c'est un coût de MANA, payé à chaque équipement). */}
              {editFields.card_type === "item" && (
                <div style={{ flex: 1 }}>
                  <div style={{ ...S.label, color: OBJET_TEINTE }} title="Coût en mana pour équiper l'objet sur une créature alliée. Payé à CHAQUE équipement, déplacement compris. 0 = gratuit.">{OBJET_GLYPHE} Équip.</div>
                  <input type="number" min={0} max={10} value={(editFields.equip_cost as number) ?? 0} onChange={e => updateField("equip_cost", Math.max(0, Math.min(10, parseInt(e.target.value) || 0)))} style={S.input} />
                </div>
              )}
            </div>

            {/* Coûts additionnels (cumulables avec mana_cost) */}
            <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
              <div style={{ flex: 1 }}>
                <div style={S.label} title="Points de vie payés par le héros à l'invocation. La carte est non-jouable si la somme tomberait à 0 PV.">Coût ♥ Vie</div>
                <input type="number" min={0} max={20} value={(editFields.life_cost as number) ?? 0} onChange={e => updateField("life_cost", parseInt(e.target.value) || 0)} style={S.input} />
              </div>
              <div style={{ flex: 1 }}>
                <div style={S.label} title="Nombre de cartes que le joueur doit défausser de sa main pour jouer cette carte.">Coût 🃏 Discard</div>
                <input type="number" min={0} max={5} value={(editFields.discard_cost as number) ?? 0} onChange={e => updateField("discard_cost", parseInt(e.target.value) || 0)} style={S.input} />
              </div>
              <div style={{ flex: 1 }}>
                <div style={S.label} title="Nombre de créatures alliées que le joueur doit sacrifier pour jouer cette carte.">Coût ☠ Sacrifice</div>
                <input type="number" min={0} max={5} value={(editFields.sacrifice_cost as number) ?? 0} onChange={e => updateField("sacrifice_cost", parseInt(e.target.value) || 0)} style={S.input} />
              </div>
              <div style={{ flex: 1 }}>
                <div style={S.label} title="Nombre de cartes retirées du dessus du deck du joueur (exilées : elles ne vont PAS au cimetière et sont irrécupérables).">Coût <ExileGlyph size={11} color="#7f8fa6" /> Exil</div>
                <input type="number" min={0} max={5} value={(editFields.exile_cost as number) ?? 0} onChange={e => updateField("exile_cost", parseInt(e.target.value) || 0)} style={S.input} />
              </div>
              <div style={{ flex: 1 }}>
                <div style={S.label} title="REPLI : nombre de cartes que le joueur replace de sa main sur le DESSUS de son deck (elles ne vont pas au cimetière — il les repiochera). Coût de tempo, non réductible.">Coût <span style={{ color: REPLI_TEINTE }}>{REPLI_GLYPHE}</span> Repli</div>
                <input type="number" min={0} max={5} value={(editFields.topdeck_cost as number) ?? 0} onChange={e => updateField("topdeck_cost", parseInt(e.target.value) || 0)} style={S.input} />
              </div>
              <div style={{ flex: 1 }}>
                <div style={S.label} title="RETRAITE : nombre de créatures alliées que le joueur remonte du plateau vers sa main. Bonus permanents gardés, effets de retour déclenchés. Coût de tempo, non réductible.">Coût ⇧ Retraite</div>
                <input type="number" min={0} max={5} value={(editFields.retreat_cost as number) ?? 0} onChange={e => updateField("retreat_cost", parseInt(e.target.value) || 0)} style={S.input} />
              </div>
              <div style={{ flex: 1 }}>
                {/* Le seul coût ALTERNATIF de la rangée : il REMPLACE le coût en
                    mana au lieu de s'y ajouter. Plafond plus haut que ses
                    voisins (10, comme le mana) — c'est un coût de mana étalé. */}
                <div style={S.label} title="ÉVEIL : la carte peut être mise en éveil AU LIEU d'être jouée. Elle quitte la main avec ce nombre de points ; le joueur en paie 1 par mana à chacun de ses tours, et au dernier point elle entre en jeu comme depuis la main. Remplace le coût en mana, ne s'y ajoute pas. Non réductible.">Coût <span style={{ color: EVEIL_TEINTE }}>{EVEIL_GLYPHE}</span> Éveil</div>
                <input type="number" min={0} max={10} value={(editFields.eveil_cost as number) ?? 0} onChange={e => updateField("eveil_cost", parseInt(e.target.value) || 0)} style={S.input} />
              </div>
            </div>

            {/* Alliance */}
            <div style={{ marginBottom: 8 }}>
              <div style={S.label}>Alliance</div>
              <select value={(editFields.alliance as string) || ""} onChange={e => updateField("alliance", e.target.value || null)} style={S.select}>
                <option value="">—</option>
                {/* Universel toujours proposé, même sans carte en base (la liste
                    vient des alliances déjà portées par une carte). */}
                {[...new Set([...alliances, ALLIANCE_UNIVERSELLE])].map(f => <option key={f} value={f}>{getAllianceDisplayName(f)}</option>)}
              </select>
            </div>

            {/* Race + Faction */}
            <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
              <div style={{ flex: 1 }}>
                <div style={S.label}>Race</div>
                <select value={(editFields.race as string) || ""} onChange={e => updateField("race", e.target.value || null)} style={S.select}>
                  <option value="">—</option>
                  {editRaces.map(r => <option key={r} value={r}>{r}</option>)}
                </select>
              </div>
              <div style={{ flex: 1 }}>
                {/* Unité bi-race (ex. Elfes + Aigles Géants) : la seconde race
                    peut venir de n'importe quelle alliance. */}
                <div style={S.label} title="Unité bi-race : elle compte comme membre de ses deux races pour toutes les mécaniques de race (Loyauté, Sang mêlé…).">Race 2</div>
                <select value={(editFields.race2 as string) || ""} disabled={!editFields.race}
                  onChange={e => updateField("race2", e.target.value || null)}
                  style={{ ...S.select, ...(editFields.race ? {} : { opacity: 0.6, cursor: "not-allowed" }) }}>
                  <option value="">—</option>
                  {allRaces.filter(r => r !== editFields.race).map(r => <option key={r} value={r}>{r}</option>)}
                </select>
              </div>
              <div style={{ flex: 1 }}>
                <div style={S.label}>Faction</div>
                <select value={(editFields.faction as string) || ""} onChange={e => updateField("faction", e.target.value || null)} style={S.select}>
                  <option value="">—</option>
                  {editFactions.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              {/* Clan : troisième niveau, narratif, unités seulement. Aucune règle
                  ne le lit ; il sert au nom et à la ligne d'appartenance. */}
              {editFields.card_type === "creature" && getClansForFaction(editFields.faction as string).length > 0 && (
                <div style={{ flex: 1 }}>
                  <div style={S.label}>Clan</div>
                  <select value={(editFields.clan as string) || ""} onChange={e => updateField("clan", e.target.value || null)} style={S.select}>
                    <option value="">—</option>
                    {getClansForFaction(editFields.faction as string).map(c => (
                      <option key={c} value={c} title={getClanPresentation(c)}>{c}</option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {/* Rarity */}
            <div style={{ marginBottom: 8 }}>
              <div style={S.label}>Rareté</div>
              <select value={(editFields.rarity as string) || ""} onChange={e => updateField("rarity", e.target.value)} style={S.select}>
                {RARITIES.map(r => <option key={r} value={r}>{getRarityLabel(r)}</option>)}
              </select>
            </div>

            {/* Alignment */}
            <div style={{ marginBottom: 8 }}>
              <div style={S.label}>Alignement</div>
              {/* Mêmes ids que le moteur (ALIGNMENTS) : bon / neutre / maléfique.
                  « spéciale » est l'alignement de l'alliance Mercenaires, jamais
                  celui d'une carte — exclu. Les anciens ids `lumiere` / `tenebres`
                  ont été migrés en base vers bon / maléfique (2026-09-13).
                  Hors Mercenaires, l'alignement est CELUI DE LA ALLIANCE : champ
                  verrouillé, et la route d'enregistrement l'impose de toute façon. */}
              {(() => {
                const alliance = editFields.alliance as string;
                // Universel : jamais d'alignement — champ verrouillé lui aussi.
                const libre = ALLIANCES[alliance]?.alignment === "spéciale" && alliance !== ALLIANCE_UNIVERSELLE;
                const valeur = alignementAEnregistrer(alliance, editFields.card_alignment as string) ?? "neutre";
                return (<>
                  <select value={valeur} disabled={!libre} onChange={e => updateField("card_alignment", e.target.value)}
                    style={{ ...S.select, ...(libre ? {} : { opacity: 0.6, cursor: "not-allowed" }) }}>
                    {ALIGNMENTS.filter(a => a.id !== "spéciale").map(a => (
                      <option key={a.id} value={a.id}>{a.emoji} {a.label}</option>
                    ))}
                  </select>
                  {!libre && ALLIANCES[alliance] && <div style={{ fontSize: 9, color: "#888", marginTop: 2, fontStyle: "italic" }}>Fixé par l'alliance</div>}
                </>);
              })()}
            </div>

            {/* Set + Year + Month */}
            <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
              <div style={{ flex: 2 }}>
                <div style={S.label}>Set</div>
                <select value={(editFields.set_id as number) || ""} onChange={e => { const v = e.target.value ? parseInt(e.target.value) : null; updateField("set_id", v); if (v) { updateField("card_year", null); updateField("card_month", null); } }} style={S.select}>
                  <option value="">—</option>
                  {sets.map(s => <option key={s.id} value={s.id}>{s.icon} {s.name}</option>)}
                </select>
              </div>
              <div style={{ flex: 1 }}>
                <div style={S.label}>Année</div>
                <input type="number" value={(editFields.card_year as number) || ""} onChange={e => updateField("card_year", e.target.value ? parseInt(e.target.value) : null)} style={S.input} placeholder="2026" />
              </div>
              <div style={{ flex: 1 }}>
                <div style={S.label}>Mois</div>
                <input type="number" min={1} max={12} value={(editFields.card_month as number) || ""} onChange={e => updateField("card_month", e.target.value ? parseInt(e.target.value) : null)} style={S.input} />
              </div>
            </div>

            {/* Barème : score de la carte ENREGISTRÉE (les modifications en
                cours comptent après sauvegarde). */}
            <div style={{ marginBottom: 10 }}>
              <div style={{ ...S.label, marginBottom: 3 }}>Barème (carte enregistrée)</div>
              <BudgetGauge score={scoreCarte(getBareme(), selectedCard as unknown as CarteNotee)} />
              <BudgetDetail score={scoreCarte(getBareme(), selectedCard as unknown as CarteNotee)} />
            </div>

            {/* Audit race ↔ capacités (carte ENREGISTRÉE). */}
            {(() => {
              const a = audits.get(selectedCard.id);
              if (!a) return null;
              const typiques = capacitesTypiques(selectedCard as never);
              const ligne = (titre: string, l: string[], couleur: string) => l.length > 0 && (
                <div><span style={{ color: couleur, fontWeight: 700 }}>{titre} :</span> {l.join(", ")}</div>
              );
              return (
                <div style={{ marginBottom: 10, padding: 8, border: `1px solid ${a.niveau === "ok" ? "#2e7d32" : COULEUR_AUDIT[a.niveau]}`, borderRadius: 6, background: "#fff", fontSize: 11, lineHeight: 1.6 }}>
                  <div style={{ ...S.label, marginBottom: 3 }}>Cohérence avec la race — {a.note}/100</div>
                  {a.niveau === "ok" && <div style={{ color: "#2e7d32" }}>Capacités cohérentes avec {selectedCard.race ?? "l'alliance"}.</div>}
                  {ligne("Interdites", a.interdits, COULEUR_AUDIT.rouge)}
                  {ligne("Obligatoires manquantes", a.manquants, COULEUR_AUDIT.rouge)}
                  {ligne("Hors profil", a.horsProfil, COULEUR_AUDIT.orange)}
                  {a.niveau !== "ok" && typiques.length > 0 && <div style={{ color: "#666" }}>Typiques : {typiques.join(", ")}</div>}
                </div>
              );
            })()}

            {/* Statut de cycle de vie — enregistré à part (mise à jour partielle),
                pour que l'exclusion passe toujours par sa confirmation. */}
            <div style={{ marginBottom: 10, padding: 8, border: `1px solid ${CARD_STATUS_COLORS[cardStatusOf(selectedCard)]}`, borderRadius: 6, background: "#fff" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}>
                <div style={S.label}>Statut</div>
                <span style={{ fontSize: 9, color: "#888" }}>
                  actuel : <b style={{ color: CARD_STATUS_COLORS[cardStatusOf(selectedCard)] }}>{STATUS_LABELS[cardStatusOf(selectedCard)]}</b>
                  {selectedCard.status_changed_at && ` · depuis le ${new Date(selectedCard.status_changed_at).toLocaleDateString("fr-FR")}`}
                </span>
              </div>
              <div style={{ display: "flex", gap: 4, marginBottom: 6 }}>
                {CARD_STATUSES.map(st => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => { setStatusDraft(st); setStatusImpact(null); }}
                    style={{
                      ...S.filterBtn(statusDraft === st),
                      ...(statusDraft === st ? { background: CARD_STATUS_COLORS[st], borderColor: CARD_STATUS_COLORS[st], color: "#fff" } : {}),
                    }}
                  >
                    {STATUS_LABELS[st]}
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={statusReasonDraft}
                onChange={e => setStatusReasonDraft(e.target.value)}
                placeholder="Motif (affiché aux joueurs sur la pastille)"
                style={{ ...S.input, marginBottom: 6 }}
              />
              {statusImpact ? (
                <div style={{ fontSize: 10, color: "#c0392b", lineHeight: 1.5 }}>
                  Exclure définitivement cette carte ? {statusImpact.decks} deck(s) deviendront invalides ;
                  {" "}{statusImpact.exemplairesDetenus} exemplaire(s) numéroté(s) et {statusImpact.dons} don(s) sont détenus par des joueurs.
                  <div style={{ display: "flex", gap: 6, marginTop: 4 }}>
                    <button type="button" disabled={statusSaving} onClick={() => applyStatus(true)} style={{ ...S.filterBtn(true), background: "#c0392b", borderColor: "#c0392b", color: "#fff" }}>Confirmer l&apos;exclusion</button>
                    <button type="button" onClick={() => setStatusImpact(null)} style={S.filterBtn(false)}>Annuler</button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={statusSaving || (statusDraft === cardStatusOf(selectedCard) && statusReasonDraft.trim() === (selectedCard.status_reason ?? ""))}
                  onClick={() => applyStatus()}
                  style={S.filterBtn(false)}
                >
                  {statusSaving ? "…" : "Appliquer le statut"}
                </button>
              )}
              {cardStatusOf(selectedCard) !== "draft" && linkedDrafts.length > 0 && (
                <div style={{ fontSize: 9, color: "#e08a00", marginTop: 6, lineHeight: 1.5 }}>
                  ⚠ Carte(s) liée(s) encore en brouillon : {linkedDrafts.map(c => c.name).join(", ")}.
                  Elles fonctionneront en jeu, mais restent invisibles des joueurs.
                </div>
              )}
              <div style={{ fontSize: 8, color: "#888", marginTop: 4, lineHeight: 1.5 }}>
                Brouillon : invisible des joueurs, jouable par admin/testeur entre eux.
                Retirée (provisoire) et Exclue (définitive) : visibles grisées, injouables,
                les decks qui les contiennent deviennent invalides.
              </div>
            </div>

            {/* Découvrabilité — placée près du set : un set « spécial » produit
                déjà cet effet pour toutes ses cartes, c'est donc le même moment
                de décision. */}
            <div style={{ marginBottom: 8 }}>
              <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={(editFields.discoverable as boolean) ?? true}
                  onChange={e => updateField("discoverable", e.target.checked)}
                  style={{ cursor: "pointer" }}
                />
                <span style={{
                  fontSize: 10, fontFamily: "'Cinzel',serif", fontWeight: 700,
                  color: ((editFields.discoverable as boolean) ?? true) ? "#2e7d32" : "#c0392b",
                }}>
                  {((editFields.discoverable as boolean) ?? true) ? "Découvrable (O)" : "Non découvrable (N)"}
                </span>
              </label>
              <div style={{ fontSize: 8, color: "#888", marginTop: 3, lineHeight: 1.5 }}>
                Décochée, la carte n&apos;est plus proposée par les TIRAGES (Sélection,
                Invocation X, Concentration…). Elle reste collectionnable, jouable en
                deck et piochable.
              </div>
            </div>

            {/* Hors deck — plus fort que « non découvrable » : la carte ne va
                dans aucun deck, aucune collection, aucun tirage. Elle n'existe
                en partie que désignée par une autre carte. */}
            <div style={{ marginBottom: 8 }}>
              <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={editFields.deckable === false}
                  onChange={e => {
                    updateField("deckable", !e.target.checked);
                    setHorsDeckImpact(null);
                    // Carte déjà en circulation : dire ce que la case va toucher.
                    if (e.target.checked && selectedCard) {
                      fetch(`/api/cards/status-impact?id=${selectedCard.id}`)
                        .then(r => (r.ok ? r.json() : null))
                        .then(d => { if (d) setHorsDeckImpact(d); })
                        .catch(() => { /* information seulement */ });
                    }
                  }}
                  style={{ cursor: "pointer" }}
                />
                <span style={{
                  fontSize: 10, fontFamily: "'Cinzel',serif", fontWeight: 700,
                  color: editFields.deckable === false ? "#c0392b" : "#2e7d32",
                }}>
                  {editFields.deckable === false ? "Hors deck (O)" : "Hors deck (N)"}
                </span>
              </label>
              <div style={{ fontSize: 8, color: "#888", marginTop: 3, lineHeight: 1.5 }}>
                Cochée, la carte ne se met dans AUCUN deck (admin et testeur compris),
                n&apos;apparaît pas dans la collection, ne sort d&apos;aucun tirage, ni de la
                forge d&apos;essence, ni aux enchères. Elle n&apos;arrive en partie que désignée
                par une autre carte (Invocation désignée, Tuteur, Transformation, Compagnons).
              </div>
              {editFields.deckable === false && horsDeckImpact
                && (horsDeckImpact.decks > 0 || horsDeckImpact.exemplairesDetenus > 0 || horsDeckImpact.dons > 0) && (
                <div style={{ fontSize: 9, color: "#8a5a00", background: "#fff6e0", border: "1px solid #f0d58a", borderRadius: 4, padding: "4px 6px", marginTop: 4, lineHeight: 1.5 }}>
                  Déjà en circulation : présente dans {horsDeckImpact.decks} ligne(s) de deck,
                  {" "}{horsDeckImpact.exemplairesDetenus} exemplaire(s) détenu(s), {horsDeckImpact.dons} don(s).
                  Ces decks deviendront invalides (ils restent intacts) et la carte disparaîtra des collections.
                </div>
              )}
            </div>

            {/* Generate prints button */}
            {!editFields.set_id && !!(editFields.card_year) && !!(editFields.rarity) && (
              <div style={{ marginBottom: 8, display: "flex", alignItems: "center", gap: 8 }}>
                <button
                  onClick={() => selectedCard && handleGeneratePrints(selectedCard.id)}
                  disabled={generatingPrints}
                  style={{ ...S.btn("#2e7d32"), fontSize: 9, padding: "4px 12px", opacity: generatingPrints ? 0.5 : 1 }}
                >
                  {generatingPrints ? "..." : "Générer les exemplaires manquants"}
                </button>
                {printsResult && (
                  <span style={{ fontSize: 9, color: printsResult.ok ? "#2e7d32" : "#c62828", fontFamily: "'Cinzel',serif" }}>{printsResult.msg}</span>
                )}
              </div>
            )}

            {/* ORDRE DU PANNEAU — les capacités DU SORT d'abord, la palette
                des capacités à CONFÉRER ensuite.

                C'est l'inverse qui était affiché, et il fallait faire défiler
                les ~120 mots-clés de créature avant d'atteindre ce que le sort
                fait lui-même. Or sur un sort, les mécaniques propres sont le
                sujet ; les capacités conférées sont un ajout, et bien plus
                rares. Le bloc ne s'affiche que pour un sort, donc remonter ne
                change rien à l'édition d'une créature. */}
            {/* Spell keywords (capacités de sort) — only for spells. Mirrors
                the forge UI: pickable list + inline params (amount/X, ATK,
                PV, race), with optional JSON editor for composable effects. */}
            {editFields.card_type === "spell" && (() => {
              const spellKws = (editFields.spell_keywords as SpellKeywordInstance[]) || [];
              const setSpellKws = (next: SpellKeywordInstance[]) => updateField("spell_keywords", next);
              return (
                <div style={{ marginBottom: 8, padding: 8, borderRadius: 6, border: "1px solid #9b59b633", background: "#f9f0ff" }}>
                  <div style={{ ...S.label, color: "#9b59b6" }}>{"Capacités d'action"} ({spellKws.length})</div>
                  <div style={{ ...GRILLE_CAPACITES, marginTop: 4 }}>
                    {SORTED_SPELL_KEYWORDS.map(kwId => {
                      const def = SPELL_KEYWORDS[kwId];
                      const active = spellKws.some(k => k.id === kwId);
                      return (
                        <button key={kwId} onClick={() => {
                          if (active) {
                            setSpellKws(spellKws.filter(k => k.id !== kwId));
                          } else {
                            const init: SpellKeywordInstance = { id: kwId };
                            if (def.params.includes("amount")) init.amount = 1;
                            if (def.params.includes("attack")) init.attack = 1;
                            if (def.params.includes("health")) init.health = 1;
                            setSpellKws([...spellKws, init]);
                          }
                        }}
                          title={def.desc}
                          style={{
                            ...PUCE_CAPACITE, fontWeight: active ? 700 : 500,
                            background: active ? "#9b59b622" : "#fff",
                            border: `1px solid ${active ? "#9b59b6" : "#e0e0e0"}`,
                            color: active ? "#9b59b6" : "#555",
                          }}
                        ><SpellKwIcon id={kwId} symbol={def.symbol} size={TAILLE_ICONE_PUCE} />{def.label.replace(" X", "").replace(" +X/+Y", "")}</button>
                      );
                    })}
                  </div>
                  {spellKws.map((kw, idx) => {
                    const def = SPELL_KEYWORDS[kw.id];
                    // La ligne existe pour TOUT effet : elle porte au minimum
                    // la bascule Singulier.
                    return (
                      <div key={`${kw.id}-${idx}`} style={{ display: "flex", gap: 6, marginTop: 5, alignItems: "center", flexWrap: "wrap" }}>
                        <span style={{ fontSize: 9, color: "#9b59b6", fontWeight: 700, minWidth: 70, display: "inline-flex", alignItems: "center" }}>
                          <SpellKwIcon id={kw.id} symbol={def.symbol} />{SPELL_KEYWORD_LABELS[kw.id].replace(" X", "").replace(" +X/+Y", "")}
                        </span>
                        <button
                          type="button"
                          title="Condition Singulier : ne se déclenche que si le deck de départ ne contient aucune carte en double"
                          onClick={() => setSpellKws(spellKws.map((k, i) => i === idx ? { ...k, singulier: k.singulier ? undefined : true } : k))}
                          style={{ marginLeft: 0, width: 18, height: 18, borderRadius: 3, background: kw.singulier === true ? "#0D9488" : "transparent", border: "1px solid #0D9488", color: kw.singulier === true ? "#fff" : "#0D9488", fontSize: 9, fontWeight: 700, cursor: "pointer", padding: 0, lineHeight: 1, fontFamily: "'Cinzel',serif" }}
                        >S</button>
                        {/* RETARD X : l'effet se résout X tours après le lancement, cible choisie à ce moment-là. */}
                        <select value={kw.delay ?? 0} title="Retard : l'effet se déclenche au début du X-ième tour suivant (cible choisie à ce moment-là)"
                          onChange={e => setSpellKws(spellKws.map((k, i) => i === idx ? { ...k, delay: Number(e.target.value) || undefined } : k))}
                          style={{ height: 18, fontSize: 9, border: "1px solid #D4A373", borderRadius: 3, color: kw.delay ? "#8a5a2b" : "#bbb" }}>
                          <option value={0}>⏳ —</option>
                          {[1, 2, 3].map(n => <option key={n} value={n}>⏳ {n}</option>)}
                        </select>
                        {def.params.includes("amount") && (
                          <div>
                            <label style={{ fontSize: 7, color: "#666" }}>X</label>
                            <input type="number" min={1} max={20} value={kw.amount ?? (COUT_OPTIONNEL[kw.id] ? "" : 1)}
                              placeholder={COUT_OPTIONNEL[kw.id] ? "∞" : undefined}
                              title={COUT_OPTIONNEL[kw.id] ? "Vide = n'importe quel coût" : undefined}
                              onChange={e => {
                                const vide = e.target.value === "" && !!COUT_OPTIONNEL[kw.id];
                                const val = vide ? undefined : Math.max(1, parseInt(e.target.value) || 1);
                                setSpellKws(spellKws.map((k, i) => i === idx ? { ...k, amount: val } : k));
                              }}
                              style={{ width: 40, padding: "2px 4px", borderRadius: 4, border: "1px solid #9b59b644", fontSize: 11, textAlign: "center", fontFamily: "'Cinzel',serif" }}
                            />
                            {COUT_OPTIONNEL[kw.id] && (
                              <BoutonCoutLibre compact libre={kw.amount == null} label="tout coût" title="N'importe quel coût (re-cliquer pour revenir à X = 1)"
                                onToggle={() => setSpellKws(spellKws.map((k, i) => i === idx ? { ...k, amount: k.amount == null ? 1 : undefined } : k))} />
                            )}
                          </div>
                        )}
                        {/* SÉLECTION AU HASARD (forme sort) : même case « ? »
                            que côté créature ; persistée dans spell_keywords[i].randomX. */}
                        {kw.id === "forge" && (
                          <PlancherAleatoireInput
                            value={kw.minX} plafond={kw.amount || 20}
                            title="Coût minimum de l'objet forgé (borne basse A). X = coût maximum ; X vide = tout coût."
                            onChange={v => setSpellKws(spellKws.map((k, i) => i === idx ? { ...k, minX: v } : k))}
                          />
                        )}
                        {RANDOM_X_ABILITY_IDS.has(kw.id) && def.params.includes("amount") && (() => {
                          const plafond = kw.amount ?? 1;
                          const inerte = plafond < 2;
                          const actif = kw.randomX === true && !inerte;
                          return (
                            <>
                            <label
                              title={inerte ? "Un plafond d'au moins 2 est nécessaire pour tirer au hasard." : `Tiré au hasard entre 1 et ${plafond}, à la résolution.`}
                              style={{ display: "inline-flex", alignItems: "center", gap: 3, fontSize: 9, color: inerte ? "#ccc" : actif ? "#b3541e" : "#666", cursor: inerte ? "default" : "pointer", fontWeight: actif ? 700 : 400 }}
                            >
                              <input
                                type="checkbox" disabled={inerte} checked={actif}
                                onChange={e => setSpellKws(spellKws.map((k, i) => i === idx ? { ...k, randomX: e.target.checked ? true : undefined, ...(e.target.checked ? {} : { minX: undefined }) } : k))}
                              />
                              ?
                            </label>
                            {actif && (
                                <PlancherAleatoireInput
                                  value={kw.minX} plafond={plafond}
                                  title={`Coût minimum : tiré entre ${kw.minX ?? 1} et ${plafond}.`}
                                  onChange={v => setSpellKws(spellKws.map((k, i) => i === idx ? { ...k, minX: v } : k))}
                                />
                            )}
                            </>
                          );
                        })()}
                        {def.params.includes("duration") && (
                          <DureeEmblemeInput value={kw.duration}
                            onChange={n => setSpellKws(spellKws.map((k, i) => i === idx ? { ...k, duration: n } : k))} />
                        )}
                        {def.params.includes("attack") && (
                          <div>
                            <label style={{ fontSize: 7, color: "#e74c3c" }}>ATK</label>
                            <input type="number" min={0} max={20} value={kw.attack ?? 1}
                              onChange={e => {
                                const val = Math.max(0, parseInt(e.target.value) || 0);
                                setSpellKws(spellKws.map((k, i) => i === idx ? { ...k, attack: val } : k));
                              }}
                              style={{ width: 40, padding: "2px 4px", borderRadius: 4, border: "1px solid #e74c3c44", fontSize: 11, textAlign: "center", fontFamily: "'Cinzel',serif", color: "#e74c3c" }}
                            />
                          </div>
                        )}
                        {def.params.includes("health") && (
                          <div>
                            <label style={{ fontSize: 7, color: "#f1c40f" }}>{kw.id === "dechainement" ? "Coût (Y)" : "PV"}</label>
                            <input type="number" min={0} max={20} value={kw.health ?? 1}
                              onChange={e => {
                                const val = Math.max(0, parseInt(e.target.value) || 0);
                                setSpellKws(spellKws.map((k, i) => i === idx ? { ...k, health: val } : k));
                              }}
                              style={{ width: 40, padding: "2px 4px", borderRadius: 4, border: "1px solid #f1c40f44", fontSize: 11, textAlign: "center", fontFamily: "'Cinzel',serif", color: "#f1c40f" }}
                            />
                            {kw.id === "dechainement" && <label title={`Coût tiré au hasard entre 1 et ${kw.health ?? 1} pour chaque action jouée.`} style={{ display: "inline-flex", alignItems: "center", gap: 2, fontSize: 9, color: kw.randomY === true ? "#b3541e" : "#666", cursor: "pointer", fontWeight: kw.randomY === true ? 700 : 400 }}><input type="checkbox" checked={kw.randomY === true} onChange={e => setSpellKws(spellKws.map((k, i) => i === idx ? { ...k, randomY: e.target.checked ? true : undefined } : k))} />?</label>}
                          </div>
                        )}
                        {kw.id === "invocation_multiple" && (
                          <div style={{ fontSize: 8, color: "#9b59b6" }}>Config dans &quot;Tokens à invoquer&quot; ci-dessous</div>
                        )}
                        {kw.id === "invention" && (
                          <div style={{ flexBasis: "100%" }}>
                            <MachinePartEditor value={kw} onChange={p => setSpellKws(spellKws.map((k, i) => i === idx ? { ...k, ...p } : k))} />
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {/* ANCIEN FORMAT. Ce bloc s'appelait « EFFETS COMPOSABLES
                      (avancé) » — à une lettre d'« Effets composés », l'éditeur
                      STRUCTURÉ qui vit plus bas et qui est, lui, le chemin
                      normal. Deux noms quasi identiques pour deux champs dont
                      un seul compte : la confusion était garantie, et elle a eu
                      lieu. Le titre dit maintenant ce que le champ EST.

                      `spell_effects` n'est plus lu que par le chemin de
                      Relancer, pour retrouver des cibles au hasard sur d'anciennes
                      cartes (cf. engine.ts, « for composable effects / legacy »).
                      Conservé en écriture pour ne pas rendre ces cartes-là
                      inéditables. */}
                  <details style={{ marginTop: 8 }}>
                    <summary style={{ fontSize: 8, color: "#999", letterSpacing: 1, cursor: "pointer" }}>ANCIEN FORMAT JSON (obsolète)</summary>
                    <div style={{ fontSize: 8, color: "#a08a5b", marginTop: 4, lineHeight: 1.5 }}>
                      Obsolète : le moteur ne le lit plus que pour Relancer sur d&apos;anciennes cartes.
                      Pour composer un effet, utilisez « Effet composé » plus bas.
                    </div>
                    <textarea
                      defaultValue={editFields.spell_effects ? JSON.stringify(editFields.spell_effects, null, 2) : ""}
                      placeholder='{"targets":[{"slot":"target_0","type":"enemy_creature"}],"effects":[{"type":"deal_damage","target_slot":"target_0","amount":2}]}'
                      onChange={e => {
                        const val = e.target.value.trim();
                        if (!val) { updateField("spell_effects", null); return; }
                        try { updateField("spell_effects", JSON.parse(val)); } catch { /* invalid JSON, ignore */ }
                      }}
                      style={{
                        width: "100%", minHeight: 80, marginTop: 4, padding: 6,
                        borderRadius: 5, border: "1px solid #9b59b644", background: "#fff",
                        fontFamily: "monospace", fontSize: 9, color: "#333", resize: "vertical",
                      }}
                    />
                  </details>
                </div>
              );
            })()}

            {/* Keywords (creature side). On a SPELL these are CONFERRED to
                creature(s) on cast (see the green note + the "Portée des
                capacités conférées" picker below). The full keyword list is
                shown for both creatures and spells so the admin can add any
                ability to confer; the per-keyword scope (cible / tous alliés)
                is chosen in the picker. */}
            {(() => {
              const isSpell = editFields.card_type === "spell";
              const activeCreatureKws = ((editFields.keywords as string[]) || []);
              const visibleKeywords = SORTED_KEYWORDS;
              return (
            <div style={{ marginBottom: 8 }}>
              {isSpell ? (
                // Sur une ACTION, ces mots-clés sont CONFÉRÉS aux créatures :
                // liste repliée par défaut, pour ne plus la confondre avec les
                // capacités de l'action elle-même (bloc violet au-dessus). Le
                // compteur signale qu'elle n'est pas vide.
                <button
                  type="button"
                  onClick={() => setConfereesOuvertes(o => !o)}
                  aria-expanded={confereesOuvertes}
                  style={{ ...S.label, display: "block", width: "100%", textAlign: "left", background: "none", border: "none", padding: 0, cursor: "pointer", color: "#27ae60", fontWeight: 600 }}
                >
                  {confereesOuvertes ? "▾" : "▸"} Capacités conférées aux créatures ({activeCreatureKws.length})
                  {confereesOuvertes && (
                    <span style={{ fontWeight: 400, marginLeft: 6, fontSize: 9 }}>
                      — quand l’action est jouée ; réglez la portée ci-dessous (vert = tous les alliés, gris = créature ciblée).
                    </span>
                  )}
                </button>
              ) : (
                <div style={S.label}>Mots-clés ({activeCreatureKws.length})</div>
              )}
              {(!isSpell || confereesOuvertes) && (
              <input
                type="search" value={rechercheKw} onChange={e => setRechercheKw(e.target.value)}
                placeholder="🔍 Rechercher une capacité…"
                style={{ width: "100%", boxSizing: "border-box", margin: "4px 0", padding: "4px 8px", borderRadius: 5, border: "1px solid #ddd", fontSize: 10 }}
              />
              )}
              {(!isSpell || confereesOuvertes) && (
              <div style={GRILLE_CAPACITES}>
                {/* Les capacités cochées restent visibles, quelle que soit la recherche. */}
                {visibleKeywords.filter(kw => ((editFields.keywords as string[]) || []).includes(kw) || correspondRecherche(rechercheKw, KEYWORD_LABELS[kw], kw)).map(kw => {
                  const active = ((editFields.keywords as string[]) || []).includes(kw);
                  const label = KEYWORD_LABELS[kw];
                  // On a spell, an active conferred keyword is tinted green when
                  // it grants to all allies, neutral dark when single-target.
                  const grantAll = isSpell && active && keywordGrantScope[kw] === "all_allies";
                  const activeColor = grantAll ? "#27ae60" : "#333";
                  return (
                    <div key={kw} style={{ position: "relative", display: "flex", minWidth: 0 }}
                      onMouseEnter={() => setHoveredKw(kw)}
                      onMouseLeave={() => setHoveredKw(null)}
                    >
                      <button onClick={() => toggleKeyword(kw)} style={{
                        ...PUCE_CAPACITE, fontWeight: active ? 700 : 500,
                        border: `1px solid ${active ? activeColor : "#e0e0e0"}`,
                        background: active ? activeColor : "#fafafa",
                        color: active ? "#fff" : "#555",
                      }}>
                        <KwIcon iconKey={kw} symbol={KEYWORD_SYMBOLS[kw]} size={TAILLE_ICONE_PUCE} />{label}
                      </button>
                      {/* SINGULIER — condition ajoutée au déclencheur (tous mots-clés). */}
                      {active && (
                        <button
                          type="button"
                          title="Condition Singulier : ne se déclenche que si le deck de départ ne contient aucune carte en double"
                          onClick={() => setKeywordSingulier(prev => { const n = { ...prev }; if (n[kw]) delete n[kw]; else n[kw] = true; return n; })}
                          style={{ marginLeft: 2, width: 24, height: "auto", alignSelf: "stretch", borderRadius: 4, background: keywordSingulier[kw] ? "#0D9488" : "transparent", border: "1px solid #0D9488", color: keywordSingulier[kw] ? "#fff" : "#0D9488", fontSize: 9, fontWeight: 700, cursor: "pointer", padding: 0, lineHeight: 1, fontFamily: "'Cinzel',serif" }}
                        >S</button>
                      )}
                      {hoveredKw === kw && KEYWORD_DEFS[label]?.desc && (
                        <div style={{
                          position: "absolute", bottom: "100%", left: "50%", transform: "translateX(-50%)",
                          marginBottom: 6, padding: "6px 10px", borderRadius: 6,
                          background: "#1a1a2e", color: "#e0e0e0", fontSize: 10, lineHeight: 1.4,
                          fontFamily: "'Crimson Text',serif", whiteSpace: "normal", width: 220,
                          boxShadow: "0 4px 12px rgba(0,0,0,0.3)", zIndex: 100, pointerEvents: "none",
                          border: "1px solid #3d3d5c",
                        }}>
                          <div style={{ fontFamily: "'Cinzel',serif", fontSize: 9, fontWeight: 700, color: "#c8a84e", marginBottom: 3 }}>{label}</div>
                          {KEYWORD_DEFS[label].desc}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              )}

              {/* Mots-clés ORPHELINS : présents sur la carte mais absents du
                  registre courant (id renommé ou retiré depuis la création de la
                  carte — ex. « berserk » après son passage en « gloire »). Sans
                  ces puces, la valeur reste en base et l'admin n'a AUCUN moyen de
                  la retirer : la boucle ci-dessus n'itère que le registre, donc
                  aucune puce ne s'affiche pour elle. On les rend en rouge, elles
                  ne sont que déselectionnables, et `deriveCapabilities` cesse de
                  fabriquer une capacité morte dès qu'on les enlève. */}
              {(() => {
                const known = new Set<string>(visibleKeywords);
                const orphans = activeCreatureKws.filter(kw => !known.has(kw));
                if (orphans.length === 0) return null;
                return (
                  <div style={{ marginTop: 6, padding: "6px 8px", borderRadius: 6, border: "1px solid #f5b7b1", background: "#fdf3f2" }}>
                    <div style={{ ...S.label, color: "#c0392b", marginBottom: 4 }}>
                      ⚠️ Mots-clés inconnus du registre ({orphans.length})
                      <span style={{ fontWeight: 400, fontSize: 9, marginLeft: 6, color: "#a04030" }}>
                        — id renommé ou supprimé. Sans effet en jeu. Cliquez pour retirer.
                      </span>
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 3 }}>
                      {orphans.map(kw => (
                        <button key={kw} onClick={() => toggleKeyword(kw)} title="Retirer ce mot-clé obsolète"
                          style={{
                            padding: "2px 6px", borderRadius: 4, fontSize: 8, fontFamily: "'Cinzel',serif", fontWeight: 700,
                            border: "1px solid #c0392b", background: "#c0392b", color: "#fff", cursor: "pointer",
                          }}>
                          {kw} ✕
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </div>
              );
            })()}

            {/* X values for scalable keywords */}
            {(() => {
              const activeScalable = ((editFields.keywords as string[]) || []).filter(kw => {
                const label = KEYWORD_LABELS[kw as Keyword];
                // renforcement / affaiblissement (créature) : leur X est réglé
                // dans le bloc unifié dédié (avec le Y). Pas ici.
                // Ces mots-clés portent un +X/+Y (ou -X/-Y) : leur X vit dans un
                // bloc dédié à deux champs plus bas, pas dans ce panneau à un
                // seul champ — qui laisserait croire qu'ils n'ont qu'une valeur.
                if ((kw === "renforcement" || kw === "discipline" || kw === "usurpation" || kw === "affaiblissement" || kw === "dechainement" || kw === "force_des_ancetres") && porteStats) return false;
                return label && KEYWORD_DEFS[label]?.scalable;
              });
              if (activeScalable.length === 0) return null;
              const yConfere: Record<string, { valeur: number; regler: (v: number) => void }> = {
                renforcement: { valeur: rfY, regler: setRfY }, discipline: { valeur: dscY, regler: setDscY },
                usurpation: { valeur: usY, regler: setUsY }, affaiblissement: { valeur: afY, regler: setAfY },
              };
              return (
                <div style={{ marginBottom: 8, padding: "8px 10px", borderRadius: 6, background: "#f8f5ff", border: "1px solid #e0d8f0" }}>
                  <div style={{ ...S.label, color: "#6c5ce7", marginBottom: 6 }}>Valeurs X</div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                    {activeScalable.map(kw => {
                      const label = KEYWORD_LABELS[kw as Keyword];
                      // X = NOMBRE d'unités (et non un coût) : on le dit, le champ seul
                      // se lisait comme une limite de coût.
                      const nombre = CAPACITES_A_UN_MUET.has(kw);
                      return (
                        <div key={kw} style={{ display: "flex", alignItems: "center", gap: 4 }}>
                          <span style={{ fontSize: 9, fontFamily: "'Cinzel',serif", fontWeight: 600, color: "#333" }}>{label.replace(/ X$/, "")}</span>
                          <input
                            type="number" min={1} max={10}
                            value={keywordXValues[kw] ?? (COUT_OPTIONNEL[kw] ? "" : 1)}
                            placeholder={COUT_OPTIONNEL[kw] ? "∞" : undefined}
                            title={COUT_OPTIONNEL[kw] ? "Vide = n'importe quel coût" : nombre ? "Nombre d'unités visées, sans limite de coût. À 1, la carte n'affiche aucun chiffre." : undefined}
                            onChange={e => setKeywordXValues(prev => {
                              // Coût optionnel vidé : n'importe quel coût (X absent).
                              const next = { ...prev };
                              if (e.target.value === "" && COUT_OPTIONNEL[kw]) delete next[kw];
                              else next[kw] = parseInt(e.target.value) || 1;
                              return next;
                            })}
                            style={{ width: 40, padding: "2px 4px", borderRadius: 4, border: "1px solid #d0c8ff", fontSize: 11, textAlign: "center" }}
                          />
                          {nombre && <span style={{ fontSize: 9, color: "#8a7fb8" }}>unité(s), tout coût</span>}
                          {/* Couple +X/+Y conféré par une ACTION : le bloc à deux
                              champs n'existe que pour les unités, le Y se règle ici. */}
                          {!porteStats && yConfere[kw] && (
                            <>
                              <span style={{ fontSize: 9, color: "#8a7fb8" }}>ATK (X)</span>
                              <input
                                type="number" min={0} max={20} value={yConfere[kw].valeur}
                                title="Second membre du couple : les PV conférés (Y)."
                                onChange={e => yConfere[kw].regler(Math.max(0, Math.min(20, parseInt(e.target.value) || 0)))}
                                style={{ width: 40, padding: "2px 4px", borderRadius: 4, border: "1px solid #d0c8ff", fontSize: 11, textAlign: "center" }}
                              />
                              <span style={{ fontSize: 9, color: "#8a7fb8" }}>PV (Y)</span>
                            </>
                          )}
                          {COUT_OPTIONNEL[kw] && (
                            <BoutonCoutLibre compact libre={keywordXValues[kw] == null} label="tout coût" title="N'importe quel coût (re-cliquer pour revenir à X = 1)"
                              onToggle={() => setKeywordXValues(prev => {
                                const next = { ...prev };
                                if (next[kw] == null) next[kw] = 1;
                                else delete next[kw];
                                return next;
                              })} />
                          )}
                          {/* SÉLECTION AU HASARD : le X devient un plafond, tiré
                              entre 1 et lui à chaque déclenchement. Inerte sous
                              2 — « entre 1 et 1 » est une constante. */}
                          {kw === "forge" && (
                            <PlancherAleatoireInput
                              value={keywordMinX[kw]} plafond={keywordXValues[kw] || 20}
                              title="Coût minimum de l'objet forgé (borne basse A). X = coût maximum ; X vide = tout coût."
                              onChange={v => setKeywordMinX(prev => { const n = { ...prev }; if (v) n[kw] = v; else delete n[kw]; return n; })}
                            />
                          )}
                          {RANDOM_X_ABILITY_IDS.has(kw) && (() => {
                            const plafond = keywordXValues[kw] ?? 1;
                            const inerte = plafond < 2;
                            const actif = keywordRandomX[kw] === true && !inerte;
                            return (
                              <>
                              <label
                                title={inerte ? "Un plafond d'au moins 2 est nécessaire pour tirer au hasard." : `Tiré au hasard entre 1 et ${plafond}, à chaque déclenchement.`}
                                style={{ display: "inline-flex", alignItems: "center", gap: 3, fontSize: 9, color: inerte ? "#ccc" : actif ? "#b3541e" : "#666", cursor: inerte ? "default" : "pointer", fontWeight: actif ? 700 : 400 }}
                              >
                                <input
                                  type="checkbox" disabled={inerte} checked={actif}
                                  onChange={e => setKeywordRandomX(prev => { const n = { ...prev }; if (e.target.checked) n[kw] = true; else delete n[kw]; return n; })}
                                />
                                ?
                              </label>
                              {actif && (
                                  <PlancherAleatoireInput
                                    value={keywordMinX[kw]} plafond={plafond}
                                    title={`Coût minimum : tiré entre ${keywordMinX[kw] ?? 1} et ${plafond}.`}
                                    onChange={v => setKeywordMinX(prev => { const n = { ...prev }; if (v) n[kw] = v; else delete n[kw]; return n; })}
                                  />
                              )}
                              </>
                            );
                          })()}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            {/* Grant scope for conferred keywords on a SPELL — gris = créature
                ciblée (un seul allié), vert = toutes les unités alliées. */}
            {editFields.card_type === "spell" && (() => {
              const active = ((editFields.keywords as string[]) || []);
              if (active.length === 0) return null;
              return (
                <div style={{ marginBottom: 8, padding: "8px 10px", borderRadius: 6, background: "#f2fbf4", border: "1px solid #cdeccf" }}>
                  <div style={{ ...S.label, color: "#27ae60", marginBottom: 6 }}>Portée et déclencheur des capacités conférées</div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    {active.map(kw => {
                      const label = KEYWORD_LABELS[kw as Keyword] ?? kw;
                      const scope = keywordGrantScope[kw] === "all_allies" ? "all_allies" : "target";
                      return (
                        <div key={kw} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <span style={{ fontSize: 9, fontFamily: "'Cinzel',serif", fontWeight: 600, color: "#333", flex: 1 }}>{label}</span>
                          {/* Déclencheur que la capacité prendra CHEZ L'UNITÉ qui la
                              reçoit. Proposé seulement aux capacités qui en acceptent
                              plusieurs : une passive ou un râle n'a rien à choisir. */}
                          {grantModesFor(kw).length > 0 && (
                            <select
                              value={keywordGrantMode[kw] ?? ""}
                              title="Quand la capacité se déclenchera chez l'unité qui la reçoit"
                              onChange={(e) => setKeywordGrantMode(prev => {
                                const next = { ...prev };
                                if (e.target.value) next[kw] = e.target.value as KeywordMode; else delete next[kw];
                                return next;
                              })}
                              style={{ fontSize: 9, fontFamily: "'Cinzel',serif", padding: "2px 4px", borderRadius: 4, border: `1px solid ${keywordGrantMode[kw] ? "#27ae60" : "#ddd"}`, background: "#fff", color: "#333" }}
                            >
                              <option value="">Déclencheur : aucun (mot-clé seul)</option>
                              {grantModesFor(kw).map((m) => <option key={m} value={m}>{LIBELLE_MODE_DON[m] ?? m}</option>)}
                            </select>
                          )}
                          <div style={{ display: "inline-flex", gap: 3 }}>
                            {([["target", "Créature ciblée", "#888"], ["all_allies", "Tous alliés", "#27ae60"]] as const).map(([val, lbl, color]) => {
                              const activeScope = scope === val;
                              return (
                                <button key={val} onClick={() => setKeywordGrantScope(prev => {
                                  const next = { ...prev };
                                  if (val === "all_allies") next[kw] = "all_allies"; else delete next[kw];
                                  return next;
                                })} style={{
                                  padding: "2px 8px", borderRadius: 4, fontSize: 8, fontFamily: "'Cinzel',serif",
                                  cursor: "pointer", fontWeight: activeScope ? 700 : 400,
                                  border: `1px solid ${activeScope ? color : "#ddd"}`,
                                  background: activeScope ? color : "#fff",
                                  color: activeScope ? "#fff" : "#999",
                                }}>{lbl}</button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            {/* PORTÉE « toutes » des capacités ciblées d'une unité : une cible,
                ou toutes les créatures des camps acceptés (« A » sur l'icône). */}
            {porteStats && (() => {
              const ciblees = ((editFields.keywords as string[]) || []).filter(kw => creatureScopes(kw).length > 0);
              if (ciblees.length === 0) return null;
              return (
                <div style={{ marginBottom: 8, padding: "8px 10px", borderRadius: 6, background: "#fbf7f0", border: "1px solid #e8dcc6" }}>
                  <div style={{ ...S.label, color: "#8a6d3b", marginBottom: 6 }}>Portée des capacités ciblées</div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    {ciblees.map(kw => (
                      <div key={kw} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span style={{ fontSize: 9, fontFamily: "'Cinzel',serif", fontWeight: 600, color: "#333", flex: 1 }}>{KEYWORD_LABELS[kw as Keyword] ?? kw}</span>
                        {AURA_SOI_OU_TOUTES.has(kw) ? (
                          <RecipientButtons
                            sansCible
                            options={creatureScopes(kw)}
                            value={porteeValide(keywordTargetScope[kw], creatureScopes(kw)) ?? "self"}
                            onChange={(v) => setKeywordTargetScope(prev => { const next = { ...prev }; if (v !== "self" && v !== "target") next[kw] = v; else delete next[kw]; return next; })}
                            tr={tForge}
                          />
                        ) : BONUS_BENEFICIAIRE_FORGE.has(kw) ? (
                          <RecipientButtons
                            options={creatureScopes(kw)}
                            value={porteeValide(keywordTargetScope[kw], creatureScopes(kw)) ?? (keywordRecipient[kw] === "self" ? "self" : "target")}
                            onChange={(v) => {
                              setKeywordTargetScope(prev => { const next = { ...prev }; if (v !== "self" && v !== "target") next[kw] = v; else delete next[kw]; return next; });
                              setKeywordRecipient(prev => { const next = { ...prev }; if (v === "self") next[kw] = "self"; else delete next[kw]; return next; });
                            }}
                            tr={tForge}
                          />
                        ) : (
                        <ScopeButtons
                          value={porteeValide(keywordTargetScope[kw], creatureScopes(kw))}
                          options={creatureScopes(kw)}
                          onChange={(v) => setKeywordTargetScope(prev => {
                            const next = { ...prev };
                            if (v) next[kw] = v; else delete next[kw];
                            return next;
                          })}
                          tr={tForge}
                        />
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}


            {/* Trigger mode (déclenchement) for curated creature keywords —
                ⚡ à l'arrivée (défaut) / 💀 à la mort / ⟲ activable (tap) / ↩ retour en main.
                Only keywords in CURATED_KEYWORD_MODES accept non-play modes;
                the engine routes the effect to the matching pipeline. */}
            {porteStats && (() => {
              const activeCurated = ((editFields.keywords as string[]) || []).filter(kw => {
                const label = KEYWORD_LABELS[kw as Keyword];
                return label && CURATED_KEYWORD_MODES[label];
              });
              if (activeCurated.length === 0) return null;
              // ORDRE D'AUTEUR : les effets composés d'entrée en jeu s'intercalent
              // dans cette liste (composed-position.ts) ; c'est elle qui fait foi
              // pour la résolution ET l'affichage sur la carte.
              const kws = (editFields.keywords as string[]) || [];
              const liste = unifiedPowerList(kws, activeCurated, composedCaps);
              const fleches = (cible: { kind: "keyword"; id: string } | { kind: "composed"; uid: string }, rang: number) => liste.length > 1 && (
                <div style={{ display: "inline-flex", flexDirection: "column", gap: 1 }}>
                  {([-1, 1] as const).map(sens => {
                    const possible = sens === -1 ? rang > 0 : rang < liste.length - 1;
                    return (
                      <button
                        key={sens}
                        disabled={!possible}
                        onClick={() => deplacerPouvoir(cible, sens, activeCurated)}
                        title={sens === -1 ? "Résoudre plus tôt" : "Résoudre plus tard"}
                        style={{
                          width: 18, height: 11, borderRadius: 3, padding: 0,
                          display: "flex", alignItems: "center", justifyContent: "center",
                          border: `1px solid ${possible ? "#d8c48a" : "#eee"}`,
                          background: possible ? "#fff" : "transparent",
                          color: possible ? "#b8860b" : "#ddd",
                          fontSize: 7, lineHeight: 1,
                          cursor: possible ? "pointer" : "not-allowed",
                        }}
                      >{sens === -1 ? "▲" : "▼"}</button>
                    );
                  })}
                </div>
              );
              return (
                <div style={{ marginBottom: 8, padding: "8px 10px", borderRadius: 6, background: "#fffaf2", border: "1px solid #f0e2c8" }}>
                  <div style={{ ...S.label, color: "#b8860b", marginBottom: 6 }}>Déclenchement des pouvoirs</div>
                  {liste.length > 1 && (
                    <div style={{ fontSize: 8.5, color: "#a08a5b", marginBottom: 6, lineHeight: 1.35 }}>
                      De haut en bas : l&apos;ordre dans lequel les pouvoirs se
                      résolvent. Il compte dès qu&apos;un pouvoir prépare le
                      terrain d&apos;un autre.
                    </div>
                  )}
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    {liste.map((item, rang) => {
                      if (item.kind === "composed") {
                        // Effet composé : sa place seule se règle ici, son contenu
                        // s'édite dans « Effets composés » plus bas.
                        return (
                          <div key={item.uid} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            {fleches({ kind: "composed", uid: item.uid }, rang)}
                            <span style={{ fontSize: 9, fontFamily: "'Cinzel',serif", fontWeight: 600, color: "#8a6d3b", flex: 1 }}>
                              {liste.length > 1 && (
                                <span style={{ color: "#b8860b", fontWeight: 700, marginRight: 4 }}>{rang + 1}.</span>
                              )}
                              🧩 Effet composé
                              <span style={{ fontWeight: 400, color: "#666", fontFamily: "'Crimson Text',serif", fontSize: 10, marginLeft: 6 }}>{describeComposedCap(item.cap, tokenTemplates)}</span>
                            </span>
                          </div>
                        );
                      }
                      const kw = item.id;
                      const label = KEYWORD_LABELS[kw as Keyword];
                      const allowedModes = CURATED_KEYWORD_MODES[label];
                      return (
                        <div key={kw} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          {fleches({ kind: "keyword", id: kw }, rang)}
                          <span style={{ fontSize: 9, fontFamily: "'Cinzel',serif", fontWeight: 600, color: "#333", flex: 1 }}>
                            {liste.length > 1 && (
                              <span style={{ color: "#b8860b", fontWeight: 700, marginRight: 4 }}>{rang + 1}.</span>
                            )}
                            {label}
                          </span>
                          <div style={{ display: "inline-flex", gap: 3 }}>
                            {(["play", "death", "tap", "return", "end_of_turn", "start_of_turn", "attack", "draw", "low_hp", "wound", "delay"] as const).map(mode => {
                              const allowed = mode === "play" || allowedModes.has(mode);
                              const active = mode === "play" ? !keywordModes[kw] : keywordModes[kw] === mode;
                              // attack = #E735F6 : la couleur réelle de l'icône en jeu
                              // (l'ancien #9b59b6 violet se confondait avec low_hp #8B5CF6).
                              const color = mode === "play" ? "#333" : mode === "death" ? "#a83232" : mode === "tap" ? "#F68D09" : mode === "return" ? "#3a7dd4" : mode === "attack" ? "#E735F6" : mode === "draw" ? "#17b6c4" : mode === "low_hp" ? "#8B5CF6" : mode === "wound" ? "#B6E62E" : mode === "start_of_turn" ? "#A9B8CC" : mode === "delay" ? "#D4A373" : "#2faa3f";
                              const glyph = mode === "play" ? "⚡" : mode === "death" ? "💀" : mode === "tap" ? "⟲" : mode === "return" ? "↩" : mode === "attack" ? "⚔" : mode === "draw" ? "📥" : mode === "low_hp" ? "🩸" : mode === "wound" ? "🩹" : mode === "start_of_turn" ? "🌅" : mode === "delay" ? "⏳" : "⌛";
                              return (
                                <button
                                  key={mode}
                                  disabled={!allowed}
                                  onClick={() => setKeywordModes(prev => {
                                    const next = { ...prev };
                                    if (mode === "play") delete next[kw];
                                    else next[kw] = mode;
                                    return next;
                                  })}
                                  title={mode === "play" ? "À l'arrivée en jeu (défaut)" : mode === "death" ? "À la mort (deathrattle)" : mode === "tap" ? "Activable (tap / engagement)" : mode === "return" ? "Au retour en main" : mode === "attack" ? "À l'attaque" : mode === "draw" ? "Quand cette carte est piochée" : mode === "low_hp" ? "Quand votre héros passe sous 15 PV (une seule fois)" : mode === "wound" ? "Blessure : quand elle subit des dégâts sans mourir (à chaque blessure)" : mode === "start_of_turn" ? "Au début du tour (après la pioche)" : mode === "delay" ? "Retard X : une seule fois, au début du X-ième tour suivant, si l'unité est encore en jeu" : "À la fin du tour"}
                                  style={{
                                    width: 22, height: 22, borderRadius: 4,
                                    background: active ? color : "transparent",
                                    border: `1px solid ${allowed ? color : "#ddd"}`,
                                    color: active ? "#fff" : (allowed ? color : "#ccc"),
                                    fontSize: 11, fontWeight: 700, cursor: allowed ? "pointer" : "not-allowed",
                                    padding: 0, lineHeight: 1, opacity: allowed ? 1 : 0.4,
                                  }}
                                >{glyph}</button>
                              );
                            })}
                            {keywordModes[kw] === "delay" && (
                              <select value={keywordDelay[kw] ?? 1} title="Retard : nombre de tours avant le déclenchement"
                                onChange={e => setKeywordDelay(prev => ({ ...prev, [kw]: Number(e.target.value) }))}
                                style={{ height: 22, fontSize: 10, border: "1px solid #D4A373", borderRadius: 4, color: "#8a5a2b" }}>
                                {[1, 2, 3].map(n => <option key={n} value={n}>⏳ {n}</option>)}
                              </select>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}


            {/* Effect text */}
            <div style={{ marginBottom: 8 }}>
              <div style={S.label}>Texte d&apos;effet</div>
              <textarea value={(editFields.effect_text as string) || ""} onChange={e => updateField("effect_text", e.target.value)} style={S.textarea} />
            </div>

            {/* Flavor text */}
            <div style={{ marginBottom: 8 }}>
              <div style={S.label}>Texte d&apos;ambiance</div>
              <textarea value={(editFields.flavor_text as string) || ""} onChange={e => updateField("flavor_text", e.target.value)} style={S.textarea} />
            </div>

            {/* Illustration prompt + régénération IA */}
            <div style={{ marginBottom: 8 }}>
              <div style={S.label}>Prompt illustration</div>
              <StyleGuidePicker
                faction={editFields.faction as string | undefined}
                value={(editFields.style_guide_id as number | null) ?? null}
                onChange={(id) => updateField("style_guide_id", id)}
              />
              <textarea value={(editFields.illustration_prompt as string) || ""} onChange={e => updateField("illustration_prompt", e.target.value)} style={S.textarea} />
              <button
                onClick={handleGeneratePrompt}
                disabled={generatingPrompt}
                style={{ ...S.btn("#333"), marginTop: 6, width: "100%", opacity: generatingPrompt ? 0.5 : 1 }}
              >
                {generatingPrompt ? "Génération…" : "🤖 Régénérer le prompt par IA"}
              </button>
            </div>

            {/* Convocation token (creature ou sort, X ou simple) — un seul
                champ FK partagé : `card.convocation_token_id`. */}
            {(
              ((editFields.keywords as string[]) || []).some(k => k === "convocation" || k === "convocation_simple") ||
              ((editFields.spell_keywords as SpellKeywordInstance[]) || []).some(k => k.id === "convocation_simple")
            ) && (
              <div style={{ marginBottom: 8 }}>
                <div style={S.label}>Token convocation</div>
                <TokenCascadePicker
                  value={(editFields.convocation_token_id as number | null) ?? null}
                  onChange={(id) => updateField("convocation_token_id", id)}
                  tokens={tokenTemplates}
                  compact
                />
              </div>
            )}

            {/* Lycanthropie token (if keyword present) */}
            {((editFields.keywords as string[]) || []).includes("lycanthropie") && (
              <div style={{ marginBottom: 8 }}>
                <div style={S.label}>Token lycanthropie</div>
                <TokenCascadePicker
                  value={(editFields.lycanthropie_token_id as number | null) ?? null}
                  onChange={(id) => updateField("lycanthropie_token_id", id)}
                  tokens={tokenTemplates}
                  compact
                />
              </div>
            )}

            {/* Entraide — race targeted by the cost reduction (if keyword present) */}
            {((editFields.keywords as string[]) || []).includes("entraide") && (
              <div style={{ marginBottom: 8 }}>
                <div style={S.label}>🤝 Race cible (Entraide)</div>
                <select
                  value={(editFields.entraide_race as string) || ""}
                  onChange={e => updateField("entraide_race", e.target.value || null)}
                  style={S.select}
                >
                  <option value="">-- Choisir une race --</option>
                  {getAllRaces().sort().map(r => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
              </div>
            )}

            {/* Renforcement (créature, self-buff) — bloc unifié +ATK (X) / +PV (Y),
                identique à la Forge de création. */}
            {((editFields.keywords as string[]) || []).includes("renforcement") && porteStats && (
              <div style={{ marginBottom: 8, padding: "8px 10px", borderRadius: 6, border: "1px solid #cfe8d4", background: "#f0fff4" }}>
                <div style={{ ...S.label, color: "#1e7d3b", marginBottom: 6 }}>⬆️ RENFORCEMENT (SUR SOI)</div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ fontSize: 9, color: "#27ae60" }}>+ATK (X)</span>
                  <input
                    type="number" min={0} max={20} value={keywordXValues["renforcement"] ?? 1}
                    onChange={e => setKeywordXValues(prev => ({ ...prev, ["renforcement"]: Math.max(0, Math.min(20, parseInt(e.target.value) || 0)) }))}
                    style={{ width: 48, padding: "2px 6px", borderRadius: 4, border: "1px solid #cfe8d4", fontSize: 11, textAlign: "center" }}
                  />
                  <span style={{ fontSize: 9, color: "#27ae60" }}>+PV (Y)</span>
                  <input
                    type="number" min={0} max={20} value={rfY}
                    onChange={e => setRfY(Math.max(0, parseInt(e.target.value) || 0))}
                    style={{ width: 48, padding: "2px 6px", borderRadius: 4, border: "1px solid #cfe8d4", fontSize: 11, textAlign: "center" }}
                  />
                </div>
              </div>
            )}

            {/* Discipline +X/+Y — Renforcement sur soi, mais seulement si tous
                les coûts du plateau ont la même parité que le sien. */}
            {((editFields.keywords as string[]) || []).includes("discipline") && porteStats && (
              <div style={{ marginBottom: 8, padding: "8px 10px", borderRadius: 6, border: "1px solid #c8d4e6", background: "#eff5ff" }}>
                <div style={{ ...S.label, color: "#2c4f7c", marginBottom: 6 }}>🎖️ DISCIPLINE (SUR SOI, PARITÉ DU PLATEAU)</div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ fontSize: 9, color: "#3d6da8" }}>+ATK (X)</span>
                  <input
                    type="number" min={0} max={20} value={keywordXValues["discipline"] ?? 1}
                    onChange={e => setKeywordXValues(prev => ({ ...prev, ["discipline"]: Math.max(0, Math.min(20, parseInt(e.target.value) || 0)) }))}
                    style={{ width: 48, padding: "2px 6px", borderRadius: 4, border: "1px solid #c8d4e6", fontSize: 11, textAlign: "center" }}
                  />
                  <span style={{ fontSize: 9, color: "#3d6da8" }}>+PV (Y)</span>
                  <input
                    type="number" min={0} max={20} value={dscY}
                    onChange={e => setDscY(Math.max(0, parseInt(e.target.value) || 0))}
                    style={{ width: 48, padding: "2px 6px", borderRadius: 4, border: "1px solid #c8d4e6", fontSize: 11, textAlign: "center" }}
                  />
                </div>
              </div>
            )}

            {/* Usurpation +X/+Y — Renforcement multiplié par les cartes adverses
                jouées depuis la main pendant la partie. */}
            {((editFields.keywords as string[]) || []).includes("usurpation") && porteStats && (
              <div style={{ marginBottom: 8, padding: "8px 10px", borderRadius: 6, border: "1px solid #e6d8b0", background: "#fff9e8" }}>
                <div style={{ ...S.label, color: "#7a5a12", marginBottom: 6 }}>⚜️ USURPATION (PAR CARTE ADVERSE JOUÉE)</div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ fontSize: 9, color: "#9a7420" }}>+ATK (X)</span>
                  <input
                    type="number" min={0} max={20} value={keywordXValues["usurpation"] ?? 1}
                    onChange={e => setKeywordXValues(prev => ({ ...prev, ["usurpation"]: Math.max(0, Math.min(20, parseInt(e.target.value) || 0)) }))}
                    style={{ width: 48, padding: "2px 6px", borderRadius: 4, border: "1px solid #e6d8b0", fontSize: 11, textAlign: "center" }}
                  />
                  <span style={{ fontSize: 9, color: "#9a7420" }}>+PV (Y)</span>
                  <input
                    type="number" min={0} max={20} value={usY}
                    onChange={e => setUsY(Math.max(0, parseInt(e.target.value) || 0))}
                    style={{ width: 48, padding: "2px 6px", borderRadius: 4, border: "1px solid #e6d8b0", fontSize: 11, textAlign: "center" }}
                  />
                </div>
              </div>
            )}

            {/* Fortifier +X/+Y — +X ATK / +Y PV permanent à la 1re créature du
                deck. Même panneau X/Y dédié que Renforcement. */}
            {((editFields.keywords as string[]) || []).includes("fortifier") && porteStats && (
              <div style={{ marginBottom: 8, padding: "8px 10px", borderRadius: 6, border: "1px solid #d4d9e8", background: "#f2f5ff" }}>
                <div style={{ ...S.label, color: "#3b5a7d", marginBottom: 6 }}>🛠️ FORTIFIER (1RE CRÉATURE DU DECK)</div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ fontSize: 9, color: "#4a6fa5" }}>+ATK (X)</span>
                  <input
                    type="number" min={0} max={20} value={keywordXValues["fortifier"] ?? 1}
                    onChange={e => setKeywordXValues(prev => ({ ...prev, ["fortifier"]: Math.max(0, Math.min(20, parseInt(e.target.value) || 0)) }))}
                    style={{ width: 48, padding: "2px 6px", borderRadius: 4, border: "1px solid #d4d9e8", fontSize: 11, textAlign: "center" }}
                  />
                  <span style={{ fontSize: 9, color: "#4a6fa5" }}>+PV (Y)</span>
                  <input
                    type="number" min={0} max={20} value={foY}
                    onChange={e => setFoY(Math.max(0, parseInt(e.target.value) || 0))}
                    style={{ width: 48, padding: "2px 6px", borderRadius: 4, border: "1px solid #d4d9e8", fontSize: 11, textAlign: "center" }}
                  />
                </div>
              </div>
            )}

            {/* Compagnons — cartes liées mélangées dans le deck (créature). Côté
                sort, la même donnée s'édite dans la liste unique d'effets. */}
            {((editFields.keywords as string[]) || []).includes("compagnons") && porteStats && (
              <div style={{ marginBottom: 8 }}>
                <LinkedCardsPicker value={compagnonsCardIds} onChange={setCompagnonsCardIds} accent="#8a6d3b" />
              </div>
            )}
            {/* Transformation (créature) : la carte cible, une seule. */}
            {((editFields.keywords as string[]) || []).includes("transformation") && porteStats && (
              <div style={{ marginBottom: 8 }}>
                <LinkedCardsPicker title="🦋 Transformation — se transforme en (1 carte)" value={transformationCardIds}
                  onChange={(ids) => setTransformationCardIds(ids.slice(-1))} accent="#8e44ad" />
              </div>
            )}
            {/* Tuteur (créature) : cartes ajoutées en main. */}
            {((editFields.keywords as string[]) || []).includes("tuteur") && porteStats && (
              <div style={{ marginBottom: 8 }}>
                <LinkedCardsPicker title="🎓 Tuteur — cartes ajoutées en main" value={tuteurCardIds} onChange={setTuteurCardIds} accent="#8a6d3b" />
              </div>
            )}

            {/* Invocations multiples — un coût par invocation (créature). Côté
                sort, la même donnée s'édite dans la liste unique d'effets. */}
            {((editFields.keywords as string[]) || []).includes("invocations_multiples") && porteStats && (
              <div style={{ marginBottom: 8 }}>
                <CostListEditor
                  value={invocCosts} onChange={setInvocCosts} accent="#8a6d3b"
                  race={invocRace} alliance={invocAlliance} faction={invocFaction}
                  onRestrictChange={(r) => { setInvocRace(r.race ?? ""); setInvocAlliance(r.alliance ?? ""); setInvocFaction(r.faction ?? ""); }}
                />
              </div>
            )}

            {/* Affaiblissement (créature) — bloc unifié -ATK (X) / -PV (Y),
                identique à la Forge de création. */}
            {((editFields.keywords as string[]) || []).includes("affaiblissement") && porteStats && (
              <div style={{ marginBottom: 8, padding: "8px 10px", borderRadius: 6, border: "1px solid #f5cfcf", background: "#fff0f0" }}>
                <div style={{ ...S.label, color: "#992c2c", marginBottom: 6 }}>🔻 AFFAIBLISSEMENT</div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ fontSize: 9, color: "#c0392b" }}>-ATK (X)</span>
                  <input
                    type="number" min={0} max={20} value={keywordXValues["affaiblissement"] ?? 1}
                    onChange={e => setKeywordXValues(prev => ({ ...prev, ["affaiblissement"]: Math.max(0, Math.min(20, parseInt(e.target.value) || 0)) }))}
                    style={{ width: 48, padding: "2px 6px", borderRadius: 4, border: "1px solid #f5cfcf", fontSize: 11, textAlign: "center" }}
                  />
                  <span style={{ fontSize: 9, color: "#c0392b" }}>-PV (Y)</span>
                  <input
                    type="number" min={0} max={20} value={afY}
                    onChange={e => setAfY(Math.max(0, parseInt(e.target.value) || 0))}
                    style={{ width: 48, padding: "2px 6px", borderRadius: 4, border: "1px solid #f5cfcf", fontSize: 11, textAlign: "center" }}
                  />
                </div>
              </div>
            )}

            {/* Force des ancêtres — bloc unifié +ATK (X) / +PV (Y), actif tant que
                le cimetière du propriétaire compte ≥7 créatures. Affiché AUSSI sur
                un SORT qui la confère : son `y` y est bel et bien persisté (cf. la
                branche sans garde !isSpellCard plus haut), seul le champ manquait
                — le +PV d'une carte comme « Éveil des Premiers-Nés » était donc
                inaccessible depuis l'édition. */}
            {((editFields.keywords as string[]) || []).includes("force_des_ancetres") && (
              <div style={{ marginBottom: 8, padding: "8px 10px", borderRadius: 6, border: "1px solid #d9cfe8", background: "#f8f4ff" }}>
                <div style={{ ...S.label, color: "#6b4fa0", marginBottom: 6 }}>🪬 FORCE DES ANCÊTRES (≥7 créatures au cimetière)</div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ fontSize: 9, color: "#6b4fa0" }}>+ATK (X)</span>
                  <input
                    type="number" min={0} max={20} value={keywordXValues["force_des_ancetres"] ?? 1}
                    onChange={e => setKeywordXValues(prev => ({ ...prev, ["force_des_ancetres"]: Math.max(0, Math.min(20, parseInt(e.target.value) || 0)) }))}
                    style={{ width: 48, padding: "2px 6px", borderRadius: 4, border: "1px solid #d9cfe8", fontSize: 11, textAlign: "center" }}
                  />
                  <span style={{ fontSize: 9, color: "#6b4fa0" }}>+PV (Y)</span>
                  <input
                    type="number" min={0} max={20} value={fdaY}
                    onChange={e => setFdaY(Math.max(0, parseInt(e.target.value) || 0))}
                    style={{ width: 48, padding: "2px 6px", borderRadius: 4, border: "1px solid #d9cfe8", fontSize: 11, textAlign: "center" }}
                  />
                </div>
              </div>
            )}

            {/* Seuil Sacrificiel — jumeau du bloc ci-dessus (même paire +X/+Y,
                condition sur le DECK au lieu du cimetière). Le champ Y était
                absent : le panneau « Valeurs X » générique n'affiche qu'un seul
                nombre, et le moteur retombait donc sur son défaut y = 1 pour
                toute carte passée par cet éditeur. */}
            {((editFields.keywords as string[]) || []).includes("seuil_sacrificiel") && (
              <div style={{ marginBottom: 8, padding: "8px 10px", borderRadius: 6, border: "1px solid #d9cfe8", background: "#f8f4ff" }}>
                <div style={{ ...S.label, color: "#6b4fa0", marginBottom: 6 }}>📉 SEUIL SACRIFICIEL (deck ≤ {SEUIL_DECK_THRESHOLD} cartes)</div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ fontSize: 9, color: "#6b4fa0" }}>+ATK (X)</span>
                  <input
                    type="number" min={0} max={20} value={keywordXValues["seuil_sacrificiel"] ?? 1}
                    onChange={e => setKeywordXValues(prev => ({ ...prev, ["seuil_sacrificiel"]: Math.max(0, Math.min(20, parseInt(e.target.value) || 0)) }))}
                    style={{ width: 48, padding: "2px 6px", borderRadius: 4, border: "1px solid #d9cfe8", fontSize: 11, textAlign: "center" }}
                  />
                  <span style={{ fontSize: 9, color: "#6b4fa0" }}>+PV (Y)</span>
                  <input
                    type="number" min={0} max={20} value={ssY}
                    onChange={e => setSsY(Math.max(0, parseInt(e.target.value) || 0))}
                    style={{ width: 48, padding: "2px 6px", borderRadius: 4, border: "1px solid #d9cfe8", fontSize: 11, textAlign: "center" }}
                  />
                </div>
              </div>
            )}

            {/* Pureté — jumelle des deux blocs ci-dessus, condition inverse :
                cimetière VIDE. Même piège, mêmes quatre morceaux (état,
                chargement, sauvegarde, champ) — cf. xy-editor-coverage.test.ts. */}
            {((editFields.keywords as string[]) || []).includes("positionnement") && (porteStats || editFields.card_type === "spell") && (
              <div data-reglage-positionnement style={{ marginBottom: 8, padding: "8px 10px", borderRadius: 6, border: "1px solid #bfe0d6", background: "#f2faf7" }}>
                <div style={{ ...S.label, color: "#2f7d6b", marginBottom: 6 }}>📍 POSITIONNEMENT ({editFields.card_type === "spell" ? "place exigée de l'unité qui le reçoit" : "place sur le plateau"})</div>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <PositionButtons value={positionExigee} onChange={setPositionExigee} />
                  <span style={{ fontSize: 9, color: "#2f7d6b" }}>+ATK (X)</span>
                  <input
                    type="number" min={0} max={20} value={keywordXValues["positionnement"] ?? 1}
                    onChange={e => setKeywordXValues(prev => ({ ...prev, ["positionnement"]: Math.max(0, Math.min(20, parseInt(e.target.value) || 0)) }))}
                    style={{ width: 48, padding: "2px 6px", borderRadius: 4, border: "1px solid #bfe0d6", fontSize: 11, textAlign: "center" }}
                  />
                  <span style={{ fontSize: 9, color: "#2f7d6b" }}>+PV (Y)</span>
                  <input
                    type="number" min={0} max={20} value={posY}
                    onChange={e => setPosY(Math.max(0, parseInt(e.target.value) || 0))}
                    style={{ width: 48, padding: "2px 6px", borderRadius: 4, border: "1px solid #bfe0d6", fontSize: 11, textAlign: "center" }}
                  />
                </div>
              </div>
            )}
            {((editFields.keywords as string[]) || []).includes("purete") && (
              <div style={{ marginBottom: 8, padding: "8px 10px", borderRadius: 6, border: "1px solid #d9cfe8", background: "#f8f4ff" }}>
                <div style={{ ...S.label, color: "#6b4fa0", marginBottom: 6 }}>🕊️ PURETÉ (cimetière vide)</div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ fontSize: 9, color: "#6b4fa0" }}>+ATK (X)</span>
                  <input
                    type="number" min={0} max={20} value={keywordXValues["purete"] ?? 1}
                    onChange={e => setKeywordXValues(prev => ({ ...prev, ["purete"]: Math.max(0, Math.min(20, parseInt(e.target.value) || 0)) }))}
                    style={{ width: 48, padding: "2px 6px", borderRadius: 4, border: "1px solid #d9cfe8", fontSize: 11, textAlign: "center" }}
                  />
                  <span style={{ fontSize: 9, color: "#6b4fa0" }}>+PV (Y)</span>
                  <input
                    type="number" min={0} max={20} value={purY}
                    onChange={e => setPurY(Math.max(0, parseInt(e.target.value) || 0))}
                    style={{ width: 48, padding: "2px 6px", borderRadius: 4, border: "1px solid #d9cfe8", fontSize: 11, textAlign: "center" }}
                  />
                </div>
              </div>
            )}

            {/* Invention (créature) — +ATQ/+PV de la pièce et capacité ajoutée à la machine. */}
            {((editFields.keywords as string[]) || []).includes("invention") && porteStats && (
              <div style={{ marginBottom: 8, padding: "8px 10px", borderRadius: 6, border: "1px solid #e8d2bd", background: "#fffaf3" }}>
                <div style={{ ...S.label, color: "#b87333", marginBottom: 6 }}>⚙️ INVENTION (pièce de machine)</div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ fontSize: 9, color: "#b87333" }}>+ATK (X)</span>
                  <input
                    type="number" min={0} max={20} value={keywordXValues["invention"] ?? 1}
                    onChange={e => setKeywordXValues(prev => ({ ...prev, ["invention"]: Math.max(0, Math.min(20, parseInt(e.target.value) || 0)) }))}
                    style={{ width: 48, padding: "2px 6px", borderRadius: 4, border: "1px solid #e8d2bd", fontSize: 11, textAlign: "center" }}
                  />
                  <span style={{ fontSize: 9, color: "#b87333" }}>+PV (Y)</span>
                  <input
                    type="number" min={0} max={20} value={invY}
                    onChange={e => setInvY(Math.max(0, parseInt(e.target.value) || 0))}
                    style={{ width: 48, padding: "2px 6px", borderRadius: 4, border: "1px solid #e8d2bd", fontSize: 11, textAlign: "center" }}
                  />
                </div>
                <MachinePartEditor value={inventionPart} onChange={p => setInventionPart(prev => ({ ...prev, ...p }))} />
              </div>
            )}

            {/* Déchainement (créature) — bloc unifié X (nombre de sorts) / Y (coût),
                identique à la Forge de création. */}
            {((editFields.keywords as string[]) || []).includes("dechainement") && porteStats && (
              <div style={{ marginBottom: 8, padding: "8px 10px", borderRadius: 6, border: "1px solid #e8cfc0", background: "#fff6f0" }}>
                <div style={{ ...S.label, color: "#b3541e", marginBottom: 6 }}>🌋 DÉCHAINEMENT</div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ fontSize: 9, color: "#b3541e" }}>Actions (X)</span>
                  <input
                    type="number" min={1} max={10} value={keywordXValues["dechainement"] ?? 1}
                    onChange={e => setKeywordXValues(prev => ({ ...prev, ["dechainement"]: Math.max(1, Math.min(10, parseInt(e.target.value) || 1)) }))}
                    style={{ width: 48, padding: "2px 6px", borderRadius: 4, border: "1px solid #e8cfc0", fontSize: 11, textAlign: "center" }}
                  />
                  <span style={{ fontSize: 9, color: "#b3541e" }}>Coût (Y)</span>
                  <input
                    type="number" min={1} max={10} value={dcY ?? ""} placeholder="∞" title="Vide = actions de n'importe quel coût"
                    onChange={e => setDcY(e.target.value === "" ? null : Math.max(1, Math.min(10, parseInt(e.target.value) || 1)))}
                    style={{ width: 48, padding: "2px 6px", borderRadius: 4, border: "1px solid #e8cfc0", fontSize: 11, textAlign: "center" }}
                  />
                  <BoutonCoutLibre compact libre={dcY == null} label="tout coût" title="N'importe quel coût (re-cliquer pour revenir à Y = 1)" onToggle={() => setDcY(dcY == null ? 1 : null)} />
                  <label title={`Coût tiré au hasard entre 1 et ${dcY ?? 1} pour chaque action jouée.`} style={{ display: "inline-flex", alignItems: "center", gap: 2, fontSize: 9, color: dcRandomY ? "#b3541e" : "#666", cursor: "pointer", fontWeight: dcRandomY ? 700 : 400 }}><input type="checkbox" checked={dcRandomY && dcY != null} disabled={dcY == null} onChange={e => setDcRandomY(e.target.checked)} />?</label>
                </div>
              </div>
            )}

            {/* Liste unique d'effets — sur un sort, elle héberge AUSSI les
                mécaniques curées (spell_keywords), comme la forge. La grille de
                cases au-dessus reste disponible (bascule rapide côté admin) :
                les deux vues éditent le même editFields.spell_keywords, donc
                elles restent synchronisées. */}
            <div style={{ marginTop: 10, borderTop: "1px solid #eee", paddingTop: 8 }}>
              <ComposedEffectsEditor
                value={composedCaps}
                onChange={(next) => setComposedCaps(positionnerNouveaux(next))}
                isUnit={porteStats} pourObjet={editFields.card_type === "item"}
                tokenTemplates={tokenTemplates}
                {...(editFields.card_type === "spell" ? {
                  curated: (editFields.spell_keywords as SpellKeywordInstance[]) || [],
                  onCuratedChange: (next: SpellKeywordInstance[]) => updateField("spell_keywords", next),
                  dons: (editFields.keywords as string[] | undefined) ?? [],
                } : {})}
              />
            </div>

            {/* Convocations multiples — applies whether the trigger is a
                creature on_play (keyword "convocations_multiples") or a
                spell cast (spell_keyword "invocation_multiple"). Both read
                the same `convocation_tokens` JSONB array. */}
            {(
              ((editFields.keywords as string[]) || []).includes("convocations_multiples") ||
              ((editFields.spell_keywords as SpellKeywordInstance[]) || []).some(k => k.id === "invocation_multiple")
            ) && (() => {
              const tokens = (editFields.convocation_tokens as { token_id: number; attack?: number; health?: number }[]) || [];
              const setTokens = (next: typeof tokens) => updateField("convocation_tokens", next);
              return (
                <div style={{ marginBottom: 8, padding: 8, borderRadius: 6, border: "1px solid #9b59b633", background: "#f9f0ff" }}>
                  <div style={{ ...S.label, color: "#9b59b6" }}>Tokens à invoquer</div>
                  {tokens.map((tok, idx) => {
                    const tmpl = tokenTemplates.find(t => t.id === tok.token_id);
                    return (
                      <div key={idx} style={{ marginTop: 6, padding: 6, borderRadius: 5, background: "#fff", border: "1px solid #9b59b622" }}>
                        <TokenCascadePicker
                          value={tok.token_id ?? null}
                          onChange={(newId) => setTokens(tokens.map((t, i) => i === idx ? { ...t, token_id: newId ?? 0 } : t))}
                          tokens={tokenTemplates}
                          compact
                        />
                        <div style={{ display: "flex", gap: 6, alignItems: "center", marginTop: 4 }}>
                          <span style={{ fontSize: 8, color: "#999", letterSpacing: 1 }}>OVERRIDE :</span>
                          <input type="number" min={0} max={20}
                            value={tok.attack ?? ""}
                            placeholder={tmpl ? String(tmpl.attack) : "ATK"}
                            onChange={e => setTokens(tokens.map((t, i) => i === idx ? { ...t, attack: e.target.value ? Math.max(0, parseInt(e.target.value)) : undefined } : t))}
                            style={{ width: 36, padding: "2px", borderRadius: 4, border: "1px solid #e74c3c44", fontSize: 10, textAlign: "center", color: "#e74c3c", fontFamily: "'Cinzel',serif" }} title="ATK override" />
                          <span style={{ fontSize: 8, color: "#999" }}>/</span>
                          <input type="number" min={1} max={20}
                            value={tok.health ?? ""}
                            placeholder={tmpl ? String(tmpl.health) : "DEF"}
                            onChange={e => setTokens(tokens.map((t, i) => i === idx ? { ...t, health: e.target.value ? Math.max(1, parseInt(e.target.value)) : undefined } : t))}
                            style={{ width: 36, padding: "2px", borderRadius: 4, border: "1px solid #f1c40f44", fontSize: 10, textAlign: "center", color: "#f1c40f", fontFamily: "'Cinzel',serif" }} title="DEF override" />
                          <button onClick={() => setTokens(tokens.filter((_, i) => i !== idx))}
                            style={{ marginLeft: "auto", padding: "1px 7px", borderRadius: 3, border: "1px solid #f5a3a3", background: "#fde8e8", color: "#e74c3c", fontSize: 9, cursor: "pointer" }}>×</button>
                        </div>
                      </div>
                    );
                  })}
                  <button onClick={() => setTokens([...tokens, { token_id: 0 }])}
                    style={{ marginTop: 6, padding: "3px 10px", borderRadius: 4, border: "1px solid #9b59b644", background: "#fff", color: "#9b59b6", fontSize: 9, cursor: "pointer", fontFamily: "'Cinzel',serif" }}>
                    + Ajouter un token
                  </button>
                </div>
              );
            })()}

            {/* Save result */}
            {saveResult && (
              <div style={{ padding: "6px 10px", borderRadius: 5, marginBottom: 8, fontSize: 10, fontFamily: "'Cinzel',serif",
                background: saveResult.ok ? "#e8f5e9" : "#fde8e8", color: saveResult.ok ? "#2e7d32" : "#e74c3c",
                border: `1px solid ${saveResult.ok ? "#a5d6a7" : "#f5a3a3"}`,
              }}>{saveResult.msg}</div>
            )}

            {/* Actions */}
            <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
              <button onClick={handleSave} disabled={saving} style={{ ...S.btn("#333"), flex: 1, opacity: saving ? 0.5 : 1 }}>
                {saving ? "Sauvegarde..." : "Sauvegarder"}
              </button>
              {deleteConfirmId === selectedCard.id ? (
                <div style={{ display: "flex", gap: 4 }}>
                  <button onClick={() => handleDelete(selectedCard.id)} style={S.btn("#e74c3c")}>Confirmer</button>
                  <button onClick={() => setDeleteConfirmId(null)} style={S.btn("#888")}>Annuler</button>
                </div>
              ) : (
                <button onClick={() => setDeleteConfirmId(selectedCard.id)} style={S.btn("#e74c3c")}>Supprimer</button>
              )}
            </div>

            {/* Close */}
            <button onClick={() => { setSelectedCard(null); setEditFields({}); }} style={{ ...S.btn("#f5f5f5", "#888"), width: "100%" }}>
              Fermer
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
