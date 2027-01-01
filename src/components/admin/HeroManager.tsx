"use client";

import { getClansForFaction, getClanPresentation, isClanOfFaction } from "@/lib/card-engine/clans";
import { HERO_MAX_HP } from "@/lib/game/constants";
import { HERO_HP_MAX, HERO_HP_MIN, pvDeDepart } from "@/lib/game/hero-hp";
import { useState, useEffect, useCallback, useMemo, Suspense } from "react";
import { Canvas } from "@react-three/fiber";
import { OrbitControls, Stage, useGLTF } from "@react-three/drei";
import type { TokenTemplate, Capability, ComposedEffect, HeroPowerEffect } from "@/lib/game/types";
import TokenCascadePicker from "@/components/admin/TokenCascadePicker";
import ComposedEffectsEditor from "@/components/card-forge/ComposedEffectsEditor";
import { ALLIANCES, ALLIANCE_UNIVERSELLE, getAllianceDisplayName, getFactionNamesForRace, getRarityLabel } from "@/lib/card-engine/constants";
import { ABILITIES, XY_ABILITY_IDS } from "@/lib/game/abilities";
import { CLES_COUTS_POUVOIR, MAX_COUT_POUVOIR, coutsDuPouvoir, coutsPouvoirStockes, pouvoirDeclenchable, type CleCoutPouvoir } from "@/lib/game/hero-power";
import { decrireCoutsPouvoir } from "@/lib/game/hero-power-text";
import { applyKeywordValueToLabel } from "@/lib/game/keyword-labels";
import { MAX_EFFETS_POUVOIR } from "@/lib/game/hero-power";
import { decrirePouvoir } from "@/lib/game/hero-power-text";
import { autoTrimDarkBorders } from "@/lib/card-back-frames";
import { AIDE_DU_MOIS, DU_MOIS, OptionsMois, nomDuMois, useEditions } from "@/components/admin/editionDuMois";

// eslint-disable-next-line @typescript-eslint/no-unused-vars -- utilisé uniquement comme type (typeof RACES[number])
const RACES = [
  "humans", "elves", "dwarves", "halflings",
  "beastmen", "giants", "dark_elves", "orcs_goblins", "undead",
] as const;
type Race = typeof RACES[number];

const RACE_LABELS: Record<Race, string> = {
  humans: "Humains",
  elves: "Elfes",
  dwarves: "Nains",
  halflings: "Halflings",
  beastmen: "Hommes-bêtes",
  giants: "Géants",
  dark_elves: "Elfes corrompus",
  orcs_goblins: "Orcs & Gobelins",
  undead: "Morts-vivants",
};

// Sensible initial values for the form. Alliance is picked first, then the
// race dropdown shows only the races registered in ALLIANCES[alliance].races.
const INITIAL_ALLIANCE = "Humains";
const INITIAL_RACE = "Humains";

// Universel (réservoir sans alliance) n'a pas de héros.
const ALLIANCE_IDS = Object.keys(ALLIANCES).filter((f) => f !== ALLIANCE_UNIVERSELLE);

// Map a race string (granular like "Aigles Géants" or legacy simplified like
// "elves") to the user-facing label. Granular races already are the label.
/** Une case « par défaut ». Trois usages identiques : race, faction, alliance. */
function CaseDefaut({
  cochee, libelle, onChange,
}: {
  cochee: boolean;
  libelle: string;
  onChange: (v: boolean) => void;
}) {
  return (
    <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 10, color: "#333", cursor: "pointer" }}>
      <input type="checkbox" checked={cochee} onChange={(e) => onChange(e.target.checked)} />
      {libelle}
    </label>
  );
}

function raceDisplayLabel(r: string): string {
  if (r in RACE_LABELS) return RACE_LABELS[r as Race];
  return r;
}

const RARITIES = ["Commune", "Peu Commune", "Rare", "Épique", "Légendaire"];
const DEFAULT_MAX_PRINTS: Record<string, number> = {
  "Légendaire": 1,
  "Épique": 10,
  "Rare": 100,
  "Peu Commune": 1000,
};

// Re-encodes a base64 image to a smaller WebP (preserves alpha, much
// smaller than PNG). Used after AI image generation to keep the in-state
// payload reasonable — Imagen/Gemini PNGs can hit 5+ MB which makes the
// /api/heroes JSON body too big to ship in one request.
async function compressBase64Image(
  base64: string,
  mime: string,
  maxDim: number = 768,
  quality: number = 0.85,
): Promise<{ base64: string; mime: string }> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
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
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        reject(new Error("Canvas 2D context unavailable"));
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      const dataUrl = canvas.toDataURL("image/webp", quality);
      resolve({
        base64: dataUrl.split(",")[1],
        mime: "image/webp",
      });
    };
    img.onerror = () => reject(new Error("Image load failed"));
    img.src = `data:${mime};base64,${base64}`;
  });
}

// Power system V2 — see /Users/encellefabrice/.claude/plans/tender-tickling-wilkes.md
// for the design. A hero power is (mode, keywordId, params, tokenId?).

const POWER_MODE_LABELS: Record<"grant_keyword" | "spell_trigger" | "aura" | "composed", string> = {
  grant_keyword: "1. Donner la capacité à une créature ciblée",
  spell_trigger: "2. Déclencher l'effet une fois (comme une action)",
  aura: "3. Activer comme aura persistante (cumulable)",
  composed: "4. Effet composé (avancé : dégâts/soin/buff/cibles…)",
};

// Capacité composée par défaut pour un pouvoir de héros (mode "composed").
// uid stable "hp_0" attendu par le moteur (heroPowerSyntheticCard).
function defaultHeroComposedCap(): Capability {
  return {
    uid: "hp_0", trigger: "spell_resolution", effectKind: "immediate", abilityId: "_composed",
    composed: { content: "deal_damage", magnitude: { x: 1 }, target: { entity: "unit", count: 1, side: "enemy", location: "board", designation: "choice" } },
  };
}

// Imports below — ABILITIES is the unified registry shared with creature
// + spell sides. We pick the picker entries from there.

/** Libellés des coûts additionnels du pouvoir dans le formulaire. */
const LIBELLES_COUTS_POUVOIR: Record<CleCoutPouvoir, { nom: string; aide: string }> = {
  life: { nom: "PV", aide: "PV du héros payés à chaque activation (l'armure ne les absorbe pas ; interdit si cela le tuerait)." },
  discard: { nom: "Défausse", aide: "Cartes de la main à défausser, au choix du joueur." },
  sacrifice: { nom: "Sacrifice", aide: "Unités alliées à sacrifier, au choix du joueur." },
  exile: { nom: "Exil", aide: "Cartes exilées du dessus du deck, d'office." },
  topdeck: { nom: "Repli", aide: "Cartes de la main à replacer sur le dessus du deck, au choix du joueur." },
  retreat: { nom: "Retraite", aide: "Unités alliées à remonter en main, au choix du joueur." },
};

interface HeroRow {
  /** Clan du héros (narratif). */
  clan?: string | null;
  id: number;
  name: string;
  race: string;
  alliance: string | null;
  faction: string | null;
  power_name: string | null;
  power_type: "active" | "passive" | null;
  power_cost: number | null;
  power_effect: Record<string, unknown> | null;
  power_description: string | null;
  power_usage_limit: number | null;
  /** Coûts additionnels du pouvoir ; absent tant que la migration
   *  heroes-power-extra-costs n'est pas passée. */
  power_extra_costs?: Record<string, number> | null;
  /** PV de départ (et maximum) du héros ; absent tant que la migration
   *  heroes-starting-hp n'est pas passée. */
  starting_hp?: number | null;
  power_image_url: string | null;
  glb_url: string | null;
  thumbnail_url: string | null;
  is_active: boolean;
  rarity: string | null;
  max_prints: number | null;
  /** Réservé à l'abonnement : héros d'une édition du mois. */
  subscription_only?: boolean;
  /** Visage par défaut de sa RACE. Historique — les deux niveaux au-dessus
   *  sont indépendants, un héros peut porter les trois. */
  is_default: boolean;
  is_default_faction: boolean;
  is_default_alliance: boolean;
  created_at: string;
}

const STYLE = {
  card: { background: "#fff", borderRadius: 8, border: "1px solid #e0e0e0", padding: 16, marginBottom: 14 } as React.CSSProperties,
  title: { fontSize: 13, fontFamily: "'Cinzel',serif", fontWeight: 700, color: "#333", marginBottom: 12, letterSpacing: 1 } as React.CSSProperties,
  label: { fontSize: 10.5, color: "#5a5a5a", fontFamily: "'Cinzel',serif", letterSpacing: 0.5 } as React.CSSProperties,
  // Un champ impose SA couleur et SON fond. Sans ça il hérite de `--am-ink`
  // (#efe8d6), une teinte parchemin prévue pour les fonds sombres du jeu — sur
  // une carte blanche, la valeur saisie devenait illisible. Un contrôle de
  // formulaire ne doit rien devoir à l'ambiance de la page qui l'accueille.
  input: {
    width: "100%", padding: "7px 10px", borderRadius: 5,
    border: "1px solid #c9c9c9", background: "#fff", color: "#1a1a1a",
    fontSize: 13.5, marginTop: 4, fontFamily: "'Crimson Text',serif",
  } as React.CSSProperties,
  badge: { fontSize: 9, padding: "2px 8px", borderRadius: 4, fontFamily: "'Cinzel',serif", fontWeight: 700 } as React.CSSProperties,
  button: { padding: "6px 20px", borderRadius: 6, border: "none", background: "#333", color: "#fff", fontSize: 10, fontFamily: "'Cinzel',serif", fontWeight: 700, cursor: "pointer" } as React.CSSProperties,
};

function GlbPreview({ url }: { url: string }) {
  const gltf = useGLTF(url);
  return <primitive object={gltf.scene} />;
}

export default function HeroManager() {
  const [heroes, setHeroes] = useState<HeroRow[]>([]);
  // Filtres de la LISTE des héros (sans effet sur le formulaire au-dessus).
  const [filtreNom, setFiltreNom] = useState("");
  const [filtreAlliance, setFiltreAlliance] = useState("");
  const [filtreFaction, setFiltreFaction] = useState("");
  const [filtreRace, setFiltreRace] = useState("");
  const [filtreRarete, setFiltreRarete] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  // Form state
  const [name, setName] = useState("");
  const [race, setRace] = useState<string>(INITIAL_RACE);
  const [alliance, setAlliance] = useState<string>(INITIAL_ALLIANCE);
  const [faction, setFaction] = useState<string>("");
  // Clan du héros : narratif, parmi ceux de sa faction.
  const [clan, setClan] = useState<string>("");
  const [generatingPortrait, setGeneratingPortrait] = useState(false);
  const [portraitError, setPortraitError] = useState<string | null>(null);
  const [extraContext, setExtraContext] = useState("");
  const [composedPrompt, setComposedPrompt] = useState("");
  const [composingPrompt, setComposingPrompt] = useState(false);
  const [refImageBase64, setRefImageBase64] = useState<string | null>(null);
  const [refImageMime, setRefImageMime] = useState<string | null>(null);
  const [refImagePreview, setRefImagePreview] = useState<string | null>(null);
  const [useReference, setUseReference] = useState(false);
  // Power image (cast overlay illustration). Independent flow from the
  // portrait — generated using the hero portrait as multimodal reference.
  const [actionContext, setActionContext] = useState("");
  const [composedPowerPrompt, setComposedPowerPrompt] = useState("");
  const [composingPowerPrompt, setComposingPowerPrompt] = useState(false);
  const [generatingPowerImage, setGeneratingPowerImage] = useState(false);
  const [powerImageBase64, setPowerImageBase64] = useState<string | null>(null);
  const [powerImageMime, setPowerImageMime] = useState<string | null>(null);
  const [powerImagePreview, setPowerImagePreview] = useState<string | null>(null);
  const [powerImageError, setPowerImageError] = useState<string | null>(null);
  // Bruitage du pouvoir de CE héros. Absent ⇒ repli sur le son global
  // `hero_power`, commun à tous les héros.
  const [powerSfxBase64, setPowerSfxBase64] = useState<string | null>(null);
  const [powerSfxMime, setPowerSfxMime] = useState<string | null>(null);
  const [powerSfxName, setPowerSfxName] = useState<string | null>(null);
  const [powerName, setPowerName] = useState("");
  const [powerCost, setPowerCost] = useState<number>(2);
  // V2 power system : (mode, keywordId, params).
  const [powerMode, setPowerMode] = useState<"grant_keyword" | "spell_trigger" | "aura" | "composed">("grant_keyword");
  const [powerComposed, setPowerComposed] = useState<Capability[]>([defaultHeroComposedCap()]);
  const [powerKeywordId, setPowerKeywordId] = useState<string>("divine_shield");
  const [powerParamAmount, setPowerParamAmount] = useState<number>(1);
  // Second membre (Y) des capacités CONFÉRÉES à couple — Gloire +X/+Y. Distinct
  // de attack/health, qui sont les params d'un effet de SORT (Renforcement).
  const [powerParamAmountY, setPowerParamAmountY] = useState<number>(1);
  const [powerParamAttack, setPowerParamAttack] = useState<number>(0);
  const [powerParamHealth, setPowerParamHealth] = useState<number>(0);
  // Appel Suprême (pouvoir) : race ciblée fixée sur le pouvoir.
  const [powerTokenId, setPowerTokenId] = useState<number | null>(null);
  // null = unlimited
  const [powerUsageLimit, setPowerUsageLimit] = useState<number | null>(null);
  // Coûts additionnels du pouvoir (PV, défausse, sacrifice, exil, repli,
  // retraite). `coutsCharges` : leur forme stockée au chargement — le champ
  // n'est envoyé au serveur que s'il a changé.
  const [extraCosts, setExtraCosts] = useState<Record<CleCoutPouvoir, number>>(coutsDuPouvoir(null));
  const [coutsCharges, setCoutsCharges] = useState<string>("null");
  // Pouvoir à PLUSIEURS effets (3 au plus) : `effets` garde la liste, le
  // formulaire ci-dessous édite l'effet n°`effetActif`. Vide = un seul effet,
  // porté par le formulaire.
  const [effets, setEffets] = useState<Record<string, unknown>[]>([]);
  const [effetActif, setEffetActif] = useState(0);
  // PV de départ du héros — levier d'équilibrage de son pouvoir (cf. hero-hp.ts).
  const [startingHp, setStartingHp] = useState<number>(HERO_MAX_HP);

  // Token registry (reused by the cascade picker for summon_token).
  const [tokenTemplates, setTokenTemplates] = useState<TokenTemplate[]>([]);
  useEffect(() => {
    fetch("/api/token-templates")
      .then(r => r.ok ? r.json() : [])
      .then((data) => Array.isArray(data) ? setTokenTemplates(data) : null)
      .catch(() => { /* ignore */ });
  }, []);
  const [powerDescription, setPowerDescription] = useState("");
  const [glbFile, setGlbFile] = useState<File | null>(null);
  const [glbPreviewUrl, setGlbPreviewUrl] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<string | null>(null);
  const [thumbnailBase64, setThumbnailBase64] = useState<string | null>(null);
  const [thumbnailMimeType, setThumbnailMimeType] = useState<string | null>(null);
  const [thumbnailPreview, setThumbnailPreview] = useState<string | null>(null);
  const [rarity, setRarity] = useState<string>("Commune");
  const [maxPrints, setMaxPrints] = useState<number | null>(null);
  const [isDefault, setIsDefault] = useState(false);
  // Héros du mois (abonnement) : mois de l'édition à laquelle il est rattaché,
  // ou "" s'il n'est pas un héros du mois. Les éditions connues donnent, pour
  // chaque héros déjà rattaché, son mois et si l'édition est publiée.
  const [moisEdition, setMoisEdition] = useState<string>("");
  const { editions, reload: loadEditions, editionDe: editionDuHeros, moisLibres } = useEditions("hero_id");

  // null = mode création ; number = id du héros en cours d'édition.
  const [editingHeroId, setEditingHeroId] = useState<number | null>(null);
  const isEditing = editingHeroId !== null;
  // Référence vers la ligne héros en cours d'édition — utilisée pour afficher
  // les fichiers actuels (GLB notamment) dans le formulaire.
  const editingHero = useMemo<HeroRow | null>(() => {
    if (editingHeroId === null) return null;
    return heroes.find(h => h.id === editingHeroId) ?? null;
  }, [editingHeroId, heroes]);

  const loadHeroes = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/heroes");
      const data = await res.json();
      setHeroes(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error("Erreur chargement héros:", err);
    }
    setLoading(false);
  }, []);

  useEffect(() => { loadHeroes(); }, [loadHeroes]);

  // Revoke blob URL when replaced
  useEffect(() => {
    return () => {
      if (glbPreviewUrl?.startsWith("blob:")) URL.revokeObjectURL(glbPreviewUrl);
    };
  }, [glbPreviewUrl]);

  // Available races derived from the selected alliance. Alliance is the parent
  // category (Elfes, Hommes-Bêtes, …); race is the granular kind within it
  // (Elfes / Aigles Géants / Fées for the Elfes alliance, etc.).
  const availableRaces = useMemo<string[]>(() => {
    if (!alliance) return [];
    return ALLIANCES[alliance]?.races ?? [];
  }, [alliance]);

  // Available factions for the selected alliance AND race. Race-specific faction
  // groups (e.g. Émeraudes for Fées, Cimes Éternelles for Aigles Géants) only
  // surface for the matching race; transversal ("all") factions always apply.
  // Alliances without factions (Mercenaires) → empty list disables the dropdown.
  const availableFactions = useMemo<string[]>(() => {
    if (!alliance) return [];
    return getFactionNamesForRace(alliance, race);
  }, [alliance, race]);

  // When the alliance changes, snap the race onto a valid value for the new
  // alliance (or empty if the user picked "Aucune"). En édition la race est
  // verrouillée — on n'écrase jamais la valeur originale, même si l'alliance
  // change pour une qui ne la contient pas dans sa liste.
  useEffect(() => {
    if (isEditing) return;
    if (availableRaces.length === 0) {
      if (race !== "") setRace("");
      return;
    }
    if (!availableRaces.includes(race)) {
      setRace(availableRaces[0]);
    }
  }, [availableRaces, race, isEditing]);

  // L'alliance et la race sont-elles connues du moteur ? Une valeur héritée —
  // slug anglais (`elves`), alliance absorbée par la refonte (`Hobbits`) — ne
  // correspond à aucun groupe de factions, et le menu reste vide sans que rien ne
  // dise pourquoi. Le champ Race étant verrouillé en édition, l'écran n'offrait
  // aucune issue.
  const allianceInconnue = !!alliance && !ALLIANCES[alliance];
  const raceInconnue = !!alliance && !!race && !allianceInconnue
    && !ALLIANCES[alliance].races.includes(race);

  // Remise à zéro de la faction quand il n'est plus valide POUR UNE ALLIANCE QUI EN
  // DÉCLARE. Sans cette condition, ouvrir la fiche d'un héros à la race
  // héritée effaçait sa faction en silence — la liste était vide, donc tout faction
  // en était « absent ». Elendil a perdu « Elfes de Lumière » ainsi.
  useEffect(() => {
    if (faction && availableFactions.length > 0 && !availableFactions.includes(faction)) {
      setFaction("");
    }
  }, [availableFactions, faction]);

  const handleGlbChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (!lower.endsWith(".glb") && !lower.endsWith(".gltf")) {
      setError("Format non supporté — .glb ou .gltf requis");
      return;
    }
    if (file.size > 100 * 1024 * 1024) {
      setError("Fichier trop lourd (max 100 Mo)");
      return;
    }
    setError(null);
    setGlbFile(file);
    if (glbPreviewUrl?.startsWith("blob:")) URL.revokeObjectURL(glbPreviewUrl);
    setGlbPreviewUrl(URL.createObjectURL(file));
  };

  const handleThumbnailChange = (e: React.ChangeEvent<HTMLInputElement>) => {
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
      setThumbnailBase64(base64);
      setThumbnailMimeType("image/webp");
      setThumbnailPreview(dataUrl);
    };
    img.src = URL.createObjectURL(file);
  };

  const resetForm = () => {
    setName("");
    setAlliance(INITIAL_ALLIANCE);
    setRace(INITIAL_RACE);
    setFaction("");
    setPortraitError(null);
    setExtraContext("");
    setComposedPrompt("");
    setRefImageBase64(null);
    setRefImageMime(null);
    setRefImagePreview(null);
    setUseReference(false);
    setActionContext("");
    setComposedPowerPrompt("");
    setPowerImageBase64(null);
    setPowerImageMime(null);
    setPowerImagePreview(null);
    setPowerImageError(null);
    setPowerSfxBase64(null); setPowerSfxMime(null); setPowerSfxName(null);
    setPowerName("");
    setPowerCost(2);
    setExtraCosts(coutsDuPouvoir(null));
    setCoutsCharges("null");
    setPowerMode("grant_keyword");
    setEffets([]);
    setEffetActif(0);
    setPowerComposed([defaultHeroComposedCap()]);
    setPowerKeywordId("divine_shield");
    setPowerParamAmount(1);
    setPowerParamAmountY(1);
    setPowerParamAttack(0);
    setPowerParamHealth(0);
    setPowerTokenId(null);
    setPowerUsageLimit(null);
    setStartingHp(HERO_MAX_HP);
    setPowerDescription("");
    if (glbPreviewUrl?.startsWith("blob:")) URL.revokeObjectURL(glbPreviewUrl);
    setGlbFile(null);
    setGlbPreviewUrl(null);
    setUploadProgress(null);
    setThumbnailBase64(null);
    setThumbnailMimeType(null);
    setThumbnailPreview(null);
    setRarity("Commune");
    setMoisEdition("");
    setMaxPrints(null);
    setIsDefault(false);
    setEditingHeroId(null);
    setError(null);
    setMessage(null);
  };

  // Charge un héros existant dans le formulaire et bascule en mode édition.
  // Les champs IA (prompts, ref images) sont remis à zéro car ils ne se
  // transmettent pas d'un héros à l'autre. Les fichiers (GLB / thumbnail /
  // power image) restent vides côté base64 — l'aperçu pointe sur l'URL
  // distante existante, et le PUT n'écrasera ces fichiers que si l'utilisateur
  // re-uploade ou régénère via IA.
  /** Remplit le formulaire d'UN effet de pouvoir (mode, capacité, valeurs). */
  const chargerEffetDansFormulaire = (pe: Record<string, unknown>) => {
    const mode = pe.mode === "spell_trigger" || pe.mode === "aura" || pe.mode === "composed" ? pe.mode : "grant_keyword";
    setPowerMode(mode as "grant_keyword" | "spell_trigger" | "aura" | "composed");
    // mode "composed" : on charge l'effet composé dans une capacité unique "hp_0".
    setPowerComposed(
      mode === "composed" && pe.composed
        ? [{ uid: "hp_0", trigger: "spell_resolution", effectKind: "immediate", abilityId: "_composed", composed: pe.composed as ComposedEffect }]
        : [defaultHeroComposedCap()],
    );
    const kwid = typeof pe.keywordId === "string" && pe.keywordId in ABILITIES ? pe.keywordId : "divine_shield";
    setPowerKeywordId(kwid);
    const params = (pe.params ?? {}) as Record<string, unknown>;
    setPowerParamAmount(typeof params.amount === "number" ? params.amount : 1);
    setPowerParamAmountY(typeof params.amountY === "number" ? params.amountY : 1);
    setPowerParamAttack(typeof params.attack === "number" ? params.attack : 0);
    setPowerParamHealth(typeof params.health === "number" ? params.health : 0);
    setPowerTokenId(typeof pe.tokenId === "number" ? pe.tokenId : null);
  };

  const loadHeroIntoForm = (hero: HeroRow) => {
    setName(hero.name ?? "");
    setAlliance(hero.alliance ?? "");
    setRace(hero.race ?? "");
    setFaction(hero.faction ?? "");
    setClan(hero.clan ?? "");

    setPowerName(hero.power_name ?? "");
    setPowerCost(typeof hero.power_cost === "number" ? hero.power_cost : 2);
    setPowerDescription(hero.power_description ?? "");
    // Un objet (forme historique) ou une liste d'effets : le formulaire montre le premier.
    const liste = (Array.isArray(hero.power_effect) ? hero.power_effect : hero.power_effect ? [hero.power_effect] : [])
      .slice(0, MAX_EFFETS_POUVOIR) as Record<string, unknown>[];
    setEffets(liste);
    setEffetActif(0);
    chargerEffetDansFormulaire(liste[0] ?? {});
    setPowerUsageLimit(typeof hero.power_usage_limit === "number" ? hero.power_usage_limit : null);
    setExtraCosts(coutsDuPouvoir({ powerExtraCosts: hero.power_extra_costs ?? null }));
    setCoutsCharges(JSON.stringify(coutsPouvoirStockes(hero.power_extra_costs ?? null)));
    setStartingHp(pvDeDepart({ startingHp: hero.starting_hp }));

    setRarity(hero.rarity ?? "Commune");
    setMaxPrints(hero.max_prints ?? null);
    setMoisEdition(editionDuHeros(hero.id)?.month ?? "");
    setIsDefault(!!hero.is_default);

    setThumbnailBase64(null);
    setThumbnailMimeType(null);
    setThumbnailPreview(hero.thumbnail_url ?? null);
    setPowerImageBase64(null);
    setPowerImageMime(null);
    setPowerImagePreview(hero.power_image_url ?? null);
    // Le son déjà enregistré n'est pas rechargé en aperçu (pas de lecteur ici) :
    // seul un NOUVEAU fichier est envoyé, l'existant reste en base.
    setPowerSfxBase64(null); setPowerSfxMime(null); setPowerSfxName(null);

    if (glbPreviewUrl?.startsWith("blob:")) URL.revokeObjectURL(glbPreviewUrl);
    setGlbFile(null);
    setGlbPreviewUrl(null);

    setExtraContext("");
    setComposedPrompt("");
    setRefImageBase64(null);
    setRefImageMime(null);
    setRefImagePreview(null);
    setUseReference(false);
    setActionContext("");
    setComposedPowerPrompt("");
    setPortraitError(null);
    setPowerImageError(null);

    setEditingHeroId(hero.id);
    setError(null);
    setMessage(null);
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const handleRefImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const img = new window.Image();
    img.onload = () => {
      const MAX = 768;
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
      const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
      const base64 = dataUrl.split(",")[1];
      setRefImageBase64(base64);
      setRefImageMime("image/jpeg");
      setRefImagePreview(dataUrl);
      setUseReference(true);
    };
    img.src = URL.createObjectURL(file);
  };

  const handleRemoveRefImage = () => {
    setRefImageBase64(null);
    setRefImageMime(null);
    setRefImagePreview(null);
    setUseReference(false);
  };

  const handleComposePrompt = async () => {
    setComposingPrompt(true);
    setPortraitError(null);
    try {
      const res = await fetch("/api/heroes/compose-prompt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim() || null,
          race,
          alliance: alliance || null,
          faction: faction || null,
          extraContext: extraContext.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPortraitError(data.error || `Erreur ${res.status}`);
        return;
      }
      setComposedPrompt(data.prompt || "");
    } catch (err) {
      setPortraitError(err instanceof Error ? err.message : "Erreur réseau");
    } finally {
      setComposingPrompt(false);
    }
  };

  const handleGeneratePortrait = async () => {
    if (!composedPrompt.trim()) {
      setPortraitError("Compose d'abord le prompt (étape 1).");
      return;
    }
    setGeneratingPortrait(true);
    setPortraitError(null);
    try {
      const body: Record<string, unknown> = {
        prompt: composedPrompt,
        race, // kept for telemetry / fallback validation
        useReference: useReference && !!refImageBase64,
      };
      if (useReference && refImageBase64 && refImageMime) {
        body.referenceImageBase64 = refImageBase64;
        body.referenceImageMimeType = refImageMime;
      }
      const res = await fetch("/api/heroes/generate-portrait", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        setPortraitError(data.error || `Erreur ${res.status}`);
        return;
      }
      // Re-encode the AI PNG (often 3-6 MB base64) to WebP so the eventual
      // /api/heroes save body stays under the JSON parse ceiling.
      const compressed = await compressBase64Image(
        data.imageBase64,
        data.mimeType || "image/png",
        768,
      );
      setThumbnailBase64(compressed.base64);
      setThumbnailMimeType(compressed.mime);
      setThumbnailPreview(`data:${compressed.mime};base64,${compressed.base64}`);
    } catch (err) {
      setPortraitError(err instanceof Error ? err.message : "Erreur réseau");
    } finally {
      setGeneratingPortrait(false);
    }
  };

  const handlePowerImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const img = new window.Image();
    img.onload = () => {
      const MAX = 768;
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
      const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
      const base64 = dataUrl.split(",")[1];
      setPowerImageBase64(base64);
      setPowerImageMime("image/jpeg");
      setPowerImagePreview(dataUrl);
    };
    img.src = URL.createObjectURL(file);
  };

  const handleRemovePowerImage = () => {
    setPowerImageBase64(null);
    setPowerImageMime(null);
    setPowerImagePreview(null);
  };

  const handleComposePowerPrompt = async () => {
    setComposingPowerPrompt(true);
    setPowerImageError(null);
    try {
      const res = await fetch("/api/heroes/compose-power-prompt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim() || null,
          race,
          alliance: alliance || null,
          faction: faction || null,
          powerName: powerName.trim() || null,
          // Le texte GÉNÉRÉ depuis les effets : c'est lui que le joueur lira.
          powerDescription: decrirePouvoir(listeEffetsCourante() as unknown as HeroPowerEffect[], tokenTemplates)
            ?? (powerDescription.trim() || null),
          actionContext: actionContext.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPowerImageError(data.error || `Erreur ${res.status}`);
        return;
      }
      setComposedPowerPrompt(data.prompt || "");
    } catch (err) {
      setPowerImageError(err instanceof Error ? err.message : "Erreur réseau");
    } finally {
      setComposingPowerPrompt(false);
    }
  };

  const handleGeneratePowerImage = async () => {
    if (!composedPowerPrompt.trim()) {
      setPowerImageError("Compose d'abord le prompt (étape 1).");
      return;
    }
    // In edit mode the existing portrait lives only as a remote URL
    // (`thumbnailPreview`) — `thumbnailBase64` stays null until the user
    // re-uploads or regenerates. Fetch the URL and decode it to base64
    // on the fly so the user doesn't have to regenerate the portrait
    // just to refresh the power visual.
    let refBase64 = thumbnailBase64;
    let refMime = thumbnailMimeType;
    if ((!refBase64 || !refMime) && thumbnailPreview) {
      try {
        const r = await fetch(thumbnailPreview);
        if (!r.ok) throw new Error(`fetch ${r.status}`);
        const blob = await r.blob();
        refMime = blob.type || "image/webp";
        refBase64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            const result = reader.result as string;
            const comma = result.indexOf(",");
            resolve(comma >= 0 ? result.slice(comma + 1) : result);
          };
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(blob);
        });
      } catch (err) {
        setPowerImageError(`Impossible de charger le portrait existant comme référence (${err instanceof Error ? err.message : "erreur réseau"}). Régénère ou re-upload le portrait.`);
        return;
      }
    }
    if (!refBase64 || !refMime) {
      setPowerImageError("Génère ou upload d'abord le portrait du héros — il sert de référence visuelle.");
      return;
    }
    setGeneratingPowerImage(true);
    setPowerImageError(null);
    try {
      const res = await fetch("/api/heroes/generate-power-image", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: composedPowerPrompt,
          referenceImageBase64: refBase64,
          referenceImageMimeType: refMime,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPowerImageError(data.error || `Erreur ${res.status}`);
        return;
      }
      // Same trick que le card forge : Gemini renvoie souvent l'art en 5:7
      // mais avec des bandes noires en haut/bas (letterbox). On coupe d'abord
      // les bordures uniformes avant de réencoder, sinon le HeroPowerCastOverlay
      // affiche le letterbox tel quel.
      const trimmed = await autoTrimDarkBorders(
        data.imageBase64,
        data.mimeType || "image/png",
      );
      // Re-encode to WebP at 768 px max — the cast overlay shows it at
      // 252×350, so plenty of headroom while keeping the body small enough
      // to ship to /api/heroes alongside the portrait base64.
      const compressed = await compressBase64Image(
        trimmed.base64,
        trimmed.mime,
        768,
      );
      setPowerImageBase64(compressed.base64);
      setPowerImageMime(compressed.mime);
      setPowerImagePreview(`data:${compressed.mime};base64,${compressed.base64}`);
    } catch (err) {
      setPowerImageError(err instanceof Error ? err.message : "Erreur réseau");
    } finally {
      setGeneratingPowerImage(false);
    }
  };

  /** L'effet décrit par le formulaire ; null si incomplet (composé vide). */
  const effetDuFormulaire = (): Record<string, unknown> | null => {
    let powerEffect: Record<string, unknown>;
    if (powerMode === "composed") {
      // Mode 4 : effet composé générique (résolu comme un sort lancé par le
      // héros). On persiste l'unique ComposedEffect ; keywordId est ignoré.
      const composed = powerComposed[0]?.composed;
      if (!composed) return null;
      powerEffect = { mode: "composed", keywordId: "_composed", composed };
    } else {
      // Only include params that the chosen keyword actually consumes (server validates).
      const ability = ABILITIES[powerKeywordId];
      const wantsAmount =
        !!ability?.spell?.params?.includes("amount")
        // Creature-side scalable keywords (Résistance X, Carnage X, …) also
        // need the X value persisted.
        || !!ability?.creature?.scalable;
      const wantsAttack = !!ability?.spell?.params?.includes("attack");
      const wantsHealth = !!ability?.spell?.params?.includes("health");
      // Capacité conférée à couple (Gloire +X/+Y) : le Y accompagne le X.
      const wantsAmountY = XY_ABILITY_IDS.has(powerKeywordId);
      const params: { amount?: number; amountY?: number; attack?: number; health?: number } = {};
      if (wantsAmount) params.amount = powerParamAmount;
      if (wantsAmountY) params.amountY = powerParamAmountY;
      if (wantsAttack) params.attack = powerParamAttack;
      if (wantsHealth) params.health = powerParamHealth;
      // Mode 3 (aura) also benefits from a stack-multiplier value even on
      // keywords that don't formally declare a scalable param.
      if (!wantsAmount && !wantsAmountY && !wantsAttack && !wantsHealth && powerMode === "aura" && powerParamAmount > 0) {
        params.amount = powerParamAmount;
      }
      powerEffect = {
        mode: powerMode,
        keywordId: powerKeywordId,
      };
      if (Object.keys(params).length > 0) powerEffect.params = params;
      if ((powerKeywordId === "convocation" || powerKeywordId === "convocation_simple") && powerTokenId != null) {
        powerEffect.tokenId = powerTokenId;
      }
    }

    return powerEffect;
  };

  /** Tous les effets, l'effet affiché remplacé par ce que montre le formulaire. */
  const listeEffetsCourante = (): Record<string, unknown>[] => {
    const courant = effetDuFormulaire();
    const base = effets.length ? [...effets] : [{}];
    if (courant) base[effetActif] = courant;
    return base.filter((e) => typeof e.mode === "string");
  };
  const allerAEffet = (k: number) => {
    const l = listeEffetsCourante();
    setEffets(l);
    setEffetActif(k);
    chargerEffetDansFormulaire(l[k] ?? {});
  };
  const ajouterEffet = () => {
    const l = listeEffetsCourante();
    if (l.length >= MAX_EFFETS_POUVOIR) return;
    l.push({ mode: "spell_trigger", keywordId: "inspiration", params: { amount: 1 } });
    setEffets(l);
    setEffetActif(l.length - 1);
    chargerEffetDansFormulaire(l[l.length - 1]);
  };
  const supprimerEffet = () => {
    const l = listeEffetsCourante();
    if (l.length <= 1) return;
    l.splice(effetActif, 1);
    const k = Math.max(0, effetActif - 1);
    setEffets(l);
    setEffetActif(k);
    chargerEffetDansFormulaire(l[k]);
  };
  const deplacerEffet = (d: -1 | 1) => {
    const l = listeEffetsCourante();
    const k = effetActif + d;
    if (k < 0 || k >= l.length) return;
    [l[effetActif], l[k]] = [l[k], l[effetActif]];
    setEffets(l);
    setEffetActif(k); // l'effet affiché suit son déplacement
  };

  const handleSave = async () => {
    if (!name.trim()) {
      setError("Nom requis");
      return;
    }
    // UNE FACTION, ET ELLE SEULE : un héros sans faction ne mène aucun deck.
    if (!faction) {
      setError("Un héros doit appartenir à une faction.");
      return;
    }
    // En création, le héros doit avoir au moins un visuel (GLB OU
    // thumbnail) sinon l'in-game tombe sur un placeholder. En édition,
    // le héros existant en base a déjà ces fichiers — on n'exige rien
    // de nouveau, l'utilisateur peut juste retoucher des champs texte.
    if (!isEditing && !glbFile && !thumbnailBase64) {
      setError("Modèle 3D (GLB) ou image 2D requis");
      return;
    }
    // Les effets du pouvoir : un objet s'il est seul (forme historique,
    // compatible), sinon la liste dans l'ordre de résolution.
    if (!effetDuFormulaire()) {
      setError("Effet composé manquant.");
      return;
    }
    const listeEffets = listeEffetsCourante();
    const powerEffect = listeEffets.length === 1 ? listeEffets[0] : listeEffets;
    // Le texte du pouvoir est GÉNÉRÉ depuis ses effets ; on l'enregistre aussi
    // en base, où il sert de repli et nourrit le prompt de l'illustration.
    const descriptionGeneree = decrirePouvoir(powerEffect as unknown as HeroPowerEffect[], tokenTemplates) ?? "";

    setSaving(true);
    setError(null);
    setMessage(null);
    setUploadProgress("Préparation…");
    try {
      // 1. Si un GLB est fourni, l'uploader d'abord. Sinon (héros 2D),
      //    on saute cette étape et on passe directement à l'insert.
      let publicGlbUrl: string | null = null;
      if (glbFile) {
        const ext = glbFile.name.toLowerCase().endsWith(".gltf") ? "gltf" : "glb";
        const urlRes = await fetch("/api/heroes/upload-url", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ext }),
        });
        const urlData = await urlRes.json();
        if (!urlRes.ok || !urlData?.signedUrl || !urlData?.publicUrl) {
          throw new Error(urlData?.error || "Impossible d'obtenir l'URL d'upload");
        }

        setUploadProgress(`Upload en cours (${(glbFile.size / (1024 * 1024)).toFixed(1)} Mo)…`);
        const putRes = await fetch(urlData.signedUrl, {
          method: "PUT",
          headers: { "Content-Type": ext === "gltf" ? "model/gltf+json" : "model/gltf-binary" },
          body: glbFile,
        });
        if (!putRes.ok) {
          const txt = await putRes.text().catch(() => "");
          throw new Error(`Upload Storage échoué (${putRes.status}) ${txt.slice(0, 200)}`);
        }
        publicGlbUrl = urlData.publicUrl;
      }

      // 2. Insert la ligne héros — glbUrl peut être null si le héros est
      //    un héros 2D (l'image thumbnail prend le rôle visuel principal).
      setUploadProgress("Enregistrement…");
      const body: Record<string, unknown> = {
        name: name.trim(),
        race,
        alliance: alliance || null,
        faction: faction || null,
        clan: isClanOfFaction(faction, clan) ? clan : null,
        power_name: powerName || null,
        power_cost: powerCost,
        power_effect: powerEffect,
        power_usage_limit: powerUsageLimit,
        // Envoyé seulement s'il a changé : un héros sans coût s'enregistre
        // sans toucher à la colonne.
        ...(JSON.stringify(coutsPouvoirStockes(extraCosts)) !== coutsCharges ? { power_extra_costs: coutsPouvoirStockes(extraCosts) } : {}),
        starting_hp: startingHp,
        power_description: descriptionGeneree || null,
        glbUrl: publicGlbUrl,
        rarity,
        is_default: rarity === "Commune" ? isDefault : false,
      };
      if (moisEdition) {
        // Héros du mois : le serveur le passe Peu Commun, sans tirage, et le
        // rattache à l'édition.
        body.subscription_month = moisEdition;
      } else {
        if (rarity !== "Commune") body.max_prints = maxPrints ?? DEFAULT_MAX_PRINTS[rarity] ?? null;
        // En édition : un héros qui n'est plus « du mois » quitte son édition.
        if (isEditing && editingHeroId !== null && editionDuHeros(editingHeroId)) body.subscription_month = null;
      }
      // Safety net : every base64 image that ships in this POST body is
      // re-compressed to WebP@768 right before send. Covers the case where
      // images were generated/uploaded before the per-handler compression
      // was in place, and any future code path that forgets to shrink.
      if (thumbnailBase64 && thumbnailMimeType) {
        const t = await compressBase64Image(thumbnailBase64, thumbnailMimeType, 768);
        body.thumbnailBase64 = t.base64;
        body.thumbnailMimeType = t.mime;
      }
      if (powerImageBase64 && powerImageMime) {
        const p = await compressBase64Image(powerImageBase64, powerImageMime, 768);
        body.powerImageBase64 = p.base64;
        body.powerImageMimeType = p.mime;
      }
      // Audio : pas de compression (compressBase64Image ne sait traiter que des
      // images) — le fichier part tel quel.
      if (powerSfxBase64 && powerSfxMime) {
        body.powerSfxBase64 = powerSfxBase64;
        body.powerSfxMimeType = powerSfxMime;
      }

      if (isEditing && editingHeroId !== null) {
        body.id = editingHeroId;
      }
      const res = await fetch("/api/heroes", {
        method: isEditing ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || `Erreur ${res.status}`);
        return;
      }
      setMessage(`Héros "${name.trim()}" ${isEditing ? "modifié" : "créé"}`);
      resetForm();
      await Promise.all([loadHeroes(), loadEditions()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur réseau");
    } finally {
      setSaving(false);
      setUploadProgress(null);
    }
  };

  const handleUpdateField = async (hero: HeroRow, updates: Record<string, unknown>) => {
    try {
      await fetch("/api/heroes", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: hero.id, ...updates }),
      });
      await loadHeroes();
    } catch (err) {
      console.error("Erreur update:", err);
    }
  };

  const handleDelete = async (hero: HeroRow) => {
    if (!confirm(`Supprimer le héros "${hero.name}" ?`)) return;
    try {
      await fetch("/api/heroes", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: hero.id }),
      });
      await loadHeroes();
    } catch (err) {
      console.error("Erreur suppression:", err);
    }
  };

  if (loading) {
    return (
      <div style={{ padding: 40, textAlign: "center", color: "#888", fontFamily: "'Cinzel',serif" }}>
        Chargement...
      </div>
    );
  }

  // Liste filtrée — nom insensible à la casse et aux accents.
  const sansAccent = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const nomCherche = sansAccent(filtreNom.trim());
  const herosFiltres = heroes.filter((h) =>
    (!nomCherche || sansAccent(h.name).includes(nomCherche))
    && (!filtreAlliance || h.alliance === filtreAlliance)
    && (!filtreFaction || h.faction === filtreFaction)
    && (!filtreRace || h.race === filtreRace)
    // Un héros du mois ne répond qu'à « du mois », comme dans son sélecteur.
    && (!filtreRarete || (filtreRarete === DU_MOIS
      ? !!editionDuHeros(h.id)
      : !editionDuHeros(h.id) && (h.rarity ?? "Commune") === filtreRarete)));

  return (
    <div style={{ maxWidth: 1000, margin: "0 auto", padding: "30px 20px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 24 }}>
        <h1 style={{ fontSize: 18, fontFamily: "'Cinzel',serif", fontWeight: 700, color: "#333", letterSpacing: 1, margin: 0 }}>
          Gestion des Héros 3D
        </h1>
      </div>

      {/* Add or edit hero */}
      <div style={STYLE.card}>
        <h2 style={STYLE.title}>
          {isEditing ? `Modifier le héros : ${name || "…"}` : "Ajouter un héros"}
        </h2>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
          {/* LEFT — metadata */}
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div>
              <label style={STYLE.label}>Nom</label>
              <input type="text" value={name} onChange={(e) => setName(e.target.value)}
                placeholder="Ex: Galdor l'Aurélien"
                style={STYLE.input} />
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <div>
                <label style={STYLE.label}>Alliance</label>
                <select value={alliance} onChange={(e) => setAlliance(e.target.value)}
                  style={STYLE.input}>
                  <option value="">— Aucune —</option>
                  {ALLIANCE_IDS.map(f => <option key={f} value={f}>{getAllianceDisplayName(f)}</option>)}
                </select>
              </div>
              <div>
                <label style={STYLE.label}>Rareté</label>
                <select value={moisEdition ? DU_MOIS : rarity} onChange={(e) => {
                  const choix = e.target.value;
                  // « Héros du mois » : Peu Commun d'office, rattaché à une
                  // édition — on propose le premier mois encore libre.
                  const duMois = choix === DU_MOIS;
                  const r = duMois ? "Peu Commune" : choix;
                  setRarity(r);
                  setMoisEdition(duMois ? (moisLibres[0] ?? "") : "");
                  setMaxPrints(duMois || r === "Commune" ? null : (DEFAULT_MAX_PRINTS[r] ?? null));
                  if (r !== "Commune") setIsDefault(false);
                }} style={STYLE.input}>
                  {RARITIES.map(r => <option key={r} value={r}>{getRarityLabel(r)}</option>)}
                  <option value={DU_MOIS}>Héros du mois (abonnement)</option>
                </select>
              </div>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <div>
                <label style={STYLE.label}>Race</label>
                <select value={race} onChange={(e) => setRace(e.target.value)}
                  disabled={isEditing || availableRaces.length === 0}
                  style={{ ...STYLE.input, opacity: (isEditing || availableRaces.length === 0) ? 0.5 : 1 }}>
                  <option value="">{availableRaces.length === 0 ? "(choisis d'abord une alliance)" : "— Aucune —"}</option>
                  {availableRaces.map(r => <option key={r} value={r}>{r}</option>)}
                  {isEditing && race && !availableRaces.includes(race) && (
                    <option value={race}>{race}</option>
                  )}
                </select>
                {isEditing && (
                  <div style={{ fontSize: 9, color: "#999", fontFamily: "'Crimson Text',serif", fontStyle: "italic", marginTop: 2 }}>
                    Race verrouillée — supprimer et recréer pour changer.
                  </div>
                )}
              </div>
              <div>
                <label style={STYLE.label}>Faction</label>
                <select value={faction} onChange={(e) => setFaction(e.target.value)}
                  disabled={availableFactions.length === 0}
                  style={{ ...STYLE.input, opacity: availableFactions.length === 0 ? 0.5 : 1 }}>
                  <option value="">{availableFactions.length === 0 ? "(aucune faction)" : "— Aucune —"}</option>
                  {availableFactions.map(c => <option key={c} value={c}>{c}</option>)}
                  {/* La faction enregistré n'est plus proposé : on le garde tout de
                      même dans la liste, sinon le <select> l'afficherait vide et
                      la première sauvegarde le perdrait. */}
                  {faction && !availableFactions.includes(faction) && (
                    <option value={faction}>{faction} (valeur actuelle)</option>
                  )}
                </select>
                {(allianceInconnue || raceInconnue) && (
                  <div style={{ fontSize: 10, color: "#a05000", marginTop: 4, fontFamily: "'Crimson Text',serif" }}>
                    {allianceInconnue
                      ? `Alliance « ${alliance} » inconnue du moteur — absorbée par la refonte. Aucune faction ne peut être proposée.`
                      : `Race « ${race} » inconnue de ${getAllianceDisplayName(alliance)} — valeur héritée. Aucune faction ne peut être proposée.`}
                  </div>
                )}
              </div>
              {getClansForFaction(faction).length > 0 && (
                <div>
                  <label style={STYLE.label}>Clan</label>
                  <select value={isClanOfFaction(faction, clan) ? clan : ""} onChange={(e) => setClan(e.target.value)} style={STYLE.input}>
                    <option value="">— Aucun —</option>
                    {getClansForFaction(faction).map((c) => <option key={c} value={c} title={getClanPresentation(c)}>{c}</option>)}
                  </select>
                </div>
              )}
            </div>
            {moisEdition ? (
              <div>
                <label style={STYLE.label}>Mois de l&apos;édition</label>
                <select value={moisEdition} onChange={(e) => setMoisEdition(e.target.value)} style={STYLE.input}>
                  <OptionsMois mois={moisLibres} editions={editions} cle="hero_id" idCourant={editingHeroId} moisCourant={moisEdition} />
                </select>
                <div style={{ fontSize: 10, color: "#666", fontFamily: "'Crimson Text',serif", fontStyle: "italic", marginTop: 3 }}>
                  {AIDE_DU_MOIS}
                </div>
              </div>
            ) : rarity !== "Commune" ? (
              <div>
                <label style={STYLE.label}>Exemplaires</label>
                <input type="number" min={1} value={maxPrints ?? ""}
                  onChange={(e) => setMaxPrints(e.target.value ? Number(e.target.value) : null)}
                  style={STYLE.input} />
              </div>
            ) : (
              <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, color: "#333", cursor: "pointer", marginTop: 4 }}>
                <input type="checkbox" checked={isDefault} onChange={(e) => setIsDefault(e.target.checked)} />
                Héros par défaut pour {raceDisplayLabel(race)}
              </label>
            )}

            {/* ─── POUVOIR HÉROÏQUE V2 ─── */}
            {(() => {
              const ability = ABILITIES[powerKeywordId];
              const ww = ability?.spell?.params ?? [];
              // Creature-side scalable keywords (Résistance X, Convocation X,
              // Carnage X, Tactique X, Persécution X, Souffle de feu X…) expose
              // an X parameter through `creature.scalable`. We surface a Quantité
              // input for those too, in addition to spell-side params.
              const isCreatureScalable = !!ability?.creature?.scalable;
              // Un couple de stats a DEUX encodages dans `params` :
              //   * `amount` / `amountY` — lus par le DON et par l'AURA
              //     (applyGrantedKeyword → grantedKeywordX/Y) ;
              //   * `attack` / `health` — lus par le DÉCLENCHEMENT de sort
              //     (l'instance construite par useHeroPower, cf. la branche
              //     fortifier de resolveSpellKeywords).
              //
              // Trois capacités déclarent les DEUX (Renforcement, Affaiblissement,
              // Fortifier) : l'éditeur affichait donc quatre
              // champs pour un seul couple, dont deux que le mode choisi n'allait
              // jamais lire — et l'aperçu se trompait de source, annonçant
              // « Fortifier +0/+0 » pendant que la description disait +1/+1.
              //
              // On ne masque QUE le doublon, et on garde l'encodage réellement lu
              // par le mode sélectionné. Une capacité qui ne déclare qu'un seul
              // encodage garde ses champs, quel que soit le mode.
              const brutAmount = ww.includes("amount") || isCreatureScalable || powerMode === "aura";
              const brutAmountY = XY_ABILITY_IDS.has(powerKeywordId);
              const brutAttack = ww.includes("attack");
              const brutHealth = ww.includes("health");
              const doublonCouple = (brutAmount || brutAmountY) && brutAttack && brutHealth;
              const coupleViaAttackHealth = doublonCouple
                ? powerMode === "spell_trigger"
                : brutAttack && brutHealth;

              const showAmount = brutAmount && !(doublonCouple && coupleViaAttackHealth);
              // Capacité à couple (Gloire +X/+Y) : le X seul ne suffit pas.
              const showAmountY = brutAmountY && !(doublonCouple && coupleViaAttackHealth);
              const showAttack = brutAttack && (!doublonCouple || coupleViaAttackHealth);
              const showHealth = brutHealth && (!doublonCouple || coupleViaAttackHealth);
              const isConvocation = powerKeywordId === "convocation" || powerKeywordId === "convocation_simple";
              // Sorted ABILITIES list, label-first, for the picker
              const abilityEntries = Object.values(ABILITIES)
                .map(a => ({ id: a.id, label: a.label, desc: a.desc }))
                .sort((a, b) => a.label.localeCompare(b.label, "fr"));
              // Valeurs injectées dans le libellé : l'aperçu (et le bouton
              // « Remplir depuis l'aperçu ») doit lire « Gloire +3/+2 », pas le
              // gabarit « Gloire +X/+Y » du registre.
              // L'aperçu lit le couple RÉELLEMENT utilisé par le mode, et non
              // toujours amount/amountY : c'est ce décalage qui lui faisait
              // annoncer « +0/+0 » sur un pouvoir réglé à +1/+1.
              const xApercu = coupleViaAttackHealth ? powerParamAttack : powerParamAmount;
              const yApercu = coupleViaAttackHealth ? powerParamHealth : powerParamAmountY;
              const previewLabel = applyKeywordValueToLabel(
                powerKeywordId as Parameters<typeof applyKeywordValueToLabel>[0],
                ability?.label ?? powerKeywordId,
                (showAmount || showAttack) ? xApercu : undefined,
                (showAmountY || showHealth) ? { id: powerKeywordId as Parameters<typeof applyKeywordValueToLabel>[0], y: yApercu } : undefined,
              );
              const previewDesc = ability?.desc ?? "—";
              const composedSummary = (() => {
                const eff = powerComposed[0]?.composed;
                if (!eff) return "effet composé";
                const x = eff.magnitude?.x ?? 0;
                const tgt = eff.target ? `${eff.target.count} ${eff.target.side} ${eff.target.entity}` : "contrôleur";
                return `${eff.content} (x${x}) → ${tgt}`;
              })();
              const modeText =
                powerMode === "grant_keyword" ? `Donne « ${previewLabel} » à une créature ciblée` :
                powerMode === "spell_trigger" ? `Déclenche l'effet « ${previewLabel} » une fois` :
                powerMode === "composed" ? `Effet composé : ${composedSummary}` :
                /* aura */                       `Active l'aura « ${previewLabel} » (cumulable)`;
              const limitText = powerUsageLimit == null ? "illimité" : `${powerUsageLimit}× max par partie`;
              return (
                <div style={{ borderTop: "1px dashed #eee", paddingTop: 10, marginTop: 4 }}>
                  <div style={{ fontSize: 10, color: "#888", fontFamily: "'Cinzel',serif", letterSpacing: 1, marginBottom: 6, fontWeight: 700 }}>
                    POUVOIR HÉROÏQUE
                  </div>
                  {powerMode === "spell_trigger" && powerKeywordId && !pouvoirDeclenchable(powerKeywordId) && (
                    <div role="alert" style={{ fontSize: 11, color: "#8a5a00", background: "#fff6e0", border: "1px solid #f0d58a", borderRadius: 6, padding: "6px 8px", marginBottom: 8 }}>
                      « {previewLabel} » ne peut pas être déclenchée une fois par un héros : en partie, ce pouvoir serait payé sans rien faire. Choisis une autre capacité, ou le mode « effet composé ».
                    </div>
                  )}

                  <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr 1fr 1fr", gap: 8 }}>
                    <div>
                      <label style={STYLE.label}>Nom</label>
                      <input type="text" value={powerName} onChange={(e) => setPowerName(e.target.value)}
                        placeholder="Ex: Flamboiement" style={STYLE.input} />
                    </div>
                    <div>
                      <label style={STYLE.label}>Coût mana</label>
                      <input type="number" min={0} max={10} value={powerCost}
                        onChange={(e) => setPowerCost(Number(e.target.value))}
                        style={STYLE.input} />
                    </div>
                    <div>
                      <label style={STYLE.label}>Limite par partie</label>
                      <select
                        value={powerUsageLimit == null ? "" : String(powerUsageLimit)}
                        onChange={(e) => setPowerUsageLimit(e.target.value === "" ? null : Number(e.target.value))}
                        style={STYLE.input}>
                        <option value="">Illimité</option>
                        {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => (
                          <option key={n} value={n}>{n}× max</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label style={STYLE.label}>PV de départ</label>
                      <select
                        value={startingHp}
                        onChange={(e) => setStartingHp(Number(e.target.value))}
                        title="Pouvoir plus fort ⇒ moins de PV ; plus faible ⇒ plus de PV. Aussi le maximum des soins du héros."
                        style={STYLE.input}>
                        {Array.from({ length: HERO_HP_MAX - HERO_HP_MIN + 1 }, (_, i) => HERO_HP_MIN + i).map(n => (
                          <option key={n} value={n}>{n}{n === HERO_MAX_HP ? " (standard)" : ""}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* COÛTS ADDITIONNELS : payés en plus du mana à chaque activation. */}
                  <div style={{ marginTop: 8 }}>
                    <label style={STYLE.label} title="Payés EN PLUS du mana à chaque activation. Le joueur désigne les cartes et unités ; PV et exil se paient d'office.">
                      Coûts additionnels du pouvoir
                    </label>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(6, 1fr)", gap: 8 }}>
                      {CLES_COUTS_POUVOIR.map((cle) => (
                        <div key={cle}>
                          <label style={{ ...STYLE.label, fontWeight: 400 }} title={LIBELLES_COUTS_POUVOIR[cle].aide}>{LIBELLES_COUTS_POUVOIR[cle].nom}</label>
                          <input type="number" min={0} max={MAX_COUT_POUVOIR} value={extraCosts[cle]}
                            aria-label={`Coût additionnel : ${LIBELLES_COUTS_POUVOIR[cle].nom}`}
                            onChange={(e) => setExtraCosts(prev => ({ ...prev, [cle]: Math.max(0, Math.min(MAX_COUT_POUVOIR, Math.floor(Number(e.target.value)) || 0)) }))}
                            style={STYLE.input} />
                        </div>
                      ))}
                    </div>
                    {decrireCoutsPouvoir(extraCosts) && (
                      <div style={{ fontSize: 11, color: "#666", marginTop: 4, fontStyle: "italic" }}>{decrireCoutsPouvoir(extraCosts)}</div>
                    )}
                  </div>

                  {/* EFFETS du pouvoir : jusqu'à 3, résolus dans l'ordre des onglets. */}
                  {(() => {
                    const n = Math.max(1, effets.length);
                    const onglet = (actif: boolean): React.CSSProperties => ({
                      padding: "4px 12px", borderRadius: 5, fontSize: 10, fontFamily: "'Cinzel',serif", fontWeight: 700,
                      cursor: "pointer", border: actif ? "1px solid #333" : "1px solid #d0d0d0",
                      background: actif ? "#333" : "#fff", color: actif ? "#fff" : "#555",
                    });
                    const petit: React.CSSProperties = { ...onglet(false), padding: "4px 8px" };
                    return (
                      <div style={{ marginTop: 12, display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                        <span style={STYLE.label}>Effets (résolus dans l&apos;ordre) :</span>
                        {Array.from({ length: n }, (_, k) => (
                          <button key={k} type="button" style={onglet(k === effetActif)}
                            onClick={() => k !== effetActif && allerAEffet(k)}>
                            Effet {k + 1}
                          </button>
                        ))}
                        {n < MAX_EFFETS_POUVOIR && (
                          <button type="button" style={petit} onClick={ajouterEffet}>+ Ajouter un effet</button>
                        )}
                        {n > 1 && (
                          <>
                            <button type="button" style={petit} disabled={effetActif === 0} onClick={() => deplacerEffet(-1)} title="Résoudre plus tôt">◀</button>
                            <button type="button" style={petit} disabled={effetActif === n - 1} onClick={() => deplacerEffet(1)} title="Résoudre plus tard">▶</button>
                            <button type="button" style={{ ...petit, color: "#c0392b" }} onClick={supprimerEffet}>Supprimer cet effet</button>
                          </>
                        )}
                      </div>
                    );
                  })()}

                  <div style={{ marginTop: 10 }}>
                    <label style={STYLE.label}>Mode d&apos;activation{effets.length > 1 ? ` — effet ${effetActif + 1}` : ""}</label>
                    <div style={{ display: "flex", flexDirection: "column", gap: 4, marginTop: 4 }}>
                      {(Object.keys(POWER_MODE_LABELS) as Array<keyof typeof POWER_MODE_LABELS>).map((m) => (
                        <label key={m} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, color: "#333", cursor: "pointer" }}>
                          <input
                            type="radio"
                            name="powerMode"
                            value={m}
                            checked={powerMode === m}
                            onChange={() => setPowerMode(m)}
                          />
                          {POWER_MODE_LABELS[m]}
                        </label>
                      ))}
                    </div>
                  </div>

                  {powerMode === "composed" && (
                    <div style={{ marginTop: 10 }}>
                      <ComposedEffectsEditor
                        value={powerComposed}
                        onChange={setPowerComposed}
                        isUnit={false}
                        tokenTemplates={tokenTemplates}
                        singleEffect
                      />
                    </div>
                  )}

                  {powerMode !== "composed" && (<>
                  <div style={{ marginTop: 10 }}>
                    <label style={STYLE.label}>
                      Mot-clé{" "}
                      <span style={{ fontStyle: "italic", color: "#aaa", textTransform: "none", letterSpacing: 0 }}>
                        — {previewDesc}
                      </span>
                    </label>
                    <select
                      value={powerKeywordId}
                      onChange={(e) => setPowerKeywordId(e.target.value)}
                      style={STYLE.input}
                    >
                      {abilityEntries.map(a => (
                        <option key={a.id} value={a.id}>{a.label} ({a.id})</option>
                      ))}
                    </select>
                  </div>

                  {(showAmount || showAmountY || showAttack || showHealth) && (
                    <div style={{ display: "grid", gridTemplateColumns: showAttack && showHealth ? "1fr 1fr 1fr" : "1fr 1fr", gap: 8, marginTop: 10 }}>
                      {showAmount && (
                        <div>
                          <label style={STYLE.label}>{showAmountY ? "+ATK (X)" : "Quantité (X)"}</label>
                          <input type="number" min={0} max={20}
                            value={powerParamAmount}
                            onChange={(e) => setPowerParamAmount(Number(e.target.value))}
                            style={STYLE.input} />
                        </div>
                      )}
                      {showAmountY && (
                        <div>
                          <label style={STYLE.label}>+PV (Y)</label>
                          <input type="number" min={0} max={20}
                            value={powerParamAmountY}
                            onChange={(e) => setPowerParamAmountY(Number(e.target.value))}
                            style={STYLE.input} />
                        </div>
                      )}
                      {showAttack && (
                        <div>
                          <label style={STYLE.label}>Attaque (+X)</label>
                          <input type="number" min={0} max={20}
                            value={powerParamAttack}
                            onChange={(e) => setPowerParamAttack(Number(e.target.value))}
                            style={STYLE.input} />
                        </div>
                      )}
                      {showHealth && (
                        <div>
                          <label style={STYLE.label}>PV (+Y)</label>
                          <input type="number" min={0} max={20}
                            value={powerParamHealth}
                            onChange={(e) => setPowerParamHealth(Number(e.target.value))}
                            style={STYLE.input} />
                        </div>
                      )}
                    </div>
                  )}

                  {isConvocation && (
                    <div style={{ marginTop: 10, padding: 8, borderRadius: 6, background: "#fdf6ff", border: `1px solid ${powerTokenId ? "#9b59b633" : "#e74c3c"}` }}>
                      <label style={STYLE.label}>
                        TOKEN À INVOQUER
                        {!powerTokenId && <span style={{ color: "#e74c3c", marginLeft: 6 }}>· Requis</span>}
                      </label>
                      <div style={{ marginTop: 4 }}>
                        <TokenCascadePicker
                          value={powerTokenId}
                          onChange={setPowerTokenId}
                          tokens={tokenTemplates}
                        />
                      </div>
                    </div>
                  )}
                  </>)}

                  <div style={{
                    marginTop: 10, padding: "8px 10px", borderRadius: 6,
                    background: "#f4f7ff", border: "1px solid #c7dbff",
                    fontSize: 11, color: "#1e5581", fontFamily: "'Crimson Text',serif",
                    fontStyle: "italic",
                  }}>
                    Aperçu : {modeText}. ({powerCost} mana, {limitText})
                  </div>

                  <div style={{ marginTop: 8 }}>
                    <label style={STYLE.label}>Texte du pouvoir (généré depuis les effets, affiché en jeu)</label>
                    <div style={{ ...STYLE.input, background: "#fafafa", color: "#333", minHeight: 38 }}>
                      {decrirePouvoir(listeEffetsCourante() as unknown as HeroPowerEffect[], tokenTemplates) ?? "—"}
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>

          {/* RIGHT — GLB + thumbnail + preview.
              Either the GLB OR the 2D image is required (not both). When
              only the 2D image is provided the in-game viewer falls back
              to the legacy HeroPortrait component, which now reads the
              uploaded thumbnail directly. */}
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div>
              <label style={STYLE.label}>
                Modèle 3D — optionnel (.glb / .gltf, max 100 Mo)
              </label>
              {isEditing && !glbFile && editingHero?.glb_url && (
                <div style={{ marginTop: 4, padding: "6px 8px", borderRadius: 4, background: "#f4f7ff", border: "1px solid #c7dbff", fontSize: 10, color: "#1e5581", fontFamily: "'Crimson Text',serif" }}>
                  Modèle actuel conservé.{" "}
                  <a href={editingHero.glb_url} target="_blank" rel="noreferrer" style={{ color: "#1e5581", textDecoration: "underline" }}>
                    Voir le GLB
                  </a>
                  . Sélectionne un fichier ci-dessous pour le remplacer.
                </div>
              )}
              <input type="file" accept=".glb,.gltf,model/gltf-binary,model/gltf+json"
                onChange={handleGlbChange}
                style={{ width: "100%", fontSize: 10, marginTop: 4 }} />
            </div>
            <div>
              <label style={STYLE.label}>
                Image 2D — optionnel (miniature deck builder + portrait en jeu si pas de 3D)
              </label>
              <input type="file" accept="image/*"
                onChange={handleThumbnailChange}
                style={{ width: "100%", fontSize: 10, marginTop: 4 }} />
              {thumbnailPreview && (
                <>
                  <img src={thumbnailPreview} alt="thumbnail"
                    style={{ width: 80, height: 80, objectFit: "cover", borderRadius: 6, border: "1px solid #27ae60", marginTop: 6 }} />
                  {isEditing && !thumbnailBase64 && (
                    <div style={{ fontSize: 9, color: "#999", fontFamily: "'Crimson Text',serif", fontStyle: "italic", marginTop: 2 }}>
                      Image actuelle — uploader ou régénérer pour remplacer.
                    </div>
                  )}
                </>
              )}
            </div>
            <div style={{
              borderTop: "1px dashed #eee", paddingTop: 10, marginTop: 4,
            }}>
              <div style={{ fontSize: 10, color: "#888", fontFamily: "'Cinzel',serif", letterSpacing: 1, marginBottom: 6, fontWeight: 700 }}>
                PORTRAIT IA
              </div>
              <div style={{ fontSize: 10, color: "#777", fontFamily: "'Crimson Text',serif", marginBottom: 8, fontStyle: "italic" }}>
                Compose un prompt à partir de la race + alliance + faction + ton contexte, puis génère l&apos;image (cadre rond, emblème, fond transparent).
              </div>

              {/* Extra context */}
              <div style={{ marginBottom: 8 }}>
                <label style={STYLE.label}>Contexte supplémentaire (optionnel)</label>
                <textarea
                  value={extraContext}
                  onChange={(e) => setExtraContext(e.target.value)}
                  rows={3}
                  placeholder="Ex : cicatrice sur l'œil gauche, regard mauvais, mèche grise, tient une lance brisée…"
                  style={{ ...STYLE.input, resize: "vertical" }}
                />
              </div>

              {/* Reference image */}
              <div style={{ marginBottom: 8 }}>
                <label style={STYLE.label}>Image de référence (optionnel)</label>
                <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 4 }}>
                  {refImagePreview ? (
                    <img src={refImagePreview} alt="référence"
                      style={{ width: 54, height: 54, objectFit: "cover", borderRadius: 4, border: "1px solid #27ae60" }} />
                  ) : (
                    <div style={{ width: 54, height: 54, borderRadius: 4, border: "1px dashed #ccc", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 9, color: "#aaa" }}>
                      vide
                    </div>
                  )}
                  <label style={{
                    ...STYLE.button, background: "#eee", color: "#333", cursor: "pointer",
                    display: "inline-flex", alignItems: "center",
                  }}>
                    {refImagePreview ? "Remplacer" : "Choisir"}
                    <input type="file" accept="image/*"
                      onChange={handleRefImageChange}
                      style={{ display: "none" }} />
                  </label>
                  {refImagePreview && (
                    <button type="button" onClick={handleRemoveRefImage}
                      style={{ ...STYLE.button, background: "#e74c3c" }}>
                      Retirer
                    </button>
                  )}
                </div>
                <label style={{
                  display: "flex", alignItems: "center", gap: 6,
                  fontSize: 10, color: refImageBase64 ? "#333" : "#aaa",
                  marginTop: 6, cursor: refImageBase64 ? "pointer" : "not-allowed",
                }}>
                  <input type="checkbox"
                    checked={useReference}
                    disabled={!refImageBase64}
                    onChange={(e) => setUseReference(e.target.checked)} />
                  Utiliser comme référence visuelle (Gemini ~1024 px) — sinon Imagen 2K, image ignorée
                </label>
              </div>

              {/* Step 1: compose prompt */}
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 8 }}>
                <button
                  type="button"
                  onClick={handleComposePrompt}
                  disabled={composingPrompt}
                  style={{
                    ...STYLE.button,
                    background: "#8e44ad",
                    opacity: composingPrompt ? 0.5 : 1,
                  }}
                >
                  {composingPrompt
                    ? "Composition…"
                    : composedPrompt
                      ? "1. Recomposer le prompt"
                      : "1. Composer le prompt"}
                </button>
              </div>

              {composedPrompt && (
                <div style={{ marginTop: 8 }}>
                  <label style={STYLE.label}>Prompt (éditable)</label>
                  <textarea
                    value={composedPrompt}
                    onChange={(e) => setComposedPrompt(e.target.value)}
                    rows={6}
                    style={{ ...STYLE.input, fontFamily: "'Crimson Text',serif", resize: "vertical" }}
                  />
                  <button type="button"
                    onClick={() => navigator.clipboard.writeText(composedPrompt).catch(() => null)}
                    style={{
                      marginTop: 4, padding: "3px 10px", borderRadius: 4,
                      background: "transparent", border: "1px dashed #c0c0c0", color: "#666",
                      fontSize: 9, fontFamily: "'Cinzel',serif", cursor: "pointer",
                    }}>
                    copier
                  </button>
                </div>
              )}

              {/* Step 2: generate image */}
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 10 }}>
                <button
                  type="button"
                  onClick={handleGeneratePortrait}
                  disabled={generatingPortrait || !composedPrompt.trim()}
                  style={{
                    ...STYLE.button,
                    background: thumbnailBase64 ? "#1e5581" : "#27ae60",
                    opacity: (generatingPortrait || !composedPrompt.trim()) ? 0.5 : 1,
                  }}
                >
                  {generatingPortrait
                    ? "Génération… (~10-20s)"
                    : thumbnailBase64
                      ? "2. Régénérer l'image"
                      : "2. Générer l'image"}
                </button>
                {thumbnailBase64 && (
                  <span style={{ fontSize: 10, color: "#27ae60", fontFamily: "'Cinzel',serif" }}>
                    ✓ Portrait prêt
                  </span>
                )}
              </div>

              {portraitError && (
                <div style={{ marginTop: 8, padding: "6px 10px", borderRadius: 4, background: "#fde8e8", border: "1px solid #f5a3a3", color: "#e74c3c", fontSize: 10 }}>
                  {portraitError}
                </div>
              )}
            </div>

            {/* ─── VISUEL DU POUVOIR ─── */}
            {true && (
              <div style={{
                borderTop: "1px dashed #eee", paddingTop: 10, marginTop: 4,
              }}>
                <div style={{ fontSize: 10, color: "#888", fontFamily: "'Cinzel',serif", letterSpacing: 1, marginBottom: 6, fontWeight: 700 }}>
                  VISUEL DU POUVOIR
                </div>
                <div style={{ fontSize: 10, color: "#777", fontFamily: "'Crimson Text',serif", marginBottom: 8, fontStyle: "italic" }}>
                  Illustration affichée à l&apos;activation du pouvoir en jeu (animation de cast). Génération IA basée sur le portrait du héros + une description d&apos;action — ou upload direct.
                </div>

                {/* Action context */}
                <div style={{ marginBottom: 8 }}>
                  <label style={STYLE.label}>Action à illustrer</label>
                  <textarea
                    value={actionContext}
                    onChange={(e) => setActionContext(e.target.value)}
                    rows={3}
                    placeholder="Ex : frappe avec son épée flamboyante, charge le bouclier en avant…"
                    style={{ ...STYLE.input, resize: "vertical" }}
                  />
                </div>

                {/* Direct upload alternative */}
                <div style={{ marginBottom: 8 }}>
                  <label style={STYLE.label}>Import direct (alternative à l&apos;IA)</label>
                  <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 4 }}>
                    {powerImagePreview ? (
                      <img src={powerImagePreview} alt="aperçu pouvoir"
                        style={{ width: 54, height: 76, objectFit: "cover", borderRadius: 4, border: "1px solid #27ae60" }} />
                    ) : (
                      <div style={{ width: 54, height: 76, borderRadius: 4, border: "1px dashed #ccc", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 9, color: "#aaa" }}>
                        vide
                      </div>
                    )}
                    <label style={{
                      ...STYLE.button, background: "#eee", color: "#333", cursor: "pointer",
                      display: "inline-flex", alignItems: "center",
                    }}>
                      {powerImagePreview ? "Remplacer" : "Choisir"}
                      <input type="file" accept="image/*"
                        onChange={handlePowerImageUpload}
                        style={{ display: "none" }} />
                    </label>
                    {powerImagePreview && (
                      <button type="button" onClick={handleRemovePowerImage}
                        style={{ ...STYLE.button, background: "#e74c3c" }}>
                        Retirer
                      </button>
                    )}
                  </div>
                  {isEditing && powerImagePreview && !powerImageBase64 && (
                    <div style={{ fontSize: 9, color: "#999", fontFamily: "'Crimson Text',serif", fontStyle: "italic", marginTop: 4 }}>
                      Visuel actuel — uploader ou régénérer pour remplacer.
                    </div>
                  )}

                  {/* Bruitage du pouvoir. Sans fichier, le héros garde le son
                      global `hero_power`, identique pour tous. */}
                  <div style={{ borderTop: "1px dashed #eee", paddingTop: 8, marginTop: 8 }}>
                    <div style={{ fontSize: 9, color: "#999", fontFamily: "'Cinzel',serif", letterSpacing: 1, marginBottom: 4, fontWeight: 700 }}>
                      BRUITAGE DU POUVOIR
                    </div>
                    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                      <label style={{ ...STYLE.button, cursor: "pointer" }}>
                        {powerSfxName ? "Remplacer" : "Choisir un son"}
                        <input type="file" accept="audio/*" style={{ display: "none" }}
                          onChange={e => {
                            // `currentTarget` est nul après le premier await :
                            // on capture l'input avant toute lecture asynchrone.
                            const input = e.currentTarget;
                            const f = input.files?.[0];
                            input.value = "";
                            if (!f) return;
                            if (f.size > 5 * 1024 * 1024) { alert("Fichier trop volumineux (max 5 Mo)"); return; }
                            const reader = new FileReader();
                            reader.onload = () => {
                              setPowerSfxBase64(String(reader.result).split(",")[1] ?? "");
                              setPowerSfxMime(f.type || "audio/mpeg");
                              setPowerSfxName(f.name);
                            };
                            reader.readAsDataURL(f);
                          }} />
                      </label>
                      {powerSfxName && (
                        <>
                          <span style={{ fontSize: 10, color: "#666", fontFamily: "'Crimson Text',serif" }}>{powerSfxName}</span>
                          <button type="button"
                            onClick={() => { setPowerSfxBase64(null); setPowerSfxMime(null); setPowerSfxName(null); }}
                            style={{ ...STYLE.button, background: "#e74c3c" }}>
                            Annuler
                          </button>
                        </>
                      )}
                      {!powerSfxName && (
                        <span style={{ fontSize: 9, color: "#999", fontStyle: "italic", fontFamily: "'Crimson Text',serif" }}>
                          Sans son propre, le pouvoir joue le bruitage générique.
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div style={{ borderTop: "1px dashed #eee", paddingTop: 8, marginTop: 6 }}>
                  <div style={{ fontSize: 9, color: "#999", fontFamily: "'Cinzel',serif", letterSpacing: 1, marginBottom: 4, fontWeight: 700 }}>
                    GÉNÉRATION IA
                  </div>
                  <div style={{ fontSize: 10, color: (thumbnailBase64 || thumbnailPreview) ? "#27ae60" : "#e67e22", fontFamily: "'Crimson Text',serif", marginBottom: 6, fontStyle: "italic" }}>
                    {thumbnailBase64
                      ? "✓ Le portrait du héros sera utilisé comme référence visuelle (Gemini)"
                      : thumbnailPreview
                        ? "✓ Le portrait existant sera téléchargé et utilisé comme référence visuelle (Gemini)"
                        : "⚠ Génère ou upload d'abord le portrait du héros — il est requis comme référence pour garder la même identité"}
                  </div>

                  <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <button
                      type="button"
                      onClick={handleComposePowerPrompt}
                      disabled={composingPowerPrompt}
                      style={{
                        ...STYLE.button,
                        background: "#8e44ad",
                        opacity: composingPowerPrompt ? 0.5 : 1,
                      }}
                    >
                      {composingPowerPrompt
                        ? "Composition…"
                        : composedPowerPrompt
                          ? "1. Recomposer le prompt"
                          : "1. Composer le prompt"}
                    </button>
                  </div>

                  {composedPowerPrompt && (
                    <div style={{ marginTop: 8 }}>
                      <label style={STYLE.label}>Prompt (éditable)</label>
                      <textarea
                        value={composedPowerPrompt}
                        onChange={(e) => setComposedPowerPrompt(e.target.value)}
                        rows={6}
                        style={{ ...STYLE.input, fontFamily: "'Crimson Text',serif", resize: "vertical" }}
                      />
                      <button type="button"
                        onClick={() => navigator.clipboard.writeText(composedPowerPrompt).catch(() => null)}
                        style={{
                          marginTop: 4, padding: "3px 10px", borderRadius: 4,
                          background: "transparent", border: "1px dashed #c0c0c0", color: "#666",
                          fontSize: 9, fontFamily: "'Cinzel',serif", cursor: "pointer",
                        }}>
                        copier
                      </button>
                    </div>
                  )}

                  <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 10 }}>
                    <button
                      type="button"
                      onClick={handleGeneratePowerImage}
                      disabled={generatingPowerImage || !composedPowerPrompt.trim() || (!thumbnailBase64 && !thumbnailPreview)}
                      style={{
                        ...STYLE.button,
                        background: powerImageBase64 ? "#1e5581" : "#27ae60",
                        opacity: (generatingPowerImage || !composedPowerPrompt.trim() || (!thumbnailBase64 && !thumbnailPreview)) ? 0.5 : 1,
                      }}
                    >
                      {generatingPowerImage
                        ? "Génération… (~10-20s)"
                        : powerImageBase64
                          ? "2. Régénérer le visuel"
                          : "2. Générer le visuel"}
                    </button>
                    {powerImageBase64 && (
                      <span style={{ fontSize: 10, color: "#27ae60", fontFamily: "'Cinzel',serif" }}>
                        ✓ Visuel prêt
                      </span>
                    )}
                  </div>
                </div>

                {powerImageError && (
                  <div style={{ marginTop: 8, padding: "6px 10px", borderRadius: 4, background: "#fde8e8", border: "1px solid #f5a3a3", color: "#e74c3c", fontSize: 10 }}>
                    {powerImageError}
                  </div>
                )}
              </div>
            )}

            <div style={{
              fontSize: 9, color: "#888", fontFamily: "'Crimson Text',serif",
              fontStyle: "italic", padding: "4px 8px",
              background: "#fffbe6", borderRadius: 4, border: "1px solid #f0e0a0",
            }}>
              💡 L&apos;un des deux suffit : un héros 2D peut être créé avec juste une image, un héros 3D peut être créé avec juste un GLB. Les deux ensemble = miniature 2D dans le deck builder + figurine 3D en jeu.
            </div>
            <div style={{ flex: 1, minHeight: 260, border: "1px solid #e0e0e0", borderRadius: 6, background: "#101018", overflow: "hidden" }}>
              {glbPreviewUrl ? (
                <Canvas key={glbPreviewUrl} camera={{ position: [0, 0, 4], fov: 40 }}>
                  <Suspense fallback={null}>
                    <Stage environment="studio" intensity={0.6} shadows="contact">
                      <GlbPreview url={glbPreviewUrl} />
                    </Stage>
                    <OrbitControls makeDefault enablePan={false} autoRotate autoRotateSpeed={0.6} />
                  </Suspense>
                </Canvas>
              ) : (
                <div style={{ height: "100%", display: "flex", alignItems: "center", justifyContent: "center", color: "#666", fontSize: 11, padding: 16, textAlign: "center", fontFamily: "'Crimson Text',serif" }}>
                  Charge un GLB pour prévisualiser
                </div>
              )}
            </div>
          </div>
        </div>

        <div style={{ display: "flex", gap: 10, marginTop: 16, alignItems: "center" }}>
          <button onClick={handleSave}
            disabled={saving || !name.trim() || (!isEditing && !glbFile && !thumbnailBase64)}
            style={{ ...STYLE.button, opacity: saving || !name.trim() || (!isEditing && !glbFile && !thumbnailBase64) ? 0.5 : 1 }}>
            {saving
              ? (uploadProgress ?? "Envoi...")
              : isEditing
                ? "Enregistrer les modifications"
                : "Ajouter le héros"}
          </button>
          <button onClick={resetForm}
            style={{ ...STYLE.button, background: "transparent", color: "#888", border: "1px solid #ddd" }}>
            {isEditing ? "Annuler l'édition" : "Réinitialiser"}
          </button>
        </div>

        {uploadProgress && saving && (
          <div style={{ marginTop: 12, padding: "8px 12px", borderRadius: 6, background: "#fff7e0", border: "1px solid #e8d094", color: "#a07000", fontSize: 11, fontFamily: "'Crimson Text',serif" }}>
            ⏳ {uploadProgress}
          </div>
        )}
        {error && (
          <div style={{ marginTop: 12, padding: "8px 12px", borderRadius: 6, background: "#fde8e8", border: "1px solid #f5a3a3", color: "#e74c3c", fontSize: 11 }}>
            {error}
          </div>
        )}
        {message && (
          <div style={{ marginTop: 12, padding: "8px 12px", borderRadius: 6, background: "#e8f4fd", border: "1px solid #b6daf5", color: "#1e5581", fontSize: 11 }}>
            {message}
          </div>
        )}
      </div>

      {/* Filtres de la liste */}
      {heroes.length > 0 && (() => {
        // Options tirées des héros EXISTANTS : on ne propose que ce qui filtre
        // quelque chose. Les factions se restreignent à l'alliance choisie.
        const uniques = (vals: (string | null | undefined)[]) =>
          [...new Set(vals.filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b, "fr"));
        const alliances = uniques(heroes.map((h) => h.alliance));
        const factions = uniques(heroes.filter((h) => !filtreAlliance || h.alliance === filtreAlliance).map((h) => h.faction));
        const races = uniques(heroes.map((h) => h.race));
        const raretes = RARITIES.filter((r) => heroes.some((h) => !editionDuHeros(h.id) && (h.rarity ?? "Commune") === r));
        const optionsRarete = [
          ...raretes.map((r) => ({ v: r, l: getRarityLabel(r) })),
          ...(heroes.some((h) => editionDuHeros(h.id)) ? [{ v: DU_MOIS, l: "Héros du mois (abonnement)" }] : []),
        ];
        const actif = filtreNom || filtreAlliance || filtreFaction || filtreRace || filtreRarete;
        const champ = (label: string, valeur: string, set: (v: string) => void, options: { v: string; l: string }[]) => (
          <div style={{ flex: "1 1 150px", minWidth: 0 }}>
            <label style={STYLE.label}>{label}</label>
            <select style={STYLE.input} value={valeur} onChange={(e) => set(e.target.value)}>
              <option value="">Toutes</option>
              {options.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
            </select>
          </div>
        );
        return (
          <div style={{ ...STYLE.card, position: "sticky", top: 0, zIndex: 5 }}>
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}>
              <div style={{ flex: "2 1 220px", minWidth: 0 }}>
                <label style={STYLE.label}>Nom</label>
                <input style={STYLE.input} type="search" placeholder="Rechercher un héros…" value={filtreNom}
                  onChange={(e) => setFiltreNom(e.target.value)} />
              </div>
              {champ("Alliance", filtreAlliance, (v) => { setFiltreAlliance(v); setFiltreFaction(""); },
                alliances.map((f) => ({ v: f, l: getAllianceDisplayName(f) })))}
              {champ("Faction", filtreFaction, setFiltreFaction, factions.map((c) => ({ v: c, l: c })))}
              {champ("Race", filtreRace, setFiltreRace, races.map((r) => ({ v: r, l: r })))}
              {champ("Rareté", filtreRarete, setFiltreRarete, optionsRarete)}
              <div style={{ display: "flex", alignItems: "center", gap: 10, paddingBottom: 6 }}>
                <span style={{ fontSize: 11, color: "#777", whiteSpace: "nowrap" }}>{herosFiltres.length} / {heroes.length}</span>
                {actif && (
                  <button type="button" style={{ ...STYLE.button, background: "#eee", color: "#333" }}
                    onClick={() => { setFiltreNom(""); setFiltreAlliance(""); setFiltreFaction(""); setFiltreRace(""); setFiltreRarete(""); }}>
                    Effacer
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Hero list */}
      {herosFiltres.map((hero) => (
        <div key={hero.id} style={{
          ...STYLE.card,
          ...(hero.id === editingHeroId
            ? { border: "2px solid #1e5581", boxShadow: "0 0 0 2px #c7dbff" }
            : {}),
        }}>
          <div style={{ display: "flex", gap: 14, alignItems: "flex-start" }}>
            {hero.thumbnail_url ? (
              <img src={hero.thumbnail_url} alt={hero.name}
                style={{ width: 80, height: 80, objectFit: "cover", borderRadius: 6, border: "1px solid #e0e0e0", flexShrink: 0 }} />
            ) : (
              <div style={{ width: 80, height: 80, background: "#2a2a45", borderRadius: 6, display: "flex", alignItems: "center", justifyContent: "center", color: "#c8a84e", fontSize: 10, fontFamily: "'Cinzel',serif", flexShrink: 0 }}>
                {raceDisplayLabel(hero.race)}
              </div>
            )}
            <div style={{ flex: 1 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6 }}>
                <h3 style={{ ...STYLE.title, margin: 0 }}>{hero.name}</h3>
                <span style={{
                  ...STYLE.badge,
                  background: hero.is_active ? "#e8f5e9" : "#fde8e8",
                  color: hero.is_active ? "#2e7d32" : "#e74c3c",
                  border: `1px solid ${hero.is_active ? "#a5d6a7" : "#f5a3a3"}`,
                }}>
                  {hero.is_active ? "Actif" : "Inactif"}
                </span>
                <span style={{ ...STYLE.badge, background: "#eef4ff", color: "#1e5581", border: "1px solid #c7dbff" }}>
                  {raceDisplayLabel(hero.race)}
                </span>
                {hero.is_default && (
                  <span style={{ ...STYLE.badge, background: "#fff5e0", color: "#a07000", border: "1px solid #e8d094" }}>
                    Défaut race
                  </span>
                )}
                {hero.is_default_faction && (
                  <span style={{ ...STYLE.badge, background: "#eaf6ec", color: "#2b6b39", border: "1px solid #b6ddc0" }}>
                    Défaut faction
                  </span>
                )}
                {hero.is_default_alliance && (
                  <span style={{ ...STYLE.badge, background: "#f2ecfa", color: "#5b3a8e", border: "1px solid #cfbde8" }}>
                    Défaut alliance
                  </span>
                )}
              </div>

              <div style={{ fontSize: 10, color: "#777", marginBottom: 6, fontFamily: "'Crimson Text',serif" }}>
                {hero.power_name ? (
                  <>⚡ <strong>{hero.power_name}</strong> ({hero.power_cost ?? 0} mana) — {hero.power_description ?? "pas de description"} · ❤ {pvDeDepart({ startingHp: hero.starting_hp })} PV</>
                ) : (
                  <em>Aucun pouvoir configuré</em>
                )}
              </div>

              <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", fontSize: 11, color: "#555", marginBottom: 10, paddingBottom: 10, borderBottom: "1px solid #eee" }}>
                {editionDuHeros(hero.id) && (
                  <div style={{ fontWeight: 700, color: "#6b3fa0" }}>
                    Héros du mois — {nomDuMois(editionDuHeros(hero.id)!.month)}
                    {editionDuHeros(hero.id)!.published_at ? " (édition publiée)" : " (édition à publier)"}
                  </div>
                )}
                {!editionDuHeros(hero.id) && (
                <div>
                  <span style={STYLE.label}>Rareté : </span>
                  <select value={hero.rarity ?? "Commune"}
                    onChange={(e) => {
                      const newR = e.target.value;
                      const mp = newR === "Commune" ? null : (hero.max_prints ?? DEFAULT_MAX_PRINTS[newR] ?? null);
                      handleUpdateField(hero, { rarity: newR, max_prints: mp, ...(newR !== "Commune" && hero.is_default ? { is_default: false } : {}) });
                    }}
                    style={{ padding: "4px 8px", borderRadius: 4, border: "1px solid #c9c9c9", background: "#fff", color: "#1a1a1a", fontSize: 12 }}>
                    {RARITIES.map(r => <option key={r} value={r}>{getRarityLabel(r)}</option>)}
                  </select>
                </div>
                )}
                {(hero.rarity ?? "Commune") !== "Commune" && !editionDuHeros(hero.id) && (
                  <div>
                    <span style={STYLE.label}>Exemplaires : </span>
                    <input type="number" min={1} value={hero.max_prints ?? ""}
                      onChange={(e) => handleUpdateField(hero, { max_prints: e.target.value ? Number(e.target.value) : null })}
                      style={{ width: 70, padding: "4px 8px", borderRadius: 4, border: "1px solid #c9c9c9", background: "#fff", color: "#1a1a1a", fontSize: 12 }} />
                  </div>
                )}
                {/* Trois niveaux indépendants. Un héros peut représenter sa
                    race, son alliance et son alliance à la fois — c'est le cas quand
                    une alliance n'a qu'une alliance pourvue. Les cases n'apparaissent
                    que là où le héros a la valeur correspondante : cocher
                    « défaut d'alliance » sur un héros sans alliance ne voudrait rien
                    dire, et l'index d'unicité l'ignorerait. */}
                {(hero.rarity ?? "Commune") === "Commune" && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                    <CaseDefaut
                      cochee={hero.is_default}
                      libelle={`Défaut pour la race ${raceDisplayLabel(hero.race)}`}
                      onChange={(v) => handleUpdateField(hero, { is_default: v })}
                    />
                    {hero.faction && (
                      <CaseDefaut
                        cochee={hero.is_default_faction}
                        libelle={`Défaut pour la faction ${hero.faction}`}
                        onChange={(v) => handleUpdateField(hero, { is_default_faction: v })}
                      />
                    )}
                    {hero.alliance && (
                      <CaseDefaut
                        cochee={hero.is_default_alliance}
                        libelle={`Défaut pour l'alliance ${getAllianceDisplayName(hero.alliance)}`}
                        onChange={(v) => handleUpdateField(hero, { is_default_alliance: v })}
                      />
                    )}
                  </div>
                )}
              </div>

              <div style={{ display: "flex", gap: 8 }}>
                <button
                  onClick={() => loadHeroIntoForm(hero)}
                  style={{
                    ...STYLE.button,
                    background: hero.id === editingHeroId ? "#1e5581" : "#eef4ff",
                    color: hero.id === editingHeroId ? "#fff" : "#1e5581",
                  }}>
                  {hero.id === editingHeroId ? "En cours d'édition" : "Modifier"}
                </button>
                <button
                  onClick={() => handleUpdateField(hero, { is_active: !hero.is_active })}
                  style={{
                    ...STYLE.button,
                    background: hero.is_active ? "#fde8e8" : "#e8f5e9",
                    color: hero.is_active ? "#e74c3c" : "#2e7d32",
                  }}>
                  {hero.is_active ? "Désactiver" : "Activer"}
                </button>
                {hero.glb_url && (
                  <a href={hero.glb_url} target="_blank" rel="noreferrer"
                    style={{ ...STYLE.button, background: "#eef4ff", color: "#1e5581", textDecoration: "none", display: "inline-block" }}>
                    Voir GLB
                  </a>
                )}
                <button onClick={() => handleDelete(hero)}
                  style={{ ...STYLE.button, background: "#e74c3c" }}>
                  Supprimer
                </button>
              </div>
            </div>
          </div>
        </div>
      ))}

      {heroes.length > 0 && herosFiltres.length === 0 && (
        <div style={STYLE.card}>
          <p style={{ fontSize: 11, color: "#aaa", textAlign: "center" }}>
            Aucun héros ne correspond à ces filtres.
          </p>
        </div>
      )}

      {heroes.length === 0 && (
        <div style={STYLE.card}>
          <p style={{ fontSize: 11, color: "#aaa", textAlign: "center" }}>
            Aucun héros en base. Ajoute-en un ci-dessus.
          </p>
        </div>
      )}
    </div>
  );
}
