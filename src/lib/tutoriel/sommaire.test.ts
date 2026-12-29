import { describe, expect, it } from "vitest";
import { ESSENCE_CRAFT_COST } from "@/lib/economy/constants";
import { LECONS } from "./lecons";
import { CHAPITRES } from "./types";
import { ESSENCE_TUTORIEL_TOTAL, ETAPE_PASSE, SOMMAIRE, estOuverte, etapesGagnees } from "./sommaire";

describe("sommaire du tutoriel", () => {
  it("le tutoriel entier vaut au moins une forge d'essence", () => {
    expect(ESSENCE_TUTORIEL_TOTAL).toBeGreaterThanOrEqual(ESSENCE_CRAFT_COST);
    expect(ESSENCE_TUTORIEL_TOTAL).toBe(2600);
  });
  it("chaque leçon écrite figure au sommaire, dans son chapitre", () => {
    for (const l of LECONS) expect(SOMMAIRE.find((e) => e.id === l.id)?.chapitre, l.id).toBe(l.chapitre);
    expect(new Set(SOMMAIRE.map((e) => e.id)).size).toBe(SOMMAIRE.length);
    for (const c of CHAPITRES) expect(SOMMAIRE.some((e) => e.chapitre === c.id), c.id).toBe(true);
  });
  it("le chapitre d'ouverture se suit dans l'ordre", () => {
    expect(estOuverte(SOMMAIRE[0].id, new Set())).toBe(true);
    for (const e of SOMMAIRE.slice(1)) expect(estOuverte(e.id, new Set()), e.id).toBe(false);
  });
  it("le passer ouvre toutes les leçons écrites", () => {
    for (const l of LECONS) expect(estOuverte(l.id, new Set([ETAPE_PASSE])), l.id).toBe(true);
  });
  it("un chapitre aux leçons encore à écrire ne peut pas être achevé", () => {
    const incomplets = CHAPITRES.filter((c) => SOMMAIRE.some((e) => e.chapitre === c.id && !LECONS.some((l) => l.id === e.id)));
    for (const c of incomplets) {
      const toutes = new Set(SOMMAIRE.filter((e) => e.chapitre === c.id).map((e) => e.id));
      for (const id of toutes) expect(etapesGagnees(id, toutes).map((g) => g.etape), id).toEqual([id]);
    }
  });
});
