import type { SpellKeywordId, SpellKeywordInstance, SpellTargetType, Card, ConvocationTokenDef, TokenTemplate } from "./types";
import { SPELL_KEYWORDS as ABILITIES_SPELL_KEYWORDS, ABILITIES, COUT_OPTIONNEL, DESC_COUT_LIBRE, xMuet, DESC_EMBLEME_TEMPORAIRE, KEYWORD_DEFAULT_X, type DerivedSpellKeywordDef } from "./abilities";
import type { SafeT } from "@/i18n/config";
import { plageAleatoire, resolveMarkers, singulierHelp, singulierLabel } from "./desc-markers";
import { badgeAleatoire } from "./random-range";
import { scopedDescTemplate } from "./target-scope";

// Single source of truth lives in `src/lib/game/abilities.ts` (unified
// registry shared with creature keywords). The map below is re-exported
// under the legacy SPELL_KEYWORDS name so the engine
// (`resolveSpellKeywords`), the forge UI, and downstream tooling keep
// working unchanged.

export type SpellKeywordDef = DerivedSpellKeywordDef;
export const SPELL_KEYWORDS: Record<SpellKeywordId, SpellKeywordDef> = ABILITIES_SPELL_KEYWORDS;
export type { SpellTargetType };

export const ALL_SPELL_KEYWORDS: SpellKeywordId[] = Object.keys(SPELL_KEYWORDS) as SpellKeywordId[];

export const SPELL_KEYWORD_LABELS: Record<SpellKeywordId, string> = Object.fromEntries(
  Object.entries(SPELL_KEYWORDS).map(([id, def]) => [id, def.label])
) as Record<SpellKeywordId, string>;

export const SPELL_KEYWORD_SYMBOLS: Record<SpellKeywordId, string> = Object.fromEntries(
  Object.entries(SPELL_KEYWORDS).map(([id, def]) => [id, def.symbol])
) as Record<SpellKeywordId, string>;

// Gabarit localisé (clé messages) avec repli FR + substitution manuelle des
// {marqueurs} (SafeT renvoie la chaîne brute, cf. useVocab). Sans traducteur
// (moteur / forge / admin) → repli FR : le comportement historique est conservé.
function cfrag(t: SafeT | undefined, key: string, fallback: string, params?: Record<string, string | number>): string {
  let s = t?.(key) ?? fallback;
  if (params) for (const [k, v] of Object.entries(params)) s = s.replace(new RegExp(`\\{${k}\\}`, "g"), String(v));
  return s;
}

// Nom localisé d'un token (vocab.tokens.{id}), repli sur le nom FR du template.
export function tokenName(tmpl: TokenTemplate | null | undefined, t?: SafeT): string {
  if (!tmpl) return "Token";
  return (tmpl.id != null ? t?.(`vocab.tokens.${tmpl.id}`) : undefined) ?? tmpl.name;
}

// Resolves a creature keyword id (e.g. "raid") to its display label
// (e.g. "Raid" / "Raid" / …). Drops the trailing " X" that scalable keywords
// carry in their label — token keywords are stored without a value, so the bare
// name reads best in the convocation blurb. Localised via vocab.keywords.{id};
// falls back to the FR label then the raw id.
function tokenKeywordLabel(id: string, t?: SafeT): string {
  const a = ABILITIES[id];
  const fallback = (a?.creature?.label ?? a?.label ?? id).replace(/ X$/, "");
  const localized = t?.(`vocab.keywords.${id}.label`);
  return (localized ?? fallback).replace(/ X$/, "");
}

// Renders the convocation_tokens array as a human-readable string. Groups
// identical entries (same token + same effective stats + same keywords) so the
// reader sees "2 tokens Goblins des Marais 1/1 et un token Orc 2/2" rather than
// the raw list, and surfaces each token's keywords in parentheses. Localised
// via a SafeT (repli FR sans traducteur — préserve la forge/admin en FR).
export function formatConvocationTokens(
  tokens: ConvocationTokenDef[],
  registry?: TokenTemplate[],
  t?: SafeT,
): string {
  if (!tokens.length) return cfrag(t, "game.convocation_none", "aucun token");

  const groups = new Map<
    string,
    { count: number; name: string; atk: number; hp: number; keywords: string }
  >();

  for (const tk of tokens) {
    const tmpl = registry?.find((r) => r.id === tk.token_id) ?? null;
    const atk = tk.attack ?? tmpl?.attack ?? 1;
    const hp = tk.health ?? tmpl?.health ?? 1;
    const name = tokenName(tmpl, t);
    const keywords = (tmpl?.keywords ?? []).map((k) => tokenKeywordLabel(k, t)).join(", ");
    const key = `${tmpl?.id ?? "x"}|${atk}|${hp}|${name}|${keywords}`;
    const existing = groups.get(key);
    if (existing) existing.count++;
    else groups.set(key, { count: 1, name, atk, hp, keywords });
  }

  // NOM SEUL. Stats et mots-clés du token vivent désormais dans la pastille qui
  // suit la phrase, et qui montre son verso au survol : la ligne restait lisible
  // tant qu'un token n'avait que des stats, mais depuis qu'il accepte des effets
  // COMPOSÉS, aucune phrase ne peut plus le décrire.
  //
  // Clés `_named` distinctes et non les anciennes vidées de leurs paramètres :
  // les huit locales portent `{atk}`/`{hp}` dans leurs traductions, et cesser de
  // les passer aurait affiché les accolades en clair partout sauf en français.
  const parts = Array.from(groups.values()).map((g) => (
    g.count > 1
      ? cfrag(t, "game.convocation_token_many_named", `${g.count} tokens ${g.name}`, { count: g.count, token: g.name })
      : cfrag(t, "game.convocation_token_one_named", `un token ${g.name}`, { token: g.name })
  ));

  if (parts.length === 1) return parts[0];
  // "a et b" / "a, b et c" — le dernier segment est joint par « et » localisé.
  const last = parts[parts.length - 1];
  const head = parts.slice(0, -1).join(", ");
  return cfrag(t, "game.convocation_and", `${head} et ${last}`, { a: head, b: last });
}

// Human-readable blurb for a SINGLE convocation token (creature keywords
// "convocation" / "convocation_simple", configured via `card.convocation_token_id`).
// `statOverride` carries the scalable X value (Convocation X creates an X/X) —
// when > 0 it overrides the template stats, otherwise the template defaults are
// used. Returns null when the token can't be resolved. Localised via SafeT.
export function formatConvocationToken(
  tokenId: number | null | undefined,
  registry?: TokenTemplate[],
  statOverride?: number | null,
  t?: SafeT,
): string | null {
  const tmpl = tokenId != null ? registry?.find((r) => r.id === tokenId) ?? null : null;
  if (!tmpl) return null;
  const name = tokenName(tmpl, t);
  // Nom seul : le verso du token est à un survol de là (cf. token-preview).
  return cfrag(t, "game.convocation_token_one_named", `un token ${name}`, { token: name });
}

// Phrase de convocation (« Crée un token X 1/1 »). Helper PUR — vit ici et non
// dans useVocab pour que keyword-display.ts n'ait pas de dépendance React.
// `useVocab.convocationPrefix` n'en est plus qu'un habillage.
export function convocationPrefix(content: string, t?: SafeT): string {
  return cfrag(t, "game.convocation_prefix", `Crée ${content}`, { content });
}

/** Get the display description for a spell keyword, with token details for invocation_multiple */
export function getSpellKeywordDesc(
  kw: SpellKeywordInstance,
  card?: Card | null,
  tokens?: TokenTemplate[],
  t?: SafeT,
): string {
  const base = getSpellKeywordDescBase(kw, card, tokens, t);
  // SINGULIER : la phrase d'aide suit, au moment de la résolution du sort.
  return kw.singulier === true && base ? `${base} ${singulierHelp("spell", t)}` : base;
}

function getSpellKeywordDescBase(
  kw: SpellKeywordInstance,
  card?: Card | null,
  tokens?: TokenTemplate[],
  t?: SafeT,
): string {
  const def = SPELL_KEYWORDS[kw.id];
  // Defensive: a stale spell_keyword.id (admin renamed/removed an ability
  // without migrating cards) would crash here on `def.desc`. Fall back to
  // the raw id so the UI still renders.
  if (!def) return String(kw.id);
  // Gabarit localisé (vocab.spell_keywords.{id}.desc) ; repli FR = def.desc.
  // La substitution X/Y/amount et les surcharges d'invocation restent en aval.
  // Coût libre : la description SANS la mention du coût.
  const libre = spellCoutLibre(kw) || xMuet(kw.id, kw.amount);
  let desc = libre
    ? (t?.(`vocab.spell_keywords.${kw.id}.desc_any`) ?? DESC_COUT_LIBRE[kw.id]?.spell ?? def.desc)
    : (t?.(`vocab.spell_keywords.${kw.id}.desc`) ?? def.desc);
  // Emblème à DURÉE : la phrase annonce le nombre de tours au lieu de
  // « permanent ». Remplacé ici, avant resolveMarkers, qui ne connaît pas {turns}.
  if (kw.duration != null && kw.duration > 0 && DESC_EMBLEME_TEMPORAIRE[kw.id]) {
    desc = (t?.(`vocab.spell_keywords.${kw.id}.desc_timed`) ?? DESC_EMBLEME_TEMPORAIRE[kw.id])
      .replace("{turns}", String(kw.duration));
  }
  // Portée « toutes » : la phrase parle de TOUTES les créatures du camp, pas
  // d'une cible (cf. target-scope.ts).
  desc = scopedDescTemplate("spell", kw.id, kw.targetScope, t, libre) ?? desc;

  // Marqueurs nommés ({race}, {faction_de}, {alignment}…). Une capacité comme
  // Sélection ou Appel Suprême existe côté créature ET côté sort avec la même
  // description : sans ce passage, la version sort affichait « {alignment} »
  // brut au joueur.
  desc = resolveMarkers(desc, String(kw.id), {
    card,
    // X de l'action, pour les capacités à X IMPLICITE (KEYWORD_DEFAULT_X) :
    // resolveMarkers y remplace « X » par ce défaut dès qu'on ne lui dit rien —
    // une « Remontée 2 » décrivait « Renvoie 1 unité(s) ».
    ...(KEYWORD_DEFAULT_X[kw.id] != null && kw.amount != null ? { x: kw.amount } : {}),
    // `costs`/`alliance` : Invocations multiples compose sa phrase à partir de la
    // liste saisie — sans eux, la version SORT affichait le repli générique.
    instance: { race: kw.race, faction: kw.faction, costs: kw.costs, alliance: kw.alliance, minX: kw.minX, grantAbilityId: kw.grantAbilityId, grantX: kw.grantX, grantY: kw.grantY, grantMode: kw.grantMode },
  }, t);

  // Replace X/Y from params
  // Invocation : X = coût de la créature invoquée. Repli legacy sur `attack`
  // pour les sorts sauvés avant la refonte (ex-« Invocation X/Y » token) —
  // l'ancienne ATK est devenue le coût X.
  if (kw.id === "invocation") desc = desc.replace(/X/g, String(kw.amount ?? kw.attack ?? 1));
  else if (def.params.includes("attack")) desc = desc.replace(/X/g, String(kw.attack ?? 0));
  else if (def.params.includes("amount")) {
    // Sélection au hasard : « coût ≤ 1 à X ».
    const amount = kw.amount ?? 1;
    desc = desc.replace(/X/g, kw.randomX === true && amount > 1 ? plageAleatoire(amount, t, kw.minX) : String(amount));
  }
  if (def.params.includes("health")) {
    const h = kw.health ?? 0;
    desc = desc.replace(/Y/g, kw.randomY === true && h > 1 ? plageAleatoire(h, t) : String(h));
  }

  // Override for invocation_multiple with actual token details. With the
  // token registry passed in we resolve names + apply effective stats
  // (override or template defaults). Without it, we fall back to the
  // stats-only description.
  if (kw.id === "invocation_multiple" && card?.convocation_tokens?.length) {
    desc = cfrag(t, "game.convocation_create_list", `Crée ${formatConvocationTokens(card.convocation_tokens, tokens, t)}`, {
      content: formatConvocationTokens(card.convocation_tokens, tokens, t),
    });
  }

  // Override for convocation_simple : compose le nom du token et ses stats
  // par défaut depuis le registre. Sans registre/token configuré, garde la
  // description générique du registre.
  if (kw.id === "convocation_simple" && card?.convocation_token_id) {
    const tmpl = tokens?.find((tk) => tk.id === card.convocation_token_id);
    if (tmpl) {
      const name = tokenName(tmpl, t);
      desc = cfrag(t, "game.convocation_create_one_named", `Crée un token ${name}`, { token: name });
    }
  }

  return desc;
}

/** Get the display label for a spell keyword */
/** Coût NON renseigné sur une capacité à coût optionnel (cf. COUT_OPTIONNEL) :
 *  n'importe quel coût — icône seule, libellé sans X, description sans coût.
 *  Déchainement : c'est son Y (le coût) qui compte ; Invocation : l'ancienne
 *  ATK tient lieu de coût sur les cartes d'avant la refonte. */
export function spellCoutLibre(kw: SpellKeywordInstance): boolean {
  if (!COUT_OPTIONNEL[kw.id]) return false;
  if (kw.id === "dechainement") return kw.health == null;
  if (kw.id === "invocation") return kw.amount == null && kw.attack == null;
  return kw.amount == null;
}

export function getSpellKeywordLabel(kw: SpellKeywordInstance, t?: SafeT): string {
  const def = SPELL_KEYWORDS[kw.id];
  if (!def) return String(kw.id);
  let label = t?.(`vocab.spell_keywords.${kw.id}.label`) ?? def.label;
  if (spellCoutLibre(kw) || xMuet(kw.id, kw.amount)) {
    // « Rappel », « Sélection », « Remontée » à 1 ; Déchainement garde son nombre : « Déchainement 2 ».
    label = kw.id === "dechainement"
      ? label.replace(/X\/Y/, String(kw.amount ?? 1))
      : label.replace(/ X$/, "");
    return kw.singulier === true ? `${label} · ${singulierLabel(t)}` : label;
  }
  // Invocation : repli legacy sur `attack` (ex-« Invocation X/Y »), cf. desc.
  if (kw.id === "invocation") label = label.replace(/X/, String(kw.amount ?? kw.attack ?? 1));
  else if (def.params.includes("attack")) label = label.replace(/X/, String(kw.attack ?? 0));
  else if (def.params.includes("amount")) label = label.replace(/X/, String(kw.amount ?? 1));
  if (def.params.includes("health")) label = label.replace(/Y/, String(kw.health ?? 0));
  // SINGULIER : annoncé dans le nom, faute de badge de déclencheur côté sort.
  return kw.singulier === true ? `${label} · ${singulierLabel(t)}` : label;
}

/** Valeur à peindre sur le badge d'un mot-clé de SORT (à côté de l'icône).
 *  Centralise le format des quatre rendus de carte (GameCard, HandCard,
 *  MulliganOverlay, aperçu forge CardVisual) qui dupliquaient la logique — et
 *  oubliaient le couple amount+health de Déchainement X/Y : seul le X
 *  s'affichait, le coût Y disparaissait du badge.
 *  - attack + health : paire de stats, signée d'après le libellé du registre
 *    (« -X/-Y » → -2/-1 ; « +X/+Y » → 2/1, le « + » n'est pas écrit) ;
 *  - amount + health : paire neutre « X/Y » (Déchainement : X sorts de coût Y) ;
 *  - amount seul : le X (repli legacy `attack` pour Invocation, ex-token X/Y) ;
 *  - aucun paramètre : null (pas de valeur à afficher). */
export function getSpellKeywordBadgeValue(kw: SpellKeywordInstance): string | null {
  const def = SPELL_KEYWORDS[kw.id];
  if (!def) return null;
  const usesAttack = def.params.includes("attack");
  const usesHealth = def.params.includes("health");
  const usesAmount = def.params.includes("amount");
  if (usesAttack && usesHealth) {
    // Pas de « + » sur le badge : « 2/2 », mais « -2/-2 ».
    const sign = def.label.includes("-X") ? "-" : "";
    return `${sign}${kw.attack ?? 0}/${sign}${kw.health ?? 0}`;
  }
  // Coût libre : icône seule (Déchainement garde son nombre d'actions).
  if (spellCoutLibre(kw)) return kw.id === "dechainement" ? String(kw.amount ?? 1) : null;
  if (usesAmount && usesHealth) return `${kw.amount ?? 1}/${kw.health ?? 1}${kw.randomY === true && (kw.health ?? 1) > 1 ? "?" : ""}`;
  if (usesAmount) {
    const v = kw.id === "invocation" ? (kw.amount ?? kw.attack ?? 1) : (kw.amount ?? 1);
    // Sélection au hasard : « 3? » — le plafond, marqué comme tel.
    if (xMuet(kw.id, v)) return null;
    return kw.randomX === true && v > 1 ? badgeAleatoire(v, kw.minX, String(v)) : String(v);
  }
  return null;
}

export function spellKeywordNeedsTarget(id: SpellKeywordId): boolean {
  return SPELL_KEYWORDS[id]?.needsTarget ?? false;
}

export function getSpellKeywordTargetType(id: SpellKeywordId): SpellTargetType | undefined {
  return SPELL_KEYWORDS[id]?.targetType;
}
