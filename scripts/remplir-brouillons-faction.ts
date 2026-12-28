// REMPLIR LES BROUILLONS VIDES d'une faction : leur donner des capacités, et rien
// d'autre. Nom, image, ambiance, race, coût et statut ne sont jamais écrits ;
// ATK/PV suivent le barème. Deux temps, pour relire avant d'écrire :
//
//   npx vite-node --config vitest.config.ts scripts/remplir-brouillons-faction.ts plan "Les Premiers Géants" /chemin/plan.json [seed]
//     → tire les capacités (règles de « Compléter une faction »), demande à Claude
//       de les rapprocher du nom et de l'image, vérifie, écrit le PLAN. Rien en base.
//   npx vite-node --config vitest.config.ts scripts/remplir-brouillons-faction.ts appliquer /chemin/plan.json
//     → écrit le plan en base (brouillons encore vides seulement) et garde
//       l'état d'avant dans /chemin/plan.sauvegarde.json.
import { readFileSync, writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { remplissageDuFaction, type BrouillonVide } from "@/lib/card-forge/complement-faction";
import { echanger, estMorte, reaffecter, signatureDe, tirerRemplissage, tiragesPermis } from "@/lib/card-forge/remplir-brouillons";
import { cartepourConcept, mecaniques } from "@/lib/card-forge/assisted-pipeline";
import { champsCarte, type BalancedCard } from "@/lib/card-engine/brief-generator";
import { deriveCapabilities } from "@/lib/game/capability-adapter";
import { sanitizeComposed } from "@/lib/cards/composedCapabilities";
import type { Capability, Card } from "@/lib/game/types";

for (const l of readFileSync(".env.local", "utf8").split("\n")) {
  const m = l.match(/^([A-Z_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

/** Champs écrits sur un brouillon — la liste entière. `capabilities` s'y ajoute à l'écriture. */
const CHAMPS = ["attack", "health", "keywords", "keyword_instances", "spell_keywords", "spell_effects",
  "life_cost", "discard_cost", "sacrifice_cost", "exile_cost", "topdeck_cost"] as const;

interface LignePlan {
  id: number; name: string; type: string; mana: number; race: string | null;
  avant: { attack: number | null; health: number | null };
  patch: Record<string, unknown>; composes: Capability[];
  mecaniques: string[]; ratio: number; origine: string;
}
interface Plan { faction: string; alliance: string; seed: number; cree: string; avertissements: string[]; cartes: LignePlan[] }

async function claude(system: string, user: string): Promise<Record<string, unknown>> {
  let derniere = "Erreur inconnue";
  for (let essai = 0; essai < 3; essai++) {
    try {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json", "x-api-key": process.env.ANTHROPIC_API_KEY!,
          "anthropic-version": "2023-06-01", "anthropic-beta": "server-side-fallback-2026-07-01",
        },
        body: JSON.stringify({
          model: "claude-sonnet-5-5", max_tokens: 8000, output_config: { effort: "medium" }, fallbacks: "default",
          system, messages: [{ role: "user", content: user }],
        }),
      });
      const data = await res.json();
      if (res.status === 529 || data?.error?.type === "overloaded_error") { derniere = "API surchargée"; await new Promise((r) => setTimeout(r, 2000 * (essai + 1))); continue; }
      if (!res.ok) throw new Error(data?.error?.message ?? `Erreur ${res.status}`);
      const texte: string = (data.content ?? []).filter((c: { type: string }) => c.type === "text").map((c: { text: string }) => c.text).join("");
      const debut = texte.indexOf("{"), fin = texte.lastIndexOf("}");
      if (debut < 0 || fin < debut) { derniere = "Réponse illisible"; continue; }
      return JSON.parse(texte.slice(debut, fin + 1));
    } catch (e) { derniere = e instanceof Error ? e.message : String(e); }
  }
  throw new Error(derniere);
}

const SYSTEME = `Tu aides l'auteur d'un jeu de cartes de fantasy. Des cartes existent déjà avec leur nom, leur illustration et leur texte d'ambiance ; il leur manque leurs capacités. Tu ne modifies ni les noms ni les images : tu juges seulement quelle mécanique colle le mieux à ce que la carte montre et s'appelle. Réponds par un objet JSON seul, sans commentaire.`;
const fiche = (v: BrouillonVide) => ({
  nom: v.name, race: v.race ?? undefined, ambiance: v.flavor_text ?? undefined,
  image: (v.illustration_prompt ?? "").slice(0, 350), ...(v.effect_text ? { intention: v.effect_text } : {}),
});

async function planifier(faction: string, sortie: string, seed: number) {
  const r = await remplissageDuFaction(admin, faction);
  if ("error" in r) throw new Error(r.error);
  const plan: Plan = { faction, alliance: r.alliance, seed, cree: new Date().toISOString(), avertissements: [], cartes: [] };
  for (const { brief, resume, vides } of r.lots) {
    console.log(`\n=== ${brief.title} — ${vides.length} brouillons vides (cartes dotées de la faction : ${resume.dotees}, du type : ${resume.doteesDuType}, modèle de la faction : ${resume.modeleCapacites ? "oui" : "non, profil de la forge"})`);
    const signatures = brief.modele?.signatures ?? [];
    const tirage = tirerRemplissage(brief, seed);
    plan.avertissements.push(...tirage.plan.warnings.map((w) => `${resume.type} — ${w}`));
    let cartes = tirage.cartes;
    const origine = cartes.map(() => "tirage");

    // 1. Réaffectation entre brouillons de même coût.
    const libres = cartes.map((_, i) => i).filter((i) => tiragesPermis(cartes, i).length > 1);
    if (libres.length) {
      const rep = await claude(SYSTEME, `Voici des cartes (« brouillons ») et des jeux de capacités (« tirages »). Chaque brouillon doit recevoir UN tirage, chaque tirage sert UNE fois, et un brouillon ne peut prendre qu'un tirage de sa liste « permis ». Répartis-les pour que la mécanique de chaque carte colle au mieux à son nom et à son image (une carte qui montre un archer tire, un guérisseur soigne, un colosse encaisse…). Si rien ne départage, laisse au brouillon le tirage de même numéro.

BROUILLONS
${JSON.stringify(libres.map((i) => ({ i, cout: cartes[i].plan.mana, ...fiche(vides[i]), permis: tiragesPermis(cartes, i) })))}

TIRAGES
${JSON.stringify(libres.map((j) => ({ j, cout: cartes[j].plan.mana, mecaniques: mecaniques(cartes[j]) })))}

Réponds : {"affectation":[{"i":<brouillon>,"j":<tirage>}, …]} — une entrée par brouillon.`);
      const choix: Record<number, number> = {};
      for (const a of Array.isArray(rep.affectation) ? rep.affectation as { i?: unknown; j?: unknown }[] : []) {
        if (Number.isInteger(a?.i) && Number.isInteger(a?.j)) choix[a.i as number] = a.j as number;
      }
      const res = reaffecter(cartes, choix, signatures);
      res.cartes.forEach((b, i) => { if (b !== cartes[i]) origine[i] = "réaffectée"; });
      if (res.refuses.length) plan.avertissements.push(`${resume.type} — réaffectation refusée aux coûts ${res.refuses.join(", ")} (tirage d'origine gardé).`);
      cartes = res.cartes;
    }

    // 2. Échange d'une capacité de complément (Unités).
    const concepts = cartes.map((b) => cartepourConcept(b));
    const echangeablesIdx = cartes.map((_, i) => i).filter((i) => concepts[i].echangeables.length && concepts[i].candidats.length);
    if (echangeablesIdx.length) {
      const rep = await claude(SYSTEME, `Chaque carte ci-dessous a ses capacités. Pour certaines, UNE capacité (« echangeables ») peut être remplacée par une de ses « candidats ». Ne propose un échange que si la capacité actuelle jure nettement avec le nom ou l'image et qu'un candidat colle franchement mieux ; dans le doute, ne change rien.

${JSON.stringify(echangeablesIdx.map((i) => ({ i, ...fiche(vides[i]), mecaniques: concepts[i].mechanics, echangeables: concepts[i].echangeables, candidats: concepts[i].candidats })))}

Réponds : {"echanges":[{"i":<carte>,"de":"<id échangeable>","vers":"<id candidat>","raison":"<courte>"}, …]} — liste vide si rien à changer.`);
      const echanges: Record<number, { de: string; vers: string }> = {};
      for (const e of Array.isArray(rep.echanges) ? rep.echanges as { i?: unknown; de?: unknown; vers?: unknown }[] : []) {
        if (Number.isInteger(e?.i) && typeof e.de === "string" && typeof e.vers === "string") echanges[e.i as number] = { de: e.de, vers: e.vers };
      }
      const res = echanger(cartes, echanges, signatures);
      for (const i of res.faits) origine[i] = origine[i] === "tirage" ? "échangée" : `${origine[i]} + échangée`;
      cartes = res.cartes;
    }

    // Contrôle final : aucune carte morte, aucun doublon dans le lot ni face à la faction.
    const vues = new Set(signatures);
    cartes.forEach((b: BalancedCard, i) => {
      const v = vides[i];
      if (b.plan.mana !== v.mana_cost || b.plan.race !== v.race) throw new Error(`Carte ${v.id} : coût ou race modifiés, arrêt.`);
      if (estMorte(b)) plan.avertissements.push(`${v.id} ${v.name} : aucune capacité ne tient à ce coût.`);
      const s = signatureDe(b);
      if (vues.has(s)) plan.avertissements.push(`${v.id} ${v.name} : mêmes capacités qu'une autre carte de la faction au même coût.`);
      vues.add(s);
      const champs = champsCarte(b) as Record<string, unknown>;
      const m = mecaniques(b);
      plan.cartes.push({
        id: v.id, name: v.name, type: resume.type, mana: v.mana_cost, race: v.race,
        avant: { attack: v.attack, health: v.health },
        patch: Object.fromEntries(CHAMPS.map((k) => [k, champs[k] ?? null])), composes: b.composes,
        mecaniques: m, ratio: Math.round(b.score.ratio * 100), origine: origine[i],
      });
      const stats = resume.type === "Unité" ? `${v.attack}/${v.health} → ${b.attack}/${b.health}` : "—";
      console.log(`${v.id} | ${v.mana_cost} | ${v.name} | ${v.race ?? "—"} | ${stats} | ${Math.round(b.score.ratio * 100)} % | ${origine[i]} | ${m.map((x) => x.split(" : ")[0]).join(" ‖ ")}`);
    });
  }
  writeFileSync(sortie, JSON.stringify(plan, null, 2));
  console.log(`\n${plan.cartes.length} cartes planifiées → ${sortie}`);
  for (const w of plan.avertissements) console.log("⚠", w);
}

async function appliquer(fichier: string) {
  const plan = JSON.parse(readFileSync(fichier, "utf8")) as Plan;
  const sauvegarde: Record<string, unknown>[] = [];
  let ecrites = 0;
  const sautees: string[] = [];
  for (const l of plan.cartes) {
    const { data: avant, error } = await admin.from("cards")
      .select(`id, name, status, card_type, mana_cost, effect_text, capabilities, convocation_token_id, convocation_tokens, lycanthropie_token_id, entraide_race, ${CHAMPS.join(", ")}`)
      .eq("id", l.id).single();
    if (error || !avant) { sautees.push(`${l.id} : illisible (${error?.message ?? "absente"})`); continue; }
    const a = avant as unknown as Record<string, unknown> & { capabilities: unknown[] | null };
    // Le plan vaut pour le brouillon tel qu'il était : s'il a bougé depuis, on n'y touche pas.
    if (a.status !== "draft" || (a.capabilities?.length ?? 0) > 0 || a.name !== l.name || a.mana_cost !== l.mana) {
      sautees.push(`${l.id} ${l.name} : n'est plus un brouillon vide identique au plan`); continue;
    }
    sauvegarde.push(a);
    const patch: Record<string, unknown> = { ...l.patch };
    patch.capabilities = [...deriveCapabilities({ ...a, ...patch } as unknown as Card), ...sanitizeComposed(l.composes)];
    if (!(patch.capabilities as unknown[]).length) { sautees.push(`${l.id} ${l.name} : aucune capacité dérivée`); sauvegarde.pop(); continue; }
    const { error: e2, data: ok } = await admin.from("cards").update(patch).eq("id", l.id).eq("status", "draft").select("id");
    if (e2 || !ok?.length) { sautees.push(`${l.id} ${l.name} : écriture refusée (${e2?.message ?? "aucune ligne"})`); sauvegarde.pop(); continue; }
    ecrites++;
  }
  const fSauvegarde = fichier.replace(/\.json$/, "") + ".sauvegarde.json";
  writeFileSync(fSauvegarde, JSON.stringify(sauvegarde, null, 2));
  console.log(`${ecrites} cartes écrites sur ${plan.cartes.length} ; état d'avant → ${fSauvegarde}`);
  for (const s of sautees) console.log("⚠ sautée —", s);
}

(async () => {
  const [mode, a, b, seed = "1"] = process.argv.slice(2);
  if (mode === "plan" && a && b) await planifier(a, b, Number(seed));
  else if (mode === "appliquer" && a) await appliquer(a);
  else { console.error("Usage : plan \"<faction>\" <plan.json> [seed] | appliquer <plan.json>"); process.exit(1); }
})().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
