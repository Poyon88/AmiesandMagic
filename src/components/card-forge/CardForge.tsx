'use client';

import AssistedForge from "@/components/card-forge/AssistedForge";
import StyleGuidesForge from "@/components/card-forge/StyleGuidesForge";
import StyleGuidePicker, { useStyleGuides } from "@/components/card-forge/StyleGuidePicker";
import { formatStyleGuideForPrompt } from "@/lib/ai/style-guide";
import { useState, useCallback, useEffect, useRef } from "react";
import PlancherAleatoireInput from "@/components/card-forge/PlancherAleatoireInput";
import BoutonCoutLibre from "@/components/card-forge/BoutonCoutLibre";
import ExileGlyph from "@/components/cards/ExileGlyph";
import { REPLI_TEINTE, REPLI_GLYPHE, RETRAITE_TEINTE, RETRAITE_GLYPHE } from "@/lib/game/repli-theme";
import { EVEIL_TEINTE, EVEIL_GLYPHE } from "@/lib/game/eveil-theme";
import { OBJET_TEINTE, OBJET_GLYPHE } from "@/lib/game/objet-theme";
import { SELECTABLE_IMAGE_MODELS } from "@/lib/ai/image-models";
import { useTranslations } from "next-intl";
import Image from "next/image";
import Link from "next/link";
import { generateCardStats, buildId } from "@/lib/card-engine/generator";
import { getAllRaces, alignementAEnregistrer, RARITIES, FACTIONS, FACTION_UNIVERSELLE, TYPES, KEYWORDS, CREATURE_LABEL_TO_ENGINE_ID, RARITY_WEIGHTS_BY_MANA, RARITY_MAP, ALIGNMENTS, CURATED_KEYWORD_MODES, getClanNamesForRace, getAllClanNames, getFactionForRace, getFactionDisplayName, getRarityLabel } from "@/lib/card-engine/constants";
import CardVisual, { KEYWORD_SYMBOLS } from "./CardVisual";
import ComposedEffectsEditor, { BONUS_BENEFICIAIRE_FORGE, RecipientButtons, ScopeButtons } from "./ComposedEffectsEditor";
import PositionButtons from "./PositionButtons";
import { positionValide, type Position } from "@/lib/game/position";
import BalanceEditor from "./BalanceEditor";
import { applyBalanceOverrides, type BalanceOverrides } from "@/lib/card-engine/balance";
import CostListEditor from "./CostListEditor";
import LinkedCardsPicker, { invalidateLinkedCardsCatalog } from "./LinkedCardsPicker";
import MachinePartEditor, { type MachinePartValue } from "./MachinePartEditor";
import KeywordIcon from "@/components/shared/KeywordIcon";
import type { CardType, Keyword, KeywordMode, SpellKeywordInstance, SpellComposableEffects, CardSet, GameFormat, TokenTemplate, ConvocationTokenDef } from "@/lib/game/types";
import TokenCascadePicker from "@/components/admin/TokenCascadePicker";
import { SPELL_KEYWORDS, ALL_SPELL_KEYWORDS, SPELL_KEYWORD_LABELS } from "@/lib/game/spell-keywords";
import { ALL_KEYWORDS, KEYWORD_LABELS } from "@/lib/game/keyword-labels";
import { ABILITIES, abilityIconKeys, COUT_OPTIONNEL, creatureEngineId, RANDOM_X_ABILITY_IDS, XY_ABILITY_IDS, isItemAuthorable, isTokenAuthorable, tokenRequiresMode, TOKEN_FIRING_MODES, type AbilityDef } from "@/lib/game/abilities";
import { FORGE_TO_GAME_KEYWORD, GAME_TO_FORGE_KEYWORD, LIBELLE_MODE_DON, buildKeywordInstances, grantModesFor } from "@/lib/card-forge/keyword-instances";
import { movePowerUnified, unifiedPowerList } from "@/lib/card-forge/power-order";
import { positionAfterExisting } from "@/lib/game/composed-position";
import { describeComposedCap } from "@/lib/game/composed-display";
import type { SpellKeywordId, Capability, CapabilityTrigger, Card } from "@/lib/game/types";
import { deriveCapabilities } from "@/lib/game/capability-adapter";
import { scoreCarte } from "@/lib/card-engine/card-points";
import { getBareme } from "@/lib/card-engine/bareme";
import BudgetDetail from "@/components/card-forge/BudgetDetail";
import CardEditor from "@/components/admin/CardEditor";
import NewsForge from "@/components/card-forge/NewsForge";
import { CARD_BACK_FRAMES, autoTrimDarkBorders, composeCardBack, getCardBackFrame } from "@/lib/card-back-frames";
import { AURA_SOI_OU_TOUTES, creatureScopes, porteeValide } from "@/lib/game/target-scope";
import type { TargetScope } from "@/lib/game/types";
import { correspondRecherche } from "@/lib/card-forge/recherche-capacites";
import RetardSelect from "./RetardSelect";
import DureeEmblemeInput from "./DureeEmblemeInput";
import { AIDE_DU_MOIS, DU_MOIS, OptionsMois, useEditions } from "@/components/admin/editionDuMois";

// ─── API CALL ────────────────────────────────────────────────────────────────

interface CardText {
  name: string;
  ability: string;
  flavorText: string;
  illustrationPrompt: string;
  /** Charte graphique appliquée par le serveur (null : clan sans charte). */
  styleGuideId?: number | null;
}

async function generateCardText(factionId: string, type: string, rarityId: string, stats: ReturnType<typeof generateCardStats>, raceId?: string, clanId?: string, styleGuideId?: number | null): Promise<CardText> {
  const response = await fetch('/api/cards/generate-text', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ factionId, type, rarityId, stats, raceId, clanId, styleGuideId: styleGuideId ?? undefined }),
  });
  if (!response.ok) return { name: 'Inconnu', ability: '—', flavorText: '', illustrationPrompt: '' };
  return response.json();
}

// Décode du base64 en octets de façon robuste cross-navigateur. Safari/WebKit
// rejette tout caractère hors-alphabet (espaces, retours-ligne insérés par
// certains modèles d'image, base64 URL-safe) avec « The string did not match
// the expected pattern. », là où Chrome est tolérant. On nettoie donc avant
// `atob` : suppression des blancs, normalisation URL-safe (-_ → +/), padding.
function base64ToBytes(base64: string) {
  let clean = (base64 ?? "")
    // Certains chemins amont peuvent livrer une data-URL complète : le préfixe
    // « data:image/…;base64, » ferait échouer atob (':' ';' ',' hors alphabet).
    .replace(/^data:[^,]*,/, "")
    .replace(/\s/g, "").replace(/-/g, "+").replace(/_/g, "/");
  const pad = clean.length % 4;
  if (pad) clean += "=".repeat(4 - pad);
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function base64ToBlobUrl(base64: string, mime: string): string {
  return URL.createObjectURL(new Blob([base64ToBytes(base64)], { type: mime }));
}

// Lit une réponse d'API de façon défensive. `res.json()` direct casse quand la
// réponse n'est PAS du JSON — page d'erreur de la passerelle (timeout de
// fonction Netlify sur la génération 2K, payload trop volumineux…) — et
// Safari/WebKit remonte alors son message générique « The string did not match
// the expected pattern. », incompréhensible pour l'admin. On lit donc le texte,
// on tente le parse, et à défaut on compose une erreur lisible (statut HTTP +
// début du corps).
async function readApiResponse(res: Response, fallbackError: string): Promise<Record<string, unknown>> {
  const raw = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = JSON.parse(raw);
  } catch {
    // Réponse non-JSON : on ne garde que le début (page HTML de la passerelle).
    if (!res.ok) {
      const snippet = raw.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 140);
      throw new Error(`${fallbackError} (HTTP ${res.status}${snippet ? ` — ${snippet}` : ""})`);
    }
  }
  if (!res.ok) throw new Error((data.error as string) || `${fallbackError} (HTTP ${res.status})`);
  return data;
}

// Recompresse une image base64 côté client (canvas, JPEG qualité 0.85, bord
// max `maxSize` px) avant un envoi au serveur. Les images générées en 2K
// (Imagen Ultra) pèsent plusieurs Mo une fois en base64 : postées brutes dans
// un JSON, elles peuvent dépasser la limite de payload des fonctions Netlify,
// qui répond alors par une page d'erreur non-JSON (cf. readApiResponse). Même
// approche que la sauvegarde des cartes (saveToGame), qui compresse déjà à
// 800 px. JPEG et non WebP : Safari ne sait pas ENCODER le webp via canvas et
// retomberait silencieusement sur du PNG, plus lourd.
async function compressBase64Image(
  base64: string,
  mime: string,
  maxSize = 800,
): Promise<{ base64: string; mime: string }> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      let w = img.width, h = img.height;
      if (w > maxSize || h > maxSize) {
        const ratio = Math.min(maxSize / w, maxSize / h);
        w = Math.round(w * ratio);
        h = Math.round(h * ratio);
      }
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) { resolve({ base64, mime }); return; }
      ctx.drawImage(img, 0, 0, w, h);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
      resolve({ base64: dataUrl.split(",")[1], mime: "image/jpeg" });
    };
    img.onerror = reject;
    img.src = `data:${mime};base64,${(base64 ?? "").replace(/^data:[^,]*,/, "").replace(/\s/g, "")}`;
  });
}

// ─── HELPERS ─────────────────────────────────────────────────────────────────

interface ForgeCard {
  id: string;
  name: string;
  faction: string;
  race: string;
  /** Seconde race (unité bi-race) — "" si aucune. */
  race2?: string;
  clan: string;
  cardAlignment: string;
  type: string;
  rarity: string;
  mana: number;
  attack: number | null;
  defense: number | null;
  power: number | null;
  keywords: string[];
  keywordXValues?: Record<string, number>;
  /** SÉLECTION AU HASARD par libellé : l'aperçu peint « 1 à X » et « X? ». */
  keywordRandomX?: Record<string, boolean>;
  /** Plancher A du « ? » par libellé : « A à X » / « A–X ». */
  keywordMinX?: Record<string, number>;
  /** +Y des mots-clés en paire de stats (Gloire, Renforcement, …) — cf. CardVisual. */
  keywordYValues?: Record<string, number>;
  keywordGrantScope?: Record<string, "all_allies">;
  keywordTargetScope?: Record<string, TargetScope>;
  /** Renforcement / Discipline donnés à elle-même (libellé forge → "self"). */
  keywordRecipient?: Record<string, "self">;
  keywordPosition?: Record<string, Position>;
  keywordNeutralise?: string;
  ability: string;
  flavorText: string;
  illustrationPrompt: string;
  /** Charte graphique qui a servi au prompt (enregistrée en `style_guide_id`). */
  styleGuideId?: number | null;
  budgetTotal: number;
  budgetUsed: number;
  generatedAt: string;
  convocationTokenId?: number | null;
  convocationTokenName?: string;
  convocationTokens?: ConvocationTokenDef[];
  lycanthropieTokenId?: number | null;
  entraideRace?: string;
  setName?: string;
  setIcon?: string;
  cardYear?: number;
  cardMonth?: number;
  spellKeywords?: SpellKeywordInstance[];
  // Alternative costs (cumulative with mana). 0 / undefined = inactive.
  lifeCost?: number;
  discardCost?: number;
  sacrificeCost?: number;
  /** EXIL : cartes retirées du dessus du deck pour jouer la carte. */
  exileCost?: number;
  topdeckCost?: number;
  retreatCost?: number;
  eveilCost?: number;
  /** OBJETS : coût d'équipement, second coût en mana payé à chaque équipement. */
  equipCost?: number;
  // Effets composés (modèle hybride) — pour l'aperçu CardVisual.
  capabilities?: Capability[] | null;
}

function Sec({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <div style={{ fontSize: 8, color: "#aaa", letterSpacing: 2, marginBottom: 7, textTransform: "uppercase" }}>{title}</div>
      {children}
    </div>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{ background: "#fff", border: "1px solid #e0e0e0", borderRadius: 8, padding: 18, boxShadow: "0 1px 4px rgba(0,0,0,0.04)" }}>
      <div style={{ fontSize: 9, color: "#999", letterSpacing: 1.5, marginBottom: 12 }}>{title}</div>
      {children}
    </div>
  );
}

function Btn({ onClick, label, color }: { onClick: () => void; label: string; color: string }) {
  return (
    <button onClick={onClick} style={{
      padding: "6px 14px", borderRadius: 6, cursor: "pointer",
      background: `${color}12`, border: `1px solid ${color}44`,
      color, fontFamily: "'Cinzel',serif", fontSize: 9.5, fontWeight: 700, letterSpacing: 0.8,
      transition: "all 0.2s",
    }}>{label}</button>
  );
}

// Couples +X/+Y dont le second membre a un état React DÉDIÉ (afY, rfY, glY,
// dcY, fdaY) et un panneau écrit à la main. Tous les AUTRES couples du registre
// sont pilotés génériquement par `keywordYValues` + le panneau dérivé.
//
// Une entrée oubliée ici est sans conséquence : la capacité tombe dans le
// traitement générique, qui affiche et persiste son Y. Le sens inverse était le
// piège — sans traitement générique, Pureté et Seuil Sacrificiel n'avaient
// AUCUN champ +PV dans la forge et repartaient avec le défaut moteur y = 1.
const XY_LABELS_Y_DEDIE: ReadonlySet<string> = new Set([
  "Affaiblissement -X/-Y", "Renforcement +X/+Y",
  "Gloire +X/+Y", "Déchainement X/Y", "Force des ancêtres +X/+Y",
]);

/** Couples dont le panneau dédié porte DÉJÀ le X : le laisser aussi sur la puce
 *  donnerait deux champs pour la même valeur. Les autres (Affaiblissement,
 *  Déchainement) gardent leur X sur la puce. */
const XY_LABELS_X_DANS_PANNEAU: ReadonlySet<string> = new Set([
  "Renforcement +X/+Y", "Gloire +X/+Y", "Force des ancêtres +X/+Y",
]);

/** Ce libellé est-il un couple +X/+Y traité GÉNÉRIQUEMENT (X et Y saisis dans le
 *  panneau dérivé, pas dans un bloc écrit à la main) ? */
function isCoupleXYGenerique(label: string): boolean {
  return XY_ABILITY_IDS.has(FORGE_TO_GAME_KEYWORD[label] ?? label) && !XY_LABELS_Y_DEDIE.has(label);
}

// ─── MAIN COMPONENT ──────────────────────────────────────────────────────────

export default function CardForge({ initialBalance = {} }: { initialBalance?: BalanceOverrides }) {
  // BARÈME : appliqué DÈS LE PREMIER RENDU, pas dans un effet.
  //
  // La jauge de budget et le générateur lisent les constantes de coût pendant le
  // rendu (cf. `manualBudgetTotal` plus bas). Un `useEffect` s'exécute APRÈS ce
  // rendu : la forge affichait donc une première passe calculée sur les valeurs
  // d'origine. L'initialiseur d'un `useState` court, lui, avant que le corps du
  // composant n'atteigne le moindre calcul de budget.
  //
  // Muter des constantes partagées pendant un rendu se tolère ici parce que
  // l'opération est idempotente et remet tout à plat à chaque appel : la
  // rejouer (mode strict, rendu concurrent) redonne exactement le même état.
  useState(() => { applyBalanceOverrides(initialBalance); return initialBalance; });

  const tf = useTranslations("forge");
  const [faction, setFaction] = useState("Elfes");
  const [race, setRace] = useState("");
  const [race2, setRace2] = useState("");
  const [clan, setClan] = useState("");
  const [cardAlignment, setCardAlignment] = useState<string>("neutre");
  const [type, setType] = useState("Unité");
  const [rarity, setRarity] = useState("Rare");
  const [card, setCard] = useState<ForgeCard | null>(null);
  const [loading, setLoading] = useState(false);
  const [history, setHistory] = useState<ForgeCard[]>([]);
  // Token templates
  const [tokenTemplates, setTokenTemplates] = useState<TokenTemplate[]>([]);
  const [tokenRace, setTokenRace] = useState("");
  const [tokenFaction, setTokenFaction] = useState("");
  const [tokenClan, setTokenClan] = useState("");
  // Charte graphique par défaut du clan du jeton (bloc injecté dans son prompt).
  const tokenStyleGuides = useStyleGuides(tokenClan);
  const tokenCharte = formatStyleGuideForPrompt(tokenStyleGuides.find((g) => g.is_default) ?? null);
  const [tokenName, setTokenName] = useState("");
  const [tokenAttack, setTokenAttack] = useState<number>(1);
  const [tokenHealth, setTokenHealth] = useState<number>(1);
  const [tokenImageBase64, setTokenImageBase64] = useState<string | null>(null);
  const [tokenImageMime, setTokenImageMime] = useState<string | null>(null);
  const [tokenImagePreview, setTokenImagePreview] = useState<string | null>(null);
  const [tokenSaving, setTokenSaving] = useState(false);
  const [tokenEditId, setTokenEditId] = useState<number | null>(null);
  const [tokenKeywords, setTokenKeywords] = useState<string[]>([]);
  // Effets COMPOSÉS du token, même structure que ceux d'une carte. Le token
  // n'ayant pas d'entrée en jeu, l'éditeur reçoit `pourToken` et retire « à
  // l'entrée » de ses déclencheurs.
  const [tokenComposed, setTokenComposed] = useState<Capability[]>([]);
  // X / Y par LIBELLÉ forge des capacités scalables du token (le Y ne concerne
  // que les capacités à couple, cf. XY_ABILITY_IDS). Persistés en
  // `keyword_instances` sur le template — sans eux, le moteur retombe sur un
  // défaut dérivé du coût en mana, qui vaut 0 pour un jeton.
  const [tokenXValues, setTokenXValues] = useState<Record<string, number>>({});
  const [tokenYValues, setTokenYValues] = useState<Record<string, number>>({});
  // Positionnement d'un jeton : la place exigée, par libellé (absent = gauche).
  const [tokenPositions, setTokenPositions] = useState<Record<string, Position>>({});
  /** Déclencheur par LIBELLÉ forge. Obligatoire pour les capacités curées :
   *  sans lui elles resteraient « à l'invocation », le seul mode qui ne parte
   *  jamais sur un jeton. */
  const [tokenModes, setTokenModes] = useState<Record<string, KeywordMode>>({});
  const [tokenPrompt, setTokenPrompt] = useState("");
  const [tokenGenerating, setTokenGenerating] = useState(false);
  const [tokenMessage, setTokenMessage] = useState<{ ok: boolean; msg: string } | null>(null);
  const [tab, setTab] = useState("forge");
  const [cardImages, setCardImages] = useState<Record<string, string>>({});
  // Modèle d'IA par URL d'aperçu générée : une image importée a une autre URL,
  // donc aucun modèle (enregistré en `image_model`).
  const imageModelByUrl = useRef<Record<string, string>>({});

  // ─── CARD BACKS (dos de cartes) ───────────────────────────────────────────
  const [cbName, setCbName] = useState("");
  const [cbFaction, setCbFaction] = useState<string>("");
  const [cbRace, setCbRace] = useState<string>("");
  const [cbClan, setCbClan] = useState<string>("");
  const [cbInstructions, setCbInstructions] = useState("");
  const [cbRarity, setCbRarity] = useState<string>("Commune");
  const [cbMaxPrints, setCbMaxPrints] = useState<number | null>(null);
  // « Du mois » : mois de l'édition d'abonnement à laquelle rattacher le dos
  // (ou le plateau, `bdMois`) dès sa création. null = élément ordinaire.
  const [cbMois, setCbMois] = useState<string | null>(null);
  const { editions: editionsAbo, moisLibres: moisLibresAbo, reload: rechargerEditionsAbo } = useEditions("board_id");
  const [cbIsDefault, setCbIsDefault] = useState(false);
  const [cbPrompt, setCbPrompt] = useState("");
  const [cbImageBase64, setCbImageBase64] = useState<string | null>(null);
  const [cbImageMime, setCbImageMime] = useState<string | null>(null);
  const [cbImagePreview, setCbImagePreview] = useState<string | null>(null);
  const [cbGenerating, setCbGenerating] = useState(false);
  const [cbSaving, setCbSaving] = useState(false);
  const [cbMessage, setCbMessage] = useState<{ ok: boolean; msg: string } | null>(null);
  // Multi-variant mode: generate 1 or 3 candidates in parallel, admin picks.
  type CbVariation = { base64: string; mime: string; url: string };
  const [cbVariantMode, setCbVariantMode] = useState<1 | 3>(1);
  const [cbVariations, setCbVariations] = useState<CbVariation[]>([]);
  const [cbSelectedIdxs, setCbSelectedIdxs] = useState<number[]>([]);
  // Fixed frame overlay composited on top of the AI illustration. The AI no
  // longer paints its own border — the SVG frame below provides a consistent
  // rectangular rim across every card back.
  const [cbFrameId, setCbFrameId] = useState<string>(
    getCardBackFrame("sans").id,
  );
  // Optional reference image — its subject/palette/mood guides the generation.
  // The text prompt still runs the show; the image just narrows the AI's
  // style space.
  const [cbRefImageBase64, setCbRefImageBase64] = useState<string | null>(null);
  const [cbRefImageMime, setCbRefImageMime] = useState<string | null>(null);
  const [cbRefImagePreview, setCbRefImagePreview] = useState<string | null>(null);

  // ─── GAME BOARDS (générateur) ─────────────────────────────────────────────
  const BD_DEFAULT_MAX_PRINTS: Record<string, number> = {
    "Légendaire": 1,
    "Épique": 10,
    "Rare": 100,
    "Peu Commune": 1000,
  };
  const BOARD_ENV_PRESETS: { id: string; label: string; hints: string }[] = [
    { id: "tavern",      label: "Taverne",              hints: "cosy wooden tavern, mugs, barrels, hearth fire, warm amber light" },
    { id: "sanctum",     label: "Sanctuaire arcanique", hints: "ornate magical sanctum, runes, floating tomes, crystal sconces, violet light" },
    { id: "frozen",      label: "Trône gelé",           hints: "frozen throne hall, ice pillars, glacial blue, frosted banners" },
    { id: "grove",       label: "Bosquet druidique",    hints: "ancient druidic grove, mossy stones, vines, pollen motes, verdant palette" },
    { id: "desert",      label: "Ruines désertiques",   hints: "sunken desert ruins, sandstone, broken columns, ochre palette" },
    { id: "gothic",      label: "Donjon gothique",      hints: "gothic dungeon, chains, gargoyles, candelabra, crimson and iron" },
    { id: "enchanted",   label: "Forêt enchantée",      hints: "enchanted forest, bioluminescent fungi, fireflies, emerald and gold" },
    { id: "celestial",   label: "Cité céleste",         hints: "celestial city, marble terraces, cloud seas, gold and ivory" },
    { id: "battlefield", label: "Champ de bataille",    hints: "muddy battlefield, broken pikes, banners, smoke, iron and blood palette" },
    { id: "ship",        label: "Cale de navire",       hints: "ship hold, oak ribs, crates, lantern light, salt and rope" },
    { id: "dwarven",     label: "Montagne naine",       hints: "dwarven forge hall, carved runes, molten channels, bronze and ember" },
    { id: "haunted",     label: "Cimetière hanté",      hints: "haunted graveyard, mist, crooked headstones, ghostlight, violet and grey" },
    { id: "crystal",     label: "Caverne cristalline",  hints: "crystal cavern, prismatic shards, refracted light, cyan and lilac" },
    { id: "volcanic",    label: "Forge volcanique",     hints: "volcanic forge, obsidian, lava rivers, red and black palette" },
    { id: "jungle_oubliee", label: "Jungle oubliée", hints: "overgrown forgotten jungle, toppled stone idols, hanging vines, humid mist, emerald and jade palette" },
    { id: "banquise", label: "Banquise éternelle", hints: "endless ice floe, glacial fissures, frost mist, white and pale blue palette" },
    { id: "marais_pestilentiel", label: "Marais pestilentiel", hints: "fetid swamp, glowing pustules, hanging moss, bubbling waters, sickly green palette" },
    { id: "desert_dunes", label: "Désert des dunes", hints: "endless dune desert, wind-carved sands, bleached bones, amber and gold palette" },
    { id: "port_pirate", label: "Port pirate", hints: "rowdy pirate port, moored ships, swinging lanterns, salt-soaked planks, rum amber palette" },
    { id: "cote_maudite", label: "Côte maudite", hints: "cursed coast, broken ships, twisted driftwood, violet sky, brine and rot palette" },
    { id: "royaume_fongique", label: "Royaume fongique", hints: "fungal underground realm, towering mushrooms, bioluminescent spores, teal and magenta palette" },
    { id: "terres_corrompues", label: "Terres corrompues", hints: "corrupted blighted lands, cracked earth, blackened trees, sulphurous haze, purple and ash palette" },
    { id: "sanctuaire_solaire", label: "Sanctuaire solaire", hints: "solar sanctuary, golden columns, sunbeams, blooming gardens, ivory and gold palette" },
    { id: "iles_flottantes", label: "Îles flottantes", hints: "floating islands, suspended waterfalls, drifting clouds, sky blue and ivory palette" },
    { id: "labyrinthe_souterrain", label: "Labyrinthe souterrain", hints: "subterranean labyrinth, branching tunnels, torch sconces, stone walls, amber and shadow palette" },
    { id: "temple_oublie", label: "Temple oublié", hints: "forgotten jungle temple, crumbling glyphs, vines, dust motes, ochre and moss palette" },
    { id: "vallee_titans", label: "Vallée des titans", hints: "valley of titans, colossal weathered statues, vast plains, dusk light, slate and bronze palette" },
    { id: "necropole_antique", label: "Nécropole antique", hints: "ancient necropolis, ranks of tombs, urns, dust, bone and indigo palette" },
    { id: "foret_maudite", label: "Forêt maudite", hints: "cursed forest, twisted black trees, red eyes in shadow, crimson mist palette" },
    { id: "canyon_tempetes", label: "Canyon des tempêtes", hints: "storm canyon, lightning above sheer cliffs, swirling rain, slate and electric blue palette" },
    { id: "oasis_sacree", label: "Oasis sacrée", hints: "sacred oasis, palm trees, mirror pool, golden hour, turquoise and amber palette" },
    { id: "plateau_dragons", label: "Plateau des dragons", hints: "dragon plateau, scorched cliffs, scattered scales, red sky, ember and ash palette" },
    { id: "catacombes_interdites", label: "Catacombes interdites", hints: "forbidden catacombs, bone-lined arches, dripping candles, sepia and bone palette" },
    { id: "bibliotheque_infinie", label: "Bibliothèque infinie", hints: "infinite library, towering bookshelves, floating tomes, golden dust, sepia and gold palette" },
    { id: "royaume_mecanique", label: "Royaume mécanique", hints: "clockwork mechanical realm, brass gears, steam, riveted plates, copper and verdigris palette" },
    { id: "arene_imperiale", label: "Arène impériale", hints: "imperial arena, tiered stone seats, banners, sand pit, sunlit terracotta palette" },
    { id: "falaises_obsidienne", label: "Falaises d'obsidienne", hints: "obsidian cliffs, glassy black stone, crashing waves, stormlight, jet and silver palette" },
    { id: "temple_englouti", label: "Temple englouti", hints: "submerged temple, refracted shafts of light, coral, drifting silt, aquamarine and teal palette" },
    { id: "palais_lunaire", label: "Palais lunaire", hints: "lunar palace, silvered arches, moonlight, reflecting pools, ivory and indigo palette" },
    { id: "steppes_sauvages", label: "Steppes sauvages", hints: "wild steppes, tall grass, bone totems, vast horizon, ochre and sage palette" },
    { id: "village_halfelin", label: "Village halfelin", hints: "halfling village, round green doors, smoking chimneys, vegetable patches, warm earth palette" },
    { id: "tour_archimage", label: "Tour de l'archimage", hints: "archmage's tower interior, arcane diagrams, hovering crystals, candle haze, violet and gold palette" },
    { id: "crypte_royale", label: "Crypte royale", hints: "royal crypt, ornate sarcophagi, gilded reliefs, candle smoke, marble and gold palette" },
    { id: "decharge_gobeline", label: "Décharge gobeline", hints: "goblin junkyard, salvaged scrap towers, smoke plumes, garish banners, rust and bile palette" },
    { id: "royaume_ombres", label: "Royaume des ombres", hints: "shadow realm, indistinct figures, charcoal mist, faint amethyst glow, ink and violet palette" },
    { id: "fjord_nordique", label: "Fjord nordique", hints: "nordic fjord, sheer cliffs, longships, aurora glow, slate and aurora-green palette" },
    { id: "vallee_lumineuse", label: "Vallée lumineuse", hints: "radiant valley, glowing flowers, drifting motes, sunrise warmth, gold and rose palette" },
    { id: "cite_engloutie", label: "Cité engloutie", hints: "drowned city, half-submerged towers, sea grass, fish schools, teal and weathered stone palette" },
    { id: "colisee_oublie", label: "Colisée oublié", hints: "forgotten colosseum, cracked tiers, ivy, broken statues, terracotta and moss palette" },
    { id: "mines_abandonnees", label: "Mines abandonnées", hints: "abandoned mines, rotting beams, ore carts, lantern haze, sepia and ember palette" },
    { id: "refuge_nomades", label: "Refuge des nomades", hints: "nomad refuge, painted tents, smoke, woven rugs, ochre and crimson palette" },
    { id: "forteresse_infernale", label: "Forteresse infernale", hints: "infernal fortress, basalt walls, lava moats, brimstone glow, ember and pitch palette" },
    { id: "jardins_suspendus", label: "Jardins suspendus", hints: "hanging gardens, terraced waterfalls, lush vines, golden hour, jade and ivory palette" },
    { id: "portail_dimensionnel", label: "Portail dimensionnel", hints: "dimensional portal, swirling arcane vortex, levitating runes, prismatic glow, violet and cyan palette" },
    { id: "marais_brumeux", label: "Marais brumeux", hints: "misty marsh, gnarled willows, will-o-wisps, still water, sage and pearl palette" },
    { id: "tour_celeste", label: "Tour céleste", hints: "celestial spire, marble battlements above clouds, golden light, ivory and azure palette" },
    { id: "plaine_anciens", label: "Plaine des anciens", hints: "plain of the ancients, weathered monoliths, tall grass, dusk wind, slate and amber palette" },
    { id: "rivage_tempetueux", label: "Rivage tempétueux", hints: "storm-lashed shore, jagged rocks, breaking waves, dark sky, slate and foam palette" },
    { id: "tombe_rois", label: "Tombe des rois", hints: "tomb of kings, ornate sarcophagi, regal statues, candle glow, gold and sable palette" },
    { id: "citadelle_noire", label: "Citadelle noire", hints: "black citadel, sharp basalt spires, banners, low sky, jet and crimson palette" },
    { id: "temple_etoiles", label: "Temple des étoiles", hints: "star temple, constellation reliefs, starlit dome, marble floor, navy and gold palette" },
    { id: "grotte_runes", label: "Grotte aux runes", hints: "rune-marked grotto, glowing carvings, dripping water, deep blue palette" },
    { id: "defile_geants", label: "Défilé des géants", hints: "giants' mountain pass, cyclopean ruins, scattered weapons, brisk wind, slate and bronze palette" },
    { id: "foret_emeraude", label: "Forêt d'émeraude", hints: "emerald forest, jade leaves, dappled sun, crystal streams, vivid green palette" },
    { id: "pics_enneiges", label: "Pics enneigés", hints: "snow-capped peaks, biting wind, ice cornices, cold light, white and steel palette" },
    { id: "royaume_cendres", label: "Royaume des cendres", hints: "kingdom of ash, drifting embers, charred ruins, hazy red sun, ash and ember palette" },
    { id: "campement_tribal", label: "Campement tribal", hints: "tribal encampment, painted shields, totems, bonfire, earth and crimson palette" },
    { id: "cathedrale_sacree", label: "Cathédrale sacrée", hints: "sacred cathedral, soaring stained glass, sunbeams, polished marble, ivory and gold palette" },
    { id: "ruines_elfiques", label: "Ruines elfiques", hints: "elven ruins, slender arches, moss-grown statues, soft light, mint and silver palette" },
    { id: "bastion_imperial", label: "Bastion impérial", hints: "imperial bastion, gilded walls, banners, marching guards, scarlet and gold palette" },
    { id: "archipel_perdu", label: "Archipel perdu", hints: "lost archipelago, scattered jungle isles, calm sea, drifting clouds, turquoise and emerald palette" },
    { id: "vallee_volcanique", label: "Vallée volcanique", hints: "volcanic valley, lava flows, charred stone, smoke pillars, ember and pitch palette" },
    { id: "prison_oubliee", label: "Prison oubliée", hints: "forgotten prison, rusted cages, broken chains, dim torchlight, iron and rust palette" },
    { id: "noyau_cristallin", label: "Noyau cristallin", hints: "crystalline core, hovering shards, prismatic refractions, hum of energy, violet and cyan palette" },
    { id: "observatoire_astral", label: "Observatoire astral", hints: "astral observatory, telescope, star charts, glowing orrery, indigo and silver palette" },
    { id: "temple_chaos", label: "Temple du chaos", hints: "chaos temple, fractured masonry, twisting glyphs, lurid glow, magenta and obsidian palette" },
    { id: "falaises_gelees", label: "Falaises gelées", hints: "frozen cliffs, hanging icicles, raw wind, dim sun, pale blue and steel palette" },
    { id: "camp_retranche", label: "Camp retranché", hints: "entrenched camp, palisades, banners, smoke, watchfires, earth and steel palette" },
    { id: "marecages_noirs", label: "Marécages noirs", hints: "black swamp, oily water, dead trees, miasma, jet and sickly green palette" },
    { id: "royaume_onirique", label: "Royaume onirique", hints: "dream realm, melting architecture, pastel sky, drifting petals, lavender and rose palette" },
    { id: "cite_automates", label: "Cité des automates", hints: "city of automatons, brass figures, steam vents, gear streets, copper and verdigris palette" },
    { id: "pont_damnes", label: "Pont des damnés", hints: "bridge of the damned, chained skeletons, ghostlight, churning mist, ash and violet palette" },
    { id: "jardin_spectral", label: "Jardin spectral", hints: "spectral garden, ghost flowers, drifting souls, lunar glow, pearl and indigo palette" },
    { id: "manoir_hante", label: "Manoir hanté", hints: "haunted manor, sagging chandeliers, dust sheets, flickering candles, sepia and grey palette" },
    { id: "desert_verre", label: "Désert de verre", hints: "glass desert, fused obsidian dunes, harsh sun, mirage shimmer, jet and amber palette" },
    { id: "ruche_souterraine", label: "Ruche souterraine", hints: "subterranean hive, layered honeycomb chambers, glowing larvae, sickly amber palette" },
    { id: "sanctuaire_draconique", label: "Sanctuaire draconique", hints: "draconic sanctuary, scaled reliefs, ember pits, hoarded gold, ember and brass palette" },
    { id: "tour_brisee", label: "Tour brisée", hints: "shattered tower, exposed staircases, broken stone, sky beyond, slate and gold palette" },
    { id: "palais_mirages", label: "Palais des mirages", hints: "mirage palace, shimmering arches, blurring sands, illusory pools, gold and ivory palette" },
    { id: "crypte_gelee", label: "Crypte gelée", hints: "icebound crypt, frozen sarcophagi, frost runes, blue glow, ice and indigo palette" },
    { id: "champs_morts", label: "Champs des morts", hints: "fields of the dead, half-buried weapons, crows, grey sky, ash and rust palette" },
    { id: "foret_rouge", label: "Forêt rouge", hints: "crimson forest, red-leaved trees, falling petals, low sun, scarlet and shadow palette" },
    { id: "bastion_tempetes", label: "Bastion des tempêtes", hints: "storm bastion, lightning-struck towers, rain-slick stone, banners snapping, slate and azure palette" },
    { id: "temple_serpent", label: "Temple du serpent", hints: "serpent temple, coiled stone effigies, jungle vines, dim torchlight, jade and gold palette" },
    { id: "gorges_infernales", label: "Gorges infernales", hints: "infernal gorges, lava cataracts, basalt cliffs, sulphur haze, ember and pitch palette" },
    { id: "bibliotheque_interdite", label: "Bibliothèque interdite", hints: "forbidden library, chained tomes, candle wax, watchful gargoyles, sepia and crimson palette" },
    { id: "ville_flottante", label: "Ville flottante", hints: "floating city, sky bridges, airship docks, drifting clouds, ivory and azure palette" },
    { id: "port_marchand", label: "Port marchand", hints: "bustling merchant port, stacked crates, mooring ropes, lantern light, amber and teal palette" },
    { id: "sanctuaire_oublie", label: "Sanctuaire oublié", hints: "forgotten sanctuary, faded murals, dust motes, single sunbeam, ochre and dusk palette" },
    { id: "canyon_cristallin", label: "Canyon cristallin", hints: "crystal canyon, glittering veins, prismatic walls, cool light, cyan and lilac palette" },
    { id: "royaume_crepuscule", label: "Royaume du crépuscule", hints: "twilight realm, perpetual dusk, silver mist, distant towers, indigo and rose palette" },
    { id: "cavernes_abyssales", label: "Cavernes abyssales", hints: "abyssal caverns, fathomless drops, distant glow, dripping moisture, jet and teal palette" },
    { id: "trone_imperial", label: "Trône impérial", hints: "imperial throne hall, marble columns, banners, gilded throne, scarlet and gold palette" },
    { id: "citadelle_glaces", label: "Citadelle des glaces", hints: "ice citadel, frosted walls, frozen banners, cold sun, white and azure palette" },
    { id: "vallee_sacree", label: "Vallée sacrée", hints: "sacred valley, glowing standing stones, soft mist, dawn light, gold and sage palette" },
    { id: "fort_pirate", label: "Fort pirate", hints: "pirate stronghold, weathered palisade, cannons, tattered flags, brine and rust palette" },
    { id: "marche_magique", label: "Place du marché magique", hints: "magical market square, stalls of curiosities, floating lanterns, colorful awnings, jewel-tone palette" },
    { id: "nexus_arcanique", label: "Nexus arcanique", hints: "arcane nexus, intersecting ley lines, hovering glyphs, prismatic glow, violet and gold palette" },
    { id: "temple_lunaire", label: "Temple lunaire", hints: "lunar temple, silvered arches, moonlit pool, soft glow, ivory and indigo palette" },
    { id: "royaume_aquatique", label: "Royaume aquatique", hints: "underwater realm, coral architecture, light shafts, drifting kelp, aquamarine and teal palette" },
    { id: "camp_mercenaires", label: "Camp des mercenaires", hints: "mercenary camp, mismatched banners, racks of arms, smoking braziers, earth and steel palette" },
    { id: "donjon_abyssal", label: "Donjon abyssal", hints: "abyssal dungeon, dripping stone, chained captives, faint torchlight, jet and crimson palette" },
    { id: "plateau_celeste", label: "Plateau céleste", hints: "celestial plateau, marble dais above clouds, sunbeams, ivory and azure palette" },
    { id: "crypte_anciens", label: "Crypte des anciens", hints: "crypt of the ancients, dust-laden sarcophagi, faded glyphs, dim glow, bone and indigo palette" },
    { id: "sanctuaire_primordial", label: "Sanctuaire primordial", hints: "primordial sanctuary, raw stone monoliths, mossy ground, dawn fog, jade and slate palette" },
    { id: "terre_titans", label: "Terre des titans", hints: "titans' land, colossal footprints, broken weapons, distant figures, slate and bronze palette" },
    { id: "ruines_maudites", label: "Ruines maudites", hints: "cursed ruins, shattered walls, glowing sigils, mist, violet and ash palette" },
    { id: "palais_soleil", label: "Palais du soleil", hints: "sun palace, gilded domes, blooming gardens, midday light, gold and ivory palette" },
    { id: "refuge_forestier", label: "Refuge forestier", hints: "forest refuge, log cabins, lantern light, towering pines, warm earth palette" },
    { id: "tour_elements", label: "Tour des éléments", hints: "tower of the elements, four facing reliefs of fire/water/earth/air, swirling motes, prismatic palette" },
    { id: "cite_runique", label: "Cité runique", hints: "runic city, glowing wall carvings, stepped streets, evening light, slate and amber palette" },
    { id: "forteresse_celeste", label: "Forteresse céleste", hints: "celestial fortress, soaring battlements, golden banners, cloud sea below, ivory and gold palette" },
    { id: "temple_tempete", label: "Temple de la tempête", hints: "storm temple, lightning-etched columns, rain-slick stone, distant thunder, slate and azure palette" },
    { id: "vallee_dragons", label: "Vallée des dragons", hints: "dragon valley, scorched cliffs, gnawed bones, smoking lairs, ember and ash palette" },
    { id: "royaume_oublie", label: "Royaume oublié", hints: "forgotten kingdom, overgrown banners, broken thrones, dust motes, sepia and moss palette" },
    { id: "porte_neant", label: "Porte du néant", hints: "void gate, lightless aperture, cracked obelisks, faint stars, jet and pearl palette" },
    { id: "sanctuaire_anciens", label: "Sanctuaire des anciens", hints: "ancients' sanctuary, weathered idols, drifting incense, dim sunbeam, ochre and shadow palette" },
    { id: "royaume_givre", label: "Royaume de givre", hints: "frost kingdom, frosted spires, drifting snow, pale aurora, white and cyan palette" },
    { id: "temple_volcan", label: "Temple du volcan", hints: "volcano temple, lava channels, basalt steps, smoking braziers, ember and obsidian palette" },
    { id: "catacombes_royales", label: "Catacombes royales", hints: "royal catacombs, ornate burial niches, gilded reliefs, candle haze, gold and ash palette" },
    { id: "foret_murmures", label: "Forêt des murmures", hints: "whispering forest, half-glimpsed faces in bark, drifting fog, deep green and pearl palette" },
    { id: "ile_interdite", label: "Île interdite", hints: "forbidden isle, jagged shore, totems, swirling fog, jade and slate palette" },
    { id: "bastion_chaos", label: "Bastion du chaos", hints: "chaos bastion, shifting masonry, mismatched banners, lurid glow, magenta and pitch palette" },
    { id: "cite_profondeurs", label: "Cité des profondeurs", hints: "city of the depths, bioluminescent towers, kelp avenues, drifting silt, teal and violet palette" },
    { id: "labyrinthe_maudit", label: "Labyrinthe maudit", hints: "cursed labyrinth, shifting walls, faint whispers, dim torchlight, sepia and rust palette" },
    { id: "temple_marees", label: "Temple des marées", hints: "tidal temple, half-submerged columns, lapping waves, salt crust, teal and ivory palette" },
    { id: "trone_ombres", label: "Trône des ombres", hints: "throne of shadows, jagged obsidian throne, swirling darkness, faint violet glow, jet and amethyst palette" },
    { id: "citadelle_runique", label: "Citadelle runique", hints: "runic citadel, glowing wall sigils, watchtowers, evening light, slate and gold palette" },
    { id: "royaume_sauvage", label: "Royaume sauvage", hints: "wild realm, untamed jungle, distant beasts, mist, vivid green and earth palette" },
    { id: "arene_sanglante", label: "Arène sanglante", hints: "bloody arena, churned sand, broken weapons, baying crowd, scarlet and ochre palette" },
    { id: "vallee_brumes", label: "Vallée des brumes", hints: "valley of mists, swirling fog, half-glimpsed peaks, hush, pearl and slate palette" },
    { id: "sanctuaire_eternel", label: "Sanctuaire éternel", hints: "eternal sanctuary, timeless arches, drifting dust, soft sun, ivory and gold palette" },
    { id: "palais_etoiles", label: "Palais des étoiles", hints: "palace of stars, glassy floors reflecting constellations, silver columns, navy and silver palette" },
    { id: "grotte_oubliee", label: "Grotte oubliée", hints: "forgotten cave, mossy ledges, fossilized bones, single torch, sepia and moss palette" },
    { id: "forteresse_cendres", label: "Forteresse des cendres", hints: "ash fortress, blackened walls, drifting embers, watch braziers, ash and ember palette" },
    { id: "temple_destin", label: "Temple du destin", hints: "temple of fate, woven tapestries, hovering scales, candlelight, indigo and gold palette" },
    { id: "riviere_sacree", label: "Rivière sacrée", hints: "sacred river, glittering current, shrines on banks, morning haze, jade and gold palette" },
    { id: "royaume_perdu", label: "Royaume perdu", hints: "lost kingdom, overgrown ruins, faded banners, hush, sepia and moss palette" },
    { id: "donjon_royal", label: "Donjon royal", hints: "royal keep, ornate stonework, banners, polished armor, scarlet and gold palette" },
    { id: "cite_interdite", label: "Cité interdite", hints: "forbidden city, gilded gates, watchful guards, lantern-lit walls, scarlet and gold palette" },
    { id: "temple_ames", label: "Temple des âmes", hints: "soul temple, drifting wisps, candle rows, mosaic floor, pearl and indigo palette" },
    { id: "royaume_tempetes", label: "Royaume des tempêtes", hints: "kingdom of storms, perpetual rain, fortress isles, lightning, slate and azure palette" },
    { id: "tour_oubliee", label: "Tour oubliée", hints: "forgotten tower, ivy-clad spire, broken battlements, twilight, slate and moss palette" },
    { id: "vallee_crepuscule", label: "Vallée du crépuscule", hints: "twilight valley, lavender mist, silhouetted peaks, evening hush, indigo and rose palette" },
    { id: "sanctuaire_druidique", label: "Sanctuaire druidique", hints: "druid sanctuary, ancient oak, woven branches, gentle motes, jade and gold palette" },
    { id: "port_brumes", label: "Port des brumes", hints: "fog-bound port, ghostly ship silhouettes, lantern beams, brine, pearl and slate palette" },
    { id: "temple_flammes", label: "Temple des flammes", hints: "flame temple, perpetual braziers, basalt arches, golden glow, ember and obsidian palette" },
    { id: "bastion_oublie", label: "Bastion oublié", hints: "forgotten bastion, crumbling walls, faded banners, lone watchtower, sepia and slate palette" },
    { id: "royaume_reves", label: "Royaume des rêves", hints: "realm of dreams, floating fragments, soft pastels, drifting petals, lavender and rose palette" },
    { id: "caverne_anciens", label: "Caverne des anciens", hints: "cavern of the ancients, weathered carvings, glowing pools, hush, jade and amber palette" },
    { id: "trone_chaos", label: "Trône du chaos", hints: "throne of chaos, shifting jagged stone, lurid sky, ember mist, magenta and pitch palette" },
    { id: "citadelle_eternelle", label: "Citadelle éternelle", hints: "eternal citadel, gleaming marble, banners catching the sun, ivory and gold palette" },
    { id: "foret_neant", label: "Forêt du néant", hints: "void forest, black trees, faint stars between branches, hush, jet and pearl palette" },
    { id: "temple_glaces", label: "Temple des glaces", hints: "ice temple, frosted columns, frozen reliefs, cold glow, white and pale blue palette" },
    { id: "vallee_ombres", label: "Vallée des ombres", hints: "valley of shadows, low silhouettes, drifting mist, dim moon, charcoal and violet palette" },
    { id: "royaume_runes", label: "Royaume des runes", hints: "kingdom of runes, glowing carved walls, runic gates, evening sky, slate and gold palette" },
    { id: "porte_etoiles", label: "Porte des étoiles", hints: "starlit gate, arch framing the night sky, drifting motes, navy and silver palette" },
    { id: "sanctuaire_dragons", label: "Sanctuaire des dragons", hints: "dragon sanctuary, vaulted scaled reliefs, ember braziers, hoarded gold, brass and ember palette" },
    { id: "palais_profondeurs", label: "Palais des profondeurs", hints: "deep palace, coral spires, drifting jellyfish, soft glow, teal and violet palette" },
    { id: "camp_survivants", label: "Camp des survivants", hints: "survivors' camp, salvaged tents, fire pit, mismatched banners, earth and ember palette" },
    { id: "labyrinthe_ames", label: "Labyrinthe des âmes", hints: "labyrinth of souls, swirling spirits, glowing pathways, hush, pearl and indigo palette" },
    { id: "royaume_interdit", label: "Royaume interdit", hints: "forbidden realm, walled gates, watch braziers, faint glow, scarlet and pitch palette" },
    { id: "temple_eclipse", label: "Temple de l'éclipse", hints: "eclipse temple, black sun mosaic, twin moons, candle rings, violet and gold palette" },
    { id: "bastion_titans", label: "Bastion des titans", hints: "titans' bastion, cyclopean blocks, vast halls, vast scale, slate and bronze palette" },
    { id: "tour_vide", label: "Tour du vide", hints: "void tower, endless dark interior, hovering glyphs, hush, jet and amethyst palette" },
    { id: "cite_cendres", label: "Cité des cendres", hints: "city of ashes, drifting flakes, charred buildings, hazy sun, ash and ember palette" },
    { id: "vallee_anciens", label: "Vallée des anciens", hints: "valley of the ancients, towering weathered statues, dawn fog, slate and moss palette" },
    { id: "royaume_lumiere", label: "Royaume de lumière", hints: "realm of light, radiant skies, gleaming towers, soft motes, ivory and gold palette" },
    { id: "sanctuaire_crepuscule", label: "Sanctuaire du crépuscule", hints: "twilight sanctuary, fading sun, lavender mist, candlelit arches, indigo and rose palette" },
    { id: "temple_dieux_oublies", label: "Temple oublié des dieux", hints: "forgotten temple of gods, colossal worn idols, vines, single sunbeam, ochre and moss palette" },
    { id: "trone_anciens", label: "Trône des anciens", hints: "throne of the ancients, weathered stone seat, runic columns, distant horizon, slate and gold palette" },
    { id: "citadelle_infernale", label: "Citadelle infernale", hints: "infernal citadel, jagged basalt towers, lava moats, blood-red sky, ember and pitch palette" },
    { id: "royaume_abysses", label: "Royaume des abysses", hints: "realm of abysses, fathomless drops, glowing rifts, hush, jet and teal palette" },
    { id: "foret_eternelle", label: "Forêt éternelle", hints: "eternal forest, towering ancient trees, dappled gold, drifting motes, deep green and gold palette" },
    { id: "porte_dimensions", label: "Porte des dimensions", hints: "dimensional gateway, fractured space, drifting fragments, prismatic glow, violet and cyan palette" },
    { id: "temple_esprits", label: "Temple des esprits", hints: "spirit temple, drifting souls, candlelit niches, hush, pearl and indigo palette" },
    { id: "vallee_infinie", label: "Vallée infinie", hints: "endless valley, fading horizons, drifting clouds, soft sun, ivory and azure palette" },
    { id: "palais_imperial", label: "Palais impérial", hints: "imperial palace, gilded throne hall, banners, polished marble, scarlet and gold palette" },
    { id: "sanctuaire_ombres", label: "Sanctuaire des ombres", hints: "shadow sanctuary, dim arches, candle pools of light, hush, charcoal and amethyst palette" },
    { id: "royaume_flammes", label: "Royaume des flammes", hints: "realm of flames, lava plains, ember storms, burning towers, ember and obsidian palette" },
    { id: "caverne_titans", label: "Caverne oubliée des titans", hints: "forgotten titans' cavern, giant rib bones, ancient murals, dim glow, slate and bronze palette" },
    { id: "bastion_runique", label: "Bastion runique", hints: "runic bastion, glowing wall sigils, watch braziers, evening light, slate and gold palette" },
    { id: "temple_anciens_rois", label: "Temple des anciens rois", hints: "temple of ancient kings, crowned stone effigies, gilded reliefs, candle haze, gold and ash palette" },
    { id: "trone_celeste", label: "Trône céleste", hints: "celestial throne, marble dais above clouds, sunbeams, gilded throne, ivory and gold palette" },
    { id: "cite_miracles", label: "Cité des miracles", hints: "city of miracles, gleaming spires, radiant fountains, drifting motes, ivory and gold palette" },
    { id: "royaume_chaos_eternel", label: "Royaume du chaos éternel", hints: "realm of eternal chaos, shifting masonry, mismatched skies, lurid glow, magenta and pitch palette" },
  ];
  const BOARD_STYLES = {
    classic: {
      label: "Classique (Hearthstone)",
      compositionRules: [
        "A Hearthstone-style fantasy game board viewed from a slight top-down 3/4 perspective, like a polished wooden / stone play surface tilted gently toward the viewer.",
        "Ultra-wide 21:9 cinematic framing (aspect ratio about 2.35:1, horizontal). Render at the model's HIGHEST available resolution — ultra-sharp, crisp contours, no blur, no soft focus, no depth-of-field haze; every prop and texture must stay readable on a 1440p ultrawide monitor. SAFE-ZONE RULE — on a standard 16:9 screen only the CENTRAL 76% of the WIDTH is shown (about 12% is cropped off on the left and 12% on the right). The composition must be complete and balanced inside that central 76%; any width-based rule below (side panels, edge strips, central play area) is measured INSIDE that central zone, not on the full canvas. The outer 12% on each side is a natural, seamless continuation of the same scene — more of the same ground and scenery, nothing essential, no second frame, no border where it begins.",
        "Two perfectly symmetric halves separated by a clear central ornamental divider running horizontally across the middle — the upper half mirrors the lower half (player vs opponent zones).",
        "Ornate rectangular outer frame with continuous baroque filigree along all four edges, full-bleed (the frame IS the edge of the image — NO black letterbox, NO padding outside the frame).",
        "Thematic props flanking each side of the play area (candles, books, weapons, tools, trinkets appropriate to the scene). Rich volumetric lighting, deep contrast, polished AAA trading-card-game board quality.",
      ],
    },
    minimal: {
      label: "Minimal (figurines 3D)",
      compositionRules: [
        "A minimalist fantasy game board viewed from a slight top-down 3/4 perspective, like a clean, uncluttered play surface tilted gently toward the viewer.",
        "Ultra-wide 21:9 cinematic framing (aspect ratio about 2.35:1, horizontal). Render at the model's HIGHEST available resolution — ultra-sharp, crisp contours, no blur, no soft focus, no depth-of-field haze; every prop and texture must stay readable on a 1440p ultrawide monitor. SAFE-ZONE RULE — on a standard 16:9 screen only the CENTRAL 76% of the WIDTH is shown (about 12% is cropped off on the left and 12% on the right). The composition must be complete and balanced inside that central 76%; any width-based rule below (side panels, edge strips, central play area) is measured INSIDE that central zone, not on the full canvas. The outer 12% on each side is a natural, seamless continuation of the same scene — more of the same ground and scenery, nothing essential, no second frame, no border where it begins.",
        "CRITICAL LAYOUT RULE — the CENTRAL 60% of the frame (horizontally and vertically) MUST be an empty, uniform, flat play surface. Allowed surfaces: polished stone, smooth planked wood, worn parchment, drifting low mist, brushed metal, fine sand. NO decorative props, NO objects, NO creatures, NO ornaments, NO runes, NO emblems, NO text inside this central play area. The surface must read as a clean stage where miniature figurines could be placed and remain highly legible.",
        "All decorative richness lives on the OUTER BORDERS only: two vertical side panels (left ~18% of width, right ~18% of width) carry ornate baroque filigree plus thematic props (candles, books, weapons, banners, trinkets) appropriate to the scene; a top band (~12% of height) and a bottom band (~12% of height) carry matching filigree and subtler props.",
        "A single subtle horizontal line may mark the midline between the two player halves, but NO ornate central divider, NO medallion, NO central emblem, NO central crest.",
        "Ornate rectangular outer frame with continuous baroque filigree along all four edges, full-bleed (the frame IS the edge of the image — NO black letterbox).",
        "Rich volumetric lighting on the side panels; the central play surface is evenly lit and calm to preserve miniature readability.",
      ],
    },
    surface: {
      label: "Surface pure (terrain seul)",
      compositionRules: [
        "A pure natural terrain surface viewed from a slight top-down 3/4 perspective, completely filling the frame edge-to-edge.",
        "Ultra-wide 21:9 cinematic framing (aspect ratio about 2.35:1, horizontal). Render at the model's HIGHEST available resolution — ultra-sharp, crisp contours, no blur, no soft focus, no depth-of-field haze; every prop and texture must stay readable on a 1440p ultrawide monitor. SAFE-ZONE RULE — on a standard 16:9 screen only the CENTRAL 76% of the WIDTH is shown (about 12% is cropped off on the left and 12% on the right). The composition must be complete and balanced inside that central 76%; any width-based rule below (side panels, edge strips, central play area) is measured INSIDE that central zone, not on the full canvas. The outer 12% on each side is a natural, seamless continuation of the same scene — more of the same ground and scenery, nothing essential, no second frame, no border where it begins.",
        "CRITICAL LAYOUT RULE — the ENTIRE frame is a single uniform natural ground/terrain texture that matches the subject theme (e.g. lush grass, fresh snow, desert sand, cracked earth, mossy stone, shallow water, volcanic ash, forest floor, frozen tundra). NO decorative frame, NO borders, NO ornaments, NO baroque filigree, NO props, NO objects, NO buildings, NO structures, NO characters, NO creatures, NO banners, NO weapons, NO runes, NO emblems, NO crests, NO text, NO UI, NO central divider, NO medallions. JUST the ground.",
        "Subtle natural variation is welcome and encouraged: tufts of taller grass, small wildflowers, scattered pebbles, footprints in snow, patches of ice, dune ripples, leaves, twigs, light moss, cracks in stone — but they MUST blend into the surface, never forming a decorative arrangement or drawing attention away from the flat play area.",
        "Even, diffuse ambient lighting consistent with the environment's mood (warm midday sun, cold overcast sky, blue moonlight…). NO harsh shadows, NO rim light, NO dramatic spotlights — the whole surface must feel uniformly lit so miniature figurines placed on top remain highly legible.",
        "Keep the overall tone and palette coherent with the subject; the terrain is the entire star of the composition.",
      ],
    },
    mtgo: {
      label: "MTGO (cimetière à gauche, héros à droite)",
      compositionRules: [
        "An MTG Arena / MTGO-inspired digital game board viewed from a slight top-down 3/4 perspective. Clean, restrained, AAA digital-trading-card-game look.",
        "Ultra-wide 21:9 cinematic framing (aspect ratio about 2.35:1, horizontal). Render at the model's HIGHEST available resolution — ultra-sharp, crisp contours, no blur, no soft focus, no depth-of-field haze; every prop and texture must stay readable on a 1440p ultrawide monitor. SAFE-ZONE RULE — on a standard 16:9 screen only the CENTRAL 76% of the WIDTH is shown (about 12% is cropped off on the left and 12% on the right). The composition must be complete and balanced inside that central 76%; any width-based rule below (side panels, edge strips, central play area) is measured INSIDE that central zone, not on the full canvas. The outer 12% on each side is a natural, seamless continuation of the same scene — more of the same ground and scenery, nothing essential, no second frame, no border where it begins.",
        "CRITICAL FULL-BLEED RULE — the play surface (and the side panels) MUST extend ALL THE WAY to the four edges of the canvas. Every pixel of the frame is part of the scene. NO white band, NO light band, NO empty band, NO blank strip, NO letterbox, NO padding, NO border, NO vignette, NO transparent edge anywhere — top edge, bottom edge, left edge, right edge are ALL filled by the scene material with zero margin.",
        "CRITICAL LAYOUT RULE — the CENTRAL 92% of the WIDTH (and the FULL height) MUST be an empty, uniform, flat play surface that reads as a calm stage where cards can be placed and remain highly legible. Allowed surfaces: polished stone slab, smooth planked wood, worn parchment, brushed metal plate, fine sand, mossy flagstones — pick ONE consistent material. NO decorative props, NO objects, NO creatures, NO ornaments, NO runes, NO emblems, NO text, NO HUD elements inside this central play area. The play surface is the OVERWHELMING majority of the image and TOUCHES the top and bottom edges of the canvas.",
        "Decoration is restricted to two MINIMAL vertical edge strips — each only ~4% of width on the LEFT and RIGHT edges. Think \"a hint of vegetation creeping in from off-screen\", NOT a side panel or a UI bezel. Allowed per side: ONE or TWO small organic silhouettes (e.g. a few leaves, a small mushroom cluster, a single lantern peeking in, a tuft of grass). Loose, asymmetric, biological — they spill onto the play surface like real-world flora at the edge of a clearing. Top and bottom of these strips fade naturally into the play surface, with no visible boundary.",
        "HARD CAP on any horizontal top/bottom decoration — if any top or bottom decorative strip appears at all, it MUST be strictly thinner than ~3% of canvas height (an almost imperceptible sliver). NEVER a thick band, NEVER a header strip, NEVER a footer strip, NEVER a UI bar. Preferably zero top/bottom decoration; the play surface itself should reach the very top and bottom pixels of the canvas.",
        "ABSOLUTE — NO rectangular framed side panel, NO gold trim, NO bezel, NO ornate filigree column, NO scrolled corners, NO carved stone pillar shape, NO inset frame, NO banner mount, NO geometric border. The edge decoration is ORGANIC and IRREGULAR; it does NOT form a structured side bar. Do not enclose the play surface inside any kind of decorated rectangle.",
        "ABSOLUTE — NO horizontal line, NO horizontal seam, NO horizontal band of light, NO carved groove, NO glowing midline, NO gradient stripe, NO material discontinuity at the middle of the image. The central play surface is a single CONTINUOUS uniform material from top edge to bottom edge. Both player halves share the exact same uninterrupted ground.",
        "NO ornate central divider, NO medallion, NO central emblem, NO baroque filigree frame around the whole image — the MTG Arena look is clean digital chrome, not a printed playmat.",
        "Volumetric ambient lighting biased very subtly toward the side panels; the entire central play surface is evenly lit, low-contrast, neutral so card art remains readable. NO harsh shadows, NO rim light, NO dramatic spotlights anywhere on the play surface.",
      ],
    },
  } as const;
  type BoardStyleId = keyof typeof BOARD_STYLES;

  type BdVariation = { base64: string; mime: string; url: string };

  const [bdName, setBdName] = useState("");
  const [bdStyle, setBdStyle] = useState<BoardStyleId>("mtgo");
  const [bdEnvPreset, setBdEnvPreset] = useState<string>("tavern");
  const [bdFaction, setBdFaction] = useState<string>("");
  const [bdRace, setBdRace] = useState<string>("");
  const [bdClan, setBdClan] = useState<string>("");
  // Charte graphique par défaut du clan du plateau.
  const bdStyleGuides = useStyleGuides(bdClan);
  const bdCharte = formatStyleGuideForPrompt(bdStyleGuides.find((g) => g.is_default) ?? null);
  const [bdInstructions, setBdInstructions] = useState("");
  const [bdRarity, setBdRarity] = useState<string>("Commune");
  const [bdMaxPrints, setBdMaxPrints] = useState<number | null>(null);
  const [bdMois, setBdMois] = useState<string | null>(null);
  const [bdIsDefault, setBdIsDefault] = useState(false);
  const [bdVariantMode, setBdVariantMode] = useState<1 | 3>(1);
  const [bdRefImageBase64, setBdRefImageBase64] = useState<string | null>(null);
  const [bdRefImageMime, setBdRefImageMime] = useState<string | null>(null);
  const [bdRefImagePreview, setBdRefImagePreview] = useState<string | null>(null);
  const [bdPrompt, setBdPrompt] = useState("");
  const [bdVariations, setBdVariations] = useState<BdVariation[]>([]);
  const [bdSelectedIdxs, setBdSelectedIdxs] = useState<number[]>([]);
  const [bdGenerating, setBdGenerating] = useState(false);
  const [bdSaving, setBdSaving] = useState(false);
  // Version iPad (4:3) générée d'office à l'enregistrement d'un plateau — pour
  // les seules variantes gardées, jamais pour celles qu'on écarte.
  const [bdTallAuto, setBdTallAuto] = useState(true);
  const [bdTallEnCours, setBdTallEnCours] = useState(0);
  const [bdMessage, setBdMessage] = useState<{ ok: boolean; msg: string } | null>(null);
  // MTGO graveyard image — only consumed when the chosen composition
  // style is "mtgo" (the in-game `layout` field is derived from the
  // style at save time, so a single dropdown drives both the rendered
  // background and the in-game UI shape).
  const [bdGraveyardBase64, setBdGraveyardBase64] = useState<string | null>(null);
  const [bdGraveyardMime, setBdGraveyardMime] = useState<string | null>(null);
  const [bdGraveyardPreview, setBdGraveyardPreview] = useState<string | null>(null);

  // ─── KEYWORD ICONS (générateur) ───────────────────────────────────────────
  type KwAsset = {
    id: number;
    name: string;
    icon_url: string;
    keyword_type: "creature" | "spell";
    keyword: string;
    style: string | null;
    prompt: string | null;
    created_at: string;
    is_active: boolean;
  };
  type KwVariation = { base64: string; mime: string; url: string };
  type KwColorMode = "white" | "grey" | "colored" | "sculpture";
  const [kwAssets, setKwAssets] = useState<KwAsset[]>([]);
  // Selected ability id (matches ABILITIES key). One picker covers creature
  // + spell + polymorphic via the ability's `applicable_to` list.
  const [kwSelected, setKwSelected] = useState<string>("");
  const [kwColorMode, setKwColorMode] = useState<KwColorMode>("white");
  const [kwInstructions, setKwInstructions] = useState("");
  const [kwRefImageBase64, setKwRefImageBase64] = useState<string | null>(null);
  const [kwRefImageMime, setKwRefImageMime] = useState<string | null>(null);
  const [kwRefImagePreview, setKwRefImagePreview] = useState<string | null>(null);
  const [kwPrompt, setKwPrompt] = useState("");
  const [kwName, setKwName] = useState("");
  const [kwVariations, setKwVariations] = useState<KwVariation[]>([]);
  const [kwSelectedIdxs, setKwSelectedIdxs] = useState<number[]>([]);
  const [kwGenerating, setKwGenerating] = useState(false);
  const [kwSaving, setKwSaving] = useState(false);
  const [kwMessage, setKwMessage] = useState<{ ok: boolean; msg: string } | null>(null);
  const [kwGalleryFilter, setKwGalleryFilter] = useState<string>("");

  // Creature keyword IDs + FR labels (e.g., { id: "divine_shield", label: "Bouclier" }).
  const creatureKeywordOptions = ALL_KEYWORDS.map((id) => ({ id, label: KEYWORD_LABELS[id] ?? id }))
    .sort((a, b) => a.label.localeCompare(b.label, "fr"));
  const spellKeywordOptions = ALL_SPELL_KEYWORDS.map((id) => ({ id, label: SPELL_KEYWORD_LABELS[id] ?? id }))
    .sort((a, b) => a.label.localeCompare(b.label, "fr"));

  // Unified ability options for the kw-icons picker. Each entry is one
  // concept from the registry, regardless of host. Polymorphic abilities
  // appear once and get a 🔀 marker; single-host ones get 👤 (creature) or
  // 🪄 (spell). Sorted by label for the dropdown.
  const abilityOptions: { id: string; label: string; hosts: ("creature" | "spell")[]; marker: string }[] =
    Object.values(ABILITIES)
      .map((a) => {
        const isPoly = a.applicable_to.length > 1;
        const marker = isPoly ? "🔀" : a.applicable_to[0] === "spell" ? "🪄" : "👤";
        return { id: a.id, label: a.label, hosts: a.applicable_to, marker };
      })
      .sort((a, b) => a.label.localeCompare(b.label, "fr"));

  const kwSelectedAbility: AbilityDef | null = kwSelected ? (ABILITIES[kwSelected] ?? null) : null;
  // What the form will save for: derived from the selected ability's
  // applicable_to. Polymorphic abilities save once per host below.
  const kwTargetHosts: ("creature" | "spell")[] = kwSelectedAbility?.applicable_to ?? [];

  // Auto-fill the icon name from the chosen ability so the Save button
  // stops being silently disabled when the admin writes a custom prompt
  // (the upload + auto-prompt flows already pre-fill the name, but the
  // free-text → "Relancer 3 variantes" path didn't, leaving the field
  // empty and the gate `!kwName.trim()` blocking the save).
  useEffect(() => {
    if (kwSelectedAbility && !kwName.trim()) {
      setKwName(kwSelectedAbility.label);
    }
    // We intentionally don't depend on `kwName` so that clearing the
    // field manually doesn't immediately re-fill it — the auto-fill
    // only kicks in when the ability changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kwSelectedAbility]);

  async function loadKwAssets() {
    const res = await fetch(`/api/keyword-icon-assets${kwGalleryFilter ? `?keyword=${encodeURIComponent(kwGalleryFilter)}` : ""}`);
    const data = await res.json();
    setKwAssets(Array.isArray(data?.assets) ? data.assets : []);
  }

  function generateKeywordIconPrompt() {
    if (!kwSelected || !kwSelectedAbility) return;
    const label = kwSelectedAbility.label;
    const desc = kwSelectedAbility.desc;
    // Subject hint mirrors the original creature vs spell motif suggestion.
    // For polymorphic abilities we lean on the creature motif since most
    // share a body/martial visual identity.
    const motifHost: "creature" | "spell" =
      kwTargetHosts.includes("creature") ? "creature" : "spell";

    const parts: string[] = [];
    if (kwColorMode === "white") {
      parts.push(
        "Single pure-white silhouette icon, centered on a completely flat pure-black background (hex #000000, uniform, no gradients, no texture, no vignette). The pure black background is mandatory — it will be keyed out to produce a transparent PNG.",
        "Style: emoji-like pictogram — clean vector silhouette, very simple shapes, strong bold outline, almost no internal detail. Same kind of readability as the small Hearthstone attack/shield stat icons.",
        "CRITICAL SIZING: the silhouette must be LARGE and fill 85–95% of the image canvas. Minimal negative space around the subject. The shape should nearly touch all four edges of the square.",
        "The silhouette must be pure white (#FFFFFF) or very light silver. No colored details, no highlights, no shading other than what is required for a crisp silhouette.",
      );
    } else if (kwColorMode === "grey") {
      parts.push(
        "Single pure-grey silhouette icon, centered on a completely flat pure-black background (hex #000000, uniform, no gradients, no texture, no vignette). The pure black background is mandatory — it will be keyed out to produce a transparent PNG.",
        "Style: emoji-like pictogram — clean vector silhouette, very simple shapes, strong bold outline, almost no internal detail. Same kind of readability as the small Hearthstone attack/shield stat icons.",
        "CRITICAL SIZING: the silhouette must be LARGE and fill 85–95% of the image canvas. Minimal negative space around the subject. The shape should nearly touch all four edges of the square.",
        "The silhouette must be a uniform medium-light grey (around hex #A8A8A8 / value 165–185), fully desaturated (no hue tint). No colored details, no highlights; any internal shading must stay within a narrow grey range clearly brighter than pure black so the background keying works.",
      );
    } else if (kwColorMode === "sculpture") {
      parts.push(
        "A single carved monochrome sculpture of the subject, photographed on a completely flat pure-black background (hex #000000, uniform, no gradients, no texture, no vignette). The pure black background is mandatory — it will be keyed out to produce a transparent PNG.",
        "Material: polished pale stone / marble / alabaster / weathered bone / light bronze — choose ONE material and commit to it. Monochromatic: the entire sculpture is rendered in tonal variations of that single material color. No vivid colors, no paint, no rainbow tint.",
        "Style: detailed 3D bas-relief or fully carved statue, volumetric lighting, soft directional key light revealing form, subtle self-shadows. Unlike the flat-icon modes, fine carved detail IS allowed (drapery folds, chiseled edges, muscle definition, feather or scale texture), as long as the silhouette remains readable.",
        "CRITICAL SIZING: the sculpture must fill 85–95% of the image canvas. Minimal negative space around the subject.",
        "Lighting must stay OFF the background: no cast shadow on the ground, no light bloom, no fog, no atmospheric haze — the sculpture appears to float on pure black. Every visible pixel of the sculpture must be distinctly brighter than pure black so it survives the background keying.",
      );
    } else {
      parts.push(
        "Single colored silhouette icon, centered on a completely flat pure-black background (hex #000000, uniform, no gradients, no texture, no vignette). The pure black background is mandatory — it will be keyed out to produce a transparent PNG.",
        "Style: emoji-like pictogram — clean vector silhouette, simple bold shapes, strong readable outline, limited internal detail. Same kind of readability as the small Hearthstone ability icons.",
        "CRITICAL SIZING: the silhouette must be LARGE and fill 85–95% of the image canvas. Minimal negative space around the subject. The shape should nearly touch all four edges of the square.",
        "Palette: free artistic choice — pick whatever colors best fit the keyword's theme. The only constraint is that every colored pixel of the silhouette must be distinctly brighter than pure black so it survives the background keying (avoid pure near-black colors inside the silhouette itself).",
        "Simple flat shading only: 1–3 tonal steps per colored area, crisp edges, no painterly render, no photorealistic texture, no small gradients.",
      );
    }
    if (kwColorMode === "sculpture") {
      parts.push(
        "NO ornamental frame around the sculpture, NO gold trim, NO filigree, NO glow, NO particles. The edge of the canvas is pure black.",
        "1:1 square, centered composition, subject framed as if photographed head-on or from a slight three-quarter angle.",
      );
    } else {
      parts.push(
        // Hammer the no-frame rule — the AI repeatedly tries to draw a
        // square / rounded-rectangle outline AROUND the symbol when it
        // hears the word "icon". That outline is itself part of the
        // silhouette pixels, so it survives the background-keying and
        // shows up as a visible white square in-game. Be explicit that
        // the symbol stands alone with NOTHING enclosing it.
        "ABSOLUTE RULE — NO enclosing shape of any kind around the symbol. Forbidden: square outline, rectangular outline, rounded-rectangle outline, circle outline, badge, shield-shape, banner, plaque, cartouche, picture frame, double border, single border, hairline outline, glyph cartouche, escutcheon, button background, keycap. The symbol is a free-standing silhouette with empty pure-black space around it on all four sides.",
        "NO frame, NO border, NO medallion, NO baroque ornamentation, NO gold trim, NO filigree, NO glow, NO sparkles around the subject, NO particles, NO scanlines, NO halo, NO drop-shadow ring — pure black around the silhouette is mandatory.",
        "If the keyword name suggests a contained motif (e.g. \"shield\", \"crest\"), depict only the shape itself; do NOT add an extra outline or frame around it.",
        "The icon must remain perfectly readable at 24–32 pixels. No fine lines, no tiny ornaments.",
        "1:1 square, centered, symmetric whenever possible.",
      );
    }
    // Subject block: custom admin instructions, when present, replace the
    // default "keyword + meaning + creature/spell motif hint" trio literally.
    if (kwInstructions.trim()) {
      parts.push(`Subject: ${kwInstructions.trim()}`);
    } else {
      parts.push(`Subject: a simple iconic symbol that clearly represents the keyword "${label}" from a fantasy card game.`);
      if (desc) parts.push(`Meaning of the keyword (for inspiration only, do NOT depict literally): ${desc}`);
      parts.push(
        motifHost === "spell"
          ? "Since this is a SPELL keyword, favor very simple arcane motifs (a single rune shape, a small arcane circle, an elemental glyph)."
          : "Since this is a CREATURE keyword, favor very simple martial or body-state motifs (sword, shield, wings, fang, heart, etc.).",
      );
    }
    if (kwRefImageBase64) {
      parts.push(
        "A reference image is attached. Use ONLY its subject matter / pose / composition as visual inspiration for WHAT to depict. IGNORE its colors, lighting, background, artistic style, level of detail — the output MUST follow every rendering constraint stated above (background color, silhouette style, palette, sizing, no frame, no text). Do NOT copy the reference literally; re-interpret it within the required style.",
      );
    }
    parts.push(
      "Absolutely NO TEXT, no letters, no words, no numbers, no watermark.",
      "No characters, no faces, no full creature bodies with detailed anatomy — just a stylized silhouette.",
    );
    setKwPrompt(parts.join(" "));
    if (!kwName.trim()) {
      setKwName(label);
    }
  }

  // Converts a "silhouette on pure-black background" image into a PNG with a
  // transparent background. Keys out the black background via a brightness
  // threshold + ramp so edges stay anti-aliased. In "white" mode, every
  // visible pixel is also forced to pure white for a crisp emoji-like look.
  async function silhouetteToTransparentPng(
    srcUrl: string,
    mode: KwColorMode = "white",
    maxDim = 512,
  ): Promise<KwVariation> {
    return new Promise<KwVariation>((resolve, reject) => {
      const img = new window.Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d")!;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(img, 0, 0, width, height);
        const data = ctx.getImageData(0, 0, width, height);
        const px = data.data;
        const FLOOR = 20;
        const FULL_OPAQUE = 70;
        for (let i = 0; i < px.length; i += 4) {
          const r = px[i], g = px[i + 1], b = px[i + 2];
          const maxC = r > g ? (r > b ? r : b) : (g > b ? g : b);
          let alpha: number;
          if (maxC <= FLOOR) alpha = 0;
          else if (maxC >= FULL_OPAQUE) alpha = 255;
          else alpha = Math.round(((maxC - FLOOR) / (FULL_OPAQUE - FLOOR)) * 255);
          if (mode === "white") {
            px[i] = 255;
            px[i + 1] = 255;
            px[i + 2] = 255;
          } else if (mode === "grey") {
            px[i] = 168;
            px[i + 1] = 168;
            px[i + 2] = 168;
          }
          // "colored" and "sculpture" preserve the source RGB channels.
          px[i + 3] = alpha;
        }
        ctx.putImageData(data, 0, 0);
        const dataUrl = canvas.toDataURL("image/png");
        const base64 = dataUrl.split(",")[1];
        resolve({ base64, mime: "image/png", url: dataUrl });
      };
      img.onerror = reject;
      img.src = srcUrl;
    });
  }

  // Downsize + encode a reference image so Gemini stays fast and the payload
  // doesn't bloat. The reference is used only as visual inspiration — we don't
  // need to ship a full-res file.
  function handleKwRefImageChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const img = new window.Image();
    img.onload = () => {
      const MAX_DIM = 768;
      let { width, height } = img;
      if (width > MAX_DIM || height > MAX_DIM) {
        const ratio = Math.min(MAX_DIM / width, MAX_DIM / height);
        width = Math.round(width * ratio);
        height = Math.round(height * ratio);
      }
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d")!;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, 0, 0, width, height);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
      const base64 = dataUrl.split(",")[1];
      setKwRefImageBase64(base64);
      setKwRefImageMime("image/jpeg");
      setKwRefImagePreview(dataUrl);
    };
    img.onerror = () => setKwMessage({ ok: false, msg: tf('cannot_read_ref_image') });
    img.src = URL.createObjectURL(file);
  }

  function clearKwRefImage() {
    setKwRefImageBase64(null);
    setKwRefImageMime(null);
    setKwRefImagePreview(null);
  }

  function handleKwFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const variant = await silhouetteToTransparentPng(reader.result as string, kwColorMode);
        setKwVariations([variant]);
        setKwSelectedIdxs([0]);
        // Auto-fill the name from the selected keyword if the admin hasn't
        // typed one yet — otherwise the Save button stays disabled because
        // saveKeywordIcon's gate requires a non-empty name.
        if (kwSelectedAbility && !kwName.trim()) {
          setKwName(kwSelectedAbility.label);
        }
      } catch {
        setKwMessage({ ok: false, msg: tf('cannot_load_image') });
      }
    };
    reader.readAsDataURL(file);
  }

  async function generateKeywordIconImage() {
    if (!kwPrompt) return;
    setKwGenerating(true);
    setKwMessage(null);
    setKwVariations([]);
    setKwSelectedIdxs([]);

    const callOnce = async (): Promise<KwVariation | { error: string }> => {
      try {
        const res = await fetch("/api/cards/generate-image", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            prompt: kwPrompt,
            ...(kwRefImageBase64 && kwRefImageMime
              ? { referenceImageBase64: kwRefImageBase64, referenceImageMimeType: kwRefImageMime }
              : {}),
          }),
        });
        const data = await res.json();
        if (!res.ok || data.error) return { error: data.error ?? `Erreur ${res.status}` };
        const mime = data.mimeType ?? "image/png";
        const rawUrl = `data:${mime};base64,${data.imageBase64}`;
        return await silhouetteToTransparentPng(rawUrl, kwColorMode);
      } catch (err) {
        return { error: err instanceof Error ? err.message : tf('network_error') };
      }
    };

    const results = await Promise.all([callOnce(), callOnce(), callOnce()]);
    const ok = results.filter((r): r is KwVariation => "base64" in r);
    if (ok.length === 0) {
      const firstErr = results.find((r) => "error" in r) as { error: string } | undefined;
      setKwMessage({ ok: false, msg: firstErr?.error ?? "Aucune image générée." });
    } else {
      setKwVariations(ok);
      if (ok.length < 3) {
        setKwMessage({ ok: false, msg: tf('variants_failed', { n: 3 - ok.length }) });
      }
    }
    setKwGenerating(false);
  }

  async function saveKeywordIcon() {
    if (!kwName.trim() || !kwSelectedAbility || kwSelectedIdxs.length === 0) return;
    const picks = kwSelectedIdxs
      .map((i) => kwVariations[i])
      .filter((v): v is KwVariation => !!v);
    if (picks.length === 0) return;
    setKwSaving(true);
    setKwMessage(null);
    const baseName = kwName.trim();
    const multi = picks.length > 1;
    // For polymorphic abilities we save once per host so existing in-game
    // lookups keep finding the icon. Keys come from `abilityIconKeys`,
    // which mirrors what GameCard / HandCard pass to <KeywordIcon
    // keyword=... /> — snake_case engine id for creature (which can differ
    // from the registry id, e.g. convocation vs invocation), `spell_<id>`
    // for spell.
    const targets = abilityIconKeys(kwSelectedAbility).map(({ host, key }) => ({ host, keyword: key }));
    let ok = 0;
    let firstError: string | null = null;
    for (let idx = 0; idx < picks.length; idx++) {
      const variant = picks[idx];
      const name = multi ? `${baseName} #${idx + 1}` : baseName;
      for (const target of targets) {
        try {
          const res = await fetch("/api/keyword-icon-assets", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              name,
              imageBase64: variant.base64,
              imageMimeType: variant.mime,
              keyword_type: target.host,
              keyword: target.keyword,
              style: "simple",
              prompt: kwPrompt,
            }),
          });
          const data = await res.json();
          if (!res.ok || data.error) {
            if (!firstError) firstError = data.error ?? `Erreur ${res.status}`;
          } else {
            ok++;
          }
        } catch (err) {
          if (!firstError) firstError = err instanceof Error ? err.message : tf('network_error');
        }
      }
    }
    if (ok > 0 && !firstError) {
      const total = picks.length * targets.length;
      setKwMessage({
        ok: true,
        msg:
          targets.length > 1
            ? `${ok}/${total} icônes enregistrées (créature + action).`
            : multi
            ? `${ok} icônes enregistrées.`
            : tf('icon_saved', { name: baseName }),
      });
      setKwVariations([]);
      setKwSelectedIdxs([]);
      setKwName("");
      setKwPrompt("");
      clearKwRefImage();
      await loadKwAssets();
    } else if (ok > 0) {
      setKwMessage({ ok: false, msg: tf('icons_saved_partial', { ok, error: firstError ?? "" }) });
      await loadKwAssets();
    } else {
      setKwMessage({ ok: false, msg: firstError ?? "Erreur inconnue" });
    }
    setKwSaving(false);
  }

  async function activateKwAsset(id: number) {
    await fetch("/api/keyword-icon-assets", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    await loadKwAssets();
  }

  async function deleteKwAsset(id: number, name: string) {
    if (!confirm(tf('confirm_delete_icon', { name }))) return;
    await fetch("/api/keyword-icon-assets", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    await loadKwAssets();
  }

  const CB_DEFAULT_MAX_PRINTS: Record<string, number> = {
    "Légendaire": 1,
    "Épique": 10,
    "Rare": 100,
    "Peu Commune": 1000,
  };

  const cbFactionDef = cbFaction ? FACTIONS[cbFaction as keyof typeof FACTIONS] : null;
  const cbFactionRaces = cbFactionDef?.races
    ?? getAllRaces().sort();
  const cbFactionClans: string[] = cbRace ? getClanNamesForRace(cbFaction, cbRace) : getAllClanNames(cbFaction);

  const bdFactionDef = bdFaction ? FACTIONS[bdFaction as keyof typeof FACTIONS] : null;
  const bdFactionRaces = bdFactionDef?.races
    ?? getAllRaces().sort();
  // Sans race, on propose TOUS les clans de la faction : la race d'un plateau
  // est facultative, son clan ne doit pas en dépendre (plateau du mois).
  const bdFactionClans: string[] = bdRace ? getClanNamesForRace(bdFaction, bdRace) : getAllClanNames(bdFaction);

  function generateCardBackPrompt() {
    const factionDef = cbFaction ? FACTIONS[cbFaction as keyof typeof FACTIONS] : null;
    // Faction keys in the FACTIONS map (Elfes, Humains, …) are themselves
    // the display label, so the previous `factionDef.label` was always
    // undefined at runtime — fall through to the raw key.
    const factionName = cbFaction;
    const factionAlign = factionDef?.alignment ?? null;

    const parts: string[] = [];
    parts.push(
      "A rich fantasy card back illustration — pure full-bleed artwork only.",
      "Portrait 3:4 aspect ratio, vertically AND horizontally symmetrical, highly detailed digital painting.",
      "ABSOLUTELY NO FRAME, NO BORDER, NO RECTANGULAR OUTLINE, NO ORNAMENTAL RIM, NO LETTERBOX, NO TRIM around the edges. A proper ornamental frame will be added later by a separate overlay, so painting one into the image is forbidden.",
      "CRITICAL — BACKDROP FILLS THE ENTIRE CANVAS: the scene's background (dark stone, nebula, runic tapestry, atmospheric void, deep forest, stormy sky, etc.) MUST extend edge to edge in every direction. There MUST NOT be any lighter/brighter rectangular area nested inside the canvas; NO cream, NO ivory, NO white, NO pale, NO beige, NO off-white padding, margin, mat or passepartout surrounding the central motif. The outer pixels of the image carry the SAME dark atmospheric tones as the rest of the background — you are painting a seamless mural, not a small illustration mounted on a mat.",
      "Central focus: a large heraldic medallion, sigil, crest, mythical silhouette or arcane glyph anchored at the exact visual center, glowing with magical light — it emerges organically from the dark backdrop, it is NOT placed inside a smaller inner frame or lighter panel.",
      "Surround the emblem with rich baroque filigree, intertwining scrollwork, jewels, runes or elemental motifs woven directly into the dark background and extending all the way to the canvas corners — no empty negative space, no lighter ring, no transition to a paler colour at the edges.",
      "Rich jewel tones, deep contrast, subtle volumetric glow, polished AAA trading-card-game illustration quality.",
    );

    if (factionName) {
      parts.push(`Thematic faction: ${factionName}.`);
    }
    if (factionAlign) {
      const alignDesc: Record<string, string> = {
        bon: "luminous, noble, heroic atmosphere, warm gold and ivory palette",
        neutre: "balanced mystical atmosphere, silver and azure palette",
        "maléfique": "dark, ominous, corrupted atmosphere, crimson, black and purple palette, gothic motifs",
        "spéciale": "opulent treasure-hunter aesthetic, deep gold and emerald palette",
      };
      if (alignDesc[factionAlign]) parts.push(alignDesc[factionAlign] + ".");
    }
    if (cbRace) {
      parts.push(`Central emblem themed around ${cbRace}: incorporate iconic silhouette, weapons or natural elements of that race into the crest.`);
    }
    if (cbClan) {
      parts.push(`Subtle decorative motif hinting at the "${cbClan}" clan woven into the frame.`);
    }
    if (cbInstructions.trim()) {
      parts.push(`Additional requirements from the artist: ${cbInstructions.trim()}`);
    }

    if (cbRefImageBase64) {
      parts.push(
        "A reference image is attached. Use ONLY its subject / palette / mood / style as visual inspiration. Do NOT copy its composition literally — the output MUST still follow every rule stated above (BORDERLESS full-bleed, dark atmospheric edges, no cream mat / ivory passepartout / pale margin, centered symmetrical emblem).",
      );
    }
    parts.push(
      "No characters in the foreground, no figures, no portraits — only the ornamental emblem composition.",
      "Absolutely NO TEXT, no letters, no words, no numbers, no watermark, no logo, no signature.",
      "Strictly centered, perfectly symmetrical composition filling the whole canvas.",
      "FINAL REMINDER: this is a BORDERLESS full-bleed illustration. Any rectangular frame, ornamental rim, outer trim, letterbox, cream mat, ivory passepartout, beige padding or pale outer band is STRICTLY FORBIDDEN — the outer decorative frame is added separately by a fixed SVG overlay after generation. The edge pixels of the image must be dark atmospheric artwork, never a light-colour margin.",
    );
    setCbPrompt(parts.join(" "));
  }

  function handleCardBackRefImageChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const img = new window.Image();
    img.onload = () => {
      // Down-sample the reference so the Gemini multimodal payload stays
      // light (~60 KB). Quality doesn't need to be pristine — it's just a
      // visual style anchor for the model.
      const MAX_DIM = 768;
      let { width, height } = img;
      if (width > MAX_DIM || height > MAX_DIM) {
        const ratio = Math.min(MAX_DIM / width, MAX_DIM / height);
        width = Math.round(width * ratio);
        height = Math.round(height * ratio);
      }
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d")!;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, 0, 0, width, height);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
      const base64 = dataUrl.split(",")[1];
      setCbRefImageBase64(base64);
      setCbRefImageMime("image/jpeg");
      setCbRefImagePreview(dataUrl);
    };
    img.onerror = () => setCbMessage({ ok: false, msg: tf('cannot_read_ref_image') });
    img.src = URL.createObjectURL(file);
  }

  function clearCardBackRefImage() {
    setCbRefImageBase64(null);
    setCbRefImageMime(null);
    setCbRefImagePreview(null);
  }

  function handleCardBackFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const result = reader.result as string;
        const mime = file.type || "image/png";
        const base64 = result.split(",")[1];
        // First strip any near-black / transparent matte the upload might
        // already have — otherwise our frame's border would sit on top of
        // another black border and the content would drift inward.
        const trimmed = await autoTrimDarkBorders(base64, mime);
        // Compose manually uploaded artwork into the same frame the AI
        // path uses — preview + saved image stay consistent regardless
        // of the source.
        const frame = getCardBackFrame(cbFrameId);
        const framed = await composeCardBack(trimmed.base64, trimmed.mime, frame);
        setCbImageBase64(framed.base64);
        setCbImageMime(framed.mime);
        setCbImagePreview(`data:${framed.mime};base64,${framed.base64}`);
        // Clear any prior multi-variant state so the single composed image
        // becomes the one the admin saves.
        setCbVariations([]);
        setCbSelectedIdxs([]);
      } catch (err) {
        setCbMessage({ ok: false, msg: err instanceof Error ? err.message : tf('import_error') });
      }
    };
    reader.readAsDataURL(file);
  }

  async function generateCardBackImage() {
    if (!cbPrompt) return;
    setCbGenerating(true);
    setCbMessage(null);
    setCbVariations([]);
    setCbSelectedIdxs([]);
    // Also clear the single-image state so the preview panel shows the fresh
    // variation grid instead of a stale single render.
    setCbImageBase64(null);
    setCbImageMime(null);
    setCbImagePreview(null);

    const frame = getCardBackFrame(cbFrameId);

    const callOnce = async (): Promise<CbVariation | { error: string }> => {
      try {
        const hasRef = !!(cbRefImageBase64 && cbRefImageMime);
        const res = await fetch("/api/cards/generate-image", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            prompt: cbPrompt,
            // Generate the underlying illustration in portrait 3:4. The SVG
            // frame will crop it into its inner 5:7-ish window below.
            aspectRatio: "3:4",
            // Imagen 4 Ultra doesn't accept reference images — the API
            // gracefully falls back to Gemini multimodal when one is
            // attached, so highRes stays on for the no-ref case.
            highRes: !hasRef,
            ...(hasRef
              ? { referenceImageBase64: cbRefImageBase64, referenceImageMimeType: cbRefImageMime }
              : {}),
          }),
        });
        const data = await res.json();
        if (!res.ok || data.error) return { error: data.error ?? `Erreur ${res.status}` };
        // Strip any residual near-black rim the model may have left on the
        // illustration edges before dropping it inside the frame.
        const trimmed = await autoTrimDarkBorders(
          data.imageBase64,
          data.mimeType ?? "image/png",
        );
        // Compose the raw illustration into the fixed SVG frame. The frame
        // owns the outer border so we no longer depend on the AI painting
        // clean edges — cover-fit + overlay guarantees every variant ends
        // up with the same perfect rim.
        const framed = await composeCardBack(trimmed.base64, trimmed.mime, frame);
        return {
          base64: framed.base64,
          mime: framed.mime,
          url: `data:${framed.mime};base64,${framed.base64}`,
        };
      } catch (err) {
        return { error: err instanceof Error ? err.message : tf('network_error') };
      }
    };

    const calls = cbVariantMode === 3 ? [callOnce(), callOnce(), callOnce()] : [callOnce()];
    const results = await Promise.all(calls);
    const ok = results.filter((r): r is CbVariation => "base64" in r);

    if (ok.length === 0) {
      const firstErr = results.find((r) => "error" in r) as { error: string } | undefined;
      setCbMessage({ ok: false, msg: firstErr?.error ?? "Aucune image générée." });
    } else {
      setCbVariations(ok);
      // Auto-pick the single variant so the admin can save in one click.
      if (cbVariantMode === 1) {
        setCbSelectedIdxs([0]);
        setCbImageBase64(ok[0].base64);
        setCbImageMime(ok[0].mime);
        setCbImagePreview(ok[0].url);
      }
      if (ok.length < cbVariantMode) {
        setCbMessage({ ok: false, msg: tf('variants_failed', { n: cbVariantMode - ok.length }) });
      }
    }
    setCbGenerating(false);
  }

  // Toggle selection of a variant (multi-select). Also sync the single
  // preview state so the "Rogner davantage" button and saved payload keep
  // working against the last clicked variant.
  function toggleCbSelection(idx: number) {
    setCbSelectedIdxs((prev) => {
      const has = prev.includes(idx);
      const next = has ? prev.filter((i) => i !== idx) : [...prev, idx];
      const focus = has ? next[next.length - 1] : idx;
      if (focus !== undefined) {
        const v = cbVariations[focus];
        if (v) {
          setCbImageBase64(v.base64);
          setCbImageMime(v.mime);
          setCbImagePreview(v.url);
        }
      } else {
        setCbImageBase64(null);
        setCbImageMime(null);
        setCbImagePreview(null);
      }
      return next;
    });
  }

  async function saveCardBack() {
    if (!cbName.trim()) return;
    // Determine what to save: either the selected multi-variants, or the
    // single active preview (manual upload / legacy single-gen path).
    const picks: { base64: string; mime: string }[] = [];
    if (cbVariations.length > 0 && cbSelectedIdxs.length > 0) {
      for (const i of cbSelectedIdxs) {
        const v = cbVariations[i];
        if (v) picks.push({ base64: v.base64, mime: v.mime });
      }
    } else if (cbImageBase64 && cbImageMime) {
      picks.push({ base64: cbImageBase64, mime: cbImageMime });
    }
    if (picks.length === 0) return;
    // Une édition n'a qu'un dos, et il prend la faction du mois.
    if (cbMois && picks.length > 1) {
      setCbMessage({ ok: false, msg: "Un dos du mois est unique : ne gardez qu'une variante." });
      return;
    }
    if (cbMois && (!cbFaction || !cbClan)) {
      setCbMessage({ ok: false, msg: "Un dos du mois doit avoir une faction et un clan : il est réservé aux decks de ce clan." });
      return;
    }

    setCbSaving(true);
    setCbMessage(null);
    const baseName = cbName.trim();
    const multi = picks.length > 1;
    const effectiveMax = cbRarity === "Commune" ? null : (cbMaxPrints ?? CB_DEFAULT_MAX_PRINTS[cbRarity] ?? null);
    let ok = 0;
    let firstError: string | null = null;
    for (let idx = 0; idx < picks.length; idx++) {
      const p = picks[idx];
      const variantName = multi ? `${baseName} #${idx + 1}` : baseName;
      // Only the first saved variant may claim the default slot, mirroring
      // the boards-save logic so we don't clear-and-reassign N times.
      const isDefault = cbIsDefault && idx === 0;
      try {
        const res = await fetch("/api/card-backs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: variantName,
            imageBase64: p.base64,
            imageMimeType: p.mime,
            rarity: cbMois ? "Peu Commune" : cbRarity,
            max_prints: cbMois ? null : effectiveMax,
            is_default: cbMois ? false : isDefault,
            // Faction et clan choisis : le dos est rangé dans sa faction, et un
            // dos de clan est réservé aux decks de ce clan.
            ...(cbFaction ? { faction: cbFaction, clan: cbClan || null } : {}),
            ...(cbMois ? { subscription_month: cbMois } : {}),
          }),
        });
        const data = await res.json();
        if (!res.ok || data.error) {
          if (!firstError) firstError = data.error ?? `Erreur ${res.status}`;
        } else {
          ok++;
        }
      } catch (err) {
        if (!firstError) firstError = err instanceof Error ? err.message : tf('network_error');
      }
    }

    if (ok > 0 && !firstError) {
      setCbMessage({ ok: true, msg: multi ? tf('backs_saved', { n: ok }) : tf('back_saved', { name: baseName }) });
      if (cbMois) { setCbMois(null); rechargerEditionsAbo(); }
      setCbName("");
      setCbImageBase64(null);
      setCbImageMime(null);
      setCbImagePreview(null);
      setCbPrompt("");
      setCbVariations([]);
      setCbSelectedIdxs([]);
    } else if (ok > 0) {
      setCbMessage({ ok: false, msg: tf('backs_saved_partial', { ok, error: firstError ?? "" }) });
    } else {
      setCbMessage({ ok: false, msg: firstError ?? "Erreur inconnue" });
    }
    setCbSaving(false);
  }

  // ─── GAME BOARDS — prompt + reference + generation + save ─────────────────
  function generateBoardPrompt() {
    const preset = BOARD_ENV_PRESETS.find((p) => p.id === bdEnvPreset) ?? BOARD_ENV_PRESETS[0];
    const factionDef = bdFaction ? FACTIONS[bdFaction as keyof typeof FACTIONS] : null;
    const factionName = bdFaction;
    const factionAlign = factionDef?.alignment ?? null;
    const alignDesc: Record<string, string> = {
      bon: "luminous, noble, heroic atmosphere, warm gold and ivory accents",
      neutre: "balanced mystical atmosphere, silver and azure accents",
      "maléfique": "dark, ominous, corrupted atmosphere, crimson, black and purple accents, gothic motifs",
      "spéciale": "opulent treasure-hunter aesthetic, deep gold and emerald accents",
    };

    const parts: string[] = [];
    // Composition rules depend on the selected style (classic / minimal).
    const style = BOARD_STYLES[bdStyle];
    parts.push(...style.compositionRules);

    // Subject block: custom instructions replace the preset/faction hints if
    // provided, matching the keyword-icon forge behavior.
    if (bdInstructions.trim()) {
      parts.push(`Subject: ${bdInstructions.trim()}`);
    } else {
      parts.push(`Subject: ${preset.hints}.`);
      if (factionName) {
        parts.push(`Thematic faction: ${factionName}${factionAlign && alignDesc[factionAlign] ? `, ${alignDesc[factionAlign]}` : ""}.`);
      }
      if (bdRace) {
        parts.push(`Thematic ${bdRace} influence on the props, architecture and natural elements of the scene.`);
      }
      if (bdClan) {
        // Charte du clan : son univers (palette, matériaux, motifs) habille les
        // bandes latérales et les accessoires. Sans charte, l'ancien rappel.
        parts.push(bdCharte
          ? `Clan "${bdClan}": dress the side strips and props in this clan's art direction.\n${bdCharte}`
          : `Subtle decorative motif hinting at the "${bdClan}" clan woven into the side strips and props.`);
      }
    }

    if (bdRefImageBase64) {
      const refReminder =
        bdStyle === "surface"
          ? "top-down 3/4, entire frame filled with a single natural terrain texture, no frame, no props, no decoration, 16:9, full-bleed"
          : bdStyle === "minimal"
            ? "top-down 3/4, empty central play area, decoration only on outer borders, ornate rectangular frame, 16:9, full-bleed"
            : "top-down 3/4, symmetric halves, central divider, ornate rectangular frame, 16:9, full-bleed";
      parts.push(
        `A reference image is attached. Use ONLY its subject / mood / palette as inspiration. Do NOT copy its composition literally — the output MUST still follow every composition rule stated above (${refReminder}).`,
      );
    }

    // Negative rules.
    parts.push(
      "No characters in the foreground, no figures, no portraits, no playing cards, no UI elements, no game overlays.",
      "Absolutely NO TEXT, no letters, no words, no numbers, no watermark, no logo, no signature.",
      "Strictly symmetric between the two horizontal halves and between left and right sides.",
    );

    setBdPrompt(parts.join(" "));
    if (!bdName.trim()) setBdName(preset.label);
  }

  function handleBoardRefImageChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const img = new window.Image();
    img.onload = () => {
      const MAX_DIM = 768;
      let { width, height } = img;
      if (width > MAX_DIM || height > MAX_DIM) {
        const ratio = Math.min(MAX_DIM / width, MAX_DIM / height);
        width = Math.round(width * ratio);
        height = Math.round(height * ratio);
      }
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d")!;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, 0, 0, width, height);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
      const base64 = dataUrl.split(",")[1];
      setBdRefImageBase64(base64);
      setBdRefImageMime("image/jpeg");
      setBdRefImagePreview(dataUrl);
    };
    img.onerror = () => setBdMessage({ ok: false, msg: tf('cannot_read_ref_image') });
    img.src = URL.createObjectURL(file);
  }

  function clearBoardRefImage() {
    setBdRefImageBase64(null);
    setBdRefImageMime(null);
    setBdRefImagePreview(null);
  }

  // Import a board image directly from the computer instead of generating one.
  // The file is resized/encoded and injected as a selected variant so it flows
  // through the exact same save pipeline (signed upload + board row) as AI ones.
  function handleBoardImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const img = new window.Image();
    img.onload = () => {
      // 3840 : de quoi accueillir un plateau importé en haute définition ou
      // au format large (21:9), que /api/boards reconnaît à l'enregistrement.
      const MAX_W = 3840;
      let { width, height } = img;
      if (width > MAX_W) {
        height = Math.round(height * (MAX_W / width));
        width = MAX_W;
      }
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d")!;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, 0, 0, width, height);
      const mime = "image/webp";
      const dataUrl = canvas.toDataURL(mime, 0.9);
      const base64 = dataUrl.split(",")[1];
      setBdVariantMode(1);
      setBdVariations([{ base64, mime, url: dataUrl }]);
      setBdSelectedIdxs([0]);
      setBdMessage({ ok: true, msg: tf('image_imported') });
    };
    img.onerror = () => setBdMessage({ ok: false, msg: tf('cannot_read_imported_image') });
    img.src = URL.createObjectURL(file);
    e.target.value = ""; // allow re-importing the same file
  }

  async function generateBoardImage() {
    if (!bdPrompt) return;
    setBdGenerating(true);
    setBdMessage(null);
    setBdVariations([]);
    setBdSelectedIdxs([]);

    const callOnce = async (): Promise<BdVariation | { error: string }> => {
      try {
        // Un plateau s'affiche en plein écran, jusque sur des écrans
        // ultra-larges : route dédiée, qui le génère en 21:9 à la plus haute
        // définition du générateur puis le rend en WebP à une largeur utile.
        // À l'enregistrement, /api/boards en tire l'illustration 16:9 (le
        // centre) et garde l'image entière comme version large.
        const res = await fetch("/api/boards/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            prompt: bdPrompt,
            ...(bdRefImageBase64 && bdRefImageMime
              ? { referenceImageBase64: bdRefImageBase64, referenceImageMimeType: bdRefImageMime }
              : {}),
          }),
        });
        const data = await res.json();
        if (!res.ok || data.error) return { error: data.error ?? `Erreur ${res.status}` };
        const mime = data.mimeType ?? "image/png";
        return {
          base64: data.imageBase64,
          mime,
          url: `data:${mime};base64,${data.imageBase64}`,
        };
      } catch (err) {
        return { error: err instanceof Error ? err.message : tf('network_error') };
      }
    };

    const calls = bdVariantMode === 3
      ? [callOnce(), callOnce(), callOnce()]
      : [callOnce()];
    const results = await Promise.all(calls);
    const ok = results.filter((r): r is BdVariation => "base64" in r);
    if (ok.length === 0) {
      const firstErr = results.find((r) => "error" in r) as { error: string } | undefined;
      setBdMessage({ ok: false, msg: firstErr?.error ?? "Aucune image générée." });
    } else {
      setBdVariations(ok);
      // Auto-pick the single variant so admin can save in one click.
      if (bdVariantMode === 1) setBdSelectedIdxs([0]);
      if (ok.length < bdVariantMode) {
        setBdMessage({ ok: false, msg: tf('variants_failed', { n: bdVariantMode - ok.length }) });
      }
    }
    setBdGenerating(false);
  }

  /** Génère et enregistre la version 4:3 de plateaux tout juste créés. Un échec
   *  ne touche pas au plateau : il garde ses bandes floutées sur iPad, et la
   *  version se refait depuis /admin/boards. */
  async function genererVersionsHautes(plateaux: { id: number; name: string }[]) {
    setBdTallEnCours((n) => n + plateaux.length);
    const echecs: string[] = [];
    await Promise.all(plateaux.map(async ({ id, name }) => {
      try {
        const res = await fetch(`/api/boards/${id}/tall`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ valider: true }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.error) throw new Error(data.error ?? `Erreur ${res.status}`);
      } catch (err) {
        echecs.push(`${name} (${err instanceof Error ? err.message : "erreur"})`);
      } finally {
        setBdTallEnCours((n) => Math.max(0, n - 1));
      }
    }));
    const reussis = plateaux.length - echecs.length;
    setBdMessage(echecs.length === 0
      ? { ok: true, msg: reussis > 1 ? `Version iPad (4:3) enregistrée pour les ${reussis} plateaux.` : `Version iPad (4:3) enregistrée pour « ${plateaux[0].name} ».` }
      : { ok: false, msg: `Version iPad (4:3) non générée pour : ${echecs.join(" ; ")}. Les plateaux sont enregistrés ; la version iPad se refait depuis /admin/boards.` });
  }

  async function saveBoard() {
    if (!bdName.trim() || bdSelectedIdxs.length === 0) return;
    const picks = bdSelectedIdxs
      .map((i) => bdVariations[i])
      .filter((v): v is BdVariation => !!v);
    if (picks.length === 0) return;
    // Une édition n'a qu'un plateau, et il prend la faction du mois.
    if (bdMois && picks.length > 1) {
      setBdMessage({ ok: false, msg: "Un plateau du mois est unique : ne gardez qu'une variante." });
      return;
    }
    if (bdMois && (!bdFaction || !bdClan)) {
      setBdMessage({ ok: false, msg: "Un plateau du mois doit avoir une faction et un clan : il est réservé aux decks de ce clan." });
      return;
    }
    setBdSaving(true);
    setBdMessage(null);
    const baseName = bdName.trim();
    const multi = picks.length > 1;
    const effectiveMax = bdRarity === "Commune" ? null : (bdMaxPrints ?? BD_DEFAULT_MAX_PRINTS[bdRarity] ?? null);
    let ok = 0;
    let firstError: string | null = null;
    const crees: { id: number; name: string }[] = [];
    for (let idx = 0; idx < picks.length; idx++) {
      const variant = picks[idx];
      const name = multi ? `${baseName} #${idx + 1}` : baseName;
      // Only the first picked variant may claim the default slot — otherwise
      // the server clears and re-assigns default N times, leaving the last
      // POST as the winner instead of the first.
      const isDefault = bdIsDefault && idx === 0;
      try {
        // 1. Request a signed upload URL against the board-images bucket.
        //    This sidesteps the ~6 MB JSON body limit imposed by Netlify on
        //    the /api/boards route — Imagen 4 Ultra 2K variants can easily
        //    weigh 5-15 MB as base64.
        const ext = (variant.mime.split("/")[1] ?? "webp").replace("+xml", "");
        const urlRes = await fetch("/api/boards/upload-url", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ext }),
        });
        const urlData = await urlRes.json();
        if (!urlRes.ok || !urlData?.signedUrl || !urlData?.publicUrl) {
          if (!firstError) firstError = urlData?.error ?? "URL signée indisponible";
          continue;
        }

        // 2. PUT the decoded bytes directly to Supabase Storage.
        const blob = new Blob([base64ToBytes(variant.base64)], { type: variant.mime });
        const putRes = await fetch(urlData.signedUrl, {
          method: "PUT",
          headers: { "Content-Type": variant.mime },
          body: blob,
        });
        if (!putRes.ok) {
          if (!firstError) firstError = `Upload storage échoué (${putRes.status})`;
          continue;
        }

        // 3. Persist the board row referencing the public URL only.
        // The in-game layout is derived from the composition style:
        // selecting "mtgo" as the visual composition automatically enables
        // the MTGO in-game UI (clickable graveyard tile + side panels);
        // every other style keeps the legacy "classic" layout.
        const layoutId = bdStyle === "mtgo" ? "mtgo" : "classic";
        const res = await fetch("/api/boards", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name,
            imageUrl: urlData.publicUrl,
            rarity: bdMois ? "Peu Commune" : bdRarity,
            max_prints: bdMois ? null : effectiveMax,
            is_default: bdMois ? false : isDefault,
            ...(bdMois ? { subscription_month: bdMois } : {}),
            layout: layoutId,
            graveyardImageBase64: layoutId === "mtgo" ? bdGraveyardBase64 ?? undefined : undefined,
            graveyardImageMimeType: layoutId === "mtgo" ? bdGraveyardMime ?? undefined : undefined,
            faction: bdFaction || null,
            race: bdRace || null,
            clan: bdClan || null,
          }),
        });
        const data = await res.json();
        if (!res.ok || data.error) {
          if (!firstError) firstError = data.error ?? `Erreur ${res.status}`;
        } else {
          ok++;
          if (typeof data.id === "number") crees.push({ id: data.id, name });
        }
      } catch (err) {
        if (!firstError) firstError = err instanceof Error ? err.message : tf('network_error');
      }
    }
    // Version iPad (4:3) des plateaux qui viennent d'être créés. Lancée sans
    // attendre : le plateau est déjà enregistré et utilisable, la forge reste
    // libre pendant la génération (une à deux minutes par plateau).
    if (bdTallAuto && crees.length > 0) void genererVersionsHautes(crees);
    if (ok > 0 && !firstError) {
      setBdMessage({ ok: true, msg: multi ? tf('boards_saved', { n: ok }) : tf('board_saved_named', { name: baseName }) });
      if (bdMois) { setBdMois(null); rechargerEditionsAbo(); }
      setBdName("");
      setBdVariations([]);
      setBdSelectedIdxs([]);
      setBdPrompt("");
      setBdFaction("");
      setBdRace("");
      setBdClan("");
      clearBoardRefImage();
    } else if (ok > 0) {
      setBdMessage({ ok: false, msg: tf('boards_saved_partial', { ok, error: firstError ?? "" }) });
    } else {
      setBdMessage({ ok: false, msg: firstError ?? "Erreur inconnue" });
    }
    setBdSaving(false);
  }

  // ─── PRINTS (séries limitées) ──────────────────────────────────────────────
  const [printsCards, setPrintsCards] = useState<{ id: number; name: string; mana_cost: number; rarity: string | null; card_year: number | null; card_month: number | null; set_id: number | null }[]>([]);
  const [printsProfiles, setPrintsProfiles] = useState<{ id: string; username: string }[]>([]);
  const [selectedPrintCard, setSelectedPrintCard] = useState<{ id: number; name: string; rarity: string | null } | null>(null);
  const [printsList, setPrintsList] = useState<{ id: number; print_number: number; max_prints: number; owner_id: string | null; owner_username: string | null; is_tradeable: boolean }[]>([]);
  const [printsLoading, setPrintsLoading] = useState(false);
  const [printsSearch, setPrintsSearch] = useState("");

  async function loadPrintsData() {
    const [cardsRes, profRes] = await Promise.all([
      fetch("/api/cards/save"),
      fetch("/api/collections/role"),
    ]);
    const cardsData = await cardsRes.json();
    const profData = await profRes.json();
    setPrintsCards(Array.isArray(cardsData) ? cardsData.filter((c: { set_id: number | null; card_year: number | null }) => c.set_id == null && c.card_year) : []);
    setPrintsProfiles(Array.isArray(profData) ? profData : []);
  }

  async function loadPrintsList(cardId: number) {
    setPrintsLoading(true);
    try {
      const res = await fetch(`/api/card-prints?cardId=${cardId}`);
      const data = await res.json();
      setPrintsList(Array.isArray(data) ? data : []);
    } finally {
      setPrintsLoading(false);
    }
  }

  async function assignPrint(printId: number, ownerId: string | null) {
    await fetch("/api/card-prints", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ printId, ownerId }),
    });
    if (selectedPrintCard) loadPrintsList(selectedPrintCard.id);
  }

  async function togglePrintTradeable(printId: number, current: boolean) {
    await fetch("/api/card-prints", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ printId, isTradeable: !current }),
    });
    if (selectedPrintCard) loadPrintsList(selectedPrintCard.id);
  }

  // ─── MANUAL MODE ───────────────────────────────────────────────────────────
  const [forgeMode, setForgeMode] = useState<"auto" | "manuel">("auto");
  const [manualName, setManualName] = useState("");
  // Homonyme détecté EN AMONT. La sauvegarde refuse déjà les doublons (409),
  // mais elle ne le fait qu'après la génération de l'illustration — et comme
  // le garde serveur est placé avant l'upload, un refus fait tout perdre.
  // On prévient donc dès la saisie. `null` = pas de collision connue.
  const [nameTaken, setNameTaken] = useState<{ id: number; name: string } | null>(null);

  // Interroge /api/cards/name-check à la frappe (débounce 400 ms). La réponse
  // périmée est ignorée via `abort` : sans cela, une requête lente sur un
  // ancien nom pourrait écraser le verdict du nom courant.
  useEffect(() => {
    const needle = manualName.trim();
    if (!needle) { setNameTaken(null); return; }
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/cards/name-check?name=${encodeURIComponent(needle)}`, { signal: ctrl.signal });
        if (!res.ok) return;
        const data = await res.json();
        setNameTaken(data?.taken ? data.existing : null);
      } catch {
        // Réseau coupé ou requête annulée : on reste silencieux, le garde
        // serveur de la sauvegarde reste le filet de sécurité.
      }
    }, 400);
    return () => { clearTimeout(timer); ctrl.abort(); };
  }, [manualName]);
  const [manualMana, setManualMana] = useState(3);
  const [manualAttack, setManualAttack] = useState(3);
  const [manualDefense, setManualDefense] = useState(3);
  const [manualPower, setManualPower] = useState(2);
  const [manualLifeCost, setManualLifeCostBrut] = useState(0);
  const [manualDiscardCost, setManualDiscardCostBrut] = useState(0);
  const [manualSacrificeCost, setManualSacrificeCostBrut] = useState(0);
  const [manualExileCost, setManualExileCostBrut] = useState(0);
  const [manualTopdeckCost, setManualTopdeckCostBrut] = useState(0);
  const [manualRetreatCost, setManualRetreatCostBrut] = useState(0);
  // UN SEUL coût additionnel par carte (brief compteurs blasons §7, contrainte
  // CHECK en base). Le formulaire l'applique à la saisie : poser un coût > 0
  // remet les quatre autres à zéro, au lieu de laisser l'aperçu en afficher un
  // seul en silence et l'API refuser la carte à l'enregistrement.
  const exclusifs = [setManualLifeCostBrut, setManualDiscardCostBrut, setManualSacrificeCostBrut, setManualExileCostBrut, setManualTopdeckCostBrut, setManualRetreatCostBrut] as const;
  const poserCoutExclusif = (moi: (typeof exclusifs)[number], v: number) => {
    if (v > 0) for (const setter of exclusifs) if (setter !== moi) setter(0);
    moi(v);
  };
  const setManualLifeCost = (v: number) => poserCoutExclusif(setManualLifeCostBrut, v);
  const setManualDiscardCost = (v: number) => poserCoutExclusif(setManualDiscardCostBrut, v);
  const setManualSacrificeCost = (v: number) => poserCoutExclusif(setManualSacrificeCostBrut, v);
  const setManualExileCost = (v: number) => poserCoutExclusif(setManualExileCostBrut, v);
  const setManualTopdeckCost = (v: number) => poserCoutExclusif(setManualTopdeckCostBrut, v);
  const setManualRetreatCost = (v: number) => poserCoutExclusif(setManualRetreatCostBrut, v);
  // OBJETS : second coût en mana, payé à chaque équipement.
  const [manualEquipCost, setManualEquipCost] = useState(0);
  /** La carte se saisit-elle comme une UNITÉ ? Vrai pour les unités et les
   *  OBJETS : les deux portent une paire de stats (pour l'objet, c'est le bonus
   *  qu'il confère) et des capacités de créature, et aucun des deux ne porte de
   *  mot-clé de sort. Ce prédicat remplace les `type === "Unité"` qui voulaient
   *  dire cela — et non « c'est une créature ». */
  const porteStats = type === "Unité" || type === "Objet";
  // Son inverse, `!porteStats`, veut dire « c'est un SORT » — et sept sites le
  // disaient par `type !== "Unité"`. Sur un objet, ils affichaient le panneau
  // « Effets du sort » et proposaient des mots-clés de sort que la sauvegarde
  // jetait ensuite en silence (`buildSpellData` rend null hors sort).
  const [manualEveilCost, setManualEveilCost] = useState(0);
  const [manualAbility, setManualAbility] = useState("");
  const [manualFlavorText, setManualFlavorText] = useState("");
  const [manualIllustrationPrompt, setManualIllustrationPrompt] = useState("");
  // Charte graphique choisie pour le prompt (null = celle par défaut du clan).
  const [manualStyleGuideId, setManualStyleGuideId] = useState<number | null>(null);
  // Free-form context the admin can write to steer image generation. Fed
  // into the prompt-generation prompt (so it shapes the auto-built
  // illustrationPrompt) AND appended at image-generation time (so even
  // a hand-edited prompt receives the same guidance).
  const [manualExtraContext, setManualExtraContext] = useState("");
  const [genIllusPromptLoading, setGenIllusPromptLoading] = useState(false);
  const [manualKeywords, setManualKeywords] = useState<string[]>([]);
  const [keywordXValues, setKeywordXValues] = useState<Record<string, number>>({});
  // Per-keyword trigger mode override (indexed by the forge FR label).
  // Missing entry = on-play (default). Only curated keywords accept
  // non-play modes; the UI gates the picker accordingly. Saved into
  // card.keyword_instances at save time so the engine can route the
  // effect to the on-death or tap pipeline instead.
  const [keywordModes, setKeywordModes] = useState<Record<string, KeywordMode>>({});
  // SINGULIER par libellé : condition ajoutée au déclencheur (cf.
  // lib/game/singulier.ts). Persistée dans keyword_instances[i].singulier.
  const [keywordSingulier, setKeywordSingulier] = useState<Record<string, boolean>>({});
  // RETARD X par libellé (lu quand le mode est "delay").
  const [keywordDelay, setKeywordDelay] = useState<Record<string, number>>({});
  // SÉLECTION AU HASARD par libellé forge : le X devient un plafond tiré à
  // chaque déclenchement. Persisté dans keyword_instances[i].randomX.
  const [keywordRandomX, setKeywordRandomX] = useState<Record<string, boolean>>({});
  // Plancher A du « ? », par libellé (cf. KeywordInstance.minX).
  const [keywordMinX, setKeywordMinX] = useState<Record<string, number>>({});
  /** Capacité à COÛT OPTIONNEL (par libellé forge) : son X peut rester vide. */
  const coutOpt = (label: string) => !!COUT_OPTIONNEL[FORGE_TO_GAME_KEYWORD[label] ?? ""];
  /** Bouton « ∞ » : bascule entre n'importe quel coût (X supprimé) et X = 1. */
  const basculerCoutLibre = (label: string) => setKeywordXValues(prev => {
    const next = { ...prev };
    if (next[label] == null) next[label] = 1;
    else delete next[label];
    return next;
  });
  /** Saisie d'un X : vide ⇒ supprimé (n'importe quel coût) si la capacité le
   *  permet, sinon ramené à 1 comme avant ; borné à [1, 10]. */
  const setX = (label: string, brut: string) => setKeywordXValues(prev => {
    const next = { ...prev };
    if (brut === "" && coutOpt(label)) delete next[label];
    else next[label] = Math.max(1, Math.min(10, parseInt(brut) || 1));
    return next;
  });
  // Action : liste des capacités CONFÉRÉES aux créatures, repliée par défaut.
  const [confereesOuvertes, setConfereesOuvertes] = useState(false);
  // Spell-only: per-conferred-keyword grant scope (indexed by forge FR label).
  // Missing entry = "target" (single allied creature); "all_allies" = every
  // allied creature on cast. Saved into card.keyword_instances.grantScope.
  const [keywordGrantScope, setKeywordGrantScope] = useState<Record<string, "all_allies">>({});
  // ACTION : déclencheur que la capacité conférée prendra chez l'unité qui la
  // reçoit (keyword_instances.grantMode), par libellé forge.
  const [keywordGrantMode, setKeywordGrantMode] = useState<Record<string, KeywordMode>>({});
  // Unité : portée « toutes » d'une capacité CIBLÉE (libellé forge → portée).
  // Absente = une cible. Persistée dans keyword_instances[i].targetScope.
  const [keywordTargetScope, setKeywordTargetScope] = useState<Record<string, TargetScope>>({});
  // Unité : Renforcement / Discipline donnés à ELLE-MÊME (libellé → "self").
  // Absent = à une autre unité désignée, comme le sort. Persisté dans
  // keyword_instances[i].recipient.
  const [keywordRecipient, setKeywordRecipient] = useState<Record<string, "self">>({});
  // Positionnement : place exigée (libellé → position). Absent = gauche.
  const [keywordPosition, setKeywordPosition] = useState<Record<string, Position>>({});
  // Recherche dans la grille des capacités (plus d'une centaine de puces).
  const [rechercheKw, setRechercheKw] = useState("");
  // Conférer (mot-clé créature paramétrique) : ability conférée choisie, et son
  // amplitude. « Conférer » n'a pas de X à lui : les x/y de son instance portent
  // celle de la capacité DONNÉE (Conférer → Résistance 2, → Gloire +2/+1).
  // Invocations multiples : coût en mana de chaque invocation, dans l'ordre.
  // Vit dans keyword_instances (colonne JSONB existante) — pas de migration.
  const [invocCosts, setInvocCosts] = useState<number[]>([]);
  // Restriction de pool : race OU faction. Les deux vides ⇒ alignement de la carte.
  const [invocRace, setInvocRace] = useState<string>("");
  const [invocFaction, setInvocFaction] = useState<string>("");
  // Compagnons : ids des cartes liées mélangées dans le deck au déclenchement
  // (doublons permis). Vit dans keyword_instances — pas de migration.
  const [compagnonsCardIds, setCompagnonsCardIds] = useState<number[]>([]);
  // Tuteur : ids des cartes liées ajoutées à la MAIN (doublons permis).
  const [tuteurCardIds, setTuteurCardIds] = useState<number[]>([]);
  // Transformation : la carte CIBLE (une seule).
  const [transformationCardIds, setTransformationCardIds] = useState<number[]>([]);
  const [conferAbilityId, setConferAbilityId] = useState<string>("");
  // Neutralisation : id moteur de la capacité rendue muette chez l'ennemi.
  const [neutraliseAbilityId, setNeutraliseAbilityId] = useState<string>("");
  const [conferX, setConferX] = useState(1);
  const [conferY, setConferY] = useState(1);
  // Invention : capacité ajoutée à la machine (optionnelle) — les +ATQ/+PV
  // passent par le panneau générique des couples X/Y.
  const [inventionPart, setInventionPart] = useState<MachinePartValue>({});
  // Déclenchement (mot-clé créature paramétrique) : sous-ensemble figé de
  // déclencheurs dont les effets composés des autres alliés sont rejoués.
  const [declenchementTriggers, setDeclenchementTriggers] = useState<CapabilityTrigger[]>([]);
  const [hoveredKw, setHoveredKw] = useState<{ id: string; rect: DOMRect } | null>(null);
  const [hoveredSpellKw, setHoveredSpellKw] = useState<{ id: string; rect: DOMRect } | null>(null);
  const [convocationTokenId, setConvocationTokenId] = useState<number | null>(null);
  const [convocationTokens, setConvocationTokens] = useState<ConvocationTokenDef[]>([]);
  const [lycanthropieTokenId, setLycanthropieTokenId] = useState<number | null>(null);
  const [entraideRace, setEntraideRace] = useState<string>("");
  // Affaiblissement -X/-Y (créature) : le -PV (Y) dédié (le -ATK = la valeur X générique).
  const [afY, setAfY] = useState<number>(1);
  // Renforcement +X/+Y (créature, self-buff) : le +PV (Y) dédié (le +ATK = la valeur X).
  const [rfY, setRfY] = useState<number>(1);
  // Gloire +X/+Y (créature) : le +PV (Y) dédié (le +ATK = la valeur X).
  const [glY, setGlY] = useState<number>(1);
  // Déchainement X/Y (créature) : le coût Y des sorts lancés (le nombre de
  // sorts = la valeur X générique).
  // Y de Déchainement ; null = vidé exprès ⇒ actions de n'importe quel coût.
  const [dcY, setDcY] = useState<number | null>(1);
  // Déchainement : « ? » sur Y (coût plafond 1 à Y) — cf. keyword-instances (dcRandomY).
  const [dcRandomY, setDcRandomY] = useState<boolean>(false);
  // Force des ancêtres +X/+Y (créature) : le +PV (Y) dédié (le +ATK = la valeur X).
  const [fdaY, setFdaY] = useState<number>(1);
  // Second membre des couples +X/+Y qui n'ont PAS d'état dédié ci-dessus, keyé
  // par libellé forge. Les six états nommés sont un héritage : toute paire
  // ajoutée au registre depuis passe par cette grille, et son champ apparaît
  // donc à l'écran sans une ligne de code de plus (cf. XY_LABELS_Y_DEDIE).
  const [keywordYValues, setKeywordYValues] = useState<Record<string, number>>({});
  // Appel Suprême : race ciblée fixée sur la carte (créature). Persistée dans
  // keyword_instances[i].race (créature) / spell_keywords[i].race (sort).
  const [cardSetId, setCardSetId] = useState<number | null>(null);
  // Carte proposée par les TIRAGES (Sélection, Invocation X, Concentration…) ?
  // Défaut OUI : une carte créée sans y penser reste découvrable. La mettre à NON
  // l'écarte des offres sans cesser d'être collectionnable, deck-able, piochable
  // ni jouable — même portée que les sets « spéciaux », à la carte.
  const [cardDiscoverable, setCardDiscoverable] = useState(true);
  // Carte HORS DECK : ni deck, ni collection, ni tirage (cf. cards.deckable).
  const [cardHorsDeck, setCardHorsDeck] = useState(false);
  const [cardYear, setCardYear] = useState<number | null>(null);
  const [cardMonth, setCardMonth] = useState<number | null>(null);
  const [sets, setSets] = useState<CardSet[]>([]);
  const [newSetName, setNewSetName] = useState("");
  const [newSetCode, setNewSetCode] = useState("");
  const [newSetIcon, setNewSetIcon] = useState("⚔️");
  const [newSetReleasedAt, setNewSetReleasedAt] = useState("");
  const [formats, setFormats] = useState<GameFormat[]>([]);

  // ─── NEW SPELL SYSTEM ──────────────────────────────────────────────────────
  const [spellKeywords, setSpellKeywords] = useState<SpellKeywordInstance[]>([]);
  // Effets composés (modèle hybride) — capacités générées par composition,
  // envoyées telles quelles au serveur (champ composed_capabilities).
  const [composedCaps, setComposedCaps] = useState<Capability[]>([]);
  const [spellEffectsData, setSpellEffectsData] = useState<SpellComposableEffects | null>(null);


  function buildSpellData(): { spell_keywords: SpellKeywordInstance[] | null; spell_effects: SpellComposableEffects | null } {
    if (porteStats) return { spell_keywords: null, spell_effects: null };
    return {
      spell_keywords: spellKeywords.length > 0 ? spellKeywords : null,
      spell_effects: spellEffectsData,
    };
  }

  // En mode manuel, la palette est ENTIÈRE.
  //
  // Le palier de rareté (`minTier`) et les interdits de faction sont des
  // garde-fous du GÉNÉRATEUR : ils existent pour qu'un tirage aléatoire reste
  // cohérent avec le profil d'une faction. Les appliquer à la main retirait des
  // capacités de l'écran sans dire lesquelles ni pourquoi — un auteur qui pose
  // délibérément une carte n'a pas besoin d'être protégé de son propre choix.
  //
  // L'information reste accessible : le palier s'affiche au survol de la puce,
  // et la liste des interdits de la faction reste sur le panneau de faction.
  //
  // Ni la race ni le clan n'ont jamais filtré cette liste.
  // Capacités proposées à l'auteur. Sur un OBJET, la liste se restreint à celles
  // qui ont un sens une fois TRANSFÉRÉES à un porteur déjà en jeu : les autres
  // ont l'invocation pour déclencheur naturel et resteraient muettes en partie
  // (cf. `isItemAuthorable`). Même précaution que l'onglet Tokens — on garde
  // visible ce qui est DÉJÀ posé, sinon une capacité héritée resterait en base,
  // invisible et impossible à retirer depuis le formulaire.
  const availableManualKeywords = Object.entries(KEYWORDS)
    .filter(([kwName]) => type !== "Objet"
      || isItemAuthorable(FORGE_TO_GAME_KEYWORD[kwName] ?? kwName)
      || manualKeywords.includes(kwName))
    .sort(([a], [b]) => a.localeCompare(b, 'fr'));

  // JAUGE : score de la carte en cours selon le BARÈME calibré (bareme.ts).
  // On note la carte telle qu'elle sera ENREGISTRÉE — mêmes keyword_instances
  // (constructeur partagé), mêmes capacités dérivées + composées que la route
  // de sauvegarde — pour que la jauge et l'éditeur disent la même chose.
  const scoreForge = (() => {
    // Même correspondance que FORGE_TO_GAME_TYPE (déclarée plus bas, à la sauvegarde).
    const cardType: CardType = type === "Unité" ? "creature" : type === "Objet" ? "item" : "spell";
    const isSpellCard = cardType === "spell";
    const keywordInstances = buildKeywordInstances({
      labels: manualKeywords,
      xValues: keywordXValues,
      yValues: keywordYValues,
      modes: keywordModes,
      grantScopes: keywordGrantScope,
      grantModes: keywordGrantMode,
      targetScopes: keywordTargetScope,
      recipients: porteStats ? keywordRecipient : {},
      positions: keywordPosition,
      isSpellCard,
      singulier: keywordSingulier,
      randomX: keywordRandomX,
      minX: keywordMinX,
      delays: keywordDelay,
      extras: {
        afY, rfY, dcY, dcRandomY, glY, fdaY,
        invocCosts, invocRace, invocFaction,
        conferAbilityId, conferX, conferY, declenchementTriggers, neutraliseAbilityId,
        compagnonsCardIds, tuteurCardIds, transformationCardIds, inventionPart,
      },
    });
    const gameKeywords = manualKeywords
      .map(k => FORGE_TO_GAME_KEYWORD[k])
      .filter((k): k is Keyword => !!k);
    const brouillon = {
      card_type: cardType,
      mana_cost: manualMana,
      attack: porteStats ? manualAttack : null,
      health: porteStats ? manualDefense : null,
      rarity,
      effect_text: "",
      keywords: gameKeywords,
      keyword_instances: keywordInstances.length > 0 ? keywordInstances : null,
      ...buildSpellData(),
      convocation_token_id: convocationTokenId,
      convocation_tokens: convocationTokens.length > 0 ? convocationTokens : null,
      lycanthropie_token_id: lycanthropieTokenId,
      entraide_race: gameKeywords.includes("entraide") ? (entraideRace || null) : null,
      life_cost: manualLifeCost, discard_cost: manualDiscardCost, sacrifice_cost: manualSacrificeCost,
      exile_cost: manualExileCost, topdeck_cost: manualTopdeckCost, retreat_cost: manualRetreatCost, eveil_cost: manualEveilCost,
      equip_cost: cardType === "item" ? manualEquipCost : null,
    } as unknown as Card;
    let caps: Capability[] = [];
    try { caps = [...deriveCapabilities(brouillon), ...composedCaps]; } catch { caps = composedCaps; }
    return scoreCarte(getBareme(), { ...brouillon, capabilities: caps });
  })();
  const manualBudgetTotal = Math.round(scoreForge.budget);
  const manualBudgetUsed = Math.round(scoreForge.utilise);
  // Crédit rendu par les coûts additionnels (après plafond), isolé pour
  // l'afficher : sans lui la jauge reculerait sans qu'on sache pourquoi.
  const manualCostCredit = Math.round(scoreForge.rabaisAdditionnel);
  const budgetRatio = scoreForge.ratio;
  const budgetColor = budgetRatio <= 0.85 ? "#27ae60" : budgetRatio <= 1.0 ? "#f39c12" : "#e74c3c";

  // Clans ouverts par l'une OU l'autre race de la carte (unité bi-race).
  const clansForRaces = [...new Set([
    ...getClanNamesForRace(faction, race),
    ...(race && race2 ? getClanNamesForRace(faction, race2) : []),
  ])];

  // Live preview from manual fields — always computed so editing works in both modes
  const manualCard: ForgeCard = {
    id: card?.id || "manual_preview",
    name: manualName || "Sans nom",
    faction, race, race2, clan, cardAlignment, type, rarity,
    mana: manualMana,
    attack: porteStats ? manualAttack : null,
    defense: porteStats ? manualDefense : null,
    power: !porteStats ? manualPower : null,
    keywords: manualKeywords,
    keywordXValues,
    keywordRandomX,
    keywordMinX,
    // Les mots-clés « paire de stats » gardent leur +Y hors de keywordXValues :
    // on le transmet à l'aperçu pour qu'il peigne « +2/+1 » et non le seul X.
    // La grille générique d'abord, les six états dédiés ensuite (ils font foi
    // pour leurs libellés).
    keywordYValues: {
      ...keywordYValues,
      "Gloire +X/+Y": glY,
      "Renforcement +X/+Y": rfY,
      "Affaiblissement -X/-Y": afY,
      // Y vidé (null) : pas de Y — l'aperçu affiche alors le seul nombre.
      ...(dcY != null ? { "Déchainement X/Y": dcY } : {}),
      "Force des ancêtres +X/+Y": fdaY,
    },
    keywordGrantScope: !porteStats ? keywordGrantScope : undefined,
    keywordTargetScope: porteStats ? keywordTargetScope : undefined,
    keywordRecipient: porteStats ? keywordRecipient : undefined,
    keywordPosition: porteStats ? keywordPosition : undefined,
    keywordNeutralise: neutraliseAbilityId || undefined,
    ability: manualAbility,
    flavorText: manualFlavorText,
    illustrationPrompt: manualIllustrationPrompt,
    styleGuideId: manualStyleGuideId,
    capabilities: composedCaps,
    budgetTotal: manualBudgetTotal,
    budgetUsed: manualBudgetUsed,
    generatedAt: card?.generatedAt || new Date().toISOString(),
    convocationTokenId: convocationTokenId,
    convocationTokenName: tokenTemplates.find(t => t.id === convocationTokenId)?.name || undefined,
    convocationTokens: convocationTokens.length > 0 ? convocationTokens : undefined,
    lycanthropieTokenId: lycanthropieTokenId,
    entraideRace: entraideRace || undefined,
    setName: cardSetId ? sets.find(s => s.id === cardSetId)?.name : undefined,
    setIcon: cardSetId ? sets.find(s => s.id === cardSetId)?.icon : undefined,
    cardYear: cardYear || undefined,
    cardMonth: cardMonth || undefined,
    spellKeywords: !porteStats && spellKeywords.length > 0 ? spellKeywords : undefined,
    lifeCost: manualLifeCost || undefined,
    discardCost: manualDiscardCost || undefined,
    sacrificeCost: manualSacrificeCost || undefined,
    exileCost: manualExileCost || undefined,
    topdeckCost: manualTopdeckCost || undefined,
    retreatCost: manualRetreatCost || undefined,
    eveilCost: manualEveilCost || undefined,
    equipCost: manualEquipCost || undefined,
  };

  // All races from all factions
  // Dédoublonné : une même race est déclarée par PLUSIEURS factions (Humains
  // l'est par trois), et la liste brute la répétait autant de fois — options
  // en double à l'écran, et clés React dupliquées.
  const allRaces = getAllRaces().sort();

  // Capacités à couple +X/+Y dont le Y est réellement persisté quand un SORT les
  // confère (cf. les branches `gloire` / `force_des_ancetres` de saveToGame, les
  // seules sans garde `!isSpellCard`). Sert à n'afficher le champ +PV que là où
  // il est enregistré.
  const SPELL_CONFER_Y_STATE: Record<string, [number, (n: number) => void]> = {
    "Gloire +X/+Y": [glY, setGlY],
    "Force des ancêtres +X/+Y": [fdaY, setFdaY],
    // Couples sans état dédié : leur Y est désormais persisté lui aussi (branche
    // générique de buildKeywordInstances), le champ a donc sa place ici.
    ...Object.fromEntries(
      Object.keys(KEYWORDS)
        .filter(isCoupleXYGenerique)
        .map((label): [string, [number, (n: number) => void]] => [
          label,
          [keywordYValues[label] ?? 1, (n: number) => setKeywordYValues(prev => ({ ...prev, [label]: n }))],
        ]),
    ),
  };

  const loadTokenTemplates = useCallback(async () => {
    try {
      const res = await fetch('/api/token-templates');
      if (res.ok) setTokenTemplates(await res.json());
    } catch { /* ignore */ }
  }, []);

  // Type du set en cours de création. « spécial » = ses cartes n'entrent pas
  // dans les tirages aléatoires/semi-aléatoires de la collection.
  const [newSetType, setNewSetType] = useState<"base" | "special">("base");
  // Icône IMPORTÉE du set en cours de création (base64 + type MIME), à côté de
  // l'emoji. Les deux coexistent : les <option> HTML ne savent afficher que du
  // texte, l'emoji y reste donc le repli.
  const [newSetIconFile, setNewSetIconFile] = useState<{ base64: string; mime: string; preview: string } | null>(null);

  /** Lit un fichier image en base64 pour l'envoyer au endpoint (même patron que
   *  les icônes de mots-clés). */
  const readIconFile = useCallback((file: File): Promise<{ base64: string; mime: string; preview: string }> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = String(reader.result);
        resolve({ base64: dataUrl.split(",")[1] ?? "", mime: file.type || "image/png", preview: dataUrl });
      };
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    }), []);

  const loadSets = useCallback(async () => {
    try {
      const res = await fetch('/api/sets');
      if (res.ok) setSets(await res.json());
    } catch { /* ignore */ }
  }, []);

  useEffect(() => { loadSets(); }, [loadSets]);

  // Without this, the Convocation X / Convocations multiples / Lycanthropie X
  // token cascade pickers in the manual forge would have nothing to offer
  // until the admin first opens the Tokens tab and saved something — the
  // picker would just show "Aucun" with all dropdowns disabled.
  useEffect(() => { loadTokenTemplates(); }, [loadTokenTemplates]);

  /** Bascule la diffusion d'un format. Inactif = absent de l'écran « Jouer »,
   *  sans rien supprimer : les decks et les parties qui le référencent restent
   *  valides. C'est ainsi qu'on masque les Étendus. */
  const toggleFormatActif = useCallback(async (fmt: GameFormat) => {
    const res = await fetch('/api/formats', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: fmt.id, is_active: !fmt.is_active }),
    });
    if (!res.ok) return;
    const maj = await res.json() as GameFormat;
    setFormats(prev => prev.map(f => (f.id === maj.id ? maj : f)));
  }, []);

  const loadFormats = useCallback(async () => {
    try {
      const [fmtRes, setsRes] = await Promise.all([
        fetch('/api/formats'),
        fetch('/api/sets'),
      ]);
      if (fmtRes.ok) {
        const fmtData = await fmtRes.json();
        setFormats(Array.isArray(fmtData) ? fmtData : []);
      }
      if (setsRes.ok) setSets(await setsRes.json());
    } catch { /* ignore */ }
  }, []);

  // Clans that can apply to a given token race. On utilise la faction choisie
  // pour le token si elle est renseignée (choix libre race↔faction) ; sinon on
  // retombe sur la faction déduite de la race (rétro-compat).
  const getAvailableTokenClans = useCallback((race: string): string[] => {
    if (!race) return [];
    // Faction explicitement choisie : on s'y tient (ciblage précis).
    if (tokenFaction) return getClanNamesForRace(tokenFaction, race);
    // Sinon, la race seule ne désigne PAS une faction unique : « Humains » est
    // déclarée par trois d'entre elles. Se rabattre sur getFactionForRace (la
    // première) rendait 8 des 12 clans humains inatteignables. On agrège donc
    // les clans de toutes les factions qui déclarent cette race.
    const out = new Set<string>();
    for (const [factionId, def] of Object.entries(FACTIONS)) {
      if (!def.races?.includes(race)) continue;
      for (const c of getClanNamesForRace(factionId, race)) out.add(c);
    }
    return [...out];
  }, [tokenFaction]);

  const generateTokenPrompt = useCallback(() => {
    if (!tokenRace) return;
    const tokenVisualDescriptions: Record<string, string> = {
      "Elfes": "an elven warrior with pointed ears, elegant features, flowing hair, light armor with nature motifs",
      "Aigles Géants": "a massive giant eagle with piercing eyes, powerful wingspan, golden-brown plumage, sharp talons",
      "Fées": "a luminous fairy with translucent butterfly wings, glowing aura, ethereal and delicate",
      "Farfadets": "a small mischievous leprechaun, red-cheeked face under a wide green felt hat, buckled shoes, clay pipe, gold coins spilling from a pouch, sly grin",
      "Korrigans": "a stunted korrigan sprite, gnarled bark-like skin, oversized ears, tangled mossy hair strung with dolmen charms, squat and stubborn under moonlight",
      "Faunes": "a woodland faun, human torso above shaggy goat legs and cloven hooves, curling ram horns, reed panpipes at the lips, ivy in the hair",
      "Dryades": "a woodland dryad, feminine figure with skin of smooth living bark streaked with sap, hair of leaves and blossom, roots trailing from the feet, half-emerged from an ancient oak",
      "Nains": "a stout dwarven warrior with thick beard, heavy plate armor, runes engraved on equipment",
      "Golems": "a stone or metal construct with glowing runes carved into its body, hulking and mechanical",
      "Machines": "a clockwork automaton of brass and iron, exposed gears and pistons, steam vents, riveted plating, glowing forge-lit core",
      "Kobolds": "a small scaly reptilian humanoid with a snout and short horns, lantern-lit eyes, scavenged mismatched armour, crude pickaxe, wiry and quick",
      "Hobbits": "a halfling with bare hairy feet, round cheerful face, simple rustic clothing",
      "Hommes-Arbres": "a towering treant made of living wood, bark skin, branch limbs, leaves as hair, mossy and ancient",
      "Humains": "a human warrior in medieval armor, realistic proportions, heraldic symbols on shield",
      "Griffons": "a majestic griffin with eagle head and front talons, lion hindquarters, broad feathered wings, heraldic harness",
      "Faucons": "a swift hunting falcon with sleek streamlined plumage, sharp hooked beak, piercing eyes, wings spread mid-flight",
      "Pégases": "a majestic winged horse, pure white coat, vast feathered swan-like wings spread wide, flowing mane and tail, mid-gallop across the clouds",
      "Yétis": "a towering yeti of the frozen peaks, shaggy white fur crusted with frost, ape-like powerful build, long arms with great clawed hands, pale blue-grey face, breath steaming in the cold",
      "Sphinx": "a Greek sphinx, body of a lioness with great eagle wings folded at her sides and the head and bust of a stern woman, seated upright on a rocky outcrop, inscrutable knowing gaze",
      "Hommes-Loups": "a werewolf humanoid with wolf head, fur-covered muscular body, feral eyes, claws and fangs",
      "Hommes-Ours": "a werebear humanoid, massive bear-headed figure, thick fur, enormous claws, towering",
      "Hommes-Félins": "a feline humanoid with panther features, lithe and agile body, slit pupils, sleek fur",
      "Hommes-Singes": "a simian humanoid with ape features, long powerful arms, expressive face, dense fur, agile and cunning",
      "Éléphants": "a massive war elephant, thick grey hide, long tusks reinforced with metal caps, armored howdah and battle harness",
      "Hommes-Poissons": "an aquatic humanoid with fish features, iridescent scales, webbed hands, gill slits, fins along the arms",
      "Hommes-Oiseaux": "an avian humanoid with bird features, feathered body, sharp beak, taloned feet, folded wings",
      "Centaures": "a centaur, a single creature with a human head, human chest and human arms on top, and four horse legs below with hooves, no separate horse head, wielding spear or bow, wild hair, tribal war paint",
      "Mimis": "a small adorable beast-folk critter, fluffy oversized fur, big innocent eyes, tiny twitching nose, stubby paws, cute and harmless-looking yet bravely armed",
      "La Colère des Flammes": "a fire elemental, body made of living flames, molten core, embers floating around",
      "Le Socle du Monde": "an earth elemental, body of rock and stone, crystal growths, moss patches, heavy and immovable",
      "La Vague Sans Fin": "a water elemental, body of flowing translucent water, whirlpool core, droplets suspended in air",
      "Le Souffle des Cimes": "a storm elemental, body of swirling wind and lightning, crackling electricity, semi-transparent",
      "Géants": "a towering giant humanoid, crude armor, massive club, standing several stories tall",
      "Ogres": "a large brutish ogre, ugly face, thick skin, crude leather armor, wielding a club",
      "Dragons": "a magnificent dragon with scales, massive wings, long tail, breathing fire, serpentine neck",
      "Chiens": "a large war hound, battle-scarred, armored barding, fierce and loyal, muscular",
      "Phoenix": "a majestic phoenix bird engulfed in sacred flames, radiant feathers of gold and crimson",
      "Anges": "a celestial angelic being with luminous feathered wings, divine armor, halo of light",
      "Ours": "a massive bear, thick fur, powerful claws, intimidating presence, standing on hind legs",
      "Loups": "a fierce wolf, larger than normal, piercing eyes, thick fur, fangs bared, wild and untamed",
      "Orcs": "a green-skinned muscular orc, tusks, brutal heavy armor, scarred face, savage and menacing",
      "Gobelins": "a green goblin, pointy ears, sharp teeth, ragged clothing, sneaky and mischievous",
      "Trolls": "a huge troll with regenerating flesh, long arms, hunched posture, warty skin",
      "Wargs": "a giant wolf-like warg beast, dark matted fur, red eyes, razor fangs",
      "Squelettes": "an animated skeleton warrior, hollow eye sockets with ghostly glow, rusted ancient armor",
      "Zombies": "a shambling undead corpse, rotting flesh, torn clothing, decayed and horrifying",
      "Spectres": "a ghostly translucent specter, floating ethereal form, glowing eyes, trailing wisps of ectoplasm",
      "Vampires": "an elegant vampire lord, pale skin, red eyes, aristocratic dark clothing, fangs",
      "Lich": "a skeletal undead sorcerer in ornate robes, glowing phylactery, crown of dark magic",
      "Banshees": "a wailing ghostly female spirit, flowing spectral hair, mouth open in eternal scream",
      "Elfes Corrompus": "a dark elf with ashen skin, white hair, cruel features, spiked dark armor, malevolent aura",
      "Araignées Géantes": "an enormous spider with dark chitin, multiple glowing eyes, venomous dripping fangs",
      "Démons": "a demonic creature with horns, bat-like wings, cloven hooves, infernal flames",
      "Rejetons du Néant": "a spawn of the void, a shifting mass of living darkness and starless black vapor, body half-dissolved into drifting tatters, hollow pale eyes and a lipless maw opening onto nothing",
      "Bêtes Abyssales": "an abyssal beast risen from the pit, hulking quadruped predator with obsidian hide cracked by veins of ember light, a crown of crooked horns, too many teeth in an oversized jaw, heavy clawed forelimbs",
      "Gnomes": "a small tinker gnome with goggles, a bushy beard, leather apron, mechanical gadgets and clockwork contraptions",
      "Guerriers du Chaos": "a towering chaos warrior in blackened spiked plate armor, corrupted heavy weapon, malevolent glowing runes, imposing and grim",
      "Nagas": "a serpent temple guardian, human torso rising from a long coiling snake body, fanned cobra hood, jewelled iridescent scales, Khmer gold ornaments",
      "Tengu": "a crow-spirit swordmaster of the Japanese mountains, large black feathered wings, crimson long-nosed face or corvid beak, yamabushi ascetic robes and small black tokin cap, feather fan and katana",
      "Oni": "a hulking Japanese ogre-demon, red or deep blue skin, two short horns, wild black mane, tusked jaw, tiger-skin loincloth, iron bracelets, huge studded iron kanabo club",
      "Qilins": "a Chinese qilin, auspicious celestial chimera with a dragon-like head and a single branching antler, deer body covered in shimmering jade-green and gold scales, ox tail, cloven hooves wreathed in soft flame and mist, serene and benevolent",
      "Ghoules": "a hunched flesh-eating ghoul, grey mottled skin over a gaunt frame, long clawed fingers, distended jaw, sunken eyes, crouched low",
      "Homuncules de Sang": "a small alchemical homunculus grown from blood, translucent crimson flesh over a fragile skeletal frame, glass tubes and stitched seams, malformed and dripping",
      "Gargouilles": "a winged stone gargoyle, cracked grey granite hide, curled horns, folded leathery stone wings, clawed talons, blank glowing eyes",
      "Dhampirs": "a half-vampire hunter, pale human features with faint fangs, dark leather duster and buckled straps, silvered blades, cold restrained stare",
      "Chiroptères": "a gaunt humanoid bat, huge outstretched membrane wings, oversized ears and flattened snout, dark fur, clinging upside down",
      "Momies": "a bandaged undead mummy, blackened linen wrappings and grave dust, gilded funerary mask and jewelled pectoral, withered limbs, hollow sockets lit from within",
      "Chimères nécrotiques": "a necrotic chimera stitched from several corpses, mismatched animal heads on one bloated carcass, iron sutures and exposed ribs, ichor dripping from the seams",
      "Vermines mortuaires": "a seething swarm of charnel vermin, grave rats and carrion beetles pouring from a burst coffin, matted fur and glossy chitin, countless pinprick eyes",
      "Poltergeists": "a poltergeist manifestation, a half-seen twisted face in a whirl of hurled furniture and shattered crockery, translucent grasping limbs, cold blue glow, no solid body",
      "Dullahans": "a headless horseman dullahan in black plate armour on a rotting skeletal steed, severed grinning head carried under one arm, whip of human spine, green corpse-light",
      "Sluaghs": "a sluagh host of the restless dead, a dense flock of gaunt winged spirits, ragged membranous wings and clawed hands, hollow wailing faces, a dark tide of souls",
      "Ondins": "an undine reef warrior, blue-green scaled humanoid with finned forearms and a crested head, coral-plated armour, long barbed trident, water streaming from the shoulders",
      "Sirènes": "a siren enchantress, humanoid torso above a long iridescent fish tail, wet flowing hair strung with pearls, webbed hands raised mid-song, hypnotic pale eyes",
      "Léviathans": "a colossal leviathan of the abyss, immense serpentine sea beast breaching, barnacle-crusted armoured hide, cavernous toothed maw, ridged dorsal fins",
      "Cristallins": "a crystalline elemental, humanoid figure grown from faceted quartz and geode shards, light refracting through a translucent body, glowing core within the chest",
      "Troglodytes": "a subterranean troglodyte, pale hairless cave dweller with oversized lidless eyes and elongated fingers, stooped from low tunnels, stone-tipped spear",
      "Bêtes Chtoniennes": "a chthonic beast erupting from bedrock, vast burrowing horror of segmented stone-plated chitin, circular maw ringed with grinding teeth, blind and eyeless",
      "Salamandres": "a fire salamander elemental, sinuous lizard with black scaled hide cracked open by veins of molten orange, flames along the spine and tail, smoke curling from the nostrils",
      "Sylphes": "a sylph air spirit, slender translucent figure barely condensed out of moving air, hair and veils drawn into visible wind currents, edges dissolving into breeze",
      "Néphélides": "a nephelid cloud nymph, figure formed of dense storm cloud, lightning flickering inside the vapour, rain falling from her trailing lower body, eyes like breaks of clear sky",
    };
    const visual = tokenVisualDescriptions[tokenRace] || `a ${tokenRace} creature`;
    const nameHint = tokenName ? ` named "${tokenName}"` : '';
    const clanHint = !tokenClan ? ''
      : tokenCharte
        ? ` Belongs to the "${tokenClan}" clan: follow its art direction for palette, lighting, environment, gear and motifs (the creature itself stays a ${tokenRace}).\n${tokenCharte}\n`
        : ` Belongs to the "${tokenClan}" clan: weave subtle visual motifs of that clan (palette, ornamentation, body paint, regalia or environmental hints) into the appearance and the surrounding atmosphere.`;
    const kwHint = tokenKeywords.length > 0 ? ` Abilities: ${tokenKeywords.join(", ")}.` : '';
    // Same aesthetic vocabulary as the main card illustrator (see
    // /api/cards/generate-text route): cinematic dark fantasy, painterly,
    // detailed character art, atmospheric environment hint, dramatic light.
    const prompt =
      `${visual}${nameHint}.${clanHint}${kwHint} ` +
      "Cinematic dark fantasy character art, painterly digital painting in the style of high-end TCG illustrations (Magic: The Gathering, Hearthstone art, Legends of Runeterra). " +
      "Dynamic three-quarter pose, evocative atmospheric environment that hints at the creature's lore (forest, ruins, battlefield, swamp, mountain, etc., chosen to fit the race), volumetric lighting, rich color palette with deep shadows and luminous highlights, fine detail in armor, fur, fabric, weapons and skin, sharp focus on the subject, painterly texture brushwork. " +
      "Portrait composition centered on the creature, tasteful soft bokeh on the backdrop so the figure pops. " +
      "Absolutely NO text, NO letters, NO words, NO numbers, NO symbols, NO watermark, NO border, NO frame, NO card layout, NO UI elements anywhere in the image.";
    setTokenPrompt(prompt);
  }, [tokenRace, tokenClan, tokenName, tokenKeywords, tokenCharte]);

  const generateTokenImage = useCallback(async () => {
    if (!tokenPrompt) return;
    setTokenGenerating(true);
    setTokenMessage(null);
    try {
      const res = await fetch('/api/cards/generate-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: tokenPrompt,
          // Match the main card illustrator: portrait 3:4 high-res via
          // Imagen 4 Ultra 2K (route falls back to Gemini if needed).
          aspectRatio: '3:4',
          highRes: true,
        }),
      });
      const data = await readApiResponse(res, tf('generation_error'));
      setTokenImageBase64(data.imageBase64 as string);
      setTokenImageMime(data.mimeType as string);
      // Convert to blob URL for preview (base64 nettoyé : robuste sur Safari).
      setTokenImagePreview(base64ToBlobUrl(data.imageBase64 as string, data.mimeType as string));
      setTokenMessage({ ok: true, msg: tf('image_generated', { model: data.model as string }) });
    } catch (err) {
      setTokenMessage({ ok: false, msg: err instanceof Error ? err.message : tf('error') });
    } finally {
      setTokenGenerating(false);
    }
  }, [tokenPrompt]);

  const saveTokenTemplate = useCallback(async () => {
    if (!tokenRace || !tokenName) return;
    // Refus AVANT l'appel : une capacité curée sans déclencheur resterait « à
    // l'invocation », le seul mode qui ne parte pas sur un jeton. La laisser
    // passer produirait un template d'apparence correcte et mort en jeu — le
    // no-op silencieux qu'on cherche justement à éliminer.
    const sansDeclencheur = tokenKeywords.filter(
      k => tokenRequiresMode(FORGE_TO_GAME_KEYWORD[k] ?? k) && !tokenModes[k],
    );
    if (sansDeclencheur.length > 0) {
      setTokenMessage({
        ok: false,
        msg: `Déclencheur manquant : ${sansDeclencheur.join(", ")}. Sur un jeton, ces capacités ne partent qu'en mort / activation / retour / fin de tour / attaque.`,
      });
      return;
    }
    setTokenSaving(true);
    setTokenMessage(null);
    try {
      const gameKws = tokenKeywords.map(k => FORGE_TO_GAME_KEYWORD[k] || k).filter(Boolean);
      // Sidecar des X/Y, construit par le MÊME constructeur que les cartes.
      // Les capacités à donnée annexe sont hors du picker (TOKEN_UNSUPPORTED_IDS),
      // donc aucun `extras` à fournir ici hors les seconds membres X/Y.
      const tokenKeywordInstances = buildKeywordInstances({
        labels: tokenKeywords,
        xValues: tokenXValues,
        // La grille de l'éditeur de tokens est déjà générique : on la passe telle
        // quelle, et les six libellés à champ dédié sont recopiés dans `extras`
        // juste en dessous (le constructeur les y lit encore).
        yValues: tokenYValues,
        positions: tokenPositions,
        modes: tokenModes,
        extras: {
          afY: tokenYValues["Affaiblissement -X/-Y"],
          rfY: tokenYValues["Renforcement +X/+Y"],
          dcY: tokenYValues["Déchainement X/Y"],
          glY: tokenYValues["Gloire +X/+Y"],
          fdaY: tokenYValues["Force des ancêtres +X/+Y"],
        },
      });
      // Compression AVANT envoi (parité avec la sauvegarde des cartes) : une
      // image générée en 2K posterait plusieurs Mo de base64 dans le JSON et
      // pourrait dépasser la limite de payload de la fonction serveur.
      let imgB64 = tokenImageBase64, imgMime = tokenImageMime;
      if (imgB64 && imgMime) {
        try {
          const compressed = await compressBase64Image(imgB64, imgMime);
          imgB64 = compressed.base64; imgMime = compressed.mime;
        } catch { /* image illisible → tentative d'envoi telle quelle */ }
      }
      const res = await fetch('/api/token-templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          race: tokenRace,
          faction: tokenFaction || null,
          clan: tokenClan || null,
          name: tokenName,
          attack: tokenAttack,
          health: tokenHealth,
          keywords: gameKws,
          keyword_instances: tokenKeywordInstances.length > 0 ? tokenKeywordInstances : null,
          capabilities: tokenComposed,
          imageBase64: imgB64,
          imageMimeType: imgMime,
          updateId: tokenEditId || undefined,
        }),
      });
      await readApiResponse(res, tf('server_error'));
      setTokenRace(""); setTokenFaction(""); setTokenClan(""); setTokenName(""); setTokenKeywords([]);
      setTokenXValues({}); setTokenYValues({}); setTokenPositions({}); setTokenModes({}); setTokenComposed([]);
      setTokenAttack(1); setTokenHealth(1);
      setTokenImageBase64(null); setTokenImageMime(null);
      setTokenImagePreview(null); setTokenEditId(null); setTokenPrompt("");
      setTokenMessage({ ok: true, msg: tokenEditId ? tf('template_updated') : tf('template_created') });
      loadTokenTemplates();
    } catch (err) {
      setTokenMessage({ ok: false, msg: err instanceof Error ? err.message : tf('error') });
    } finally {
      setTokenSaving(false);
    }
  }, [tokenRace, tokenFaction, tokenClan, tokenName, tokenAttack, tokenHealth, tokenKeywords, tokenXValues, tokenYValues, tokenPositions, tokenModes, tokenComposed, tokenImageBase64, tokenImageMime, tokenEditId, loadTokenTemplates]);

  const deleteTokenTemplate = useCallback(async (id: number) => {
    try {
      await fetch('/api/token-templates', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      loadTokenTemplates();
    } catch { /* ignore */ }
  }, [loadTokenTemplates]);

  const resetManualForm = useCallback(() => {
    setManualName(""); setManualMana(3); setManualAttack(3); setManualDefense(3);
    setManualPower(2); setManualAbility(""); setManualFlavorText("");
    setManualIllustrationPrompt(""); setManualStyleGuideId(null); setManualExtraContext(""); setManualKeywords([]); setKeywordXValues({}); setKeywordModes({}); setKeywordSingulier({}); setKeywordDelay({}); setKeywordRandomX({}); setKeywordMinX({}); setCard(null);
    setEditedPrompt(null); setSaveResult(null);
    setSpellKeywords([]); setSpellEffectsData(null); setConvocationTokenId(null); setConvocationTokens([]); setLycanthropieTokenId(null); setEntraideRace(""); setAfY(1); setRfY(1); setGlY(1); setDcY(1); setDcRandomY(false); setFdaY(1); setConferAbilityId(""); setNeutraliseAbilityId(""); setConferX(1); setConferY(1); setInventionPart({}); setDeclenchementTriggers([]); setComposedCaps([]);
    setManualLifeCostBrut(0); setManualDiscardCostBrut(0); setManualSacrificeCostBrut(0); setManualExileCostBrut(0); setManualTopdeckCostBrut(0); setManualRetreatCostBrut(0); setManualEveilCost(0); setManualEquipCost(0);
    setCardImages(prev => Object.fromEntries(Object.entries(prev).filter(([k]) => k !== "manual_preview")));
  }, []);

  const createManualCard = useCallback(() => {
    const newId = buildId();
    const newCard: ForgeCard = {
      id: newId,
      name: manualName || "Sans nom",
      faction, race, race2, clan, cardAlignment, type, rarity,
      mana: manualMana,
      attack: porteStats ? manualAttack : null,
      defense: porteStats ? manualDefense : null,
      power: !porteStats ? manualPower : null,
      keywords: manualKeywords,
      ability: manualAbility,
      flavorText: manualFlavorText,
      illustrationPrompt: manualIllustrationPrompt,
      styleGuideId: manualStyleGuideId,
      budgetTotal: manualBudgetTotal,
      budgetUsed: manualBudgetUsed,
      generatedAt: new Date().toISOString(),
    };
    setCard(newCard);
    // Carry the live illustration (if any) onto the new card id. Without
    // this the manualCard preview re-renders against the freshly-minted id,
    // queries cardImages[newId] which is empty, and the illustration
    // disappears from the forge after a save (the card is still saved
    // correctly server-side, but the local preview looks broken).
    setCardImages(prev => {
      const previewUrl = prev["manual_preview"];
      if (!previewUrl) return prev;
      return { ...prev, [newId]: previewUrl };
    });
    setHistory(h => [newCard, ...h].slice(0, 30));
  }, [faction, type, rarity, manualName, manualMana, manualAttack, manualDefense, manualPower, manualKeywords, keywordXValues, manualAbility, manualFlavorText, manualIllustrationPrompt, manualBudgetTotal, manualBudgetUsed]);

  const forgeCard = useCallback(async (f = faction, t = type, r = rarity) => {
    setLoading(true);
    // Use manually-set mana if changed from default, and pass race for keyword selection
    const fixedMana = manualMana !== 3 ? manualMana : null;
    const stats = generateCardStats(f, t, r, fixedMana, race || undefined, clan || undefined);
    // If manual keywords are set, override generated ones
    if (manualKeywords.length > 0) {
      stats.keywords = manualKeywords;
    }
    let text: CardText = { name: "", ability: "—", flavorText: "", illustrationPrompt: "" };
    try {
      text = await generateCardText(f, t, r, stats, race || undefined, clan || undefined, manualStyleGuideId);
    } catch (err) {
      console.error("[card-forge] generateCardText failed:", err);
    }
    // Keep manually-entered name/ability if set, use API result, or fallback
    if (manualName) text.name = manualName;
    else if (!text.name || text.name === "Carte sans nom") text.name = `${f} ${t}`;
    if (manualAbility) text.ability = manualAbility;
    const newCard: ForgeCard = {
      id: buildId(), name: text.name || "Sans nom",
      faction: f, clan, cardAlignment, type: t, rarity: r, ...stats,
      // La race dérivée du mana (clans à sous-races) prime ; sinon la race choisie.
      race: stats.race ?? race,
      race2,
      ability: text.ability || "—",
      flavorText: text.flavorText || "",
      illustrationPrompt: text.illustrationPrompt || "",
      styleGuideId: text.styleGuideId ?? null,
      generatedAt: new Date().toISOString(),
    };
    setCard(newCard);
    setHistory(h => [newCard, ...h].slice(0, 30));
    setEditedPrompt(null);
    // Pre-fill manual fields for editing
    setManualName(newCard.name);
    setManualMana(newCard.mana);
    setManualAttack(newCard.attack ?? 3);
    setManualDefense(newCard.defense ?? 3);
    setManualPower(newCard.power ?? 2);
    setManualKeywords(newCard.keywords);
    // Use X values from generator (budget-aware), fallback to mana/3
    const autoXValues: Record<string, number> = { ...(stats.keywordXValues || {}) };
    for (const kw of newCard.keywords) {
      if (KEYWORDS[kw]?.scalable && !(kw in autoXValues)) {
        autoXValues[kw] = Math.max(1, Math.floor(newCard.mana / 3));
      }
    }
    setKeywordXValues(autoXValues);
    setManualAbility(newCard.ability);
    setManualFlavorText(newCard.flavorText);
    setManualIllustrationPrompt(newCard.illustrationPrompt);
    setManualStyleGuideId(newCard.styleGuideId ?? null);
    setLoading(false);
    return newCard;
  }, [faction, type, rarity, race, clan, manualMana, manualName, manualAbility, manualKeywords, manualStyleGuideId]);

  const exportJSON = (cards: ForgeCard[]) => {
    const blob = new Blob([JSON.stringify(cards, null, 2)], { type: "application/json" });
    const a = Object.assign(document.createElement("a"), {
      href: URL.createObjectURL(blob),
      download: `am-cards-${Date.now()}.json`,
    });
    a.click();
  };

  // ─── SAVE TO GAME DB ─────────────────────────────────────────────────────

  const FORGE_TO_GAME_TYPE: Record<string, CardType> = {
    // « Artefact » reste un SORT : c'était une étiquette de saveur bien avant
    // que les objets n'existent, et des brouillons enregistrés s'y fient.
    // Seul « Objet » fabrique un `item`.
    "Unité": "creature", "Action": "spell", "Objet": "item", "Artefact": "spell", "Magie": "spell",
    // « Sort » : ancien nom du type Action (renommé le 2026-09-26) — filet pour
    // une sortie du générateur IA qui emploierait encore l'ancien mot.
    "Sort": "spell",
  };

  const [saving, setSaving] = useState(false);
  const [sfxPlayFile, setSfxPlayFile] = useState<{ base64: string; mimeType: string } | null>(null);
  const [sfxDeathFile, setSfxDeathFile] = useState<{ base64: string; mimeType: string } | null>(null);
  // Bruitage du paiement du coût d'EXIL (cartes déchirées au deck).
  const [sfxExileFile, setSfxExileFile] = useState<{ base64: string; mimeType: string } | null>(null);
  const [saveResult, setSaveResult] = useState<{ ok: boolean; msg: string } | null>(null);


  /** Vide le formulaire après un enregistrement réussi.
   *
   *  Sans cela, TOUT l'état de la carte précédente survit : nom, coût, stats,
   *  mots-clés et leurs modes/X, effets composés, jetons. Il suffisait alors de
   *  régénérer une illustration et de re-sauvegarder pour insérer un clone
   *  intégral de la carte précédente sous un nouvel id (la forge n'envoie
   *  jamais d'`updateId` : elle insère toujours). C'est ainsi que sont nés les
   *  deux « Archidémon » identiques (ids 395 et 400, à 61 min d'intervalle).
   *
   *  On conserve délibérément le CONTEXTE de lot — faction, race, clan,
   *  alignement, type, rareté, set/année/mois : on forge par séries thématiques,
   *  et le redemander à chaque carte serait une régression d'ergonomie. Seul ce
   *  qui identifie la carte elle-même est remis à zéro. */
  const resetCardForm = useCallback((previewId: string) => {
    setCard(null);
    setEditedPrompt(null);
    // Identité et texte
    setManualName("");
    setManualAbility("");
    setManualFlavorText("");
    setManualIllustrationPrompt(""); setManualStyleGuideId(null);
    setManualExtraContext("");
    // Coûts et statistiques
    setManualMana(3);
    setManualAttack(3);
    setManualDefense(3);
    setManualPower(2);
    setManualLifeCostBrut(0);
    setManualDiscardCostBrut(0);
    setManualSacrificeCostBrut(0);
    setManualExileCostBrut(0);
    setManualTopdeckCostBrut(0);
    setManualRetreatCostBrut(0);
    setManualEquipCost(0);
    setManualEveilCost(0);
    // Mots-clés et leur paramétrage
    setManualKeywords([]);
    setKeywordXValues({});
    setKeywordModes({}); setKeywordSingulier({}); setKeywordDelay({}); setKeywordRandomX({}); setKeywordMinX({});
    setKeywordGrantScope({});
    setKeywordGrantMode({});
    setKeywordTargetScope({});
    setKeywordRecipient({});
    setKeywordPosition({});
    setSpellKeywords([]);
    setSpellEffectsData(null);
    setComposedCaps([]);
    setDeclenchementTriggers([]);
    // Paramètres Y / race / faction portés par des états dédiés
    setAfY(1); setRfY(1); setGlY(1); setDcY(1); setDcRandomY(false); setFdaY(1);
    setKeywordYValues({});
    setCardDiscoverable(true);
    setCardHorsDeck(false);
    setInvocCosts([]); setInvocRace(""); setInvocFaction("");
    setCompagnonsCardIds([]);
    setTuteurCardIds([]);
    setTransformationCardIds([]);
    setConferAbilityId(""); setConferX(1); setConferY(1);
    setInventionPart({});
    setNeutraliseAbilityId("");
    // Jetons et races ciblées
    setConvocationTokenId(null);
    setConvocationTokens([]);
    setLycanthropieTokenId(null);
    setEntraideRace("");
    // Médias
    setSfxPlayFile(null);
    setSfxDeathFile(null);
    setSfxExileFile(null);
    setCardImages(prev => {
      const next = { ...prev };
      delete next[previewId];
      return next;
    });
  }, []);

  const saveToGame = useCallback(async (forgeCard: ForgeCard) => {
    setSaving(true);
    setSaveResult(null);

    try {
      const gameKeywords: Keyword[] = forgeCard.keywords
        .map(k => FORGE_TO_GAME_KEYWORD[k])
        .filter((k): k is Keyword => !!k);

      // Required-token validation: silently saving these without a token
      // would produce a no-op spawn at play time (the engine logs a warn
      // but the game UX feels broken). Block the save and explain why.
      if (gameKeywords.includes("convocation") && !convocationTokenId) {
        setSaveResult({ ok: false, msg: tf('validation_convocation_x') });
        setSaving(false);
        return;
      }
      if (gameKeywords.includes("convocation_simple") && !convocationTokenId) {
        setSaveResult({ ok: false, msg: tf('validation_convocation') });
        setSaving(false);
        return;
      }
      if (gameKeywords.includes("convocations_multiples") && convocationTokens.length === 0) {
        setSaveResult({ ok: false, msg: tf('validation_multi_convocation') });
        setSaving(false);
        return;
      }
      if (gameKeywords.includes("lycanthropie") && !lycanthropieTokenId) {
        setSaveResult({ ok: false, msg: tf('validation_lycanthropie') });
        setSaving(false);
        return;
      }
      if (gameKeywords.includes("entraide") && !entraideRace) {
        setSaveResult({ ok: false, msg: tf('validation_entraide') });
        setSaving(false);
        return;
      }
      // Compagnons (créature) : au moins une carte liée — sans elle le moteur
      // n'aurait rien à mélanger (no-op silencieux, même famille de guards).
      if (gameKeywords.includes("compagnons") && compagnonsCardIds.length === 0) {
        setSaveResult({ ok: false, msg: "Compagnons : choisissez au moins une carte liée." });
        setSaving(false);
        return;
      }
      if (gameKeywords.includes("tuteur") && tuteurCardIds.length === 0) {
        setSaveResult({ ok: false, msg: "Tuteur : choisissez au moins une carte à ajouter en main." });
        setSaving(false);
        return;
      }
      if (gameKeywords.includes("transformation")) {
        if (transformationCardIds.length === 0) {
          setSaveResult({ ok: false, msg: "Transformation : choisissez la carte en laquelle la créature se transforme." });
          setSaving(false);
          return;
        }
        if (!keywordModes["Transformation"]) {
          setSaveResult({ ok: false, msg: "Transformation : choisissez un déclencheur (mort, attaque, début de tour…) — l'entrée en jeu n'en est pas un." });
          setSaving(false);
          return;
        }
      }
      // Same guard on the spell side: a sort with `invocation_multiple`
      // (= "Convocations multiples" in the picker) must carry the token
      // list — without it the engine's case fires but spawns nothing.
      if (
        spellKeywords.some((k) => k.id === "invocation_multiple") &&
        convocationTokens.length === 0
      ) {
        setSaveResult({ ok: false, msg: tf('validation_multi_convocation_spell') });
        setSaving(false);
        return;
      }
      if (
        spellKeywords.some((k) => k.id === "convocation_simple") &&
        !convocationTokenId
      ) {
        setSaveResult({ ok: false, msg: tf('validation_convocation_spell') });
        setSaving(false);
        return;
      }
      // Compagnons côté SORT : même guard — la liste vit sur l'instance de
      // spell_keywords, pas dans l'état créature compagnonsCardIds.
      if (
        spellKeywords.some((k) => k.id === "tuteur") &&
        !spellKeywords.find((k) => k.id === "tuteur")?.linkedCardIds?.length
      ) {
        setSaveResult({ ok: false, msg: "Tuteur : choisissez au moins une carte à ajouter en main." });
        setSaving(false);
        return;
      }
      if (
        spellKeywords.some((k) => k.id === "compagnons") &&
        !spellKeywords.find((k) => k.id === "compagnons")?.linkedCardIds?.length
      ) {
        setSaveResult({ ok: false, msg: "Compagnons : choisissez au moins une carte liée." });
        setSaving(false);
        return;
      }

      // Build effect text with X values appended for scalable keywords
      const xParts = Object.entries(forgeCard.keywordXValues || {})
        .filter(([kw]) => forgeCard.keywords.includes(kw))
        .map(([kw, x]) => `${kw.replace(/ X$/, "")} ${x}`)
        .join(", ");
      const effectText = [forgeCard.ability || "", xParts ? `[${xParts}]` : ""].filter(Boolean).join(" ");

      // Build keyword_instances for any selected keyword that has either a
      // non-play mode assigned OR a tracked X value. Engine reads this
      // sidecar to route effects to the death/tap pipelines and to source
      // per-instance X (the bracket notation in effect_text remains the
      // legacy fallback for cards without instances).
      // Constructeur PARTAGÉ avec l'éditeur de tokens (cf. lib/card-forge) :
      // deux copies divergeraient et perdraient des capacités en silence.
      const isSpellCard = FORGE_TO_GAME_TYPE[forgeCard.type] === "spell";
      const keywordInstances = buildKeywordInstances({
        labels: forgeCard.keywords,
        xValues: forgeCard.keywordXValues,
        yValues: keywordYValues,
        modes: keywordModes,
        grantScopes: keywordGrantScope,
        grantModes: keywordGrantMode,
        targetScopes: keywordTargetScope,
        recipients: porteStats ? keywordRecipient : {},
      positions: keywordPosition,
        isSpellCard,
        singulier: keywordSingulier,
        randomX: keywordRandomX,
        minX: keywordMinX,
        delays: keywordDelay,
        extras: {
          afY, rfY, dcY, dcRandomY, glY, fdaY,
          invocCosts, invocRace, invocFaction,
          conferAbilityId, conferX, conferY, declenchementTriggers, neutraliseAbilityId,
          compagnonsCardIds, tuteurCardIds, transformationCardIds, inventionPart,
        },
      });

      let imageBase64: string | null = null;
      let imageMimeType: string | null = null;
      const blobUrl = cardImages[forgeCard.id];
      if (blobUrl && blobUrl.startsWith("blob:")) {
        // Local blob — compress via canvas before sending
        imageBase64 = await new Promise<string>((resolve, reject) => {
          const img = new window.Image();
          img.onload = () => {
            const canvas = document.createElement("canvas");
            const maxSize = 800;
            let w = img.width, h = img.height;
            if (w > maxSize || h > maxSize) {
              const ratio = Math.min(maxSize / w, maxSize / h);
              w = Math.round(w * ratio);
              h = Math.round(h * ratio);
            }
            canvas.width = w;
            canvas.height = h;
            canvas.getContext("2d")?.drawImage(img, 0, 0, w, h);
            const dataUrl = canvas.toDataURL("image/webp", 0.85);
            resolve(dataUrl.split(",")[1]);
          };
          img.onerror = reject;
          img.src = blobUrl;
        });
        imageMimeType = "image/webp";
      }
      // If blobUrl is an external URL (e.g. Supabase), skip re-upload — image already in storage

      // `allowDuplicateName` reste faux au premier essai : le serveur refuse
      // (409) si le nom existe déjà, et on ne réessaie qu'après confirmation.
      const postCard = (allowDuplicateName: boolean) => fetch('/api/cards/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          allowDuplicateName,
          card: {
            name: forgeCard.name,
            mana_cost: forgeCard.mana,
            card_type: FORGE_TO_GAME_TYPE[forgeCard.type] || "creature",
            attack: forgeCard.attack,
            health: forgeCard.defense,
            effect_text: effectText,
            flavor_text: forgeCard.flavorText || null,
            illustration_prompt: forgeCard.illustrationPrompt || null,
            style_guide_id: forgeCard.styleGuideId ?? null,
            rarity: forgeCard.rarity || null,
            keywords: gameKeywords,
            keyword_instances: keywordInstances.length > 0 ? keywordInstances : null,
            ...buildSpellData(),
            faction: forgeCard.faction,
            race: forgeCard.race || null,
            race2: forgeCard.race && forgeCard.race2 && forgeCard.race2 !== forgeCard.race ? forgeCard.race2 : null,
            clan: forgeCard.clan || null,
            // Alignement de la faction (le sélecteur n'existe que pour les Mercenaires).
            card_alignment: alignementAEnregistrer(forgeCard.faction, forgeCard.cardAlignment),
            convocation_token_id: convocationTokenId,
            convocation_tokens: convocationTokens.length > 0 ? convocationTokens : null,
            lycanthropie_token_id: lycanthropieTokenId,
            entraide_race: gameKeywords.includes("entraide") ? (entraideRace || null) : null,
            set_id: cardSetId || null,
            discoverable: cardDiscoverable,
            deckable: !cardHorsDeck,
            card_year: cardYear || null,
            card_month: cardMonth || null,
            life_cost: forgeCard.lifeCost ?? 0,
            discard_cost: forgeCard.discardCost ?? 0,
            sacrifice_cost: forgeCard.sacrificeCost ?? 0,
            exile_cost: forgeCard.exileCost ?? 0,
            topdeck_cost: forgeCard.topdeckCost ?? 0,
            retreat_cost: forgeCard.retreatCost ?? 0,
            eveil_cost: forgeCard.eveilCost ?? 0,
            // Null hors objet : la colonne n'a aucun sens ailleurs, et un 0
            // franc laisserait croire à un équipement gratuit sur un sort.
            equip_cost: FORGE_TO_GAME_TYPE[forgeCard.type] === "item" ? (forgeCard.equipCost ?? 0) : null,
          },
          imageBase64,
          imageMimeType,
          imageModel: imageBase64 ? (imageModelByUrl.current[blobUrl] ?? null) : null,
          updateId: undefined,
          composed_capabilities: composedCaps,
          sfxPlayBase64: sfxPlayFile?.base64 || null,
          sfxPlayMimeType: sfxPlayFile?.mimeType || null,
          sfxDeathBase64: sfxDeathFile?.base64 || null,
          sfxDeathMimeType: sfxDeathFile?.mimeType || null,
          sfxExileBase64: sfxExileFile?.base64 || null,
          sfxExileMimeType: sfxExileFile?.mimeType || null,
        }),
      });

      let response = await postCard(false);
      let data = await response.json();

      // 409 = homonyme détecté. Le message du serveur est auto-porteur (il pose
      // déjà la question), on le relaie tel quel plutôt que de composer un texte
      // ici — comme pour les autres validations serveur de cette route.
      if (response.status === 409 && data?.code === 'duplicate_name') {
        if (!confirm(data.error)) {
          setSaveResult({ ok: false, msg: data.error });
          return;
        }
        response = await postCard(true);
        data = await response.json();
      }

      if (!response.ok) throw new Error(data.error || tf('server_error'));

      // La carte qu'on vient de créer doit être immédiatement liable comme
      // Compagnon : le catalogue du sélecteur est mis en cache au niveau du
      // module et ne se rafraîchit pas tout seul.
      invalidateLinkedCardsCatalog();
      setSaveResult({ ok: true, msg: tf('card_added', { name: forgeCard.name }) });
      // Vide le formulaire : sans cela la prochaine sauvegarde recrée à
      // l'identique la carte qu'on vient d'enregistrer (cf. resetCardForm).
      resetCardForm(forgeCard.id);
    } catch (err) {
      setSaveResult({ ok: false, msg: err instanceof Error ? err.message : tf('unknown_error') });
    } finally {
      setSaving(false);
    }
  }, [cardImages, type, spellKeywords, spellEffectsData, convocationTokenId, convocationTokens, cardSetId, cardYear, cardMonth, lycanthropieTokenId, entraideRace, sfxPlayFile, sfxDeathFile, sfxExileFile, keywordModes, keywordSingulier, keywordDelay, keywordRandomX, keywordMinX, keywordGrantScope, keywordGrantMode, keywordTargetScope, keywordRecipient, keywordPosition, keywordYValues, afY, rfY, glY, dcY, dcRandomY, fdaY, invocCosts, invocRace, invocFaction, compagnonsCardIds, tuteurCardIds, transformationCardIds, composedCaps, conferAbilityId, conferX, conferY, inventionPart, declenchementTriggers, neutraliseAbilityId, resetCardForm]);

  const [generatingImage, setGeneratingImage] = useState(false);
  // Modèle d'image IMPOSÉ pour comparer deux rendus sur la même carte. Vide =
  // cascade automatique (le comportement d'avant). Volontairement NON persisté :
  // c'est un outil de comparaison, pas un réglage — au rechargement on repart
  // sur la cascade.
  const [illusModel, setIllusModel] = useState("");
  // Édition manuelle du prompt affiché au centre, ATTACHÉE au texte source
  // dont elle est partie.
  //
  // C'était un simple `string | null` qui MASQUAIT la source tant qu'il n'était
  // pas remis à null à la main — et `resetCardForm`, lancé après l'ajout d'une
  // carte, l'oubliait. Signalé en partie : on colle un nouveau prompt dans le
  // champ de droite et le centre affiche encore celui de la carte précédente.
  // Le remettre à zéro dans ce reset-là n'aurait réglé qu'un chemin sur deux :
  // éditer le centre puis coller à droite reproduisait le défaut sans aucun
  // reset. En liant l'édition à SA source, elle se périme d'elle-même dès que
  // la source change, quel que soit le chemin.
  const [editedPrompt, setEditedPrompt] = useState<{ source: string; texte: string } | null>(null);

  // Optional reference image for card illustration generation.
  // Used to inspire pose / composition / mood, not to copy literally.
  const [illusRefImageBase64, setIllusRefImageBase64] = useState<string | null>(null);
  const [illusRefImageMime, setIllusRefImageMime] = useState<string | null>(null);
  const [illusRefImagePreview, setIllusRefImagePreview] = useState<string | null>(null);

  const handleIllusRefImageChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const img = new window.Image();
    img.onload = () => {
      const MAX_DIM = 768;
      let { width, height } = img;
      if (width > MAX_DIM || height > MAX_DIM) {
        const ratio = Math.min(MAX_DIM / width, MAX_DIM / height);
        width = Math.round(width * ratio);
        height = Math.round(height * ratio);
      }
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d")!;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, 0, 0, width, height);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
      const base64 = dataUrl.split(",")[1];
      setIllusRefImageBase64(base64);
      setIllusRefImageMime("image/jpeg");
      setIllusRefImagePreview(dataUrl);
    };
    img.onerror = () => setSaveResult({ ok: false, msg: tf('cannot_read_ref_image') });
    img.src = URL.createObjectURL(file);
  }, []);

  const clearIllusRefImage = useCallback(() => {
    setIllusRefImageBase64(null);
    setIllusRefImageMime(null);
    setIllusRefImagePreview(null);
  }, []);

  const generateIllustration = useCallback(async (forgeCard: ForgeCard) => {
    if (!forgeCard.illustrationPrompt) return;
    setGeneratingImage(true);
    setSaveResult(null);
    try {
      const hasRef = !!(illusRefImageBase64 && illusRefImageMime);
      const extra = manualExtraContext.trim();
      const promptWithExtra = extra
        ? `${forgeCard.illustrationPrompt}\n\nAdditional directives requested by the author (treat as constraints, integrate into the scene): ${extra}`
        : forgeCard.illustrationPrompt;
      const promptWithRef = hasRef
        ? `${promptWithExtra}\n\nA reference image is attached. Use it as inspiration for subject, pose, composition or mood only — do NOT copy it literally. The output MUST follow the artistic direction of the prompt above (style, palette, framing).`
        : promptWithExtra;
      const res = await fetch('/api/cards/generate-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: promptWithRef,
          // Imagen 4 Ultra 2K when no reference is attached. Imagen's
          // :predict endpoint doesn't accept reference images, so the
          // route falls back to Gemini multimodal automatically when one
          // is present — keep highRes on for the no-ref case.
          // Un modèle imposé décide seul : pas de 2K à demander, et surtout
          // pas de repli qui ferait passer le rendu d'un modèle pour l'autre.
          highRes: !hasRef && !illusModel,
          aspectRatio: '3:4',
          illustrationCarte: true,
          ...(illusModel ? { model: illusModel } : {}),
          ...(hasRef
            ? { referenceImageBase64: illusRefImageBase64, referenceImageMimeType: illusRefImageMime }
            : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || tf('image_generation_error'));

      // Convert base64 to blob URL for preview (base64 nettoyé : robuste sur Safari).
      const blobUrl = base64ToBlobUrl(data.imageBase64, data.mimeType);

      imageModelByUrl.current[blobUrl] = data.model;
      setCardImages(prev => ({ ...prev, [forgeCard.id]: blobUrl }));
      setSaveResult({ ok: true, msg: tf('illustration_generated', { model: data.model }) });
    } catch (err) {
      setSaveResult({ ok: false, msg: err instanceof Error ? err.message : tf('generation_error') });
    } finally {
      setGeneratingImage(false);
    }
  }, [illusRefImageBase64, illusRefImageMime, manualExtraContext, illusModel]);

  const fac = FACTIONS[faction];

  return (
    <>
      <style>{`
        @keyframes spin { to { transform:rotate(360deg); } }
        @keyframes fadeIn { from { opacity:0;transform:translateY(6px); } to { opacity:1;transform:none; } }
        @keyframes pulse { 0%,100%{opacity:1}50%{opacity:0.45} }
        ::-webkit-scrollbar { width:4px; }
        ::-webkit-scrollbar-track { background:#f0f0f0; }
        ::-webkit-scrollbar-thumb { background:#ccc; border-radius:2px; }
        .hist-row:hover { background:rgba(0,0,0,0.04) !important; }
        .bulk-row:hover { border-color:rgba(0,0,0,0.15) !important; }
      `}</style>

      <div style={{ height: "100dvh", background: "#ffffff", fontFamily: "'Cinzel',serif", color: "#333", display: "flex", flexDirection: "column" }}>

        {/* Topbar */}
        <div style={{ padding: "11px 20px", borderBottom: "1px solid #e0e0e0", background: "#fafafa", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Link href="/" style={{
              padding: "5px 12px", borderRadius: 6, cursor: "pointer",
              background: "transparent",
              border: "1px solid #ddd",
              color: "#888",
              fontFamily: "'Cinzel',serif", fontSize: 9, fontWeight: 700, letterSpacing: 0.8,
              transition: "all 0.2s",
              textDecoration: "none",
              display: "flex", alignItems: "center", gap: 4,
            }}>← {tf('menu')}</Link>
            <span style={{ fontSize: 18 }}>⚗️</span>
            <span style={{ fontSize: 15, fontWeight: 700, color: "#333", letterSpacing: 2.5 }}>CARD FORGE</span>
            <span style={{ fontSize: 8, color: "#aaa", letterSpacing: 2 }}>ARMIES OF LEGENDS</span>
          </div>
          <div style={{ display: "flex", gap: 4 }}>
            {([["forge", `⚒ ${tf('tab_forge')}`], ["capacites", `✨ ${tf('tab_capacities')}`], ["edition", `✏ ${tf('tab_edition')}`], ["tokens", `🎭 ${tf('tab_tokens')}`], ["card-backs", `🎴 ${tf('tab_card_backs')}`], ["boards", `🗺 ${tf('tab_boards')}`], ["kw-icons", `🪄 ${tf('tab_icons')}`], ["sets", `📦 ${tf('tab_sets')}`], ["formats", `🎮 ${tf('tab_formats')}`], ["bulk", `🤖 ${tf('tab_bulk')}`], ["budget", `⚖ ${tf('tab_budget')}`], ["schema", `📋 ${tf('tab_schema')}`], ["prints", `🏷 ${tf('tab_prints')}`], ["news", `📰 ${tf('tab_news')}`], ["chartes", `🎨 ${tf('tab_style_guides')}`]] as const).map(([t, l]) => (
              <button key={t} onClick={() => { setTab(t); if (t === "sets") loadSets(); if (t === "formats") loadFormats(); if (t === "prints") loadPrintsData(); if (t === "kw-icons") loadKwAssets(); }} style={{
                padding: "5px 14px", borderRadius: 6, cursor: "pointer",
                background: tab === t ? "#333" : "transparent",
                border: `1px solid ${tab === t ? "#333" : "#ddd"}`,
                color: tab === t ? "#fff" : "#888",
                fontFamily: "'Cinzel',serif", fontSize: 9, fontWeight: 700, letterSpacing: 0.8,
                transition: "all 0.2s",
              }}>{l}</button>
            ))}
            <a href="/admin/boards" style={{
              padding: "5px 14px", borderRadius: 6, cursor: "pointer",
              background: "transparent",
              border: "1px solid #ddd",
              color: "#888",
              fontFamily: "'Cinzel',serif", fontSize: 9, fontWeight: 700, letterSpacing: 0.8,
              transition: "all 0.2s",
              textDecoration: "none",
              display: "flex", alignItems: "center",
            }}>🗺 {tf('tab_boards')}</a>
            <a href="/admin/collections" style={{
              padding: "5px 14px", borderRadius: 6, cursor: "pointer",
              background: "transparent",
              border: "1px solid #ddd",
              color: "#888",
              fontFamily: "'Cinzel',serif", fontSize: 9, fontWeight: 700, letterSpacing: 0.8,
              transition: "all 0.2s",
              textDecoration: "none",
              display: "flex", alignItems: "center",
            }}>📚 {tf('collections')}</a>
          </div>
        </div>

        {/* ── FORGE ── */}
        {tab === "forge" && (
          <div style={{ display: "flex", flex: 1, overflow: "hidden" }}>

            {/* Controls */}
            {/* `flexShrink: 0` ici AUSSI : sans lui, une fenêtre étroite
                rétrécirait les deux colonnes latérales à parts égales, alors que
                c'est le centre qui a de la place à céder. */}
            <div style={{ width: 235, flexShrink: 0, minHeight: 0, padding: "16px 13px", borderRight: "1px solid #e8e8e8", background: "#fafafa", display: "flex", flexDirection: "column", gap: 16, overflowY: "auto", WebkitOverflowScrolling: "touch" }}>
              <Sec title={tf('section_faction')}>
                {Object.entries(FACTIONS).map(([f, fc]) => (
                  <button key={f} data-faction={f} onClick={() => {
                    setFaction(f);
                    // Universel : actions et objets seulement, jamais d'unité.
                    if (f === FACTION_UNIVERSELLE && type === "Unité") setType("Action");
                  }} style={{
                    padding: "6px 10px", borderRadius: 6, cursor: "pointer", width: "100%",
                    background: faction === f ? `${fc.color}18` : "#fff",
                    border: `1px solid ${faction === f ? fc.color : "#e0e0e0"}`,
                    color: faction === f ? fc.color : "#888",
                    fontFamily: "'Cinzel',serif", fontSize: 10, fontWeight: faction === f ? 700 : 400,
                    textAlign: "left", transition: "all 0.15s", marginBottom: 3,
                    display: "flex", alignItems: "center", gap: 7,
                  }}>
                    <span>{fc.emoji}</span><span style={{ flex: 1 }}>{fc.displayName}</span>
                  </button>
                ))}
              </Sec>

              {/* Race selector — races principales de la faction + toutes les races.
                  La faction stockée reste celle choisie ; une race non native est
                  simplement autorisée (choix libre race↔faction). */}
              {FACTIONS[faction]?.races && (
                <Sec title={tf('section_race')}>
                  {[
                    { label: tf('main_races'), list: FACTIONS[faction].races },
                    { label: tf('all_races'), list: getAllRaces().sort() },
                  ].map(group => (
                    <div key={group.label} style={{ marginBottom: 6 }}>
                      <div style={{ fontSize: 8, color: "#aaa", letterSpacing: 1, marginBottom: 3 }}>{group.label}</div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 3 }}>
                        {group.list.map(r => (
                          <button key={r} onClick={() => { setRace(race === r ? "" : r); setClan(""); if (race2 === r || race === r) setRace2(""); }} style={{
                            padding: "4px 8px", borderRadius: 5, cursor: "pointer",
                            background: race === r ? `${fac.color}22` : "#fff",
                            border: `1px solid ${race === r ? fac.color : "#e0e0e0"}`,
                            color: race === r ? fac.color : "#888",
                            fontFamily: "'Cinzel',serif", fontSize: 9, fontWeight: race === r ? 700 : 400,
                            transition: "all 0.15s",
                          }}>{r}</button>
                        ))}
                      </div>
                    </div>
                  ))}
                </Sec>
              )}

              {/* Seconde race (unité bi-race, ex. Elfes + Aigles Géants) : toutes
                  factions confondues. Elle compte pour toutes les mécaniques de race. */}
              {race && (
                <Sec title={tf('section_race2')}>
                  <select value={race2} onChange={e => { setRace2(e.target.value); setClan(""); }}
                    style={{ width: "100%", padding: "6px 8px", borderRadius: 6, border: "1px solid #ddd", fontSize: 11, fontFamily: "'Cinzel',serif" }}>
                    <option value="">—</option>
                    {getAllRaces().filter(r => r !== race).sort().map(r => <option key={r} value={r}>{r}</option>)}
                  </select>
                </Sec>
              )}

              {/* Clan selector — race-aware (transversal + race-specific clans),
                  ouvert par l'une OU l'autre des deux races. */}
              {clansForRaces.length > 0 && (
                <Sec title={tf('section_clan')}>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 3 }}>
                    {clansForRaces.map(c => (
                      <button key={c} onClick={() => setClan(clan === c ? "" : c)} style={{
                        padding: "4px 8px", borderRadius: 5, cursor: "pointer",
                        background: clan === c ? `${fac.color}22` : "#fff",
                        border: `1px solid ${clan === c ? fac.color : "#e0e0e0"}`,
                        color: clan === c ? fac.color : "#888",
                        fontFamily: "'Cinzel',serif", fontSize: 9, fontWeight: clan === c ? 700 : 400,
                        transition: "all 0.15s",
                      }}>{c}</button>
                    ))}
                  </div>
                </Sec>
              )}

              {/* Mercenaires alignment selector */}
              {faction === "Mercenaires" && (
                <Sec title={tf('section_alignment')}>
                  <div style={{ display: "flex", gap: 3 }}>
                    {(["bon", "neutre", "maléfique"] as const).map(a => {
                      const al = ALIGNMENTS.find(x => x.id === a);
                      return (
                        <button key={a} onClick={() => setCardAlignment(a)} style={{
                          padding: "4px 8px", borderRadius: 5, cursor: "pointer", flex: 1,
                          background: cardAlignment === a ? `${al?.color}22` : "#fff",
                          border: `1px solid ${cardAlignment === a ? al?.color : "#e0e0e0"}`,
                          color: cardAlignment === a ? al?.color : "#888",
                          fontFamily: "'Cinzel',serif", fontSize: 9, fontWeight: cardAlignment === a ? 700 : 400,
                        }}>{al?.emoji} {al?.label}</button>
                      );
                    })}
                  </div>
                </Sec>
              )}

              <Sec title={tf('section_type')}>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4 }}>
                  {TYPES.filter(t => faction !== FACTION_UNIVERSELLE || t !== "Unité").map(t => (
                    <button key={t} onClick={() => setType(t)} style={{
                      padding: "5px 4px", borderRadius: 6, cursor: "pointer",
                      background: type === t ? "#333" : "#fff",
                      border: `1px solid ${type === t ? "#333" : "#e0e0e0"}`,
                      color: type === t ? "#fff" : "#888",
                      fontFamily: "'Cinzel',serif", fontSize: 9, transition: "all 0.15s",
                    }}>{t}</button>
                  ))}
                </div>
              </Sec>

              <Sec title={tf('section_rarity')}>
                {RARITIES.map(r => (
                  <button key={r.id} onClick={() => setRarity(r.id)} style={{
                    padding: "6px 10px", borderRadius: 6, cursor: "pointer", width: "100%",
                    background: rarity === r.id ? `${r.color}15` : "#fff",
                    border: `1px solid ${rarity === r.id ? r.color : "#e0e0e0"}`,
                    color: rarity === r.id ? r.color : "#888",
                    fontFamily: "'Cinzel',serif", fontSize: 10, fontWeight: rarity === r.id ? 700 : 400,
                    textAlign: "left", transition: "all 0.15s", marginBottom: 3,
                    display: "flex", justifyContent: "space-between", alignItems: "center",
                  }}>
                    <span>{r.label}</span>
                    <span style={{ fontSize: 7.5, opacity: 0.45 }}>×{r.multiplier.toFixed(2)}</span>
                  </button>
                ))}
              </Sec>

              <Sec title={tf('section_set_year')}>
                <select value={cardSetId ?? ""} onChange={e => { const v = e.target.value; setCardSetId(v ? parseInt(v) : null); if (v) { setCardYear(null); setCardMonth(null); } }}
                  style={{ width: "100%", padding: "5px 8px", borderRadius: 5, border: "1px solid #e0e0e0", fontSize: 10, fontFamily: "'Cinzel',serif", marginBottom: 4 }}>
                  <option value="">{tf('no_set')}</option>
                  {/* Le type est rappelé DANS l'option : une fois plusieurs sets
                      créés, rien d'autre ne distingue un set spécial ici, et
                      c'est pourtant au moment de choisir le set qu'on décide si
                      la carte sortira des tirages. */}
                  {sets.map(s => (
                    <option key={s.id} value={s.id}>
                      {s.icon} {s.name} ({s.code}){s.type === "special" ? ` — ${tf('set_type_special')}` : ""}
                    </option>
                  ))}
                </select>
                <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  <span style={{ fontSize: 8, color: "#888" }}>{tf('or_month_year')}</span>
                  <select value={cardMonth ?? ""} onChange={e => { const v = e.target.value ? parseInt(e.target.value) : null; setCardMonth(v); if (v && !cardYear) setCardYear(new Date().getFullYear()); if (v) setCardSetId(null); }}
                    disabled={!!cardSetId}
                    style={{ width: 70, padding: "3px 6px", borderRadius: 4, border: "1px solid #e0e0e0", fontSize: 10, fontFamily: "'Cinzel',serif", opacity: cardSetId ? 0.4 : 1 }}>
                    <option value="">{tf('month')}</option>
                    {["Jan","Fév","Mar","Avr","Mai","Juin","Juil","Aoû","Sep","Oct","Nov","Déc"].map((m, i) => (
                      <option key={i + 1} value={i + 1}>{m}</option>
                    ))}
                  </select>
                  <input type="number" min={2020} max={2040} value={cardYear ?? ""} placeholder={tf('year_placeholder')}
                    onChange={e => { const v = e.target.value ? parseInt(e.target.value) : null; setCardYear(v); if (v) setCardSetId(null); }}
                    disabled={!!cardSetId}
                    style={{ width: 60, padding: "3px 6px", borderRadius: 4, border: "1px solid #e0e0e0", fontSize: 10, fontFamily: "'Cinzel',serif", opacity: cardSetId ? 0.4 : 1 }} />
                </div>
              </Sec>

              {/* Découvrabilité — voisine du set : c'est au même moment qu'on
                  décide si la carte sortira des tirages, et un set « spécial »
                  produit déjà cet effet pour toutes ses cartes. */}
              <Sec title="Découvrabilité">
                <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={cardDiscoverable}
                    onChange={e => setCardDiscoverable(e.target.checked)}
                    style={{ cursor: "pointer" }}
                  />
                  <span style={{ fontSize: 10, fontFamily: "'Cinzel',serif", color: cardDiscoverable ? "#2e7d32" : "#c0392b", fontWeight: 700 }}>
                    {cardDiscoverable ? "Découvrable (O)" : "Non découvrable (N)"}
                  </span>
                </label>
                <div style={{ fontSize: 8, color: "#888", marginTop: 4, lineHeight: 1.5 }}>
                  Décochée, la carte n&apos;est plus proposée par les TIRAGES —
                  Sélection, Invocation X, Invocations multiples, Déchainement,
                  Concentration, Épargne. Elle reste collectionnable, jouable dans
                  un deck et piochable normalement.
                </div>
                <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", marginTop: 8 }}>
                  <input
                    type="checkbox"
                    checked={cardHorsDeck}
                    onChange={e => setCardHorsDeck(e.target.checked)}
                    style={{ cursor: "pointer" }}
                  />
                  <span style={{ fontSize: 10, fontFamily: "'Cinzel',serif", color: cardHorsDeck ? "#c0392b" : "#2e7d32", fontWeight: 700 }}>
                    {cardHorsDeck ? "Hors deck (O)" : "Hors deck (N)"}
                  </span>
                </label>
                <div style={{ fontSize: 8, color: "#888", marginTop: 4, lineHeight: 1.5 }}>
                  Cochée, la carte ne se met dans AUCUN deck, n&apos;apparaît pas dans la
                  collection et ne sort d&apos;aucun tirage : elle n&apos;arrive en partie que
                  désignée par une autre carte (Invocation désignée, Tuteur,
                  Transformation, Compagnons).
                </div>
              </Sec>

              {/* Statut : toute carte forgée naît BROUILLON (invisible des
                  joueurs) et se publie dans l'éditeur, bloc « Statut ». */}
              <Sec title="Statut">
                <div style={{ fontSize: 9, color: "#7b61ff", fontFamily: "'Cinzel',serif", fontWeight: 700 }}>
                  Brouillon à la création
                </div>
                <div style={{ fontSize: 8, color: "#888", marginTop: 4, lineHeight: 1.5 }}>
                  Invisible des joueurs, jouable par les comptes admin/testeur entre eux.
                  Passez-la « Jouable » dans l&apos;éditeur pour la publier.
                </div>
              </Sec>

              <Sec title={tf('section_mode')}>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4 }}>
                  {(["auto", "manuel"] as const).map(m => (
                    <button key={m} onClick={() => setForgeMode(m)} style={{
                      padding: "5px 4px", borderRadius: 6, cursor: "pointer",
                      background: forgeMode === m ? "#333" : "#fff",
                      border: `1px solid ${forgeMode === m ? "#333" : "#e0e0e0"}`,
                      color: forgeMode === m ? "#fff" : "#888",
                      fontFamily: "'Cinzel',serif", fontSize: 9, transition: "all 0.15s",
                      textTransform: "capitalize",
                    }}>{m === "auto" ? `⚙ ${tf('mode_auto')}` : `✏ ${tf('mode_manual')}`}</button>
                  ))}
                </div>
              </Sec>

              {forgeMode === "auto" && (
                <button onClick={() => forgeCard()} disabled={loading} style={{
                  padding: "11px", borderRadius: 8, cursor: loading ? "not-allowed" : "pointer",
                  background: loading ? "#e0e0e0" : `linear-gradient(135deg,${fac.color},${fac.accent}dd)`,
                  border: "none",
                  color: loading ? "#999" : "#fff",
                  fontFamily: "'Cinzel',serif", fontSize: 11, fontWeight: 700, letterSpacing: 2,
                  boxShadow: loading ? "none" : `0 2px 12px ${fac.color}44`,
                  animation: loading ? "pulse 1.5s infinite" : "none",
                  transition: "all 0.3s",
                }}>
                  {loading ? tf('forging_caps') : `${fac.emoji}  ${tf('forge_button')}`}
                </button>
              )}

              {forgeMode === "manuel" && (
                <>
                  <button onClick={createManualCard} style={{
                    padding: "11px", borderRadius: 8, cursor: "pointer",
                    background: `linear-gradient(135deg,${fac.color},${fac.accent}dd)`,
                    border: "none", color: "#fff",
                    fontFamily: "'Cinzel',serif", fontSize: 11, fontWeight: 700, letterSpacing: 2,
                    boxShadow: `0 2px 12px ${fac.color}44`,
                    transition: "all 0.3s",
                  }}>
                    {`✏ ${tf('create_button')}`}
                  </button>
                  <button onClick={resetManualForm} style={{
                    padding: "7px", borderRadius: 6, cursor: "pointer",
                    background: "#fff", border: "1px solid #e0e0e0",
                    color: "#999", fontFamily: "'Cinzel',serif", fontSize: 9, fontWeight: 600,
                    transition: "all 0.2s",
                  }}>
                    {`🗑 ${tf('reset_button')}`}
                  </button>
                </>
              )}
            </div>

            {/* Preview */}
            <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 14, padding: 28, background: "#f5f5f5", overflowY: "auto", WebkitOverflowScrolling: "touch" }}>
              <div style={{ animation: card ? "fadeIn 0.35s ease" : "none" }}>
                <CardVisual
                  card={(card || forgeMode === "manuel") ? manualCard : null}
                  loading={forgeMode === "auto" && loading}
                  imageUrl={cardImages[manualCard.id] || null}
                  onImageChange={(url) => {
                    setCardImages(prev => ({ ...prev, [manualCard.id]: url }));
                  }}
                  tokens={tokenTemplates}
                />
              </div>
              {/* SFX par carte */}
              {(card || (forgeMode === "manuel" && manualName)) && !loading && (
                <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
                  <div style={{ flex: 1, minWidth: 140 }}>
                    <label style={{ fontSize: 9, color: "#888", fontFamily: "'Cinzel',serif" }}>{tf('summon_sound')}</label>
                    <input
                      type="file"
                      accept="audio/*"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const reader = new FileReader();
                        reader.onload = () => {
                          const result = reader.result as string;
                          setSfxPlayFile({ base64: result.split(",")[1], mimeType: file.type });
                        };
                        reader.readAsDataURL(file);
                      }}
                      style={{ width: "100%", fontSize: 9, marginTop: 2 }}
                    />
                  </div>
                  <div style={{ flex: 1, minWidth: 140 }}>
                    <label style={{ fontSize: 9, color: "#888", fontFamily: "'Cinzel',serif" }}>{tf('death_sound')}</label>
                    <input
                      type="file"
                      accept="audio/*"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const reader = new FileReader();
                        reader.onload = () => {
                          const result = reader.result as string;
                          setSfxDeathFile({ base64: result.split(",")[1], mimeType: file.type });
                        };
                        reader.readAsDataURL(file);
                      }}
                      style={{ width: "100%", fontSize: 9, marginTop: 2 }}
                    />
                  </div>
                  {/* Son du coût d'EXIL — proposé seulement si la carte en a un :
                      offrir le champ sur une carte sans coût d'exil laisserait
                      téléverser un fichier qui ne se déclencherait jamais. */}
                  {manualExileCost > 0 && (
                    <div style={{ flex: 1, minWidth: 140 }}>
                      <label style={{ fontSize: 9, color: "#888", fontFamily: "'Cinzel',serif" }}>{tf('exile_sound')}</label>
                      <input
                        type="file"
                        accept="audio/*"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          const reader = new FileReader();
                          reader.onload = () => {
                            const result = reader.result as string;
                            setSfxExileFile({ base64: result.split(",")[1], mimeType: file.type });
                          };
                          reader.readAsDataURL(file);
                        }}
                        style={{ width: "100%", fontSize: 9, marginTop: 2 }}
                      />
                    </div>
                  )}
                </div>
              )}
              {(card || (forgeMode === "manuel" && manualName)) && !loading && (
                <div style={{ display: "flex", gap: 7 }}>
                  {forgeMode === "auto" && <Btn onClick={() => forgeCard()} label={`🎲 ${tf('reroll')}`} color="#74b9ff" />}
                  <Btn onClick={() => exportJSON([manualCard])} label="📤 JSON" color="#55efc4" />
                  <Btn onClick={() => { if (!card) createManualCard(); saveToGame(manualCard); }} label={saving ? "⏳ …" : `💾 ${tf('new_card')}`} color="#ffd54f" />
                </div>
              )}
              {saveResult && !loading && (
                <div style={{
                  padding: "8px 14px", borderRadius: 8, fontSize: 10,
                  background: saveResult.ok ? "#e8f8f0" : "#fde8e8",
                  border: `1px solid ${saveResult.ok ? "#a3e4c1" : "#f5a3a3"}`,
                  color: saveResult.ok ? "#27ae60" : "#e74c3c",
                  fontFamily: "'Crimson Text',serif", maxWidth: 380, textAlign: "center",
                }}>
                  {saveResult.msg}
                </div>
              )}
              {(card?.illustrationPrompt || manualCard.illustrationPrompt) && (() => {
                const basePrompt = card?.illustrationPrompt || manualCard.illustrationPrompt || "";
                // L'édition ne vaut que pour la source dont elle est issue.
                const currentPrompt = editedPrompt && editedPrompt.source === basePrompt
                  ? editedPrompt.texte
                  : basePrompt;
                return (
                  <div style={{ maxWidth: 380, padding: "10px 14px", borderRadius: 8, background: "#fff", border: "1px solid #e0e0e0", fontFamily: "'Crimson Text',serif", boxShadow: "0 1px 4px rgba(0,0,0,0.04)" }}>
                    <div style={{ fontSize: 8, color: "#aaa", letterSpacing: 1.5, marginBottom: 4, fontFamily: "'Cinzel',serif" }}>{tf('illustration_prompt_label')}</div>
                    <textarea
                      value={currentPrompt}
                      onChange={e => setEditedPrompt({ source: basePrompt, texte: e.target.value })}
                      rows={4}
                      style={{ width: "100%", padding: "6px 8px", borderRadius: 6, border: "1px solid #e0e0e0", background: "#f8f8f8", color: "#555", fontFamily: "'Crimson Text',serif", fontSize: 11, lineHeight: 1.5, resize: "vertical" }}
                    />

                    {/* Reference image for illustration */}
                    <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 8 }}>
                      {illusRefImagePreview ? (
                        <div style={{ width: 54, height: 54, borderRadius: 6, overflow: "hidden", border: "1px solid #27ae60", flexShrink: 0 }}>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={illusRefImagePreview} alt={tf('reference')} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                        </div>
                      ) : (
                        <div style={{ width: 54, height: 54, borderRadius: 6, border: "2px dashed #ddd", background: "#fafafa", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 8, color: "#bbb", fontFamily: "'Cinzel',serif", flexShrink: 0, textAlign: "center", padding: 2 }}>
                          {tf('no_reference')}
                        </div>
                      )}
                      <div style={{ display: "flex", flexDirection: "column", gap: 3, flex: 1 }}>
                        <span style={{ fontSize: 8, color: "#888", letterSpacing: 1, fontFamily: "'Cinzel',serif" }}>{tf('reference_image_optional')}</span>
                        <span style={{ fontSize: 9, color: "#777", fontFamily: "'Crimson Text',serif", lineHeight: 1.3 }}>
                          {tf('reference_image_hint')}
                        </span>
                        <div style={{ display: "flex", gap: 6, marginTop: 2 }}>
                          <label style={{ padding: "3px 10px", borderRadius: 5, border: "1px solid #ddd", background: "#fff", color: "#666", fontSize: 9, fontFamily: "'Cinzel',serif", cursor: "pointer" }}>
                            {illusRefImagePreview ? tf('replace') : tf('choose_image')}
                            <input type="file" accept="image/*" onChange={handleIllusRefImageChange} style={{ display: "none" }} />
                          </label>
                          {illusRefImagePreview && (
                            <button type="button" onClick={clearIllusRefImage}
                              style={{ padding: "3px 10px", borderRadius: 5, border: "1px solid #f5a3a3", background: "#fff", color: "#e74c3c", fontSize: 9, fontFamily: "'Cinzel',serif", cursor: "pointer" }}>
                              {tf('remove_image')}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    <div style={{ display: "flex", gap: 10, marginTop: 8, alignItems: "center" }}>
                      <button onClick={() => navigator.clipboard.writeText(currentPrompt)} style={{
                        fontSize: 9, background: "none", border: "none",
                        color: "#27ae60", cursor: "pointer", fontFamily: "'Cinzel',serif",
                      }}>{`[${tf('copy')}]`}</button>
                      {currentPrompt !== basePrompt && (
                        <button onClick={() => setEditedPrompt(null)} style={{
                          fontSize: 9, background: "none", border: "none",
                          color: "#e74c3c", cursor: "pointer", fontFamily: "'Cinzel',serif",
                        }}>{`[${tf('reset_short')}]`}</button>
                      )}
                      <select
                        value={illusModel}
                        onChange={e => setIllusModel(e.target.value)}
                        title={tf('image_model_hint')}
                        style={{
                          fontSize: 9, fontFamily: "'Cinzel',serif", color: "#666",
                          border: "1px solid #ddd", borderRadius: 6, padding: "3px 6px",
                          background: "#fff", maxWidth: 150,
                        }}
                      >
                        <option value="">{tf('image_model_auto')}</option>
                        {SELECTABLE_IMAGE_MODELS.map(m => (
                          <option key={m.id} value={m.id}>{m.label}</option>
                        ))}
                      </select>
                      <button
                        onClick={() => {
                          const c = card || manualCard;
                          if (c) generateIllustration({ ...c, illustrationPrompt: currentPrompt });
                        }}
                        disabled={generatingImage}
                        style={{
                          fontSize: 9, background: generatingImage ? "#f0f0f0" : "#f0eeff",
                          border: `1px solid ${generatingImage ? "#ddd" : "#d0c8ff"}`,
                          borderRadius: 6, padding: "3px 10px",
                          color: generatingImage ? "#999" : "#6c5ce7", cursor: generatingImage ? "not-allowed" : "pointer",
                          fontFamily: "'Cinzel',serif",
                          animation: generatingImage ? "pulse 1.5s infinite" : "none",
                        }}
                      >{generatingImage ? `⏳ ${tf('generating')}` : `🎨 ${tf('illustrate')}`}</button>
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Right panel: History or Edit Form */}
            {/* Colonne de droite ÉLARGIE (240 → 360) : elle porte la grille
                mana/ATK/DEF et la longue liste de mots-clés, qui se retrouvaient
                rognés. `flexShrink: 0` la protège — sans lui, la colonne cède la
                première quand la fenêtre se resserre, et on retombe sur le
                problème. Le centre est en `flex: 1` : c'est donc lui qui rend la
                place, ce qu'il avait de reste (la carte y flottait dans le vide). */}
            <div style={{ width: 360, flexShrink: 0, minHeight: 0, padding: "14px 10px", borderLeft: "1px solid #e8e8e8", background: "#fafafa", overflowY: "auto", WebkitOverflowScrolling: "touch" }}>

              {forgeMode === "auto" && !card && (
                <>
                  <div style={{ fontSize: 8, color: "#aaa", letterSpacing: 2, marginBottom: 10 }}>{tf('history')}</div>
                  {history.length === 0 && <div style={{ fontSize: 10, color: "#ccc", textAlign: "center", marginTop: 30 }}>{tf('no_card')}</div>}
                  {history.map(c => {
                    const f = FACTIONS[c.faction] || FACTIONS.Humains;
                    const r = RARITY_MAP[c.rarity];
                    return (
                      <div key={c.id} className="hist-row" onClick={() => setCard(c)} style={{
                        padding: "7px 9px", borderRadius: 6, marginBottom: 4,
                        background: "#fff", border: `1px solid #e8e8e8`,
                        borderLeft: `3px solid ${r.color}`,
                        cursor: "pointer", transition: "all 0.15s",
                      }}>
                        <div style={{ fontSize: 10, color: f.color, fontWeight: 700, marginBottom: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.name}</div>
                        <div style={{ fontSize: 8, color: "#999", display: "flex", justifyContent: "space-between" }}>
                          <span>{f.displayName}</span>
                          <span style={{ color: r.color }}>{r.code} · {c.mana}💧</span>
                        </div>
                      </div>
                    );
                  })}
                </>
              )}

              {(forgeMode === "manuel" || card) && (
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  <div style={{ fontSize: 8, color: "#aaa", letterSpacing: 2 }}>{tf('edition_label')}</div>

                  {/* Nom */}
                  <div>
                    <label style={{ fontSize: 9, color: "#666", letterSpacing: 1 }}>{tf('name_label')}</label>
                    <input type="text" value={manualName} onChange={e => setManualName(e.target.value)}
                      placeholder={tf('card_name_placeholder')}
                      style={{ width: "100%", padding: "6px 10px", borderRadius: 6, border: `1px solid ${nameTaken ? "#e74c3c" : "#e0e0e0"}`, background: "#fff", color: "#333", fontFamily: "'Crimson Text',serif", fontSize: 13, marginTop: 3 }}
                    />
                    {nameTaken && (
                      <div style={{ marginTop: 4, fontSize: 10, color: "#e74c3c", lineHeight: 1.4 }}>
                        ⚠ {tf('name_taken', { name: nameTaken.name.trim(), id: nameTaken.id })}
                      </div>
                    )}
                  </div>

                  {/* Mana + Stats */}
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 6 }}>
                    <div>
                      <label style={{ fontSize: 8, color: "#4a90d9", letterSpacing: 1 }}>{tf('mana_label')}</label>
                      <input type="number" min={0} max={10} value={manualMana} onChange={e => setManualMana(Math.max(0, Math.min(10, parseInt(e.target.value) || 0)))}
                        style={{ width: "100%", padding: "5px 4px", borderRadius: 6, border: "1px solid #4a90d944", background: "#fff", color: "#4a90d9", fontFamily: "'Cinzel',serif", fontSize: 14, textAlign: "center", marginTop: 3 }}
                      />
                    </div>
                    {porteStats ? (
                      <>
                        <div>
                          <label style={{ fontSize: 8, color: "#e74c3c", letterSpacing: 1 }}>ATK</label>
                          <input type="number" min={0} max={30} value={manualAttack} onChange={e => setManualAttack(Math.max(0, parseInt(e.target.value) || 0))}
                            style={{ width: "100%", padding: "5px 4px", borderRadius: 6, border: "1px solid #e74c3c44", background: "#fff", color: "#e74c3c", fontFamily: "'Cinzel',serif", fontSize: 14, textAlign: "center", marginTop: 3 }}
                          />
                        </div>
                        <div>
                          <label style={{ fontSize: 8, color: "#f1c40f", letterSpacing: 1 }}>DEF</label>
                          <input type="number" min={1} max={30} value={manualDefense} onChange={e => setManualDefense(Math.max(1, parseInt(e.target.value) || 1))}
                            style={{ width: "100%", padding: "5px 4px", borderRadius: 6, border: "1px solid #f1c40f44", background: "#fff", color: "#f1c40f", fontFamily: "'Cinzel',serif", fontSize: 14, textAlign: "center", marginTop: 3 }}
                          />
                        </div>
                      </>
                    ) : (
                      <div style={{ gridColumn: "span 2" }}>
                        <label style={{ fontSize: 8, color: "#9b59b6", letterSpacing: 1 }}>
                          {tf('power_label')}
                        </label>
                        <input type="number" min={1} max={20} value={manualPower} onChange={e => setManualPower(Math.max(1, parseInt(e.target.value) || 1))}
                          style={{ width: "100%", padding: "5px 4px", borderRadius: 6, border: "1px solid #9b59b644", background: "#fff", color: "#9b59b6", fontFamily: "'Cinzel',serif", fontSize: 14, textAlign: "center", marginTop: 3 }}
                        />
                      </div>
                    )}
                  </div>

                  {/* Coûts additionnels (cumulables avec mana) */}
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 6 }}>
                    <div>
                      <label style={{ fontSize: 8, color: "#e74c3c", letterSpacing: 1 }} title={tf('life_cost_hint')}>♥ {tf('life_label')}</label>
                      <input type="number" min={0} max={20} value={manualLifeCost} onChange={e => setManualLifeCost(Math.max(0, Math.min(20, parseInt(e.target.value) || 0)))}
                        style={{ width: "100%", padding: "5px 4px", borderRadius: 6, border: "1px solid #e74c3c44", background: "#fff", color: "#e74c3c", fontFamily: "'Cinzel',serif", fontSize: 14, textAlign: "center", marginTop: 3 }}
                      />
                    </div>
                    <div>
                      <label style={{ fontSize: 8, color: "#888", letterSpacing: 1 }} title={tf('discard_cost_hint')}>🃏 {tf('discard_label')}</label>
                      <input type="number" min={0} max={5} value={manualDiscardCost} onChange={e => setManualDiscardCost(Math.max(0, Math.min(5, parseInt(e.target.value) || 0)))}
                        style={{ width: "100%", padding: "5px 4px", borderRadius: 6, border: "1px solid #88888844", background: "#fff", color: "#555", fontFamily: "'Cinzel',serif", fontSize: 14, textAlign: "center", marginTop: 3 }}
                      />
                    </div>
                    <div>
                      <label style={{ fontSize: 8, color: "#a060a0", letterSpacing: 1 }} title={tf('sacrifice_cost_hint')}>☠ {tf('sacrifice_label')}</label>
                      <input type="number" min={0} max={5} value={manualSacrificeCost} onChange={e => setManualSacrificeCost(Math.max(0, Math.min(5, parseInt(e.target.value) || 0)))}
                        style={{ width: "100%", padding: "5px 4px", borderRadius: 6, border: "1px solid #a060a044", background: "#fff", color: "#a060a0", fontFamily: "'Cinzel',serif", fontSize: 14, textAlign: "center", marginTop: 3 }}
                      />
                    </div>
                    <div>
                      <label style={{ fontSize: 8, color: "#7f8fa6", letterSpacing: 1 }} title={tf('exile_cost_hint')}><ExileGlyph size={10} color="#7f8fa6" /> {tf('exile_label')}</label>
                      <input type="number" min={0} max={5} value={manualExileCost} onChange={e => setManualExileCost(Math.max(0, Math.min(5, parseInt(e.target.value) || 0)))}
                        style={{ width: "100%", padding: "5px 4px", borderRadius: 6, border: "1px solid #7f8fa644", background: "#fff", color: "#5a6b80", fontFamily: "'Cinzel',serif", fontSize: 14, textAlign: "center", marginTop: 3 }}
                      />
                    </div>
                    <div>
                      {/* REPLI — plafonné à 5 comme les autres coûts de main.
                          Une carte qui demande plus n'est de toute façon
                          jouable qu'avec une main pleine. */}
                      <label style={{ fontSize: 8, color: REPLI_TEINTE, letterSpacing: 1 }} title={tf('topdeck_cost_hint')}>{REPLI_GLYPHE} {tf('topdeck_label')}</label>
                      <input type="number" min={0} max={5} value={manualTopdeckCost} onChange={e => setManualTopdeckCost(Math.max(0, Math.min(5, parseInt(e.target.value) || 0)))}
                        style={{ width: "100%", padding: "5px 4px", borderRadius: 6, border: `1px solid ${REPLI_TEINTE}44`, background: "#fff", color: "#2b7f99", fontFamily: "'Cinzel',serif", fontSize: 14, textAlign: "center", marginTop: 3 }}
                      />
                    </div>
                    <div>
                      <label style={{ fontSize: 8, color: RETRAITE_TEINTE, letterSpacing: 1 }} title={tf('retreat_cost_hint')}>{RETRAITE_GLYPHE} {tf('retreat_label')}</label>
                      <input type="number" min={0} max={5} value={manualRetreatCost} onChange={e => setManualRetreatCost(Math.max(0, Math.min(5, parseInt(e.target.value) || 0)))}
                        style={{ width: "100%", padding: "5px 4px", borderRadius: 6, border: `1px solid ${RETRAITE_TEINTE}44`, background: "#fff", color: "#a85f1f", fontFamily: "'Cinzel',serif", fontSize: 14, textAlign: "center", marginTop: 3 }}
                      />
                    </div>
                    {/* ÉQUIPEMENT — réservé aux OBJETS, d'où la garde : sur une
                        unité ou un sort, le champ n'aurait aucun sens et la
                        sauvegarde écrit `null`. Plafonné à 10 comme le mana et
                        l'éveil, et non à 5 comme les coûts de main : c'est un
                        coût de MANA, pas une ponction de zone. */}
                    {type === "Objet" && (
                      <div>
                        <label style={{ fontSize: 8, color: OBJET_TEINTE, letterSpacing: 1 }} title={tf('equip_cost_hint')}>{OBJET_GLYPHE} {tf('equip_label')}</label>
                        <input type="number" min={0} max={10} value={manualEquipCost} onChange={e => setManualEquipCost(Math.max(0, Math.min(10, parseInt(e.target.value) || 0)))}
                          style={{ width: "100%", padding: "5px 4px", borderRadius: 6, border: `1px solid ${OBJET_TEINTE}44`, background: "#fff", color: OBJET_TEINTE, fontFamily: "'Cinzel',serif", fontSize: 14, textAlign: "center", marginTop: 3 }}
                        />
                      </div>
                    )}
                    <div>
                      {/* ÉVEIL — le seul de la grille qui ne s'AJOUTE pas au
                          mana : il le REMPLACE. Plafonné à 10 comme le mana,
                          et non à 5 comme les coûts de main : c'est un coût de
                          mana étalé dans le temps, pas une ponction de zone. */}
                      <label style={{ fontSize: 8, color: EVEIL_TEINTE, letterSpacing: 1 }} title={tf('eveil_cost_hint')}>{EVEIL_GLYPHE} {tf('eveil_label')}</label>
                      <input type="number" min={0} max={10} value={manualEveilCost} onChange={e => setManualEveilCost(Math.max(0, Math.min(10, parseInt(e.target.value) || 0)))}
                        style={{ width: "100%", padding: "5px 4px", borderRadius: 6, border: `1px solid ${EVEIL_TEINTE}44`, background: "#fff", color: "#a86a1e", fontFamily: "'Cinzel',serif", fontSize: 14, textAlign: "center", marginTop: 3 }}
                      />
                    </div>
                  </div>

                  {/* Spell Keywords + Composable Effects Builder */}
                  {!porteStats && (
                    <div style={{ border: "1px solid #9b59b633", borderRadius: 8, padding: 8, background: "#f9f0ff" }}>
                      <label style={{ fontSize: 9, color: "#9b59b6", letterSpacing: 1, fontWeight: 700 }}>{tf('spell_effects_label')}</label>

                      {/* Spell Keywords */}
                      <div style={{ marginTop: 5 }}>
                        <label style={{ fontSize: 8, color: "#666", letterSpacing: 1 }}>{tf('spell_keywords_label')}</label>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 3, marginTop: 3 }}>
                          {[...ALL_SPELL_KEYWORDS].sort((a, b) => (SPELL_KEYWORD_LABELS[a] ?? a).localeCompare(SPELL_KEYWORD_LABELS[b] ?? b, "fr")).map(kwId => {
                            const def = SPELL_KEYWORDS[kwId];
                            const active = spellKeywords.some(k => k.id === kwId);
                            return (
                              <button key={kwId} onClick={() => {
                                if (active) {
                                  setSpellKeywords(prev => prev.filter(k => k.id !== kwId));
                                } else {
                                  const init: SpellKeywordInstance = { id: kwId };
                                  if (def.params.includes("amount")) init.amount = 1;
                                  if (def.params.includes("attack")) init.attack = 1;
                                  if (def.params.includes("health")) init.health = 1;
                                  setSpellKeywords(prev => [...prev, init]);
                                }
                              }}
                                onMouseEnter={(e) => {
                                  const rect = e.currentTarget.getBoundingClientRect();
                                  setHoveredSpellKw({ id: kwId, rect });
                                }}
                                onMouseLeave={() => setHoveredSpellKw(null)}
                                style={{
                                  padding: "3px 7px", borderRadius: 5, cursor: "pointer", fontSize: 9,
                                  fontFamily: "'Cinzel',serif", fontWeight: active ? 700 : 400,
                                  background: active ? "#9b59b622" : "#fff",
                                  border: `1px solid ${active ? "#9b59b6" : "#e0e0e0"}`,
                                  color: active ? "#9b59b6" : "#999",
                                }}
                              ><span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 16, height: 16, borderRadius: 4, background: "#2a2a3a", verticalAlign: "middle", marginRight: 4, flexShrink: 0, overflow: "hidden" }}><KeywordIcon symbol={def.symbol || "✦"} size={10} keyword={`spell_${kwId}`} fill /></span>{def.label.replace(" X", "").replace(" +X/+Y", "")}</button>
                            );
                          })}
                        </div>

                        {/* Spell-keyword hover tooltip — même fenêtre stylée que
                            les capacités (créatures), thème violet des sorts. */}
                        {hoveredSpellKw && SPELL_KEYWORDS[hoveredSpellKw.id as keyof typeof SPELL_KEYWORDS] && (() => {
                          const def = SPELL_KEYWORDS[hoveredSpellKw.id as keyof typeof SPELL_KEYWORDS];
                          return (
                            <div style={{
                              position: "fixed",
                              left: Math.min(hoveredSpellKw.rect.left, window.innerWidth - 280),
                              top: hoveredSpellKw.rect.bottom + 6,
                              zIndex: 9999,
                              width: 260,
                              padding: "10px 12px",
                              background: "#1a1a2e",
                              border: "1px solid #9b59b666",
                              borderRadius: 8,
                              boxShadow: "0 4px 20px rgba(0,0,0,0.5), 0 0 8px rgba(155,89,182,0.2)",
                              pointerEvents: "none",
                            }}>
                              <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}>
                                <KeywordIcon symbol={def.symbol || "✦"} size={16} keyword={`spell_${hoveredSpellKw.id}`} />
                                <span style={{ fontSize: 13, color: "#c39bd8", fontWeight: 700, fontFamily: "'Cinzel',serif" }}>{def.label}</span>
                              </div>
                              <div style={{ fontSize: 12, color: "#ddd", lineHeight: 1.5, fontFamily: "'Crimson Text',serif" }}>
                                {def.desc}
                              </div>
                            </div>
                          );
                        })()}

                        {/* Inline params for active keywords */}
                        {spellKeywords.map((kw, idx) => {
                          const def = SPELL_KEYWORDS[kw.id];
                          // La ligne existe pour TOUT effet : elle porte au
                          // minimum la bascule Singulier (et la race d'Appel
                          // Suprême, sans paramètre X).
                          return (
                            <div key={kw.id} style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 4, alignItems: "center" }}>
                              <span style={{ fontSize: 9, color: "#9b59b6", fontWeight: 700, minWidth: 70, display: "inline-flex", alignItems: "center", gap: 3 }}><span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 16, height: 16, borderRadius: 4, background: "#2a2a3a", flexShrink: 0, overflow: "hidden" }}><KeywordIcon symbol={def.symbol || "✦"} size={10} keyword={`spell_${kw.id}`} fill /></span> {SPELL_KEYWORD_LABELS[kw.id].replace(" X", "").replace(" +X/+Y", "")}</span>
                              <button
                                type="button"
                                title={tf('singulier_toggle_title')}
                                onClick={() => setSpellKeywords(prev => prev.map((k, i) => i === idx ? { ...k, singulier: k.singulier ? undefined : true } : k))}
                                style={{ marginLeft: 3, width: 18, height: 18, borderRadius: 3, background: kw.singulier === true ? "#0D9488" : "transparent", border: "1px solid #0D9488", color: kw.singulier === true ? "#fff" : "#0D9488", fontSize: 9, fontWeight: 700, cursor: "pointer", padding: 0, lineHeight: 1, fontFamily: "'Cinzel',serif" }}
                              >S</button>
                              {/* RETARD X : l'effet part X tours après le lancement, cible choisie à ce moment-là. */}
                              <RetardSelect allowNone value={kw.delay} title={tf('retard_spell_title')}
                                onChange={n => setSpellKeywords(prev => prev.map((k, i) => i === idx ? { ...k, delay: n } : k))} />
                              {def.params.includes("amount") && (
                                <div>
                                  <label style={{ fontSize: 7, color: "#666" }}>X</label>
                                  <input type="number" min={1} max={20} value={kw.amount ?? (COUT_OPTIONNEL[kw.id] ? "" : 1)}
                                    placeholder={COUT_OPTIONNEL[kw.id] ? "∞" : undefined}
                                    title={COUT_OPTIONNEL[kw.id] ? tf('cost_optional_hint') : undefined}
                                    onChange={e => {
                                      // Coût optionnel vidé : n'importe quel coût (amount absent).
                                      const vide = e.target.value === "" && !!COUT_OPTIONNEL[kw.id];
                                      const val = vide ? undefined : Math.max(1, parseInt(e.target.value) || 1);
                                      setSpellKeywords(prev => prev.map((k, i) => i === idx ? { ...k, amount: val } : k));
                                    }}
                                    style={{ width: 40, padding: "2px 4px", borderRadius: 4, border: "1px solid #9b59b644", fontSize: 11, textAlign: "center", fontFamily: "'Cinzel',serif" }}
                                  />
                                  {COUT_OPTIONNEL[kw.id] && (
                                    <BoutonCoutLibre compact libre={kw.amount == null} label={tf('cost_any_label')} title={tf('cost_any_toggle')}
                                      onToggle={() => setSpellKeywords(prev => prev.map((k, i) => i === idx ? { ...k, amount: k.amount == null ? 1 : undefined } : k))} />
                                  )}
                                </div>
                              )}
                              {kw.id === "forge" && (
                                <PlancherAleatoireInput
                                  value={kw.minX} plafond={kw.amount || 20}
                                  title={tf('forge_min_hint')}
                                  onChange={v => setSpellKeywords(prev => prev.map((k, i) => i === idx ? { ...k, minX: v } : k))}
                                />
                              )}
                              {/* SÉLECTION AU HASARD (forme sort) : persistée dans
                                  spell_keywords[i].randomX. */}
                              {RANDOM_X_ABILITY_IDS.has(kw.id) && def.params.includes("amount") && (() => {
                                const plafond = kw.amount ?? 1;
                                const inerte = plafond < 2;
                                const actif = kw.randomX === true && !inerte;
                                return (
                                  <>
                                  <label
                                    title={inerte ? tf('random_needs_ceiling') : tf('random_hint_selection', { max: plafond })}
                                    style={{ display: "inline-flex", alignItems: "center", gap: 2, fontSize: 9, color: inerte ? "#ccc" : actif ? "#b3541e" : "#666", cursor: inerte ? "default" : "pointer", fontWeight: actif ? 700 : 400 }}
                                  >
                                    <input
                                      type="checkbox" disabled={inerte} checked={actif}
                                      onChange={e => setSpellKeywords(prev => prev.map((k, i) => i === idx ? { ...k, randomX: e.target.checked ? true : undefined, ...(e.target.checked ? {} : { minX: undefined }) } : k))}
                                    />
                                    ?
                                  </label>
                                  {actif && (
                                    <PlancherAleatoireInput
                                      value={kw.minX} plafond={plafond}
                                      title={tf('random_min_hint', { min: kw.minX ?? 1, max: plafond })}
                                      onChange={v => setSpellKeywords(prev => prev.map((k, i) => i === idx ? { ...k, minX: v } : k))}
                                    />
                                  )}
                                  </>
                                );
                              })()}
                              {def.params.includes("duration") && (
                                <DureeEmblemeInput value={kw.duration}
                                  onChange={n => setSpellKeywords(prev => prev.map((k, i) => i === idx ? { ...k, duration: n } : k))} />
                              )}
                              {/* Sans clan, l'action ne désigne aucune unité : l'emblème n'est pas posé. */}
                              {kw.id === "fierte_du_clan" && !clan && (
                                <div style={{ fontSize: 8, color: "#c0392b", marginTop: 2 }}>Sans clan sur la carte, cet effet ne fait rien.</div>
                              )}
                              {def.params.includes("attack") && (
                                <div>
                                  <label style={{ fontSize: 7, color: "#e74c3c" }}>ATK</label>
                                  <input type="number" min={0} max={20} value={kw.attack ?? 1}
                                    onChange={e => {
                                      const val = Math.max(0, parseInt(e.target.value) || 0);
                                      setSpellKeywords(prev => prev.map((k, i) => i === idx ? { ...k, attack: val } : k));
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
                                      setSpellKeywords(prev => prev.map((k, i) => i === idx ? { ...k, health: val } : k));
                                    }}
                                    style={{ width: 40, padding: "2px 4px", borderRadius: 4, border: "1px solid #f1c40f44", fontSize: 11, textAlign: "center", fontFamily: "'Cinzel',serif", color: "#f1c40f" }}
                                  />
                                  {kw.id === "dechainement" && <label title={tf('random_hint', { max: kw.health ?? 1 })} style={{ display: "inline-flex", alignItems: "center", gap: 2, fontSize: 9, color: kw.randomY === true ? "#b3541e" : "#666", cursor: "pointer", fontWeight: kw.randomY === true ? 700 : 400 }}><input type="checkbox" checked={kw.randomY === true} onChange={e => setSpellKeywords(prev => prev.map((k, i) => i === idx ? { ...k, randomY: e.target.checked ? true : undefined } : k))} />?</label>}
                                </div>
                              )}
                              {kw.id === "invocation_multiple" && (
                                <div style={{ fontSize: 8, color: "#9b59b6", marginTop: 2 }}>{tf('config_below_tokens')}</div>
                              )}
                              {kw.id === "invention" && (
                                <div style={{ flexBasis: "100%" }}>
                                  <MachinePartEditor value={kw} onChange={p => setSpellKeywords(prev => prev.map((k, i) => i === idx ? { ...k, ...p } : k))} />
                                </div>
                              )}
                              {kw.id === "appel_supreme" && (
                                <div style={{ flexBasis: "100%", marginTop: 2 }}>
                                  <label style={{ fontSize: 7, color: "#10b981", letterSpacing: 1, fontFamily: "'Cinzel',serif" }}>{tf('targeted_race')} {!kw.race && <span style={{ color: "#e74c3c" }}>· {tf('required')}</span>}</label>
                                  <select value={kw.race ?? ""} onChange={e => setSpellKeywords(prev => prev.map((k, i) => i === idx ? { ...k, race: e.target.value || undefined } : k))}
                                    style={{ display: "block", marginTop: 2, padding: "3px 6px", borderRadius: 5, border: "1px solid #10b98144", fontSize: 11, fontFamily: "'Cinzel',serif", background: "#fff" }}>
                                    <option value="">{tf('choose_race')}</option>
                                    {getAllRaces().sort().map(r => <option key={r} value={r}>{r}</option>)}
                                  </select>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {/* Invocations multiples (sort) : la liste des coûts se saisit
                          ICI, à côté du mot-clé qui vient d'être coché — c'est le
                          seul endroit où l'auteur voit sa sélection depuis l'onglet
                          ⚒ Forge. La ligne curée de l'onglet Capacités édite la
                          même donnée (spell_keywords[i].costs). */}
                      {spellKeywords.some(k => k.id === "invocations_multiples") && (
                        <div style={{ marginTop: 6 }}>
                          <CostListEditor
                            value={spellKeywords.find(k => k.id === "invocations_multiples")?.costs ?? []}
                            onChange={(costs) => setSpellKeywords(prev => prev.map(k => k.id === "invocations_multiples" ? { ...k, costs } : k))}
                            race={spellKeywords.find(k => k.id === "invocations_multiples")?.race ?? ""}
                            faction={spellKeywords.find(k => k.id === "invocations_multiples")?.faction ?? ""}
                            onRestrictChange={(r) => setSpellKeywords(prev => prev.map(k => k.id === "invocations_multiples" ? { ...k, race: r.race, faction: r.faction } : k))}
                          />
                        </div>
                      )}

                      {/* Compagnons (sort) : les cartes liées se choisissent ici,
                          sur l'instance de spell_keywords — même donnée que le
                          moteur lit à la résolution (linkedCardIds). */}
                      {spellKeywords.some(k => k.id === "compagnons") && (
                        <div style={{ marginTop: 6 }}>
                          <LinkedCardsPicker
                            value={spellKeywords.find(k => k.id === "compagnons")?.linkedCardIds ?? []}
                            onChange={(linked) => setSpellKeywords(prev => prev.map(k => k.id === "compagnons" ? { ...k, linkedCardIds: linked } : k))}
                            accent="#9b59b6"
                          />
                        </div>
                      )}
                      {/* Tuteur (sort) : même annexe, les cartes arrivent en main. */}
                      {spellKeywords.some(k => k.id === "tuteur") && (
                        <div style={{ marginTop: 6 }}>
                          <LinkedCardsPicker
                            title="🎓 Tuteur — cartes ajoutées en main"
                            value={spellKeywords.find(k => k.id === "tuteur")?.linkedCardIds ?? []}
                            onChange={(linked) => setSpellKeywords(prev => prev.map(k => k.id === "tuteur" ? { ...k, linkedCardIds: linked } : k))}
                            accent="#9b59b6"
                          />
                        </div>
                      )}

                      {/* Token list for invocation_multiple spell keyword */}
                      {spellKeywords.some(k => k.id === "invocation_multiple") && (
                        <div style={{ marginTop: 6, border: "1px solid #9b59b633", borderRadius: 6, padding: 8, background: "#f0e8ff" }}>
                          <label style={{ fontSize: 8, color: "#9b59b6", letterSpacing: 1, fontWeight: 700 }}>{tf('tokens_to_summon')}</label>
                          {convocationTokens.map((tok, idx) => {
                            const tmpl = tokenTemplates.find(t => t.id === tok.token_id);
                            return (
                              <div key={idx} style={{ marginTop: 6, padding: 6, borderRadius: 5, background: "#fff", border: "1px solid #9b59b622" }}>
                                <TokenCascadePicker
                                  value={tok.token_id ?? null}
                                  onChange={(newId) => setConvocationTokens(prev => prev.map((t, i) => i === idx ? { ...t, token_id: newId ?? 0 } : t))}
                                  tokens={tokenTemplates}
                                  compact
                                />
                                <div style={{ display: "flex", gap: 6, alignItems: "center", marginTop: 4 }}>
                                  <span style={{ fontSize: 8, color: "#999", letterSpacing: 1 }}>{tf('override_label')}</span>
                                  <input type="number" min={0} max={20}
                                    value={tok.attack ?? ""}
                                    placeholder={tmpl ? String(tmpl.attack) : "ATK"}
                                    onChange={e => setConvocationTokens(prev => prev.map((t, i) => i === idx ? { ...t, attack: e.target.value ? Math.max(0, parseInt(e.target.value)) : undefined } : t))}
                                    style={{ width: 36, padding: "2px", borderRadius: 4, border: "1px solid #e74c3c44", fontSize: 10, textAlign: "center", color: "#e74c3c", fontFamily: "'Cinzel',serif" }} title={tf('atk_override')} />
                                  <span style={{ fontSize: 8, color: "#999" }}>/</span>
                                  <input type="number" min={1} max={20}
                                    value={tok.health ?? ""}
                                    placeholder={tmpl ? String(tmpl.health) : "DEF"}
                                    onChange={e => setConvocationTokens(prev => prev.map((t, i) => i === idx ? { ...t, health: e.target.value ? Math.max(1, parseInt(e.target.value)) : undefined } : t))}
                                    style={{ width: 36, padding: "2px", borderRadius: 4, border: "1px solid #f1c40f44", fontSize: 10, textAlign: "center", color: "#f1c40f", fontFamily: "'Cinzel',serif" }} title={tf('def_override')} />
                                  <button onClick={() => setConvocationTokens(prev => prev.filter((_, i) => i !== idx))}
                                    style={{ marginLeft: "auto", padding: "1px 7px", borderRadius: 3, border: "1px solid #f5a3a3", background: "#fde8e8", color: "#e74c3c", fontSize: 9, cursor: "pointer" }}>×</button>
                                </div>
                              </div>
                            );
                          })}
                          <button onClick={() => setConvocationTokens(prev => [...prev, { token_id: 0 }])}
                            style={{ marginTop: 6, padding: "3px 10px", borderRadius: 4, border: "1px solid #9b59b644", background: "#fff", color: "#9b59b6", fontSize: 9, cursor: "pointer", fontFamily: "'Cinzel',serif" }}>
                            {tf('add_token')}
                          </button>
                        </div>
                      )}

                      {/* Composable Effects (JSON editor for now — full tree builder in future iteration) */}
                      <div style={{ marginTop: 8 }}>
                        <details>
                          <summary style={{ fontSize: 8, color: "#666", letterSpacing: 1, cursor: "pointer" }}>{tf('composable_effects_advanced')}</summary>
                          <textarea
                            value={spellEffectsData ? JSON.stringify(spellEffectsData, null, 2) : ""}
                            placeholder='{"targets":[{"slot":"target_0","type":"enemy_creature"}],"effects":[{"type":"deal_damage","target_slot":"target_0","amount":2}]}'
                            onChange={e => {
                              const val = e.target.value.trim();
                              if (!val) { setSpellEffectsData(null); return; }
                              try {
                                const parsed = JSON.parse(val);
                                setSpellEffectsData(parsed);
                              } catch {
                                // Invalid JSON — don't update
                              }
                            }}
                            style={{
                              width: "100%", minHeight: 80, marginTop: 4, padding: 6,
                              borderRadius: 5, border: "1px solid #9b59b644", background: "#fff",
                              fontFamily: "monospace", fontSize: 9, color: "#333", resize: "vertical",
                            }}
                          />
                          <div style={{ fontSize: 7, color: "#999", marginTop: 2 }}>
                            {tf('json_hint')}
                          </div>
                        </details>
                      </div>
                    </div>
                  )}

                  {/* Budget */}
                  <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 9 }}>
                    <div style={{ flex: 1, height: 4, background: "#e8e8e8", borderRadius: 2, overflow: "hidden" }}>
                      <div style={{ height: "100%", borderRadius: 2, background: budgetColor, width: `${Math.min(120, budgetRatio * 100)}%`, transition: "width 0.2s" }} />
                    </div>
                    <span style={{ color: budgetColor, fontWeight: 700, fontFamily: "'Cinzel',serif" }}>{manualBudgetUsed}/{manualBudgetTotal}</span>
                  </div>
                  {manualCostCredit < 0 && (
                    <div
                      style={{ fontSize: 8, color: "#27ae60", marginTop: -2 }}
                      title={tf('cost_credit_title')}
                    >
                      {tf('cost_credit', { points: manualCostCredit })}
                    </div>
                  )}
                  <BudgetDetail score={scoreForge} />

                  {/* Capacités */}
                  <div style={{ position: "relative" }}>
                    {porteStats ? (
                      <label style={{ fontSize: 9, color: "#666", letterSpacing: 1 }}>{tf('abilities_count', { count: manualKeywords.length })}</label>
                    ) : (
                      // ACTION : ces capacités sont CONFÉRÉES aux créatures.
                      // Repliées par défaut pour ne pas les confondre avec les
                      // capacités de l'action elle-même ; le compteur dit si la
                      // liste contient déjà quelque chose.
                      <button
                        type="button"
                        onClick={() => setConfereesOuvertes(o => !o)}
                        aria-expanded={confereesOuvertes}
                        style={{ display: "block", width: "100%", textAlign: "left", background: "none", border: "none", padding: 0, cursor: "pointer", fontSize: 9, color: "#27ae60", fontWeight: 600, letterSpacing: 1 }}
                      >
                        {confereesOuvertes ? "▾" : "▸"} {tf('conferred_abilities_toggle', { count: manualKeywords.length })}
                        {confereesOuvertes && (
                          <span style={{ fontWeight: 400, marginLeft: 6, letterSpacing: 0 }}>— {tf('conferred_abilities_hint')}</span>
                        )}
                      </button>
                    )}
                    {(porteStats || confereesOuvertes) && (
                    <input
                type="search" value={rechercheKw} onChange={e => setRechercheKw(e.target.value)}
                placeholder="🔍 Rechercher une capacité…"
                style={{ width: "100%", boxSizing: "border-box", margin: "4px 0", padding: "4px 8px", borderRadius: 5, border: "1px solid #ddd", fontSize: 10 }}
              />
                    )}
                    {(porteStats || confereesOuvertes) && (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 3, marginTop: 4 }}>
                      {/* Les capacités cochées restent visibles, quelle que soit la recherche. */}
                      {availableManualKeywords.filter(([id]) => manualKeywords.includes(id) || correspondRecherche(rechercheKw, id, FORGE_TO_GAME_KEYWORD[id])).map(([id, kw]) => {
                        const selected = manualKeywords.includes(id);
                        const isScalable = kw.scalable;
                        // On a spell, a selected conferred keyword is tinted green
                        // when it grants to all allies, faction-colored otherwise.
                        const grantAll = !porteStats && selected && keywordGrantScope[id] === "all_allies";
                        const selColor = grantAll ? "#27ae60" : fac.color;
                        // Le X vit sur la puce, sauf quand un panneau dédié ou
                        // générique le porte déjà : la puce reste alors ronde.
                        const coupleGenerique = isCoupleXYGenerique(id);
                        const xSurPuce = isScalable && selected && !XY_LABELS_X_DANS_PANNEAU.has(id) && !coupleGenerique;
                        return (
                          <div key={id} style={{ display: "inline-flex", alignItems: "center", gap: 2, position: "relative", flexWrap: "wrap", maxWidth: "100%" }}
                            onMouseEnter={e => {
                              const rect = e.currentTarget.getBoundingClientRect();
                              setHoveredKw({ id, rect });
                            }}
                            onMouseLeave={() => setHoveredKw(null)}
                          >
                            <button onClick={() => {
                              setManualKeywords(prev => selected ? prev.filter(k => k !== id) : [...prev, id]);
                              if (selected && isScalable) {
                                setKeywordXValues(prev => { const next = { ...prev }; delete next[id]; return next; });
                              } else if (!selected && isScalable) {
                                setKeywordXValues(prev => ({ ...prev, [id]: 1 }));
                              }
                              // Second membre des couples génériques : posé/retiré
                              // avec la capacité, pour ne pas traîner la valeur
                              // d'une capacité désélectionnée jusqu'à la sauvegarde.
                              if (coupleGenerique) {
                                setKeywordYValues(prev => {
                                  const next = { ...prev };
                                  if (selected) delete next[id]; else next[id] = 1;
                                  return next;
                                });
                              }
                              if (selected) {
                                setKeywordGrantScope(prev => { const next = { ...prev }; delete next[id]; return next; });
                                setKeywordTargetScope(prev => { const next = { ...prev }; delete next[id]; return next; });
                                setKeywordRecipient(prev => { const next = { ...prev }; delete next[id]; return next; });
                                setKeywordSingulier(prev => { const next = { ...prev }; delete next[id]; return next; });
                                setKeywordRandomX(prev => { const next = { ...prev }; delete next[id]; return next; });
                                setKeywordMinX(prev => { const next = { ...prev }; delete next[id]; return next; });
                              }
                            }}
                              style={{
                                padding: "3px 7px", borderRadius: xSurPuce ? "5px 0 0 5px" : 5, cursor: "pointer",
                                background: selected ? `${selColor}22` : "#fff",
                                border: `1px solid ${selected ? selColor : "#e0e0e0"}`,
                                color: selected ? selColor : "#999",
                                fontSize: 9, fontFamily: "'Cinzel',serif", fontWeight: selected ? 700 : 400,
                                transition: "all 0.15s",
                              }}>{id.replace(/ X$/, "")}{isScalable && !selected && / X$/.test(id) ? " X" : ""}</button>
                            {/* X sur la puce, SAUF pour les couples dont le
                                panneau plus bas porte déjà le X (sinon deux
                                champs pour la même valeur). */}
                            {xSurPuce && (
                              <input
                                type="number" min={1} max={10}
                                value={keywordXValues[id] ?? (coutOpt(id) ? "" : 1)}
                                placeholder={coutOpt(id) ? "∞" : undefined}
                                title={coutOpt(id) ? tf('cost_optional_hint') : undefined}
                                onChange={e => setX(id, e.target.value)}
                                style={{
                                  width: 32, padding: "3px 4px", borderRadius: "0 5px 5px 0",
                                  border: `1px solid ${fac.color}`, borderLeft: "none",
                                  background: `${fac.color}11`, color: fac.color,
                                  fontSize: 10, fontFamily: "'Cinzel',serif", fontWeight: 700,
                                  textAlign: "center", outline: "none",
                                }}
                              />
                            )}
                            {xSurPuce && coutOpt(id) && (
                              <span style={{ marginLeft: 3 }}>
                                <BoutonCoutLibre compact libre={keywordXValues[id] == null} label={tf('cost_any_label')} title={tf('cost_any_toggle')}
                                  onToggle={() => basculerCoutLibre(id)} />
                              </span>
                            )}
                            {/* SÉLECTION AU HASARD : le X devient un plafond tiré
                                entre 1 et lui. Même case « ? » que les amplitudes
                                composées ; inerte sous 2. */}
                            {xSurPuce && RANDOM_X_ABILITY_IDS.has(FORGE_TO_GAME_KEYWORD[id] ?? "") && (() => {
                              const plafond = keywordXValues[id] ?? 1;
                              const inerte = plafond < 2;
                              const actif = keywordRandomX[id] === true && !inerte;
                              return (
                                <>
                                <label
                                  title={inerte ? tf('random_needs_ceiling') : tf('random_hint_selection', { max: plafond })}
                                  style={{ marginLeft: 3, display: "inline-flex", alignItems: "center", gap: 2, fontSize: 9, color: inerte ? "#ccc" : actif ? "#b3541e" : "#666", cursor: inerte ? "default" : "pointer", fontWeight: actif ? 700 : 400 }}
                                >
                                  <input
                                    type="checkbox" disabled={inerte} checked={actif}
                                    onChange={e => setKeywordRandomX(prev => { const n = { ...prev }; if (e.target.checked) n[id] = true; else delete n[id]; return n; })}
                                  />
                                  ?
                                </label>
                                {actif && (
                                  <PlancherAleatoireInput
                                    value={keywordMinX[id]} plafond={plafond}
                                    title={tf('random_min_hint', { min: keywordMinX[id] ?? 1, max: plafond })}
                                    onChange={v => setKeywordMinX(prev => { const n = { ...prev }; if (v) n[id] = v; else delete n[id]; return n; })}
                                  />
                                )}
                                </>
                              );
                            })()}
                            {/* Forge X : borne basse A du coût de l'objet forgé, sans « ? ». */}
                            {selected && FORGE_TO_GAME_KEYWORD[id] === "forge" && (
                              <span style={{ marginLeft: 3 }}>
                                <PlancherAleatoireInput
                                  value={keywordMinX[id]} plafond={keywordXValues[id] || 20}
                                  title={tf('forge_min_hint')}
                                  onChange={v => setKeywordMinX(prev => { const n = { ...prev }; if (v) n[id] = v; else delete n[id]; return n; })}
                                />
                              </span>
                            )}
                            {/* SINGULIER — condition ajoutée au déclencheur, pour
                                TOUTE capacité (un passif comme « Provocation
                                (Singulier) » y a droit). Turquoise réservé. */}
                            {selected && (
                              <button
                                type="button"
                                title={tf('singulier_toggle_title')}
                                onClick={() => setKeywordSingulier(prev => { const next = { ...prev }; if (next[id]) delete next[id]; else next[id] = true; return next; })}
                                style={{ marginLeft: 3, width: 18, height: 18, borderRadius: 3, background: keywordSingulier[id] ? "#0D9488" : "transparent", border: "1px solid #0D9488", color: keywordSingulier[id] ? "#fff" : "#0D9488", fontSize: 9, fontWeight: 700, cursor: "pointer", padding: 0, lineHeight: 1, fontFamily: "'Cinzel',serif" }}
                              >S</button>
                            )}
                            {/* Trigger-mode picker for curated keywords —
                                Play (default) / Death (red) / Tap (yellow).
                                Only renders when the keyword is selected
                                and present in CURATED_KEYWORD_MODES. */}
                            {selected && CURATED_KEYWORD_MODES[id] && (
                              <div style={{ display: "inline-flex", gap: 2, marginLeft: 4 }}>
                                {(["play", "death", "tap", "return", "end_of_turn", "start_of_turn", "attack", "draw", "low_hp", "wound", "delay"] as const).map(mode => {
                                  const allowed = mode === "play" || CURATED_KEYWORD_MODES[id].has(mode);
                                  const active = mode === "play" ? !keywordModes[id] : keywordModes[id] === mode;
                                  // attack = #E735F6 : la couleur RÉELLE de l'icône en jeu
                                  // (keywordModeColor) — l'ancien #9b59b6 violet prêtait à
                                  // confusion avec le nouveau mode low_hp (#8B5CF6).
                                  const color = mode === "play" ? fac.color : mode === "death" ? "#a83232" : mode === "tap" ? "#F68D09" : mode === "return" ? "#3a7dd4" : mode === "attack" ? "#E735F6" : mode === "draw" ? "#17b6c4" : mode === "low_hp" ? "#8B5CF6" : mode === "wound" ? "#B6E62E" : mode === "start_of_turn" ? "#A9B8CC" : mode === "delay" ? "#D4A373" : "#2faa3f";
                                  const label = mode === "play" ? "⚡" : mode === "death" ? "💀" : mode === "tap" ? "⟲" : mode === "return" ? "↩" : mode === "attack" ? "⚔" : mode === "draw" ? "📥" : mode === "low_hp" ? "🩸" : mode === "wound" ? "🩹" : mode === "start_of_turn" ? "🌅" : mode === "delay" ? "⏳" : "⌛";
                                  return (
                                    <button
                                      key={mode}
                                      disabled={!allowed}
                                      onClick={() => {
                                        setKeywordModes(prev => {
                                          const next = { ...prev };
                                          if (mode === "play") delete next[id];
                                          else next[id] = mode;
                                          return next;
                                        });
                                      }}
                                      title={mode === "play" ? tf('mode_title_play') : mode === "death" ? tf('mode_title_death') : mode === "tap" ? tf('mode_title_tap') : mode === "return" ? tf('mode_title_return') : mode === "attack" ? tf('mode_title_attack') : mode === "draw" ? tf('mode_title_draw') : mode === "low_hp" ? tf('mode_title_low_hp') : mode === "wound" ? tf('mode_title_wound') : mode === "start_of_turn" ? tf('mode_title_start_of_turn') : mode === "delay" ? tf('mode_title_delay') : tf('mode_title_end_of_turn')}
                                      style={{
                                        width: 18, height: 18, borderRadius: 3,
                                        background: active ? color : "transparent",
                                        border: `1px solid ${allowed ? color : "#ddd"}`,
                                        color: active ? "#fff" : (allowed ? color : "#ccc"),
                                        fontSize: 9, fontWeight: 700, cursor: allowed ? "pointer" : "not-allowed",
                                        padding: 0, lineHeight: 1,
                                        opacity: allowed ? 1 : 0.4,
                                      }}
                                    >{label}</button>
                                  );
                                })}
                                {keywordModes[id] === "delay" && (
                                  <RetardSelect value={keywordDelay[id] ?? 1} title={tf('retard_turns_title')}
                                    onChange={n => setKeywordDelay(prev => ({ ...prev, [id]: n ?? 1 }))} />
                                )}
                              </div>
                            )}
                            {/* Grant-scope picker — spells only. ◯ = créature
                                ciblée (blanc), ⦿ = toutes les unités alliées
                                (vert). Drives the green/white icon on the card. */}
                            {/* Déclencheur que la capacité conférée prendra CHEZ
                                L'UNITÉ qui la reçoit — actions seulement, et
                                seulement si la capacité en accepte plusieurs. */}
                            {selected && !porteStats && grantModesFor(FORGE_TO_GAME_KEYWORD[id] ?? "").length > 0 && (
                              <select
                                value={keywordGrantMode[id] ?? ""}
                                title={tf('grant_mode_title')}
                                onChange={(e) => setKeywordGrantMode(prev => {
                                  const next = { ...prev };
                                  if (e.target.value) next[id] = e.target.value as KeywordMode; else delete next[id];
                                  return next;
                                })}
                                style={{ marginLeft: 4, fontSize: 9, padding: "1px 3px", borderRadius: 3, border: `1px solid ${keywordGrantMode[id] ? "#27ae60" : "#bbb"}`, background: "#fff", color: "#333", maxWidth: 130 }}
                              >
                                <option value="">{tf('grant_mode_none')}</option>
                                {grantModesFor(FORGE_TO_GAME_KEYWORD[id] ?? "").map((m) => <option key={m} value={m}>{LIBELLE_MODE_DON[m] ?? m}</option>)}
                              </select>
                            )}
                            {selected && !porteStats && (
                              <div style={{ display: "inline-flex", gap: 2, marginLeft: 4 }}>
                                {([["target", "◯", "#888", tf('grant_scope_target')], ["all_allies", "⦿", "#27ae60", tf('grant_scope_all_allies')]] as const).map(([val, sym, color, title]) => {
                                  const activeScope = (keywordGrantScope[id] === "all_allies" ? "all_allies" : "target") === val;
                                  return (
                                    <button
                                      key={val}
                                      title={title}
                                      onClick={() => setKeywordGrantScope(prev => {
                                        const next = { ...prev };
                                        if (val === "all_allies") next[id] = "all_allies"; else delete next[id];
                                        return next;
                                      })}
                                      style={{
                                        width: 18, height: 18, borderRadius: 3,
                                        background: activeScope ? color : "transparent",
                                        border: `1px solid ${color}`,
                                        color: activeScope ? "#fff" : color,
                                        fontSize: 10, fontWeight: 700, cursor: "pointer",
                                        padding: 0, lineHeight: 1,
                                      }}
                                    >{sym}</button>
                                  );
                                })}
                              </div>
                            )}
                            {/* Portée « toutes » — unités, capacités ciblées seulement
                                (cf. lib/game/target-scope.ts). Peint le « A ». */}
                            {/* Renforcement / Discipline : une autre (défaut) / elle-même / toutes les autres. */}
                            {selected && porteStats && BONUS_BENEFICIAIRE_FORGE.has(FORGE_TO_GAME_KEYWORD[id] ?? "") && (
                              <span style={{ marginLeft: 4 }}>
                                <RecipientButtons
                                  options={creatureScopes(FORGE_TO_GAME_KEYWORD[id] ?? "")}
                                  value={porteeValide(keywordTargetScope[id], creatureScopes(FORGE_TO_GAME_KEYWORD[id] ?? "")) ?? (keywordRecipient[id] === "self" ? "self" : "target")}
                                  onChange={(v) => {
                                    setKeywordTargetScope(prev => { const next = { ...prev }; if (v !== "self" && v !== "target") next[id] = v; else delete next[id]; return next; });
                                    setKeywordRecipient(prev => { const next = { ...prev }; if (v === "self") next[id] = "self"; else delete next[id]; return next; });
                                  }}
                                  tr={tf}
                                />
                              </span>
                            )}
                            {/* Positionnement : la place exigée. */}
                            {selected && (porteStats || type === "Action") && FORGE_TO_GAME_KEYWORD[id] === "positionnement" && (
                              <span style={{ marginLeft: 4 }}>
                                <PositionButtons
                                  value={positionValide(keywordPosition[id])}
                                  onChange={(v) => setKeywordPosition(prev => ({ ...prev, [id]: v }))}
                                />
                              </span>
                            )}
                            {/* Auras conditionnelles : elle-même (défaut, « S ») ou toutes les autres alliées (« A »). */}
                            {selected && porteStats && AURA_SOI_OU_TOUTES.has(FORGE_TO_GAME_KEYWORD[id] ?? "") && (
                              <span style={{ marginLeft: 4 }}>
                                <RecipientButtons
                                  sansCible
                                  options={creatureScopes(FORGE_TO_GAME_KEYWORD[id] ?? "")}
                                  value={porteeValide(keywordTargetScope[id], creatureScopes(FORGE_TO_GAME_KEYWORD[id] ?? "")) ?? "self"}
                                  onChange={(v) => setKeywordTargetScope(prev => { const next = { ...prev }; if (v !== "self" && v !== "target") next[id] = v; else delete next[id]; return next; })}
                                  tr={tf}
                                />
                              </span>
                            )}
                            {selected && porteStats && !BONUS_BENEFICIAIRE_FORGE.has(FORGE_TO_GAME_KEYWORD[id] ?? "") && !AURA_SOI_OU_TOUTES.has(FORGE_TO_GAME_KEYWORD[id] ?? "") && creatureScopes(FORGE_TO_GAME_KEYWORD[id] ?? "").length > 0 && (
                              <span style={{ marginLeft: 4 }}>
                                <ScopeButtons
                                  value={porteeValide(keywordTargetScope[id], creatureScopes(FORGE_TO_GAME_KEYWORD[id] ?? ""))}
                                  options={creatureScopes(FORGE_TO_GAME_KEYWORD[id] ?? "")}
                                  onChange={(v) => setKeywordTargetScope(prev => {
                                    const next = { ...prev };
                                    if (v) next[id] = v; else delete next[id];
                                    return next;
                                  })}
                                  tr={tf}
                                />
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                    )}
                    {/* Convocation token selector — partagé entre Convocation X
                        (créature, X scaling), Convocation (créature, sans X) et
                        Convocation (sort, sans X). Champ FK unique : convocation_token_id. */}
                    {(
                      manualKeywords.includes("Convocation X") ||
                      manualKeywords.includes("Convocation") ||
                      spellKeywords.some((k) => k.id === "convocation_simple")
                    ) && (
                      <div style={{ marginTop: 6, padding: 6, borderRadius: 6, border: `1px solid ${convocationTokenId ? "#f1c40f44" : "#e74c3c"}`, background: "#fffdf3" }}>
                        <div style={{ fontSize: 8, color: "#f1c40f", letterSpacing: 1, fontWeight: 700, marginBottom: 4 }}>
                          {tf('token_to_summon')} {!convocationTokenId && <span style={{ color: "#e74c3c", marginLeft: 4 }}>· {tf('required_caps')}</span>}
                        </div>
                        <TokenCascadePicker
                          value={convocationTokenId}
                          onChange={setConvocationTokenId}
                          tokens={tokenTemplates}
                          compact
                        />
                      </div>
                    )}
                    {/* Lycanthropie token selector */}
                    {manualKeywords.includes("Lycanthropie X") && (
                      <div style={{ marginTop: 6, padding: 6, borderRadius: 6, border: `1px solid ${lycanthropieTokenId ? "#8b5cf644" : "#e74c3c"}`, background: "#faf5ff" }}>
                        <div style={{ fontSize: 8, color: "#8b5cf6", letterSpacing: 1, fontWeight: 700, marginBottom: 4 }}>
                          🐺 {tf('transformation_token')} {!lycanthropieTokenId && <span style={{ color: "#e74c3c", marginLeft: 4 }}>· {tf('required_caps')}</span>}
                        </div>
                        <TokenCascadePicker
                          value={lycanthropieTokenId}
                          onChange={setLycanthropieTokenId}
                          tokens={tokenTemplates}
                          compact
                        />
                      </div>
                    )}
                    {/* Entraide — race targeted by the cost reduction */}
                    {manualKeywords.includes("Entraide (Race)") && (
                      <div style={{ marginTop: 6, padding: 6, borderRadius: 6, border: `1px solid ${entraideRace ? "#10b98144" : "#e74c3c"}`, background: "#f0fdf4" }}>
                        <div style={{ fontSize: 8, color: "#10b981", letterSpacing: 1, fontWeight: 700, marginBottom: 4 }}>
                          🤝 {tf('target_race_label')} {!entraideRace && <span style={{ color: "#e74c3c", marginLeft: 4 }}>· {tf('required_caps_f')}</span>}
                        </div>
                        <select value={entraideRace} onChange={e => setEntraideRace(e.target.value)}
                          style={{ width: "100%", padding: "4px 8px", borderRadius: 5, border: "1px solid #10b98144", fontSize: 10, fontFamily: "'Cinzel',serif", background: "#fff" }}>
                          <option value="">{tf('choose_race')}</option>
                          {getAllRaces().sort().map(r => (
                            <option key={r} value={r}>{r}</option>
                          ))}
                        </select>
                      </div>
                    )}
                    {/* Affaiblissement — -PV (Y) dédié (le -ATK = la valeur X) */}
                    {manualKeywords.includes("Affaiblissement -X/-Y") && (
                      <div style={{ marginTop: 6, padding: 6, borderRadius: 6, border: "1px solid #f5cfcf", background: "#fff0f0" }}>
                        <div style={{ fontSize: 8, color: "#992c2c", letterSpacing: 1, fontWeight: 700, marginBottom: 4 }}>🔻 AFFAIBLISSEMENT</div>
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <span style={{ fontSize: 9, color: "#c0392b" }}>-PV (Y)</span>
                          <input type="number" min={0} max={20} value={afY}
                            onChange={e => setAfY(Math.max(0, parseInt(e.target.value) || 0))}
                            style={{ width: 44, padding: "2px 6px", borderRadius: 4, border: "1px solid #f5cfcf", fontSize: 10, textAlign: "center", fontFamily: "'Cinzel',serif" }}
                          />
                          <span style={{ fontSize: 8, color: "#888" }}>{tf('neg_atk_is_x')}</span>
                        </div>
                      </div>
                    )}
                    {/* Renforcement (créature, self-buff) — +ATK (X) et +PV (Y) réglables séparément */}
                    {manualKeywords.includes("Renforcement +X/+Y") && (
                      <div style={{ marginTop: 6, padding: 6, borderRadius: 6, border: "1px solid #cfe8d4", background: "#f0fff4" }}>
                        <div style={{ fontSize: 8, color: "#1e7d3b", letterSpacing: 1, fontWeight: 700, marginBottom: 4 }}>⬆️ RENFORCEMENT (SUR SOI)</div>
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <span style={{ fontSize: 9, color: "#27ae60" }}>+ATK (X)</span>
                          <input type="number" min={0} max={20} value={keywordXValues["Renforcement +X/+Y"] ?? 1}
                            onChange={e => setKeywordXValues(prev => ({ ...prev, ["Renforcement +X/+Y"]: Math.max(0, Math.min(20, parseInt(e.target.value) || 0)) }))}
                            style={{ width: 44, padding: "2px 6px", borderRadius: 4, border: "1px solid #cfe8d4", fontSize: 10, textAlign: "center", fontFamily: "'Cinzel',serif" }}
                          />
                          <span style={{ fontSize: 9, color: "#27ae60" }}>+PV (Y)</span>
                          <input type="number" min={0} max={20} value={rfY}
                            onChange={e => setRfY(Math.max(0, parseInt(e.target.value) || 0))}
                            style={{ width: 44, padding: "2px 6px", borderRadius: 4, border: "1px solid #cfe8d4", fontSize: 10, textAlign: "center", fontFamily: "'Cinzel',serif" }}
                          />
                        </div>
                      </div>
                    )}
                    {/* Gloire — +ATK (X) et +PV (Y) gagnés à chaque survie en combat */}
                    {manualKeywords.includes("Gloire +X/+Y") && (
                      <div style={{ marginTop: 6, padding: 6, borderRadius: 6, border: "1px solid #f0d9a8", background: "#fffaf0" }}>
                        <div style={{ fontSize: 8, color: "#a67c11", letterSpacing: 1, fontWeight: 700, marginBottom: 4 }}>🏅 GLOIRE (SURVIE AU COMBAT)</div>
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <span style={{ fontSize: 9, color: "#b8860b" }}>+ATK (X)</span>
                          <input type="number" min={0} max={20} value={keywordXValues["Gloire +X/+Y"] ?? 1}
                            onChange={e => setKeywordXValues(prev => ({ ...prev, ["Gloire +X/+Y"]: Math.max(0, Math.min(20, parseInt(e.target.value) || 0)) }))}
                            style={{ width: 44, padding: "2px 6px", borderRadius: 4, border: "1px solid #f0d9a8", fontSize: 10, textAlign: "center", fontFamily: "'Cinzel',serif" }}
                          />
                          <span style={{ fontSize: 9, color: "#b8860b" }}>+PV (Y)</span>
                          <input type="number" min={0} max={20} value={glY}
                            onChange={e => setGlY(Math.max(0, parseInt(e.target.value) || 0))}
                            style={{ width: 44, padding: "2px 6px", borderRadius: 4, border: "1px solid #f0d9a8", fontSize: 10, textAlign: "center", fontFamily: "'Cinzel',serif" }}
                          />
                        </div>
                      </div>
                    )}
                    {/* Force des ancêtres — +ATK (X) / +PV (Y) tant que le cimetière compte ≥7 créatures */}
                    {manualKeywords.includes("Force des ancêtres +X/+Y") && (
                      <div style={{ marginTop: 6, padding: 6, borderRadius: 6, border: "1px solid #d9cfe8", background: "#f8f4ff" }}>
                        <div style={{ fontSize: 8, color: "#6b4fa0", letterSpacing: 1, fontWeight: 700, marginBottom: 4 }}>🪬 FORCE DES ANCÊTRES {tf('fda_condition')}</div>
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <span style={{ fontSize: 9, color: "#6b4fa0" }}>+ATK (X)</span>
                          <input type="number" min={0} max={20} value={keywordXValues["Force des ancêtres +X/+Y"] ?? 1}
                            onChange={e => setKeywordXValues(prev => ({ ...prev, ["Force des ancêtres +X/+Y"]: Math.max(0, Math.min(20, parseInt(e.target.value) || 0)) }))}
                            style={{ width: 44, padding: "2px 6px", borderRadius: 4, border: "1px solid #d9cfe8", fontSize: 10, textAlign: "center", fontFamily: "'Cinzel',serif" }}
                          />
                          <span style={{ fontSize: 9, color: "#6b4fa0" }}>+PV (Y)</span>
                          <input type="number" min={0} max={20} value={fdaY}
                            onChange={e => setFdaY(Math.max(0, parseInt(e.target.value) || 0))}
                            style={{ width: 44, padding: "2px 6px", borderRadius: 4, border: "1px solid #d9cfe8", fontSize: 10, textAlign: "center", fontFamily: "'Cinzel',serif" }}
                          />
                        </div>
                      </div>
                    )}
                    {/* Couples +X/+Y sans champ dédié (Seuil Sacrificiel, Pureté,
                        et toute paire ajoutée au registre ensuite). Panneau
                        DÉRIVÉ de XY_ABILITY_IDS : aucune ligne à écrire pour la
                        prochaine, là où les six blocs ci-dessus ont chacun coûté
                        un état, un champ et une branche de sauvegarde. */}
                    {manualKeywords.filter(isCoupleXYGenerique).map(label => {
                      const engineId = FORGE_TO_GAME_KEYWORD[label] ?? label;
                      // KEYWORD_SYMBOLS est keyé par LIBELLÉ et écrit à la main :
                      // une capacité récente n'y figure pas. Repli sur le symbole
                      // du registre, qui est, lui, exhaustif par construction.
                      const symbole = KEYWORD_SYMBOLS[label] ?? ABILITIES[engineId]?.symbol ?? "✦";
                      return (
                        <div key={label} style={{ marginTop: 6, padding: 6, borderRadius: 6, border: "1px solid #cfe4e8", background: "#f2fbfd" }}>
                          <div style={{ fontSize: 8, color: "#2b6d7a", letterSpacing: 1, fontWeight: 700, marginBottom: 4 }}>
                            {symbole} {label.replace(/\s*[+-]X\/[+-]Y$/, "").toUpperCase()}
                          </div>
                          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            <span style={{ fontSize: 9, color: "#2b6d7a" }}>+ATK (X)</span>
                            <input type="number" min={0} max={20} value={keywordXValues[label] ?? 1}
                              onChange={e => setKeywordXValues(prev => ({ ...prev, [label]: Math.max(0, Math.min(20, parseInt(e.target.value) || 0)) }))}
                              style={{ width: 44, padding: "2px 6px", borderRadius: 4, border: "1px solid #cfe4e8", fontSize: 10, textAlign: "center", fontFamily: "'Cinzel',serif" }}
                            />
                            <span style={{ fontSize: 9, color: "#2b6d7a" }}>+PV (Y)</span>
                            <input type="number" min={0} max={20} value={keywordYValues[label] ?? 1}
                              onChange={e => setKeywordYValues(prev => ({ ...prev, [label]: Math.max(0, Math.min(20, parseInt(e.target.value) || 0)) }))}
                              style={{ width: 44, padding: "2px 6px", borderRadius: 4, border: "1px solid #cfe4e8", fontSize: 10, textAlign: "center", fontFamily: "'Cinzel',serif" }}
                            />
                          </div>
                          {KEYWORDS[label]?.desc && (
                            <div style={{ fontSize: 8, color: "#888", marginTop: 3 }}>{KEYWORDS[label].desc}</div>
                          )}
                          {engineId === "invention" && (
                            <MachinePartEditor value={inventionPart} onChange={p => setInventionPart(prev => ({ ...prev, ...p }))} />
                          )}
                        </div>
                      );
                    })}
                    {/* Déchainement — coût Y des sorts lancés (le nombre de sorts = la valeur X) */}
                    {manualKeywords.includes("Déchainement X/Y") && (
                      <div style={{ marginTop: 6, padding: 6, borderRadius: 6, border: "1px solid #e8cfc0", background: "#fff6f0" }}>
                        <div style={{ fontSize: 8, color: "#b3541e", letterSpacing: 1, fontWeight: 700, marginBottom: 4 }}>🌋 DÉCHAINEMENT</div>
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <span style={{ fontSize: 9, color: "#b3541e" }}>{tf('spell_cost_y')}</span>
                          <input type="number" min={1} max={10} value={dcY ?? ""} placeholder="∞" title={tf('cost_optional_hint')}
                            onChange={e => setDcY(e.target.value === "" ? null : Math.max(1, Math.min(10, parseInt(e.target.value) || 1)))}
                            style={{ width: 44, padding: "2px 6px", borderRadius: 4, border: "1px solid #e8cfc0", fontSize: 10, textAlign: "center", fontFamily: "'Cinzel',serif" }}
                          />
                          <BoutonCoutLibre compact libre={dcY == null} label={tf('cost_any_label')} title={tf('cost_any_toggle')} onToggle={() => setDcY(dcY == null ? 1 : null)} />
                          <label title={tf('random_hint', { max: dcY ?? 1 })} style={{ display: "inline-flex", alignItems: "center", gap: 2, fontSize: 9, color: dcRandomY ? "#b3541e" : "#666", cursor: "pointer", fontWeight: dcRandomY ? 700 : 400 }}><input type="checkbox" checked={dcRandomY && dcY != null} disabled={dcY == null} onChange={e => setDcRandomY(e.target.checked)} />?</label>
                          <span style={{ fontSize: 8, color: "#888" }}>{tf('spell_count_is_x')}</span>
                        </div>
                      </div>
                    )}
                    {/* Invocations multiples — un coût par invocation */}
                    {manualKeywords.includes("Invocations multiples") && (
                      <div style={{ marginTop: 6 }}>
                        <CostListEditor
                          value={invocCosts} onChange={setInvocCosts} accent="#8a6d3b"
                          race={invocRace} faction={invocFaction}
                          onRestrictChange={(r) => { setInvocRace(r.race ?? ""); setInvocFaction(r.faction ?? ""); }}
                        />
                      </div>
                    )}
                    {/* Compagnons — cartes liées mélangées dans le deck au déclenchement */}
                    {manualKeywords.includes("Compagnons") && (
                      <div style={{ marginTop: 6 }}>
                        <LinkedCardsPicker value={compagnonsCardIds} onChange={setCompagnonsCardIds} accent="#8a6d3b" />
                      </div>
                    )}
                    {/* Tuteur — cartes liées ajoutées en MAIN au déclenchement */}
                    {manualKeywords.includes("Tuteur") && (
                      <div style={{ marginTop: 6 }}>
                        <LinkedCardsPicker title="🎓 Tuteur — cartes ajoutées en main" value={tuteurCardIds} onChange={setTuteurCardIds} accent="#8a6d3b" />
                      </div>
                    )}
                    {/* Transformation — la carte cible (une seule) */}
                    {manualKeywords.includes("Transformation") && (
                      <div style={{ marginTop: 6 }}>
                        <LinkedCardsPicker title="🦋 Transformation — se transforme en (1 carte)" value={transformationCardIds}
                          onChange={(ids) => setTransformationCardIds(ids.slice(-1))} accent="#8e44ad" />
                      </div>
                    )}
                    {/* Conférer — capacité conférée + portée */}
                    {manualKeywords.includes("Conférer") && (
                      <div style={{ marginTop: 6, padding: 6, borderRadius: 6, border: `1px solid ${conferAbilityId ? "#8a6d3b44" : "#e74c3c"}`, background: "#fffdf6" }}>
                        <div style={{ fontSize: 8, color: "#8a6d3b", letterSpacing: 1, fontWeight: 700, marginBottom: 4 }}>✋ {tf('label_granted_ability')} {!conferAbilityId && <span style={{ color: "#e74c3c" }}>· {tf('required')}</span>}</div>
                        <select value={conferAbilityId} onChange={e => setConferAbilityId(e.target.value)}
                          style={{ width: "100%", padding: "4px 8px", borderRadius: 5, border: "1px solid #8a6d3b44", fontSize: 10, fontFamily: "'Cinzel',serif", background: "#fff", marginBottom: 4 }}>
                          <option value="">{tf('choose_ability')}</option>
                          {Object.values(ABILITIES).filter(a => a.triggers?.grantable && a.applicable_to.includes("creature")).sort((a, b) => (a.creature?.label ?? a.label).localeCompare(b.creature?.label ?? b.label, "fr")).map(a => (
                            <option key={creatureEngineId(a)} value={creatureEngineId(a)}>{a.creature?.label ?? a.label}</option>
                          ))}
                        </select>
                        {/* Amplitude de la capacité conférée : X seul, ou X/Y
                            pour les capacités à couple (Gloire +X/+Y). */}
                        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                          <span style={{ fontSize: 9, color: "#8a6d3b" }}>{XY_ABILITY_IDS.has(conferAbilityId) ? "+ATK (X)" : "X"}</span>
                          <input type="number" min={0} max={20} value={conferX} onChange={e => setConferX(Math.max(0, Math.min(20, parseInt(e.target.value) || 0)))}
                            style={{ width: 44, padding: "2px 6px", borderRadius: 4, border: "1px solid #8a6d3b44", fontSize: 10, textAlign: "center", fontFamily: "'Cinzel',serif" }} />
                          {XY_ABILITY_IDS.has(conferAbilityId) && (<>
                            <span style={{ fontSize: 9, color: "#8a6d3b" }}>+PV (Y)</span>
                            <input type="number" min={0} max={20} value={conferY} onChange={e => setConferY(Math.max(0, Math.min(20, parseInt(e.target.value) || 0)))}
                              style={{ width: 44, padding: "2px 6px", borderRadius: 4, border: "1px solid #8a6d3b44", fontSize: 10, textAlign: "center", fontFamily: "'Cinzel',serif" }} />
                          </>)}
                        </div>
                        <div style={{ display: "inline-flex", gap: 6 }}>
                          {([["target", tf('scope_one_ally')], ["all_allies", tf('scope_all_allies')]] as const).map(([val, txt]) => {
                            const active = (keywordGrantScope["Conférer"] === "all_allies" ? "all_allies" : "target") === val;
                            return (
                              <button key={val} onClick={() => setKeywordGrantScope(prev => { const n = { ...prev }; if (val === "all_allies") n["Conférer"] = "all_allies"; else delete n["Conférer"]; return n; })}
                                style={{ padding: "3px 10px", borderRadius: 5, border: `1px solid ${active ? "#8a6d3b" : "#ddd"}`, background: active ? "#8a6d3b22" : "#fff", color: active ? "#8a6d3b" : "#999", fontSize: 10, fontFamily: "'Cinzel',serif", fontWeight: active ? 700 : 400, cursor: "pointer" }}>{txt}</button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    {/* Déclenchement — sous-ensemble figé de déclencheurs rejoués */}
                    {manualKeywords.includes("Déclenchement") && (
                      <div style={{ marginTop: 6, padding: 6, borderRadius: 6, border: `1px solid ${declenchementTriggers.length ? "#8a6d3b44" : "#e74c3c"}`, background: "#fffdf6" }}>
                        <div style={{ fontSize: 8, color: "#8a6d3b", letterSpacing: 1, fontWeight: 700, marginBottom: 4 }}>🔂 {tf('replayed_triggers')} {!declenchementTriggers.length && <span style={{ color: "#e74c3c" }}>· {tf('required_m')}</span>}</div>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                          {([["on_play", tf('trigger_short_on_play')], ["on_death", tf('trigger_short_on_death')], ["on_end_of_turn", tf('trigger_short_end_of_turn')], ["on_return", tf('trigger_short_on_return')]] as const).map(([val, txt]) => {
                            const active = declenchementTriggers.includes(val);
                            return (
                              <button key={val} type="button" onClick={() => setDeclenchementTriggers(prev => active ? prev.filter(t => t !== val) : [...prev, val])}
                                style={{ padding: "3px 10px", borderRadius: 5, border: `1px solid ${active ? "#8a6d3b" : "#ddd"}`, background: active ? "#8a6d3b22" : "#fff", color: active ? "#8a6d3b" : "#999", fontSize: 10, fontFamily: "'Cinzel',serif", fontWeight: active ? 700 : 400, cursor: "pointer" }}>{txt}</button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    {/* Convocations multiples — list of token entries with optional stat overrides */}
                    {manualKeywords.includes("Convocations multiples") && (
                      <div style={{ marginTop: 6, border: "1px solid #9b59b633", borderRadius: 6, padding: 8, background: "#f9f0ff" }}>
                        <label style={{ fontSize: 8, color: "#9b59b6", letterSpacing: 1, fontWeight: 700 }}>{tf('tokens_to_summon')}</label>
                        {convocationTokens.map((tok, idx) => {
                          const tmpl = tokenTemplates.find(t => t.id === tok.token_id);
                          return (
                            <div key={idx} style={{ marginTop: 6, padding: 6, borderRadius: 5, background: "#fff", border: "1px solid #9b59b622" }}>
                              <TokenCascadePicker
                                value={tok.token_id ?? null}
                                onChange={(newId) => setConvocationTokens(prev => prev.map((t, i) => i === idx ? { ...t, token_id: newId ?? 0 } : t))}
                                tokens={tokenTemplates}
                                compact
                              />
                              <div style={{ display: "flex", gap: 6, alignItems: "center", marginTop: 4 }}>
                                <span style={{ fontSize: 8, color: "#999", letterSpacing: 1 }}>OVERRIDE :</span>
                                <input type="number" min={0} max={20}
                                  value={tok.attack ?? ""}
                                  placeholder={tmpl ? String(tmpl.attack) : "ATK"}
                                  onChange={e => setConvocationTokens(prev => prev.map((t, i) => i === idx ? { ...t, attack: e.target.value ? Math.max(0, parseInt(e.target.value)) : undefined } : t))}
                                  style={{ width: 36, padding: "2px", borderRadius: 4, border: "1px solid #e74c3c44", fontSize: 10, textAlign: "center", color: "#e74c3c", fontFamily: "'Cinzel',serif" }} title={tf('atk_override')} />
                                <span style={{ fontSize: 8, color: "#999" }}>/</span>
                                <input type="number" min={1} max={20}
                                  value={tok.health ?? ""}
                                  placeholder={tmpl ? String(tmpl.health) : "DEF"}
                                  onChange={e => setConvocationTokens(prev => prev.map((t, i) => i === idx ? { ...t, health: e.target.value ? Math.max(1, parseInt(e.target.value)) : undefined } : t))}
                                  style={{ width: 36, padding: "2px", borderRadius: 4, border: "1px solid #f1c40f44", fontSize: 10, textAlign: "center", color: "#f1c40f", fontFamily: "'Cinzel',serif" }} title={tf('def_override')} />
                                <button onClick={() => setConvocationTokens(prev => prev.filter((_, i) => i !== idx))}
                                  style={{ marginLeft: "auto", padding: "1px 7px", borderRadius: 3, border: "1px solid #f5a3a3", background: "#fde8e8", color: "#e74c3c", fontSize: 9, cursor: "pointer" }}>×</button>
                              </div>
                            </div>
                          );
                        })}
                        <button onClick={() => setConvocationTokens(prev => [...prev, { token_id: 0 }])}
                          style={{ marginTop: 6, padding: "3px 10px", borderRadius: 4, border: "1px solid #9b59b644", background: "#fff", color: "#9b59b6", fontSize: 9, cursor: "pointer", fontFamily: "'Cinzel',serif" }}>
                          {tf('add_token')}
                        </button>
                      </div>
                    )}
                    {/* Keyword tooltip */}
                    {hoveredKw && KEYWORDS[hoveredKw.id] && (() => {
                      const kwDef = KEYWORDS[hoveredKw.id];
                      const tierLabel = ["Commune+", "Peu Commune+", "Rare+", "Épique+", "Unique"][kwDef.minTier] || "";
                      return (
                        <div style={{
                          position: "fixed",
                          left: Math.min(hoveredKw.rect.left, window.innerWidth - 280),
                          top: hoveredKw.rect.bottom + 6,
                          zIndex: 9999,
                          width: 260,
                          padding: "10px 12px",
                          background: "#1a1a2e",
                          border: `1px solid ${fac.color}66`,
                          borderRadius: 8,
                          boxShadow: `0 4px 20px rgba(0,0,0,0.5), 0 0 8px ${fac.color}22`,
                          pointerEvents: "none",
                        }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}>
                            <KeywordIcon symbol={KEYWORD_SYMBOLS[hoveredKw.id] || "✦"} size={16} keyword={CREATURE_LABEL_TO_ENGINE_ID[hoveredKw.id] ?? hoveredKw.id} />
                            <span style={{ fontSize: 13, color: fac.accent, fontWeight: 700, fontFamily: "'Cinzel',serif" }}>{hoveredKw.id}</span>
                          </div>
                          <div style={{ fontSize: 12, color: "#ddd", lineHeight: 1.5, fontFamily: "'Crimson Text',serif", marginBottom: 8 }}>
                            {kwDef.desc}
                          </div>
                          <div style={{ display: "flex", gap: 8, fontSize: 10, color: "#999" }}>
                            <span>{tf('tier_label')} <strong style={{ color: "#bbb" }}>{tierLabel}</strong></span>
                            <span>{tf('cost_label')} <strong style={{ color: "#bbb" }}>{tf('points_value', { pts: kwDef.cost })}</strong>{kwDef.costPerX > 0 && <> (+{kwDef.costPerX}/X)</>}</span>
                            <span style={{ color: kwDef.zone === "Terrain" ? "#4caf50" : kwDef.zone === "Cimetière" ? "#9b59b6" : kwDef.zone === "Main" ? "#3498db" : "#f39c12" }}>
                              {kwDef.zone}
                            </span>
                          </div>
                        </div>
                      );
                    })()}
                  </div>

                  {/* Ability */}
                  <div>
                    <label style={{ fontSize: 9, color: "#666", letterSpacing: 1 }}>{tf('specific_power_label')}</label>
                    <textarea value={manualAbility} onChange={e => setManualAbility(e.target.value)}
                      placeholder={tf('specific_power_placeholder')}
                      rows={3}
                      style={{ width: "100%", padding: "6px 10px", borderRadius: 6, border: "1px solid #e0e0e0", background: "#fff", color: "#333", fontFamily: "'Crimson Text',serif", fontSize: 12, marginTop: 3, resize: "vertical" }}
                    />
                  </div>

                  {/* Flavor Text */}
                  <div>
                    <label style={{ fontSize: 9, color: "#666", letterSpacing: 1 }}>{tf('flavor_text_label')}</label>
                    <textarea value={manualFlavorText} onChange={e => setManualFlavorText(e.target.value)}
                      placeholder={tf('flavor_text_placeholder')}
                      rows={2}
                      style={{ width: "100%", padding: "6px 10px", borderRadius: 6, border: "1px solid #e0e0e0", background: "#fff", color: "#888", fontFamily: "'Crimson Text',serif", fontSize: 11, fontStyle: "italic", marginTop: 3, resize: "vertical" }}
                    />
                  </div>

                  {/* Extra context — free-form directive that influences
                      both the AI-generated prompt and (at image-gen
                      time) the prompt sent to the image model. */}
                  <div>
                    <label style={{ fontSize: 9, color: "#666", letterSpacing: 1 }}>{tf('extra_context_label')}</label>
                    <textarea value={manualExtraContext} onChange={e => setManualExtraContext(e.target.value)}
                      placeholder={tf('extra_context_placeholder')}
                      rows={2}
                      style={{ width: "100%", padding: "6px 10px", borderRadius: 6, border: "1px solid #e0e0e0", background: "#fff", color: "#333", fontFamily: "'Crimson Text',serif", fontSize: 11, marginTop: 3, resize: "vertical" }}
                    />
                  </div>

                  {/* Illustration Prompt */}
                  <div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <label style={{ fontSize: 9, color: "#666", letterSpacing: 1 }}>{tf('illustration_prompt_label2')}</label>
                      <button
                        disabled={genIllusPromptLoading || !faction || !type || !rarity}
                        onClick={async () => {
                          setGenIllusPromptLoading(true);
                          setSaveResult(null);
                          try {
                            const res = await fetch('/api/cards/generate-text', {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({
                                factionId: faction, type, rarityId: rarity,
                                stats: { mana: manualMana, attack: manualAttack, defense: manualDefense, power: manualPower, keywords: manualKeywords },
                                existingName: manualName || undefined,
                                existingAbility: manualAbility || undefined,
                                raceId: race || undefined,
                                clanId: clan || undefined,
                                extraContext: manualExtraContext.trim() || undefined,
                                styleGuideId: manualStyleGuideId ?? undefined,
                              }),
                            });
                            const data = await res.json().catch(() => null);
                            if (!res.ok) {
                              console.error('[card-forge] generate-text HTTP error', res.status, data);
                              setSaveResult({ ok: false, msg: tf('api_error', { status: res.status, detail: data?.error || tf('see_console') }) });
                              return;
                            }
                            if (!data?.illustrationPrompt) {
                              console.warn('[card-forge] generate-text returned no illustrationPrompt', data);
                              setSaveResult({ ok: false, msg: tf('ai_no_prompt') });
                              return;
                            }
                            setManualIllustrationPrompt(data.illustrationPrompt);
                            setManualStyleGuideId(typeof data.styleGuideId === "number" ? data.styleGuideId : null);
                            if (!manualAbility && data.ability) setManualAbility(data.ability);
                            if (!manualFlavorText && data.flavorText) setManualFlavorText(data.flavorText);
                            if (!manualName && data.name) setManualName(data.name);
                            setSaveResult({ ok: true, msg: tf('illustration_prompt_generated') });
                          } catch (err) {
                            console.error('[card-forge] generate-text fetch failed', err);
                            setSaveResult({ ok: false, msg: err instanceof Error ? err.message : tf('network_error') });
                          } finally {
                            setGenIllusPromptLoading(false);
                          }
                        }}
                        style={{
                          fontSize: 8, padding: "2px 8px", borderRadius: 4,
                          cursor: genIllusPromptLoading || !faction || !type || !rarity ? "not-allowed" : "pointer",
                          background: "#f0eeff", border: "1px solid #d0c8ff",
                          color: "#6c5ce7", fontFamily: "'Cinzel',serif",
                          opacity: genIllusPromptLoading || !faction || !type || !rarity ? 0.5 : 1,
                        }}
                      >{genIllusPromptLoading ? `⏳ ${tf('generating')}` : `🤖 ${tf('generate_by_ai')}`}</button>
                    </div>
                    <StyleGuidePicker clan={clan} value={manualStyleGuideId} onChange={setManualStyleGuideId} />
                    <textarea value={manualIllustrationPrompt} onChange={e => setManualIllustrationPrompt(e.target.value)}
                      placeholder={tf('english_prompt_placeholder')}
                      rows={3}
                      style={{ width: "100%", padding: "6px 10px", borderRadius: 6, border: "1px solid #e0e0e0", background: "#fff", color: "#666", fontFamily: "'Crimson Text',serif", fontSize: 11, marginTop: 3, resize: "vertical" }}
                    />
                  </div>
                </div>
              )}

            </div>
          </div>
        )}

        {/* ── CAPACITÉS (éditeur guidé par capacité) ── */}
        {tab === "capacites" && (() => {
          // Un OBJET s'édite avec l'outillage « unité » : ce sont bien des
          // capacités de créature qu'il porte, et c'est son PORTEUR qui les
          // exercera. La liste proposée est en revanche restreinte plus bas.
          const isUnit = porteStats;
          const TRIGGER_FR: Record<string, string> = {
            play: tf('trigger_on_play'), on_play: tf('trigger_on_play'),
            death: tf('trigger_on_death'), on_death: tf('trigger_on_death'),
            tap: tf('trigger_tap_activation'), on_activation: tf('trigger_tap_activation'),
            return: tf('trigger_on_return'), on_return: tf('trigger_on_return'),
            end_of_turn: tf('trigger_on_end_of_turn'), on_end_of_turn: tf('trigger_on_end_of_turn'),
            start_of_turn: tf('trigger_on_start_of_turn'), on_start_of_turn: tf('trigger_on_start_of_turn'),
            on_end_of_turn_in_hand: tf('trigger_on_end_of_turn_in_hand'), on_end_of_turn_in_graveyard: tf('trigger_on_end_of_turn_in_graveyard'), on_start_of_turn_in_hand: tf('trigger_on_start_of_turn_in_hand'),
            attack: tf('trigger_on_attack'), on_attack: tf('trigger_on_attack'),
            // Absents jusqu'ici : la liste affichait alors l'id brut (« low_hp »).
            draw: tf('trigger_on_draw'), on_draw: tf('trigger_on_draw'),
            low_hp: tf('trigger_on_low_hp'), on_low_hp: tf('trigger_on_low_hp'),
            wound: tf('trigger_on_wound'), on_wound: tf('trigger_on_wound'),
            delay: tf('trigger_on_delay'), on_delay: tf('trigger_on_delay'),
            automatic: tf('trigger_automatic'),
            spell_resolution: tf('trigger_spell_resolution_full'),
          };
          // Capacités créature qui réclament une cible à l'entrée (informatif).
          const CREATURE_TARGET_LABELS = new Set([
            "Sacrifice", "Corruption X", "Malédiction X", "Permutation", "Vampirisme X",
            "Mimique", "Métamorphose", "Bénédiction", "Tactique X", "Remontée X",
          ]);
          const abilityForLabel = (label: string): AbilityDef | undefined => {
            const engineId = FORGE_TO_GAME_KEYWORD[label];
            if (!engineId) return undefined;
            return Object.values(ABILITIES).find(a => creatureEngineId(a) === engineId) ?? ABILITIES[engineId];
          };
          // ORDRE D'AUTEUR (composed-position.ts) : la liste des pouvoirs mêle
          // mots-clés (ordre de `manualKeywords`, celui que la sauvegarde écrit
          // dans `keywords[]`) et effets composés (leur `position`).
          const listeForge = unifiedPowerList(manualKeywords, manualKeywords, composedCaps);
          const deplacerPouvoirForge = (cible: { kind: "keyword"; id: string } | { kind: "composed"; uid: string }, sens: -1 | 1) => {
            const r = movePowerUnified(manualKeywords, manualKeywords, composedCaps, cible, sens);
            setManualKeywords(r.keywords);
            setComposedCaps(r.composed);
          };
          const flechesForge = (cible: { kind: "keyword"; id: string } | { kind: "composed"; uid: string }, rang: number) => listeForge.length > 1 && (
            <span style={{ display: "inline-flex", flexDirection: "column", gap: 1, marginRight: 2 }}>
              {([-1, 1] as const).map(sens => {
                const possible = sens === -1 ? rang > 0 : rang < listeForge.length - 1;
                return (
                  <button key={sens} type="button" disabled={!possible} onClick={() => deplacerPouvoirForge(cible, sens)}
                    title={sens === -1 ? tf('move_earlier') : tf('move_later')}
                    style={{ width: 18, height: 11, borderRadius: 3, padding: 0, display: "flex", alignItems: "center", justifyContent: "center", border: `1px solid ${possible ? "#d8c48a" : "#eee"}`, background: possible ? "#fff" : "transparent", color: possible ? "#b8860b" : "#ddd", fontSize: 7, lineHeight: 1, cursor: possible ? "pointer" : "not-allowed" }}
                  >{sens === -1 ? "▲" : "▼"}</button>
                );
              })}
            </span>
          );
          const removeCreatureCap = (label: string) => {
            setManualKeywords(prev => prev.filter(k => k !== label));
            setKeywordXValues(prev => { const n = { ...prev }; delete n[label]; return n; });
            setKeywordModes(prev => { const n = { ...prev }; delete n[label]; return n; });
            setKeywordGrantScope(prev => { const n = { ...prev }; delete n[label]; return n; });
            setKeywordSingulier(prev => { const n = { ...prev }; delete n[label]; return n; });
          };
          const addCreatureCap = (label: string) => {
            if (!label || manualKeywords.includes(label)) return;
            setManualKeywords(prev => [...prev, label]);
            // Coût optionnel (Rappel X, Domination X, Malédiction X…) : ajoutée
            // SANS X, c'est-à-dire sans limite — un X = 1 posé d'office en ferait
            // une capacité presque sans effet que l'auteur n'a pas choisie.
            if (KEYWORDS[label]?.scalable && !coutOpt(label)) setKeywordXValues(prev => ({ ...prev, [label]: 1 }));
          };
          // (l'ajout d'un effet de sort est passé dans la liste unifiée —
          //  cf. addFromCatalog dans ComposedEffectsEditor)
          const cardBorder = "1px solid #e3d9c0";
          const labelStyle = { fontSize: 8, color: "#999", letterSpacing: 1, fontWeight: 700 } as const;
          const valStyle = { fontSize: 11, color: "#444", fontFamily: "'Cinzel',serif" } as const;

          return (
            <div style={{ flex: 1, overflow: "auto", padding: 16 }}>
              <div style={{ display: "flex", gap: 20, maxWidth: 1040, margin: "0 auto", alignItems: "flex-start" }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4 }}>
                  <span style={{ fontFamily: "'Cinzel',serif", fontSize: 14, fontWeight: 700, color: fac.accent }}>✨ {tf('tab_capacities')}</span>
                  <span style={{ fontSize: 10, color: "#888" }}>{tf('container_label')} <b style={{ color: fac.color }}>{isUnit ? "Unité" : "Action"}</b> {tf('derived_from_type')}</span>
                </div>
                <div style={{ fontSize: 10, color: "#999", marginBottom: 12 }}>
                  {(card || (forgeMode === "manuel" && manualName))
                    ? <>Réglez le détail des capacités de <b style={{ color: fac.accent }}>{manualName || card?.name || "la carte"}</b> : déclencheur, valeur X, token, race/clan, portée. La sélection des capacités se fait ici ou dans l&apos;onglet ⚒ Forge.</>
                    : <>Aucune carte en cours. Générez ou saisissez une carte dans l&apos;onglet <b>⚒ Forge</b>, puis revenez régler ses capacités ici.</>}
                </div>

                {isUnit ? (
                  <>
                    {manualKeywords.length === 0 && (
                      <div style={{ fontSize: 11, color: "#aaa", fontStyle: "italic", padding: "12px 0" }}>{tf('no_ability_add_below')}</div>
                    )}
                    {listeForge.map((item, rang) => {
                      if (item.kind === "composed") {
                        // Effet composé : sa PLACE se règle ici (flèches), son
                        // contenu dans la liste « Effets composés » plus bas.
                        return (
                          <div key={item.uid} style={{ border: cardBorder, borderRadius: 8, padding: 10, marginBottom: 8, background: "#fffdf6" }}>
                            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                              {flechesForge({ kind: "composed", uid: item.uid }, rang)}
                              <span style={{ fontFamily: "'Cinzel',serif", fontSize: 12, fontWeight: 700, color: "#8a6d3b" }}>🧩 {tf('composed_effect_n', { n: composedCaps.findIndex(c => c.uid === item.uid) + 1 })}</span>
                              <span style={{ fontSize: 11, color: "#666", fontFamily: "'Crimson Text',serif", flex: 1 }}>{describeComposedCap(item.cap, tokenTemplates)}</span>
                            </div>
                          </div>
                        );
                      }
                      const label = item.id;
                      const def = abilityForLabel(label);
                      const meta = def?.triggers;
                      const scalable = KEYWORDS[label]?.scalable;
                      const curated = CURATED_KEYWORD_MODES[label];
                      const fixedTrigger = meta?.automatic ? "automatic" : meta?.deathNature ? "on_death" : "on_play";
                      return (
                        <div key={label} style={{ border: cardBorder, borderRadius: 8, padding: 10, marginBottom: 8, background: "#fffdf8" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 8 }}>
                            {flechesForge({ kind: "keyword", id: label }, rang)}
                            <KeywordIcon symbol={KEYWORD_SYMBOLS[label] || "✦"} size={16} keyword={CREATURE_LABEL_TO_ENGINE_ID[label] ?? label} />
                            <span style={{ fontFamily: "'Cinzel',serif", fontSize: 12, fontWeight: 700, color: fac.accent, flex: 1 }}>{label}</span>
                            <button onClick={() => removeCreatureCap(label)} style={{ border: "none", background: "transparent", color: "#c0392b", cursor: "pointer", fontSize: 14 }} title={tf('remove')}>✕</button>
                          </div>
                          <div style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "6px 12px", alignItems: "center" }}>
                            <span style={labelStyle}>{tf('label_trigger')}</span>
                            {curated ? (
                              <select
                                value={keywordModes[label] ?? "play"}
                                onChange={e => {
                                  const v = e.target.value;
                                  setKeywordModes(prev => { const n = { ...prev }; if (v === "play") delete n[label]; else n[label] = v as typeof n[string]; return n; });
                                }}
                                style={{ padding: "3px 8px", borderRadius: 5, border: cardBorder, fontSize: 11, fontFamily: "'Cinzel',serif", background: "#fff", maxWidth: 220 }}
                              >
                                {(["play", ...Array.from(curated)] as string[]).map(m => (
                                  <option key={m} value={m}>{TRIGGER_FR[m] ?? m}</option>
                                ))}
                              </select>
                            ) : null}
                            {curated && keywordModes[label] === "delay" ? (
                              <>
                                <span style={labelStyle}>⏳</span>
                                <RetardSelect value={keywordDelay[label] ?? 1} title={tf('retard_turns_title')}
                                  onChange={n => setKeywordDelay(prev => ({ ...prev, [label]: n ?? 1 }))} />
                              </>
                            ) : null}
                            {curated ? null : (
                              <span style={valStyle}>{TRIGGER_FR[fixedTrigger]}</span>
                            )}

                            <span style={labelStyle}>{tf('singulier_toggle')}</span>
                            <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 11, cursor: "pointer" }} title={tf('singulier_toggle_title')}>
                              <input type="checkbox" checked={keywordSingulier[label] === true}
                                onChange={e => setKeywordSingulier(prev => { const n = { ...prev }; if (e.target.checked) n[label] = true; else delete n[label]; return n; })} />
                              <span style={{ color: "#0D9488", fontWeight: 700, fontFamily: "'Cinzel',serif" }}>{tf('singulier_toggle')}</span>
                            </label>

                            <span style={labelStyle}>{tf('effect_type_label')}</span>
                            <span style={valStyle}>{tf('immediate_effect')}</span>

                            <span style={labelStyle}>{tf('effect_label')}</span>
                            <span style={{ ...valStyle, display: "flex", alignItems: "center", gap: 8 }}>
                              {def?.creature?.desc ?? def?.desc ?? label}
                              {scalable && !XY_LABELS_X_DANS_PANNEAU.has(label) && !isCoupleXYGenerique(label) && (
                                <input type="number" min={1} max={10} value={keywordXValues[label] ?? (coutOpt(label) ? "" : 1)}
                                  placeholder={coutOpt(label) ? "∞" : undefined}
                                  onChange={e => setX(label, e.target.value)}
                                  style={{ width: 40, padding: "2px 4px", borderRadius: 4, border: `1px solid ${fac.color}`, background: `${fac.color}11`, color: fac.color, fontSize: 11, textAlign: "center", fontWeight: 700, fontFamily: "'Cinzel',serif" }}
                                  title={tf('x_value_title')} />
                              )}
                              {scalable && coutOpt(label) && (
                                <BoutonCoutLibre libre={keywordXValues[label] == null} label={tf('cost_any_label')} title={tf('cost_any_toggle')}
                                  onToggle={() => basculerCoutLibre(label)} />
                              )}
                            </span>

                            <span style={labelStyle}>{tf('targets_label2')}</span>
                            <span style={valStyle}>{CREATURE_TARGET_LABELS.has(label) && !keywordModes[label] ? tf('one_target') : "—"}</span>
                          </div>

                          {/* Config spécifique (token / race / clan), réutilise les mêmes sélecteurs */}
                          {(label === "Convocation X" || label === "Convocation") && (
                            <div style={{ marginTop: 8 }}>
                              <div style={{ ...labelStyle, color: "#c79a0a", marginBottom: 3 }}>{tf('token_to_summon')} {!convocationTokenId && <span style={{ color: "#e74c3c" }}>· {tf('required_m')}</span>}</div>
                              <TokenCascadePicker value={convocationTokenId} onChange={setConvocationTokenId} tokens={tokenTemplates} compact />
                            </div>
                          )}
                          {label === "Lycanthropie X" && (
                            <div style={{ marginTop: 8 }}>
                              <div style={{ ...labelStyle, color: "#8b5cf6", marginBottom: 3 }}>🐺 {tf('transformation_token')} {!lycanthropieTokenId && <span style={{ color: "#e74c3c" }}>· {tf('required_m')}</span>}</div>
                              <TokenCascadePicker value={lycanthropieTokenId} onChange={setLycanthropieTokenId} tokens={tokenTemplates} compact />
                            </div>
                          )}
                          {label === "Entraide (Race)" && (
                            <div style={{ marginTop: 8 }}>
                              <div style={{ ...labelStyle, color: "#10b981", marginBottom: 3 }}>🤝 {tf('target_race_label')} {!entraideRace && <span style={{ color: "#e74c3c" }}>· {tf('required')}</span>}</div>
                              <select value={entraideRace} onChange={e => setEntraideRace(e.target.value)} style={{ width: "100%", padding: "4px 8px", borderRadius: 5, border: cardBorder, fontSize: 11, fontFamily: "'Cinzel',serif", background: "#fff" }}>
                                <option value="">{tf('choose_race')}</option>
                                {getAllRaces().sort().map(r => <option key={r} value={r}>{r}</option>)}
                              </select>
                            </div>
                          )}
                          {label === "Affaiblissement -X/-Y" && (
                            <div style={{ marginTop: 8 }}>
                              <div style={{ ...labelStyle, color: "#992c2c", marginBottom: 3 }}>🔻 -PV (Y) <span style={{ color: "#888", fontWeight: 400 }}>{tf('neg_atk_equals_x')}</span></div>
                              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                                <span style={{ fontSize: 9, color: "#c0392b" }}>-PV</span>
                                <input type="number" min={0} max={20} value={afY} onChange={e => setAfY(Math.max(0, parseInt(e.target.value) || 0))} style={{ width: 44, padding: "2px 6px", borderRadius: 4, border: cardBorder, fontSize: 10, textAlign: "center", fontFamily: "'Cinzel',serif" }} />
                              </div>
                            </div>
                          )}
                          {label === "Renforcement +X/+Y" && (
                            <div style={{ marginTop: 8 }}>
                              <div style={{ ...labelStyle, color: "#1e7d3b", marginBottom: 3 }}>⬆️ +ATK (X) / +PV (Y) <span style={{ color: "#888", fontWeight: 400 }}>{tf('on_self')}</span></div>
                              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                                <span style={{ fontSize: 9, color: "#27ae60" }}>+ATK</span>
                                <input type="number" min={0} max={20} value={keywordXValues[label] ?? 1} onChange={e => setKeywordXValues(prev => ({ ...prev, [label]: Math.max(0, Math.min(20, parseInt(e.target.value) || 0)) }))} style={{ width: 44, padding: "2px 6px", borderRadius: 4, border: cardBorder, fontSize: 10, textAlign: "center", fontFamily: "'Cinzel',serif" }} />
                                <span style={{ fontSize: 9, color: "#27ae60" }}>+PV</span>
                                <input type="number" min={0} max={20} value={rfY} onChange={e => setRfY(Math.max(0, parseInt(e.target.value) || 0))} style={{ width: 44, padding: "2px 6px", borderRadius: 4, border: cardBorder, fontSize: 10, textAlign: "center", fontFamily: "'Cinzel',serif" }} />
                              </div>
                            </div>
                          )}
                          {label === "Gloire +X/+Y" && (
                            <div style={{ marginTop: 8 }}>
                              <div style={{ ...labelStyle, color: "#a67c11", marginBottom: 3 }}>🏅 +ATK (X) / +PV (Y) <span style={{ color: "#888", fontWeight: 400 }}>{tf('on_self')}</span></div>
                              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                                <span style={{ fontSize: 9, color: "#b8860b" }}>+ATK</span>
                                <input type="number" min={0} max={20} value={keywordXValues[label] ?? 1} onChange={e => setKeywordXValues(prev => ({ ...prev, [label]: Math.max(0, Math.min(20, parseInt(e.target.value) || 0)) }))} style={{ width: 44, padding: "2px 6px", borderRadius: 4, border: cardBorder, fontSize: 10, textAlign: "center", fontFamily: "'Cinzel',serif" }} />
                                <span style={{ fontSize: 9, color: "#b8860b" }}>+PV</span>
                                <input type="number" min={0} max={20} value={glY} onChange={e => setGlY(Math.max(0, parseInt(e.target.value) || 0))} style={{ width: 44, padding: "2px 6px", borderRadius: 4, border: cardBorder, fontSize: 10, textAlign: "center", fontFamily: "'Cinzel',serif" }} />
                              </div>
                            </div>
                          )}
                          {label === "Force des ancêtres +X/+Y" && (
                            <div style={{ marginTop: 8 }}>
                              <div style={{ ...labelStyle, color: "#6b4fa0", marginBottom: 3 }}>🪬 +ATK (X) / +PV (Y) <span style={{ color: "#888", fontWeight: 400 }}>{tf('fda_condition')}</span></div>
                              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                                <span style={{ fontSize: 9, color: "#6b4fa0" }}>+ATK</span>
                                <input type="number" min={0} max={20} value={keywordXValues[label] ?? 1} onChange={e => setKeywordXValues(prev => ({ ...prev, [label]: Math.max(0, Math.min(20, parseInt(e.target.value) || 0)) }))} style={{ width: 44, padding: "2px 6px", borderRadius: 4, border: cardBorder, fontSize: 10, textAlign: "center", fontFamily: "'Cinzel',serif" }} />
                                <span style={{ fontSize: 9, color: "#6b4fa0" }}>+PV</span>
                                <input type="number" min={0} max={20} value={fdaY} onChange={e => setFdaY(Math.max(0, parseInt(e.target.value) || 0))} style={{ width: 44, padding: "2px 6px", borderRadius: 4, border: cardBorder, fontSize: 10, textAlign: "center", fontFamily: "'Cinzel',serif" }} />
                              </div>
                            </div>
                          )}
                          {/* Couples +X/+Y sans champ dédié — dérivé du registre,
                              même rôle que le panneau homonyme de l'onglet Forge. */}
                          {isCoupleXYGenerique(label) && (
                            <div style={{ marginTop: 8 }}>
                              <div style={{ ...labelStyle, color: "#2b6d7a", marginBottom: 3 }}>{KEYWORD_SYMBOLS[label] ?? def?.symbol ?? "✦"} +ATK (X) / +PV (Y)</div>
                              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                                <span style={{ fontSize: 9, color: "#2b6d7a" }}>+ATK</span>
                                <input type="number" min={0} max={20} value={keywordXValues[label] ?? 1} onChange={e => setKeywordXValues(prev => ({ ...prev, [label]: Math.max(0, Math.min(20, parseInt(e.target.value) || 0)) }))} style={{ width: 44, padding: "2px 6px", borderRadius: 4, border: cardBorder, fontSize: 10, textAlign: "center", fontFamily: "'Cinzel',serif" }} />
                                <span style={{ fontSize: 9, color: "#2b6d7a" }}>+PV</span>
                                <input type="number" min={0} max={20} value={keywordYValues[label] ?? 1} onChange={e => setKeywordYValues(prev => ({ ...prev, [label]: Math.max(0, Math.min(20, parseInt(e.target.value) || 0)) }))} style={{ width: 44, padding: "2px 6px", borderRadius: 4, border: cardBorder, fontSize: 10, textAlign: "center", fontFamily: "'Cinzel',serif" }} />
                              </div>
                            </div>
                          )}
                          {label === "Déchainement X/Y" && (
                            <div style={{ marginTop: 8 }}>
                              <div style={{ ...labelStyle, color: "#b3541e", marginBottom: 3 }}>🌋 {tf('spell_cost_y')} <span style={{ color: "#888", fontWeight: 400 }}>{tf('spell_count_is_x')}</span></div>
                              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                                <span style={{ fontSize: 9, color: "#b3541e" }}>Y</span>
                                <input type="number" min={1} max={10} value={dcY ?? ""} placeholder="∞" title={tf('cost_optional_hint')} onChange={e => setDcY(e.target.value === "" ? null : Math.max(1, Math.min(10, parseInt(e.target.value) || 1)))} style={{ width: 44, padding: "2px 6px", borderRadius: 4, border: cardBorder, fontSize: 10, textAlign: "center", fontFamily: "'Cinzel',serif" }} />
                                <BoutonCoutLibre compact libre={dcY == null} label={tf('cost_any_label')} title={tf('cost_any_toggle')} onToggle={() => setDcY(dcY == null ? 1 : null)} />
                                <label title={tf('random_hint', { max: dcY ?? 1 })} style={{ display: "inline-flex", alignItems: "center", gap: 2, fontSize: 9, color: dcRandomY ? "#b3541e" : "#666", cursor: "pointer", fontWeight: dcRandomY ? 700 : 400 }}><input type="checkbox" checked={dcRandomY && dcY != null} disabled={dcY == null} onChange={e => setDcRandomY(e.target.checked)} />?</label>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}

                    <div style={{ marginTop: 10, display: "flex", alignItems: "center", gap: 8 }}>
                      <span style={{ fontSize: 11, color: "#666" }}>{tf('add_ability')}</span>
                      <select value="" onChange={e => addCreatureCap(e.target.value)} style={{ padding: "4px 10px", borderRadius: 5, border: cardBorder, fontSize: 11, fontFamily: "'Cinzel',serif", background: "#fff" }}>
                        <option value="">{tf('choose_dash')}</option>
                        {availableManualKeywords.filter(([id]) => !manualKeywords.includes(id)).map(([id]) => (
                          <option key={id} value={id}>{id}</option>
                        ))}
                      </select>
                    </div>
                  </>
                ) : (
                  <>
                    {/* SORT : tout se règle désormais dans la LISTE UNIQUE d'effets
                        plus bas (mécaniques curées + effets composés). Ne subsiste
                        ici que le don HÉRITÉ (mot-clé de créature porté par un
                        sort), pour les cartes d'avant la fusion : rendu tel quel,
                        avec une conversion à la demande vers un effet composé
                        « Conférer » — lequel n'est plus limité aux alliés. */}
                    {manualKeywords.length > 0 && (
                      <div style={{ marginBottom: 14 }}>
                        <div style={{ fontSize: 9, color: "#b3541e", letterSpacing: 1, fontWeight: 700, marginBottom: 6 }}>
                          ⚠ {tf('legacy_grants_heading')}
                        </div>
                        {manualKeywords.map(label => {
                          const allAllies = keywordGrantScope[label] === "all_allies";
                          const engineId = CREATURE_LABEL_TO_ENGINE_ID[label] ?? label;
                          const yState = SPELL_CONFER_Y_STATE[label];
                          const convert = () => {
                            const x = keywordXValues[label];
                            setComposedCaps(prev => [...prev, {
                              uid: `c_${Math.random().toString(36).slice(2, 9)}`,
                              trigger: "spell_resolution", effectKind: "immediate", abilityId: "_composed",
                              composed: {
                                content: "grant_keyword", grantAbilityId: engineId,
                                ...(x != null || yState ? { magnitude: { ...(x != null ? { x } : {}), ...(yState ? { y: yState[0] } : {}) } } : {}),
                                target: {
                                  entity: "unit", side: "ally", location: "board",
                                  count: allAllies ? "all" : 1,
                                  designation: allAllies ? "automatic" : "choice",
                                },
                              },
                            }]);
                            removeCreatureCap(label);
                          };
                          return (
                            <div key={label} style={{ border: "1px solid #e8cfc0", borderRadius: 8, padding: 8, marginBottom: 6, background: "#fff8f2", display: "flex", alignItems: "center", gap: 8 }}>
                              <KeywordIcon symbol={KEYWORD_SYMBOLS[label] || "✦"} size={16} keyword={engineId} />
                              <span style={{ fontFamily: "'Cinzel',serif", fontSize: 11, color: "#444", flex: 1 }}>
                                {tf('confer_prefix')} {label} · {allAllies ? tf('all_allied_units') : tf('one_allied_unit')}
                              </span>
                              <button onClick={convert} style={{ padding: "3px 10px", borderRadius: 5, border: "1px solid #b3541e", background: "#fff", color: "#b3541e", fontSize: 10, fontFamily: "'Cinzel',serif", cursor: "pointer" }}>
                                {tf('convert_to_composed')}
                              </button>
                              <button onClick={() => removeCreatureCap(label)} style={{ border: "none", background: "transparent", color: "#c0392b", cursor: "pointer", fontSize: 14 }} title={tf('remove')}>✕</button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </>
                )}

                {/* ── Liste unique d'effets ── (sort : mécaniques curées + composés) */}
                <div style={{ marginTop: 18, borderTop: "2px solid #efe7d2", paddingTop: 12 }}>
                  <ComposedEffectsEditor
                    value={composedCaps}
                    // ORDRE D'AUTEUR : un composé ajouté sur une CRÉATURE se place
                    // après les mots-clés déjà cochés (sur un sort, la liste
                    // unifiée le positionne elle-même).
                    onChange={(next) => {
                      const connus = new Set(composedCaps.map(c => c.uid));
                      setComposedCaps(next.map(c => (!connus.has(c.uid) && c.position == null ? { ...c, position: positionAfterExisting(isUnit ? manualKeywords.length : spellKeywords.length) } : c)));
                    }}
                    isUnit={isUnit} pourObjet={type === "Objet"} tokenTemplates={tokenTemplates}
                    {...(isUnit ? {} : { curated: spellKeywords, onCuratedChange: setSpellKeywords })}
                  />
                </div>

                <div style={{ marginTop: 16, fontSize: 10, color: "#999", fontStyle: "italic", borderTop: "1px solid #eee", paddingTop: 10 }}>
                  À l&apos;enregistrement, le modèle unifié <code>capabilities</code> est recalculé automatiquement depuis ces réglages.
                </div>
                </div>

                {/* Colonne droite : aperçu live + sauvegarde (réutilise l'état de la Forge) */}
                <div style={{ width: 300, flexShrink: 0, position: "sticky", top: 0, display: "flex", flexDirection: "column", alignItems: "center", gap: 12 }}>
                  <CardVisual
                    card={(card || forgeMode === "manuel") ? manualCard : null}
                    loading={forgeMode === "auto" && loading}
                    imageUrl={cardImages[manualCard.id] || null}
                    onImageChange={(url) => setCardImages(prev => ({ ...prev, [manualCard.id]: url }))}
                    tokens={tokenTemplates}
                  />
                  {(card || (forgeMode === "manuel" && manualName)) ? (
                    <Btn onClick={() => { if (!card) createManualCard(); saveToGame(manualCard); }} label={saving ? "⏳ …" : `💾 ${tf('save')}`} color="#ffd54f" />
                  ) : (
                    <div style={{ fontSize: 9, color: "#aaa", fontStyle: "italic", textAlign: "center" }}>{tf('generate_to_save')}</div>
                  )}
                  {saveResult && (
                    <div style={{ padding: "8px 14px", borderRadius: 8, fontSize: 10, textAlign: "center", background: saveResult.ok ? "#e8f8f0" : "#fde8e8", border: `1px solid ${saveResult.ok ? "#a3e4c1" : "#f5a3a3"}`, color: saveResult.ok ? "#27ae60" : "#e74c3c" }}>
                      {saveResult.msg}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })()}

        {/* ── ÉDITION ── */}
        {tab === "edition" && (
          <div style={{ flex: 1, overflow: "hidden" }}>
            <CardEditor />
          </div>
        )}

        {/* ── TOKENS ── */}
        {tab === "tokens" && (
          <div style={{ flex: 1, padding: 22, overflowY: "auto" }}>
            <div style={{ maxWidth: 700, margin: "0 auto" }}>
              <h2 style={{ fontSize: 16, fontWeight: 700, marginBottom: 16, letterSpacing: 2 }}>{tf('token_templates_title')}</h2>

              {/* Status message */}
              {tokenMessage && (
                <div style={{
                  padding: "8px 14px", borderRadius: 8, fontSize: 10, marginBottom: 12,
                  background: tokenMessage.ok ? "#e8f8f0" : "#fde8e8",
                  border: `1px solid ${tokenMessage.ok ? "#a3e4c1" : "#f5a3a3"}`,
                  color: tokenMessage.ok ? "#27ae60" : "#e74c3c",
                  fontFamily: "'Crimson Text',serif",
                }}>{tokenMessage.msg}</div>
              )}

              {/* New/Edit form */}
              <div style={{ border: "1px solid #e0e0e0", borderRadius: 8, padding: 16, marginBottom: 20, background: "#fafafa" }}>
                <div style={{ fontSize: 10, color: "#666", letterSpacing: 1, marginBottom: 8, fontWeight: 700 }}>
                  {tokenEditId ? tf('edit_template') : tf('new_template')}
                </div>
                <div style={{ marginBottom: 10 }}>
                  <label style={{ fontSize: 8, color: "#888", letterSpacing: 1 }}>{tf('faction_optional')}</label>
                  <select value={tokenFaction} onChange={e => { setTokenFaction(e.target.value); setTokenClan(""); }}
                    style={{ width: "100%", padding: "6px 8px", borderRadius: 6, border: "1px solid #ddd", fontSize: 11, fontFamily: "'Cinzel',serif", marginTop: 2 }}>
                    <option value="">{tf('deduced_from_race')}</option>
                    {Object.keys(FACTIONS).map(f => (
                      <option key={f} value={f} title={f}>{getFactionDisplayName(f)}</option>
                    ))}
                  </select>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
                  <div>
                    <label style={{ fontSize: 8, color: "#888", letterSpacing: 1 }}>{tf('race_label')}</label>
                    <select value={tokenRace} onChange={e => {
                      const r = e.target.value;
                      setTokenRace(r);
                      // Reset clan when race changes — current clan may no
                      // longer apply to the new race.
                      setTokenClan("");
                      if (!tokenName) setTokenName(r);
                    }}
                      style={{ width: "100%", padding: "6px 8px", borderRadius: 6, border: "1px solid #ddd", fontSize: 11, fontFamily: "'Cinzel',serif", marginTop: 2 }}>
                      <option value="">{tf('choose_dash_cap')}</option>
                      {allRaces.map(r => (
                        <option key={r} value={r}>{r}</option>
                      ))}
                    </select>
                  </div>
                  {(() => {
                    const clans = getAvailableTokenClans(tokenRace);
                    const disabled = !tokenRace || clans.length === 0;
                    return (
                      <div>
                        <label style={{ fontSize: 8, color: "#888", letterSpacing: 1 }}>{tf('clan_optional')}</label>
                        <select value={tokenClan} onChange={e => setTokenClan(e.target.value)}
                          disabled={disabled}
                          style={{
                            width: "100%", padding: "6px 8px", borderRadius: 6,
                            border: "1px solid #ddd", fontSize: 11, fontFamily: "'Cinzel',serif",
                            marginTop: 2,
                            background: disabled ? "#f5f5f5" : "#fff",
                            color: disabled ? "#bbb" : "#333",
                            cursor: disabled ? "not-allowed" : "pointer",
                          }}>
                          <option value="">{disabled && tokenRace ? tf('no_clan_available') : tf('none_dash')}</option>
                          {clans.map(c => (
                            <option key={c} value={c}>{c}</option>
                          ))}
                        </select>
                      </div>
                    );
                  })()}
                  <div>
                    <label style={{ fontSize: 8, color: "#888", letterSpacing: 1 }}>{tf('token_name_label')}</label>
                    <input type="text" value={tokenName} onChange={e => setTokenName(e.target.value)}
                      placeholder={tf('token_name_placeholder')}
                      style={{ width: "100%", padding: "6px 8px", borderRadius: 6, border: "1px solid #ddd", fontSize: 11, fontFamily: "'Cinzel',serif", marginTop: 2 }} />
                  </div>
                </div>

                {/* Stats par défaut du token (override possible par carte) */}
                <div style={{ marginTop: 10, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  <div>
                    <label style={{ fontSize: 8, color: "#888", letterSpacing: 1 }}>{tf('default_attack')}</label>
                    <input type="number" min={0} max={20} value={tokenAttack}
                      onChange={e => setTokenAttack(Math.max(0, parseInt(e.target.value) || 0))}
                      style={{ width: "100%", padding: "6px 8px", borderRadius: 6, border: "1px solid #ddd", fontSize: 11, fontFamily: "'Cinzel',serif", marginTop: 2, color: "#e74c3c" }} />
                  </div>
                  <div>
                    <label style={{ fontSize: 8, color: "#888", letterSpacing: 1 }}>{tf('default_defense')}</label>
                    <input type="number" min={1} max={20} value={tokenHealth}
                      onChange={e => setTokenHealth(Math.max(1, parseInt(e.target.value) || 1))}
                      style={{ width: "100%", padding: "6px 8px", borderRadius: 6, border: "1px solid #ddd", fontSize: 11, fontFamily: "'Cinzel',serif", marginTop: 2, color: "#f1c40f" }} />
                  </div>
                </div>

                {/* Keywords */}
                <div style={{ marginTop: 10, position: "relative" }}>
                  <label style={{ fontSize: 8, color: "#888", letterSpacing: 1 }}>{tf('token_abilities')}</label>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 3, marginTop: 4, alignItems: "center" }}>
                    {/* Catalogue ouvert à tout ce qui se déclenche sur un
                        jeton : passifs/auras, râles d'agonie, et les capacités
                        curées à condition de leur donner un DÉCLENCHEUR
                        explicite (💀 mort, ⟲ activation, ↩ retour, ⌛ fin de
                        tour, ⚔ attaque). Le mode « à l'invocation » n'existe
                        pas ici : un token est poussé sur le plateau sans passer
                        par le dispatch d'entrée en jeu, l'effet serait un no-op
                        SILENCIEUX. Le palier reste lisible au survol : à
                        l'admin de doser, un token étant gratuit et souvent
                        produit en série. */}
                    {Object.entries(KEYWORDS)
                      // On affiche aussi ce qui est DÉJÀ posé sur le template
                      // même si ce n'est plus authorable : sans ça la capacité
                      // resterait en base, invisible et impossible à retirer
                      // depuis le formulaire.
                      .filter(([kwName]) => isTokenAuthorable(FORGE_TO_GAME_KEYWORD[kwName] ?? kwName) || tokenKeywords.includes(kwName))
                      // Tri alphabétique FR : `localeCompare` avec la locale
                      // explicite, sinon les libellés accentués (Épargne,
                      // Héritage, Métamorphose…) partent en fin de liste sur un
                      // tri binaire. `numeric` n'a pas lieu d'être ici, les X
                      // sont des marqueurs, pas des valeurs.
                      .sort(([a], [b]) => a.localeCompare(b, "fr", { sensitivity: "base" }))
                      .map(([kwName, kwDef]) => {
                      const active = tokenKeywords.includes(kwName);
                      const engineIdChip = FORGE_TO_GAME_KEYWORD[kwName] ?? kwName;
                      const besoinMode = tokenRequiresMode(engineIdChip);
                      // Inerte = ne partira jamais sur ce jeton : soit la
                      // capacité n'est plus authorable, soit c'est une curée
                      // laissée sans déclencheur (elle resterait « à
                      // l'invocation », le seul mode qui ne part pas).
                      const inerte = !isTokenAuthorable(engineIdChip)
                        || (active && besoinMode && !tokenModes[kwName]);
                      // Palier ≥2 : liseré ambre pour signaler une capacité
                      // taillée pour une carte payante, pas pour un jeton.
                      const highTier = kwDef.minTier >= 2;
                      const scalable = kwDef.scalable;
                      const engineId = FORGE_TO_GAME_KEYWORD[kwName] ?? kwName;
                      const isXY = XY_ABILITY_IDS.has(engineId);
                      return (
                        <span key={kwName} style={{ display: "inline-flex", alignItems: "center" }}>
                        <button onClick={() => {
                          setTokenKeywords(prev => active ? prev.filter(k => k !== kwName) : [...prev, kwName]);
                          // À la sélection d'une capacité curée, on pose
                          // d'office le premier déclencheur autorisé : laisser
                          // « à l'invocation » (l'implicite côté carte) donnerait
                          // une capacité morte sur un jeton. Désélection → on
                          // nettoie le mode pour ne pas le ressusciter plus tard.
                          setTokenModes(prev => {
                            const next = { ...prev };
                            if (active) { delete next[kwName]; return next; }
                            if (besoinMode && !next[kwName]) {
                              const dispo = [...(CURATED_KEYWORD_MODES[kwName] ?? new Set<string>())]
                                .filter(m => TOKEN_FIRING_MODES.has(m));
                              if (dispo.length) next[kwName] = dispo[0];
                            }
                            return next;
                          });
                        }}
                          onMouseEnter={(e) => {
                            const rect = e.currentTarget.getBoundingClientRect();
                            setHoveredKw({ id: kwName, rect });
                          }}
                          onMouseLeave={() => setHoveredKw(null)}
                          title={inerte ? "Ne se déclenche PAS sur un jeton (effet à l'invocation) — à retirer" : undefined}
                          style={{
                            padding: "2px 6px", cursor: "pointer", fontSize: 8,
                            borderRadius: active && scalable ? "4px 0 0 4px" : 4,
                            fontFamily: "'Cinzel',serif", fontWeight: active ? 700 : 400,
                            background: inerte ? "#c0392b18" : active ? "#33333318" : "#fff",
                            border: `1px solid ${inerte ? "#c0392b" : active ? "#333" : highTier ? "#e0c070" : "#e0e0e0"}`,
                            color: inerte ? "#c0392b" : active ? "#333" : highTier ? "#b08a30" : "#aaa",
                            textDecoration: inerte ? "line-through" : undefined,
                          }}>{kwName}</button>
                        {/* X (et Y pour les capacités à couple) — persistés dans
                            keyword_instances. Sans eux le moteur retombe sur un
                            défaut dérivé du coût en mana, nul pour un token. */}
                        {active && scalable && (
                          <input
                            type="number" min={0} max={20}
                            title={isXY ? "X (ATK)" : "X"}
                            value={tokenXValues[kwName] ?? 1}
                            onChange={e => setTokenXValues(prev => ({ ...prev, [kwName]: Math.max(0, Math.min(20, parseInt(e.target.value) || 0)) }))}
                            style={{
                              width: 30, padding: "2px 3px", borderRadius: isXY ? 0 : "0 4px 4px 0",
                              border: "1px solid #333", borderLeft: "none",
                              background: "#33333308", color: "#333",
                              fontSize: 9, fontFamily: "'Cinzel',serif", fontWeight: 700,
                              textAlign: "center", outline: "none",
                            }}
                          />
                        )}
                        {active && scalable && isXY && (
                          <input
                            type="number" min={0} max={20}
                            title="Y (PV)"
                            value={tokenYValues[kwName] ?? 1}
                            onChange={e => setTokenYValues(prev => ({ ...prev, [kwName]: Math.max(0, Math.min(20, parseInt(e.target.value) || 0)) }))}
                            style={{
                              width: 30, padding: "2px 3px", borderRadius: "0 4px 4px 0",
                              border: "1px solid #333", borderLeft: "none",
                              background: "#f1c40f18", color: "#8a6d0b",
                              fontSize: 9, fontFamily: "'Cinzel',serif", fontWeight: 700,
                              textAlign: "center", outline: "none",
                            }}
                          />
                        )}
                        {/* Positionnement : la place exigée, comme sur une carte. */}
                        {active && FORGE_TO_GAME_KEYWORD[kwName] === "positionnement" && (
                          <span style={{ marginLeft: 4 }}>
                            <PositionButtons
                              value={positionValide(tokenPositions[kwName])}
                              onChange={(v) => setTokenPositions(prev => ({ ...prev, [kwName]: v }))}
                            />
                          </span>
                        )}
                        {/* Déclencheur — mêmes symboles et mêmes couleurs que le
                            picker des cartes, moins ⚡ « à l'invocation » qui ne
                            part pas sur un jeton. L'ensemble autorisé vient de
                            CURATED_KEYWORD_MODES (qui applique déjà la
                            restriction « sur plateau » des capacités exigeant
                            leur source en jeu). */}
                        {active && besoinMode && (
                          <span style={{ display: "inline-flex", gap: 2, marginLeft: 4 }}>
                            {(["death", "tap", "return", "end_of_turn", "start_of_turn", "attack", "low_hp", "wound"] as const).map(mode => {
                              const autorise = (CURATED_KEYWORD_MODES[kwName]?.has(mode) ?? false) && TOKEN_FIRING_MODES.has(mode);
                              const actif = tokenModes[kwName] === mode;
                              const couleur = mode === "death" ? "#a83232" : mode === "tap" ? "#F68D09" : mode === "return" ? "#3a7dd4" : mode === "attack" ? "#E735F6" : mode === "low_hp" ? "#8B5CF6" : mode === "wound" ? "#B6E62E" : mode === "start_of_turn" ? "#A9B8CC" : "#2faa3f";
                              const sym = mode === "death" ? "💀" : mode === "tap" ? "⟲" : mode === "return" ? "↩" : mode === "attack" ? "⚔" : mode === "low_hp" ? "🩸" : mode === "wound" ? "🩹" : mode === "start_of_turn" ? "🌅" : "⌛";
                              const titre = mode === "death" ? tf('mode_title_death') : mode === "tap" ? tf('mode_title_tap') : mode === "return" ? tf('mode_title_return') : mode === "attack" ? tf('mode_title_attack') : mode === "low_hp" ? tf('mode_title_low_hp') : mode === "wound" ? tf('mode_title_wound') : mode === "start_of_turn" ? tf('mode_title_start_of_turn') : tf('mode_title_end_of_turn');
                              return (
                                <button key={mode} disabled={!autorise} title={titre}
                                  onClick={() => setTokenModes(prev => ({ ...prev, [kwName]: mode }))}
                                  style={{
                                    width: 18, height: 18, borderRadius: 3,
                                    background: actif ? couleur : "transparent",
                                    border: `1px solid ${autorise ? couleur : "#ddd"}`,
                                    color: actif ? "#fff" : (autorise ? couleur : "#ccc"),
                                    fontSize: 9, fontWeight: 700, cursor: autorise ? "pointer" : "not-allowed",
                                    padding: 0, lineHeight: 1, opacity: autorise ? 1 : 0.4,
                                  }}>{sym}</button>
                              );
                            })}
                          </span>
                        )}
                        </span>
                      );
                    })}
                  </div>
                  {/* Keyword tooltip — same shape as the manual-mode forge.
                      Rendered here too so the token tab gets the descriptions
                      without needing the manual-mode block to be mounted. */}
                  {hoveredKw && KEYWORDS[hoveredKw.id] && (() => {
                    const kwDef = KEYWORDS[hoveredKw.id];
                    const tierLabel = ["Commune+", "Peu Commune+", "Rare+", "Épique+", "Unique"][kwDef.minTier] || "";
                    return (
                      <div style={{
                        position: "fixed",
                        left: Math.min(hoveredKw.rect.left, window.innerWidth - 280),
                        top: hoveredKw.rect.bottom + 6,
                        zIndex: 9999,
                        width: 260,
                        padding: "10px 12px",
                        background: "#1a1a2e",
                        border: "1px solid rgba(200,168,78,0.4)",
                        borderRadius: 8,
                        boxShadow: "0 4px 20px rgba(0,0,0,0.5), 0 0 8px rgba(200,168,78,0.15)",
                        pointerEvents: "none",
                      }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}>
                          <KeywordIcon symbol={KEYWORD_SYMBOLS[hoveredKw.id] || "✦"} size={16} keyword={CREATURE_LABEL_TO_ENGINE_ID[hoveredKw.id] ?? hoveredKw.id} />
                          <span style={{ fontSize: 13, color: "#c8a84e", fontWeight: 700, fontFamily: "'Cinzel',serif" }}>{hoveredKw.id}</span>
                        </div>
                        <div style={{ fontSize: 12, color: "#ddd", lineHeight: 1.5, fontFamily: "'Crimson Text',serif", marginBottom: 8 }}>
                          {kwDef.desc}
                        </div>
                        <div style={{ display: "flex", gap: 8, fontSize: 10, color: "#999" }}>
                          <span>{tf('tier_label')} <strong style={{ color: "#bbb" }}>{tierLabel}</strong></span>
                          <span>{tf('cost_label')} <strong style={{ color: "#bbb" }}>{tf('points_value', { pts: kwDef.cost })}</strong>{kwDef.costPerX > 0 && <> (+{kwDef.costPerX}/X)</>}</span>
                          <span style={{ color: kwDef.zone === "Terrain" ? "#4caf50" : kwDef.zone === "Cimetière" ? "#9b59b6" : kwDef.zone === "Main" ? "#3498db" : "#f39c12" }}>
                            {kwDef.zone}
                          </span>
                        </div>
                      </div>
                    );
                  })()}
                </div>

                {/* Prompt generation */}
                <div style={{ marginTop: 10 }}>
                  <label style={{ fontSize: 8, color: "#888", letterSpacing: 1 }}>{tf('image_prompt_label')}</label>
                  <div style={{ display: "flex", gap: 6, marginTop: 4 }}>
                    <textarea value={tokenPrompt} onChange={e => setTokenPrompt(e.target.value)}
                      placeholder={tf('auto_prompt_placeholder')}
                      style={{ flex: 1, minHeight: 60, padding: 6, borderRadius: 6, border: "1px solid #ddd", fontSize: 10, fontFamily: "monospace", resize: "vertical" }} />
                  </div>
                  <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                    <button onClick={generateTokenPrompt} disabled={!tokenRace}
                      style={{ padding: "4px 12px", borderRadius: 5, border: "1px solid #ddd", background: "#fff", color: tokenRace ? "#666" : "#ccc", fontSize: 9, fontFamily: "'Cinzel',serif", cursor: tokenRace ? "pointer" : "default" }}>
                      {tf('auto_prompt')}
                    </button>
                    <button onClick={generateTokenImage} disabled={!tokenPrompt || tokenGenerating}
                      style={{ padding: "4px 12px", borderRadius: 5, border: "none", background: tokenPrompt && !tokenGenerating ? "linear-gradient(135deg, #6c5ce7, #a855f7)" : "#e0e0e0", color: "#fff", fontSize: 9, fontFamily: "'Cinzel',serif", fontWeight: 700, cursor: tokenPrompt && !tokenGenerating ? "pointer" : "default" }}>
                      {tokenGenerating ? tf('generating') : tf('generate_image')}
                    </button>
                  </div>
                </div>

                {/* Image upload OR generated preview */}
                <div style={{ marginTop: 10 }}>
                  <label style={{ fontSize: 8, color: "#888", letterSpacing: 1 }}>{tf('or_upload_image')}</label>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 4 }}>
                    <input type="file" accept=".png,.jpg,.jpeg,.webp"
                      onChange={e => {
                        const f = e.target.files?.[0];
                        if (f) {
                          const reader = new FileReader();
                          reader.onload = () => {
                            const dataUrl = reader.result as string;
                            setTokenImageBase64(dataUrl.split(",")[1]);
                            setTokenImageMime(f.type);
                            setTokenImagePreview(URL.createObjectURL(f));
                          };
                          reader.readAsDataURL(f);
                        }
                      }}
                      style={{ fontSize: 10 }} />
                  </div>
                </div>

                {/* Preview */}
                {tokenImagePreview && (
                  <div style={{ marginTop: 10, textAlign: "center" }}>
                    <img src={tokenImagePreview} alt={tf('preview')} style={{ maxWidth: 200, maxHeight: 200, objectFit: "cover", borderRadius: 8, border: "2px solid #ddd" }} />
                  </div>
                )}

                {/* EFFETS COMPOSÉS — le même éditeur que les cartes.
                    Un jeton ne pouvait porter que des mots-clés du registre :
                    tout ce que l'éditeur composé sait exprimer lui était fermé,
                    et il ne pouvait donc jamais faire autre chose que ce qu'un
                    mot-clé existant nommait déjà.
                    `pourToken` retire « à l'entrée » : un jeton n'entre pas en
                    jeu par une pose, l'effet y serait muet. */}
                <div style={{ marginTop: 14, paddingTop: 12, borderTop: "1px solid #eee" }}>
                  <div style={{ fontSize: 8, color: "#8a6d3b", letterSpacing: 1.5, fontWeight: 700, marginBottom: 4 }}>
                    ✨ {tf('composed_effects_heading')}
                  </div>
                  <p style={{ fontSize: 9, color: "#aaa", margin: "0 0 8px", lineHeight: 1.5 }}>
                    {tf('token_composed_hint')}
                  </p>
                  <ComposedEffectsEditor
                    value={tokenComposed}
                    onChange={setTokenComposed}
                    isUnit
                    pourToken
                    tokenTemplates={tokenTemplates}
                  />
                </div>

                {/* Actions */}
                <div style={{ marginTop: 12, display: "flex", gap: 8 }}>
                  <button onClick={saveTokenTemplate} disabled={!tokenRace || !tokenName || tokenSaving}
                    style={{ padding: "6px 16px", borderRadius: 6, border: "none", background: "#333", color: "#fff", fontSize: 10, fontFamily: "'Cinzel',serif", fontWeight: 700, cursor: "pointer", opacity: (!tokenRace || !tokenName || tokenSaving) ? 0.4 : 1 }}>
                    {tokenSaving ? tf('saving') : tokenEditId ? tf('update') : tf('create2')}
                  </button>
                  {tokenEditId && (
                    <button onClick={() => { setTokenEditId(null); setTokenRace(""); setTokenFaction(""); setTokenName(""); setTokenComposed([]); setTokenImageBase64(null); setTokenImageMime(null); setTokenImagePreview(null); setTokenPrompt(""); }}
                      style={{ padding: "6px 16px", borderRadius: 6, border: "1px solid #ddd", background: "#fff", color: "#888", fontSize: 10, fontFamily: "'Cinzel',serif", cursor: "pointer" }}>
                      {tf('cancel')}
                    </button>
                  )}
                </div>
              </div>

              {/* List */}
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
                  <span style={{ fontSize: 10, color: "#666", letterSpacing: 1, fontWeight: 700 }}>
                    {tf('existing_templates', { count: tokenTemplates.length })}
                  </span>
                  <button onClick={loadTokenTemplates} style={{ padding: "4px 12px", borderRadius: 5, border: "1px solid #ddd", background: "#fff", color: "#666", fontSize: 9, fontFamily: "'Cinzel',serif", cursor: "pointer" }}>
                    {tf('load_refresh')}
                  </button>
                </div>
                {tokenTemplates.length === 0 && (
                  <div style={{ color: "#ccc", fontSize: 11, textAlign: "center", padding: 20 }}>{tf('no_template')}</div>
                )}
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))", gap: 10 }}>
                  {tokenTemplates.map(t => (
                    <div key={t.id} style={{ border: "1px solid #e0e0e0", borderRadius: 8, overflow: "hidden", background: "#fff" }}>
                      {t.image_url ? (
                        // Remote token art via next/image so the grid fetches a
                        // small (~200px) variant instead of the full-res original.
                        <div style={{ position: "relative", width: "100%", height: 120 }}>
                          <Image src={t.image_url} alt={t.name} fill sizes="200px" quality={75} style={{ objectFit: "cover" }} />
                        </div>
                      ) : (
                        <div style={{ width: "100%", height: 120, background: "#f0f0f0", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 30 }}>⚔️</div>
                      )}
                      <div style={{ padding: 8 }}>
                        <div style={{ fontSize: 11, fontWeight: 700 }}>{t.name}</div>
                        <div style={{ fontSize: 9, color: "#888" }}>
                          {t.race}
                          {t.clan && <> · <span style={{ color: "#a87000" }}>{t.clan}</span></>}
                          {" · "}
                          <span style={{ color: "#e74c3c" }}>{t.attack}</span>
                          /
                          <span style={{ color: "#f1c40f" }}>{t.health}</span>
                        </div>
                        {/* Repère des effets composés : sans lui, deux templates
                            de mêmes stats sont indiscernables dans la grille,
                            et il faut ouvrir chacun pour savoir lequel agit. */}
                        {(t.capabilities?.filter(c => !!c.composed).length ?? 0) > 0 && (
                          <div style={{ fontSize: 9, color: "#8a6d3b", marginTop: 3 }}>
                            ✨ {t.capabilities!.filter(c => !!c.composed).length} {tf('composed_effects_heading').toLowerCase()}
                          </div>
                        )}
                        <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                          <button onClick={() => { setTokenEditId(t.id); setTokenRace(t.race); setTokenFaction(t.faction ?? ""); setTokenClan(t.clan ?? ""); setTokenName(t.name); setTokenAttack(t.attack ?? 1); setTokenHealth(t.health ?? 1); setTokenKeywords(t.keywords?.map(k => GAME_TO_FORGE_KEYWORD[k] || k) ?? []);
                            // Rechargement des X/Y : keyword_instances est keyé
                            // par id MOTEUR, la grille du picker par libellé forge.
                            {
                              const xs: Record<string, number> = {}; const ys: Record<string, number> = {};
                              const ms: Record<string, KeywordMode> = {};
                              const ps: Record<string, Position> = {};
                              for (const inst of t.keyword_instances ?? []) {
                                const label = GAME_TO_FORGE_KEYWORD[inst.id] ?? inst.id;
                                if (inst.x != null) xs[label] = inst.x;
                                if (inst.y != null) ys[label] = inst.y;
                                if (inst.mode) ms[label] = inst.mode;
                                if (inst.position) ps[label] = positionValide(inst.position);
                              }
                              setTokenXValues(xs); setTokenYValues(ys); setTokenModes(ms); setTokenPositions(ps);
                            }
                            // Effets composés : seuls ceux qui en portent un.
                            // Les capacités dérivées des mots-clés ont déjà leur
                            // propre grille juste au-dessus.
                            setTokenComposed((t.capabilities ?? []).filter(c => !!c.composed));
                            setTokenImagePreview(t.image_url); setTokenImageBase64(null); setTokenImageMime(null); setTokenPrompt(""); }}
                            style={{ fontSize: 8, padding: "2px 8px", borderRadius: 4, border: "1px solid #ddd", background: "#fff", color: "#666", cursor: "pointer", fontFamily: "'Cinzel',serif" }}>
                            {tf('edit')}
                          </button>
                          <button onClick={() => deleteTokenTemplate(t.id)}
                            style={{ fontSize: 8, padding: "2px 8px", borderRadius: 4, border: "1px solid #f5a3a3", background: "#fde8e8", color: "#e74c3c", cursor: "pointer", fontFamily: "'Cinzel',serif" }}>
                            {tf('remove')}
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ── CARD BACKS ── */}
        {tab === "card-backs" && (
          <div style={{ flex: 1, padding: 22, overflowY: "auto" }}>
            <div style={{ maxWidth: 780, margin: "0 auto" }}>
              <h2 style={{ fontSize: 16, fontWeight: 700, marginBottom: 16, letterSpacing: 2 }}>{tf('generate_card_back_title')}</h2>

              {cbMessage && (
                <div style={{
                  padding: "8px 14px", borderRadius: 8, fontSize: 10, marginBottom: 12,
                  background: cbMessage.ok ? "#e8f8f0" : "#fde8e8",
                  border: `1px solid ${cbMessage.ok ? "#a3e4c1" : "#f5a3a3"}`,
                  color: cbMessage.ok ? "#27ae60" : "#e74c3c",
                  fontFamily: "'Crimson Text',serif",
                }}>{cbMessage.msg}</div>
              )}

              <div style={{ display: "grid", gridTemplateColumns: "1fr 300px", gap: 18 }}>
                {/* Left: form */}
                <div style={{ border: "1px solid #e0e0e0", borderRadius: 8, padding: 16, background: "#fafafa" }}>
                  <div style={{ fontSize: 10, color: "#666", letterSpacing: 1, marginBottom: 10, fontWeight: 700 }}>
                    {tf('metadata')}
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                    <div style={{ gridColumn: "span 2" }}>
                      <label style={{ fontSize: 8, color: "#888", letterSpacing: 1 }}>{tf('name_label')}</label>
                      <input type="text" value={cbName} onChange={e => setCbName(e.target.value)}
                        placeholder={tf('card_back_name_placeholder')}
                        style={{ width: "100%", padding: "6px 8px", borderRadius: 6, border: "1px solid #ddd", fontSize: 11, fontFamily: "'Cinzel',serif", marginTop: 2 }} />
                    </div>
                    <div>
                      <label style={{ fontSize: 8, color: "#888", letterSpacing: 1 }}>{tf('faction_label')}</label>
                      <select value={cbFaction} onChange={e => { setCbFaction(e.target.value); setCbRace(""); setCbClan(""); }}
                        style={{ width: "100%", padding: "6px 8px", borderRadius: 6, border: "1px solid #ddd", fontSize: 11, fontFamily: "'Cinzel',serif", marginTop: 2 }}>
                        <option value="">{tf('none_dash_f')}</option>
                        {Object.entries(FACTIONS).map(([id, f]) => (
                          <option key={id} value={id}>{f.emoji} {f.displayName}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label style={{ fontSize: 8, color: "#888", letterSpacing: 1 }}>{tf('race_label')}</label>
                      <select value={cbRace} onChange={e => { setCbRace(e.target.value); setCbClan(""); }}
                        style={{ width: "100%", padding: "6px 8px", borderRadius: 6, border: "1px solid #ddd", fontSize: 11, fontFamily: "'Cinzel',serif", marginTop: 2 }}>
                        <option value="">{tf('none_dash_f')}</option>
                        {cbFactionRaces.map(r => <option key={r} value={r}>{r}</option>)}
                      </select>
                    </div>
                    {cbFactionClans.length > 0 && (
                      <div style={{ gridColumn: "span 2" }}>
                        <label style={{ fontSize: 8, color: "#888", letterSpacing: 1 }}>{tf('clan_label')}</label>
                        <select value={cbClan} onChange={e => setCbClan(e.target.value)}
                          style={{ width: "100%", padding: "6px 8px", borderRadius: 6, border: "1px solid #ddd", fontSize: 11, fontFamily: "'Cinzel',serif", marginTop: 2 }}>
                          <option value="">{tf('none_dash')}</option>
                          {cbFactionClans.map(c => <option key={c} value={c}>{c}</option>)}
                        </select>
                      </div>
                    )}
                    <div>
                      <label style={{ fontSize: 8, color: "#888", letterSpacing: 1 }}>{tf('rarity_label')}</label>
                      <select value={cbMois ? DU_MOIS : cbRarity} onChange={e => {
                        if (e.target.value === DU_MOIS) {
                          setCbMois(moisLibresAbo[0] ?? null);
                          setCbIsDefault(false);
                          return;
                        }
                        setCbMois(null);
                        const r = e.target.value;
                        setCbRarity(r);
                        setCbMaxPrints(r === "Commune" ? null : (CB_DEFAULT_MAX_PRINTS[r] ?? null));
                        if (r !== "Commune") setCbIsDefault(false);
                      }}
                        style={{ width: "100%", padding: "6px 8px", borderRadius: 6, border: "1px solid #ddd", fontSize: 11, fontFamily: "'Cinzel',serif", marginTop: 2 }}>
                        {["Commune", "Peu Commune", "Rare", "Épique", "Légendaire"].map(r => <option key={r} value={r}>{getRarityLabel(r)}</option>)}
                        <option value={DU_MOIS} disabled={moisLibresAbo.length === 0}>Dos du mois (abonnement)</option>
                      </select>
                    </div>
                    {cbMois && (
                      <div>
                        <label style={{ fontSize: 8, color: "#888", letterSpacing: 1 }}>MOIS DE L&apos;ÉDITION</label>
                        <select value={cbMois} onChange={e => setCbMois(e.target.value)} title={AIDE_DU_MOIS}
                          style={{ width: "100%", padding: "6px 8px", borderRadius: 6, border: "1px solid #ddd", fontSize: 11, fontFamily: "'Cinzel',serif", marginTop: 2 }}>
                          <OptionsMois mois={moisLibresAbo} editions={editionsAbo} cle="card_back_id" />
                        </select>
                        <div style={{ fontSize: 9, color: "#888", marginTop: 3, lineHeight: 1.4 }}>{AIDE_DU_MOIS}</div>
                      </div>
                    )}
                    {!cbMois && cbRarity !== "Commune" && (
                      <div>
                        <label style={{ fontSize: 8, color: "#888", letterSpacing: 1 }}>{tf('copies_label')}</label>
                        <input type="number" min={1} value={cbMaxPrints ?? ""}
                          onChange={e => setCbMaxPrints(e.target.value ? Number(e.target.value) : null)}
                          style={{ width: "100%", padding: "6px 8px", borderRadius: 6, border: "1px solid #ddd", fontSize: 11, fontFamily: "'Cinzel',serif", marginTop: 2 }} />
                      </div>
                    )}
                    {!cbMois && cbRarity === "Commune" && (
                      <div style={{ display: "flex", alignItems: "center", paddingTop: 18 }}>
                        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 10, color: "#333", cursor: "pointer" }}>
                          <input type="checkbox" checked={cbIsDefault} onChange={e => setCbIsDefault(e.target.checked)} />
                          {tf('default_checkbox')}
                        </label>
                      </div>
                    )}
                  </div>

                  {/* Cadre standard composé sur l'illustration après génération */}
                  <div style={{ marginTop: 12 }}>
                    <label style={{ fontSize: 8, color: "#888", letterSpacing: 1 }}>{tf('frame_label')}</label>
                    <select
                      value={cbFrameId}
                      onChange={async (e) => {
                        const newId = e.target.value;
                        setCbFrameId(newId);
                        // Recompose whatever's currently previewed against
                        // the new frame so the admin can see the swap live.
                        const newFrame = getCardBackFrame(newId);
                        if (cbVariations.length > 0) {
                          // Recompose each variation from its own existing
                          // framed image — loses a tiny bit of quality vs
                          // regenerating but avoids another API round-trip.
                          const rebuilt: CbVariation[] = [];
                          for (const v of cbVariations) {
                            try {
                              const r = await composeCardBack(v.base64, v.mime, newFrame);
                              rebuilt.push({
                                base64: r.base64,
                                mime: r.mime,
                                url: `data:${r.mime};base64,${r.base64}`,
                              });
                            } catch {
                              rebuilt.push(v);
                            }
                          }
                          setCbVariations(rebuilt);
                          // Refresh focused preview.
                          const idx = cbSelectedIdxs[cbSelectedIdxs.length - 1] ?? 0;
                          const focus = rebuilt[idx];
                          if (focus) {
                            setCbImageBase64(focus.base64);
                            setCbImageMime(focus.mime);
                            setCbImagePreview(focus.url);
                          }
                        } else if (cbImageBase64 && cbImageMime) {
                          try {
                            const r = await composeCardBack(cbImageBase64, cbImageMime, newFrame);
                            setCbImageBase64(r.base64);
                            setCbImageMime(r.mime);
                            setCbImagePreview(`data:${r.mime};base64,${r.base64}`);
                          } catch { /* ignore */ }
                        }
                      }}
                      style={{ width: "100%", padding: "6px 8px", borderRadius: 6, border: "1px solid #ddd", fontSize: 11, fontFamily: "'Cinzel',serif", marginTop: 2 }}>
                      {CARD_BACK_FRAMES.map((f) => (
                        <option key={f.id} value={f.id}>{f.label}</option>
                      ))}
                    </select>
                    <div style={{ fontSize: 9, color: "#888", marginTop: 3, fontStyle: "italic" }}>
                      {tf('frame_hint')}
                    </div>
                  </div>

                  {/* Mode de génération (1 ou 3 variantes) */}
                  <div style={{ marginTop: 12 }}>
                    <label style={{ fontSize: 8, color: "#888", letterSpacing: 1 }}>{tf('generation_mode')}</label>
                    <div style={{ display: "flex", gap: 6, marginTop: 4 }}>
                      {([[1, tf('one_variant')], [3, tf('three_variants')]] as const).map(([val, label]) => (
                        <button key={val} type="button" onClick={() => setCbVariantMode(val)}
                          style={{
                            flex: 1, padding: "6px 10px", borderRadius: 5, cursor: "pointer", fontSize: 10,
                            fontFamily: "'Cinzel',serif", fontWeight: cbVariantMode === val ? 700 : 400,
                            background: cbVariantMode === val ? "#33333318" : "#fff",
                            border: `1px solid ${cbVariantMode === val ? "#333" : "#e0e0e0"}`,
                            color: cbVariantMode === val ? "#333" : "#999",
                          }}>
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Instructions additionnelles */}
                  <div style={{ marginTop: 12 }}>
                    <label style={{ fontSize: 8, color: "#888", letterSpacing: 1 }}>{tf('extra_instructions')}</label>
                    <textarea value={cbInstructions} onChange={e => setCbInstructions(e.target.value)}
                      placeholder={tf('card_back_instructions_placeholder')}
                      style={{ width: "100%", minHeight: 50, padding: 6, borderRadius: 6, border: "1px solid #ddd", fontSize: 10, fontFamily: "'Crimson Text',serif", marginTop: 4, resize: "vertical" }} />
                  </div>

                  {/* Reference image (optional) — guides the AI without replacing the prompt */}
                  <div style={{ marginTop: 12, display: "flex", alignItems: "center", gap: 10 }}>
                    {cbRefImagePreview ? (
                      <div style={{ width: 72, height: 72, borderRadius: 6, overflow: "hidden", border: "1px solid #27ae60", flexShrink: 0 }}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={cbRefImagePreview} alt={tf('reference')} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                      </div>
                    ) : (
                      <div style={{ width: 72, height: 72, borderRadius: 6, border: "2px dashed #ddd", background: "#fafafa", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 9, color: "#bbb", fontFamily: "'Cinzel',serif", flexShrink: 0, textAlign: "center", padding: 4 }}>
                        {tf('no_reference')}
                      </div>
                    )}
                    <div style={{ display: "flex", flexDirection: "column", gap: 4, flex: 1 }}>
                      <span style={{ fontSize: 8, color: "#888", letterSpacing: 1 }}>{tf('reference_image_optional')}</span>
                      <span style={{ fontSize: 9, color: "#777", fontFamily: "'Crimson Text',serif", lineHeight: 1.3 }}>
                        {tf('reference_image_hint2')}
                      </span>
                      <div style={{ display: "flex", gap: 6, marginTop: 2 }}>
                        <label style={{ padding: "4px 10px", borderRadius: 5, border: "1px solid #ddd", background: "#fff", color: "#666", fontSize: 9, fontFamily: "'Cinzel',serif", cursor: "pointer" }}>
                          {cbRefImagePreview ? tf('replace') : tf('choose_image')}
                          <input type="file" accept="image/*" onChange={handleCardBackRefImageChange} style={{ display: "none" }} />
                        </label>
                        {cbRefImagePreview && (
                          <button type="button" onClick={clearCardBackRefImage}
                            style={{ padding: "4px 10px", borderRadius: 5, border: "1px solid #f5a3a3", background: "#fff", color: "#e74c3c", fontSize: 9, fontFamily: "'Cinzel',serif", cursor: "pointer" }}>
                            {tf('remove_image')}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Prompt */}
                  <div style={{ marginTop: 12 }}>
                    <label style={{ fontSize: 8, color: "#888", letterSpacing: 1 }}>{tf('image_prompt_label')}</label>
                    <textarea value={cbPrompt} onChange={e => setCbPrompt(e.target.value)}
                      placeholder={tf('auto_prompt_placeholder')}
                      style={{ width: "100%", minHeight: 90, padding: 6, borderRadius: 6, border: "1px solid #ddd", fontSize: 9.5, fontFamily: "monospace", marginTop: 4, resize: "vertical" }} />
                    <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                      <button onClick={generateCardBackPrompt}
                        style={{ padding: "4px 12px", borderRadius: 5, border: "1px solid #ddd", background: "#fff", color: "#666", fontSize: 9, fontFamily: "'Cinzel',serif", cursor: "pointer" }}>
                        {tf('auto_prompt')}
                      </button>
                      <button onClick={generateCardBackImage} disabled={!cbPrompt || cbGenerating}
                        style={{ padding: "4px 12px", borderRadius: 5, border: "none", background: cbPrompt && !cbGenerating ? "linear-gradient(135deg, #6c5ce7, #a855f7)" : "#e0e0e0", color: "#fff", fontSize: 9, fontFamily: "'Cinzel',serif", fontWeight: 700, cursor: cbPrompt && !cbGenerating ? "pointer" : "default" }}>
                        {cbGenerating ? tf('generating') : tf('generate_image')}
                      </button>
                      <label style={{ padding: "4px 12px", borderRadius: 5, border: "1px solid #ddd", background: "#fff", color: "#666", fontSize: 9, fontFamily: "'Cinzel',serif", cursor: "pointer" }}>
                        {tf('manual_upload')}
                        <input type="file" accept="image/*" onChange={handleCardBackFileChange} style={{ display: "none" }} />
                      </label>
                    </div>
                  </div>
                </div>

                {/* Right: preview + save */}
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  {cbVariations.length > 1 ? (
                    // Multi-variant grid — click to toggle selection, any
                    // number of picks are saved when the admin hits Save.
                    <div>
                      <div style={{ fontSize: 9, color: "#888", letterSpacing: 1, marginBottom: 6 }}>
                        {tf('variants_count', { selected: cbSelectedIdxs.length, total: cbVariations.length })}
                      </div>
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(110px, 1fr))", gap: 8 }}>
                        {cbVariations.map((v, i) => {
                          const selected = cbSelectedIdxs.includes(i);
                          return (
                            <button
                              key={i}
                              type="button"
                              onClick={() => toggleCbSelection(i)}
                              style={{
                                position: "relative",
                                padding: 0,
                                borderRadius: 8,
                                overflow: "hidden",
                                aspectRatio: "2.5/3.5",
                                border: selected ? "2px solid #6c5ce7" : "2px solid transparent",
                                boxShadow: selected ? "0 0 0 1px #a855f7 inset" : "0 1px 3px rgba(0,0,0,0.08)",
                                cursor: "pointer",
                                background: "#f8f8f8",
                              }}
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={v.url} alt={tf('variant_n', { n: i + 1 })} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                              <div style={{
                                position: "absolute", top: 4, right: 4,
                                width: 18, height: 18, borderRadius: "50%",
                                background: selected ? "#6c5ce7" : "rgba(255,255,255,0.85)",
                                border: selected ? "2px solid #fff" : "1px solid #ccc",
                                display: "flex", alignItems: "center", justifyContent: "center",
                                fontSize: 10, color: selected ? "#fff" : "#999", fontWeight: 700,
                              }}>
                                {selected ? "✓" : i + 1}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : cbImagePreview ? (
                    <div style={{ width: "100%", aspectRatio: "2.5/3.5", borderRadius: 10, overflow: "hidden" }}>
                      <img
                        src={cbImagePreview}
                        alt={tf('card_back_preview')}
                        style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                      />
                    </div>
                  ) : (
                    <div style={{
                      width: "100%", aspectRatio: "2.5/3.5", borderRadius: 10,
                      border: "2px dashed #ddd", background: "#fafafa",
                      display: "flex", alignItems: "center", justifyContent: "center",
                    }}>
                      <span style={{ fontSize: 10, color: "#bbb", fontFamily: "'Cinzel',serif" }}>{tf('card_back_preview')}</span>
                    </div>
                  )}
                  {(() => {
                    const pickCount = cbVariations.length > 0 ? cbSelectedIdxs.length : (cbImageBase64 ? 1 : 0);
                    const disabled = !cbName.trim() || pickCount === 0 || cbSaving;
                    return (
                      <button onClick={saveCardBack} disabled={disabled}
                        style={{
                          padding: "10px 14px", borderRadius: 6, border: "none",
                          background: disabled ? "#e0e0e0" : "linear-gradient(135deg, #27ae60, #2ecc71)",
                          color: "#fff", fontSize: 10, fontFamily: "'Cinzel',serif", fontWeight: 700, letterSpacing: 1,
                          cursor: disabled ? "default" : "pointer",
                        }}>
                        {cbSaving
                          ? tf('saving2')
                          : pickCount > 1
                            ? tf('save_n_backs', { n: pickCount })
                            : tf('save_back')}
                      </button>
                    );
                  })()}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ── GAME BOARDS ── */}
        {tab === "boards" && (
          <div style={{ flex: 1, padding: 22, overflowY: "auto" }}>
            <div style={{ maxWidth: 1100, margin: "0 auto" }}>
              <h2 style={{ fontSize: 16, fontWeight: 700, marginBottom: 16, letterSpacing: 2 }}>{tf('generate_board_title')}</h2>

              {bdMessage && (
                <div style={{
                  padding: "8px 14px", borderRadius: 8, fontSize: 10, marginBottom: 12,
                  background: bdMessage.ok ? "#e8f8f0" : "#fde8e8",
                  border: `1px solid ${bdMessage.ok ? "#a3e4c1" : "#f5a3a3"}`,
                  color: bdMessage.ok ? "#27ae60" : "#e74c3c",
                  fontFamily: "'Crimson Text',serif",
                }}>{bdMessage.msg}</div>
              )}

              <div style={{ display: "grid", gridTemplateColumns: "1fr 420px", gap: 18 }}>
                {/* LEFT — form */}
                <div style={{ border: "1px solid #e0e0e0", borderRadius: 8, padding: 16, background: "#fafafa" }}>
                  <div style={{ fontSize: 10, color: "#666", letterSpacing: 1, marginBottom: 10, fontWeight: 700 }}>
                    {tf('metadata')}
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
                    <div style={{ gridColumn: "span 3" }}>
                      <label style={{ fontSize: 8, color: "#888", letterSpacing: 1 }}>{tf('name_label')}</label>
                      <input type="text" value={bdName} onChange={e => setBdName(e.target.value)}
                        placeholder={tf('board_name_placeholder')}
                        style={{ width: "100%", padding: "6px 8px", borderRadius: 6, border: "1px solid #ddd", fontSize: 11, fontFamily: "'Cinzel',serif", marginTop: 2 }} />
                    </div>
                    <div style={{ gridColumn: "span 3" }}>
                      <label style={{ fontSize: 8, color: "#888", letterSpacing: 1 }}>{tf('composition_style')}</label>
                      <select value={bdStyle} onChange={e => setBdStyle(e.target.value as BoardStyleId)}
                        style={{ width: "100%", padding: "6px 8px", borderRadius: 6, border: "1px solid #ddd", fontSize: 11, fontFamily: "'Cinzel',serif", marginTop: 2 }}>
                        {Object.entries(BOARD_STYLES).map(([id, def]) => (
                          <option key={id} value={id}>{def.label}</option>
                        ))}
                      </select>
                      <div style={{ fontSize: 9, color: "#888", marginTop: 3, fontStyle: "italic" }}>
                        {bdStyle === "surface"
                          ? tf('board_style_surface')
                          : bdStyle === "minimal"
                            ? tf('board_style_minimal')
                            : bdStyle === "mtgo"
                              ? tf('board_style_mtgo')
                              : tf('board_style_hearthstone')}
                      </div>
                    </div>
                    {bdStyle === "mtgo" && (
                      <div style={{ gridColumn: "span 3" }}>
                        <label style={{ fontSize: 8, color: "#888", letterSpacing: 1 }}>{tf('graveyard_image_optional')}</label>
                        <input type="file" accept="image/*"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            const img = new window.Image();
                            img.onload = () => {
                              const MAX = 512;
                              let { width, height } = img;
                              if (width > MAX || height > MAX) {
                                const ratio = Math.min(MAX / width, MAX / height);
                                width = Math.round(width * ratio);
                                height = Math.round(height * ratio);
                              }
                              const canvas = document.createElement("canvas");
                              canvas.width = width;
                              canvas.height = height;
                              const ctx = canvas.getContext("2d")!;
                              ctx.drawImage(img, 0, 0, width, height);
                              const dataUrl = canvas.toDataURL("image/webp", 0.85);
                              const base64 = dataUrl.split(",")[1];
                              setBdGraveyardBase64(base64);
                              setBdGraveyardMime("image/webp");
                              setBdGraveyardPreview(dataUrl);
                            };
                            img.src = URL.createObjectURL(file);
                          }}
                          style={{ width: "100%", fontSize: 10, marginTop: 4 }} />
                        {bdGraveyardPreview && (
                          <img src={bdGraveyardPreview} alt={tf('graveyard')}
                            style={{ width: 96, height: 136, objectFit: "cover", borderRadius: 6, border: "1px solid #9b59b6", marginTop: 6 }} />
                        )}
                        <div style={{ fontSize: 9, color: "#888", marginTop: 3, fontStyle: "italic" }}>
                          {tf('graveyard_image_hint')}
                        </div>
                      </div>
                    )}
                    <div>
                      <label style={{ fontSize: 8, color: "#888", letterSpacing: 1 }}>{tf('environment_label')}</label>
                      <select value={bdEnvPreset} onChange={e => setBdEnvPreset(e.target.value)}
                        style={{ width: "100%", padding: "6px 8px", borderRadius: 6, border: "1px solid #ddd", fontSize: 11, fontFamily: "'Cinzel',serif", marginTop: 2 }}>
                        {BOARD_ENV_PRESETS.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
                      </select>
                    </div>
                    <div>
                      <label style={{ fontSize: 8, color: "#888", letterSpacing: 1 }}>{tf('faction_optional')}</label>
                      <select value={bdFaction} onChange={e => { setBdFaction(e.target.value); setBdRace(""); setBdClan(""); }}
                        style={{ width: "100%", padding: "6px 8px", borderRadius: 6, border: "1px solid #ddd", fontSize: 11, fontFamily: "'Cinzel',serif", marginTop: 2 }}>
                        <option value="">{tf('none_dash_f')}</option>
                        {Object.entries(FACTIONS).map(([id, f]) => (
                          <option key={id} value={id}>{f.displayName}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label style={{ fontSize: 8, color: "#888", letterSpacing: 1 }}>{tf('race_optional')}</label>
                      <select value={bdRace} onChange={e => { setBdRace(e.target.value); setBdClan(""); }}
                        style={{ width: "100%", padding: "6px 8px", borderRadius: 6, border: "1px solid #ddd", fontSize: 11, fontFamily: "'Cinzel',serif", marginTop: 2 }}>
                        <option value="">{tf('none_dash_f')}</option>
                        {bdFactionRaces.map(r => <option key={r} value={r}>{r}</option>)}
                      </select>
                    </div>
                    {bdFactionClans.length > 0 && (
                      <div>
                        <label style={{ fontSize: 8, color: "#888", letterSpacing: 1 }}>{tf('clan_optional')}</label>
                        <select value={bdClan} onChange={e => setBdClan(e.target.value)}
                          style={{ width: "100%", padding: "6px 8px", borderRadius: 6, border: "1px solid #ddd", fontSize: 11, fontFamily: "'Cinzel',serif", marginTop: 2 }}>
                          <option value="">{tf('none_dash')}</option>
                          {bdFactionClans.map(c => <option key={c} value={c}>{c}</option>)}
                        </select>
                      </div>
                    )}
                    <div>
                      <label style={{ fontSize: 8, color: "#888", letterSpacing: 1 }}>{tf('rarity_label')}</label>
                      <select value={bdMois ? DU_MOIS : bdRarity} onChange={e => {
                        if (e.target.value === DU_MOIS) {
                          setBdMois(moisLibresAbo[0] ?? null);
                          setBdIsDefault(false);
                          return;
                        }
                        setBdMois(null);
                        const r = e.target.value;
                        setBdRarity(r);
                        setBdMaxPrints(r === "Commune" ? null : (BD_DEFAULT_MAX_PRINTS[r] ?? null));
                        if (r !== "Commune") setBdIsDefault(false);
                      }}
                        style={{ width: "100%", padding: "6px 8px", borderRadius: 6, border: "1px solid #ddd", fontSize: 11, fontFamily: "'Cinzel',serif", marginTop: 2 }}>
                        <option value="Commune">Commune</option>
                        <option value="Peu Commune">Peu Commune</option>
                        <option value="Rare">Rare</option>
                        <option value="Épique">Épique</option>
                        <option value="Légendaire">Unique</option>
                        <option value={DU_MOIS} disabled={moisLibresAbo.length === 0}>Plateau du mois (abonnement)</option>
                      </select>
                    </div>
                    {bdMois ? (
                      <div style={{ gridColumn: "span 3" }}>
                        <label style={{ fontSize: 8, color: "#888", letterSpacing: 1 }}>MOIS DE L&apos;ÉDITION</label>
                        <select value={bdMois} onChange={e => setBdMois(e.target.value)} title={AIDE_DU_MOIS}
                          style={{ width: "100%", padding: "6px 8px", borderRadius: 6, border: "1px solid #ddd", fontSize: 11, fontFamily: "'Cinzel',serif", marginTop: 2 }}>
                          <OptionsMois mois={moisLibresAbo} editions={editionsAbo} cle="board_id" />
                        </select>
                        <div style={{ fontSize: 9, color: "#888", marginTop: 3, lineHeight: 1.4 }}>{AIDE_DU_MOIS}</div>
                      </div>
                    ) : bdRarity !== "Commune" ? (
                      <div style={{ gridColumn: "span 3" }}>
                        <label style={{ fontSize: 8, color: "#888", letterSpacing: 1 }}>{tf('copies_label')}</label>
                        <input type="number" value={bdMaxPrints ?? ""} onChange={e => setBdMaxPrints(e.target.value ? parseInt(e.target.value) : null)}
                          placeholder={String(BD_DEFAULT_MAX_PRINTS[bdRarity] ?? "")}
                          style={{ width: "100%", padding: "6px 8px", borderRadius: 6, border: "1px solid #ddd", fontSize: 11, fontFamily: "'Cinzel',serif", marginTop: 2 }} />
                      </div>
                    ) : (
                      <div style={{ gridColumn: "span 3", display: "flex", alignItems: "center", gap: 8 }}>
                        <input type="checkbox" id="bdIsDefault" checked={bdIsDefault} onChange={e => setBdIsDefault(e.target.checked)} />
                        <label htmlFor="bdIsDefault" style={{ fontSize: 10, color: "#555", fontFamily: "'Cinzel',serif", cursor: "pointer" }}>
                          {tf('default_board_hint')}
                        </label>
                      </div>
                    )}
                    <div style={{ gridColumn: "span 3" }}>
                      <label style={{ fontSize: 8, color: "#888", letterSpacing: 1 }}>{tf('generation_mode')}</label>
                      <div style={{ display: "flex", gap: 6, marginTop: 4 }}>
                        {([[1, tf('one_variant')], [3, tf('three_variants')]] as const).map(([val, label]) => (
                          <button key={val} type="button" onClick={() => setBdVariantMode(val)}
                            style={{
                              flex: 1, padding: "6px 10px", borderRadius: 5, cursor: "pointer", fontSize: 10,
                              fontFamily: "'Cinzel',serif", fontWeight: bdVariantMode === val ? 700 : 400,
                              background: bdVariantMode === val ? "#33333318" : "#fff",
                              border: `1px solid ${bdVariantMode === val ? "#333" : "#e0e0e0"}`,
                              color: bdVariantMode === val ? "#333" : "#999",
                            }}>
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div style={{ gridColumn: "span 3" }}>
                      <label style={{ fontSize: 8, color: "#888", letterSpacing: 1 }}>{tf('extra_instructions_optional')}</label>
                      <textarea value={bdInstructions} onChange={e => setBdInstructions(e.target.value)}
                        placeholder={tf('board_instructions_placeholder')}
                        style={{ width: "100%", minHeight: 44, padding: 6, borderRadius: 6, border: "1px solid #ddd", fontSize: 10, fontFamily: "'Crimson Text',serif", marginTop: 4, resize: "vertical" }} />
                      <div style={{ fontSize: 9, color: "#888", marginTop: 3, fontStyle: "italic" }}>
                        {tf('board_instructions_hint')}
                      </div>
                    </div>

                    {/* Reference image */}
                    <div style={{ gridColumn: "span 3", display: "flex", alignItems: "center", gap: 10, marginTop: 6 }}>
                      {bdRefImagePreview ? (
                        <div style={{ width: 72, height: 72, borderRadius: 6, overflow: "hidden", border: "1px solid #27ae60", flexShrink: 0 }}>
                          <img src={bdRefImagePreview} alt={tf('reference')} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                        </div>
                      ) : (
                        <div style={{ width: 72, height: 72, borderRadius: 6, border: "2px dashed #ddd", background: "#fafafa", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 9, color: "#bbb", fontFamily: "'Cinzel',serif", flexShrink: 0, textAlign: "center", padding: 4 }}>{tf('no_reference')}</div>
                      )}
                      <div style={{ display: "flex", flexDirection: "column", gap: 4, flex: 1 }}>
                        <span style={{ fontSize: 8, color: "#888", letterSpacing: 1 }}>{tf('reference_image_optional')}</span>
                        <span style={{ fontSize: 9, color: "#777", fontFamily: "'Crimson Text',serif", lineHeight: 1.3 }}>
                          {tf('reference_image_hint3')}
                        </span>
                        <div style={{ display: "flex", gap: 6, marginTop: 2 }}>
                          <label style={{ padding: "4px 10px", borderRadius: 5, border: "1px solid #ddd", background: "#fff", color: "#666", fontSize: 9, fontFamily: "'Cinzel',serif", cursor: "pointer" }}>
                            {bdRefImagePreview ? tf('replace') : tf('choose_image')}
                            <input type="file" accept="image/*" onChange={handleBoardRefImageChange} style={{ display: "none" }} />
                          </label>
                          {bdRefImagePreview && (
                            <button type="button" onClick={clearBoardRefImage}
                              style={{ padding: "4px 10px", borderRadius: 5, border: "1px solid #e74c3c55", background: "#e74c3c11", color: "#e74c3c", fontSize: 9, fontFamily: "'Cinzel',serif", cursor: "pointer" }}>
                              {tf('remove_image')}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Prompt */}
                  <div style={{ marginTop: 12 }}>
                    <label style={{ fontSize: 8, color: "#888", letterSpacing: 1 }}>{tf('image_prompt_label')}</label>
                    <textarea value={bdPrompt} onChange={e => setBdPrompt(e.target.value)}
                      placeholder={tf('auto_prompt_placeholder')}
                      style={{ width: "100%", minHeight: 90, padding: 6, borderRadius: 6, border: "1px solid #ddd", fontSize: 9.5, fontFamily: "monospace", marginTop: 4, resize: "vertical" }} />
                    <div style={{ display: "flex", gap: 6, marginTop: 6, flexWrap: "wrap" }}>
                      <button type="button" onClick={generateBoardPrompt}
                        style={{ padding: "4px 12px", borderRadius: 5, border: "1px solid #ddd", background: "#fff", color: "#666", fontSize: 9, fontFamily: "'Cinzel',serif", cursor: "pointer" }}>
                        {tf('auto_prompt')}
                      </button>
                      <button type="button" onClick={generateBoardImage} disabled={!bdPrompt || bdGenerating}
                        style={{ padding: "4px 12px", borderRadius: 5, border: "none", background: bdPrompt && !bdGenerating ? "linear-gradient(135deg, #6c5ce7, #a855f7)" : "#e0e0e0", color: "#fff", fontSize: 9, fontFamily: "'Cinzel',serif", fontWeight: 700, cursor: bdPrompt && !bdGenerating ? "pointer" : "default" }}>
                        {bdGenerating ? tf('generating') : bdVariations.length > 0 ? tf('rerun_variants', { n: bdVariantMode }) : tf('generate_variants', { n: bdVariantMode })}
                      </button>
                      <span style={{ fontSize: 9, color: "#bbb", fontFamily: "'Cinzel',serif", alignSelf: "center" }}>{tf('or')}</span>
                      <label style={{ padding: "4px 12px", borderRadius: 5, border: "1px solid #ddd", background: "#fff", color: "#666", fontSize: 9, fontFamily: "'Cinzel',serif", cursor: "pointer", alignSelf: "center" }}>
                        {tf('import_image')}
                        <input type="file" accept="image/*" onChange={handleBoardImageUpload} style={{ display: "none" }} />
                      </label>
                    </div>
                  </div>
                </div>

                {/* RIGHT — variants + save */}
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  <div style={{ fontSize: 10, color: "#666", letterSpacing: 1, fontWeight: 700 }}>
                    {bdVariantMode === 1 ? tf('preview_caps') : tf('variants_check_hint')}
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: 10 }}>
                    {Array.from({ length: bdVariantMode }).map((_, i) => {
                      const v = bdVariations[i];
                      const isSelected = bdSelectedIdxs.includes(i);
                      const checkerBg = "repeating-conic-gradient(#d9d9d9 0% 25%, #fff 0% 50%) 50% / 16px 16px";
                      const toggle = () => {
                        if (!v) return;
                        setBdSelectedIdxs((prev) => prev.includes(i) ? prev.filter((j) => j !== i) : [...prev, i]);
                      };
                      return (
                        <button key={i} type="button" disabled={!v} onClick={toggle}
                          style={{
                            // 21/9 : format des plateaux générés (un import 16:9 s'y
                            // loge en entier, l'image étant affichée en « contain »).
                            width: "100%", aspectRatio: "21/9", borderRadius: 10, overflow: "hidden",
                            border: isSelected ? "3px solid #27ae60" : "2px dashed #ddd",
                            background: v ? checkerBg : "#fafafa",
                            padding: 0, cursor: v ? "pointer" : "default",
                            boxShadow: isSelected ? "0 0 14px rgba(39,174,96,0.5)" : "none",
                            position: "relative",
                          }}>
                          {v ? (
                            <>
                              <img src={v.url} alt={tf('variant_n', { n: i + 1 })} style={{ width: "100%", height: "100%", objectFit: "contain", display: "block" }} />
                              {isSelected && (
                                <div style={{ position: "absolute", top: 6, right: 8, background: "#27ae60", color: "#fff", borderRadius: 12, padding: "1px 8px", fontSize: 9, fontFamily: "'Cinzel',serif", fontWeight: 700 }}>
                                  ✓
                                </div>
                              )}
                            </>
                          ) : (
                            <span style={{ fontSize: 10, color: "#bbb", fontFamily: "'Cinzel',serif" }}>
                              {bdGenerating ? "…" : tf('variant_n', { n: i + 1 })}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {(() => {
                    const disabled = !bdName.trim() || bdSelectedIdxs.length === 0 || bdSaving;
                    const count = bdSelectedIdxs.length;
                    const label = bdSaving
                      ? tf('saving2')
                      : count <= 1
                        ? tf('save_board')
                        : tf('save_n_boards', { n: count });
                    return (
                      <button type="button" onClick={saveBoard} disabled={disabled}
                        style={{
                          padding: "10px 14px", borderRadius: 6, border: "none",
                          background: disabled ? "#e0e0e0" : "linear-gradient(135deg, #27ae60, #2ecc71)",
                          color: "#fff", fontSize: 10, fontFamily: "'Cinzel',serif", fontWeight: 700, letterSpacing: 1,
                          cursor: disabled ? "default" : "pointer",
                        }}>
                        {label}
                      </button>
                    );
                  })()}

                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <input type="checkbox" id="bdTallAuto" checked={bdTallAuto} onChange={e => setBdTallAuto(e.target.checked)} />
                    <label htmlFor="bdTallAuto" style={{ fontSize: 10, color: "#555", fontFamily: "'Cinzel',serif", cursor: "pointer" }}>
                      Générer aussi la version iPad (4:3) à l&apos;enregistrement — une génération par plateau gardé
                    </label>
                  </div>
                  {bdTallEnCours > 0 && (
                    <div role="status" style={{ fontSize: 10, color: "#b7950b", lineHeight: 1.4 }}>
                      Version iPad (4:3) en cours pour {bdTallEnCours} plateau{bdTallEnCours > 1 ? "x" : ""} — une à deux minutes. Gardez cette page ouverte.
                    </div>
                  )}

                  <div style={{ fontSize: 9, color: "#888", fontStyle: "italic", lineHeight: 1.4 }}>
                    Musique, activation (is_active), génération des exemplaires et suppression se configurent dans <span style={{ fontFamily: "monospace" }}>/admin/boards</span>.
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ── KEYWORD ICONS ── */}
        {tab === "kw-icons" && (
          <div style={{ flex: 1, padding: 22, overflowY: "auto" }}>
            <div style={{ maxWidth: 900, margin: "0 auto" }}>
              <h2 style={{ fontSize: 16, fontWeight: 700, marginBottom: 16, letterSpacing: 2 }}>{tf('generate_ability_icon_title')}</h2>

              {kwMessage && (
                <div style={{
                  padding: "8px 14px", borderRadius: 8, fontSize: 10, marginBottom: 12,
                  background: kwMessage.ok ? "#e8f8f0" : "#fde8e8",
                  border: `1px solid ${kwMessage.ok ? "#a3e4c1" : "#f5a3a3"}`,
                  color: kwMessage.ok ? "#27ae60" : "#e74c3c",
                  fontFamily: "'Crimson Text',serif",
                }}>{kwMessage.msg}</div>
              )}

              <div style={{ border: "1px solid #e0e0e0", borderRadius: 8, padding: 16, background: "#fafafa" }}>
                <div style={{ fontSize: 10, color: "#666", letterSpacing: 1, marginBottom: 10, fontWeight: 700 }}>
                  {tf('parameters')}
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr 1fr", gap: 10 }}>
                  <div>
                    <label style={{ fontSize: 8, color: "#888", letterSpacing: 1 }}>{tf('ability_label')}</label>
                    <select value={kwSelected} onChange={e => setKwSelected(e.target.value)}
                      style={{ width: "100%", padding: "6px 8px", borderRadius: 6, border: "1px solid #ddd", fontSize: 11, fontFamily: "'Cinzel',serif", marginTop: 2 }}>
                      <option value="">{tf('choose_ability')}</option>
                      {abilityOptions.map(opt => (
                        <option key={opt.id} value={opt.id}>
                          {opt.marker} {opt.label}
                        </option>
                      ))}
                    </select>
                    <div style={{ fontSize: 9, color: "#999", marginTop: 4, fontFamily: "'Crimson Text',serif" }}>
                      {kwSelectedAbility ? (
                        kwTargetHosts.length > 1
                          ? tf('ability_polymorph')
                          : kwTargetHosts[0] === "creature"
                          ? tf('ability_creature')
                          : tf('ability_spell')
                      ) : tf('ability_legend')}
                    </div>
                  </div>
                  <div>
                    <label style={{ fontSize: 8, color: "#888", letterSpacing: 1 }}>{tf('icon_name_label')}</label>
                    <input type="text" value={kwName} onChange={e => setKwName(e.target.value)}
                      placeholder={tf('icon_name_placeholder')}
                      style={{ width: "100%", padding: "6px 8px", borderRadius: 6, border: "1px solid #ddd", fontSize: 11, fontFamily: "'Cinzel',serif", marginTop: 2 }} />
                  </div>
                  <div />
                  <div style={{ gridColumn: "span 3" }}>
                    <label style={{ fontSize: 8, color: "#888", letterSpacing: 1 }}>{tf('style_label')}</label>
                    <div style={{ display: "flex", gap: 6, marginTop: 4, flexWrap: "wrap" }}>
                      {([
                        ["white", tf('style_white')],
                        ["grey", tf('style_grey')],
                        ["colored", tf('style_colored')],
                        ["sculpture", tf('style_sculpture')],
                      ] as const).map(([val, label]) => (
                        <button key={val} type="button" onClick={() => setKwColorMode(val)}
                          style={{
                            flex: "1 1 0", padding: "6px 10px", borderRadius: 5, cursor: "pointer", fontSize: 10,
                            fontFamily: "'Cinzel',serif", fontWeight: kwColorMode === val ? 700 : 400,
                            background: kwColorMode === val ? "#33333318" : "#fff",
                            border: `1px solid ${kwColorMode === val ? "#333" : "#e0e0e0"}`,
                            color: kwColorMode === val ? "#333" : "#999",
                          }}>
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div style={{ gridColumn: "span 3" }}>
                    <label style={{ fontSize: 8, color: "#888", letterSpacing: 1 }}>{tf('extra_instructions_optional')}</label>
                    <textarea value={kwInstructions} onChange={e => setKwInstructions(e.target.value)}
                      placeholder={tf('icon_instructions_placeholder')}
                      style={{ width: "100%", minHeight: 36, padding: 6, borderRadius: 6, border: "1px solid #ddd", fontSize: 10, fontFamily: "'Crimson Text',serif", marginTop: 4, resize: "vertical" }} />
                    <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 8 }}>
                      {kwRefImagePreview ? (
                        <div style={{
                          width: 72, height: 72, borderRadius: 6, overflow: "hidden",
                          border: "1px solid #27ae60", flexShrink: 0, position: "relative",
                        }}>
                          <img src={kwRefImagePreview} alt={tf('reference')} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                        </div>
                      ) : (
                        <div style={{
                          width: 72, height: 72, borderRadius: 6, border: "2px dashed #ddd",
                          background: "#fafafa", display: "flex", alignItems: "center", justifyContent: "center",
                          fontSize: 9, color: "#bbb", fontFamily: "'Cinzel',serif", flexShrink: 0, textAlign: "center", padding: 4,
                        }}>{tf('no_reference')}</div>
                      )}
                      <div style={{ display: "flex", flexDirection: "column", gap: 4, flex: 1 }}>
                        <span style={{ fontSize: 8, color: "#888", letterSpacing: 1 }}>{tf('reference_image_optional')}</span>
                        <span style={{ fontSize: 9, color: "#777", fontFamily: "'Crimson Text',serif", lineHeight: 1.3 }}>
                          {tf('reference_image_hint4')}
                        </span>
                        <div style={{ display: "flex", gap: 6, marginTop: 2 }}>
                          <label style={{ padding: "4px 10px", borderRadius: 5, border: "1px solid #ddd", background: "#fff", color: "#666", fontSize: 9, fontFamily: "'Cinzel',serif", cursor: "pointer" }}>
                            {kwRefImagePreview ? tf('replace') : tf('choose_image')}
                            <input type="file" accept="image/*" onChange={handleKwRefImageChange} style={{ display: "none" }} />
                          </label>
                          {kwRefImagePreview && (
                            <button type="button" onClick={clearKwRefImage}
                              style={{ padding: "4px 10px", borderRadius: 5, border: "1px solid #e74c3c55", background: "#e74c3c11", color: "#e74c3c", fontSize: 9, fontFamily: "'Cinzel',serif", cursor: "pointer" }}>
                              {tf('remove_image')}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Prompt */}
                <div style={{ marginTop: 12 }}>
                  <label style={{ fontSize: 8, color: "#888", letterSpacing: 1 }}>{tf('image_prompt_label')}</label>
                  <textarea value={kwPrompt} onChange={e => setKwPrompt(e.target.value)}
                    placeholder={tf('auto_prompt_placeholder')}
                    style={{ width: "100%", minHeight: 70, padding: 6, borderRadius: 6, border: "1px solid #ddd", fontSize: 9.5, fontFamily: "monospace", marginTop: 4, resize: "vertical" }} />
                  <div style={{ display: "flex", gap: 6, marginTop: 6, flexWrap: "wrap" }}>
                    <button type="button" onClick={generateKeywordIconPrompt} disabled={!kwSelected}
                      style={{ padding: "4px 12px", borderRadius: 5, border: "1px solid #ddd", background: "#fff", color: kwSelected ? "#666" : "#ccc", fontSize: 9, fontFamily: "'Cinzel',serif", cursor: kwSelected ? "pointer" : "default" }}>
                      {tf('auto_prompt')}
                    </button>
                    <button type="button" onClick={generateKeywordIconImage} disabled={!kwPrompt || kwGenerating}
                      style={{ padding: "4px 12px", borderRadius: 5, border: "none", background: kwPrompt && !kwGenerating ? "linear-gradient(135deg, #6c5ce7, #a855f7)" : "#e0e0e0", color: "#fff", fontSize: 9, fontFamily: "'Cinzel',serif", fontWeight: 700, cursor: kwPrompt && !kwGenerating ? "pointer" : "default" }}>
                      {kwGenerating ? tf('generating') : kwVariations.length > 0 ? tf('rerun_3_variants') : tf('generate_3_variants')}
                    </button>
                    <label style={{ padding: "4px 12px", borderRadius: 5, border: "1px solid #ddd", background: "#fff", color: "#666", fontSize: 9, fontFamily: "'Cinzel',serif", cursor: "pointer" }}>
                      {tf('manual_upload')}
                      <input type="file" accept="image/*" onChange={handleKwFileChange} style={{ display: "none" }} />
                    </label>
                  </div>
                </div>

                {/* 3 variations preview — checker bg reveals transparency. Click to toggle. */}
                <div style={{ marginTop: 14 }}>
                  <label style={{ fontSize: 8, color: "#888", letterSpacing: 1 }}>
                    {tf('variants_check_save_hint')}
                  </label>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10, marginTop: 6 }}>
                    {[0, 1, 2].map((i) => {
                      const v = kwVariations[i];
                      const isSelected = kwSelectedIdxs.includes(i);
                      const checkerBg = "repeating-conic-gradient(#d9d9d9 0% 25%, #fff 0% 50%) 50% / 16px 16px";
                      const toggle = () => {
                        if (!v) return;
                        setKwSelectedIdxs((prev) => prev.includes(i) ? prev.filter((j) => j !== i) : [...prev, i]);
                      };
                      return (
                        <button key={i} type="button" disabled={!v} onClick={toggle}
                          style={{
                            width: "100%", aspectRatio: "1/1", borderRadius: 10, overflow: "hidden",
                            border: isSelected ? "3px solid #27ae60" : "2px dashed #ddd",
                            background: v ? checkerBg : "#fafafa",
                            padding: 0, cursor: v ? "pointer" : "default",
                            boxShadow: isSelected ? "0 0 14px rgba(39,174,96,0.5)" : "none",
                            position: "relative",
                          }}>
                          {v ? (
                            <>
                              <img src={v.url} alt={tf('variant_n', { n: i + 1 })} style={{ width: "100%", height: "100%", objectFit: "contain", display: "block" }} />
                              {isSelected && (
                                <div style={{ position: "absolute", top: 4, right: 6, background: "#27ae60", color: "#fff", borderRadius: 12, padding: "1px 8px", fontSize: 9, fontFamily: "'Cinzel',serif", fontWeight: 700 }}>
                                  ✓
                                </div>
                              )}
                            </>
                          ) : (
                            <span style={{ fontSize: 10, color: "#bbb", fontFamily: "'Cinzel',serif" }}>
                              {kwGenerating ? "…" : tf('variant_n', { n: i + 1 })}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div style={{ marginTop: 14, display: "flex", justifyContent: "flex-end" }}>
                  {(() => {
                    const disabled = !kwName.trim() || !kwSelected || kwSelectedIdxs.length === 0 || kwSaving;
                    const count = kwSelectedIdxs.length;
                    const label = kwSaving
                      ? tf('saving2')
                      : count <= 1
                        ? tf('save_variant')
                        : tf('save_n_variants', { n: count });
                    return (
                      <button type="button" onClick={saveKeywordIcon} disabled={disabled}
                        style={{
                          padding: "10px 18px", borderRadius: 6, border: "none",
                          background: disabled ? "#e0e0e0" : "linear-gradient(135deg, #27ae60, #2ecc71)",
                          color: "#fff", fontSize: 10, fontFamily: "'Cinzel',serif", fontWeight: 700, letterSpacing: 1,
                          cursor: disabled ? "default" : "pointer",
                        }}>
                        {label}
                      </button>
                    );
                  })()}
                </div>
              </div>

              {/* Gallery */}
              <div style={{ marginTop: 28 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
                  <h3 style={{ fontSize: 12, fontFamily: "'Cinzel',serif", fontWeight: 700, letterSpacing: 2, margin: 0 }}>{tf('gallery')}</h3>
                  <select value={kwGalleryFilter} onChange={e => { setKwGalleryFilter(e.target.value); }} onBlur={loadKwAssets}
                    style={{ padding: "4px 8px", borderRadius: 5, border: "1px solid #ddd", fontSize: 10, fontFamily: "'Cinzel',serif" }}>
                    <option value="">{tf('all_abilities')}</option>
                    <optgroup label="Créature">
                      {creatureKeywordOptions.map(opt => <option key={`c-${opt.id}`} value={opt.id}>{opt.label}</option>)}
                    </optgroup>
                    <optgroup label="Action">
                      {spellKeywordOptions.map(opt => <option key={`s-${opt.id}`} value={`spell_${opt.id}`}>{opt.label}</option>)}
                    </optgroup>
                  </select>
                  <button type="button" onClick={loadKwAssets}
                    style={{ padding: "4px 10px", borderRadius: 5, border: "1px solid #ddd", background: "#fff", color: "#666", fontSize: 9, fontFamily: "'Cinzel',serif", cursor: "pointer" }}>
                    {tf('refresh')}
                  </button>
                </div>
                {kwAssets.length === 0 ? (
                  <div style={{ padding: 24, textAlign: "center", color: "#aaa", fontSize: 11, fontFamily: "'Crimson Text',serif", background: "#fff", border: "1px solid #eee", borderRadius: 8 }}>
                    {tf('no_icon')}
                  </div>
                ) : (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(160px, 1fr))", gap: 12 }}>
                    {kwAssets.map((a) => {
                      const rawKey = a.keyword_type === "spell" && a.keyword.startsWith("spell_")
                        ? a.keyword.slice(6)
                        : a.keyword;
                      const label =
                        a.keyword_type === "creature"
                          ? KEYWORD_LABELS[rawKey as keyof typeof KEYWORD_LABELS] ?? rawKey
                          : SPELL_KEYWORD_LABELS[rawKey as SpellKeywordId] ?? rawKey;
                      return (
                        <div key={a.id} style={{
                          border: `2px solid ${a.is_active ? "#27ae60" : "#e0e0e0"}`,
                          borderRadius: 10, background: "#fff", overflow: "hidden",
                          boxShadow: a.is_active ? "0 0 10px rgba(39,174,96,0.35)" : "none",
                        }}>
                          <div style={{ width: "100%", aspectRatio: "1/1", overflow: "hidden", background: "repeating-conic-gradient(#d9d9d9 0% 25%, #fff 0% 50%) 50% / 14px 14px" }}>
                            <img src={a.icon_url} alt={a.name} style={{ width: "100%", height: "100%", objectFit: "contain", display: "block" }} />
                          </div>
                          <div style={{ padding: "8px 10px" }}>
                            <div style={{ fontSize: 10, fontWeight: 700, color: "#333", fontFamily: "'Cinzel',serif", marginBottom: 2 }}>
                              {a.is_active && <span style={{ color: "#27ae60" }}>★ </span>}{a.name}
                            </div>
                            <div style={{ fontSize: 9, color: "#777", marginBottom: 6 }}>
                              {a.keyword_type === "creature" ? "Créature" : "Action"} · {label}
                            </div>
                            <div style={{ display: "flex", gap: 4 }}>
                              <button type="button" onClick={() => activateKwAsset(a.id)} disabled={a.is_active}
                                style={{
                                  flex: 1, padding: "3px 6px", borderRadius: 4, border: "none", fontSize: 9, fontFamily: "'Cinzel',serif", fontWeight: 700, cursor: a.is_active ? "default" : "pointer",
                                  background: a.is_active ? "#e0e0e0" : "#27ae60", color: a.is_active ? "#888" : "#fff",
                                }}>
                                {a.is_active ? tf('active') : tf('activate')}
                              </button>
                              <button type="button" onClick={() => deleteKwAsset(a.id, a.name)}
                                style={{ padding: "3px 8px", borderRadius: 4, border: "none", background: "#e74c3c22", color: "#e74c3c", fontSize: 9, fontFamily: "'Cinzel',serif", fontWeight: 700, cursor: "pointer" }}>
                                ×
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ── SETS ── */}
        {tab === "sets" && (
          <div style={{ flex: 1, padding: 18, display: "flex", flexDirection: "column", gap: 14, overflowY: "auto" }}>
            <div style={{ background: "#fff", borderRadius: 8, border: "1px solid #e0e0e0", padding: 16 }}>
              <h3 style={{ fontSize: 11, fontFamily: "'Cinzel',serif", fontWeight: 700, color: "#333", marginBottom: 12, letterSpacing: 1 }}>
                {tf('create_set')}
              </h3>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <input value={newSetName} onChange={e => setNewSetName(e.target.value)} placeholder={tf('set_name_placeholder')}
                  style={{ flex: 2, padding: "6px 10px", borderRadius: 5, border: "1px solid #e0e0e0", fontSize: 11, fontFamily: "'Cinzel',serif" }} />
                <input value={newSetCode} onChange={e => setNewSetCode(e.target.value.toUpperCase())} placeholder={tf('set_code_placeholder')} maxLength={8}
                  style={{ width: 80, padding: "6px 10px", borderRadius: 5, border: "1px solid #e0e0e0", fontSize: 11, fontFamily: "'Cinzel',serif", textTransform: "uppercase" }} />
                <input value={newSetIcon} onChange={e => setNewSetIcon(e.target.value)} placeholder={tf('icon_placeholder')}
                  style={{ width: 40, padding: "6px", borderRadius: 5, border: "1px solid #e0e0e0", fontSize: 14, textAlign: "center" }} />
                <input type="date" value={newSetReleasedAt} onChange={e => setNewSetReleasedAt(e.target.value)} title={tf('release_date')}
                  style={{ padding: "6px 10px", borderRadius: 5, border: "1px solid #e0e0e0", fontSize: 11, fontFamily: "'Cinzel',serif" }} />
                <label title={tf('set_icon_import')}
                  style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "5px 10px", borderRadius: 5, border: "1px dashed #c9c0b0", fontSize: 10, fontFamily: "'Cinzel',serif", cursor: "pointer", background: "#fafafa" }}>
                  {newSetIconFile
                    // eslint-disable-next-line @next/next/no-img-element
                    ? <img src={newSetIconFile.preview} alt="" style={{ width: 18, height: 18, objectFit: "contain" }} />
                    : <span style={{ fontSize: 12 }}>🖼️</span>}
                  {newSetIconFile ? tf('set_icon_change') : tf('set_icon_import')}
                  <input type="file" accept="image/*" style={{ display: "none" }}
                    onChange={async e => {
                      // `currentTarget` est remis à null par React dès que le
                      // handler rend la main : on capture l'input AVANT le
                      // premier await, sinon le reset plante en TypeError.
                      const input = e.currentTarget;
                      const f = input.files?.[0];
                      input.value = "";
                      if (f) setNewSetIconFile(await readIconFile(f));
                    }} />
                </label>
                <select value={newSetType} onChange={e => setNewSetType(e.target.value as "base" | "special")}
                  title={tf('set_type_hint')}
                  style={{ padding: "6px 10px", borderRadius: 5, border: "1px solid #e0e0e0", fontSize: 11, fontFamily: "'Cinzel',serif", background: "#fff" }}>
                  <option value="base">{tf('set_type_base')}</option>
                  <option value="special">{tf('set_type_special')}</option>
                </select>
                <button onClick={async () => {
                  if (!newSetName || !newSetCode) return;
                  const res = await fetch('/api/sets', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: newSetName, code: newSetCode, icon: newSetIcon, released_at: newSetReleasedAt || null, type: newSetType, ...(newSetIconFile ? { iconBase64: newSetIconFile.base64, iconMimeType: newSetIconFile.mime } : {}) }) });
                  if (res.ok) { setNewSetName(""); setNewSetCode(""); setNewSetIcon("⚔️"); setNewSetReleasedAt(""); setNewSetType("base"); setNewSetIconFile(null); loadSets(); }
                }} disabled={!newSetName || !newSetCode}
                  style={{ padding: "6px 16px", borderRadius: 6, border: "none", background: "#333", color: "#fff", fontSize: 10, fontFamily: "'Cinzel',serif", fontWeight: 700, cursor: "pointer", opacity: (!newSetName || !newSetCode) ? 0.4 : 1 }}>
                  {tf('create2')}
                </button>
              </div>
            </div>

            <div style={{ background: "#fff", borderRadius: 8, border: "1px solid #e0e0e0", padding: 16 }}>
              <h3 style={{ fontSize: 11, fontFamily: "'Cinzel',serif", fontWeight: 700, color: "#333", marginBottom: 12, letterSpacing: 1 }}>
                {tf('existing_sets', { count: sets.length })}
              </h3>
              {sets.length === 0 && <p style={{ fontSize: 10, color: "#aaa" }}>{tf('no_set_created')}</p>}
              {sets.map(s => (
                <div key={s.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 0", borderBottom: "1px solid #f0f0f0" }}>
                  <label title={tf('set_icon_import')} style={{ cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center", width: 26, height: 26 }}>
                    {s.icon_url
                      // eslint-disable-next-line @next/next/no-img-element
                      ? <img src={s.icon_url} alt="" style={{ width: 24, height: 24, objectFit: "contain" }} />
                      : <span style={{ fontSize: 18 }}>{s.icon}</span>}
                    <input type="file" accept="image/*" style={{ display: "none" }}
                      onChange={async e => {
                        const input = e.currentTarget; // cf. ci-dessus : capturer avant tout await
                        const f = input.files?.[0];
                        input.value = "";
                        if (!f) return;
                        const img = await readIconFile(f);
                        const res = await fetch('/api/sets', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: s.id, name: s.name, code: s.code, icon: s.icon, released_at: s.released_at ?? null, iconBase64: img.base64, iconMimeType: img.mime }) });
                        if (res.ok) loadSets(); else alert(tf('error'));
                      }} />
                  </label>
                  {s.icon_url && (
                    <button title={tf('set_icon_clear')}
                      onClick={async () => {
                        const res = await fetch('/api/sets', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: s.id, name: s.name, code: s.code, icon: s.icon, released_at: s.released_at ?? null, clearIcon: true }) });
                        if (res.ok) loadSets(); else alert(tf('error'));
                      }}
                      style={{ fontSize: 8, padding: "2px 6px", borderRadius: 4, border: "1px solid #e0e0e0", background: "#fff", color: "#888", cursor: "pointer" }}>
                      ✕
                    </button>
                  )}
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 11, fontWeight: 700, fontFamily: "'Cinzel',serif", display: "flex", alignItems: "center", gap: 6 }}>
                      {s.name}
                      {s.type === "special" && (
                        <span title={tf('set_type_hint')}
                          style={{ fontSize: 8, padding: "1px 6px", borderRadius: 3, background: "#f3e8ff", color: "#7c3aed", border: "1px solid #ddd0f5", fontWeight: 700, letterSpacing: 0.5 }}>
                          {tf('set_type_special')}
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 9, color: "#888" }}>{s.code}{s.released_at ? ` — ${s.released_at}` : ''}</div>
                  </div>
                  {/* Bascule du type sur un set EXISTANT : le premier set de base
                      a été créé avant l'existence du type, et un set peut changer
                      de nature après coup. */}
                  <select value={s.type ?? "base"}
                    onChange={async e => {
                      const res = await fetch('/api/sets', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: s.id, name: s.name, code: s.code, icon: s.icon, released_at: s.released_at ?? null, type: e.target.value }) });
                      if (res.ok) loadSets();
                    }}
                    style={{ padding: "3px 6px", borderRadius: 4, border: "1px solid #e0e0e0", fontSize: 9, fontFamily: "'Cinzel',serif", background: "#fff" }}>
                    <option value="base">{tf('set_type_base')}</option>
                    <option value="special">{tf('set_type_special')}</option>
                  </select>
                  <button onClick={async () => {
                    const res = await fetch('/api/sets', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: s.id }) });
                    const data = await res.json();
                    if (res.ok) loadSets();
                    else alert(data.error || tf('error'));
                  }} style={{ fontSize: 8, padding: "3px 10px", borderRadius: 4, border: "1px solid #f5a3a3", background: "#fde8e8", color: "#e74c3c", cursor: "pointer", fontFamily: "'Cinzel',serif" }}>
                    {tf('remove')}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ── FORMATS ── */}
        {tab === "formats" && (
          <div style={{ flex: 1, padding: 18, display: "flex", flexDirection: "column", gap: 14, overflowY: "auto" }}>
            {formats.length === 0 && (
              <div style={{ background: "#fff", borderRadius: 8, border: "1px solid #e0e0e0", padding: 16, textAlign: "center" }}>
                <p style={{ fontSize: 10, color: "#aaa" }}>{tf('no_format_found')}</p>
              </div>
            )}
            {formats.map(fmt => (
              <div key={fmt.id} style={{ background: "#fff", borderRadius: 8, border: "1px solid #e0e0e0", padding: 16 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
                  <h3 style={{ fontSize: 12, fontFamily: "'Cinzel',serif", fontWeight: 700, color: "#333", letterSpacing: 1, margin: 0 }}>
                    {fmt.name}
                  </h3>
                  <button
                    onClick={() => toggleFormatActif(fmt)}
                    title={fmt.is_active
                      ? "Ouvert aux joueurs — cliquer pour le FERMER : il ne se joue plus et sa file d'attente est vidée"
                      : "Fermé — cliquer pour l'OUVRIR à tous les joueurs (compétition)"}
                    style={{
                      fontSize: 8, padding: "2px 8px", borderRadius: 4, fontFamily: "'Cinzel',serif", fontWeight: 700,
                      background: fmt.is_active ? "#e8f5e9" : "#fde8e8",
                      color: fmt.is_active ? "#2e7d32" : "#e74c3c",
                      border: `1px solid ${fmt.is_active ? "#a5d6a7" : "#f5a3a3"}`,
                      cursor: "pointer",
                    }}
                  >
                    {fmt.is_active ? "Ouvert" : "Fermé"}
                  </button>
                </div>
                {fmt.description && <p style={{ fontSize: 9, color: "#888", marginBottom: 8 }}>{fmt.description}</p>}

                {fmt.code === "classique-standard" && (
                  <p style={{ fontSize: 9, color: "#666", lineHeight: 1.8 }}>Uniquement les cartes <strong>Communes</strong>, éditées il y a moins de ~2 ans (rotation par mois).</p>
                )}
                {fmt.code === "classique-etendu" && (
                  <p style={{ fontSize: 9, color: "#666", lineHeight: 1.8 }}>Uniquement les cartes <strong>Communes</strong>, toutes éditions depuis le début du jeu.</p>
                )}
                {fmt.code === "expert-standard" && (
                  <p style={{ fontSize: 9, color: "#666", lineHeight: 1.8 }}>Toutes raretés (plafonnées par les slots), éditées il y a moins de ~2 ans (rotation par mois).</p>
                )}
                {fmt.code === "expert-etendu" && (
                  <p style={{ fontSize: 9, color: "#666", lineHeight: 1.8 }}>Toutes raretés (plafonnées par les slots), toutes éditions depuis le début du jeu.</p>
                )}
              </div>
            ))}
          </div>
        )}

        {/* ── CRÉATION ASSISTÉE (ex-« Masse ») ── */}
        {tab === "bulk" && (
          <div style={{ flex: 1, padding: 18 }}>
            <AssistedForge />
          </div>
        )}

        {/* ── BUDGET ── */}
        {tab === "budget" && (
          <div style={{ flex: 1, padding: 22, overflowY: "auto" }}>
            <div style={{ maxWidth: 820, display: "flex", flexDirection: "column", gap: 18 }}>
              {/* Le BARÈME complet, consultable et réglable. Placé ici plutôt que
                  dans un onglet de plus : cet onglet est déjà celui du modèle de
                  coût, et séparer la référence de son réglage obligerait à faire
                  l'aller-retour à chaque essai. */}
              <BalanceEditor />

              <div style={{ fontSize: 8, color: "#aaa", letterSpacing: 2, marginTop: 10 }}>{tf('budget_system_reference')}</div>

              {/* Mana-Rarity distribution */}
              <Panel title={tf('panel_mana_rarity')}>
                <div style={{ overflowX: "auto" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 9 }}>
                    <thead>
                      <tr>
                        <th style={{ padding: "5px 10px", textAlign: "left", color: "#333", fontWeight: 400, borderBottom: "1px solid #e0e0e0" }}>{tf('mana_th')}</th>
                        {RARITIES.map(r => (
                          <th key={r.id} style={{ padding: "5px 10px", textAlign: "center", color: r.color, fontWeight: 700, borderBottom: "1px solid #e0e0e0", whiteSpace: "nowrap" }}>
                            {r.code} {r.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {RARITY_WEIGHTS_BY_MANA.map((weights, i) => (
                        <tr key={i} style={{ borderBottom: "1px solid #f0f0f0" }}>
                          <td style={{ padding: "5px 10px", color: "#74b9ff", fontWeight: 700 }}>{i + 1}</td>
                          {weights.map((w, j) => {
                            const rar = RARITIES[j];
                            const pct = Math.round(w * 100);
                            const intensity = Math.min(1, w / 0.40);
                            return (
                              <td key={j} style={{
                                padding: "5px 10px", textAlign: "center",
                                color: pct >= 20 ? rar.color : pct >= 10 ? rar.color + "aa" : "#333",
                                fontWeight: pct >= 20 ? 700 : 400,
                                background: pct >= 5 ? `${rar.color}${Math.round(intensity * 18).toString(16).padStart(2, "0")}` : "transparent",
                              }}>
                                {pct}%
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div style={{ marginTop: 10, fontSize: 8, color: "#333", lineHeight: 1.8 }}>
                  En mode Bulk : le mana est tiré en premier (1–10), puis la rareté est tirée selon ces probabilités. &nbsp;
                  Une carte à 10 mana a <strong style={{ color: "#ffd54f" }}>10× plus de chances</strong> d&apos;être Unique qu&apos;une carte à 1 mana, tout en restant possible à toutes les raretés.
                </div>
              </Panel>

              {/* Rarity grid */}
              <Panel title={tf('panel_rarity_multipliers')}>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(5,1fr)", gap: 8 }}>
                  {RARITIES.map(r => (
                    <div key={r.id} style={{ textAlign: "center", padding: "10px 6px", borderRadius: 5, border: `1px solid ${r.color}33`, background: `${r.color}08` }}>
                      <div style={{ fontSize: 18, fontWeight: 900, color: r.color, marginBottom: 3 }}>{r.code}</div>
                      <div style={{ fontSize: 8.5, color: r.color, marginBottom: 6 }}>{r.label}</div>
                      <div style={{ fontSize: 13, color: "#aaa", fontWeight: 700 }}>×{r.multiplier.toFixed(2)}</div>
                      <div style={{ fontSize: 7.5, color: "#333", marginTop: 3 }}>+{((r.multiplier - 1) * 100).toFixed(0)}%</div>
                    </div>
                  ))}
                </div>
                <div style={{ marginTop: 10, fontSize: 8.5, color: "#333", lineHeight: 1.9 }}>
                  Budget = mana × 10 × multiplicateur (±10%) &nbsp;·&nbsp; Ex: 5 mana Épique → <strong style={{ color: "#ce93d8" }}>57.5 pts</strong> (fourchette 51–63)
                </div>
              </Panel>

              {/* Stat costs */}
              <Panel title={tf('panel_stat_costs')}>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                  {([["ATK", "#ff6b6b", tf('atk_cost_desc')], ["DEF", "#74b9ff", tf('def_cost_desc')]] as const).map(([stat, color, desc]) => (
                    <div key={stat} style={{ padding: "10px 14px", borderRadius: 5, background: `${color}0a`, border: `1px solid ${color}33` }}>
                      <div style={{ fontSize: 11, color, fontWeight: 700, marginBottom: 3 }}>{stat}</div>
                      <div style={{ fontSize: 9, color: "#555" }}>{desc}</div>
                    </div>
                  ))}
                </div>
                <div style={{ marginTop: 8, fontSize: 8.5, color: "#333", lineHeight: 1.8 }}>
                  {tf('budget_algo_desc')}
                </div>
              </Panel>

              {/* Keyword costs */}
              <Panel title={tf('panel_ability_costs')}>
                <div style={{ fontSize: 8, color: "#333", lineHeight: 1.9, marginBottom: 10 }}>
                  <strong style={{ color: "#aaa" }}>1 SE (stat équivalent)</strong> = ~4.5 pts de budget = 1 point de stat vanilla que la capacité remplace.
                  &nbsp;ATK coûte <strong style={{ color: "#ff6b6b" }}>5 pts</strong>, DEF coûte <strong style={{ color: "#74b9ff" }}>4 pts</strong>.
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(210px,1fr))", gap: 5 }}>
                  {Object.entries(KEYWORDS).map(([id, kw]) => {
                    const tierRar = RARITIES[kw.minTier];
                    return (
                      <div key={id} style={{ padding: "6px 9px", borderRadius: 4, background: `${tierRar.color}07`, border: `1px solid ${tierRar.color}28`, display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                        <div style={{ flex: 1 }}>
                          <div style={{ fontSize: 9.5, color: tierRar.color, fontWeight: 700 }}>{id}</div>
                          <div style={{ fontSize: 7.5, color: "#333", lineHeight: 1.4, marginTop: 1, fontFamily: "'Crimson Text',serif" }}>{kw.desc}</div>
                        </div>
                        <div style={{ textAlign: "right", flexShrink: 0 }}>
                          <div style={{ fontSize: 11, color: "#888", fontWeight: 700 }}>{kw.cost}pt</div>
                          <div style={{ fontSize: 7.5, color: "#555" }}>{kw.se} SE</div>
                          <div style={{ fontSize: 7, color: tierRar.color }}>{tierRar.code}+</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </Panel>

              {/* Faction profiles */}
              <Panel title={tf('panel_faction_profiles')}>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(235px,1fr))", gap: 8 }}>
                  {Object.entries(FACTIONS).map(([f, fc]) => (
                    <div key={f} style={{ padding: "10px 12px", borderRadius: 5, background: `${fc.color}09`, border: `1px solid ${fc.color}28` }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 5 }}>
                        <span style={{ fontSize: 15 }}>{fc.emoji}</span>
                        <span style={{ fontSize: 10, color: fc.accent, fontWeight: 700 }}>{fc.displayName}</span>
                      </div>
                      <div style={{ fontSize: 8.5, color: "#3a3a5a", fontFamily: "'Crimson Text',serif", marginBottom: 6 }}>{fc.description}</div>
                      <div style={{ fontSize: 8, color: "#333", lineHeight: 1.8 }}>
                        <div>⚔ ATK ×{fc.statWeights.atk.toFixed(2)} &nbsp;·&nbsp; 🛡 DEF ×{fc.statWeights.def.toFixed(2)}</div>
                        {fc.guaranteedKeywords.length > 0 && <div style={{ color: fc.accent }}>★ {tf('guaranteed_label')} {fc.guaranteedKeywords.join(", ")}</div>}
                        <div style={{ color: "#222" }}>✕ {tf('forbidden_label')} {fc.forbiddenKeywords.join(", ")}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </Panel>
            </div>
          </div>
        )}

        {/* ── SCHEMA ── */}
        {tab === "schema" && (
          <div style={{ flex: 1, padding: 22, overflowY: "auto" }}>
            <div style={{ maxWidth: 660 }}>
              <div style={{ fontSize: 8, color: "#aaa", letterSpacing: 2, marginBottom: 12 }}>{tf('card_schema_label')}</div>
              <pre style={{ background: "#f8f8f8", border: "1px solid #e0e0e0", borderRadius: 8, padding: 18, fontSize: 11, color: "#6c5ce7", lineHeight: 1.75, fontFamily: "monospace", overflow: "auto" }}>
{JSON.stringify({
  id: "am_1711234567_ab12",
  name: "Forgeron de l'Abîme",
  faction: "Nains|Elfes|Humains|Morts-vivants|Démons|Dragons",
  type: "Unité|Action|Objet|Artefact|Magie",
  rarity: "Commune|Peu Commune|Rare|Épique|Légendaire",
  mana: "1–10",
  attack: "int (Unité) | null",
  defense: "int (Unité) | null",
  power: "int (Action/Magie) | null",
  keywords: ["Armure", "Résistance X"],
  ability: "Texte de capacité (IA)",
  flavorText: "Texte narratif (IA)",
  illustrationPrompt: "Midjourney prompt EN (IA)",
  budgetTotal: 44,
  budgetUsed: 41,
  generatedAt: "2026-03-21T10:00:00.000Z"
}, null, 2)}
              </pre>
            </div>
          </div>
        )}

        {/* ── PRINTS (Séries Limitées) ── */}
        {tab === "prints" && (
          <div style={{ flex: 1, padding: 22, overflowY: "auto" }}>
            <div style={{ fontSize: 8, color: "#aaa", letterSpacing: 2, marginBottom: 16 }}>{tf('limited_series_assignment')}</div>

            {printsCards.length === 0 ? (
              <div style={{ color: "#aaa", fontSize: 12, textAlign: "center", marginTop: 40 }}>{tf('no_dated_card')}</div>
            ) : (
              <div style={{ display: "grid", gridTemplateColumns: "300px 1fr", gap: 20, maxWidth: 1000 }}>
                {/* Left: card list */}
                <div>
                  <input
                    type="text"
                    value={printsSearch}
                    onChange={(e) => setPrintsSearch(e.target.value)}
                    placeholder={tf('search_placeholder')}
                    style={{ width: "100%", padding: "6px 10px", borderRadius: 6, border: "1px solid #e0e0e0", fontSize: 11, marginBottom: 8, fontFamily: "'Cinzel',serif" }}
                  />
                  <div style={{ background: "#fafafa", borderRadius: 8, border: "1px solid #e0e0e0", maxHeight: 500, overflowY: "auto" }}>
                    {printsCards
                      .filter(c => !printsSearch || c.name.toLowerCase().includes(printsSearch.toLowerCase()))
                      .map(c => (
                        <div
                          key={c.id}
                          onClick={() => { setSelectedPrintCard({ id: c.id, name: c.name, rarity: c.rarity }); loadPrintsList(c.id); }}
                          style={{
                            padding: "7px 10px", cursor: "pointer", fontSize: 11,
                            borderBottom: "1px solid #eee", fontFamily: "'Cinzel',serif",
                            background: selectedPrintCard?.id === c.id ? "#ffd70018" : "transparent",
                            borderLeft: selectedPrintCard?.id === c.id ? "3px solid #ffd700" : "3px solid transparent",
                            display: "flex", justifyContent: "space-between", alignItems: "center",
                          }}
                        >
                          <span>
                            <span style={{ color: "#4fc3f7", fontWeight: 700, marginRight: 6 }}>{c.mana_cost}</span>
                            {c.name}
                            {c.rarity && <span style={{ color: "#aaa", marginLeft: 6 }}>({getRarityLabel(c.rarity)})</span>}
                          </span>
                          <span style={{ fontSize: 9, color: "#bbb" }}>{c.card_year}/{String(c.card_month).padStart(2, "0")}</span>
                        </div>
                      ))}
                  </div>
                </div>

                {/* Right: prints detail */}
                <div>
                  {!selectedPrintCard ? (
                    <div style={{ padding: 40, textAlign: "center", color: "#bbb", fontSize: 11, background: "#fafafa", borderRadius: 8, border: "1px solid #e0e0e0" }}>
                      {tf('select_card_for_copies')}
                    </div>
                  ) : printsLoading ? (
                    <div style={{ padding: 20, color: "#aaa", fontSize: 11 }}>{tf('loading')}</div>
                  ) : (
                    <div style={{ background: "#fafafa", borderRadius: 8, border: "1px solid #e0e0e0", padding: 14 }}>
                      <div style={{ marginBottom: 12 }}>
                        <div style={{ fontSize: 13, fontWeight: 700, fontFamily: "'Cinzel',serif" }}>{selectedPrintCard.name}</div>
                        <div style={{ fontSize: 10, color: "#888" }}>
                          {tf('prints_summary', { rarity: selectedPrintCard.rarity ?? "", total: printsList.length, assigned: printsList.filter(p => p.owner_id).length, available: printsList.filter(p => !p.owner_id).length })}
                        </div>
                      </div>

                      <div style={{ maxHeight: 440, overflowY: "auto" }}>
                        <table style={{ width: "100%", fontSize: 11, borderCollapse: "collapse", fontFamily: "'Cinzel',serif" }}>
                          <thead>
                            <tr style={{ borderBottom: "2px solid #e0e0e0", textAlign: "left" }}>
                              <th style={{ padding: "5px 8px", fontWeight: 700, fontSize: 9, letterSpacing: 0.5 }}>#</th>
                              <th style={{ padding: "5px 8px", fontWeight: 700, fontSize: 9, letterSpacing: 0.5 }}>{tf('owner_th')}</th>
                              <th style={{ padding: "5px 8px", fontWeight: 700, fontSize: 9, letterSpacing: 0.5 }}>{tf('tradeable_th')}</th>
                              <th style={{ padding: "5px 8px", fontWeight: 700, fontSize: 9, letterSpacing: 0.5 }}>{tf('actions_th')}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {printsList.map(p => (
                              <tr key={p.id} style={{ borderBottom: "1px solid #eee" }}>
                                <td style={{ padding: "5px 8px", fontWeight: 700, color: "#ffd700" }}>#{p.print_number}/{p.max_prints}</td>
                                <td style={{ padding: "5px 8px" }}>
                                  {p.owner_username
                                    ? <span style={{ color: "#27ae60", fontWeight: 600 }}>{p.owner_username}</span>
                                    : <span style={{ color: "#ccc" }}>{tf('available_dash')}</span>}
                                </td>
                                <td style={{ padding: "5px 8px" }}>
                                  <button onClick={() => togglePrintTradeable(p.id, p.is_tradeable)} style={{
                                    padding: "2px 8px", borderRadius: 4, border: "none", fontSize: 9, fontWeight: 700, cursor: "pointer",
                                    background: p.is_tradeable ? "#27ae6022" : "#e74c3c22",
                                    color: p.is_tradeable ? "#27ae60" : "#e74c3c",
                                  }}>{p.is_tradeable ? tf('yes') : tf('no')}</button>
                                </td>
                                <td style={{ padding: "5px 8px" }}>
                                  {p.owner_id ? (
                                    <button onClick={() => assignPrint(p.id, null)} style={{
                                      padding: "3px 10px", borderRadius: 5, border: "none", background: "#e74c3c22", color: "#e74c3c", fontSize: 9, fontWeight: 700, cursor: "pointer",
                                    }}>{tf('unassign')}</button>
                                  ) : (
                                    <select value="" onChange={(e) => { if (e.target.value) assignPrint(p.id, e.target.value); }} style={{
                                      padding: "3px 6px", borderRadius: 5, border: "1px solid #ddd", fontSize: 9, fontFamily: "'Cinzel',serif",
                                    }}>
                                      <option value="">{tf('assign_to')}</option>
                                      {printsProfiles.map(prof => (
                                        <option key={prof.id} value={prof.id}>{prof.username}</option>
                                      ))}
                                    </select>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ── NEWS ── */}
        {tab === "news" && (
          <div style={{ flex: 1, padding: 22, overflowY: "auto" }}>
            <NewsForge />
          </div>
        )}
        {tab === "chartes" && (
          <div style={{ flex: 1, padding: 22, overflowY: "auto" }}>
            <StyleGuidesForge />
          </div>
        )}

      </div>
    </>
  );
}
