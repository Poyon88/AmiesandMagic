// Formats fermés : ce que chaque écran a le droit de proposer.
import { describe, expect, it } from "vitest";
import { etenduesProposees, formatEstFerme, formatsConstructibles, formatsProposes, modesProposes } from "./format-access";
import type { GameFormat } from "./types";

const fmt = (id: number, code: string, is_active: boolean): GameFormat =>
  ({ id, code, name: code, description: null, is_active }) as GameFormat;

/** L'état visé pour la bêta : Expert · Standard seul ouvert. */
const beta = [
  fmt(1, "expert-standard", true),
  fmt(2, "expert-etendu", false),
  fmt(3, "classique-etendu", false),
  fmt(4, "classique-standard", false),
];

describe("formatsProposes", () => {
  it("un joueur ne voit que les formats ouverts", () => {
    expect(formatsProposes(beta, false).map((f) => f.code)).toEqual(["expert-standard"]);
  });

  it("un admin les voit tous, dans l'ordre reçu", () => {
    expect(formatsProposes(beta, true).map((f) => f.id)).toEqual([1, 2, 3, 4]);
  });
});

describe("formatsConstructibles", () => {
  it("un joueur construit en Expert et, déjà, en Classique de compétition", () => {
    expect(formatsConstructibles(beta, false).map((f) => f.code)).toEqual([
      "expert-standard", "classique-standard",
    ]);
  });

  it("les Étendus fermés ne sont constructibles que par un admin", () => {
    expect(formatsConstructibles(beta, true)).toHaveLength(4);
  });
});

describe("formatEstFerme", () => {
  it("fermé pour un joueur, pas pour un admin", () => {
    expect(formatEstFerme(4, beta, false)).toBe(true);
    expect(formatEstFerme(4, beta, true)).toBe(false);
  });

  it("un format ouvert n'est fermé pour personne", () => {
    expect(formatEstFerme(1, beta, false)).toBe(false);
  });

  it("deck sans format ou format inconnu : pas figé", () => {
    expect(formatEstFerme(null, beta, false)).toBe(false);
    expect(formatEstFerme(99, beta, false)).toBe(false);
  });
});

describe("modes et étendues proposés", () => {
  it("un seul format ouvert : un seul mode, une seule étendue", () => {
    const ouverts = formatsProposes(beta, false);
    expect(modesProposes(ouverts)).toEqual(["expert"]);
    expect(etenduesProposees(ouverts)).toEqual(["standard"]);
  });

  it("événement ouvert : le classique revient, pas l'étendu", () => {
    const evenement = beta.map((f) => (f.id === 4 ? { ...f, is_active: true } : f));
    const ouverts = formatsProposes(evenement, false);
    expect(modesProposes(ouverts)).toEqual(["expert", "classique"]);
    expect(etenduesProposees(ouverts)).toEqual(["standard"]);
  });
});
