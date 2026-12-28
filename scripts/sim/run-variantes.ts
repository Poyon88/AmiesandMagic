// Mesure une VARIANTE de poids du bot heuristique contre le bot de référence,
// sur des decks mono-faction tirés au hasard. Chaque tirage de decks est joué
// deux fois, sièges échangés, pour que ni le deck ni le premier joueur ne
// faussent le résultat.
// Usage : npx vite-node --config vitest.config.ts scripts/sim/run-variantes.ts <catalogue.json> [paires] [json de poids] [graine] [json de poids de la référence]
import { POIDS_ANCIENS, POIDS_DEFAUT, coupsHeuristiques, type Poids } from "@/lib/sim/heuristic-bot";
import { seededRand } from "@/lib/sim/random-bot";
import { simulerPartie, type Politique } from "@/lib/sim/simulate";
import { chargerCatalogue, silence } from "./catalogue";

const [, , fichier, nArg, poidsArg, graineArg, referenceArg] = process.argv;
const PAIRES = Number(nArg ?? 50);
const variante: Poids = { ...POIDS_DEFAUT, ...(poidsArg ? JSON.parse(poidsArg) : {}) };
const { deck, pools } = chargerCatalogue(fichier);
const nouveau: Politique = (s, r) => coupsHeuristiques(s, r, variante);
// Adversaire de référence : l'ancien bot, ou (5e argument) des poids posés sur
// le réglage par défaut — pour mesurer une variante contre le bot ACTUEL.
const reference: Poids = referenceArg ? { ...POIDS_DEFAUT, ...JSON.parse(referenceArg) } : POIDS_ANCIENS;
const ancien: Politique = (s, r) => coupsHeuristiques(s, r, reference);
const rand = seededRand(Number(graineArg ?? 2026));

const retablir = silence();
const t0 = Date.now();
let gains = 0, finies = 0, tours = 0, incidents = 0;
const fins: Record<string, number> = {};
const details: string[] = [];
for (let i = 0; i < PAIRES; i++) {
  const a = deck(rand), b = deck(rand);
  for (const siege of [0, 1] as const) {
    const pol: [Politique, Politique] = siege === 0 ? [nouveau, ancien] : [ancien, nouveau];
    const r = simulerPartie(a, b, 9000 + i, pools, pol);
    fins[r.fin] = (fins[r.fin] ?? 0) + 1;
    incidents += r.incidents.filter((x) => x.kind !== "refus").length;
    if (r.fin === "victoire") { finies++; tours += r.tours; if (r.winner === siege) gains++; }
    else details.push(`paire ${i} siège ${siege} (${a.label} contre ${b.label}) : ${r.fin} au tour ${r.tours} — `
      + r.incidents.filter((x) => x.kind !== "refus").map((x) => `${x.kind} ${x.action} ${x.card ?? ""} ${x.detail}`.slice(0, 260)).join(" | "));
  }
}
retablir();
for (const d of details) console.log(d);
const s = (Date.now() - t0) / 1000;
const p = gains / Math.max(1, finies);
const marge = 1.96 * Math.sqrt((p * (1 - p)) / Math.max(1, finies));
console.log(`${2 * PAIRES} parties en ${s.toFixed(0)} s (${(s / (2 * PAIRES)).toFixed(2)} s/partie) — fins :`, fins);
console.log(`Victoires de la variante : ${gains} / ${finies} = ${(100 * p).toFixed(1)} % (± ${(100 * marge).toFixed(1)}), ${(tours / Math.max(1, finies)).toFixed(1)} tours en moyenne, incidents ${incidents}`);
