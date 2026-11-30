// Dévoration composée : aucun chiffre à côté de l'icône.
//
// Signalé sur « Rabatteuse du Charnier » (X = 6) et « Festoyeur des Héros »
// (X = 1) : le X resté de la saisie s'affichait sur la carte alors que le
// moteur ne s'en sert pas — la victime est absorbée en entier.
import { describe, expect, it } from "vitest";
import { composedValueText } from "./composed-display";
import type { Capability } from "./types";

const cap = (content: string, magnitude: Record<string, unknown>): Capability => ({
  uid: "cx_0", trigger: "on_play", abilityId: "_composed", effectKind: "immediate",
  composed: {
    target: { side: "enemy", count: 1, entity: "unit", location: "deck", designation: "random" },
    content, magnitude,
  },
} as unknown as Capability);

describe("Dévoration composée — valeur affichée", () => {
  it("n'affiche aucun chiffre, quel que soit le X enregistré", () => {
    expect(composedValueText(cap("devoration", { x: 6, randomX: true }))).toBeNull();
    expect(composedValueText(cap("devoration", { x: 1 }))).toBeNull();
  });

  it("les autres effets gardent leur chiffre", () => {
    expect(composedValueText(cap("damage", { x: 2 }))).not.toBeNull();
  });
});
