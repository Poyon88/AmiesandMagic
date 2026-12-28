// Aperçu À BLANC du complément d'une faction : lit les cartes, calcule les briefs,
// tire et équilibre le lot. N'écrit rien, n'appelle aucun modèle.
//   npx vite-node --config vitest.config.ts scripts/apercu-complement-faction.ts "Les Hordes des Steppes" [seed]
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { complementDuFaction } from "@/lib/card-forge/complement-faction";
import { bornesEquilibrage, equilibrer, planBatch, seededRng } from "@/lib/card-engine/brief-generator";
import { mecaniques } from "@/lib/card-forge/assisted-pipeline";
import { getBareme } from "@/lib/card-engine/bareme";

for (const l of readFileSync(".env.local", "utf8").split("\n")) {
  const m = l.match(/^([A-Z_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
const [faction, seed = "1"] = process.argv.slice(2);
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

(async () => {
  const r = await complementDuFaction(admin, faction);
  if ("error" in r) { console.error(r.error); process.exit(1); }
  for (const { brief, resume } of r.lots) {
    console.log(`\n=== ${brief.title} — ${resume.aCreer} cartes (dotées : ${resume.dotees}, du type : ${resume.doteesDuType}, modèle : ${resume.modeleCapacites})`);
    console.log("courbe", JSON.stringify(brief.manaCurve), "| quotas", brief.abilities.map((a) => `${a.id} ${a.pct.toFixed(1)}`).join(", "));
    console.log("modèle", JSON.stringify(brief.modele));
    if (resume.nonGenerables.length) console.log("non générables", resume.nonGenerables.join(", "));
    const plan = planBatch(brief, seededRng(Number(seed)));
    for (const w of plan.warnings) console.log("⚠", w);
    for (const c of plan.cards.sort((a, b) => a.mana - b.mana)) {
      const b = equilibrer(c, getBareme(), bornesEquilibrage(brief, c));
      if (!mecaniques(b).length) console.log("⚠ SANS CAPACITÉ", c.mana, c.race, c.abilities.join("+"));
      console.log(`${b.plan.mana} | ${c.race ?? "—"} | ${c.gender} | ${b.attack ?? "-"}/${b.health ?? "-"} | ${(b.score.ratio * 100).toFixed(0)} % | ${mecaniques(b).map((m) => m.slice(0, 95)).join(" ‖ ")}`);
    }
  }
})();
