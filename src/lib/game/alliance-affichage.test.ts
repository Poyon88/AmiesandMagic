// Le nom de ALLIANCE dans les textes de carte.
//
// Une alliance a un id STABLE en code et en base (« Elfes ») et un nom
// d'affichage distinct (« L'Alliance Céleste ») — c'est tout l'objet du champ
// `displayName`. Les descriptions imprimaient l'id : une carte annonçait
// « Invoque une créature de l'alliance Elfes » juste au-dessus de son propre
// bandeau « L'Alliance Céleste ».
import { describe, expect, it } from "vitest";
import { describeComposedCap } from "./composed-display";
import { getAllianceDisplayName } from "@/lib/card-engine/constants";
import type { Capability } from "./types";

const cap = (composed: Record<string, unknown>): Capability => ({
  uid: "u", trigger: "on_play", effectKind: "immediate", abilityId: "_composed", composed,
} as unknown as Capability);

describe("filtre de pool", () => {
  it("affiche le NOM de l'alliance, pas son id", () => {
    const txt = describeComposedCap(cap({
      content: "invocation", magnitude: { x: 2 },
      pool: { race: "Elfes", alliance: "Elfes", faction: "Les Sylvains" },
    }));
    expect(txt).toContain("de l'alliance L'Alliance Céleste");
    expect(txt).not.toContain("de l'alliance Elfes");
  });

  it("laisse race et alliance intacts en français", () => {
    // Leur id EST leur libellé FR : le passage par les helpers ne change rien
    // ici, il ouvre seulement la localisation des autres langues.
    const txt = describeComposedCap(cap({
      content: "invocation", magnitude: { x: 2 },
      pool: { race: "Elfes", faction: "Les Sylvains" },
    }));
    expect(txt).toContain("de race Elfes");
    expect(txt).toContain("de la faction Les Sylvains");
  });
});

describe("appartenance d'une cible", () => {
  it("affiche le NOM de l'alliance là aussi", () => {
    const txt = describeComposedCap(cap({
      content: "deal_damage", magnitude: { x: 2 },
      target: {
        entity: "unit", count: "all", side: "enemy", location: "board",
        designation: "automatic", membership: { alliance: ["Elfes"] },
      },
    }));
    expect(txt).toContain("L'Alliance Céleste");
  });
});

describe("le helper lui-même", () => {
  it("mappe l'id vers son nom d'affichage", () => {
    expect(getAllianceDisplayName("Elfes")).toBe("L'Alliance Céleste");
  });

  it("retombe sur la valeur brute pour un id inconnu", () => {
    // Une alliance retirée du registre ne doit pas faire disparaître le texte.
    expect(getAllianceDisplayName("Inconnue")).toBe("Inconnue");
    expect(getAllianceDisplayName(null)).toBe("");
  });
});
