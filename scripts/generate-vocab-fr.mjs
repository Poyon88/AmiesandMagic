// Génère le namespace `vocab.*` du catalogue FR (messages/fr.json) À PARTIR des
// sources moteur (KEYWORD_LABELS, ALLIANCES, RARITIES). Ainsi le FR affiché reste
// dérivé d'une seule source de vérité ; le pipeline translate-messages.mjs
// remplit ensuite EN/ES/DE/IT/PT.
//
//   vocab.keywords.{id}.label   ← KEYWORD_LABELS[id]
//   vocab.alliances.{id}.displayName / .description ← ALLIANCES[id]
//   vocab.rarities.{id}         ← RARITIES (id = label FR)
//   vocab.factions.{nom}           ← noms de factions déclarés par les alliances (identité FR)
//
// Fusion NON destructive : préserve les autres namespaces déjà dans fr.json.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const FR_PATH = path.join(ROOT, "messages", "fr.json");

// Bundle un mini-point d'entrée qui ré-exporte les constantes moteur, en
// résolvant l'alias @/* via tsconfig, puis on l'importe pour lire les valeurs.
const entry = `
export { KEYWORD_LABELS } from "@/lib/game/keyword-labels";
export { DESC_COUT_LIBRE, DESC_EMBLEME_TEMPORAIRE } from "@/lib/game/abilities";
export { SPELL_KEYWORDS } from "@/lib/game/spell-keywords";
export { COMPOSED_FR } from "@/lib/game/composed-display";
export { ALLIANCES, RARITIES, KEYWORDS, KEYWORD_DESC_BY_ID, ALIGNMENTS, RACES_SANS_ALLIANCE, FACTION_DISPLAY_FR } from "@/lib/card-engine/constants";
export { RACE_FORMS_FR, FACTION_FORMS_FR, ALLIANCE_FORMS_FR } from "@/lib/card-engine/race-forms";
export { MARKERS_FR } from "@/lib/game/desc-markers";
export { SPELL_SCOPE_DESC_FR, CREATURE_SCOPE_DESC_FR, TARGET_SCOPE_CIBLES_FR } from "@/lib/game/target-scope";
`;

const built = await esbuild.build({
  stdin: { contents: entry, resolveDir: ROOT, loader: "ts" },
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
  tsconfig: path.join(ROOT, "tsconfig.json"),
  logLevel: "silent",
});

const tmp = path.join(ROOT, "scripts", ".vocab-bundle.mjs");
fs.writeFileSync(tmp, built.outputFiles[0].text);
let DESC_COUT_LIBRE, DESC_EMBLEME_TEMPORAIRE, KEYWORD_LABELS, SPELL_KEYWORDS, COMPOSED_FR, ALLIANCES, RARITIES, KEYWORDS, KEYWORD_DESC_BY_ID, ALIGNMENTS, RACES_SANS_ALLIANCE, FACTION_DISPLAY_FR;
let RACE_FORMS_FR, FACTION_FORMS_FR, ALLIANCE_FORMS_FR, MARKERS_FR, SPELL_SCOPE_DESC_FR, CREATURE_SCOPE_DESC_FR, TARGET_SCOPE_CIBLES_FR;
try {
  ({ DESC_COUT_LIBRE, DESC_EMBLEME_TEMPORAIRE, KEYWORD_LABELS, SPELL_KEYWORDS, COMPOSED_FR, ALLIANCES, RARITIES, KEYWORDS, KEYWORD_DESC_BY_ID, ALIGNMENTS, RACES_SANS_ALLIANCE, FACTION_DISPLAY_FR,
     RACE_FORMS_FR, FACTION_FORMS_FR, ALLIANCE_FORMS_FR, MARKERS_FR, SPELL_SCOPE_DESC_FR, CREATURE_SCOPE_DESC_FR, TARGET_SCOPE_CIBLES_FR } = await import(`file://${tmp}?t=${Date.now()}`));
} finally {
  fs.rmSync(tmp, { force: true });
}

// Déplie une map plate à clés pointées ({"a.b": v}) en objets imbriqués.
function unflatten(flatMap) {
  const out = {};
  for (const [key, val] of Object.entries(flatMap)) {
    const parts = key.split(".");
    let cur = out;
    for (let i = 0; i < parts.length - 1; i++) cur = cur[parts[i]] ??= {};
    cur[parts[parts.length - 1]] = val;
  }
  return out;
}

// ─── construit vocab.* ──────────────────────────────────────────────────────
const vocab = { keywords: {}, spell_keywords: {}, composed: {}, alliances: {}, rarities: {}, factions: {}, races: {}, alignments: {},
  races_forms: {}, factions_forms: {}, alliances_forms: {}, markers: {} };

for (const [id, label] of Object.entries(KEYWORD_LABELS)) {
  vocab.keywords[id] = { label };
  // Description affichée (même source que le runtime : KEYWORDS[label].desc,
  // conserve les gabarits X/Y substitués à l'exécution). Traduite par le pipeline.
  // Repli par id moteur : KEYWORDS est keyé par le libellé forge, qui peut
  // diverger du libellé d'affichage (cf. KEYWORD_DESC_BY_ID dans abilities.ts).
  const desc = KEYWORDS?.[label]?.desc ?? KEYWORD_DESC_BY_ID?.[id];
  if (desc) vocab.keywords[id].desc = desc;
  // Coût optionnel laissé vide : description SANS la mention du coût.
  const libre = DESC_COUT_LIBRE?.[id]?.creature;
  if (libre) vocab.keywords[id].desc_any = libre;
}

// Mots-clés de SORT (registre distinct, gabarits label/desc avec X/Y/amount
// substitués à l'exécution par getSpellKeywordLabel/Desc).
for (const [id, def] of Object.entries(SPELL_KEYWORDS ?? {})) {
  vocab.spell_keywords[id] = { label: def.label };
  if (def.desc) vocab.spell_keywords[id].desc = def.desc;
  const libre = DESC_COUT_LIBRE?.[id]?.spell;
  if (libre) vocab.spell_keywords[id].desc_any = libre;
  const temporaire = DESC_EMBLEME_TEMPORAIRE?.[id];
  if (temporaire) vocab.spell_keywords[id].desc_timed = temporaire;
}

// Effets composés : fragments de phrase paramétriques (source unique
// COMPOSED_FR dans composed-display.ts, aussi repli runtime). Dépliés en objets
// imbriqués pour que next-intl résolve `vocab.composed.trigger.on_play`, etc.
vocab.composed = unflatten(COMPOSED_FR ?? {});

for (const [id, def] of Object.entries(ALLIANCES)) {
  vocab.alliances[id] = { displayName: def.displayName };
  if (def.description) vocab.alliances[id].description = def.description;
  // Noms de factions (identité FR → traduits par le pipeline).
  for (const group of def.factions ?? []) {
    for (const name of group.names ?? []) vocab.factions[name] = FACTION_DISPLAY_FR?.[name] ?? name;
  }
  // Races déclarées par l'alliance (identité FR → traduite par le pipeline).
  for (const race of def.races ?? []) vocab.races[race] = race;
}
// Races sans alliance d'origine (Bâtiments…) : absentes de `def.races`.
for (const race of RACES_SANS_ALLIANCE ?? []) vocab.races[race] = race;

// Formes fléchies (singulier défini / nu / complément du nom) pour que les
// descriptions nomment la valeur concrète de la carte — cf. race-forms.ts.
// Traduites par le pipeline : le genre est implicite dans la chaîne.
vocab.races_forms = { ...(RACE_FORMS_FR ?? {}) };
for (const [faction, de] of Object.entries(FACTION_FORMS_FR ?? {})) vocab.factions_forms[faction] = de;
for (const [id, de] of Object.entries(ALLIANCE_FORMS_FR ?? {})) vocab.alliances_forms[id] = de;

// Replis génériques des marqueurs de description (« de même race »…). Sans ça
// les locales non-FR afficheraient le repli EN FRANÇAIS.
vocab.markers = { ...(MARKERS_FR ?? {}) };
// Portée « toutes » : variantes des descriptions de capacités ciblées, et le
// groupe nominal qui remplace {cibles} (cf. target-scope.ts).
vocab.target_scope = {
  spell: { ...(SPELL_SCOPE_DESC_FR ?? {}) },
  creature: { ...(CREATURE_SCOPE_DESC_FR ?? {}) },
  cibles: { ...(TARGET_SCOPE_CIBLES_FR ?? {}) },
};

for (const r of RARITIES) {
  vocab.rarities[r.id] = r.label;
}

// Alignements (id moteur stable → libellé FR ; emoji/couleur restent dans le code).
for (const a of ALIGNMENTS ?? []) {
  vocab.alignments[a.id] = a.label;
}

// Sets : lignes DB (pas des constantes moteur), clé = `code` stable. Graine des
// sets connus ; un set créé en admin doit être ajouté ici pour être traduit
// (sinon `vocab.setName` retombe sur le nom DB FR). Les valeurs déjà présentes
// dans fr.json sont préservées (édition manuelle possible).
vocab.sets = { "1": "Set de Base" };

// Formats : lignes DB, clé = `code` stable (`${mode}-${extent}`). L'ensemble est
// figé (4 combinaisons mode × étendue). Nom composite FR → traduit par le pipeline.
vocab.formats = {
  "expert-standard": "Expert · Standard",
  "expert-etendu": "Expert · Étendu",
  "classique-etendu": "Classique · Étendu",
  "classique-standard": "Classique · Standard",
};

// ─── fusion non destructive dans fr.json ─────────────────────────────────────
let fr = {};
try {
  fr = JSON.parse(fs.readFileSync(FR_PATH, "utf8"));
} catch {
  fr = {};
}
// Préserve les codes de set/format déjà présents (seeds manuels).
// Clans (troisième niveau, narratif) : la PRÉSENTATION de chaque clan, traduite
// par le pipeline. Le nom du clan, lui, ne se traduit pas (cf. clans.ts).
vocab.clans = {};
for (const clans of Object.values(JSON.parse(fs.readFileSync(path.join(ROOT, "src", "lib", "card-engine", "clans.generated.json"), "utf8")))) {
  for (const c of clans) vocab.clans[c.nom] = c.presentation;
}
vocab.sets = { ...(fr.vocab?.sets ?? {}), ...vocab.sets };
vocab.formats = { ...(fr.vocab?.formats ?? {}), ...vocab.formats };
// Préserve les SOUS-NAMESPACES de vocab que ce script ne produit PAS.
//
// `fr.vocab = vocab` écrasait tout le namespace, si bien que toute famille
// ajoutée à la main après la dernière mise à jour de ce script disparaissait en
// silence à la première régénération — c'est arrivé à `vocab.triggers` (les 9
// libellés de déclencheurs), perdus sans un mot dans la sortie. Le spread ne
// garde que les familles absentes de `vocab` : celles que le script produit
// sont bien remplacées, donc une entrée retirée de la source disparaît toujours.
fr.vocab = { ...(fr.vocab ?? {}), ...vocab };
fs.writeFileSync(FR_PATH, JSON.stringify(fr, null, 2) + "\n");

const counts = {
  keywords: Object.keys(vocab.keywords).length,
  keyword_descs: Object.values(vocab.keywords).filter((k) => k.desc).length,
  races_forms: Object.keys(vocab.races_forms).length,
  markers: Object.keys(vocab.markers).length,
  factions_forms: Object.keys(vocab.factions_forms).length,
  alliances_forms: Object.keys(vocab.alliances_forms).length,
  spell_keywords: Object.keys(vocab.spell_keywords).length,
  spell_keyword_descs: Object.values(vocab.spell_keywords).filter((k) => k.desc).length,
  alliances: Object.keys(vocab.alliances).length,
  rarities: Object.keys(vocab.rarities).length,
  factions: Object.keys(vocab.factions).length,
  races: Object.keys(vocab.races).length,
  alignments: Object.keys(vocab.alignments).length,
};
console.log("vocab.* écrit dans messages/fr.json :", JSON.stringify(counts));
