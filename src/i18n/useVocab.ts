"use client";

import { useCallback, useMemo } from "react";
import { useLocale, useTranslations } from "next-intl";
import { getClanDisplayName, getClanPresentation } from "@/lib/card-engine/clans";
import type { Keyword, KeywordInstance, KeywordMode, SpellKeywordInstance, Card, TokenTemplate, Capability, ConvocationTokenDef, TargetScope } from "@/lib/game/types";
import { getKeywordDisplayLabel, KEYWORD_LABELS } from "@/lib/game/keyword-labels";
import { getSpellKeywordLabel, getSpellKeywordDesc, formatConvocationTokens, formatConvocationToken, convocationPrefix } from "@/lib/game/spell-keywords";
import { describeKeyword, describeKeywordLabel, keywordScopeNote, keywordTriggerBadge, triggerBadge, type TriggerBadge, type KeywordDescCtx } from "@/lib/game/keyword-display";
import { composedBadge, composedKeywordName, describeComposedCap } from "@/lib/game/composed-display";
import { usurpationNote } from "@/lib/game/desc-markers";
import {
  getAlignmentLabel,
  getFactionName,
  getAllianceDisplayName,
  getRacesForFaction,
  getRacesForAlliance,
  getRarityLabel,
  getRaceName,
  KEYWORDS,
  KEYWORD_DESC_BY_ID,
} from "@/lib/card-engine/constants";
import type { SafeT } from "./config";

// Vocabulaire de jeu localisé, lié à la langue active. Un seul import pour
// couvrir mots-clés / alliances / raretés / factions, avec fallback FR intégré.
//
//   const v = useVocab();
//   v.keywordLabel(kw);   // "Provocation" | "Taunt" | …
//   v.allianceName(id);    // "L'Alliance Céleste" | "The Celestial Alliance" | …
//
export interface Vocab {
  keywordLabel: (kw: Keyword) => string;
  // Description d'un mot-clé, localisée, avec les valeurs concrètes de la
  // carte (race/faction/token/capacité conférée) résolues depuis le contexte.
  // Renvoie null si aucune description. Cf. keyword-display.ts.
  keywordDesc: (kw: Keyword, ctx?: KeywordDescCtx) => string | null;
  // Libellé d'un mot-clé, suffixé de sa cible quand la carte la porte
  // (« Entraide (Elfes) »). Remplace la concaténation brute des composants.
  keywordLabelFor: (kw: Keyword, ctx?: KeywordDescCtx) => string;
  // Suffixe de portée d'un mot-clé conféré par un sort (« · à tous les alliés »).
  keywordScopeNote: (grantScope: "target" | "all_allies" | null | undefined) => string | null;
  /** Déclencheur annoncé après le nom d'un pouvoir : le mot ET sa couleur. */
  keywordTrigger: (kw: Keyword, inst?: KeywordInstance) => TriggerBadge | null;
  /** Badge d'un mode de déclencheur — effets composés, signatures de faction… */
  triggerBadge: (mode: KeywordMode | undefined) => TriggerBadge | null;
  /** Badge d'un effet COMPOSÉ : dit « Emblème » quand c'en est un, sinon le
   *  déclencheur. Passer la capacité et non son mode — l'emblème ne se déduit
   *  pas d'un mode. */
  composedBadge: (cap: Capability) => TriggerBadge | null;
  // Mots-clés de SORT (registre distinct). Label/desc localisés avec
  // substitution X/Y/amount ; fallback FR intégré.
  spellKeywordLabel: (kw: SpellKeywordInstance) => string;
  spellKeywordDesc: (
    kw: SpellKeywordInstance,
    card?: Card | null,
    tokens?: TokenTemplate[],
  ) => string;
  // Effets composés (modèle hybride) : nom du pouvoir (icône réutilisée) et
  // phrase paramétrique décrivant l'effet. Localisés, repli FR intégré.
  composedName: (cap: Capability) => string;
  composedDesc: (cap: Capability, tokens?: TokenTemplate[]) => string;
  allianceName: (alliance: string | null | undefined) => string;
  // Comme `allianceName`, mais suffixé de ses principales races entre
  // parenthèses (ex. « L'Alliance Céleste (Elfes, Fées, Aigles Géants…) »),
  // pour faciliter la navigation dans les sélecteurs. Cap à 3 races + « … ».
  allianceNameWithRaces: (alliance: string | null | undefined) => string;
  rarityLabel: (rarity: string | null | undefined) => string;
  factionName: (faction: string | null | undefined) => string;
  // Clan (troisième niveau, narratif). Le nom ne se traduit pas : seule sa
  // transcription change hors alphabet latin.
  clanName: (clan: string | null | undefined) => string;
  clanPresentation: (clan: string | null | undefined) => string;
  // Comme `factionName`, mais suffixé des races de la faction entre parenthèses
  // (ex. « Les Sylvains (Elfes) »). Cap à 3 races + « … ».
  factionNameWithRaces: (faction: string | null | undefined) => string;
  raceName: (race: string | null | undefined) => string;
  alignmentLabel: (alignment: string | null | undefined) => string;
  // Nom de set localisé, indexé par le `code` stable du set (les sets sont des
  // lignes DB, pas des constantes moteur). Fallback : le nom DB (FR) fourni.
  setName: (code: string | null | undefined, fallbackName: string) => string;
  // Nom de format localisé, indexé par le `code` stable (`${mode}-${extent}`).
  // Fallback : le nom DB (FR) fourni.
  formatName: (code: string | null | undefined, fallbackName: string) => string;
  // Nom de token localisé, indexé par l'id `token_templates` (porté par la carte
  // token via `card.token_id`). Fallback : le nom FR canonique fourni.
  tokenName: (id: number | null | undefined, fallbackName: string) => string;
  // Descriptions de convocation localisées (nom du token + phrase). Le préfixe
  // « Crée … » et la liste sont composés côté helper avec SafeT.
  convocationTokens: (tokens: ConvocationTokenDef[], registry?: TokenTemplate[]) => string;
  convocationToken: (
    tokenId: number | null | undefined,
    registry?: TokenTemplate[],
    statOverride?: number | null,
  ) => string | null;
  convocationPrefix: (content: string) => string;
  /** Usurpation en partie : « Cartes adverses jouées : N — actuellement +A/+B. » */
  usurpationNote: (n: number, x: number, y: number) => string;
}

// Nombre max de races affichées entre parenthèses dans un libellé de sélecteur.
const MAX_RACES_LABEL = 3;

// « Base (Race1, Race2, Race3…) » — races localisées, tronquées à
// MAX_RACES_LABEL avec « … » si l'alliance/la faction en compte davantage.
function labelWithRaces(base: string, raceIds: string[], safe: SafeT): string {
  if (!base || raceIds.length === 0) return base;
  const shown = raceIds.slice(0, MAX_RACES_LABEL).map((r) => getRaceName(r, safe));
  const ellipsis = raceIds.length > MAX_RACES_LABEL ? "…" : "";
  return `${base} (${shown.join(", ")}${ellipsis})`;
}

/** SafeT : ne renvoie une valeur que si la clé EXISTE (sinon undefined → repli
 *  FR côté helper). Évite tout warning MISSING_MESSAGE.
 *
 *  `t.has` est indispensable et non décoratif : sur une clé absente, `t.raw`
 *  ne lève PAS — il rend le chemin de la clé. Un appelant qui se contenterait
 *  d'un try/catch afficherait donc « vocab.tokens.47 » à l'écran, ce qui est
 *  exactement arrivé aux pastilles de tokens.
 *
 *  On utilise `t.raw` (pas `t`) : les gabarits de vocabulaire portent des
 *  marqueurs littéraux « {x} », « {y} », « {amount} » que les helpers
 *  substituent EUX-MÊMES (frag / .replace). Passer par `t()` déclencherait le
 *  formatage ICU de next-intl, qui lève FORMATTING_ERROR sur ces variables non
 *  fournies. `t.raw` renvoie la chaîne brute, sans interprétation ICU. Aucun
 *  message `vocab.*` n'utilise de plural/select, donc c'est sans risque.
 *
 *  Exporté : tout composant qui appelle un helper à SafeT doit passer PAR ICI
 *  plutôt que de reconstruire la règle — la reconstruire est ce qui a produit
 *  le bug ci-dessus. */
export function useSafeT(): SafeT {
  const t = useTranslations();
  return useCallback(
    (key: string) => {
      if (!t.has(key)) return undefined;
      const raw = t.raw(key);
      return typeof raw === "string" ? raw : undefined;
    },
    [t],
  );
}

export function useVocab(): Vocab {
  const safe = useSafeT();
  const locale = useLocale();

  return useMemo(
    () => ({
      keywordLabel: (kw: Keyword) => getKeywordDisplayLabel(kw, safe),
      keywordDesc: (kw: Keyword, ctx?: KeywordDescCtx) =>
        describeKeyword(kw, ctx ?? {}, safe),
      keywordLabelFor: (kw: Keyword, ctx?: KeywordDescCtx) =>
        describeKeywordLabel(kw, ctx ?? {}, safe),
      keywordScopeNote: (grantScope: "target" | "all_allies" | null | undefined) =>
        keywordScopeNote(grantScope, safe),
      keywordTrigger: (kw: Keyword, inst?: KeywordInstance) =>
        keywordTriggerBadge(kw, inst, safe),
      triggerBadge: (mode: KeywordMode | undefined) => triggerBadge(mode, safe),
      composedBadge: (cap: Capability) => composedBadge(cap, safe),
      // Retard X : « Impact 3 · Retard 2 » — l'effet ne part pas au lancement.
      spellKeywordLabel: (kw: SpellKeywordInstance) => {
        const base = getSpellKeywordLabel(kw, safe);
        const retard = kw.delay ? triggerBadge("delay", safe, kw.delay) : null;
        return retard ? `${base} · ${retard.label}` : base;
      },
      spellKeywordDesc: (
        kw: SpellKeywordInstance,
        card?: Card | null,
        tokens?: TokenTemplate[],
      ) => getSpellKeywordDesc(kw, card, tokens, safe),
      composedName: (cap: Capability) => composedKeywordName(cap, safe),
      composedDesc: (cap: Capability, tokens?: TokenTemplate[]) =>
        describeComposedCap(cap, tokens, safe),
      allianceName: (alliance: string | null | undefined) =>
        getAllianceDisplayName(alliance, safe),
      allianceNameWithRaces: (alliance: string | null | undefined) =>
        labelWithRaces(getAllianceDisplayName(alliance, safe), getRacesForAlliance(alliance), safe),
      rarityLabel: (rarity: string | null | undefined) =>
        getRarityLabel(rarity, safe),
      factionName: (faction: string | null | undefined) => getFactionName(faction, safe),
      clanName: (clan: string | null | undefined) => getClanDisplayName(clan, locale),
      clanPresentation: (clan: string | null | undefined) => getClanPresentation(clan, safe),
      factionNameWithRaces: (faction: string | null | undefined) =>
        labelWithRaces(getFactionName(faction, safe), getRacesForFaction(faction), safe),
      raceName: (race: string | null | undefined) => getRaceName(race, safe),
      alignmentLabel: (alignment: string | null | undefined) =>
        getAlignmentLabel(alignment, safe),
      setName: (code: string | null | undefined, fallbackName: string) =>
        (code ? safe(`vocab.sets.${code}`) : undefined) ?? fallbackName,
      formatName: (code: string | null | undefined, fallbackName: string) =>
        (code ? safe(`vocab.formats.${code}`) : undefined) ?? fallbackName,
      tokenName: (id: number | null | undefined, fallbackName: string) =>
        (id != null ? safe(`vocab.tokens.${id}`) : undefined) ?? fallbackName,
      convocationTokens: (tokens: ConvocationTokenDef[], registry?: TokenTemplate[]) =>
        formatConvocationTokens(tokens, registry, safe),
      convocationToken: (
        tokenId: number | null | undefined,
        registry?: TokenTemplate[],
        statOverride?: number | null,
      ) => formatConvocationToken(tokenId, registry, statOverride, safe),
      convocationPrefix: (content: string) => convocationPrefix(content, safe),
      usurpationNote: (n: number, x: number, y: number) => usurpationNote(n, x, y, safe),
    }),
    [safe, locale],
  );
}
