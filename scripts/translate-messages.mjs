// Pipeline de traduction des catalogues d'UI (messages/*.json).
// FR = source de vérité ; remplit EN/ES/DE/IT/PT. Diff par hash (par clé) via
// .i18n-hashes.json → n'envoie que les clés manquantes ou modifiées. Les
// éditions manuelles (messages/{locale}.overrides.json) sont fusionnées en
// dernier et JAMAIS régénérées.
//
// Usage:
//   node scripts/translate-messages.mjs [--only=de,es] [--batch=40] [--force] [--missing-only]
//
// --missing-only : ne traduit que les clés ABSENTES de la cible. À préférer pour
// ajouter des clés : sans lui, toute clé dont l'empreinte manque ou dont le FR a
// bougé est retraduite, ce qui réécrit des termes établis.
//
// Format d'échange = TSV (clé⇥valeur) : robuste aux guillemets / apostrophes
// que le modèle n'échappe pas toujours en JSON (cf. pipeline cartes). Les
// {placeholders} et la syntaxe ICU sont préservés (consigne + garde-fou).

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const MESSAGES_DIR = path.join(ROOT, "messages");
const HASH_FILE = path.join(ROOT, ".i18n-hashes.json");

const SOURCE_LOCALE = "fr";
const TARGET_LOCALES = ["en", "es", "de", "it", "pt", "ja", "zh", "ru", "ar", "ko", "zh-TW", "tr", "pl"];
const LANG_NAMES = { en: "English", es: "Spanish", de: "German", it: "Italian", pt: "Portuguese", ja: "Japanese", zh: "Simplified Chinese", ru: "Russian", ar: "Modern Standard Arabic", ko: "Korean", "zh-TW": "Traditional Chinese (Taiwan)", tr: "Turkish", pl: "Polish" };
const MODEL = "claude-sonnet-5-5";

const args = process.argv.slice(2);
const only = (args.find((a) => a.startsWith("--only=")) || "").split("=")[1];
const targets = only ? only.split(",").filter((l) => TARGET_LOCALES.includes(l)) : TARGET_LOCALES;
const BATCH = Number((args.find((a) => a.startsWith("--batch=")) || "").split("=")[1]) || 40;
const FORCE = args.includes("--force");
const MISSING_ONLY = args.includes("--missing-only");
// --keys=chemin.json : tableau JSON de clés pointées à retraduire, et elles
// seules (empreinte ignorée). Pour un changement de vocabulaire ciblé, sans
// réécrire les termes établis des autres clés.
const KEYS_FILE = (args.find((a) => a.startsWith("--keys=")) || "").split("=")[1];
const KEYS = KEYS_FILE ? new Set(JSON.parse(fs.readFileSync(KEYS_FILE, "utf8"))) : null;

// ─── env ──────────────────────────────────────────────────────────────────
function loadEnv() {
  const p = path.join(ROOT, ".env.local");
  if (!fs.existsSync(p)) return;
  for (const line of fs.readFileSync(p, "utf8").split("\n")) {
    const i = line.indexOf("=");
    if (i < 0) continue;
    const k = line.slice(0, i).trim();
    const v = line.slice(i + 1).trim().replace(/^["']|["']$/g, "");
    if (!(k in process.env)) process.env[k] = v;
  }
}
loadEnv();
const ANTHROPIC_KEY = process.env.ANTHROPIC_API_KEY;

// ─── flatten / unflatten (clés pointées) ────────────────────────────────────
function flatten(obj, prefix = "", out = {}) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) flatten(v, key, out);
    else out[key] = v;
  }
  return out;
}
function setDeep(obj, dottedKey, value) {
  const parts = dottedKey.split(".");
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    cur[parts[i]] = cur[parts[i]] ?? {};
    cur = cur[parts[i]];
  }
  cur[parts[parts.length - 1]] = value;
}

// ─── hash stable (djb2) ─────────────────────────────────────────────────────
function hash(str) {
  let h = 5381;
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

function readJson(p, fallback) {
  try {
    return JSON.parse(fs.readFileSync(p, "utf8"));
  } catch {
    return fallback;
  }
}

// ─── appel modèle (TSV) ─────────────────────────────────────────────────────
function buildPrompt(entries, locale) {
  const lang = LANG_NAMES[locale];
  // entries: [{key, value}]. On envoie clé + valeur, on ne traduit QUE la valeur.
  const lines = entries.map((e) => `${e.key}\t${e.value.replace(/\n/g, "\\n")}`).join("\n");
  return `You are a professional game localizer for "Armies of Legends", a dark-fantasy fantasy card game UI. Translate the VALUES below from French into idiomatic ${lang}.

You receive one entry per line: a key, a TAB, then the French value. Rules:
- Translate ONLY the value. Never translate or alter the key.
- Preserve EXACTLY every placeholder like {name}, {count}, {n} and any ICU syntax (plural/select blocks, #). Do not translate text inside {…}.
- Keep the literal sequence \\n (backslash + n) intact where present — it marks a line break.
- Keep it concise; this is UI chrome (buttons, labels, menus).
- Keys under vocab.races_forms.* / vocab.factions_forms.* / vocab.alliances_forms.* are GRAMMATICAL SURFACE FORMS of one same noun: "def" = singular with definite article, "bare" = singular with no article, "de" = genitive/"of the" form, "pl" = plural. Keep them mutually consistent and correctly inflected for the target language. If the language has no articles or no case marking, the forms may legitimately be identical.
- CRITICAL: the {race}, {faction}, {alliance} and {alignment} placeholders ALREADY CONTAIN their own article/determiner (French "le Démon", English "the Demon"). NEVER write an article directly before such a placeholder — write "Adds {race} to your hand", never "Adds the {race} to your hand".
- GLOSSARY (hierarchy, since 2026-12-28) — the game groups cards on two levels. The TOP level is called « alliance » in French (ten of them, e.g. « Les Royaumes Libres »); the level BELOW it is called « faction » (e.g. « Le Royaume du Nord »). Translate these two words EXACTLY and consistently, never swapping them: « alliance » → English "Alliance", Spanish "Alianza", German "Bündnis", Italian "Alleanza", Portuguese "Aliança", Japanese "同盟", Simplified Chinese "联盟", Russian "Альянс", Arabic "التحالف", Korean "동맹", Traditional Chinese "聯盟", Turkish "İttifak", Polish "Przymierze" ; « faction » → English "Faction", Spanish "Facción", German "Fraktion", Italian "Fazione", Portuguese "Facção", Japanese "陣営", Simplified Chinese "阵营", Russian "Фракция", Arabic "الفصيل", Korean "진영", Traditional Chinese "陣營", Turkish "Hizip", Polish "Frakcja". Inflect them as the sentence requires. Do NOT use the word for "clan" for either of these two levels. A THIRD, lower level exists since 2026-12-28 and IS called « clan » in French (ten clans per faction, e.g. « Tianheng », purely narrative): translate « clan » EXACTLY as English "Clan", Spanish "Clan", German "Clan", Italian "Clan", Portuguese "Clã", Japanese "氏族", Simplified Chinese "氏族", Russian "Клан", Arabic "العشيرة", Korean "클랜", Traditional Chinese "氏族", Turkish "Klan", Polish "Klan" — never as the word used for « faction ». Clan NAMES themselves (Tianheng, Hrafnvik…) are proper nouns and are never translated. The abilities « Fierté de la faction X » and « Appel de la faction X » are named after the faction level (English "Faction Pride X", "Faction Call X").
- GLOSSARY — the card type called « action » in French (formerly « sort ») is translated EXACTLY as: English "Action", Spanish "Acción", German "Aktion", Italian "Azione", Portuguese "Ação", Japanese "アクション", Simplified Chinese "行动" (with the plural/inflection the language requires). Never render this card type as "spell", "hechizo", "Zauber", "incantesimo", "feitiço", "呪文" or "法术". Playing one is "to play an action" (never "cast"). Inside running text use the language's normal capitalisation (lower case in English, Spanish, Italian, Portuguese; German capitalises nouns); capitalise only at the start of a sentence or a standalone label.
- GLOSSARY — the card type called « objet » in French (an equippable card) is translated EXACTLY as: English "Item", Spanish "Objeto", German "Gegenstand", Italian "Oggetto", Portuguese "Objeto", Japanese "アイテム", Simplified Chinese "物品". Never "object"/"Objekt"/"オブジェクト" for it. Same capitalisation rule as for « action »: lower case in running text (except German nouns).
- GLOSSARY — the action ability called « Entrave » (label « Entrave X ») keeps its established name EXACTLY: English "Shackle", Spanish "Entorpecimiento", German "Fesselung", Italian "Intralcio", Portuguese "Entrave", Japanese "束縛", Simplified Chinese "束缚" (followed by " X", no space before X in Japanese and Chinese). Never rename it.
- GLOSSARY — the creature ability « Neutralisation » (it silences a chosen ability on enemy units while its carrier is in play) is named EXACTLY: English "Neutralize", Spanish "Neutralización", German "Neutralisierung", Italian "Neutralizzazione", Portuguese "Neutralização", Japanese "無力化", Simplified Chinese "中和"; the verb « neutraliser » follows the same root.
- GLOSSARY — the additional cost « Repli » (label « Repli {n} »: put cards from your hand back on top of your deck) keeps its established name EXACTLY: English "Retreat", Spanish "Repliegue", German "Rückzug", Italian "Ripiego", Portuguese "Recolocação", Japanese "リプレイス", Simplified Chinese "回置". Never rename it (never "Fallback").
- GLOSSARY — the creature ability « Apprentissage » (label « Apprentissage X »: the creature memorizes an action from your hand and can play it without mana) is named EXACTLY: English "Learning", Spanish "Aprendizaje", German "Lehre", Italian "Apprendistato", Portuguese "Aprendizado", Japanese "習得", Simplified Chinese "修习" (followed by " X" in the label). Never "Apprenticeship".
- GLOSSARY (Russian / Arabic) — the same established terms are: « action » → Russian "Действие", Arabic "إجراء" ; « objet » → "Предмет", "غرض" ; « Entrave » → "Оковы", "تقييد" ; « Neutralisation » → "Нейтрализация", "تحييد" ; « Repli » → "Отступление", "تراجع" ; « Apprentissage » → "Обучение", "تعلّم". In Arabic always write numbers with Western digits (0-9) and keep X, Y, +X/+Y and every {placeholder} in Latin characters exactly as given.
- GLOSSARY (Korean / Traditional Chinese / Turkish / Polish) — the same established terms are: « action » → Korean "액션", Traditional Chinese "行動", Turkish "Aksiyon", Polish "Akcja" ; « objet » → "아이템", "物品", "Eşya", "Przedmiot" ; « Entrave » → "속박", "束縛", "Pranga", "Pęta" ; « Neutralisation » → "무력화", "中和", "Etkisizleştirme", "Neutralizacja" ; « Repli » → "후퇴", "回置", "Geri Çekilme", "Odwrót" ; « Apprentissage » → "습득", "修習", "Öğrenme", "Nauka". Traditional Chinese must use Traditional characters and Taiwan vocabulary throughout, never Simplified.
- GAME NAME — "Armies of Legends" stays untranslated in every Latin-script language (Turkish and Polish included). It is written 伝説の軍団 in Japanese, 传奇军团 in Simplified Chinese, 傳奇軍團 in Traditional Chinese, 전설의 군단 in Korean, Армии Легенд in Russian (uninflected, inside «…» when it sits in a sentence) and جيوش الأساطير in Arabic.
- Keys under vocab.markers.* are generic FALLBACK fragments substituted INSIDE a sentence in place of a concrete noun. Translate them so they remain grammatical in that slot; keep them the same part of speech as the French.

OUTPUT FORMAT — follow exactly:
- Output ONE line per entry, same order, nothing else (no header, no commentary, no code fences).
- Each line = the key, a single TAB (U+0009), then the translated value.
- Do NOT wrap fields in quotes. Never put a TAB inside a value.

Entries:
${lines}`;
}

function parseTsv(text) {
  const out = new Map();
  for (const line of text.split("\n")) {
    const i = line.indexOf("\t");
    if (i < 0) continue;
    const key = line.slice(0, i).trim();
    const value = line.slice(i + 1).replace(/\\n/g, "\n");
    if (key) out.set(key, value);
  }
  return out;
}

async function translateBatch(entries, locale) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": ANTHROPIC_KEY,
        "anthropic-version": "2023-06-01",
        "anthropic-beta": "server-side-fallback-2026-07-01",
      },
      body: JSON.stringify({ model: MODEL, max_tokens: 8000, output_config: { effort: "low" }, fallbacks: "default", messages: [{ role: "user", content: buildPrompt(entries, locale) }] }),
    });
    const data = await res.json();
    if (res.status === 529 || data.error?.type === "overloaded_error") {
      await new Promise((r) => setTimeout(r, 2500 * (attempt + 1)));
      continue;
    }
    if (!res.ok) throw new Error(data.error?.message || `Anthropic ${res.status}`);
    if (data.stop_reason === "refusal") throw new Error(`Anthropic refusal (${data.stop_details?.category ?? "unknown"})`);
    const text = data.content?.find((b) => b.type === "text")?.text || "";
    const map = parseTsv(text);
    if (map.size === 0) throw new Error("aucune ligne TSV parsée");
    return map;
  }
  throw new Error("overloaded after retries");
}

// Scinde en cas d'échec pour isoler une entrée fautive (garde le reste).
async function translateWithSplit(entries, locale) {
  try {
    return await translateBatch(entries, locale);
  } catch (err) {
    if (entries.length <= 1) {
      console.error(`  clé ${entries[0]?.key} ÉCHEC (skip): ${err.message}`);
      return new Map();
    }
    const mid = Math.ceil(entries.length / 2);
    const a = await translateWithSplit(entries.slice(0, mid), locale);
    const b = await translateWithSplit(entries.slice(mid), locale);
    return new Map([...a, ...b]);
  }
}

// ─── main ───────────────────────────────────────────────────────────────────
async function main() {
  if (!ANTHROPIC_KEY) throw new Error("ANTHROPIC_API_KEY manquant (.env.local)");
  const source = readJson(path.join(MESSAGES_DIR, `${SOURCE_LOCALE}.json`), null);
  if (!source) throw new Error("messages/fr.json introuvable ou invalide");
  const flatSource = flatten(source);
  const srcKeys = Object.keys(flatSource);
  console.log(`Source fr.json : ${srcKeys.length} clés | cibles: ${targets.join(",")} | batch=${BATCH}${FORCE ? " | FORCE" : ""}`);

  const hashes = FORCE ? {} : readJson(HASH_FILE, {});

  for (const locale of targets) {
    const outPath = path.join(MESSAGES_DIR, `${locale}.json`);
    const existing = readJson(outPath, {});
    const flatExisting = flatten(existing);
    const overrides = flatten(readJson(path.join(MESSAGES_DIR, `${locale}.overrides.json`), {}));

    // Clés à (re)traduire : manquantes, ou dont le hash FR a changé.
    const hkey = (k) => `${locale}:${k}`;
    const todo = srcKeys.filter((k) => {
      if (overrides[k] !== undefined) return false; // surcharge manuelle → jamais
      if (typeof flatSource[k] !== "string") return false;
      if (KEYS) return KEYS.has(k);
      if (flatExisting[k] === undefined) return true;
      if (MISSING_ONLY) return false;
      return hashes[hkey(k)] !== hash(String(flatSource[k]));
    });
    console.log(`\n[${locale}] à traduire: ${todo.length}`);

    const result = {};
    // Repart de l'existant (clés inchangées conservées).
    for (const k of srcKeys) {
      if (typeof flatSource[k] === "string" && flatExisting[k] !== undefined) result[k] = flatExisting[k];
    }

    for (let i = 0; i < todo.length; i += BATCH) {
      const slice = todo.slice(i, i + BATCH).map((k) => ({ key: k, value: String(flatSource[k]) }));
      const map = await translateWithSplit(slice, locale);
      for (const { key } of slice) {
        const v = map.get(key);
        if (v !== undefined) {
          result[key] = v;
          hashes[hkey(key)] = hash(String(flatSource[key]));
        }
      }
      process.stdout.write(`  ${Math.min(i + BATCH, todo.length)}/${todo.length}\r`);
    }

    // Fusionne : traductions puis surcharges manuelles (priorité finale).
    const merged = {};
    for (const [k, v] of Object.entries(result)) setDeep(merged, k, v);
    for (const [k, v] of Object.entries(overrides)) setDeep(merged, k, v);
    fs.writeFileSync(outPath, JSON.stringify(merged, null, 2) + "\n");
    console.log(`\n[${locale}] écrit → ${outPath}`);
  }

  // Relu juste avant d'écrire : plusieurs langues lancées en parallèle (un
  // processus par langue) ne s'écrasent pas leurs empreintes.
  const aJour = FORCE ? {} : readJson(HASH_FILE, {});
  fs.writeFileSync(HASH_FILE, JSON.stringify({ ...aJour, ...hashes }, null, 2) + "\n");
  console.log("\n✅ Terminé. Hashes mis à jour.");
}

main().catch((e) => {
  console.error("FATAL:", e.message);
  process.exit(1);
});
