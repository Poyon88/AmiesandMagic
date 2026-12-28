// Mesure l'ORDINATEUR DU MODE SOLO (bot équitable, src/lib/solo) : une variante
// de poids contre une référence, toutes deux jouées par `coupsSolo` — donc sur
// des vues déterminisées, comme face à un joueur. Decks mono-faction tirés au
// hasard, chaque tirage joué deux fois, sièges échangés. Affiche aussi le temps
// de réflexion par décision de la variante.
// Usage : npx vite-node --config vitest.config.ts scripts/sim/run-solo.ts <catalogue.json> [paires] [json de poids] [graine] [json de poids de la référence]
//   défauts : variante = POIDS_SOLO (anticipation), référence = POIDS_DEFAUT (un coup d'avance)
import { POIDS_DEFAUT, type Poids } from "@/lib/sim/heuristic-bot";
import { seededRand } from "@/lib/sim/random-bot";
import { simulerPartie, type Politique } from "@/lib/sim/simulate";
import { POIDS_SOLO, coupsSolo } from "@/lib/solo/politique-solo";
import { chargerCatalogue, silence } from "./catalogue";

const [, , fichier, nArg, poidsArg, graineArg, referenceArg] = process.argv;
const PAIRES = Number(nArg ?? 10);
const variante: Poids = { ...POIDS_SOLO, ...(poidsArg ? JSON.parse(poidsArg) : {}) };
const reference: Poids = { ...POIDS_DEFAUT, ...(referenceArg ? JSON.parse(referenceArg) : {}) };
const { deck, pools } = chargerCatalogue(fichier);
let ms = 0, decisions = 0, pire = 0;
const politique = (poids: Poids, chrono: boolean): Politique => (s, r) => {
  const qui = s.phase === "mulligan"
    ? s.players[s.mulliganReady[0] ? 1 : 0].id
    : s.pendingTriggers?.[0]?.controllerId ?? s.players[s.currentPlayerIndex].id;
  const t0 = performance.now();
  const coups = coupsSolo(s, qui, Math.floor(r() * 2 ** 31), { poids });
  if (chrono && s.phase === "playing") { const d = performance.now() - t0; ms += d; decisions++; pire = Math.max(pire, d); }
  return coups;
};
const nouveau = politique(variante, true), ancien = politique(reference, false);
const rand = seededRand(Number(graineArg ?? 2026));

const retablir = silence();
const t0 = Date.now();
let gains = 0, finies = 0, tours = 0, incidents = 0;
const fins: Record<string, number> = {};
for (let i = 0; i < PAIRES; i++) {
  const a = deck(rand), b = deck(rand);
  for (const siege of [0, 1] as const) {
    const r = simulerPartie(a, b, 9000 + i, pools, siege === 0 ? [nouveau, ancien] : [ancien, nouveau]);
    fins[r.fin] = (fins[r.fin] ?? 0) + 1;
    incidents += r.incidents.filter((x) => x.kind !== "refus").length;
    if (r.fin === "victoire") { finies++; tours += r.tours; if (r.winner === siege) gains++; }
  }
}
retablir();
const s = (Date.now() - t0) / 1000;
const p = gains / Math.max(1, finies);
const marge = 1.96 * Math.sqrt((p * (1 - p)) / Math.max(1, finies));
console.log(`${2 * PAIRES} parties en ${s.toFixed(0)} s — fins :`, fins);
console.log(`Victoires de la variante : ${gains} / ${finies} = ${(100 * p).toFixed(1)} % (± ${(100 * marge).toFixed(1)}), ${(tours / Math.max(1, finies)).toFixed(1)} tours en moyenne, incidents ${incidents}`);
console.log(`Réflexion de la variante : ${(ms / Math.max(1, decisions)).toFixed(0)} ms par décision en moyenne, ${pire.toFixed(0)} ms au pire, ${decisions} décisions`);
