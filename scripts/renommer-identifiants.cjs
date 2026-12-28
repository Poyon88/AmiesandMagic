#!/usr/bin/env node
/* Renommage d'identifiants par l'AST TypeScript.
 *
 *   node scripts/renommer-identifiants.cjs <de> <vers> [--dry] fichiers...  (depuis la racine du dépôt)
 *   ex. node scripts/renommer-identifiants.cjs clan faction $(git ls-files "*.ts" "*.tsx")
 *
 * - identifiants du code            : toutes les occurrences sont renommées ;
 * - littéraux « clé » (sans prose)  : renommés (colonnes, clés JSON, routes, clés i18n) ;
 * - littéraux de PROSE et texte JSX : seules les occurrences prises dans un
 *   identifiant ou un gabarit ({faction}, user_faction_unlocks) sont renommées ;
 *   le mot isolé est du vocabulaire d'écran et ne bouge pas ;
 * - commentaires                    : prose dans l'ANCIEN vocabulaire, convertie.
 */
const path = require("path");
const fs = require("fs");
const ts = require(path.join(process.cwd(), "node_modules/typescript"));

const args = process.argv.slice(2);
const DRY = args.includes("--dry");
const [FROM, TO, ...rest] = args.filter((a) => !a.startsWith("--"));
const files = rest;

const L = "A-Za-zÀ-ÿ";
function casePreserve(src, to) {
  if (src === src.toUpperCase()) return to.toUpperCase();
  if (src[0] === src[0].toUpperCase()) return to[0].toUpperCase() + to.slice(1);
  return to;
}
const ANY = new RegExp(FROM, "gi");
const renameAll = (s) => s.replace(ANY, (m) => casePreserve(m, TO));

// Mot ISOLÉ (ni lettre, ni chiffre, ni _ autour), pluriel éventuel.
const STANDALONE = new RegExp(`(?<![${L}0-9_])(${FROM})(s?)(?![${L}0-9_])`, "gi");
const PROSE_HINT = new RegExp(
  `[àâäéèêëîïôöùûüçÀÉÈÊ’«»…]|(^|[\\s(«"'>])(de|la|le|les|une|un|des|du|cette|ce|ces|votre|vos|par|même|sans|pour|est|sont|ou|et|au|aux|en|sur|avec|ne|pas|que|qui|ton|ta|son|sa|ses|aucune?|toute?s?|tous|chaque|autres?|nom|seule?|the|of|this|its|your|a|an)\\s`, "i");

// Dans la prose : ne renommer que ce qui est manifestement un identifiant.
function renameEmbedded(s, journal) {
  // 1. occurrences collées à d'autres caractères d'identifiant
  let out = s.replace(new RegExp(`(?<=[${L}0-9_])${FROM}|${FROM}(?=[${L.replace("À-ÿ", "")}0-9_])`, "gi"), (m, off, str) => {
    // « factions » isolé : le « s » final n'en fait pas un identifiant
    const before = str[off - 1] || " ", after = str.slice(off + m.length);
    if (!new RegExp(`[${L}0-9_]`).test(before) && /^s(?![A-Za-z0-9_])/.test(after)) return m;
    return casePreserve(m, TO);
  });
  // 2. mot isolé mais dans un gabarit ou un chemin : {faction}, ${faction}, .faction, /factions/
  out = out.replace(STANDALONE, (m, w, pl, off, str) => {
    const b = str[off - 1] || "", b2 = str[off - 2] || "", a = str[off + m.length] || "";
    const cle = /[{$\/\[]/.test(b) || (b === "." && /[A-Za-z0-9_\]})]/.test(b2)) || /[}\]=]/.test(a) || (a === "/" ) || (a === "." && /[A-Za-z_]/.test(str[off + m.length + 1] || ""));
    if (cle) return casePreserve(w, TO) + pl;
    if (journal) journal.kept++;
    return m;
  });
  return out;
}

function renameLiteral(s, journal) {
  if (!ANY.test(s)) { ANY.lastIndex = 0; return s; }
  ANY.lastIndex = 0;
  const inner = s;
  if (PROSE_HINT.test(inner)) return renameEmbedded(s, journal);
  // Littéral « clé » : tout renommer, SAUF le mot isolé à majuscule (libellé d'écran).
  let risky = false;
  const out = s.replace(ANY, (m, off, str) => {
    const b = str[off - 1] || "", a = str.slice(off + m.length);
    const isole = !new RegExp(`[${L}0-9_]`).test(b) && !/^(s?)[A-Za-z0-9_]/.test(a.replace(/^s(?![A-Za-z0-9_])/, ""));
    const isoleStrict = !new RegExp(`[${L}0-9_]`).test(b) && /^(s)?(?![A-Za-z0-9_])/.test(a);
    if (isoleStrict && m[0] === m[0].toUpperCase()) { if (journal) journal.kept++; return m; } // « Faction », « FACTION »
    if (isoleStrict && /\s/.test(inner.trim())) risky = true;
    return casePreserve(m, TO);
  });
  if (risky && journal) journal.risky.push(s.slice(0, 160));
  return out;
}

// Commentaires : ancien vocabulaire (FROM = niveau concerné). Élisions françaises.
function renameComment(s) {
  if (FROM === "faction") {
    const rules = [
      [/de la faction(?![A-Za-z_])/g, "de l'alliance"], [/De la faction(?![A-Za-z_])/g, "De l'alliance"],
      [/à la faction(?![A-Za-z_])/g, "à l'alliance"],
      [/(?<![A-Za-zÀ-ÿ])la faction(?![A-Za-z_])/g, "l'alliance"], [/(?<![A-Za-zÀ-ÿ])La faction(?![A-Za-z_])/g, "L'alliance"],
      [/(?<![A-Za-zÀ-ÿ])sa faction(?![A-Za-z_])/g, "son alliance"], [/(?<![A-Za-zÀ-ÿ])Sa faction(?![A-Za-z_])/g, "Son alliance"],
      [/(?<![A-Za-zÀ-ÿ])ta faction(?![A-Za-z_])/g, "ton alliance"], [/(?<![A-Za-zÀ-ÿ])ma faction(?![A-Za-z_])/g, "mon alliance"],
      [/(?<![A-Za-zÀ-ÿ])de faction(?![A-Za-z_])/g, "d'alliance"], [/(?<![A-Za-zÀ-ÿ])de factions(?![A-Za-z_])/g, "d'alliances"],
      [/(?<![A-Za-zÀ-ÿ])que faction(?![A-Za-z_])/g, "qu'alliance"],
    ];
    for (const [a, b] of rules) s = s.replace(a, b);
  }
  if (FROM === "clan") {
    const pairs = [
      ["du même clan", "de la même faction"], ["le même clan", "la même faction"], ["un même clan", "une même faction"],
      ["du clan", "de la faction"], ["au clan", "à la faction"], ["le clan", "la faction"], ["Le clan", "La faction"],
      ["un seul clan", "une seule faction"], ["un autre clan", "une autre faction"], ["d'un clan", "d'une faction"],
      ["un clan", "une faction"], ["Un clan", "Une faction"], ["ce clan", "cette faction"], ["Ce clan", "Cette faction"],
      ["son clan", "sa faction"], ["ton clan", "ta faction"], ["aucun clan", "aucune faction"], ["quel clan", "quelle faction"],
      ["tous les clans", "toutes les factions"], ["nouveau clan", "nouvelle faction"], ["chaque clan", "chaque faction"],
    ];
    for (const [a, b] of pairs) s = s.replace(new RegExp(`(?<![A-Za-zÀ-ÿ])${a}(?![A-Za-zÀ-ÿ_])`, "g"), b);
  }
  return renameAll(s);
}

function kindFor(f) {
  if (f.endsWith(".tsx")) return ts.ScriptKind.TSX;
  if (f.endsWith(".ts")) return ts.ScriptKind.TS;
  if (f.endsWith(".jsx")) return ts.ScriptKind.JSX;
  return ts.ScriptKind.JS;
}

const SK = ts.SyntaxKind;
let changed = 0;
const report = [];
for (const f of files) {
  const text = fs.readFileSync(f, "utf8");
  if (!ANY.test(text)) { ANY.lastIndex = 0; continue; }
  ANY.lastIndex = 0;
  const sf = ts.createSourceFile(f, text, ts.ScriptTarget.Latest, true, kindFor(f));
  const spans = []; // [start, end, type]
  (function walk(n) {
    if (n.kind >= SK.FirstJSDocNode && n.kind <= SK.LastJSDocNode) return;
    const kids = n.getChildren(sf);
    if (kids.length === 0) {
      const start = n.getStart(sf), end = n.getEnd();
      if (end <= start) return;
      if (n.kind === SK.Identifier || n.kind === SK.PrivateIdentifier) spans.push([start, end, "id"]);
      else if (n.kind === SK.StringLiteral || n.kind === SK.NoSubstitutionTemplateLiteral || n.kind === SK.TemplateHead ||
        n.kind === SK.TemplateMiddle || n.kind === SK.TemplateTail || n.kind === SK.RegularExpressionLiteral) spans.push([start, end, "lit"]);
      else if (n.kind === SK.JsxText) spans.push([n.getFullStart(), end, "jsx"]);
      else spans.push([start, end, "tok"]);
      return;
    }
    for (const k of kids) walk(k);
  })(sf);
  spans.sort((a, b) => a[0] - b[0]);
  const journal = { kept: 0, risky: [] };
  let out = "", pos = 0;
  for (const [s, e, t] of spans) {
    if (s < pos) continue;
    out += renameComment(text.slice(pos, s)); // trivia : blancs et commentaires
    const seg = text.slice(s, e);
    out += t === "id" ? renameAll(seg) : t === "lit" ? renameLiteral(seg, journal) : t === "jsx" ? renameEmbedded(seg, journal) : seg;
    pos = e;
  }
  out += renameComment(text.slice(pos));
  if (out !== text) {
    changed++;
    if (!DRY) fs.writeFileSync(f, out);
  }
  if (journal.risky.length) report.push({ f, risky: journal.risky });
}
console.log(`${changed}/${files.length} fichiers modifiés${DRY ? " (essai)" : ""}`);
if (report.length) fs.writeFileSync(path.join(__dirname, `risky-${FROM}.json`), JSON.stringify(report, null, 1));
console.log(`littéraux à relire : ${report.reduce((n, r) => n + r.risky.length, 0)} → risky-${FROM}.json`);
