// VÉRIFICATEUR DU TUTORIEL — rejoue chaque leçon, pour chaque alliance, contre
// le catalogue RÉEL. Les leçons lisent leurs cartes en direct : un coût, des
// statistiques ou une capacité modifiés peuvent en fausser une sans prévenir.
// À lancer après tout changement de cartes ou de héros.
//
// Lecture seule. Usage : npm run tutoriel:verifier [-- <leçon>] [-- -v]
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { LECONS } from "@/lib/tutoriel/lecons";
import { MENTORS } from "@/lib/tutoriel/mentors";
import { rejouer } from "@/lib/tutoriel/rejeu";
import { chargerLecon, chargerViviers, type ViviersDeBase } from "@/lib/tutoriel/server";

for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });

const args = process.argv.slice(2);
const bavard = args.includes("-v");
const seule = args.find((a) => !a.startsWith("-"));
const dire = console.log;
console.log = console.warn = console.info = console.debug = () => {};

const cache = new Map<string, Promise<ViviersDeBase>>();
const viviers = (alliances: string[]) => {
  const cle = [...alliances].sort().join("|");
  if (!cache.has(cle)) cache.set(cle, chargerViviers(db, alliances));
  return cache.get(cle)!;
};

let defauts = 0;
for (const lecon of LECONS.filter((l) => !seule || l.id === seule)) {
  for (const alliance of Object.keys(MENTORS)) {
    let soucis: string[];
    let detail = "";
    try {
      const inst = await chargerLecon(db, lecon, "joueur", alliance, { viviers, sansDecor: true });
      soucis = rejouer(lecon, inst, "joueur");
      detail = Object.entries(inst.cartes).map(([r, c]) => `${r}=${c.name} (${c.mana_cost}·${c.attack ?? "-"}/${c.health ?? "-"})`).join(", ");
    } catch (e) {
      soucis = [e instanceof Error ? e.message : String(e)];
    }
    defauts += soucis.length;
    dire(`${soucis.length ? "✗" : "✓"} ${lecon.id.padEnd(18)} ${alliance}`);
    for (const s of soucis) dire(`    ${s}`);
    if (detail && (bavard || soucis.length)) dire(`    ${detail}`);
  }
}
dire(defauts ? `\n${defauts} anomalie(s).` : "\nToutes les leçons tiennent.");
process.exit(defauts ? 1 : 0);
