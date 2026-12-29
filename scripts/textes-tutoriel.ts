// Recopie les textes du tutoriel (source : src/lib/tutoriel) dans
// messages/fr.json, sous `lecons`. À relancer après toute retouche d'une
// leçon, puis : node scripts/translate-messages.mjs --missing-only
// (ou sans --missing-only pour retraduire les textes modifiés).
import { readFileSync, writeFileSync } from "node:fs";
import { catalogueTutoriel } from "../src/lib/tutoriel/catalogue";

const chemin = "messages/fr.json";
const brut = readFileSync(chemin, "utf8");
const fr = JSON.parse(brut) as Record<string, unknown>;
fr.lecons = catalogueTutoriel();
writeFileSync(chemin, JSON.stringify(fr, null, 2) + (brut.endsWith("\n") ? "\n" : ""));
const compter = (n: unknown): number => (typeof n === "string" ? 1 : Object.values(n as object).reduce((s: number, v) => s + compter(v), 0));
console.log(`messages/fr.json : ${compter(fr.lecons)} textes du tutoriel sous « lecons ».`);
