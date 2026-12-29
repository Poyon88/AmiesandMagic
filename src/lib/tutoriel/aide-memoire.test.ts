import { describe, expect, it } from "vitest";
import { keywordModeColor } from "@/lib/game/keyword-labels";
import type { KeywordMode } from "@/lib/game/types";
import { DECLENCHEURS, SIGNES } from "./aide-memoire";
import { LECONS } from "./lecons";

/** Tous les modes d'affichage du jeu. Typé `Record<KeywordMode, …>` : un mode
 *  ajouté au moteur fait échouer la COMPILATION tant qu'il n'est pas rangé ici. */
const MODES: Record<KeywordMode, "principal" | "variante"> = {
  entry: "principal", spell: "variante", death: "principal", tap: "principal", return: "principal", attack: "principal",
  end_of_turn: "principal", start_of_turn: "principal", draw: "principal", low_hp: "principal", wound: "principal", delay: "principal",
  end_of_turn_in_hand: "variante", start_of_turn_in_hand: "variante", end_of_turn_in_graveyard: "variante",
};

describe("aide-mémoire « Icônes et signes »", () => {
  it("couvre chaque déclencheur du jeu, plus le permanent", () => {
    const couverts = new Set(DECLENCHEURS.map((d) => d.mode));
    for (const [mode, rang] of Object.entries(MODES)) if (rang === "principal") expect(couverts.has(mode as KeywordMode), mode).toBe(true);
    expect(couverts.has(undefined)).toBe(true);
  });
  it("chaque déclencheur a une couleur à lui, le permanent reste blanc", () => {
    const couleurs = DECLENCHEURS.filter((d) => d.mode).map((d) => keywordModeColor(d.mode));
    expect(couleurs.every(Boolean)).toBe(true);
    expect(new Set(couleurs).size).toBe(couleurs.length);
    expect(keywordModeColor(undefined)).toBeNull();
  });
  it("les leçons « déclencheurs » et « signes » nomment chaque couleur et chaque signe", () => {
    const texte = (id: string) => LECONS.find((l) => l.id === id)!.etapes.map((e) => e.texte).join(" ").toLowerCase();
    const declencheurs = texte("declencheurs");
    for (const d of DECLENCHEURS) expect(declencheurs.includes(d.couleur.toLowerCase()), d.couleur).toBe(true);
    const signes = texte("signes");
    for (const attendu of ["✦", "« a »", "« s »", "« c »", "« / »", "bicolore", "barrée"]) expect(signes.includes(attendu), attendu).toBe(true);
    expect(SIGNES.length).toBeGreaterThanOrEqual(7);
  });
});
