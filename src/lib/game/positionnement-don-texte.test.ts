// Positionnement CONFÉRÉ par un effet composé : le texte montre la place.
//
// Signalé sur « Manœuvre des Ailes Fermées » : un don « à droite » et un don
// « à gauche » s'écrivaient tous deux « Positionnement ◀ +3/+3 ».
import { describe, expect, it } from "vitest";
import { describeComposedCap } from "./composed-display";
import type { Capability } from "./types";

const don = (grantPosition?: string): Capability => ({
  uid: "cx_0", trigger: "spell_resolution", abilityId: "_composed", effectKind: "immediate",
  composed: {
    target: { side: "ally", count: "all", entity: "unit", location: "board", designation: "choice" },
    content: "grant_keyword", magnitude: { x: 3, y: 3 }, grantAbilityId: "positionnement", grantPosition,
  },
} as unknown as Capability);

describe("Positionnement conféré — place dans le texte", () => {
  it("droite ▶, centre ◆, gauche ◀ (et gauche sans place écrite)", () => {
    expect(describeComposedCap(don("droite"))).toContain("▶ +3/+3");
    expect(describeComposedCap(don("centre"))).toContain("◆ +3/+3");
    expect(describeComposedCap(don("gauche"))).toContain("◀ +3/+3");
    expect(describeComposedCap(don())).toContain("◀ +3/+3");
  });
});
